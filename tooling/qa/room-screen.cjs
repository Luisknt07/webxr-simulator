 'use strict';
const assert=require('node:assert/strict');
module.exports=async function screenQA({host,guest,peers,report,tap,shot}){
 const allReceiving=(id,sid)=>peers.call((id,sid)=>window.__roomTestPeers.length===8&&window.__roomTestPeers.every(peer=>{
  const p=peer.room.remoteParticipants.get(id)?.getTrackPublicationBySid(sid);
  return p?.isSubscribed&&p.track?.mediaStreamTrack.readyState==='live';
 }),id,sid);
 const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),source='data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><title>SmartTwin QA Presentation</title><body style="margin:0;background:#10344a;color:white;font:42px Arial;padding:5vw"><h1 style="color:#83e4ce">SMART-TWIN · PRESENTACIÓN</h1><p>Pantalla compartida en tiempo real</p><p>01 · Preparación &nbsp; 02 · Operación &nbsp; 03 · Resultados</p><h2 id="clock"></h2><script>setInterval(()=>clock.textContent=new Date().toISOString(),100)</script>');
 const presentationTab=async browser=>{
  const target=await browser.send('Target.createTarget',{url:source,background:true});
  // Chromium matches the disposable presentation by its title. A fixed
  // sleep can open the picker before the new tab has finished navigating.
  await browser.until(async()=>{
   const {targetInfo}=await browser.send('Target.getTargetInfo',{targetId:target.targetId});
   return targetInfo.title==='SmartTwin QA Presentation';
  },'The synthetic presentation tab did not load.',20000);
  await browser.send('Page.bringToFront');
  return target;
 };
 const target=await presentationTab(host);
 const camera=await guest.call(()=>({rig:context.cameraRig.position.toArray(),position:context.camera.position.toArray(),quaternion:context.camera.quaternion.toArray()}));
 const receiving=()=>{
  const s=context.studio, state=s.roomMedia.screen.state(), node=s.workshop.view.nodes.get(state.monitor?.panelId)?.node;
  const video=s.roomMedia.screen.element();
  return video?.readyState>=2 && video.videoWidth>0 && node?.userData.browserPanel.material.map===s.roomPresentation.videoTexture;
 };
 try{
  assert(!await host.evaluate('context.studio.roomMedia.screen.enabled'));await tap(host,'[data-session-action=screen]');
  await host.until(()=>host.evaluate('context.studio.roomMedia.screen.enabled&&!!context.studio.roomMedia.screen.state().trackSid'),'Native display did not publish: inspect screen diagnostics.',20000);
  report.screen=await host.call(()=>{const m=context.studio.roomMedia,e=m.screen.local;window.__screenNative=e.native;return{nativeCapture:true,settings:e.native.getSettings(),lease:m.screen.state(),cameraIndependent:!m.cameraEnabled,microphoneMuted:m.muted};});assert.equal(report.screen.settings.displaySurface,'browser','QA may capture only the disposable generated presentation tab.');assert(report.screen.microphoneMuted);
  await guest.until(()=>guest.call(receiving),'The remote monitor did not receive screen frames.',30000);
  report.screen.receiver=await guest.call(async()=>{const s=context.studio,v=s.roomMedia.screen.element(),state=s.roomMedia.screen.state(),entry=s.roomMedia.screen.tracks.get(state.trackSid),stats=await entry.track.getRTCStatsReport();let packets=0;stats.forEach(r=>{if(r.type==='inbound-rtp'&&(r.kind==='video'||r.mediaType==='video'))packets+=r.packetsReceived||0;});return{width:v.videoWidth,height:v.videoHeight,packets,monitor:state.monitor.panelId,floating:s.roomPresentation.object.visible,cameraStillEnabled:s.roomMedia.cameraEnabled,sourceCount:s.roomMedia.screen.tracks.size,gl:context.renderer.getContext().getError()};});assert(report.screen.receiver.packets>0&&report.screen.receiver.width>0&&report.screen.receiver.cameraStillEnabled);assert.equal(report.screen.receiver.monitor,report.screen.lease.monitor.panelId);assert(report.screen.receiver.monitor.startsWith('surface:browser:'));assert(!report.screen.receiver.floating);assert.equal(report.screen.receiver.gl,0);
  // Reproduce the stranded receiver while the other browser is already
  // presenting. Only this disposable browser's SDK event is injected; the
  // recovery then uses real DOM input, a fresh SFU join and real RTP frames.
  const priorReceiverSid=await guest.evaluate('context.studio.roomMedia.connection.localParticipant.sid');
  await guest.call(()=>{const m=context.studio.roomMedia;m.connection.emit(m.sdk.RoomEvent.Reconnecting);});
  await guest.until(()=>guest.call(()=>{const r=document.querySelector('[data-session-action=reconnect]');return r&&!r.hidden&&!r.disabled&&r.getBoundingClientRect().width>0;}),'Stalled receiver has no usable recovery action.');
  report.screen.receiverReconnect=await guest.call(()=>{
   const button=id=>document.querySelector('[data-session-action='+id+']');
   return{injectedStall:true,captureDisabled:['camera','screen','microphone'].every(id=>button(id)?.disabled),
    roomControlsUsable:['hand','participants','chat','session','leave'].every(id=>button(id)&&!button(id).disabled&&!button(id).hidden)};
  });
  assert(report.screen.receiverReconnect.captureDisabled&&report.screen.receiverReconnect.roomControlsUsable);
  await tap(guest,'[data-session-action=session]');
  assert(await guest.call(()=>[...document.querySelectorAll('.studio-session-actions button')].some(b=>b.textContent==='Personalizar mi avatar'&&!b.disabled&&b.getBoundingClientRect().width>0)));
  await guest.call(()=>context.studio.close());
  await tap(guest,'[data-session-action=reconnect]');
  await guest.until(()=>guest.call(sid=>{const m=context.studio.roomMedia;return m.status==='connected'&&m.connection.localParticipant.sid!==sid;},priorReceiverSid),'Receiver did not obtain a fresh media session.',45000);
  await guest.until(()=>guest.call(receiving),'Existing presentation did not resume after the receiver rejoined.',30000);
  Object.assign(report.screen.receiverReconnect,await guest.call(()=>{const m=context.studio.roomMedia;return{width:m.screen.element().videoWidth,muted:m.muted,cameraOff:!m.cameraEnabled,recoveryHidden:document.querySelector('[data-session-action=reconnect]').hidden,cameraControlEnabled:!document.querySelector('[data-session-action=camera]').disabled};}));assert(report.screen.receiverReconnect.width>0&&report.screen.receiverReconnect.muted&&report.screen.receiverReconnect.cameraOff&&report.screen.receiverReconnect.recoveryHidden&&report.screen.receiverReconnect.cameraControlEnabled);
  await tap(guest,'[data-session-action=camera]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.cameraEnabled'),'Explicit camera activation failed after receiver recovery.');
  const recoveredGuestId=await guest.evaluate('context.studio.client.user.id');await host.until(()=>host.call(id=>{const s=context.studio,v=s.roomMedia.videoElement(id),p=s.avatars.get(id)?.userData.presence;return v?.readyState>=2&&v.videoWidth>0&&p?.videoRoot?.visible&&!p.rig.root.visible;},recoveredGuestId),'Recovered camera did not replace the avatar in the other browser.',30000);report.screen.receiverReconnect.cameraReceived=true;
  const placed=await host.call(()=>context.studio.roomMedia.screen.place());
  await guest.until(()=>guest.call(expected=>{const s=context.studio, id=s.roomMedia.screen.state().monitor?.panelId,node=s.workshop.view.nodes.get(id)?.node;return id===expected.panelId&&node?.position.distanceTo({x:expected.position[0],y:expected.position[1],z:expected.position[2]})<.001;},placed.monitor),'Monitor placement did not replicate.');
  await guest.call(id=>{const m=context.studio.workshop.view.nodes.get(id).node,p=m.position.clone(),forward=m.getWorldDirection(p.clone()).multiplyScalar(5);context.cameraRig.position.copy(p).add(forward);context.cameraRig.position.y=0;context.cameraRig.quaternion.set(0,0,0,1);context.camera.position.set(0,p.y,0);context.cameraRig.updateMatrixWorld(true);context.camera.lookAt(p);context.studio.close();},placed.monitor.panelId);await delay(250);await shot(guest,'screen-world-monitor');
  await guest.call(()=>context.studio.open('rooms'));await tap(guest,'[data-room-screen-view]');await guest.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await delay(250);
  report.screen.expanded=await guest.call(()=>{const s=context.studio,dialog=document.querySelector('.studio-presentation-dialog'),r=dialog.getBoundingClientRect();return{sameElement:dialog.querySelector('video')===s.roomMedia.screen.element(),onlyOneSource:s.roomMedia.screen.tracks.size===1,visible:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,playing:!dialog.querySelector('video').paused,headerFits:dialog.querySelector('header').getBoundingClientRect().right<=r.right-5};});assert(Object.values(report.screen.expanded).every(Boolean));await shot(guest,'screen-mobile-expanded');await guest.call(()=>{context.studio.roomPresentation.closeExpanded();context.studio.close();});await guest.send('Emulation.clearDeviceMetricsOverride');
  await tap(host,'[data-session-action=screen]');await guest.until(()=>guest.call(id=>{const s=context.studio, state=s.roomMedia.screen.state(), node=s.workshop.view.nodes.get(id)?.node;return !state.presenterId&&!s.roomMedia.screen.element()&&state.monitor?.panelId===id&&node?.visible&&node.userData.browserPanel.material.map===node.userData.browserHomeMap;},placed.monitor.panelId),'Stopping did not restore the idle image on the same monitor.');assert.equal(await host.evaluate('window.__screenNative.readyState'),'ended');report.screen.stoppedSensor=true;report.screen.errorsAfterOwnStop=[...report.consoleErrors];
  await host.until(()=>host.evaluate('!context.studio.roomMedia.screen.pending'),'First stop did not finish.');await tap(host,'[data-session-action=screen]');await host.until(()=>host.evaluate('context.studio.roomMedia.screen.enabled&&!!context.studio.roomMedia.screen.state().trackSid'),'A new native display choice did not publish.',20000);
  const renewedScreenSid=await host.evaluate('context.studio.roomMedia.screen.state().trackSid');
  // Confirm the new publication reached every receiver before closing its
  // source. Otherwise this test only exercises cancelling negotiation, and
  // the SDK's deferred ontrack callbacks report a deliberately removed SID.
  await guest.until(async()=>await guest.call(sid=>context.studio.roomMedia.screen.element()?.readyState>=2&&context.studio.roomMedia.screen.state().trackSid===sid,renewedScreenSid)&&await allReceiving(report.room.hostId,renewedScreenSid),'The renewed screen did not reach all nine receivers.',30000);report.screen.nativeCloseReceivers=9;
  await host.send('Target.closeTarget',{targetId:target.targetId});
  await host.until(()=>host.evaluate('!context.studio.roomMedia.screen.enabled&&!context.studio.roomMedia.screen.state().presenterId'),'Closing the shared source did not end capture.',20000);await guest.until(()=>guest.evaluate('!context.studio.roomMedia.screen.element()&&!context.studio.roomMedia.screen.state().presenterId'),'Native capture end did not clear the receiver.');report.screen.nativeSourceCloseStops=true;report.screen.errorsAfterSourceClose=[...report.consoleErrors];assert(await guest.evaluate('context.studio.roomMedia.cameraEnabled'));assert(await host.evaluate('context.studio.roomMedia.muted'));report.screen.cameraAndMicIndependent=true;
  const guestSource=await presentationTab(guest);
  try{
   await tap(guest,'[data-session-action=screen]');await guest.until(()=>guest.evaluate('context.studio.roomMedia.screen.enabled&&!!context.studio.roomMedia.screen.state().trackSid'),'A regular participant could not share their screen.',20000);
   report.screen.guestPresenter=await guest.call(()=>{window.__guestScreenNative=context.studio.roomMedia.screen.local.native;return{settings:window.__guestScreenNative.getSettings(),cameraEnabled:context.studio.roomMedia.cameraEnabled,muted:context.studio.roomMedia.muted};});assert.equal(report.screen.guestPresenter.settings.displaySurface,'browser');assert(report.screen.guestPresenter.cameraEnabled&&report.screen.guestPresenter.muted);
   await host.until(()=>host.evaluate('context.studio.roomMedia.screen.element()?.readyState>=2'),'The creator did not receive the guest presentation.');
   const guestSid=await guest.evaluate('context.studio.roomMedia.screen.state().trackSid');
   await peers.until(()=>allReceiving(recoveredGuestId,guestSid),'The guest screen did not reach the other eight subscribers.',30000);report.screen.guestPresenter.receivers=9;
   await host.call(()=>context.studio.open('rooms'));await tap(host,'[data-room-screen-stop]');await guest.until(()=>guest.evaluate('!context.studio.roomMedia.screen.enabled&&window.__guestScreenNative.readyState==="ended"'),'Creator stop did not end the presenter physical capture.');await host.until(()=>host.evaluate('!context.studio.roomMedia.screen.element()'),'Creator stop left a screen video attached.');assert(await guest.evaluate('context.studio.roomMedia.cameraEnabled'));report.screen.creatorStoppedGuest=true;report.screen.errorsAfterCreatorStop=[...report.consoleErrors];await host.call(()=>context.studio.close());
  }finally{await guest.send('Target.closeTarget',{targetId:guestSource.targetId}).catch(()=>{});}

 }catch(error){report.screenFailure=await host.call(()=>{const m=context.studio.roomMedia;return{status:m.status,error:m.screen.error,pending:!!m.screen.pending,local:!!m.screen.local,state:m.screen.state(),permissions:m.connection?.localParticipant.permissions};}).catch(()=>null);throw error;
 }finally{await host.send('Target.closeTarget',{targetId:target.targetId}).catch(()=>{});await guest.send('Emulation.clearDeviceMetricsOverride').catch(()=>{});await guest.call(camera=>{context.studio.roomPresentation.closeExpanded();context.studio.close();context.cameraRig.position.fromArray(camera.rig);context.camera.position.fromArray(camera.position);context.camera.quaternion.fromArray(camera.quaternion);context.cameraRig.updateMatrixWorld(true);},camera).catch(()=>{});}
};
