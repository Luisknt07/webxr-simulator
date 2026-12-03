import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),{RoomMedia,RoomVisuals,RemotePresentation,PresenceAvatar,createAvatarRig}=require('../support/load-room-presence.cjs');
const pose=x=>({position:[x,1.65,0],quaternion:[0,0,0,1],mode:'desktop'});
function mediaFixture(){
 const events=Object.fromEntries(['DataReceived','TrackSubscribed','TrackUnsubscribed','ParticipantDisconnected','ActiveSpeakersChanged','Reconnecting','Reconnected','Disconnected','TrackMuted','TrackUnmuted'].map(v=>[v,v]));let capture=0,stops=0;
 const element={readyState:4,HAVE_CURRENT_DATA:2,setAttribute(){},play:async()=>{},remove(){}};
 class Room{constructor(){this.events={};this.localParticipant={setMicrophoneEnabled:async()=>{},setCameraEnabled:async enabled=>{if(enabled)capture++;else this.track.stop();return{track:this.track};},getTrackPublication:()=>({track:this.track}),unpublishTrack:async(track,stop)=>{assert(stop);track.stop();}};this.track={stop:()=>stops++,attach:()=>element,detach:()=>[]};}on(event,fn){this.events[event]=fn;}async connect(){}disconnect(){}async startAudio(){}}
 const studio={client:{user:{id:'me'},capabilities:{roomRealtime:{enabled:true}},request:async(method,url,data)=>url.endsWith('/media')?{url:'ws://localhost:7880',token:'test'}:{voice:{...studio.room.voice,cameras:{me:{enabled:data.action==='camera-on'}},revision:++studio.room.voice.revision}}},room:{id:'room',voice:{microphones:{me:{muted:true}},cameras:{me:{enabled:false}},requests:[],revision:0}},avatars:new Map()};
 const media=new RoomMedia(studio,{loadSDK:async()=>({Room,RoomEvent:events,Track:{Source:{Camera:'camera'}}}),document:{body:{appendChild(){}}},retryDelays:[1]});return{media,studio,element,get capture(){return capture;},get stops(){return stops;}};
}
test('camera stays off until clicked, stops capture on off/leave, and never opens the microphone',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);assert.equal(f.capture,0);assert(f.media.muted);await f.media.camera();assert(f.media.cameraEnabled);assert(f.media.muted);assert.equal(f.media.videoElement('me'),f.element);await f.media.camera();assert(!f.media.cameraEnabled);assert(!f.media.videoElement('me'));assert(f.stops>0);await f.media.camera();f.media.disconnect();assert(!f.media.cameraEnabled);assert.equal(f.media.videos.size,0);assert(f.stops>=2);
});

test('explicit camera-on-entry survives the first failed connection but leaving cancels it',async()=>{
 const f=mediaFixture(),load=f.media.options.loadSDK;let attempts=0;f.media.options.loadSDK=async()=>{if(++attempts===1)throw Error('first connection unavailable');return load();};await f.media.connect(f.studio.room);await f.media.requestCameraOnConnect();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(f.media.status,'connected');assert(f.media.cameraEnabled&&f.media.muted);assert.equal(f.capture,1);f.media.disconnect();assert.equal(f.media.cameraRequestedRoomId,null);
 const other=mediaFixture();other.media.status='connecting';await other.media.requestCameraOnConnect();other.media.disconnect();await other.media.connect(other.studio.room);assert(!other.media.cameraEnabled);assert.equal(other.capture,0);other.media.disconnect();
});

test('a stalled media connection has a deadline and retries with fresh access',async()=>{
 const f=mediaFixture(),sdk=await f.media.options.loadSDK();let connections=0;const connect=sdk.Room.prototype.connect;sdk.Room.prototype.connect=async function(){if(++connections===1)return new Promise(()=>{});return connect.call(this);};f.media.options.connectTimeoutMs=5;await f.media.connect(f.studio.room);await f.media.requestCameraOnConnect();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(f.media.status,'connected');assert.equal(connections,2);assert(f.media.cameraEnabled&&f.media.muted);f.media.disconnect();
});

