import {validPose} from './PresenceAvatar.js';
import {validPresence} from './AvatarTracking.js';
import {ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH,RoomAudioCheck} from './RoomAudio.js';
import RoomScreenShare from './RoomScreenShare.js';

let sdkPromise;
export function loadRoomSDK(dom=document){
 if(!sdkPromise)sdkPromise=new Promise((resolve,reject)=>{
  const script=dom.createElement('script');script.src=new URL('packages/tools/collaboration/assets/livekit/dist/livekit-client.umd.js',dom.baseURI).href;script.async=true;
  const timer=setTimeout(()=>{script.remove();sdkPromise=null;reject(Error('No se pudo cargar el módulo local de salas.'));},15000);
  script.onload=()=>{clearTimeout(timer);if(window.LivekitClient)resolve(window.LivekitClient);else{sdkPromise=null;reject(Error('El módulo de salas no está disponible.'));}};script.onerror=()=>{clearTimeout(timer);sdkPromise=null;script.remove();reject(Error('No se pudo cargar el módulo local de salas.'));};dom.head.appendChild(script);
 });return sdkPromise;
}

/** The university's own SFU carries media and bounded ephemeral presence.
 * Existing authenticated Studio events retain machine/cargo authority. */
export default class RoomMedia {
 constructor(studio,options={}){this.studio=studio;this.options=options;this.status='disconnected';this.generation=0;this.muted=true;this.cameraEnabled=false;this.deafened=false;this.proximity=false;this.audio=new Map();this.videos=new Map();this.speakers=new Set();this.received=new Map();this.resetChat();this.sequence=0;this.lastPose=0;
  this.outputVolume=1;this.playbackBlocked=false;this.audioInputId='default';this.audioOutputId='default';this.audioCheck=new RoomAudioCheck({document:options.document,mediaDevices:options.mediaDevices,capture:()=>this.captureAudioOptions(),output:()=>this.audioOutputId});
  this.screen=new RoomScreenShare(this);this.subscriptionRetries=new Map();this.lastSubscriptionScan=-Infinity;
  this.networkWindow=options.window||(typeof window!=='undefined'?window:null);this.resume=()=>{if(studio.room&&['error','disconnected','reconnecting'].includes(this.status))this.connect(studio.room);};if(this.networkWindow&&this.networkWindow.addEventListener)this.networkWindow.addEventListener('online',this.resume);
 }
 changed(){if(this.options.onChange)this.options.onChange(this);if(this.studio.immersiveMenu)this.studio.immersiveMenu.dirty=true;}
 voiceState(){return this.studio.room&&this.studio.room.voice||{mode:'open',microphones:{},requests:[],revision:0};}
 isMuted(id){const microphones=this.voiceState().microphones;return !microphones||!microphones[id]||microphones[id].muted!==false;}
 syncVoice(value){
  if(!value||!this.studio.room)return;const old=this.voiceState();if(value.revision<old.revision)return;this.studio.room.voice=value;
  if(this.isMuted(this.studio.client.user&&this.studio.client.user.id)&&!this.muted){this.muted=true;if(this.connection)this.connection.localParticipant.setMicrophoneEnabled(false).catch(()=>{});}this.changed();
  if(this.cameraEnabled&&!(value.cameras&&value.cameras[this.studio.client.user.id]&&value.cameras[this.studio.client.user.id].enabled)){this.cameraEnabled=false;this.stopCamera(this.connection);this.changed();}this.screen.sync();
 }
 async voiceAction(action,participantId){
  const room=this.studio.room;if(!room)throw Error('Entra a una sala primero.');const generation=this.generation;
  const result=await this.studio.client.request('POST','/rooms/'+encodeURIComponent(room.id)+'/voice',{action,participantId});
  if(generation===this.generation&&this.studio.room&&this.studio.room.id===room.id)this.syncVoice(result.voice);return result.voice;
 }
 microphoneLabel(){return this.muted?'Activar micrófono':'Silenciar micrófono';}
 async hand(){return this.voiceAction(this.voiceState().requests.includes(this.studio.client.user.id)?'cancel':'request');}
 reconnect(){
  const room=this.studio.room;if(!room)return Promise.reject(Error('Entra a una sala primero.'));
  if(this.reconnectRequest&&this.reconnectRequest.roomId===room.id)return this.reconnectRequest.promise;
  const request={roomId:room.id};this.reconnectRequest=request;request.promise=this.connect(room).finally(()=>{if(this.reconnectRequest===request){this.reconnectRequest=null;this.changed();}});this.changed();return request.promise;
 }
 recovering(room,connection,generation,attempt){
  if(this.connection!==connection)return;this.status='reconnecting';this.screen.disconnected();this.changed();
  // The SDK may keep resuming a stale participant indefinitely. A bounded
  // fresh join obtains a new token and tears down the abandoned connection.
  if(this.reconnectTimer)return;this.reconnectTimer=setTimeout(()=>{this.reconnectTimer=null;if(generation===this.generation&&this.connection===connection&&this.studio.room&&this.studio.room.id===room.id&&this.status==='reconnecting')this.connect(this.studio.room,attempt+1);},this.options.reconnectTimeoutMs||20000);
 }
 restored(connection){
  if(this.connection!==connection)return;clearTimeout(this.reconnectTimer);this.reconnectTimer=null;clearTimeout(this.retryTimer);this.status='connected';this.error='';this.syncPlayback();this.reconcileSubscriptions();this.changed();this.startRequestedCamera().catch(()=>{});
 }
 reconcileSubscriptions(){
  if(this.status!=='connected'||!this.connection)return;const now=performance.now(),seen=new Set();this.lastSubscriptionScan=now;
  for(const participant of (this.connection.remoteParticipants||new Map()).values()){
   const id=participant.identity;if(!this.member(id))continue;
   for(const publication of (participant.trackPublications||new Map()).values()){
    const source=publication.source,track=publication.track,key=id+':'+publication.trackSid;
    if(!['camera','screen_share','microphone'].includes(source))continue;
    seen.add(key);
    if(!track){const prior=this.subscriptionRetries.get(key);if(publication.setSubscribed&&(!prior||prior.count<3&&now-prior.at>=3000)){this.subscriptionRetries.set(key,{at:now,count:prior?prior.count+1:1});try{publication.setSubscribed(true);}catch(_){/* The next bounded reconciliation can retry. */}}continue;}
    this.subscriptionRetries.delete(key);
    if(source==='camera'){const old=this.videos.get(id);if(!old||old.track!==track)this.addVideo(id,track,publication);else old.muted=!!publication.isMuted;}
    else if(source==='screen_share'){const old=this.screen.tracks.get(publication.trackSid);if(!old||old.track!==track)this.screen.add(id,track,publication);else old.muted=!!publication.isMuted;}
    else{const old=this.audio.get(id);if(!old||old.track!==track)this.addAudio(id,track);}
   }
  }
  for(const key of this.subscriptionRetries.keys())if(!seen.has(key))this.subscriptionRetries.delete(key);
 }
 retry(room,generation,attempt){
  clearTimeout(this.retryTimer);const delays=this.options.retryDelays||[1000,3000,8000,15000];if(!delays.length)return;
  this.status='reconnecting';this.changed();this.retryTimer=setTimeout(()=>{if(generation===this.generation&&this.studio.room&&this.studio.room.id===room.id)this.connect(room,Math.min(attempt+1,delays.length));},delays[Math.min(attempt,delays.length-1)]);
 }
 async connect(room,attempt=0){
  const cameraRequest=this.cameraRequestedRoomId===room.id?room.id:null,disconnected=this.disconnect(this.chatSession.roomId===room.id);this.chatSession.roomId=room.id;this.cameraRequestedRoomId=cameraRequest;const capabilities=this.studio.client.capabilities;if(!capabilities||!capabilities.roomRealtime||!capabilities.roomRealtime.enabled){this.status='unconfigured';this.changed();return false;}
  const generation=this.generation,current=()=>generation===this.generation;this.status='connecting';this.changed();
  try{
   if(disconnected&&typeof disconnected.then==='function'){let closeTimer;try{await Promise.race([disconnected,new Promise(resolve=>{closeTimer=setTimeout(resolve,2000);})]);}finally{clearTimeout(closeTimer);}if(!current())return false;}
   const [sdk,access]=await Promise.all([(this.options.loadSDK||loadRoomSDK)(),this.studio.client.request('POST','/rooms/'+encodeURIComponent(room.id)+'/media',{})]);if(!current())return false;
   // Keep pose and voice publishing independent of subscriber renegotiation
   // when several presenters replace camera and screen tracks in succession.
   const connection=new sdk.Room({singlePeerConnection:false,adaptiveStream:false,dynacast:false,audioCaptureDefaults:this.captureAudioOptions(),audioOutput:{deviceId:this.audioOutputId},publishDefaults:{...ROOM_AUDIO_PUBLISH}});this.connection=connection;this.roomId=room.id;this.sdk=sdk;
   const on=(event,fn)=>{if(event)connection.on(event,(...args)=>{if(current())fn(...args);});};
   on(sdk.RoomEvent.DataReceived,(data,participant,kind,topic)=>this.receive(data,participant,topic));
   on(sdk.RoomEvent.TrackSubscribed,(track,publication,participant)=>{if(track.kind==='video'){if(publication.source==='camera')this.addVideo(participant.identity,track,publication);else if(publication.source==='screen_share')this.screen.add(participant.identity,track,publication);return;}if(track.kind==='audio'&&(!publication.source||publication.source==='microphone'))this.addAudio(participant.identity,track);});
   on(sdk.RoomEvent.TrackPublished,(publication)=>{if(['camera','screen_share'].includes(publication.source)&&publication.setSubscribed)publication.setSubscribed(true);});
   on(sdk.RoomEvent.TrackUnsubscribed,(track,publication,participant)=>{if(publication.source==='screen_share')this.screen.remove(publication.trackSid,track);else if(track.kind==='video')this.removeVideo(participant.identity,track);else this.removeAudio(participant.identity,track);});
   on(sdk.RoomEvent.AudioPlaybackStatusChanged,()=>this.syncPlayback());
   on(sdk.RoomEvent.LocalAudioSilenceDetected,()=>{if(!this.muted){this.audioWarning='No se detecta señal del micrófono. Revisa el dispositivo en Audio y micrófono.';this.changed();}});
   on(sdk.RoomEvent.TrackMuted,(publication,participant)=>{const v=this.videos.get(participant.identity);if(publication.source==='screen_share'){this.screen.muted(publication.trackSid,true);if(participant.identity===this.studio.client.user.id&&this.screen.local&&this.screen.local.trackSid===publication.trackSid)this.screen.stop().catch(()=>{});}else if(publication.source==='camera'){if(v){v.muted=true;this.changed();}if(participant.identity===this.studio.client.user.id)this.cameraUnavailable();}else if(publication.source==='microphone'){const audio=this.audio.get(participant.identity);if(audio){audio.muted=true;this.applyAudioVolumes();}if(participant.identity===this.studio.client.user.id&&!this.muted){this.muted=true;this.changed();}}});
   on(sdk.RoomEvent.LocalTrackUnpublished,publication=>{if(publication.source==='camera')this.cameraUnavailable();else if(publication.source==='screen_share'&&this.screen.local&&(this.screen.local.trackSid===publication.trackSid||this.screen.local.track===publication.track))this.screen.stop({ended:true}).catch(()=>{});});
   on(sdk.RoomEvent.TrackUnmuted,(publication,participant)=>{const v=this.videos.get(participant.identity);if(publication.source==='screen_share')this.screen.muted(publication.trackSid,false);else if(publication.source==='camera'&&v){v.muted=false;this.changed();}else if(publication.source==='microphone'){const audio=this.audio.get(participant.identity);if(audio){audio.muted=false;this.applyAudioVolumes();}}});
   on(sdk.RoomEvent.ParticipantDisconnected,participant=>{const active=connection.remoteParticipants?.get(participant.identity);if(active?.sid&&participant.sid&&participant.sid!==active.sid)return;this.removeAudio(participant.identity);this.removeVideo(participant.identity);this.screen.removeParticipant(participant.identity);this.received.delete(participant.identity);this.speakers.delete(participant.identity);this.changed();});
   on(sdk.RoomEvent.ActiveSpeakersChanged,participants=>{this.speakers=new Set(participants.map(p=>p.identity));this.changed();});
   on(sdk.RoomEvent.Reconnecting,()=>this.recovering(room,connection,generation,attempt));on(sdk.RoomEvent.SignalReconnecting,()=>this.recovering(room,connection,generation,attempt));on(sdk.RoomEvent.Reconnected,()=>this.restored(connection));
   on(sdk.RoomEvent.SignalConnected,()=>{if(this.status==='reconnecting'&&connection.state==='connected')this.restored(connection);});
   on(sdk.RoomEvent.Disconnected,()=>{this.status='disconnected';this.muted=true;this.cameraEnabled=false;this.screen.disconnected();this.stopCamera(connection);this.audio.forEach((v,id)=>this.removeAudio(id));this.videos.forEach((v,id)=>this.removeVideo(id));this.received.clear();this.changed();this.retry(room,generation,attempt);});
   let timer;try{await Promise.race([connection.connect(access.url,access.token),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('La conexión de tiempo real tardó demasiado. Reintentando…')),this.options.connectTimeoutMs||25000);})]);}finally{clearTimeout(timer);}if(!current()){connection.disconnect();return false;}this.restored(connection);return true;
  }catch(error){if(current()){if(this.connection)this.connection.disconnect();this.error=error.message;this.status='error';this.muted=true;this.changed();if(![401,403,404].includes(error.status))this.retry(room,generation,attempt);}return false;}
 }
 cameraLabel(){return this.cameraEnabled?'Apagar cámara y volver al avatar':'Activar cámara como avatar';}
 requestCameraOnConnect(){if(!this.studio.room)throw Error('Entra a una sala primero.');this.cameraRequestedRoomId=this.studio.room.id;this.changed();return this.status==='connected'?this.startRequestedCamera():Promise.resolve(false);}
 async startRequestedCamera(){if(!this.studio.room||this.cameraRequestedRoomId!==this.studio.room.id||this.status!=='connected')return false;this.cameraRequestedRoomId=null;try{await this.camera(true);return this.cameraEnabled;}catch(error){this.error=error.message;this.changed();throw error;}}
 cameraUnavailable(){if(!this.cameraEnabled)return;this.cameraEnabled=false;this.removeVideo(this.studio.client.user.id);this.error='La cámara dejó de enviar video. Puedes volver a activarla desde la barra.';this.changed();this.voiceAction('camera-off').catch(()=>{});}
 addVideo(id,track,publication={}){this.removeVideo(id);const dom=this.options.document||document,prepared=dom.createElement&&dom.createElement('video');if(prepared){prepared.autoplay=true;prepared.muted=true;prepared.playsInline=true;prepared.setAttribute('playsinline','');}const element=track.attach(prepared);element.hidden=false;element.className='studio-room-video-source';element.autoplay=true;element.muted=true;element.playsInline=true;element.setAttribute('playsinline','');dom.body.appendChild(element);if(element.play)element.play().catch(()=>{});const entry={track,element,muted:!!publication.isMuted,retries:0};this.videos.set(id,entry);
  const retry=()=>{entry.timer=setTimeout(()=>{if(this.videos.get(id)!==entry||this.status!=='connected'||element.readyState>=2||entry.muted)return;const cameras=this.voiceState().cameras;if(cameras&&cameras[id]&&cameras[id].enabled&&publication.setSubscribed){publication.setSubscribed(true);if(element.play)element.play().catch(()=>{});}if(++entry.retries<3)retry();},this.options.videoRetryMs||3000);};if(id!==this.studio.client.user.id&&publication.setSubscribed)retry();this.changed();}
 removeVideo(id,track){const entry=this.videos.get(id);if(entry&&(!track||entry.track===track)){clearTimeout(entry.timer);entry.track.detach().forEach(node=>node.remove());entry.element.remove();this.videos.delete(id);}}
 videoElement(id){const entry=this.videos.get(id),cameras=this.voiceState().cameras,allowed=!cameras||cameras[id]&&cameras[id].enabled;return entry&&!entry.muted&&allowed?entry.element:null;}
 async stopCamera(connection,release=false){const id=this.studio.client.user&&this.studio.client.user.id;if(id)this.removeVideo(id);if(!connection)return;const publication=connection.localParticipant.getTrackPublication&&connection.localParticipant.getTrackPublication(this.sdk&&this.sdk.Track?this.sdk.Track.Source.Camera:'camera'),track=publication&&(publication.track||publication.videoTrack);if(track){try{if(release)await connection.localParticipant.unpublishTrack(track,true);else await connection.localParticipant.setCameraEnabled(false);}catch(_){track.stop();}}}
 async camera(requested){
  if(this.cameraPending)return this.cameraPending;if(this.status!=='connected')throw Error('Conecta la sala antes de activar la cámara.');
  const connection=this.connection,generation=this.generation,enabled=typeof requested==='boolean'?requested:!this.cameraEnabled,id=this.studio.client.user.id,allowed=()=>{const cameras=this.voiceState().cameras;return !cameras||!!(cameras[id]&&cameras[id].enabled);};this.cameraRequestedRoomId=null;if(enabled===this.cameraEnabled)return;
  const pending=(async()=>{if(!enabled){this.cameraEnabled=false;this.changed();await this.stopCamera(connection);if(generation===this.generation)await this.voiceAction('camera-off');return;}
   try{await this.voiceAction('camera-on');if(generation!==this.generation||!allowed())return;
    const source=this.sdk&&this.sdk.Track?this.sdk.Track.Source.Camera:'camera',wireSource=this.sdk&&this.sdk.Track&&this.sdk.Track.sourceToProto?this.sdk.Track.sourceToProto(source):source,start=performance.now();while(connection.localParticipant.permissions&&(connection.localParticipant.permissions.canPublish===false||connection.localParticipant.permissions.canPublishSources&&!connection.localParticipant.permissions.canPublishSources.includes(wireSource))){if(generation!==this.generation||!allowed())return;if(performance.now()-start>3500)throw Error('No se pudo autorizar tu cámara. Intenta de nuevo.');await new Promise(resolve=>setTimeout(resolve,50));}
    const publication=await connection.localParticipant.setCameraEnabled(true,{resolution:{width:480,height:360,frameRate:15},facingMode:'user'},{videoCodec:'vp8',simulcast:false,videoEncoding:{maxBitrate:300000,maxFramerate:15}});
    const track=publication&&(publication.track||publication.videoTrack);if(generation!==this.generation||!allowed()){await this.stopCamera(connection,generation!==this.generation);if(generation!==this.generation&&track)track.stop();return;}if(!track||publication.isMuted||track.mediaStreamTrack&&track.mediaStreamTrack.readyState==='ended')throw Error('No se pudo abrir la cámara. Intenta de nuevo.');this.error='';this.cameraEnabled=true;this.addVideo(this.studio.client.user.id,track,publication);this.changed();
   }catch(error){await this.stopCamera(connection);if(generation===this.generation){this.cameraEnabled=false;await this.voiceAction('camera-off').catch(()=>{});this.changed();}throw Error(error.name==='NotAllowedError'?'No se autorizó la cámara. Se conserva tu avatar 3D.':error.message);}
  })().finally(()=>{if(this.cameraPending===pending)this.cameraPending=null;});this.cameraPending=pending;return pending;
 }
 async microphone(){
  if(this.status!=='connected')throw Error('Conecta la sala de tiempo real antes de activar el micrófono.');
  if(this.microphonePending)return this.microphonePending;const generation=this.generation,enabled=this.muted,connection=this.connection;
  // Start playback inside the original click gesture, before the HTTP grant.
  // Safari/iOS can reject a resume initiated only after an awaited request.
  const audioStart=enabled?this.resumeAudio():Promise.resolve(true);if(enabled)this.audioCheck.cancel();
  const pending=(async()=>{
   const id=this.studio.client.user.id;
   if(!enabled){this.muted=true;this.changed();await connection.localParticipant.setMicrophoneEnabled(false);if(generation===this.generation)await this.voiceAction('mute');return true;}
   try{
    await this.voiceAction('unmute');if(generation!==this.generation||this.isMuted(id))return;
    await audioStart;if(generation!==this.generation)return;
    const microphoneSource=this.sdk&&this.sdk.Track?this.sdk.Track.Source.Microphone:'microphone',wireSource=this.sdk&&this.sdk.Track&&this.sdk.Track.sourceToProto?this.sdk.Track.sourceToProto(microphoneSource):microphoneSource,start=performance.now();while(connection.localParticipant.permissions&&(connection.localParticipant.permissions.canPublish===false||connection.localParticipant.permissions.canPublishSources&&!connection.localParticipant.permissions.canPublishSources.includes(wireSource))){if(generation!==this.generation||this.isMuted(id))return;if(performance.now()-start>3500)throw Error('No se pudo activar el micrófono. Intenta de nuevo.');await new Promise(resolve=>setTimeout(resolve,50));}
    if(this.isMuted(id))return;await connection.localParticipant.setMicrophoneEnabled(true);
    if(generation!==this.generation||this.isMuted(id)){await connection.localParticipant.setMicrophoneEnabled(false);return;}this.muted=false;this.audioWarning='';this.changed();return true;
   }catch(error){await connection.localParticipant.setMicrophoneEnabled(false).catch(()=>{});if(generation===this.generation){this.muted=true;await this.voiceAction('mute').catch(()=>{});this.changed();}throw error;}
  })().finally(()=>{if(this.microphonePending===pending)this.microphonePending=null;});this.microphonePending=pending;return pending;
 }
 captureAudioOptions(){return{...ROOM_AUDIO_CAPTURE,...(this.audioInputId!=='default'?{deviceId:{exact:this.audioInputId}}:{})};}
 syncPlayback(){this.playbackBlocked=!!this.connection&&this.connection.canPlaybackAudio===false;this.changed();}
 async resumeAudio(){const connection=this.connection,generation=this.generation;if(!connection)return false;try{await connection.startAudio();if(generation!==this.generation)return false;this.syncPlayback();return !this.playbackBlocked;}catch(_){if(generation===this.generation){this.playbackBlocked=true;this.changed();}return false;}}
 listenLabel(){return this.playbackBlocked&&!this.deafened?'Activar audio de la sala':this.deafened?'Activar escucha':'Silenciar escucha';}
 async listen(){if(this.deafened||this.playbackBlocked){if(await this.resumeAudio())this.deafened=false;}else this.deafened=true;this.applyAudioVolumes();this.changed();}
 addAudio(id,track){if(id===this.studio.client.user.id)return;this.removeAudio(id);const dom=this.options.document||document,prepared=dom.createElement&&dom.createElement('audio');if(prepared)prepared.autoplay=true;const element=track.attach(prepared);element.hidden=true;element.autoplay=true;dom.body.appendChild(element);this.audio.set(id,{track,element,volume:null,muted:!!track.isMuted});this.applyAudioVolumes();this.syncPlayback();this.changed();}
 removeAudio(id,track){const entry=this.audio.get(id);if(entry&&(!track||entry.track===track)){entry.track.detach().forEach(node=>node.remove());entry.element.remove();this.audio.delete(id);}}
 setOutputVolume(value){if(!Number.isFinite(value))return;this.outputVolume=Math.max(0,Math.min(1,value));this.applyAudioVolumes();}
 applyAudioVolumes(){const now=performance.now(),dt=this.lastAudioVolume?Math.min(.25,(now-this.lastAudioVolume)/1000):.1;this.lastAudioVolume=now;const local=this.studio.pose&&this.studio.pose();for(const [id,entry]of this.audio){const received=this.received.get(id),member=this.member(id),remote=received&&now-received.at<2000?received.pose:member&&member.pose;let volume=!member||this.deafened||entry.muted?0:this.outputVolume;if(volume&&this.proximity&&local&&remote){const d=Math.hypot(...local.position.map((n,i)=>n-remote.position[i]));volume*=d<=2?1:d>=15?0:Math.pow((15-d)/13,2);}const prior=entry.volume;if(volume>0&&this.proximity&&Number.isFinite(prior))volume=prior+(volume-prior)*(1-Math.exp(-10*dt));if(!Number.isFinite(prior)||Math.abs(volume-prior)>.004||volume===0&&prior!==0){entry.track.setVolume(volume);entry.volume=volume;}}}
 async audioDevices(){const devices=this.options.mediaDevices||(typeof navigator!=='undefined'&&navigator.mediaDevices);if(!devices||!devices.enumerateDevices)throw Error('Este navegador no permite listar dispositivos de audio.');return(await devices.enumerateDevices()).filter(d=>['audioinput','audiooutput'].includes(d.kind)).slice(0,64);}
 async selectAudioDevice(kind,id){if(!['audioinput','audiooutput'].includes(kind)||typeof id!=='string'||id.length>512)throw Error('Dispositivo de audio inválido.');this.audioCheck.cancel();if(this.connection){const switched=await this.connection.switchActiveDevice(kind,id);if(switched===false)throw Error('No se pudo cambiar el dispositivo de audio.');}if(kind==='audioinput')this.audioInputId=id;else this.audioOutputId=id;this.audioWarning='';}
 async audioDiagnostics(interval=1000){
  const generation=this.generation,collect=async()=>{
   const rows=new Map();for(const [id,entry]of this.audio){
    if(!entry.track.getRTCStatsReport)continue;const stats=await entry.track.getRTCStatsReport();if(!stats)continue;
    stats.forEach(row=>{if(row.type==='inbound-rtp'&&(row.kind==='audio'||row.mediaType==='audio')){const codec=stats.get(row.codecId);rows.set(id+':'+row.id,{...row,id,codec:codec&&codec.mimeType});}});
   }return rows;
  },before=await collect();
  await new Promise(resolve=>setTimeout(resolve,interval));if(generation!==this.generation)return{cancelled:true,tracks:[]};
  const after=await collect(),tracks=[];for(const [key,row]of after){
   const old=before.get(key);if(!old)continue;
   const delta=field=>Math.max(0,(row[field]||0)-(old[field]||0)),packets=delta('packetsReceived'),lost=delta('packetsLost'),samples=delta('totalSamplesReceived'),duration=delta('totalSamplesDuration'),emitted=delta('jitterBufferEmittedCount');
   tracks.push({id:row.id,codec:row.codec,packets,lost,lossPercent:100*lost/Math.max(1,packets+lost),jitterMs:(row.jitter||0)*1000,bufferMs:emitted?delta('jitterBufferDelay')/emitted*1000:null,concealedPercent:samples?delta('concealedSamples')/samples*100:null,rms:duration?Math.sqrt(delta('totalAudioEnergy')/duration):0});
  }
  const publication=this.connection&&this.connection.localParticipant.getTrackPublication&&this.connection.localParticipant.getTrackPublication('microphone'),source=publication&&publication.track&&publication.track.mediaStreamTrack;
  return{playbackBlocked:this.playbackBlocked,deafened:this.deafened,volume:this.outputVolume,microphone:this.muted?'muted':'active',capture:source&&source.getSettings&&source.getSettings(),tracks};
 }
 member(id){const room=this.studio.room;return room&&room.participants&&room.participants.find(person=>person.id===id&&person.online);}
 recording(){
  const job=this.studio.ctx?.sceneCapture?.record;
  return !!(job?.started && !job.stopping && job.pausedAt==null);
 }
 recordingPeer(now=performance.now()){
  if(this.status!=='connected')return null;
  for(const [id,peer] of this.received){
   if(peer.recording && now-peer.at<2500 && this.member(id))return this.member(id);
  }
  return null;
 }
 receive(bytes,participant,topic){
  if(!participant||participant.identity===(this.studio.client.user&&this.studio.client.user.id)||!this.member(participant.identity)||bytes.byteLength>14000)return;
  const peer=this.connection&&this.connection.remoteParticipants&&this.connection.remoteParticipants.get(participant.identity);if(peer&&peer.sid&&participant.sid&&peer.sid!==participant.sid)return;
  let value;try{value=JSON.parse(new TextDecoder().decode(bytes));}catch(_){return;}if(!value||typeof value!=='object'||Array.isArray(value))return;const id=participant.identity,now=performance.now();
  if(topic==='st.pose.v1'){
   if(!Number.isSafeInteger(value.sequence)||value.sequence<0||!validPresence(value.pose))return;const stream=participant.sid||id,prior=this.received.get(id);if(prior&&prior.stream===stream&&value.sequence<=prior.sequence)return;
   for(const side of ['left','right'])if(value.pose[side]&&!validPose(value.pose[side]))return;this.received.set(id,{stream,pose:value.pose,sequence:value.sequence,at:now,muted:value.muted!==false,recording:value.recording===true});
   const avatar=this.studio.avatars.get(id);if(avatar&&avatar.userData.presence)avatar.userData.presence.receive(value.pose,now);
  }else if(topic==='st.chat.v1'&&!this.studio.room.chatEnabled&&typeof value.text==='string'&&value.text.trim()&&value.text.length<=400){
   if(this.chat.some(row=>row.id===id&&now-row.at<500))return;
   this.receiveChat([{id,name:this.member(id).displayName,text:value.text.trim(),at:now}]);
  }else if(topic==='st.grab.v1'&&this.studio.sharedGrabs){this.studio.sharedGrabs.receiveVisual(value,id,participant.sid||id);
  }else if(topic==='st.workshop.v1'&&this.studio.workshop){this.studio.workshop.receiveVisual(value,id,participant.sid||id);
  }else if(topic==='st.workshop.board.v1'&&this.studio.workshop){this.studio.workshop.receiveBoardUpdate(value.revision);
  }else if(topic==='st.visual.v1'&&id===this.studio.room.hostId&&this.options.onVisual)this.options.onVisual(value,participant.sid||participant.identity);
 }
 publish(value,topic,reliable=false){if(this.status!=='connected'||!this.connection)return;const bytes=new TextEncoder().encode(JSON.stringify(value));if(bytes.byteLength>14000)return;return this.connection.localParticipant.publishData(bytes,{reliable,topic});}
 resetChat(){
  this.chat=[];this.unread=0;this.lastChat=-Infinity;this.chatSession={roomId:null};
 }
 get canChat(){return !!this.studio.room&&(this.studio.room.chatEnabled||this.status==='connected');}
 receiveChat(messages){
  if(!messages?.length||!this.studio.room)return;
  const me=this.studio.client.user?.id,received=new Set(this.chat.map(row=>row.mid));
  let changed=false;
  for(const row of messages){
   if(row.mid&&received.has(row.mid))continue;
   if(row.mid)received.add(row.mid);
   this.chat.push(row);changed=true;
   if(row.id!==me)this.unread=Math.min(40,this.unread+1);
  }
  if(!changed)return;
  // The poll and the POST acknowledgement can arrive in either order.
  this.chat.sort((a,b)=>a.at-b.at||(a.order||0)-(b.order||0));
  this.chat=this.chat.slice(-40);this.changed();
 }
 async send(text){
  const room=this.studio.room,user=this.studio.client.user,session=this.chatSession;
  const value=typeof text==='string'?text.trim():'';
  if(!user||!this.canChat)throw Error('Conecta la sala para enviar mensajes.');
  if(!value||value.length>400)throw Error('Escribe un mensaje de hasta 400 caracteres.');
  if(session.sending)throw Error('Espera a que termine el envío anterior.');
  session.sending=true;
  try{
   let message;
   if(room.chatEnabled){
    if(session.draft!==value){
     session.draft=value;session.nonce=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    }
    const result=await this.studio.client.request('POST','/rooms/'+encodeURIComponent(room.id)+'/chat',{text:value,nonce:session.nonce});
    if(!result.message?.mid||result.message.id!==user.id)throw Error('La sala no confirmó el envío.');
    message=result.message;session.draft=null;
   }else{
    // Compatibility with servers that only advertise the WebRTC data channel.
    if(performance.now()-this.lastChat<750)throw Error('Espera un momento para enviar otro mensaje.');
    await this.publish({text:value},'st.chat.v1',true);
    this.lastChat=performance.now();message={id:user.id,name:user.displayName,text:value,at:this.lastChat};
   }
   if(this.chatSession!==session||this.studio.room?.id!==room.id||this.studio.client.user?.id!==user.id)return false;
   this.receiveChat([message]);return true;
  }finally{session.sending=false;}
 }
 tick(){
  if(this.status!=='connected')return;const now=performance.now();if(now-this.lastPose>=66){this.lastPose=now;const pose=this.studio.pose();if(validPose(pose))this.publish({sequence:++this.sequence,pose,muted:this.muted,recording:this.recording()},'st.pose.v1').catch(()=>{});}
  if(now-this.lastSubscriptionScan>=1500)this.reconcileSubscriptions();this.applyAudioVolumes();
 }
 disconnect(keepChat=false){clearTimeout(this.retryTimer);clearTimeout(this.reconnectTimer);this.reconnectTimer=null;this.subscriptionRetries.clear();this.lastSubscriptionScan=-Infinity;this.generation++;this.screen.disconnected();this.audioCheck.cancel();this.playbackBlocked=false;this.audioWarning='';this.cameraRequestedRoomId=null;this.microphonePending=null;this.cameraPending=null;this.status='disconnected';this.muted=true;this.cameraEnabled=false;this.error='';let stopped;if(this.connection){const connection=this.connection;this.connection=null;this.stopCamera(connection,true);try{stopped=connection.disconnect();if(stopped&&stopped.catch)stopped=stopped.catch(()=>{});}catch(_){/* A failed close must not strand a fresh join. */}}this.audio.forEach((v,id)=>this.removeAudio(id));this.videos.forEach((v,id)=>this.removeVideo(id));this.received.clear();this.speakers.clear();if(!keepChat)this.resetChat();this.roomId=null;this.changed();return stopped;}
 dispose(){this.disconnect();if(this.networkWindow&&this.networkWindow.removeEventListener)this.networkWindow.removeEventListener('online',this.resume);}
}
