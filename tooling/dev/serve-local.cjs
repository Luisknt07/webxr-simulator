'use strict';
// Explicit loopback development: own and stop the local media/API children.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {localMediaConfig}=require('./media-config.cjs');
const ROOT=path.resolve(__dirname,'../..'),delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function port(value,fallback){const n=Number(value||fallback);if(!Number.isInteger(n)||n<1||n>65535)throw Error('Puerto local inválido.');return n;}
function freePort(value){return new Promise((resolve,reject)=>{const socket=net.createServer();socket.once('error',()=>reject(Error('El puerto local '+value+' ya está ocupado.')));socket.listen(value,'127.0.0.1',()=>socket.close(resolve));});}
async function startLocal(env=process.env){
 const host=env.SMARTTWIN_API_HOST||'127.0.0.1';if(!['127.0.0.1','localhost','::1'].includes(host))throw Error('El arranque local requiere una dirección de loopback.');
 const apiPort=port(env.SMARTTWIN_API_PORT,8081),children=[],logs=[];let stopped=false;
 const stop=async()=>{if(stopped)return;stopped=true;for(const child of [...children].reverse())if(!child.ended)child.kill();await Promise.all(children.map(child=>child.done));for(const fd of logs)fs.closeSync(fd);};
 const launch=(file,args,options={})=>{const child=spawn(file,args,{cwd:ROOT,windowsHide:true,stdio:'inherit',...options});children.push(child);child.done=new Promise(resolve=>{child.once('error',error=>{child.launchError=error;child.ended=true;resolve();});child.once('exit',()=>{child.ended=true;resolve();});});return child;};
 const ready=async(child,url)=>{for(let i=0;i<100;i++){if(child.ended)throw Error('No se pudo iniciar el servicio local. Revisa data/local-native-rooms/media.log.');try{const response=await fetch(url,{signal:AbortSignal.timeout(700)});if(response.ok)return;}catch(_){}await delay(100);}throw Error('El servicio local no respondió a tiempo.');};
 try{
  await freePort(apiPort);
  const serverEnv={...env,SMARTTWIN_API_HOST:'127.0.0.1',SMARTTWIN_API_PORT:String(apiPort),SMARTTWIN_ALLOW_INSECURE_LOCAL:'true'};
  const tunnelFile=path.join(ROOT,'data/local-native-rooms/dev-tunnel-origin.txt');
  const tunnelOrigin=env.SMARTTWIN_DEV_TUNNEL_ORIGIN ?? (fs.existsSync(tunnelFile)?fs.readFileSync(tunnelFile,'utf8').trim():'');
  if(tunnelOrigin){
   serverEnv.SMARTTWIN_DEV_TUNNEL_ORIGIN=tunnelOrigin;
   serverEnv.SMARTTWIN_TRUSTED_PROXY_ADDRESSES=['127.0.0.1',env.SMARTTWIN_TRUSTED_PROXY_ADDRESSES].filter(Boolean).join(',');
  }
  if(!env.SMARTTWIN_ROOM_URL){
   const mediaPort=port(env.SMARTTWIN_LOCAL_MEDIA_PORT,7880),iceTCP=port(env.SMARTTWIN_LOCAL_ICE_TCP_PORT,7881),iceUDP=port(env.SMARTTWIN_LOCAL_ICE_UDP_PORT,7882);
   if(new Set([apiPort,mediaPort,iceTCP,iceUDP]).size!==4)throw Error('Los servicios locales requieren puertos distintos.');await freePort(mediaPort);await freePort(iceTCP);
   const binary=env.SMARTTWIN_LOCAL_MEDIA_BINARY||path.join(ROOT,'data/vendor/livekit-1.13.11',process.platform==='win32'?'livekit-server.exe':'livekit-server');if(!fs.existsSync(binary))throw Error('Falta LiveKit Server local en data/vendor/livekit-1.13.11.');
   const directory=path.join(ROOT,'data/local-native-rooms');fs.mkdirSync(directory,{recursive:true,mode:0o700});const credentialsPath=path.join(directory,'credentials.json');
   if(!fs.existsSync(credentialsPath))fs.writeFileSync(credentialsPath,JSON.stringify({key:'local_'+randomBytes(12).toString('hex'),secret:randomBytes(48).toString('base64url')}),{flag:'wx',mode:0o600});
   const {key,secret}=JSON.parse(fs.readFileSync(credentialsPath,'utf8'));if(!/^[A-Za-z0-9_-]{8,120}$/.test(key)||typeof secret!=='string'||secret.length<32||!/^[-_A-Za-z0-9]+$/.test(secret))throw Error('Las credenciales locales de salas no son válidas.');
   const networkIP=env.SMARTTWIN_LOCAL_NETWORK_IP||'127.0.0.1';if(net.isIP(networkIP)!==4||networkIP!=='127.0.0.1'&&!/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(networkIP))throw Error('La conexión LAN requiere una IPv4 privada.');
   const config=localMediaConfig({mediaPort,iceTCP,iceUDP,networkIP,key,secret,webhookURL:'http://127.0.0.1:'+apiPort+'/api/studio/room-media/webhook'});
   const configPath=path.join(directory,'livekit.yaml');fs.writeFileSync(configPath,config,{mode:0o600});const fd=fs.openSync(path.join(directory,'media.log'),'a');logs.push(fd);
   const media=launch(binary,['--config',configPath],{stdio:['ignore',fd,fd]});await ready(media,'http://127.0.0.1:'+mediaPort);
   Object.assign(serverEnv,{SMARTTWIN_ROOM_URL:env.SMARTTWIN_LOCAL_PUBLIC_ROOM_URL||'ws://127.0.0.1:'+mediaPort,SMARTTWIN_ROOM_LOOPBACK_URL:'ws://127.0.0.1:'+mediaPort,SMARTTWIN_ROOM_SERVER_URL:'http://127.0.0.1:'+mediaPort,SMARTTWIN_ROOM_API_KEY:key,SMARTTWIN_ROOM_API_SECRET:secret});
  }
  const api=launch(process.execPath,[path.join(ROOT,'apps/api/index.cjs')],{env:serverEnv});await ready(api,'http://127.0.0.1:'+apiPort+'/api/studio/me');
  for(const child of children)child.once('exit',()=>{if(!stopped){process.exitCode=1;stop();}});
  console.log('Servidor local con salas y micrófono: http://localhost:'+apiPort);return{stop,children};
 }catch(error){await stop();throw error;}
}
module.exports={startLocal};
if(require.main===module)startLocal().then(runtime=>{for(const event of ['SIGINT','SIGTERM'])process.once(event,()=>runtime.stop());}).catch(error=>{console.error(error.message);process.exitCode=1;});