test('video playback is muted and inline before attachment and its frame source is not display-none',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);f.media.options.document.createElement=()=>f.element;f.media.connection.track.attach=element=>{assert.equal(element,f.element);assert(element.muted&&element.autoplay&&element.playsInline);return element;};await f.media.camera();assert.equal(f.element.hidden,false);assert.equal(f.element.className,'studio-room-video-source');f.media.disconnect();
});
test('late camera permission after leaving stops its track and cannot replace the avatar',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);const old=f.media.connection;let release;old.localParticipant.setCameraEnabled=()=>new Promise(resolve=>release=()=>resolve({track:old.track}));const pending=f.media.camera();await new Promise(resolve=>setImmediate(resolve));assert(release);f.media.disconnect();release();await pending;assert(!f.media.cameraEnabled);assert(!f.media.videoElement('me'));assert(f.stops>0);
});
test('denied camera permission preserves the avatar and does not enable the microphone',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);f.media.connection.localParticipant.setCameraEnabled=async enabled=>{if(enabled)throw Object.assign(Error('Permission denied'),{name:'NotAllowedError'});};await assert.rejects(f.media.camera(),/No se autorizó/);assert(!f.media.cameraEnabled&&f.media.muted);assert.equal(f.media.videos.size,0);assert(!f.studio.room.voice.cameras.me.enabled);f.media.disconnect();
});

test('a camera source failure restores the avatar and allows a fresh explicit activation',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);await f.media.camera();f.media.connection.events.TrackMuted({source:'camera'},{identity:'me'});await new Promise(resolve=>setImmediate(resolve));assert(!f.media.cameraEnabled);assert.equal(f.media.videoElement('me'),null);assert(!f.studio.room.voice.cameras.me.enabled);assert.match(f.media.error,/dejó de enviar/);assert(f.media.muted);await f.media.camera();assert(f.media.cameraEnabled);assert.equal(f.media.error,'');f.media.disconnect();
});

test('a capture already ended during publication is never reported as an active camera',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);const track=f.media.connection.track;track.mediaStreamTrack={readyState:'ended'};await assert.rejects(f.media.camera(),/No se pudo abrir/);assert(!f.media.cameraEnabled&&f.media.muted);assert.equal(f.media.videos.size,0);assert(!f.studio.room.voice.cameras.me.enabled);f.media.disconnect();
});
test('a camera-off update during the browser permission prompt cancels the late capture',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);const connection=f.media.connection;let release;connection.localParticipant.setCameraEnabled=enabled=>enabled?new Promise(resolve=>release=()=>resolve({track:connection.track})):Promise.resolve(connection.track.stop());const pending=f.media.camera();await new Promise(resolve=>setImmediate(resolve));assert(release);f.media.syncVoice({...f.studio.room.voice,cameras:{me:{enabled:false}},revision:f.studio.room.voice.revision+1});release();await pending;assert(!f.media.cameraEnabled);assert.equal(f.media.videos.size,0);assert(f.stops>0);f.media.disconnect();
});
test('a prolonged media outage retries beyond three failures, muted, until recovery or leaving',async()=>{
 const f=mediaFixture(),load=f.media.options.loadSDK;let attempts=0;f.media.options.loadSDK=async()=>{if(++attempts<5)throw Error('temporary outage');return load();};await f.media.connect(f.studio.room);await new Promise(resolve=>setTimeout(resolve,65));assert.equal(f.media.status,'connected');assert.equal(attempts,5);assert(f.media.muted&&!f.media.cameraEnabled);f.media.disconnect();
});
test('a delayed first remote video retries subscription and retiring it cancels further retries',async()=>{
 const f=mediaFixture();await f.media.connect(f.studio.room);f.element.readyState=0;f.media.options.videoRetryMs=1;f.studio.room.voice.cameras.remote={enabled:true};let subscriptions=0;f.media.addVideo('remote',f.media.connection.track,{setSubscribed:enabled=>{assert(enabled);subscriptions++;}});await new Promise(resolve=>setTimeout(resolve,15));assert(subscriptions>0&&subscriptions<=3);f.media.removeVideo('remote');const prior=subscriptions;await new Promise(resolve=>setTimeout(resolve,10));assert.equal(subscriptions,prior);f.media.disconnect();
});
test('live camera replaces only the rendered avatar and returns to the 3D model when removed',async()=>{
 const p=new PresenceAvatar({id:'other',avatar:{base:'human-f07'}});await p.rig.ready;p.receive(pose(2));const camera=new T.PerspectiveCamera();camera.position.set(0,1.65,0);camera.updateMatrixWorld();p.tick(camera);assert(p.rig.root.visible);p.setVideo({readyState:4,HAVE_CURRENT_DATA:2});p.tick(camera);assert(p.videoRoot.visible&&!p.rig.root.visible);p.setVideo(null);p.tick(camera);assert(p.rig.root.visible&&!p.videoRoot.visible);p.dispose();
});
test('portrait camera preserves aspect ratio and remains live when movement poses become inactive',async()=>{
 const p=new PresenceAvatar({id:'portrait',avatar:{base:'human-f07'}});await p.rig.ready;p.receive({...pose(2),active:false});p.setVideo({readyState:4,HAVE_CURRENT_DATA:2,videoWidth:360,videoHeight:640});const camera=new T.PerspectiveCamera();camera.position.set(0,1.65,0);camera.updateMatrixWorld();p.tick(camera);assert(p.videoRoot.visible);assert(p.videoRoot.children[0].scale.x<1);assert.equal(p.videoRoot.children[0].scale.y,1);p.dispose();
});

