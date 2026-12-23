'use strict';
// Private LAN HTTPS + WSS. No tunnel, vendor account, firewall rule or OS trust
// changes. The public certificate must be trusted on each participating device.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),https=require('node:https'),http=require('node:http'),net=require('node:net'),{randomBytes}=require('node:crypto');
const {startLocal}=require('./serve-local.cjs');
const {createLocalCertificate}=require('./local-certificate.cjs');
const ROOT=path.resolve(__dirname,'../..');
function privateIPv4(address){return net.isIP(address)===4&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address);}
function lanAddress(env=process.env,interfaces=os.networkInterfaces()){
 const choices=Object.entries(interfaces).filter(([name])=>!/virtual|vethernet|wsl|docker|loopback/i.test(name)).flatMap(([,rows])=>rows.filter(row=>!row.internal&&privateIPv4(row.address)).map(row=>row.address));
 const address=env.SMARTTWIN_LAN_HOST||choices[0];if(!privateIPv4(address)||!Object.values(interfaces).flat().some(row=>row.address===address))throw Error('Selecciona una IPv4 privada de este equipo con SMARTTWIN_LAN_HOST.');return address;
}
function certificates(directory,address){
 fs.mkdirSync(directory,{recursive:true,mode:0o700});const forge=require('node-forge'),pki=forge.pki,caPath=path.join(directory,'smarttwin-lan-ca.crt'),caKeyPath=path.join(directory,'ca-key.pem'),keyPath=path.join(directory,'server-key.pem'),certPath=path.join(directory,'server-cert.pem');
 if(!fs.existsSync(caPath)||!fs.existsSync(caKeyPath)){
  const generated=createLocalCertificate({name:'SMART-TWIN Private LAN CA',days:1825,authority:true});
  fs.writeFileSync(caKeyPath,generated.key,{mode:0o600});fs.writeFileSync(caPath,generated.cert,{mode:0o644});
 }
 let renew=true;try{const cert=pki.certificateFromPem(fs.readFileSync(certPath,'utf8'));renew=cert.validity.notAfter<=new Date(Date.now()+86400000)||!cert.getExtension('subjectAltName').altNames.some(n=>n.ip===address);}catch(_){}
 if(renew){const ca=pki.certificateFromPem(fs.readFileSync(caPath,'utf8')),keys=pki.rsa.generateKeyPair(2048),cert=pki.createCertificate();cert.publicKey=keys.publicKey;cert.serialNumber='01'+randomBytes(16).toString('hex');cert.validity.notBefore=new Date(Date.now()-300000);cert.validity.notAfter=new Date(Date.now()+365*86400000);cert.setSubject([{name:'commonName',value:address}]);cert.setIssuer(ca.subject.attributes);cert.setExtensions([{name:'basicConstraints',cA:false},{name:'keyUsage',digitalSignature:true,keyEncipherment:true},{name:'extKeyUsage',serverAuth:true},{name:'subjectAltName',altNames:[{type:7,ip:address},{type:7,ip:'127.0.0.1'},{type:2,value:'localhost'}]}]);cert.sign(pki.privateKeyFromPem(fs.readFileSync(caKeyPath,'utf8')),forge.md.sha256.create());fs.writeFileSync(keyPath,pki.privateKeyToPem(keys.privateKey),{mode:0o600});fs.writeFileSync(certPath,pki.certificateToPem(cert)+fs.readFileSync(caPath,'utf8'),{mode:0o600});}
 return{key:fs.readFileSync(keyPath),cert:fs.readFileSync(certPath),ca:fs.readFileSync(caPath),caPath};
}
async function startLAN(env=process.env){
 const address=lanAddress(env),port=Number(env.SMARTTWIN_LAN_PORT||8443),apiPort=Number(env.SMARTTWIN_API_PORT||8081),mediaPort=Number(env.SMARTTWIN_LOCAL_MEDIA_PORT||7880);if(!Number.isInteger(port)||port<1024||port>65535||[apiPort,mediaPort,7881,7882].includes(port))throw Error('Puerto HTTPS de LAN inválido.');
 const tls=certificates(path.join(ROOT,'data/local-native-rooms/lan'),address),sockets=new Set();let runtime,stopped=false;
 const proxy=https.createServer(tls,(req,res)=>{
  if(req.url==='/smarttwin-lan-ca.crt'){res.writeHead(200,{'Content-Type':'application/x-x509-ca-cert','Content-Disposition':'attachment; filename="smarttwin-lan-ca.crt"','Cache-Control':'no-store'});return res.end(tls.ca);}
  const media=/^\/rtc(?:\/|\?|$)/.test(req.url),headers={...req.headers,'x-forwarded-proto':'https','x-forwarded-for':req.socket.remoteAddress};
  delete headers['x-forwarded-host'];
  const upstream=http.request({hostname:'127.0.0.1',port:media?mediaPort:apiPort,path:req.url,method:req.method,headers},answer=>{res.writeHead(answer.statusCode,answer.headers);answer.pipe(res);});upstream.on('error',()=>{if(!res.headersSent)res.writeHead(503);res.end('Servicio local no disponible.');});req.pipe(upstream);
 });
 proxy.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
 proxy.on('upgrade',(req,socket,head)=>{
  if(!/^\/rtc(?:\/|\?|$)/.test(req.url)){socket.destroy();return;}
  const upstream=net.connect(mediaPort,'127.0.0.1');sockets.add(upstream);upstream.on('connect',()=>{const headers={...req.headers,'x-forwarded-proto':'https','x-forwarded-for':socket.remoteAddress};upstream.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Object.entries(headers).map(([k,v])=>k+': '+v).join('\r\n')+'\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());upstream.on('close',()=>{sockets.delete(upstream);socket.destroy();});
 });
 const stop=async()=>{if(stopped)return;stopped=true;for(const socket of sockets)socket.destroy();if(proxy.listening)await new Promise(resolve=>proxy.close(resolve));if(runtime)await runtime.stop();};
 try{
  await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(port,address,resolve);});
  runtime=await startLocal({...env,SMARTTWIN_LOCAL_NETWORK_IP:address,SMARTTWIN_LOCAL_PUBLIC_ROOM_URL:'wss://'+address+':'+port,SMARTTWIN_ROOM_INVITE_ORIGIN:'https://'+address+':'+port,SMARTTWIN_TRUSTED_PROXY_ADDRESSES:'127.0.0.1'});
  for(const child of runtime.children)child.once('exit',()=>{if(!stopped){process.exitCode=1;stop();}});
  const url='https://'+address+':'+port;fs.writeFileSync(path.join(ROOT,'data/local-native-rooms/lan/connection.json'),JSON.stringify({url,certificate:tls.caPath,ports:{https:port,iceTCP:Number(env.SMARTTWIN_LOCAL_ICE_TCP_PORT||7881),iceUDP:Number(env.SMARTTWIN_LOCAL_ICE_UDP_PORT||7882)}},null,2));
  console.log('Conexión para PC, móvil y visor en la misma red: '+url);console.log('Certificado público que debes confiar en cada dispositivo: '+tls.caPath);return{stop,proxy,runtime,url};
 }catch(error){await stop();throw error;}
}
// Camera and editor on one HTTPS origin, without starting a second media
// server or forwarding a tunnel. Never inherit an insecure development flag.
async function startCapture(env=process.env){
  const host=lanAddress(env),port=Number(env.SMARTTWIN_LAN_PORT||8443);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Puerto HTTPS inválido.');
  const tls=certificates(path.join(ROOT,'data/local-native-rooms/lan'),host);
  const {createApplication}=require('../../apps/api/index.cjs');
  const app=createApplication({host,tls:{key:tls.key,cert:tls.cert},dataDir:env.SMARTTWIN_DATA_DIR,
    maintenanceIntervalMs:0});
  try{
    await new Promise((resolve,reject)=>{
      app.server.once('error',reject);
      app.server.listen(port,host,resolve);
    });
  }catch(error){await app.close();throw error;}
  const url='https://'+host+':'+port;
  console.log('Cámara del móvil '+url+'/captura');
  console.log('Studio en el PC '+url+'/editor');
  console.log('Certificado público local '+tls.caPath);
  return {stop:app.close,url};
}
module.exports={startLAN,startCapture,lanAddress,privateIPv4,certificates};
if(require.main===module)(process.argv.includes('--capture')?startCapture():startLAN()).then(runtime=>{for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>runtime.stop());}).catch(error=>{console.error(error.message);process.exitCode=1;});
