import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{RoomMedia,RoomAudioCheck,ROOM_AUDIO_CAPTURE,ROOM_AUDIO_PUBLISH}=require('../support/load-room-presence.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(){
 const events=Object.fromEntries(['TrackSubscribed','TrackUnsubscribed','TrackMuted','TrackUnmuted','AudioPlaybackStatusChanged','Disconnected'].map(k=>[k,k])),removed=[],detached=[];let captures=0;
 const dom={createElement:()=>({paused:true,autoplay:false,remove(){removed.push(this);},play:async()=>{},setAttribute(){}}),body:{appendChild(){}}};
 class Room{constructor(options){this.options=options;this.events={};this.canPlaybackAudio=true;this.localParticipant={publishData:async()=>{},setMicrophoneEnabled:async enabled=>{if(enabled)captures++;},getTrackPublication:()=>null};}on(e,fn){this.events[e]=fn;}async connect(){}disconnect(){}async startAudio(){this.canPlaybackAudio=true;}async switchActiveDevice(kind,id){this.switched={kind,id};return true;}}
 const studio={client:{user:{id:'me'},capabilities:{roomRealtime:{enabled:true}},request:async(method,url,data)=>url.endsWith('/media')?{url:'ws://localhost:7880',token:'test'}:{voice:{...studio.room.voice,microphones:{me:{muted:data.action==='mute'}},revision:++studio.room.voice.revision}}},room:{id:'room',participants:[{id:'other',online:true}],voice:{microphones:{me:{muted:true}},requests:[],revision:1}},pose:()=>({position:[0,1.6,0],quaternion:[0,0,0,1]})},media=new RoomMedia(studio,{loadSDK:async()=>({Room,RoomEvent:events}),document:dom});
 const track=()=>{const element=dom.createElement('audio'),volumes=[];return{kind:'audio',volumes,attach:()=>element,detach:()=>{detached.push(element);return[element];},setVolume:v=>volumes.push(v),element};};return{media,studio,dom,track,removed,detached,get captures(){return captures;}};
}
test('voice publishes mono at 48 kbit/s with redundant audio, continuous packets and browser echo/noise processing',async()=>{
 assert.equal(ROOM_AUDIO_CAPTURE.sampleRate,48000);assert.equal(ROOM_AUDIO_CAPTURE.channelCount,1);assert(ROOM_AUDIO_CAPTURE.echoCancellation&&ROOM_AUDIO_CAPTURE.noiseSuppression&&ROOM_AUDIO_CAPTURE.autoGainControl);assert.equal(ROOM_AUDIO_PUBLISH.audioPreset.maxBitrate,48000);assert.equal(ROOM_AUDIO_PUBLISH.dtx,false);assert.equal(ROOM_AUDIO_PUBLISH.red,true);const f=fixture();await f.media.connect(f.studio.room);assert.deepEqual(f.media.connection.options.audioCaptureDefaults,ROOM_AUDIO_CAPTURE);assert.deepEqual(f.media.connection.options.publishDefaults,ROOM_AUDIO_PUBLISH);assert.equal(f.captures,0);f.media.disconnect();
});
test('subscriber changes stay separate from pose and voice publishing across reconnects',async()=>{
 const {media,studio}=fixture();
 try{
  for(let i=0;i<2;i++){
   assert(await media.connect(studio.room));
   assert.equal(media.connection.options.singlePeerConnection,false);
   assert(media.muted);
  }
 }finally{media.dispose();}
});
test('the first listen click unlocks blocked playback without muting the room or opening the microphone',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);f.media.connection.canPlaybackAudio=false;f.media.connection.events.AudioPlaybackStatusChanged();assert(f.media.playbackBlocked);assert.equal(f.media.listenLabel(),'Activar audio de la sala');await f.media.listen();assert(!f.media.playbackBlocked&&!f.media.deafened);assert.equal(f.captures,0);await f.media.listen();assert(f.media.deafened);await f.media.listen();assert(!f.media.deafened);f.media.disconnect();
});
test('a playback restriction does not prevent the user publishing their own explicitly enabled microphone',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);f.media.connection.startAudio=async()=>{throw Error('NotAllowedError');};await f.media.microphone();assert(!f.media.muted&&f.media.playbackBlocked);assert.equal(f.captures,1);f.media.disconnect();
});
test('replacement audio detaches the old player, ignores late old unsubscription and never plays self audio',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);const a=f.track(),b=f.track(),local=f.track();f.media.addAudio('other',a);f.media.addAudio('other',b);assert(f.detached.includes(a.element));assert.equal(f.media.audio.size,1);f.media.removeAudio('other',a);assert.equal(f.media.audio.get('other').track,b);f.media.addAudio('me',local);assert.equal(f.media.audio.size,1);f.media.tick();f.media.tick();assert.equal(b.volumes.length,1);f.media.setOutputVolume(.4);assert.equal(b.volumes.at(-1),.4);await f.media.listen();assert.equal(b.volumes.at(-1),0);f.media.disconnect();assert(f.detached.includes(b.element));
});
test('selecting the microphone while muted only changes the next capture device',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);await f.media.selectAudioDevice('audioinput','chosen-microphone');assert.deepEqual(f.media.connection.switched,{kind:'audioinput',id:'chosen-microphone'});assert.equal(f.captures,0);assert.deepEqual(f.media.captureAudioOptions().deviceId,{exact:'chosen-microphone'});f.media.disconnect();
});
test('server mute silences a retained remote publication immediately and does not remove its player',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);const t=f.track();f.media.addAudio('other',t);f.media.connection.events.TrackMuted({source:'microphone'},{identity:'other'});assert(f.media.audio.get('other').muted);assert.equal(t.volumes.at(-1),0);assert.equal(f.media.audio.size,1);f.media.connection.events.TrackUnmuted({source:'microphone'},{identity:'other'});assert.equal(t.volumes.at(-1),1);assert.equal(f.media.audio.size,1);f.media.disconnect();assert(ROOM_AUDIO_PUBLISH.stopMicTrackOnMute);
});
function checkFixture(){
 let stopped=0,plays=0,grants=0;const revoked=[],track={stop(){stopped++;},getSettings:()=>({...ROOM_AUDIO_CAPTURE})},stream={getTracks:()=>[track],getAudioTracks:()=>[track]};
 class Recorder{static isTypeSupported(){return true;}constructor(){this.state='inactive';this.mimeType='audio/webm;codecs=opus';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['local-fixture'])});this.onstop?.();}}
 const dom={createElement:()=>({play:async()=>{assert(stopped>0,'capture must stop before replay');plays++;},pause(){},removeAttribute(){},load(){},remove(){}})},mediaDevices={getUserMedia:async opts=>{grants++;assert.equal(opts.video,false);assert(opts.audio.echoCancellation);return stream;}},check=new RoomAudioCheck({document:dom,mediaDevices,Recorder,durationMs:5,urlAPI:{createObjectURL:()=> 'blob:local-test',revokeObjectURL:url=>revoked.push(url)}});return{check,stream,track,dom,revoked,get stopped(){return stopped;},get plays(){return plays;},get grants(){return grants;}};
}
test('the replay button follows capture completion immediately, even between level meter updates',async()=>{
 const {default:mount}=await import('../../apps/workspace/studio/RoomAudioControls.js');
 const {check}=checkFixture(),nodes=[],previous=globalThis.document;
 globalThis.document={createElement(){
  const node={dataset:{},options:[],appendChild(){},addEventListener(){},setAttribute(){}};
  nodes.push(node);return node;
 }};
 let unmount;
 try{
  unmount=mount({roomMedia:{audioCheck:check,muted:true,outputVolume:1}},document.createElement('aside'));
  const play=nodes.find(n=>Object.hasOwn(n.dataset,'roomAudioReplay'));
  assert.equal(play.disabled,true);
  await check.record();assert.equal(play.disabled,true);
  check.recorder.stop();
  assert.equal(check.status,'ready');assert.equal(play.disabled,false);
  check.cancel();assert.equal(play.disabled,true);
  unmount();unmount=null;
  await check.record();check.recorder.stop();
  assert.equal(play.disabled,true,'a detached panel must not receive new state');
 }finally{
  unmount?.();check.dispose();
  if(previous===undefined)delete globalThis.document;else globalThis.document=previous;
 }
});
test('the local three-second test stops capture before replay and deletes the recording on disposal',async()=>{
 const f=checkFixture();await f.check.record();assert.equal(f.check.status,'recording');assert.equal(f.plays,0);await delay(15);assert.equal(f.check.status,'ready');assert(f.stopped>0);assert.equal(f.check.stream,null);await f.check.play();assert.equal(f.plays,1);assert.equal(f.grants,1);f.check.dispose();assert(f.revoked.includes('blob:local-test'));assert.equal(f.check.resultURL,null);
});
test('leaving while microphone permission is pending stops a late stream without recording or playing it',async()=>{
 const f=checkFixture();let release;f.check.options.mediaDevices.getUserMedia=()=>new Promise(resolve=>release=resolve);const pending=f.check.record();f.check.dispose();release(f.stream);await pending;assert(f.stopped>0);assert.equal(f.check.status,'idle');assert.equal(f.check.recorder,undefined);assert.equal(f.plays,0);
});
test('leaving while switching the test speaker cancels late playback',async()=>{
 const f=checkFixture();let release;f.check.options.output=()=> 'speaker-id';f.dom.createElement=()=>({setSinkId:()=>new Promise(resolve=>release=resolve),play:async()=>{throw Error('late playback');},pause(){},removeAttribute(){},load(){},remove(){}});const pending=f.check.play(true);f.check.dispose();release();await pending;assert.equal(f.check.playing,false);assert.equal(f.check.player,null);assert.equal(f.grants,0);
});
test('audio diagnostics measure decoded energy and sample concealment over an interval',async()=>{
 const f=fixture();await f.media.connect(f.studio.room);const t=f.track();let read=0;t.getRTCStatsReport=async()=>{const n=++read;return new Map([['codec',{mimeType:'audio/opus'}],['stream',{id:'rtp',type:'inbound-rtp',kind:'audio',codecId:'codec',packetsReceived:100*n,packetsLost:n,jitter:.005,totalSamplesReceived:48000*n,concealedSamples:48*n,totalAudioEnergy:n,totalSamplesDuration:n,jitterBufferDelay:960*n,jitterBufferEmittedCount:48000*n}]]);};f.media.addAudio('other',t);const r=await f.media.audioDiagnostics(1);assert.equal(r.tracks.length,1);assert.equal(r.tracks[0].codec,'audio/opus');assert.equal(r.tracks[0].packets,100);assert.equal(r.tracks[0].jitterMs,5);assert.equal(r.tracks[0].bufferMs,20);assert.equal(r.tracks[0].rms,1);assert.equal(r.tracks[0].concealedPercent,.1);f.media.disconnect();
});