test('remote flight and seated locomotion never turn displacement into walking steps',async()=>{
 const p=new PresenceAvatar({id:'flying',avatar:{base:'human-m06'}});await p.rig.ready;const camera=new T.PerspectiveCamera();camera.position.set(0,1.65,0);camera.updateMatrixWorld();p.receive({...pose(2),locomotion:'fly'});p.tick(camera);p.receive({...pose(2.5),locomotion:'fly'});p.tick(camera);assert.equal(p.target.locomotion,'fly');assert.equal(p.motionSpeed,0);p.receive({...pose(3),seated:true,locomotion:'seated'});p.tick(camera);assert.equal(p.motionSpeed,0);p.receive({...pose(3.5),locomotion:'walk'});p.tick(camera);assert(p.motionSpeed>0);p.dispose();
});
test('native glasses and helmet are independent accessories and are removed with the avatar',async()=>{
 const rig=createAvatarRig({base:'human-f04',appearance:{version:1,eyewear:'glasses',headwear:'helmet'}});await rig.ready;const accessories=rig.head.getObjectByName('Accesorios del operario');const glasses=accessories.getObjectByName('Gafas ajustadas a los ojos'),helmet=accessories.getObjectByName('Protección de cabeza');assert(glasses.visible&&helmet.visible);rig.customize({appearance:{version:1}});assert(!glasses.visible&&!helmet.visible);rig.dispose();assert(!accessories.parent);
});
test('desktop gait moves legs, seated pose bends them, and physical XR legs remain unmodified',async()=>{
 const rig=createAvatarRig({base:'human-m06',bodyMode:'complete'});await rig.ready;const thigh=rig.bones.get('Bip01 L Thigh'),input={quaternion:new T.Quaternion(),hands:{},mode:'desktop',movement:{speed:1.5,phase:Math.PI/2,time:1}};rig.update(input);const walking=thigh.quaternion.clone();rig.update({...input,movement:{speed:0,phase:0,time:0}});assert(walking.angleTo(thigh.quaternion)>.1);rig.update({...input,seated:true});assert(walking.angleTo(thigh.quaternion)>.1);rig.update({...input,mode:'vr'});assert(thigh.quaternion.angleTo(rig.rest.get(thigh).localQuaternion)<1e-6);rig.dispose();
});

