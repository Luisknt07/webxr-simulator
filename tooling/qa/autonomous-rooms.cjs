'use strict';
// Real compiled clients, authenticated API, local SFU, data channels and Opus.
// Microphones are synthetic Chrome devices; this is not a physical Quest test.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),https=require('node:https'),net=require('node:net'),dgram=require('node:dgram'),{spawn}=require('node:child_process'),{createHash,randomBytes}=require('node:crypto'),assert=require('node:assert/strict');
const {startFixture,withBrowser,request,completeAvatarOnboarding,isolateDemoVideo}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/autonomous-rooms'),delay=ms=>new Promise(done=>setTimeout(done,ms));
const tcp=()=>new Promise(resolve=>{const s=net.createServer();s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const udp=()=>new Promise(resolve=>{const s=dgram.createSocket('udp4');s.bind(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
async function run(expected){
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/workspace/bundle.js'))).digest('hex'),expected);fs.mkdirSync(OUT,{recursive:true});
 const report={hash:expected,physicalHeadsetTest:false,syntheticMicrophones:true,syntheticCamera:'local-y4m-pattern',externalServices:false,exceptions:[],consoleErrors:[],consoleDetails:[],failedRequests:[],responses:[],screenshots:[]},password='Disposable-Native-Room-'+randomBytes(12).toString('hex'),apiKey='local_'+randomBytes(8).toString('hex'),apiSecret=randomBytes(48).toString('base64url');
 const networkIP=process.env.SMARTTWIN_QA_LAN_HOST?require('../dev/serve-lan.cjs').lanAddress({SMARTTWIN_LAN_HOST:process.env.SMARTTWIN_QA_LAN_HOST}):'127.0.0.1';report.mediaNetworkAddress=networkIP;
 const port=await tcp(),iceTCP=await tcp(),iceUDP=await udp(),certificate=require('./test-tls.cjs')(),sockets=new Set();let fixture,child,webhook;
 const proxy=https.createServer({key:certificate,cert:certificate},(req,res)=>{const upstream=http.request({hostname:'127.0.0.1',port,path:req.url,method:req.method,headers:req.headers},answer=>{res.writeHead(answer.statusCode,answer.headers);answer.pipe(res);});upstream.on('error',()=>{res.writeHead(502);res.end();});req.pipe(upstream);});
 proxy.on('upgrade',(req,socket,head)=>{const upstream=net.connect(port,'127.0.0.1');sockets.add(socket);sockets.add(upstream);upstream.on('connect',()=>{upstream.write(req.method+' '+req.url+' HTTP/1.1\r\n'+Array.from({length:req.rawHeaders.length/2},(_,i)=>req.rawHeaders[i*2]+': '+req.rawHeaders[i*2+1]).join('\r\n')+'\r\n\r\n');if(head.length)upstream.write(head);socket.pipe(upstream).pipe(socket);});upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>{upstream.destroy();sockets.delete(socket);sockets.delete(upstream);});});
 try{
  await new Promise(resolve=>proxy.listen(0,networkIP,resolve));const mediaURL='wss://'+(networkIP==='127.0.0.1'?'localhost':networkIP)+':'+proxy.address().port;
  const httpLoopback=process.env.SMARTTWIN_QA_HTTP_LOOPBACK==='1';
  fixture=await startFixture(password,{httpLoopback,voice:{enabled:false,key:''},roomMedia:{url:httpLoopback?'ws://127.0.0.1:'+port:mediaURL,serverURL:'http://127.0.0.1:'+port,apiKey,apiSecret}});fixture.renderBackend='d3d11';fixture.traceRoomTransport=true;report.applicationOrigin=fixture.origin;report.mediaProtocol=httpLoopback?'ws:':'wss:';
  // A known local frame source isolates transport tests from Chromium's fake
  // device renderer. No physical camera or profile image is opened by QA.
  const cameraFile=path.join(OUT,'synthetic-camera.y4m'),frames=[Buffer.from('YUV4MPEG2 W320 H240 F15:1 Ip A1:1 C420jpeg\n')];for(let n=0;n<30;n++){const frame=Buffer.alloc(320*240*3/2,128);for(let y=0;y<240;y++)for(let x=0;x<320;x++)frame[y*320+x]=32+((x+n*8)%320<80?170:40)+Math.floor(y/12);frames.push(Buffer.from('FRAME\n'),frame);}fs.writeFileSync(cameraFile,Buffer.concat(frames));
  fixture.chromeArgs=['--auto-select-tab-capture-source-by-title=SmartTwin QA Presentation','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+cameraFile];
  webhook=http.createServer((req,res)=>{req.studioSecure=true;fixture.application.api(req,res);});await new Promise(resolve=>webhook.listen(0,'127.0.0.1',resolve));
  const config=require('../dev/media-config.cjs').localMediaConfig({mediaPort:port,iceTCP,iceUDP,networkIP,key:apiKey,secret:apiSecret,webhookURL:'http://127.0.0.1:'+webhook.address().port+'/api/studio/room-media/webhook',loopbackCandidates:process.env.SMARTTWIN_QA_LOOPBACK_CANDIDATES!=='0'});const configPath=path.join(OUT,'private-local-media.yaml');fs.writeFileSync(configPath,config,{mode:0o600});
  const binary=process.env.SMARTTWIN_QA_MEDIA_BINARY||path.join(ROOT,'data/vendor/livekit-1.13.11/livekit-server.exe'),log=fs.openSync(path.join(OUT,'media.log'),'w');child=spawn(binary,['--config',configPath],{windowsHide:true,stdio:['ignore',log,log]});
  for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error('Local SFU exited; inspect its bounded test log.');try{const r=await fetch('http://127.0.0.1:'+port);if(r.ok)break;}catch(_){}if(i===99)throw Error('Local SFU did not start.');await delay(100);}
  const deferredCapture=process.env.SMARTTWIN_QA_DEFER_CAPTURE_PERMISSION==='1';
  const login=async(b,username,invitation='')=>{
   await isolateDemoVideo(b);
   if(!deferredCapture)await b.send('Browser.grantPermissions',{origin:fixture.origin,permissions:['audioCapture','videoCapture']});await b.send('Page.navigate',{url:fixture.origin+'/play?scene=vr-robot-dispatch'+(invitation?'&room='+invitation:'')});await b.until(()=>b.evaluate('location.pathname==="/login"&&!!document.getElementById("login")'),'Login unavailable.');await b.call((username,password)=>{const f=document.querySelector('#login');f.elements.username.value=username;f.elements.password.value=password;f.requestSubmit();},username,password);await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Private scene unavailable.',90000);await b.evaluate('context.studio.ready');if(invitation)report.cameraBeforeConfirmation=await b.call(()=>({off:!context.studio.roomMedia.cameraEnabled,joined:!!context.studio.room}));report.initialCapturePermissions=report.initialCapturePermissions||[];report.initialCapturePermissions.push(await b.call(async()=>({camera:(await navigator.permissions.query({name:'camera'})).state,microphone:(await navigator.permissions.query({name:'microphone'})).state})));await completeAvatarOnboarding(b,username==='qa_production_owner'?'human-m04':'human-f07',invitation?{representation:deferredCapture?'avatar':'camera',trustedConfirm:true}:{});};
  const tap=async(b,selector)=>{
   const point=await b.call(selector=>{
    const button=document.querySelector(selector);
    if(!button||button.disabled)throw Error('Unavailable control '+selector);
    for(let parent=button.parentElement;parent;parent=parent.parentElement){
     if(parent.tagName==='DETAILS'&&!parent.open)parent.querySelector('summary').click();
    }
    button.scrollIntoView({block:'center',behavior:'instant'});
    const r=button.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    if(!r.width||!r.height||!button.contains(document.elementFromPoint(x,y)))throw Error('Covered control '+selector);
    return{x,y};
   },selector);
   for(const type of ['mousePressed','mouseReleased'])await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  };
  const shot=async(b,name)=>{const png=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,name+'.png');fs.writeFileSync(file,Buffer.from(png.data,'base64'));report.screenshots.push(file);};
  await withBrowser(fixture,report,async host=>{
   await login(host,'qa_production_owner');if(process.env.SMARTTWIN_QA_PHYSICS_ONLY==='1')await require('./object-physics.cjs').prepare(host,report,shot);report.room=await host.call(async()=>{const s=context.studio;await s.createSharedRoom();s.close();return{id:s.room.id,code:s.room.code,hostId:s.client.user.id};});
   try{await host.until(()=>host.evaluate('context.studio.roomMedia.status==="connected"'),'Host media did not connect.',45000);}finally{report.initialHostTransport=await host.call(async()=>({status:context.studio.roomMedia.status,error:context.studio.roomMedia.error,mediaRequests:window.__qaMediaRequests,peers:await Promise.all(window.__qaPeerConnections.map(async p=>({state:p.connectionState,ice:p.iceConnectionState,signaling:p.signalingState,candidates:[...(await p.getStats()).values()].filter(r=>['candidate-pair','local-candidate','remote-candidate'].includes(r.type))})))})).catch(e=>({error:e.message}));}
   const people=[];for(let i=0;i<9;i++){const registered=await request(fixture.origin,'/api/studio/register','POST',{username:'room_guest_'+i,password,displayName:'Estudiante '+(i+1)});assert.equal(registered.status,201);const cookie=registered.headers['set-cookie'][0].split(';')[0];const profile=await request(fixture.origin,'/api/studio/profile','PUT',{avatar:{...registered.json.user.avatar,base:i===0?'capsule':['human-f07','human-m04','human-f04','human-m06'][i%4],bodyMode:'upper'}},cookie);assert.equal(profile.status,200);const joined=await request(fixture.origin,'/api/studio/rooms/join','POST',{code:report.room.code},cookie);assert.equal(joined.status,200);people.push({id:registered.json.user.id,cookie,username:'room_guest_'+i});}
   await withBrowser({...fixture,browserBinary:process.env.SMARTTWIN_QA_GUEST_BROWSER},report,async guest=>{
    report.browserVersions=await Promise.all([host,guest].map(browser=>browser.send('Browser.getVersion')));report.guestExecutable=path.basename(process.env.SMARTTWIN_QA_GUEST_BROWSER||'chrome.exe');
    await login(guest,'room_guest_0',report.room.code);await guest.until(()=>guest.evaluate('context.studio.roomMedia.status==="connected"'),'Guest media did not connect.',45000);
    report.initial=await guest.call(()=>({muted:context.studio.roomMedia.muted,host:context.studio.room.hostId,participants:context.studio.room.participants.length}));assert(report.initial.muted);
    if(deferredCapture){assert(report.initialCapturePermissions.every(p=>p.camera==='prompt'&&p.microphone==='prompt'));assert.equal(report.initialHostTransport.mediaRequests.length,0);report.guestCaptureRequestsBeforeConnection=await guest.evaluate('window.__qaMediaRequests.length');assert.equal(report.guestCaptureRequestsBeforeConnection,0);}
    if(process.env.SMARTTWIN_QA_PHYSICS_ONLY==='1'){report.physicsOnly=true;await require('./object-physics.cjs').run({host,guest,report,shot});return;}
    if(process.env.SMARTTWIN_QA_RACK_CARTON_ONLY==='1'){report.rackCartonOnly=true;await require('./rack-carton-shared.cjs')({host,guest,report,shot});return;}
    if(process.env.SMARTTWIN_QA_PRODUCTS_ONLY==='1'){report.productsOnly=true;await require('./shared-products.cjs')({host,guest,report,shot});return;}
    if(process.env.SMARTTWIN_QA_TRANSPORT_ONLY==='1'){report.transportOnly=true;report.connectedClients=await Promise.all([host,guest].map(b=>b.call(()=>({status:context.studio.roomMedia.status,peers:context.studio.roomMedia.connection.remoteParticipants.size,muted:context.studio.roomMedia.muted,camera:context.studio.roomMedia.cameraEnabled}))));return;}
    // Keep Studio running while ending one real WebRTC session. The text
    // channel must survive both the outage and a new participant SID.
    const priorHost=await host.call(async()=>{
     const s=context.studio,m=s.roomMedia;s.close();m.options.retryDelays=[];
     const sid=m.connection.localParticipant.sid;await m.connection.disconnect();return sid;
    });
    await host.until(()=>host.evaluate('context.studio.roomMedia.status==="disconnected"'),'Host still connected to media');
    await guest.call(()=>context.studio.roomMedia.send('¿Me lees sin audio?'));
    await host.until(()=>host.evaluate('document.querySelector("[data-session-action=chat]").dataset.count==="1"'),'Unread badge missing');
    await tap(host,'[data-session-action=chat]');
    await host.until(()=>host.evaluate('document.querySelector(".studio-room-chat")?.innerText.includes("¿Me lees sin audio?")'),'Chat unavailable during media interruption');
    await host.call(()=>{const field=document.querySelector('.studio-room-media form input');field.value='Sí, sigo en la sala';field.form.requestSubmit();});
    await guest.until(()=>guest.evaluate('context.studio.roomMedia.chat.some(row=>row.text==="Sí, sigo en la sala")'),'Could not reply without WebRTC');
    await host.call(async()=>{const m=context.studio.roomMedia;delete m.options.retryDelays;await m.reconnect();});
    report.chatRecovery=await host.call(sid=>{
     const m=context.studio.roomMedia;
     return{newSid:m.connection.localParticipant.sid!==sid,muted:m.muted,rows:m.chat.length,unread:m.unread,rendered:document.querySelectorAll('.studio-room-chat p').length};
    },priorHost);
    assert.deepEqual(report.chatRecovery,{newSid:true,muted:true,rows:2,unread:0,rendered:2});
    await shot(host,'chat-recovered');await host.call(()=>context.studio.close());
    if(deferredCapture){for(const b of [host,guest])await b.send('Browser.grantPermissions',{origin:fixture.origin,permissions:['audioCapture','videoCapture']});await guest.call(()=>context.studio.roomMedia.requestCameraOnConnect());}
     if(process.env.SMARTTWIN_QA_RESTART_MEDIA==='1'){
      // Restart only this disposable fixture's SFU. A changed participant SID
      // proves a fresh session, rather than accepting a stale "connected" UI.
      const prior=await Promise.all([host,guest].map(b=>b.evaluate('context.studio.roomMedia.connection.localParticipant.sid')));
      const restartLogs=report.consoleErrors.length,restartRequests=report.failedRequests.length;
      const stopped=new Promise(resolve=>child.once('exit',resolve));child.kill();await stopped;
      for(const socket of sockets)socket.destroy();
      child=spawn(binary,['--config',configPath],{windowsHide:true,stdio:['ignore',log,log]});
      for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error('Restarted test SFU exited.');try{const r=await fetch('http://127.0.0.1:'+port);if(r.ok)break;}catch(_){}if(i===99)throw Error('Restarted test SFU did not start.');await delay(100);}
      for(const [i,b]of [host,guest].entries())await b.until(()=>b.call(sid=>{const m=context.studio.roomMedia;return m.status==='connected'&&m.connection.localParticipant.sid!==sid&&m.connection.remoteParticipants.size===1;},prior[i]),'Voice did not recover after restarting its server.',60000);
      report.restartRecovery=await Promise.all([host,guest].map(b=>b.call(()=>{const m=context.studio.roomMedia;return{connected:m.status==='connected',muted:m.muted,capturing:m.connection.localParticipant.isMicrophoneEnabled};})));
      assert(report.restartRecovery.every(r=>r.connected&&r.muted&&!r.capturing));
      // Preserve expected SDK diagnostics only inside the injected outage.
      // Generic fetch failures qualify only with the matching SFU validation
      // request; application exceptions and all unknown errors still fail.
      const mediaFetchFailed=report.failedRequests.slice(restartRequests).some(row=>{try{const url=new URL(row.url);return url.origin===new URL(mediaURL).origin.replace('wss:','https:')&&url.pathname==='/rtc/v1/validate'&&row.error==='net::ERR_FAILED';}catch(_){return false;}});
      report.expectedRestartLogs=report.consoleErrors.splice(restartLogs).filter(message=>{
       if(/^(?:Received leave request while trying to \(re\)connect|Encountered websocket error during connection establishment) Object$/.test(message)||mediaFetchFailed&&message==='Failed to fetch Object')return true;
       report.consoleErrors.push(message);return false;
      });
     }
    await host.call(()=>{context.cameraRig.position.set(-3.4,0,-3);context.camera.position.set(0,1.65,0);context.cameraRig.updateMatrixWorld(true);context.camera.lookAt(-3.4,1.4,0);});
    await guest.call(()=>{context.cameraRig.position.set(-3.4,0,0);context.camera.position.set(0,1.65,0);context.cameraRig.updateMatrixWorld(true);context.camera.lookAt(-3.4,1.4,-3);context.studio.close();});
    for(const browser of [host,guest])await browser.until(()=>browser.evaluate('[...context.studio.avatars.values()].some(a=>a.userData.presence.rig.status==="ready")'),'Default/legacy profile did not load its human model.');
    report.defaultPresence=await host.call(()=>{const p=[...context.studio.avatars.values()].find(a=>a.userData.presence.rig.status==='ready').userData.presence;let skins=0;p.rig.root.traverse(o=>{if(o.isSkinnedMesh&&o.visible)skins++;});return{status:p.rig.status,visible:p.rig.root.visible,skins,bones:p.rig.bones.size,storedBase:p.person.avatar.base};});assert(report.defaultPresence.skins>0);assert(report.defaultPresence.bones>=70);assert.equal(report.defaultPresence.storedBase,'human-f07');await shot(host,'default-avatar-presence');
    await host.call(async()=>{const s=context.studio;await s.client.updateProfile({avatar:{...s.client.user.avatar,base:'human-m04',bodyMode:'upper'}});s.identity();});
    await guest.call(async()=>{const s=context.studio;await s.client.updateProfile({avatar:{...s.client.user.avatar,base:'human-f07',bodyMode:'upper'}});s.identity();});
    const access=[];for(const person of people.slice(1)){const result=await request(fixture.origin,'/api/studio/rooms/'+report.room.id+'/media','POST',{},person.cookie);assert.equal(result.status,200);access.push({id:person.id,...result.json});}
    // Keep the eight data-only peers off the rendering thread that also
    // runs the simulated headset, tab capture, camera and screen decoder.
    const poses=await guest.call(count=>{
     const rows=[],controller=context.renderer.xr.getController(0),visual=controller.userData.gripObject.xrInputVisual,priorVisible=controller.visible;controller.visible=true;visual.update({handedness:'right'},null,null,controller,1/60);const local=visual.skin,templates={};visual.update(null,null,null,controller,1/60);controller.visible=priorVisible;
     // Exercise the real native hand skin/pose implementation, not replacement
     // finger geometry. These are explicitly labelled controller animations.
     for(const side of ['left','right']){const skin=new local.constructor(side);for(let i=0;i<12;i++)skin.controller(.15,.45,{},1/60);skin.root.updateMatrixWorld(true);const wrist=skin.bones.get('wrist'),inverse=wrist.matrixWorld.clone().getInverse(wrist.matrixWorld);templates[side]=[...skin.bones.values()].map(b=>{const matrix=b.matrixWorld.clone().premultiply(inverse);return{matrix,position:b.position.clone(),quaternion:b.quaternion.clone(),scale:b.scale.clone()};});skin.dispose();}
     for(let index=0;index<count;index++){
      const pose={position:[-5+(index%4)*1.2,1.65,1+Math.floor(index/4)*1.6],quaternion:[0,0,0,1],mode:'vr'};
      for(const [side,sign]of [['left',-1],['right',1]]){const point=[pose.position[0]+sign*.3,1.3,pose.position[2]-.4],joints=templates[side].map(row=>{row.matrix.decompose(row.position,row.quaternion,row.scale);return row.position.toArray().map((n,i)=>Math.round((n+point[i])*10000)/10000).concat(row.quaternion.toArray().map(n=>Math.round(n*10000)/10000));});pose[side]={position:point,quaternion:[0,0,0,1],source:'controller',joints};}
      rows.push(pose);
     }
     return rows;
    },access.length);
    report.transportOptions=await host.call(()=>{
     const {singlePeerConnection,adaptiveStream,dynacast}=context.studio.roomMedia.connection.options;
     return{singlePeerConnection,adaptiveStream,dynacast};
    });
    assert.equal(report.transportOptions.singlePeerConnection,false);
    await withBrowser(fixture,report,async peers=>{
     // Use an inert same-origin document. The login page intentionally allows
     // connections only to the account service, not to the separate SFU.
     await peers.send('Page.navigate',{url:fixture.origin+'/publication.json'});
     await peers.until(()=>peers.evaluate('location.pathname==="/publication.json"&&document.readyState==="complete"'),'Test peer origin unavailable.');
     const sdk=fs.readFileSync(path.join(ROOT,'packages/tools/collaboration/assets/livekit/dist/livekit-client.umd.js'),'utf8');
     await peers.evaluate(sdk+'\n;void 0');
     await peers.call(async(access,poses,options)=>{
      window.__roomTestPeers=[];
      for(const [index,a]of access.entries()){
       const room=new window.LivekitClient.Room(options);await room.connect(a.url,a.token);
       const pose=poses[index];let sequence=0;
       const publish=()=>room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({sequence:++sequence,pose,muted:true})),{topic:'st.pose.v1',reliable:false});
       await publish();
       const timer=setInterval(()=>publish().catch(()=>{}),100);
       window.__roomTestPeers.push({room,timer});
      }
     },access,poses,report.transportOptions);
    const keep=setInterval(()=>{for(const p of people)request(fixture.origin,'/api/studio/rooms/'+report.room.id,'GET',undefined,p.cookie).catch(()=>{});},10000);
    try{
     report.customAppearance=await guest.call(async()=>{const s=context.studio,appearance={version:1,skinTone:'#805439',hairColor:'#c6a15d',eyeColor:'#54775c',topColor:'#457f96',bottomColor:'#263c56',hairStyle:'volume',outfitStyle:'workwear',face:{width:.4,jaw:.3,nose:.25}};await s.client.updateProfile({avatar:{...s.client.user.avatar,appearance}});return appearance;});
     await host.until(()=>host.call(id=>{const avatar=context.studio.avatars.get(id);return avatar&&avatar.userData.presence.person.avatar.appearance&&avatar.userData.presence.person.avatar.appearance.hairColor==='#c6a15d'&&avatar.userData.presence.rig.status==='ready';},people[0].id),'The customized avatar did not reach another browser.');
     await host.until(()=>host.evaluate('context.studio.roomMedia.connection.remoteParticipants.size===9&&context.studio.avatars.size===9'),'Ten real SFU participants and avatars did not arrive.',45000);
     await host.until(()=>host.evaluate('[...context.studio.avatars.values()].every(a=>a.userData.presence.rig.status==="ready")'),'The nine local human models did not load.',45000);
     await host.until(()=>host.evaluate('[...context.studio.avatars.values()].filter(a=>a.userData.presence.rig.remoteHands.left&&a.userData.presence.rig.remoteHands.right).length===8'),'Bilateral finger poses did not cross the real data channels.',45000);
     report.camera={initiallyOff:report.cameraBeforeConfirmation.off,beforeJoin:!report.cameraBeforeConfirmation.joined};assert(report.camera.initiallyOff&&report.camera.beforeJoin);await guest.until(()=>guest.evaluate('context.studio.roomMedia.cameraEnabled'),'Explicit camera activation did not start.',45000);report.camera.startedFromPrejoin=!deferredCapture;report.camera.startedAfterPermissionGrant=deferredCapture;
     report.camera.publisher=await guest.call(()=>({enabled:context.studio.roomMedia.cameraEnabled,permissions:context.studio.roomMedia.connection.localParticipant.permissions,tracks:[...context.studio.roomMedia.connection.localParticipant.trackPublications.values()].map(p=>({source:p.source,muted:p.isMuted,sid:p.trackSid}))}));
     await host.until(async()=>{report.camera.observed=await host.call(id=>{const s=context.studio,p=s.avatars.get(id)?.userData.presence,v=s.roomMedia.videoElement(id);return{videoIds:[...s.roomMedia.videos.keys()],publications:[...(s.roomMedia.connection.remoteParticipants.get(id)?.trackPublications.values()||[])].map(p=>({source:p.source,sid:p.trackSid,subscribed:p.isSubscribed,muted:p.isMuted,subscriptionStatus:p.subscriptionStatus,error:p.subscriptionError?.message})),ready:v?.readyState,width:v?.videoWidth,paused:v?.paused,hidden:v?.hidden,mediaError:v?.error?.message,networkState:v?.networkState,streamTracks:v?.srcObject?.getTracks().map(t=>({kind:t.kind,ready:t.readyState,enabled:t.enabled,muted:t.muted})),avatar:!!p,videoVisible:p?.videoRoot?.visible,rigVisible:p?.rig.root.visible,distance:p?.object.position.distanceTo(context.camera.getWorldPosition(p.object.position.clone())),targetActive:p?.target?.active,poseAge:performance.now()-p?.lastPose,frameError:context.frameError||context.editor.frameError||null,passed:!!(v&&v.readyState>=2&&p&&p.videoRoot?.visible&&!p.rig.root.visible)};},people[0].id);return report.camera.observed.passed;},'Live camera did not replace the remote avatar.',45000);
     report.camera.remote=await host.call(async id=>{const entry=context.studio.roomMedia.videos.get(id),stats=await entry.track.getRTCStatsReport();let packets=0;stats.forEach(r=>{if(r.type==='inbound-rtp'&&(r.kind==='video'||r.mediaType==='video'))packets+=r.packetsReceived||0;});return{packets,width:entry.element.videoWidth,height:entry.element.videoHeight};},people[0].id);assert(report.camera.remote.width>0&&report.camera.remote.packets>0);assert(await guest.evaluate('context.studio.roomMedia.muted'));await shot(host,'live-camera-avatar');
     await require('./room-screen.cjs')({host,guest,peers,report,tap,shot});
     await require('./shared-products.cjs')({host,guest,report,shot});
     await require('./vr-audit.cjs')({host,guest,report,shot});
     report.camera.beforeToggleSid=await guest.evaluate('context.studio.roomMedia.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera).trackSid');
     await host.call(id=>context.studio.roomMedia.voiceAction('mute',id),people[0].id);assert(await guest.evaluate('context.studio.roomMedia.cameraEnabled'));await guest.call(()=>context.studio.roomMedia.camera());
     await host.until(()=>host.call(id=>{const p=context.studio.avatars.get(id)?.userData.presence;return !context.studio.roomMedia.videoElement(id)&&p&&p.rig.root.visible;},people[0].id),'Stopping camera did not restore the 3D avatar.');report.camera.restoredAvatar=true;
     await guest.call(()=>context.studio.roomMedia.camera());await host.until(()=>host.call(id=>!!context.studio.roomMedia.videoElement(id),people[0].id),'Camera could not resume its muted publication.');report.camera.resumed=await guest.call(()=>{const m=context.studio.roomMedia,p=m.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera);return{sid:p.trackSid,capturing:p.track.mediaStreamTrack.readyState};});assert.equal(report.camera.resumed.sid,report.camera.beforeToggleSid);assert.equal(report.camera.resumed.capturing,'live');
     await guest.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await guest.call(()=>context.studio.open('rooms'));await shot(guest,'mobile-live-camera-controls');await guest.send('Emulation.clearDeviceMetricsOverride');await guest.call(()=>context.studio.close());
     await guest.call(()=>context.studio.roomMedia.voiceAction('camera-off'));await guest.until(()=>guest.evaluate('!context.studio.roomMedia.cameraEnabled&&context.studio.roomMedia.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera).track.mediaStreamTrack.readyState==="ended"'),'Server camera-off did not stop physical capture.');report.camera.sensorStopped=true;
     await host.until(()=>host.call(id=>!context.studio.roomMedia.videoElement(id)&&context.studio.avatars.get(id)?.userData.presence.rig.root.visible,people[0].id),'Server camera-off did not restore the avatar.');

     // Exercise the rendered remote rig, with camera/head orientation held
     // forward while moving backward and sideways, for every shipped human.
     report.walking=[];for(const base of ['human-m06','human-m04','human-f07','human-f04']){
      await guest.call(async base=>{const s=context.studio;await s.client.updateProfile({avatar:{...s.client.user.avatar,base,bodyMode:'complete'}});s.identity();context.camera.position.set(0,1.6,0);context.camera.quaternion.set(0,0,0,1);context.cameraRig.position.set(-3.4,0,0);context.cameraRig.updateMatrixWorld(true);window.__walkingStart=performance.now();window.__walkingTimer=setInterval(()=>{const t=(performance.now()-window.__walkingStart)/1000;context.cameraRig.position.set(-3.4+Math.sin(t*2)*.3,0,Math.sin(t)*.45);context.cameraRig.updateMatrixWorld(true);},40);},base);
      try{await host.until(()=>host.call((id,base)=>{const p=context.studio.avatars.get(id)?.userData.presence;return p?.person.avatar.base===base&&p.rig.status==='ready'&&p.motionSpeed>.05;},people[0].id,base),'Remote walking model did not animate.');await delay(350);const measured=await host.call(id=>{const p=context.studio.avatars.get(id).userData.presence,r=p.rig,h=r.bones.get('Bip01 Head');return{base:p.person.avatar.base,speed:p.motionSpeed,headDrift:h.position.distanceTo(r.rest.get(h).localPosition),scale:r.renderScale,legsVisible:r.parts.get('legs').every(m=>m.visible),webgl:context.renderer.getContext().getError()};},people[0].id);assert(measured.headDrift<1e-7&&measured.legsVisible&&measured.webgl===0);report.walking.push(measured);await shot(host,'walking-'+base);}finally{await guest.call(()=>clearInterval(window.__walkingTimer));}
     }


     const freshAvatars=()=>host.call(()=>{
      const s=context.studio,now=performance.now();
      return s.avatars.size===9&&[...s.avatars.keys()].every(id=>now-s.roomMedia.received.get(id)?.at<2000);
     });
     await host.until(freshAvatars,'Avatars stopped updating after screen and camera changes.',30000);
     report.ten=await host.call(()=>{const s=context.studio;let meshes=0;for(const a of s.avatars.values())a.traverse(n=>{if(n.isMesh)meshes++;});return{members:s.room.participants.filter(p=>p.online).length,peers:s.roomMedia.connection.remoteParticipants.size,avatars:s.avatars.size,meshes,received:s.roomMedia.received.size,dock:[...document.querySelectorAll('[data-session-action]')].filter(button=>button.getBoundingClientRect().width>0).length,hiddenRecovery:document.querySelector('[data-session-action=reconnect]').getBoundingClientRect().width===0,duplicateRoomButton:!!document.querySelector('[data-tour-tool=rooms]'),memory:{...context.renderer.info.memory}};});assert.equal(report.ten.members,10);assert.equal(report.ten.peers,9);assert.equal(report.ten.avatars,9);assert(report.ten.meshes<=126);assert.equal(report.ten.dock,9);assert(report.ten.hiddenRecovery);assert(!report.ten.duplicateRoomButton);
     await guest.call(()=>context.studio.open('rooms'));await tap(guest,'[data-room-audio-record]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.audioCheck.status===\"recording\"'),'Local microphone test did not start.');report.localAudioTest=await guest.call(()=>{const m=context.studio.roomMedia;window.__probeTrack=m.audioCheck.stream.getAudioTracks()[0];return{roomMicrophoneMuted:m.muted,notPublished:!m.connection.localParticipant.isMicrophoneEnabled,settings:m.audioCheck.settings};});assert(report.localAudioTest.roomMicrophoneMuted&&report.localAudioTest.notPublished);await guest.until(()=>guest.evaluate('context.studio.roomMedia.audioCheck.status===\"ready\"'),'Local audio recording did not finish.');assert.equal(await guest.evaluate('window.__probeTrack.readyState'),'ended');await tap(guest,'[data-room-audio-replay]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.audioCheck.playing&&context.studio.roomMedia.audioCheck.player.currentTime>0.1'),'Local microphone return was not played.');report.localAudioTest.replayed=true;await guest.until(()=>guest.evaluate('!context.studio.roomMedia.audioCheck.playing'),'Local replay did not stop.');await tap(guest,'[data-room-audio-speaker]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.audioCheck.playing'),'Speaker test did not play.');await guest.until(()=>guest.evaluate('!context.studio.roomMedia.audioCheck.playing'),'Speaker test did not stop.');report.localAudioTest.speakerPlayed=true;await shot(guest,'room-audio-controls');await guest.call(()=>context.studio.close());
     await tap(guest,'[data-session-action=microphone]');await host.until(()=>host.evaluate('context.studio.roomMedia.audio.size===1'),'The guest microphone did not reach the muted listener.',30000);await delay(300);report.listenerBeforeUnlock=await host.call(()=>({blocked:context.studio.roomMedia.playbackBlocked,muted:context.studio.roomMedia.muted}));assert(report.listenerBeforeUnlock.muted);if(report.listenerBeforeUnlock.blocked)await tap(host,'[data-session-action=listen]');await host.until(()=>host.evaluate('[...context.studio.roomMedia.audio.values()].some(e=>!e.element.paused&&e.element.currentTime>0.1)&&!context.studio.roomMedia.deafened'),'Room audio did not play for a muted listener.');assert(await host.evaluate('context.studio.roomMedia.muted'));report.mutedListenerPlayback=true;
     await tap(host,'[data-session-action=microphone]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.audio.size===1'),'The instructor microphone did not arrive.',30000);await host.until(()=>host.evaluate('context.studio.roomMedia.audio.size===1&&!context.studio.roomMedia.muted'),'Concurrent microphones did not stay enabled.',30000);assert.equal(await guest.evaluate('context.studio.room.voice.requests.length'),0);assert(!await guest.evaluate('context.studio.roomMedia.muted'));await guest.call(()=>context.studio.open('rooms'));assert(await guest.evaluate('document.querySelector("[data-room-audio-speaker]").disabled&&document.querySelector("[data-room-audio-record]").disabled&&document.querySelector("[data-room-audio-replay]").disabled'));await guest.call(()=>context.studio.close());
     await guest.call(()=>context.studio.open('participants'));assert.equal(await guest.evaluate('[...document.querySelectorAll(".studio-participant-card button,[data-room-mute-all]")].length'),0);await guest.call(()=>context.studio.close());
     await host.until(()=>host.call(id=>!context.studio.roomMedia.isMuted(id),people[0].id),'The participant microphone state did not reach the creator controls.');
     await host.call(()=>{context.studio.open('participants');const row=[...document.querySelectorAll('.studio-participant-card')].find(r=>r.querySelector('strong').textContent==='Estudiante 1');row.querySelector('button').click();});await guest.until(()=>guest.evaluate('context.studio.roomMedia.muted&&!context.studio.roomMedia.connection.localParticipant.isMicrophoneEnabled'),'Creator mute did not stop the participant microphone.');assert(!await host.evaluate('context.studio.roomMedia.muted'));
     await tap(guest,'[data-session-action=microphone]');await guest.until(()=>guest.evaluate('!context.studio.roomMedia.muted&&context.studio.roomMedia.connection.localParticipant.isMicrophoneEnabled&&!context.studio.roomMedia.microphonePending'),'The participant could not unmute again after creator mute.',30000);await host.until(()=>host.evaluate('[...context.studio.roomMedia.audio.values()].some(e=>!e.muted)&&!context.studio.roomMedia.muted'),'The resumed microphone did not unmute its retained subscription.',30000);assert(!await guest.evaluate('context.studio.roomMedia.muted'));report.microphonePublication=await guest.call(()=>context.studio.roomMedia.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Microphone).trackSid);
     await tap(guest,'[data-session-action=microphone]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.muted&&!context.studio.roomMedia.connection.localParticipant.isMicrophoneEnabled&&!context.studio.roomMedia.microphonePending'),'Self-mute did not stop capture.');assert.equal(await guest.call(()=>context.studio.roomMedia.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Microphone).track.mediaStreamTrack.readyState),'ended');await tap(guest,'[data-session-action=microphone]');await guest.until(()=>guest.evaluate('!context.studio.roomMedia.muted'),'Self-unmute required host intervention.');assert.equal(await guest.call(()=>context.studio.roomMedia.connection.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Microphone).trackSid),report.microphonePublication);
     await guest.call(()=>document.querySelector('[data-session-action=hand]').click());await host.until(()=>host.evaluate('context.studio.room.voice.requests.length===1'),'Optional hand raise did not arrive.');assert(!await guest.evaluate('context.studio.roomMedia.muted'));await guest.call(()=>document.querySelector('[data-session-action=hand]').click());await shot(host,'self-controlled-microphones');
     await guest.call(()=>context.studio.roomMedia.send('Mensaje real entre dos navegadores'));await host.until(()=>host.evaluate('context.studio.roomMedia.chat.some(row=>row.text==="Mensaje real entre dos navegadores")'),'Chat not delivered.');
     report.audioDiagnostics=await Promise.all([host,guest].map(b=>b.call(()=>context.studio.roomMedia.audioDiagnostics(1500))));assert(report.audioDiagnostics.every(d=>!d.playbackBlocked&&!d.deafened&&d.tracks.length===1&&d.tracks[0].packets>0&&d.tracks[0].rms>0));
     report.audio=await host.call(async()=>{const result=[];for(const entry of context.studio.roomMedia.audio.values()){const pc=entry.track;const stats=await pc.getRTCStatsReport();let packets=0,bytes=0;stats.forEach(r=>{if(r.type==='inbound-rtp'&&(r.kind==='audio'||r.mediaType==='audio')){packets+=r.packetsReceived||0;bytes+=r.bytesReceived||0;}});result.push({packets,bytes});}return result;});assert.equal(report.audio.length,1);assert(report.audio.every(row=>row.packets>0));
     await host.call(()=>context.studio.roomMedia.voiceAction('mute-all'));await guest.until(()=>guest.evaluate('context.studio.roomMedia.muted&&!context.studio.roomMedia.connection.localParticipant.isMicrophoneEnabled'),'Mute others did not stop capture.');await host.until(()=>host.evaluate('[...context.studio.roomMedia.audio.values()].every(e=>e.muted&&e.volume===0)'),'Muted tracks remained audible.');assert(!await host.evaluate('context.studio.roomMedia.muted'));report.moderation={startsMuted:true,selfToggle:true,concurrentMicrophones:true,creatorOnlyMuteControls:true,canUnmuteAgain:true,muteOthersKeepsCreator:true,handOptional:true};
     report.visuals=await guest.call(()=>({targets:context.studio.roomVisuals.targets.size,clockPaused:context.editor.simulationPaused}));assert(report.visuals.targets>0&&report.visuals.clockPaused);
     await host.call(()=>{context.cameraRig.position.set(-3.4,0,-3);context.camera.position.set(0,1.65,0);context.cameraRig.updateMatrixWorld(true);context.camera.lookAt(-3.5,1.35,1.8);context.studio.close();});await delay(400);await shot(host,'ten-participant-avatars');await host.call(()=>context.studio.open('rooms'));await shot(host,'native-room-controls');
     report.health=await host.call(()=>({error:context.frameError||context.editor.frameError||null,webgl:context.renderer.getContext().getError()}));assert.equal(report.health.webgl,0);
     await host.until(freshAvatars,'The nine remote poses did not survive microphone changes.',15000);
     assert.deepEqual(report.consoleErrors,[]);const beforeRevocation=report.consoleErrors.length;
     const departing=people[1];await request(fixture.origin,'/api/studio/rooms/'+report.room.id+'/leave','POST',{},departing.cookie);await host.until(()=>host.evaluate('context.studio.roomMedia.connection.remoteParticipants.size===8'),'Leaving did not revoke the SFU participant.');
     await peers.call(async()=>{for(const p of window.__roomTestPeers){clearInterval(p.timer);await p.room.disconnect();}});
     await guest.call(()=>context.studio.leaveRoom());await host.call(()=>context.studio.leaveRoom());
     // The deliberately evicted raw SDK peer reports the server's SCTP abort.
     // Keep this evidence, accepting only those exact disconnect diagnostics;
     // every application error and every pre-eviction error still fails QA.
     report.expectedRevocationLogs=report.consoleErrors.splice(beforeRevocation).filter(message=>{
      if(/^DataChannel error on (?:lossy|reliable): User-Initiated Abort, reason= Object$/.test(message)||/^publisher data channel '(?:DATA_TRACK_LOSSY|RELIABLE|LOSSY)' closed unexpectedly Object$/.test(message))return true;
      report.consoleErrors.push(message);return false;
     });
    }catch(error){report.cameraPublisherStats=await guest.call(async()=>{const m=context.studio.roomMedia,p=m.connection?.localParticipant.getTrackPublication(window.LivekitClient.Track.Source.Camera),t=p?.track,v=m.videos.get(context.studio.client.user.id)?.element;return{muted:p?.isMuted,state:t?.mediaStreamTrack.readyState,enabled:t?.mediaStreamTrack.enabled,nativeMuted:t?.mediaStreamTrack.muted,video:v&&{ready:v.readyState,width:v.videoWidth,frames:v.getVideoPlaybackQuality?.()},stats:t&&[...(await t.getRTCStatsReport()).values()]};}).catch(e=>({error:e.message}));report.cameraReceiverStats=await host.call(async id=>{const t=context.studio.roomMedia.videos.get(id)?.track;return t&&[...(await t.getRTCStatsReport()).values()];},people[0].id).catch(e=>({error:e.message}));report.cameraServer=await fixture.application.api.studio.media.rpc(report.room.id,'GetParticipant',{identity:people[0].id},true).catch(()=>null);throw error;}finally{clearInterval(keep);}
    });
   });
  });
  assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(fixture.errors,[]);assert(report.responses.every(row=>{const url=new URL(row.url);return ['data:','blob:'].includes(url.protocol)||['localhost',networkIP,...(process.env.SMARTTWIN_QA_HTTP_LOOPBACK==='1'?['127.0.0.1']:[])].includes(url.hostname);}));report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{
  for(const row of [...report.responses,...report.failedRequests])try{const url=new URL(row.url);for(const key of ['access_token','token'])if(url.searchParams.has(key))url.searchParams.set(key,'redacted');row.url=url.protocol==='data:'?'data:local-generated-image':url.href;}catch(_){}
  fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));if(child&&child.exitCode===null)child.kill();for(const socket of sockets)socket.destroy();if(proxy.listening)await new Promise(resolve=>proxy.close(resolve));if(webhook){webhook.closeAllConnections();await new Promise(resolve=>webhook.close(resolve));}if(fixture)await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));
 }
}
module.exports={run};if(require.main===module)run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
