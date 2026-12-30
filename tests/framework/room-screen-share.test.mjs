import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three'),{RoomMedia,RoomScreenShare,RoomPresentationView}=require('../support/load-room-presence.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(){
 const calls=[],dom={createElement(tag){return{tag,children:[],getContext:()=>null,setAttribute(){},addEventListener(){},play:async()=>{},focus(){dom.activeElement=this;},remove(){this.parentNode?.children.splice(this.parentNode.children.indexOf(this),1);this.parentNode=null;},appendChild(node){node.remove?.();this.children.push(node);node.parentNode=this;},set textContent(value){this.children.forEach(n=>n.parentNode=null);this.children=[];},get textContent(){return'';}};}};dom.body=dom.createElement('body');
 const native=new EventTarget();Object.assign(native,{readyState:'live',stop(){this.readyState='ended';calls.push('native-stop');}});const track={kind:'video',mediaStreamTrack:native,attach:element=>{track.element=element;return element;},detach:()=>[track.element].filter(Boolean),stop(){native.stop();}};
 const studio={client:{user:{id:'me'},request:async(method,url,data)=>{calls.push(data.action);let presentation=media.voiceState().presentation;if(data.action==='screen-on')presentation={presenterId:'me',shareId:'share-1',trackSid:null,monitor:data.monitor};if(data.action==='screen-ready')presentation={...presentation,trackSid:data.trackSid};if(data.action==='screen-off')presentation={...presentation,presenterId:null,shareId:null,trackSid:null};return{voice:{...media.voiceState(),revision:media.voiceState().revision+1,presentation}};}},ctx:{scene:new THREE.Group()},editor:{root:new THREE.Group(),hooks:{unlock(){},clearKeyboard(){}}},room:{id:'room',participants:[{id:'me',displayName:'Presentador'}],voice:{revision:0,microphones:{me:{muted:true}},presentation:{presenterId:null,shareId:null,trackSid:null,monitor:null}}},pose:()=>({position:[0,1.6,0],quaternion:[0,0,0,1]})};
 const media={studio,options:{document:dom,mediaDevices:{getDisplayMedia(){}},navigator:{userAgent:'PC'}},generation:1,status:'connected',voiceState:()=>studio.room.voice,syncVoice(value){studio.room.voice=value;screen.sync();},changed(){},connection:{localParticipant:{permissions:{canPublish:true,canPublishSources:[3]},publishTrack:async(t,options)=>{calls.push('publish');media.publishedOptions=options;return{trackSid:'TR_screen_1',source:'screen_share'};},unpublishTrack:async()=>{calls.push('unpublish');}}},sdk:{Track:{Source:{ScreenShare:'screen_share'},sourceToProto:()=>3},createLocalScreenTracks:options=>{calls.push('capture');media.captureOptions=options;return Promise.resolve([track]);}}};const screen=new RoomScreenShare(media);media.screen=screen;studio.roomMedia=media;return{studio,media,screen,track,native,calls,dom};
}
test('screen capture starts inside the original action before HTTP and publishes separately from camera and microphone',async()=>{
 const f=fixture();assert.equal(f.calls.length,0);const pending=f.screen.toggle();assert.deepEqual(f.calls,['capture']);await pending;assert(f.screen.enabled);assert.equal(f.media.captureOptions.audio,false);assert.equal(f.media.publishedOptions.source,'screen_share');assert.equal(f.media.publishedOptions.simulcast,false);assert.equal(f.native.contentHint,'detail');assert.equal(f.screen.element(),f.track.element);assert(f.track.element.muted&&f.track.element.playsInline);assert(f.studio.room.voice.microphones.me.muted);await f.screen.stop();assert.equal(f.native.readyState,'ended');assert.equal(f.screen.element(),null);assert(f.calls.indexOf('native-stop')<f.calls.indexOf('unpublish'));assert.deepEqual(f.studio.room.voice.presentation.monitor.position,[0,1.76,-3.5]);
});
test('slides use the room grant, only publish the canvas and release the track on stop',async()=>{
 const f=fixture(),calls=f.calls;
 const canvas={captureStream(rate){assert.equal(rate,5);return {getVideoTracks:()=>[f.native]};},
  getContext:()=>({save(){},resetTransform(){},drawImage(){},restore(){}})};
 f.media.sdk.LocalVideoTrack=class{constructor(track){assert.equal(track,f.native);return f.track;}};
 await f.screen.presentSlides(canvas,'surface:browser:custom-museum-presentation');
 try{
  assert(f.screen.enabled);assert.equal(f.screen.local.canvas,canvas);
  assert.equal(calls.includes('capture'),false);
  assert(calls.indexOf('screen-on')<calls.indexOf('publish'));
  assert.equal(f.media.publishedOptions.source,'screen_share');
  await assert.rejects(f.screen.presentSlides(canvas),/curso/);
 }finally{await f.screen.stop();}
 assert.equal(f.native.readyState,'ended');assert.equal(f.screen.element(),null);
 assert(calls.includes('screen-off'));
});
test('unsupported devices, another presenter and a denied picker never reserve or publish a screen',async()=>{
 const f=fixture();f.media.options.navigator.userAgent='Android';await assert.rejects(f.screen.toggle());assert.equal(f.calls.length,0);f.media.options.navigator.userAgent='PC';f.studio.room.voice.presentation.presenterId='other';await assert.rejects(f.screen.toggle());assert.equal(f.calls.length,0);f.studio.room.voice.presentation.presenterId=null;f.media.sdk.createLocalScreenTracks=()=>Promise.reject(Object.assign(Error('cancelled'),{name:'NotAllowedError'}));await f.screen.toggle();assert.equal(f.calls.length,0);assert(!f.screen.enabled);assert(f.screen.error.includes('ninguna pantalla'));
});
test('leaving during the native picker stops a late result without a lease or publication',async()=>{
 const f=fixture();let release;f.media.sdk.createLocalScreenTracks=()=>new Promise(resolve=>release=resolve);const pending=f.screen.toggle();f.media.generation++;f.screen.disconnected();release([f.track]);await pending;assert.equal(f.native.readyState,'ended');assert(!f.calls.includes('screen-on'));assert(!f.calls.includes('publish'));assert(!f.screen.enabled);
});
test('display publication waits for the display-specific grant, even if microphone publishing is already allowed',async()=>{
 const f=fixture();f.media.connection.localParticipant.permissions.canPublishSources=[2];const pending=f.screen.toggle();await delay(15);assert(f.calls.includes('screen-on'));assert(!f.calls.includes('publish'));f.media.connection.localParticipant.permissions.canPublishSources=[2,3];await pending;assert(f.screen.enabled);await f.screen.stop();
});
test('creator stop and native stop close capture and never auto-resume; stale track removal cannot remove a newer video',async()=>{
 const f=fixture();await f.screen.toggle();const old=f.track;f.studio.room.voice.presentation={...f.studio.room.voice.presentation,presenterId:null,shareId:null,trackSid:null};f.screen.sync();assert.equal(f.native.readyState,'ended');await delay(0);assert(!f.screen.enabled);assert(!f.calls.includes('screen-off'),'A creator state change needs no duplicate server command.');
 const g=fixture();await g.screen.toggle();g.native.readyState='ended';g.native.dispatchEvent(new Event('ended'));await delay(0);assert(!g.screen.enabled);assert(g.calls.includes('screen-off'));const replacement={...g.track,detach:()=>[]};g.screen.add('me',replacement,{trackSid:'TR_new'});g.screen.remove('TR_new',old);assert.equal(g.screen.tracks.get('TR_new').track,replacement);g.screen.disconnected();assert.equal(g.screen.tracks.size,0);
});
test('the common 3D monitor preserves portrait geometry, reads from either side, reuses one video in expanded view and disposes resources',async()=>{
 const f=fixture();await f.screen.toggle();Object.assign(f.track.element,{readyState:2,videoWidth:720,videoHeight:1280});const view=new RoomPresentationView(f.studio,f.dom);view.tick();assert.equal(view.object.parent,f.studio.ctx.scene);assert.deepEqual(view.object.position.toArray(),[0,1.76,-3.5]);assert.equal(view.faces.length,2);assert.equal(view.faces[1].rotation.y,Math.PI);assert.equal(view.faces[0].scale.y,1.8);assert.equal(view.faces[0].scale.x,1.0125);assert.equal(view.screenMaterial.map,view.videoTexture);view.object.traverse(o=>assert(o.userData.editorRuntimeHelper&&o.userData.editorNonCollidable));view.openExpanded();assert.equal(view.videoHost.children[0],f.track.element);assert.equal(f.screen.tracks.size,1);view.closeExpanded();assert.equal(f.track.element.parentNode,f.dom.body);let disposed=0;view.videoTexture.addEventListener('dispose',()=>disposed++);view.dispose();assert.equal(disposed,1);assert.equal(view.object.parent,null);assert.equal(view.overlay,null);await f.screen.stop();
});