test('all humans retain neck and limb lengths while turning and their desktop soles meet the walking floor',async()=>{
 for(const base of ['human-f07','human-m04','human-f04','human-m06']){
  const r=createAvatarRig({base,bodyMode:'complete'});await r.ready;r.root.position.set(2,1.6,-3);
  for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const phase of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
   r.update({mode:'desktop',quaternion:new T.Quaternion().setFromEuler(new T.Euler(.3,0,.1,'YXZ')),hands:{},movement:{speed:1.4,phase,time:1,yaw}});const head=r.bones.get('Bip01 Head');assert(head.position.distanceTo(r.rest.get(head).localPosition)<1e-7,'head detached '+base);assert(Math.abs(new T.Euler().setFromQuaternion(r.model.quaternion,'YXZ').y)<=1.00001,'torso reversed away from head '+base);for(const name of ['L Thigh','L Calf','L Foot','R Thigh','R Calf','R Foot']){const b=r.bones.get('Bip01 '+name);assert(b.position.distanceTo(r.rest.get(b).localPosition)<1e-7,'limb stretched '+base+' '+name);}
  }
  r.update({mode:'desktop',quaternion:new T.Quaternion(),hands:{}});let sole=Infinity,shoeVertices=0;
  for(const m of r.parts.get('legs')){assert(m.visible);m.skeleton.update();const a=m.geometry.attributes,v=new T.Vector3(),skin=new T.Vector3(),work=new T.Vector3(),matrix=new T.Matrix4();for(let i=0;i<a.position.count;i++){v.fromBufferAttribute(a.position,i).applyMatrix4(m.bindMatrix);skin.set(0,0,0);for(let k=0;k<4;k++){matrix.fromArray(m.skeleton.boneMatrices,a.skinIndex.array[i*4+k]*16);skin.addScaledVector(work.copy(v).applyMatrix4(matrix),a.skinWeight.array[i*4+k]);}skin.applyMatrix4(m.bindMatrixInverse).applyMatrix4(m.matrixWorld);sole=Math.min(sole,skin.y);if(skin.y>=-.001&&skin.y<.07)shoeVertices++;}}
  assert(Math.abs(sole)<.001,'sole below floor '+base+': '+sole);assert(shoeVertices>20,'missing footwear above floor '+base);r.dispose();
 }
});
test('visual sampling reaches objects beyond 96 and reset streams cannot inherit old sequence numbers',()=>{
 const packets=[],products=new Map(Array.from({length:180},(_,i)=>{const object=new T.Object3D();return[object,{object,sourceEntry:{id:'p'+i}}];})),studio={room:{role:'host'},roomMedia:{status:'connected',publish:v=>{packets.push(v);return Promise.resolve();}},editor:{simulation:{products,records:new Map()}}},visual=new RoomVisuals(studio);visual.tick();visual.lastSend=-1000;visual.tick();assert.equal(new Set(packets.flatMap(v=>v.items.map(i=>i.id))).size,180);assert(packets.every(v=>v.items.length<=6&&v.version===1));
 const item={kind:'p',id:'object',...pose(0),scale:[2,2,2]};visual.receive({version:1,sequence:90,items:[item]},'old');visual.receive({version:1,sequence:1,items:[{...item,position:[3,1,0]}]},'new');assert.equal(visual.targets.get('p:object').position.x,3);visual.receive({version:1,sequence:0,items:[item]},'new');assert.equal(visual.targets.get('p:object').position.x,3);visual.receive({version:1,sequence:2,items:[{...item,scale:[NaN,1,1]}]},'new');assert.equal(visual.targets.get('p:object').sequence,1);
});
test('world position, orientation and scale replicate through transformed parents without changing custody',()=>{
 const parent=new T.Group(),object=new T.Object3D();parent.position.set(4,0,-2);parent.rotation.y=.7;parent.scale.setScalar(2);parent.add(object);parent.updateMatrixWorld(true);const product={object,sourceEntry:{id:'p'},mass:15,vehicleOwnerId:'fork'},runtime={products:new Map([[object,product]]),records:new Map(),setProductMatrix(p,m){p.object.matrix.copy(m);parent.updateMatrixWorld();const local=new T.Matrix4().getInverse(parent.matrixWorld).multiply(m);local.decompose(object.position,object.quaternion,object.scale);object.updateMatrixWorld(true);}},visual=new RoomVisuals({room:{role:'participant'},roomMedia:{status:'connected'},editor:{simulation:runtime}});visual.receive({sequence:1,items:[{kind:'p',id:'p',position:[8,1,2],quaternion:[0,0,0,1],scale:[1.5,1.5,1.5]}]});for(let i=0;i<80;i++)visual.tick();assert(object.getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3(8,1,2))<1e-5);assert(Math.abs(object.getWorldScale(new T.Vector3()).x-1.5)<1e-6);assert.equal(product.mass,15);assert.equal(product.vehicleOwnerId,'fork');
});
test('checkpoint interpolation cannot overwrite a newer real-time object transform',()=>{
 const object=new T.Object3D(),product={object,sourceEntry:{id:'p'}},runtime={products:new Map([[object,product]]),records:new Map(),setProductMatrix(p,m){m.decompose(p.object.position,p.object.quaternion,p.object.scale);p.object.updateMatrixWorld(true);}},studio={room:{role:'participant'},roomMedia:{status:'connected'},editor:{simulation:runtime}},visual=new RoomVisuals(studio),presentation=new RemotePresentation();presentation.before(runtime);object.position.x=1;object.updateMatrixWorld(true);presentation.after(runtime);assert.equal(presentation.blends.size,1);visual.receive({sequence:1,items:[{kind:'p',id:'p',position:[5,0,0],quaternion:[0,0,0,1]}]});visual.tick();presentation.tick(runtime,key=>visual.drives(key));assert.equal(object.position.x,5);assert.equal(presentation.blends.size,0);
});
test('quantized rolling rotations stay normalized and cannot deform a replicated imported object',()=>{
 const object=new T.Object3D(),product={object,sourceEntry:{id:'imported'}},runtime={products:new Map([[object,product]]),records:new Map(),setProductMatrix(p,m){m.decompose(p.object.position,p.object.quaternion,p.object.scale);p.object.updateMatrixWorld(true);}},visual=new RoomVisuals({room:{role:'participant'},roomMedia:{status:'connected'},editor:{simulation:runtime}}),scale=new T.Vector3(1.2,.8,1.5);
 for(let i=1;i<=120;i++){const q=new T.Quaternion().setFromEuler(new T.Euler(i*.071,i*.033,i*.023)).toArray().map(v=>Math.round(v*10000)/10000);visual.receive({version:1,sequence:i,items:[{kind:'p',id:'imported',position:[0,1,0],quaternion:q,scale:scale.toArray()}]});visual.tick();assert(object.getWorldScale(new T.Vector3()).distanceTo(scale)<1e-10,'Rounding a unit rotation on the wire must not become visual scale.');}visual.clear();
});
