/** A display capture is always a new, explicit browser choice. It never
 * replaces a camera, opens a microphone, or resumes after reconnecting. */
export default class RoomScreenShare {
 constructor(media){this.media=media;this.tracks=new Map();this.local=null;this.pending=null;this.error='';}
 state(){return this.media.voiceState().presentation||{presenterId:null,shareId:null,trackSid:null,monitor:null};}
 canShare(){const m=this.media,devices=m.options.mediaDevices||(typeof navigator!=='undefined'&&navigator.mediaDevices),nav=m.options.navigator||(typeof navigator!=='undefined'?navigator:{});return!!(devices&&devices.getDisplayMedia)&&!(m.studio.ctx&&m.studio.ctx.vrMode)&&!(nav.userAgentData&&nav.userAgentData.mobile)&&!/Android|iPhone|iPad|iPod/i.test(nav.userAgent||'')&&!(nav.platform==='MacIntel'&&nav.maxTouchPoints>1);}
 get enabled(){return!!this.local&&this.local.published&&!this.local.cancelled;}
 label(){return this.enabled?'Dejar de compartir pantalla':this.pending?'Preparando pantalla…':'Compartir pantalla';}
 monitorPose(){const pose=this.media.studio.pose&&this.media.studio.pose()||{position:[0,1.6,0],quaternion:[0,0,0,1]},[x,y,z,w]=pose.quaternion;let fx=-2*(x*z+w*y),fz=-(1-2*(x*x+y*y)),length=Math.hypot(fx,fz);if(length<.01){fx=0;fz=-1;length=1;}fx/=length;fz/=length;const yaw=Math.atan2(-fx,-fz);return{position:[pose.position[0]+fx*3.5,pose.position[1]+.16,pose.position[2]+fz*3.5],quaternion:[0,Math.sin(yaw/2),0,Math.cos(yaw/2)]};}
 async command(action,data={},entry=null){const m=this.media,roomId=entry?entry.roomId:m.studio.room&&m.studio.room.id,generation=entry?entry.generation:m.generation;if(!roomId)throw Error('Entra a una sala primero.');const result=await m.studio.client.request('POST','/rooms/'+encodeURIComponent(roomId)+'/voice',{action,...data});if(m.generation===generation&&m.studio.room&&m.studio.room.id===roomId)m.syncVoice(result.voice);return result.voice.presentation;}
 async place(){
  const generation=this.media.generation;
  const state=await this.command('screen-place',{monitor:this.monitorPose()});
  if(generation===this.media.generation){this.targetPanelId=undefined;this.media.studio.workshop?.poll();}
  return state;
 }
 sync(){const state=this.state(),entry=this.local;if(entry&&entry.shareId&&(state.shareId!==entry.shareId||state.presenterId!==this.media.studio.client.user.id))this.stop({notify:false}).catch(()=>{});}
 add(id,track,publication){const sid=publication.trackSid;if(!sid)return;this.remove(sid);const dom=this.media.options.document||document,prepared=dom.createElement('video');prepared.autoplay=true;prepared.muted=true;prepared.playsInline=true;prepared.setAttribute('playsinline','');const element=track.attach(prepared);element.className='studio-room-video-source';element.hidden=false;dom.body.appendChild(element);if(element.play)element.play().catch(()=>{});this.tracks.set(sid,{id,track,publication,element,muted:!!publication.isMuted});this.media.changed();}
 remove(sid,track){const entry=this.tracks.get(sid);if(entry&&(!track||entry.track===track)){entry.track.detach().forEach(node=>node.remove());entry.element.remove();this.tracks.delete(sid);this.media.changed();}}
 removeParticipant(id){for(const [sid,entry]of this.tracks)if(entry.id===id)this.remove(sid);}
 muted(sid,value){const entry=this.tracks.get(sid);if(entry){entry.muted=value;this.media.changed();}}
 element(){const state=this.state(),entry=state.trackSid&&this.tracks.get(state.trackSid);return entry&&entry.id===state.presenterId&&!entry.muted?entry.element:null;}
 async stop({notify=true,ended=false}={}){
  const entry=this.local;if(!entry)return;this.local=null;clearInterval(entry.refresh);entry.cancelled=true;if(entry.native&&entry.ended)entry.native.removeEventListener('ended',entry.ended);if(entry.native&&entry.native.readyState!=='ended')entry.native.stop();if(entry.trackSid)this.remove(entry.trackSid);this.media.changed();
  try{if(entry.published&&!ended)await entry.connection.localParticipant.unpublishTrack(entry.track,true);else if(!ended)entry.track.stop();}catch(_){entry.track.stop();}
  if(entry.shareId&&notify)await this.command('screen-off',{shareId:entry.shareId},entry).catch(()=>{});
 }
 async stopPresentation(){const state=this.state();if(this.local)return this.stop();if(state.shareId)return this.command('screen-off',{shareId:state.shareId});}
 async presentSlides(canvas,panelId){
  const m=this.media;
  if(this.local||this.pending||this.state().presenterId)throw Error('Ya hay una presentación en curso.');
  if(m.status!=='connected')throw Error('Conecta la sala antes de presentar.');
  if(!canvas.captureStream||!m.sdk.LocalVideoTrack)throw Error('Este dispositivo no puede emitir las diapositivas.');
  const [track]=canvas.captureStream(5).getVideoTracks();
  if(!track)throw Error('No se pudo preparar la presentación.');
  try{
   const video=new m.sdk.LocalVideoTrack(track,undefined,true);
   await this.publish(Promise.resolve([video]),panelId,canvas);
  }catch(error){track.stop();throw error;}
 }
 async toggle(panelId=this.targetPanelId){
  if(this.enabled)return this.stop();if(this.pending)return this.pending;const m=this.media;if(m.status!=='connected')throw Error('Conecta la sala antes de compartir pantalla.');if(!this.canShare())throw Error('Comparte desde un PC con un navegador compatible y una conexión segura.');if(this.state().presenterId)throw Error('Ya hay una presentación en curso.');
  // The SDK calls getDisplayMedia synchronously here, within the click. Do not
  // put an awaited HTTP request or SDK load before the browser's picker.
  const capture=m.sdk.createLocalScreenTracks({audio:false,resolution:{width:1920,height:1080,frameRate:15},selfBrowserSurface:'exclude',surfaceSwitching:'include'});
  return this.publish(capture,panelId);
 }
 // Local slides and display capture share the same room grant and single-presenter lock.
 publish(capture,panelId,canvas){
  const m=this.media,generation=m.generation,connection=m.connection,roomId=m.studio.room.id;
  const pending=(async()=>{let entry;
   try{
    const tracks=await capture,track=tracks.find(t=>t.kind==='video');for(const extra of tracks)if(extra!==track)extra.stop();if(!track)throw Error('No se recibió una imagen de pantalla.');
    entry={track,canvas,native:track.mediaStreamTrack,connection,generation,roomId,published:false,cancelled:false};if(generation!==m.generation){track.stop();return;}this.local=entry;entry.ended=()=>{if(this.local===entry)this.stop({ended:true}).catch(()=>{});};entry.native.addEventListener('ended',entry.ended);entry.native.contentHint='detail';
    if(entry.native.readyState==='ended')throw Error('La captura de pantalla ya terminó.');
    const state=await this.command('screen-on',{monitor:this.monitorPose(),panelId},entry);entry.shareId=state&&state.shareId;
    if(generation!==m.generation||entry.cancelled){if(entry.shareId)await this.command('screen-off',{shareId:entry.shareId},entry).catch(()=>{});track.stop();return;}
    this.targetPanelId=undefined;
    m.studio.workshop?.poll();
    const source=m.sdk.Track.Source.ScreenShare,wire=m.sdk.Track.sourceToProto?m.sdk.Track.sourceToProto(source):source,start=performance.now();while(connection.localParticipant.permissions&&(connection.localParticipant.permissions.canPublish===false||connection.localParticipant.permissions.canPublishSources&&!connection.localParticipant.permissions.canPublishSources.includes(wire))){if(entry.cancelled||generation!==m.generation)break;if(performance.now()-start>3500)throw Error('No se pudo autorizar la presentación. Intenta de nuevo.');await new Promise(resolve=>setTimeout(resolve,50));}
    if(entry.cancelled||generation!==m.generation){track.stop();return;}
    const publication=await connection.localParticipant.publishTrack(track,{source,name:'Presentación de pantalla',stream:'presentation',videoCodec:'vp8',simulcast:false,screenShareEncoding:{maxBitrate:2500000,maxFramerate:15},degradationPreference:'maintain-resolution'});entry.published=true;entry.trackSid=publication.trackSid;
    if(entry.cancelled||generation!==m.generation){await connection.localParticipant.unpublishTrack(track,true).catch(()=>track.stop());if(entry.shareId)await this.command('screen-off',{shareId:entry.shareId},entry).catch(()=>{});return;}
    // Keep a static slide visible to participants who join mid-presentation.
    if(canvas){
     const send=()=>{
      const g=canvas.getContext('2d');
      g.save();g.resetTransform();g.drawImage(canvas,0,0,1,1,0,0,1,1);g.restore();
      entry.native.requestFrame?.();
     };
     send();entry.refresh=setInterval(send,1000);
    }
    this.add(m.studio.client.user.id,track,publication);await this.command('screen-ready',{shareId:entry.shareId,trackSid:entry.trackSid},entry);this.error='';m.changed();
   }catch(error){if(entry&&this.local===entry)await this.stop();else if(entry)entry.track.stop();if(generation!==m.generation)return;this.error=error.name==='NotAllowedError'?'No se compartió ninguna pantalla. Puedes elegirla de nuevo cuando quieras.':error.message;m.changed();if(error.name!=='NotAllowedError')throw error;
   }
  })().finally(()=>{if(this.pending===pending)this.pending=null;m.changed();});this.pending=pending;m.changed();return pending;
 }
 disconnected(){this.stop().catch(()=>{});this.pending=null;this.targetPanelId=undefined;for(const sid of [...this.tracks.keys()])this.remove(sid);this.error='';}
}
