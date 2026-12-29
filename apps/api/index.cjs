'use strict';
// Production entry: private API and immutable build artifacts, never a repo
// directory or a development compiler. Importing this module opens no socket.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),https=require('node:https'),net=require('node:net');
const {createHash,randomBytes}=require('node:crypto');
const {createApiHandler}=require("./server/api.js");
const {ApiError}=require("./server/validation.js");
const {playEntry}=require('../workspace/PlayRoute.cjs');
const {sendStaticFile}=require('./static-response.cjs');
const {accountPage}=require('./account-page.cjs');
const {PUBLIC_DEMO_IDS}=require('../../projects/smarttwin/public-scenes.js');
const publicStudies=require('../../modules/logistica-industrial/projects/public-studies.cjs');
const ROOT=path.resolve(__dirname,'../..');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const ip=value=>String(value||'').replace(/^::ffff:/,'');
const loopback=value=>['127.0.0.1','::1','localhost'].includes(value);
function devTunnelOrigin(value){
 if(!value)return null;
 let url;
 try{url=new URL(value);}catch(_){ /* Report the invalid configuration below. */ }
 if(url?.protocol!=='https:'||!/^[a-z0-9.-]+\.devtunnels\.ms$/.test(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('SMARTTWIN_DEV_TUNNEL_ORIGIN requiere la dirección HTTPS exacta del puerto reenviado.');
 return url;
}
const artifactStamp=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
function relativePath(value){return typeof value==='string'&&value.length>0&&!value.startsWith('/')&&!value.includes(':')&&!value.includes('\\')&&!value.includes('%')&&!value.includes('\0')&&!value.split('/').some(part=>!part||part==='.'||part==='..');}
function artifact(directory,publicProfile){
 const root=fs.realpathSync(directory),descriptor=fs.openSync(path.join(root,'publication.json'),'r');let manifest,manifestStamp;
 // Read bytes and identity from the same file, including when the publisher
 // atomically exchanges the artifact directory while this request starts.
 try{manifest=JSON.parse(fs.readFileSync(descriptor,'utf8'));manifestStamp=artifactStamp(fs.fstatSync(descriptor));}finally{fs.closeSync(descriptor);}
 if(!Array.isArray(manifest.files)||!manifest.files.length)throw Error('El artefacto requiere un manifiesto de archivos verificado.');
 if(publicProfile){
  // Accept both the original base edition and the full reviewed study pack.
  const base=publicProfile===true?PUBLIC_DEMO_IDS:publicProfile;
  const editions=[base];
  if(base.includes('vr-robot-dispatch'))editions.push([...base,...publicStudies]);
  if(!editions.some(ids=>JSON.stringify(manifest.scenes)===JSON.stringify(ids)))throw Error('Las demostraciones del visor no coinciden con las autorizadas.');
 }
 const files=new Map();
 for(const entry of manifest.files){if(!entry||!relativePath(entry.path)||!/^([a-f0-9]{64})$/.test(entry.sha256)||files.has(entry.path))throw Error('El manifiesto de archivos no es válido.');files.set(entry.path,entry.sha256);}
 if(!files.has('index.html'))throw Error('Falta index.html en el manifiesto.');
 return {root,manifest,manifestStamp,files,verified:new Map(),publicProfile};
}
function currentArtifact(build){return artifactStamp(fs.statSync(path.join(build.root,'publication.json')))===build.manifestStamp?build:artifact(build.root,build.publicProfile);}
function realFile(build,relative){
 if(!build.files.has(relative))return null;
 let target=build.root;
 for(const part of relative.split('/')){target=path.join(target,part);const stat=fs.lstatSync(target);if(stat.isSymbolicLink())throw Error('No se sirven enlaces en un artefacto.');}
 const absolute=fs.realpathSync(target);if(!absolute.startsWith(build.root+path.sep))throw Error('Archivo fuera del artefacto.');
 const stat=fs.statSync(absolute);if(!stat.isFile())throw Error('Recurso de artefacto inválido.');
 const stamp=artifactStamp(stat);
 if(build.verified.get(relative)!==stamp){if(digest(fs.readFileSync(absolute))!==build.files.get(relative))throw Error('El artefacto no coincide con su manifiesto.');build.verified.set(relative,stamp);}
 return {absolute,size:stat.size,sha256:build.files.get(relative)};
}
function json(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));}
function nextPath(raw){try{if(typeof raw!=='string'||!raw.startsWith('/')||raw.startsWith('//'))return '/workspace';const url=new URL(raw,'http://local.invalid');return ['/','/workspace','/workspace/','/editor','/play','/captura'].includes(url.pathname)?url.pathname+url.search:'/workspace';}catch(_){return '/workspace';}}
function login(res,next){
 const nonce=randomBytes(18).toString('base64');
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
 res.end(accountPage({nonce,destination:nextPath(next)}));
}
function createApplication(options={}){
 const host=options.host||'127.0.0.1',trusted=new Set((options.trustedProxyAddresses||[]).map(ip)),allowLocal=options.allowInsecureLocal===true;
 const tunnel=devTunnelOrigin(options.devTunnelOrigin);
 if([...trusted].some(value=>!net.isIP(value)))throw Error('Los proxies confiables deben declararse mediante direcciones IP exactas.');
 if(tunnel&&(!loopback(host)||![...trusted].some(loopback)))throw Error('El túnel requiere que la API y su proxy confiable estén en loopback.');
 if(allowLocal&&!loopback(host))throw Error('HTTP sin TLS sólo se permite con escucha local explícita.');
 if(!options.tls&&!trusted.size&&!allowLocal)throw Error('Configura TLS o un proxy HTTPS confiable; para desarrollo local usa allowInsecureLocal explícito.');
 const installation=options.installationRoot || process.env.SMARTTWIN_INSTALLATION_ROOT;
 const registry=installation && path.join(installation,'registry');
 const packages=registry && require('./server/installation-modules.cjs').installed(registry);
 const demos=packages?PUBLIC_DEMO_IDS.filter(id=>id==='original-hall'||packages.some(row=>row.scenes.includes(id))):PUBLIC_DEMO_IDS;
 const workspaceDir=installation?path.join(installation,'workspace'):options.workspaceDir||path.join(ROOT,'artifacts/workspace');
 const publicDir=installation?path.join(installation,'public'):options.publicDir||path.join(ROOT,'artifacts/public-viewer');
 let publicBuild=artifact(publicDir,demos),workspaceBuild=artifact(workspaceDir,false);
 const projections=installation?path.join(workspaceDir,'projects/smarttwin/scenes'):options.projectionsDir||path.join(ROOT,'projects/smarttwin/scenes');
 const api=createApiHandler({dataDir:options.dataDir||path.join(ROOT,'data'),voice:options.voice,voiceFetch:options.voiceFetch,roomMedia:options.roomMedia,allowBootstrapRegistration:false,requireSecureCookies:!allowLocal,publicSceneIds:demos,frameworkModulesRoot:registry || options.frameworkModulesRoot,
   exampleCatalogPath:options.exampleCatalogPath||path.join(projections,'catalog.json'),projectionsDir:projections,maintenanceIntervalMs:options.maintenanceIntervalMs,onError:options.onError});
 const handler=async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Content-Security-Policy',"frame-ancestors 'self'; base-uri 'self'; object-src 'none'");
  const peer=ip(req.socket.remoteAddress),trustedPeer=trusted.has(peer),forwardedAddress=req.headers['x-forwarded-for'];
  const forwardedHTTPS=trustedPeer&&req.headers['x-forwarded-proto']==='https';
  req.studioSecure=!!req.socket.encrypted||forwardedHTTPS;
  if(tunnel&&forwardedHTTPS&&loopback(peer)&&req.headers['x-forwarded-host']===tunnel.host){
   req.studioProxyOrigin=tunnel.origin;
   // Dev Tunnels can rewrite Origin together with the upstream Host. Bound
   // the rewrite to this listener's loopback authority and port.
   const port=req.socket.localPort;
   const localHost=['localhost','127.0.0.1','[::1]'].find(value=>req.headers.host===value+':'+port||req.headers.host===value);
   if(localHost)req.studioRewrittenOrigin=new URL('http://'+localHost+':'+port).origin;
  }
  // A configured proxy must overwrite, rather than append, this header. An
  // untrusted peer or an ambiguous chain never supplies the rate-limit key.
  req.studioClientAddress=trustedPeer&&typeof forwardedAddress==='string'&&net.isIP(forwardedAddress)?ip(forwardedAddress):ip(req.socket.remoteAddress);
  if(req.studioSecure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  try{
   const url=new URL(req.url,'http://local.invalid');let pathname;try{pathname=decodeURIComponent(url.pathname);}catch(_){return json(res,400,{error:'Ruta inválida.'});}
   if(pathname.includes('\\')||pathname.includes('\0')||pathname.includes('%')||pathname.split('/').some(part=>part==='.'||part==='..'))return json(res,400,{error:'Ruta inválida.'});
   if(pathname==='/api'||pathname.startsWith('/api/')){if(!allowLocal&&!req.studioSecure)return json(res,426,{error:'La API requiere HTTPS.',code:'https_required'});return api(req,res);}
   if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Método no permitido.'});
   if(pathname==='/login'){if(!allowLocal&&!req.studioSecure)return json(res,426,{error:'El acceso requiere HTTPS.'});if(req.method==='HEAD'){res.writeHead(200,{'Cache-Control':'no-store'});return res.end();}return login(res,url.searchParams.get('next'));}
   const privateEntry=pathname==='/editor'||pathname==='/play'||pathname==='/captura';const privateRoute=privateEntry||pathname==='/editor/'||pathname==='/workspace'||pathname.startsWith('/workspace/');
   if(privateRoute){if(!allowLocal&&!req.studioSecure)return json(res,426,{error:'El espacio privado requiere HTTPS.'});const user=api.studio.user(req,false);if(!user){if(privateEntry||pathname==='/editor/'||pathname==='/workspace'||pathname==='/workspace/'){res.writeHead(302,{'Location':'/login?next='+encodeURIComponent((privateEntry?pathname:'/editor')+url.search),'Cache-Control':'no-store'});return res.end();}return json(res,401,{error:'Inicia sesión.',code:'authentication_required'});}api.studio._expectedUser(req,user);}
   if(pathname==='/workspace'||pathname==='/workspace/'||pathname==='/editor/'){res.writeHead(302,{'Location':'/editor'+url.search,'Cache-Control':'no-store'});return res.end();}
   // Explicit loopback development can publish a new verified build without
   // restarting its account service. Production keeps its startup snapshot.
   // Reload only the selected mount, after its normal authentication checks.
   if(allowLocal){if(privateRoute)workspaceBuild=currentArtifact(workspaceBuild);else publicBuild=currentArtifact(publicBuild);}
   const build=privateRoute?workspaceBuild:publicBuild,relative=privateRoute?(privateEntry?(pathname==='/captura'?'capture.html':pathname==='/play'?playEntry(url.searchParams):'index.html'):pathname.slice('/workspace/'.length)):(pathname==='/'?'index.html':pathname.slice(1));
   const modules=api.studio.modules;
   if(pathname==='/play'){
    const params=url.searchParams, lobby=params.get('lobby');
    const unavailableCatalogue=!modules.enabled('sector.logistics-industrial') &&
      (relative==='catalogue.html'||params.has('practice'));
    const hall=params.get('scene')==='original-hall'&&!params.has('room');
    const choices=modules.publicList();
    if(unavailableCatalogue||hall&&(lobby?!choices.some(row=>row.lobby===lobby):!modules.enabled('sector.tourism'))){
     const target=choices.length?'/play?scene=original-hall&lobby='+encodeURIComponent(choices[0].lobby):'/';
     res.writeHead(302,{Location:target,'Cache-Control':'no-store'});return res.end();
    }
   }
   const scene=/^projects\/smarttwin\/scenes\/([a-z0-9-]+)\.json$/.exec(relative);
   if((relative==='catalogue.html'&&!modules.enabled('sector.logistics-industrial')) ||
      (scene && scene[1]!=='catalog'&&!modules.visibleScene(scene[1])))
    return json(res,404,{error:'Recurso no disponible.'});
   if(!relativePath(relative))return json(res,404,{error:'Recurso no disponible.'});
   if(relative==='publication.json'){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(req.method==='HEAD'?undefined:JSON.stringify(build.manifest));}
   const file=realFile(build,relative);if(!file)return json(res,404,{error:'Recurso no disponible.'});
   if(relative==='index.html'||relative==='catalogue.html'||relative==='capture.html'){
    // The authenticated renderer still uses Troika's legacy SDF workers.
    const compilation=privateRoute&&relative==='index.html'?"'unsafe-eval'":"'wasm-unsafe-eval'";
    res.setHeader('Content-Security-Policy',"script-src 'self' "+compilation+"; worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
   }
   if(privateRoute&&/^packages\/tools\/[a-z][a-z0-9-]*\/vendor\/[a-z][a-z0-9-]*\/examples\/[^?#]+\.html$/.test(relative)){
    // Pinned, manifest-verified demonstrations are documents, never editor
    // plugins. Their inline code cannot access the host, network or account.
    res.setHeader('Content-Security-Policy',"sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'self'");
   }
   if(!privateRoute&&relative==='config.js'){
    // The static configuration is integrity-checked above. This capability is
    // server-owned and identical for every visitor; no session data is emitted.
    const capability='\nwindow.SMARTTWIN_PUBLIC_VIEWER_CONFIG=Object.freeze(Object.assign({},window.SMARTTWIN_PUBLIC_VIEWER_CONFIG||{},{backendAvailable:true,modules:'+JSON.stringify(modules.publicList())+',apiOrigin:window.location.origin,workspaceURL:new URL("/login?next=%2Fplay",window.location.origin).href}));\n';
    const bytes=Buffer.concat([fs.readFileSync(file.absolute),Buffer.from(capability)]);
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Content-Length':bytes.length,'Cache-Control':'no-store','ETag':'"'+digest(bytes)+'"'});
    return res.end(req.method==='HEAD'?undefined:bytes);
   }
   return sendStaticFile(req,res,file,privateRoute);
  }catch(error){if(!(error instanceof ApiError)&&options.onError)options.onError(error);if(!res.headersSent)json(res,error instanceof ApiError?error.status:500,{error:error instanceof ApiError?error.message:'No se pudo completar la solicitud.',code:error instanceof ApiError?error.code:'server_error'});else res.destroy();}
 };
 const server=options.tls?https.createServer(options.tls,handler):http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=15000;server.keepAliveTimeout=5000;
 return {server,api,host,close:async()=>{if(server.listening)await new Promise(resolve=>server.close(resolve));api.close();}};
}
async function main(){
 const env=process.env,port=Number(env.SMARTTWIN_API_PORT||8081);if(!Number.isInteger(port)||port<1||port>65535)throw Error('SMARTTWIN_API_PORT no es válido.');
 if(!!env.SMARTTWIN_TLS_KEY!==!!env.SMARTTWIN_TLS_CERT)throw Error('Configura la clave y el certificado TLS juntos.');
 const app=createApplication({host:env.SMARTTWIN_API_HOST||'127.0.0.1',dataDir:env.SMARTTWIN_DATA_DIR,publicDir:env.SMARTTWIN_PUBLIC_DIR,workspaceDir:env.SMARTTWIN_WORKSPACE_DIR,
  voice:require('./server/local-assistant-config.cjs').localAssistantConfig(env.SMARTTWIN_DATA_DIR||path.join(ROOT,'data'),env),
  trustedProxyAddresses:(env.SMARTTWIN_TRUSTED_PROXY_ADDRESSES||'').split(',').map(value=>value.trim()).filter(Boolean),allowInsecureLocal:env.SMARTTWIN_ALLOW_INSECURE_LOCAL==='true',devTunnelOrigin:env.SMARTTWIN_DEV_TUNNEL_ORIGIN,
  roomMedia:{url:env.SMARTTWIN_ROOM_URL,loopbackURL:env.SMARTTWIN_ROOM_LOOPBACK_URL,inviteOrigin:env.SMARTTWIN_ROOM_INVITE_ORIGIN,serverURL:env.SMARTTWIN_ROOM_SERVER_URL,apiKey:env.SMARTTWIN_ROOM_API_KEY,apiSecret:env.SMARTTWIN_ROOM_API_SECRET},
  tls:env.SMARTTWIN_TLS_KEY?{key:fs.readFileSync(env.SMARTTWIN_TLS_KEY),cert:fs.readFileSync(env.SMARTTWIN_TLS_CERT)}:null});
 await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(port,app.host,resolve);});console.log('SmartTwin API disponible en el puerto '+port+'.');
 const stop=()=>app.close().then(()=>{process.exitCode=0;});process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
module.exports={createApplication,artifact,nextPath,main};if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
