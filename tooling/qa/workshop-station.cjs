'use strict';
// Production bundle, real WebGL and HTTPS, isolated Chrome/Edge and disposable data.
const assert=require('node:assert/strict'),https=require('node:https'),fs=require('node:fs'),path=require('node:path');
const {completeAvatarOnboarding}=require('./workspace-production.cjs');
const {BUILTIN_VIDEO}=require('../../packages/tools/collaboration/shared/workshop.cjs');
async function run({host,guest,fixture,report,shot}){
 const ready=b=>b.until(()=>b.evaluate('context.studio.workshop.stationPrepared&&context.studio.workshop.items.filter(v=>v.stationSlot).length===2'),'The prepared station did not replicate.',45000);
 await ready(host);await ready(guest);
 report.station=await host.call(async()=>{const w=context.studio.workshop,before=w.items.filter(v=>v.stationSlot).map(v=>v.id);await w.prepareStation();return{items:w.items.filter(v=>v.stationSlot),stableIds:before.every(id=>w.items.some(v=>v.id===id)),controls:w.view.controls.length};});
 assert(report.station.stableIds);assert(report.station.controls>=12);assert.equal(report.station.items.length,2);
 const boardId=report.station.items.find(v=>v.kind==='board').id,monitorId=report.station.items.find(v=>v.kind==='browser').id;
 const place=async(b,id,offset=2.7)=>b.call((id,offset)=>{const s=context.studio,w=s.workshop,panel=w.view.nodes.get(id).frame,V=context.camera.position.constructor,p=panel.getWorldPosition(new V()),normal=new V(0,0,1).transformDirection(panel.matrixWorld);s.close();s.editor.hooks.unlock();context.cameraRig.position.copy(p).addScaledVector(normal,offset);context.cameraRig.position.y=0;context.cameraRig.quaternion.set(0,0,0,1);context.camera.position.set(0,p.y,0);context.camera.lookAt(p);context.cameraRig.updateWorldMatrix(true,true);},id,offset);
 await place(host,boardId,3.5);await shot(host,'prepared-station');
 const control=async(b,id,action)=>b.call((id,action)=>{const w=context.studio.workshop,node=w.view.nodes.get(id).node,face=w.view.controls.find(v=>w.idAt(v)===id&&v.userData.workshopAction===action),Group=context.cameraRig.constructor,V=context.camera.position.constructor,c=new Group(),ray=new Group();if(!face)throw Error('Missing physical control: '+action);ray.name='raycasterContext';c.add(ray);context.scene.add(c);node.updateWorldMatrix(true,true);node.getWorldQuaternion(c.quaternion);c.position.copy(face.getWorldPosition(new V())).add(new V(0,0,1).applyQuaternion(c.quaternion));c.updateWorldMatrix(true,true);const r=w.controllerRay(c);w.raycaster.set(r.origin,r.direction);const hit=w.raycaster.intersectObject(face,true)[0];if(!hit||!w.controlsState.isSelectable(hit,c))throw Error('Unreachable station control: '+action+' '+JSON.stringify({hit:!!hit,distance:hit&&hit.distance,visible:w.view.group.visible,menu:!!w.ctx.studioMenuOpen,editor:!!w.studio.editor.active,origin:r.origin.toArray(),point:hit&&hit.point.toArray(),blocked:!!(hit&&w.ctx.collisionWorld&&w.ctx.collisionWorld.rayBlocked(r.origin,hit.point,{ignore:[c]})),face:face.position.toArray(),node:node.position.toArray()}));w.controlsState.onSelectStart(hit,c);c.parent.remove(c);return true;},id,action);
 await control(host,boardId,'draw');assert.equal(await host.evaluate('context.studio.workshop.mode'),'draw');
 await control(host,boardId,'color:#e14343');
 report.stroke=await host.call(async id=>{const w=context.studio.workshop,board=w.view.nodes.get(id).node,Group=context.cameraRig.constructor,V=context.camera.position.constructor,c=new Group(),ray=new Group();ray.name='raycasterContext';c.add(ray);context.scene.add(c);board.getWorldQuaternion(c.quaternion);const move=(x,y)=>{c.position.copy(board.localToWorld(new V(x,y,1)));c.updateWorldMatrix(true,true);};move(0,0);w.press(c);if(!w.gesture)throw Error('Physical marker did not reach the board.');for(const p of [[.2,.15],[.4,-.1],[.55,.15]]){move(...p);w.tick();}await w.release(c);await w.queue;c.parent.remove(c);return w.items.find(v=>v.boardId===id);},boardId);
 assert.equal(report.stroke.color,'#e14343');await guest.until(()=>guest.call(id=>context.studio.workshop.items.some(v=>v.boardId===id),boardId),'Physical board stroke did not replicate.',15000);
 report.boardPixel=await guest.call(id=>{const c=context.studio.workshop.view.nodes.get(id).node.userData.boardCanvas;return Array.from(c.getContext('2d').getImageData(Math.floor(c.width/2),Math.floor(c.height/2),1,1).data);},boardId);assert(report.boardPixel[0]>190&&report.boardPixel[1]<100);
 const noteId=await guest.call(async boardId=>{
  const w=context.studio.workshop;
  const result=await w.send('create',{item:{kind:'stroke',boardId,shape:'note',color:'#ffe382',label:'Despacho',points:[[-.48,.3,0]]}});
  return result.id;
 },boardId);
 await host.until(()=>host.call(id=>context.studio.workshop.items.some(v=>v.id===id&&v.label==='Despacho'),noteId),'Falta la nota del invitado.',15000);
 await host.call(async id=>{
  const w=context.studio.workshop;
  await w.editNote(w.items.find(item=>item.id===id),[-.61,.15,0],'Salida','#a1f1c5');
 },noteId);
 await guest.until(()=>guest.call(id=>context.studio.workshop.items.some(v=>v.id===id&&v.label==='Salida'&&v.color==='#a1f1c5'&&v.points[0][0]===-.61),noteId),'Falta el cambio de texto, color o posición.',15000);
 report.sharedNote=noteId;
 await control(host,boardId,'pen3d');
 report.pen3d=await host.call(async()=>{const w=context.studio.workshop,Group=context.cameraRig.constructor,c=new Group(),ray=new Group();ray.name='raycasterContext';c.add(ray);context.scene.add(c);c.position.set(-5.5,1.6,3);c.updateWorldMatrix(true,true);w.press(c);for(const x of [-5.4,-5.3,-5.2]){c.position.x=x;c.updateWorldMatrix(true,true);w.tick();}await w.release(c);await w.queue;c.parent.remove(c);return w.items.find(v=>v.kind==='stroke'&&!v.boardId);});assert(report.pen3d.points.length>=2);
 await guest.until(()=>guest.call(id=>context.studio.workshop.items.some(v=>v.id===id),report.pen3d.id),'The 3D marker did not replicate.',15000);await control(host,boardId,'select');await shot(host,'shared-markers-and-board');
 await place(host,monitorId);
 await host.call(id=>context.studio.workshop.navigate(id,'smarttwin://tutorial'),monitorId);
 report.video = await host.until(() => host.call(id => {
  const screen = context.studio.workshopBrowserSurface.screens.get(id);
  if (!screen?.video || screen.root.inert || !screen.video.videoWidth) return null;
  const {video,root} = screen;
  return {width:video.videoWidth, height:video.videoHeight, paused:video.paused,
   controls:video.controls, fillsScreen:video.clientWidth===root.clientWidth&&video.clientHeight===root.clientHeight};
 },monitorId),'The guide did not load by default on the monitor.',30000);
 assert(report.video.paused&&report.video.controls&&report.video.fillsScreen);
 await shot(host,'monitor-video-ready');
 const clip = path.resolve(__dirname, '../..', BUILTIN_VIDEO);
 const server = https.createServer({key:fixture.certificate,cert:fixture.certificate}, (req, res) => {
  if (req.url === '/qa-video.mp4') {
   res.writeHead(200, {'Content-Type':'video/mp4', 'Content-Length':fs.statSync(clip).size});
   fs.createReadStream(clip).pipe(res);
   return;
  }
  res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'});
  res.end(`<!doctype html><html><head><meta name="viewport" content="width=device-width"><title>Monitor web QA</title></head>
   <body style="font:24px Arial;background:#d6f4ec;color:#153744;padding:30px"><h1>Navegador dentro del escenario</h1>
   <p>Documento HTTPS interactivo de prueba local.</p><button id="demo" style="padding:18px;font:24px Arial"
   onclick="this.textContent='Interacción confirmada';document.querySelector('video').play()">Probar página</button>
   <video src="/qa-video.mp4" playsinline preload="none" width="320"></video></body></html>`);
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const webURL='https://localhost:'+server.address().port+'/qa-page';
 try{
  await host.call((id,url)=>context.studio.workshop.navigate(id,url),monitorId,webURL);
  const tree=await host.until(async()=>{const result=await host.send('Page.getFrameTree');return result.frameTree.childFrames?.find(f=>f.frame.url===webURL);},'The monitor iframe did not load automatically.',20000);
  const world=await host.send('Page.createIsolatedWorld',{frameId:tree.frame.id,worldName:'station-qa'}),geometry=await host.send('Runtime.evaluate',{contextId:world.executionContextId,expression:'JSON.stringify({rect:(()=>{const r=document.querySelector("#demo").getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};})(),width:innerWidth,height:innerHeight})',returnByValue:true}),button=JSON.parse(geometry.result.value),frame=await host.call(()=>{const r=document.querySelector('.studio-station-browser iframe').getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height};});
  const point={x:frame.x+(button.rect.x+button.rect.width/2)*frame.width/button.width,y:frame.y+(button.rect.y+button.rect.height/2)*frame.height/button.height};for(const type of ['mousePressed','mouseReleased'])await host.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  const content=await host.send('Runtime.evaluate',{contextId:world.executionContextId,expression:'document.querySelector("#demo").textContent',returnByValue:true});assert.equal(content.result.value,'Interacción confirmada');
  report.browser=await host.call(id=>{const {root,frame}=context.studio.workshopBrowserSurface.screens.get(id),entry=context.studio.workshop.view.nodes.get(id);return{url:frame.src,topNavigation:frame.sandbox.contains('allow-top-navigation'),camera:frame.allow.includes('camera'),microphone:frame.allow.includes('microphone'),fillsScreen:frame.clientHeight===root.clientHeight&&frame.clientWidth===root.clientWidth,spatialControls:entry.bar.planes.length,chrome:!!root.querySelector('form,header,button')};},monitorId);
  // The spatial toolbar is outside the player. Keep the HTML screen unobstructed.
  assert(report.browser.spatialControls>0);
  assert(!report.browser.topNavigation&&!report.browser.camera&&!report.browser.microphone&&report.browser.fillsScreen&&!report.browser.chrome);
  await shot(host,'interactive-monitor-web');
  const playingTime = async () => {
   const state = await host.send('Runtime.evaluate', {contextId:world.executionContextId, returnByValue:true,
    expression:'(() => {const video = document.querySelector("video"); return video.paused ? 0 : video.currentTime;})()'});
   assert(!state.exceptionDetails, 'The embedded player document was replaced.');
   return state.result.value;
  };
  const started = await host.until(playingTime, 'The embedded video did not start.', 20000);
  await host.call(id => {window.__stationPlayer = context.studio.workshopBrowserSurface.screens.get(id).frame;},monitorId);
  await place(host,monitorId,8.5);
  assert(await host.call(id => {
   const screen = context.studio.workshopBrowserSurface.screens.get(id);
   return screen?.frame === window.__stationPlayer && screen.frame.isConnected;
  },monitorId), 'Walking away must keep the same embedded player.');
  await host.call(() => {context.camera.rotateY(Math.PI); context.studio.workshopBrowserSurface.tick();});
  assert(await host.call(id=>context.studio.workshopBrowserSurface.screens.get(id).root.inert,monitorId), 'The projected browser must be hidden while looking away.');
  const away = await host.until(async () => (await playingTime()) > started + .5, 'The video stopped while the camera looked away.', 10000);
  await place(host,monitorId);
  await host.until(() => host.call(id => {
   const screen = context.studio.workshopBrowserSurface.screens.get(id);
   return screen && !screen.root.inert && screen.frame === window.__stationPlayer;
  },monitorId), 'Returning to the monitor must restore the same player.',15000);
  report.monitorPlaybackContinued = away && (await playingTime()) > started;
  assert(report.monitorPlaybackContinued);
  await guest.until(()=>guest.call((id,url)=>context.studio.workshopBrowserSurface.screens.get(id)?.frame?.src===url,monitorId,webURL),'The configured site did not load for the guest.',15000);
  await host.call(id=>context.studio.workshop.navigate(id,'smarttwin://start'),monitorId);
  await host.until(()=>host.call(id=>!context.studio.workshopBrowserSurface.screens.has(id)&&!window.__stationPlayer.isConnected,monitorId),'The player stayed mounted after changing content.',15000);
  await place(guest,boardId,3.6);await shot(guest,'replicated-station');await guest.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await guest.call(()=>context.studio.open('workshop'));report.mobile=await guest.call(()=>{const r=document.querySelector('.studio-drawer').getBoundingClientRect();return{left:r.left,right:r.right,width:innerWidth};});assert(report.mobile.left>=0&&report.mobile.right<=report.mobile.width);await shot(guest,'station-mobile-controls');await guest.send('Emulation.clearDeviceMetricsOverride');
  // The authored board exists before the first workshop snapshot arrives.
  // Wait for the original room and all its items, including the guest's note.
  const before=await guest.call(()=>({room:context.studio.room.id,ids:context.studio.workshop.items.map(v=>v.id)}));
  await guest.evaluate('window.__stationReload=true');
  await guest.send('Page.reload');
  await guest.until(()=>guest.evaluate('!window.__stationReload&&!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Reload failed.',90000);
  await guest.evaluate('context.studio.ready');
  await completeAvatarOnboarding(guest,'human-f07');
  await ready(guest);
  await guest.until(()=>guest.call(({room,ids},noteId)=>{
   const w=context.studio.workshop;
   return w.roomId===room && ids.every(id=>w.items.some(item=>item.id===id)) &&
    w.items.some(item=>item.id===noteId&&item.label==='Salida'&&item.points[0][0]===-.61);
  },before,noteId),'La sala no recuperó todos los elementos y la nota al volver a entrar.',35000);
  report.rejoin=true;
  report.webgl=[await host.evaluate('context.renderer.getContext().getError()'),await guest.evaluate('context.renderer.getContext().getError()')];assert.deepEqual(report.webgl,[0,0]);assert.deepEqual(report.failedRequests,[]);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
module.exports={run};