test('a late local unpublish cannot cancel a new pending display, and display audio never enters room playback',async()=>{
 const f=fixture(),events={LocalTrackUnpublished:'unpublished',TrackSubscribed:'subscribed',TrackMuted:'muted'};
 class Room{constructor(){this.events={};this.localParticipant={};}on(key,fn){this.events[key]=fn;}async connect(){}disconnect(){}}
 f.studio.room.role='host';
 f.studio.client.capabilities={roomRealtime:{enabled:true}};const request=f.studio.client.request;f.studio.client.request=(method,url,data)=>url.endsWith('/media')?Promise.resolve({url:'ws://localhost',token:'test'}):request(method,url,data);
 const media=new RoomMedia(f.studio,{document:f.dom,loadSDK:async()=>({Room,RoomEvent:events})});
 await media.connect(f.studio.room);
 assert(!f.calls.includes('screen-place'),'Joining as host must preserve the scenario’s default presentation monitor.');
 let stopped=0;const current={track:{kind:'video'}};media.screen.local=current;media.screen.stop=async()=>{stopped++;};media.connection.events.unpublished({source:'screen_share',trackSid:'TR_old',track:{}});assert.equal(stopped,0);media.connection.events.unpublished({source:'screen_share',trackSid:'TR_current',track:current.track});assert.equal(stopped,1);current.trackSid='TR_current';media.connection.events.muted({source:'screen_share',trackSid:'TR_old'},{identity:'me'});assert.equal(stopped,1);media.connection.events.muted({source:'screen_share',trackSid:'TR_current'},{identity:'me'});assert.equal(stopped,2);media.screen.local=null;media.connection.events.subscribed({kind:'audio',attach:()=>{throw Error('Display audio must not be attached.');}},{source:'screen_share_audio'},{identity:'other'});assert.equal(media.audio.size,0);media.dispose();
});
