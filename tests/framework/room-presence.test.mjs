import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),{PresenceAvatar,validPose,RoomMedia,RoomVisuals}=require('../support/load-room-presence.cjs');
const pose=(x=0)=>({position:[x,1.65,0],quaternion:[0,0,0,1],left:{position:[x-.3,1.3,-.4],quaternion:[0,0,0,1]},right:{position:[x+.3,1.3,-.4],quaternion:[0,0,0,1]}});
test('mesa de trabajo · poses sentadas, conflictos simultáneos y salida',()=>{
 const {seats,seatIndex,occupancy}=require('../../packages/tools/collaboration/shared/meeting-seats.cjs');
 const {capturePresence,validPresence}=require('../support/load-room-presence.cjs');
 const camera=new T.PerspectiveCamera();
 for(const [i,seat] of seats.entries()){
  const ctx={camera,lobbyMeeting:{seat},operatorVehicle:{operatorPose(){throw Error('cabina ajena');}}};
  camera.position.set(seat.x,1.26,seat.z);
  const seated=capturePresence(ctx);
  assert.ok(validPresence(seated));
  assert.equal(seated.locomotion,'seated');
  assert.equal(seatIndex(seated),i);
  assert.equal(seatIndex({...seated,cab:{}}),-1);
  const a={id:'a',pose:seated},b={id:'b',pose:seated};
  assert.equal(occupancy([b,a],null,100)[i],a);
  assert.equal(occupancy([a,b],null,100)[i],a);
  ctx.lobbyMeeting.seat=null;
  const standing=capturePresence(ctx);
  assert.equal(seatIndex(standing),-1);
  assert.equal(occupancy([a,b],new Map([['a',{at:92,pose:standing}]]),100)[i],b);
  assert.equal(occupancy([{...a,online:false}],null,100)[i],undefined);
 }
});
function fixture(){
 const people=[{id:'me',displayName:'Yo',online:true},{id:'host',displayName:'Instructor',online:true},{id:'guest',displayName:'Invitada',online:true}],messages=[],visual=[],events={DataReceived:'data',TrackSubscribed:'track',TrackUnsubscribed:'untrack',ParticipantDisconnected:'left',ActiveSpeakersChanged:'speakers',Reconnecting:'reconnecting',Reconnected:'reconnected',Disconnected:'disconnected'};
 class Room{constructor(){this.events=new Map();this.localParticipant={publishData:async(bytes,options)=>messages.push({value:JSON.parse(new TextDecoder().decode(bytes)),options}),setMicrophoneEnabled:async value=>{this.microphone=value;}};}on(event,handler){this.events.set(event,handler);}async connect(){}disconnect(){this.disconnected=true;}async startAudio(){this.audioStarted=true;}emit(event,...args){this.events.get(events[event])?.(...args);}}
 const studio={client:{user:{id:'me',displayName:'Yo'},capabilities:{roomRealtime:{enabled:true}},request:async(method,route,data)=>{if(route.endsWith('/voice')){const old=studio.room.voice;return{voice:{...old,microphones:['mute','unmute'].includes(data.action)?{...old.microphones,[data.participantId||'me']:{muted:data.action==='mute'}}:old.microphones,requests:data.action==='request'?['me']:data.action==='cancel'?[]:old.requests,revision:old.revision+1}};}return{url:'ws://127.0.0.1:7880',token:'disposable'};}},room:{id:'room',hostId:'host',role:'participant',participants:people,voice:{mode:'open',microphones:{me:{muted:true}},requests:[],revision:1}},avatars:new Map(),pose:()=>pose()},media=new RoomMedia(studio,{loadSDK:async()=>({Room,RoomEvent:events}),onVisual:value=>visual.push(value)});studio.roomMedia=media;
 return{studio,media,people,messages,visual,events,async connect(){assert(await media.connect(studio.room));},receive(value,id='guest',topic='st.pose.v1'){media.receive(new TextEncoder().encode(JSON.stringify(value)),{identity:id},topic);}};
}
test('mesa de trabajo · el avatar conserva ambos brazos y apoya las manos sobre la mesa',async()=>{
 const avatar=new PresenceAvatar({displayName:'Participante',avatar:{base:'identity'}});
 const {seats}=require('../../packages/tools/collaboration/shared/meeting-seats.cjs');
 await avatar.rig.ready;
 const camera=new T.PerspectiveCamera();camera.position.set(0,1.65,4);
 for(const {x,z} of seats){
  avatar.receive({position:[x,1.26,z],quaternion:[0,0,0,1],seated:true,mode:'desktop',locomotion:'seated'});
  assert.deepEqual(avatar.object.position.toArray(),[x,1.26,z],'Al cambiar de silla el avatar no atraviesa la mesa');
  avatar.tick(camera,.1);
  for(const [arm,side] of [['leftArm','L'],['rightArm','R']]){
   assert(avatar.rig.parts.get(arm).every(part=>part.visible));
   const wrist=avatar.rig.bones.get('Bip01 '+side+' Hand').getWorldPosition(new T.Vector3());
   assert(wrist.y>.775&&wrist.y<.87);
  }
 }
 avatar.dispose();
});
test('default and legacy profiles load real skinned humans without a profile edit',async()=>{
 const camera=new T.PerspectiveCamera();camera.position.set(0,1.65,4);
 for(const base of ['identity','capsule','robot','explorer']){
  const avatar=new PresenceAvatar({displayName:'Perfil existente',avatar:{base,bodyColor:'#33ccbb'}});await avatar.rig.ready;assert.equal(avatar.rig.status,'ready',avatar.rig.error);assert(avatar.rig.bones.size>=70);
  avatar.receive(pose(1));avatar.tick(camera);const meshes=[];avatar.rig.root.traverse(n=>{if(n.isSkinnedMesh)meshes.push(n);});assert(meshes.length>0);assert(avatar.rig.root.visible);
  assert(Math.abs(avatar.hands.right.getWorldPosition(new T.Vector3()).x-1.3)<1e-6);avatar.dispose();avatar.dispose();
 }
});

test('human loading has a visible placeholder which is removed once the real skin is ready',async()=>{
 const avatar=new PresenceAvatar({displayName:'Cargando',avatar:{base:'human-f07'}}),markers=[];avatar.rig.root.traverse(n=>{if(n.isMesh)markers.push(n);});assert.equal(markers.length,4);avatar.receive(pose(1));avatar.tick(null);assert(avatar.rig.root.visible);await avatar.rig.ready;assert.equal(avatar.rig.status,'ready');assert(markers.every(m=>!m.parent));avatar.dispose();
});

test('ten real skinned humans preserve bilateral targets, reject invalid poses and dispose their local resources',async()=>{
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(),avatars=[];let meshes=0,disposed=0;
 for(let i=0;i<10;i++){const avatar=new PresenceAvatar({displayName:'Participante '+i,avatar:{base:['human-f07','human-m04','human-f04','human-m06'][i%4],bodyColor:'#33ccbb'}});avatars.push(avatar);scene.add(avatar.object);await avatar.rig.ready;assert.equal(avatar.rig.status,'ready',avatar.rig.error);assert(avatar.rig.bones.size>=70);assert(avatar.receive(pose(i)));avatar.tick(camera,1/30);scene.updateMatrixWorld(true);assert(avatar.hands.left.visible&&avatar.hands.right.visible);assert(Math.abs(avatar.hands.right.getWorldPosition(new T.Vector3()).x-(i+.3))<1e-6);avatar.texture.addEventListener('dispose',()=>disposed++);avatar.object.traverse(n=>{if(n.isMesh)meshes++;});assert(!avatar.receive({...pose(i),position:[Infinity,0,0]}));avatar.voice(false,true);}
 assert(meshes<=120);avatars.forEach(a=>a.dispose());assert.equal(scene.children.length,0);assert.equal(disposed,10);assert(!validPose({...pose(),quaternion:[0,0,0,0]}));
});
test('presence accepts only members, ignores stale samples and rejects forged host visuals and malformed packets',async()=>{
 const f=fixture();await f.connect();f.receive({sequence:2,pose:pose(2),muted:false});assert.equal(f.media.received.get('guest').pose.position[0],2);f.receive({sequence:1,pose:pose(1)});assert.equal(f.media.received.get('guest').sequence,2);f.receive({sequence:3,pose:pose(3)},'stranger');assert.equal(f.media.received.size,1);f.receive(null);f.receive({sequence:3,pose:{...pose(),right:{}}});assert.equal(f.media.received.get('guest').sequence,2);f.receive({items:[]},'guest','st.visual.v1');assert.equal(f.visual.length,0);f.receive({items:[]},'host','st.visual.v1');assert.equal(f.visual.length,1);f.media.disconnect();assert.equal(f.media.received.size,0);
});
test('microphone starts muted, requires a user action, and a late capture is stopped after leaving',async()=>{
 const f=fixture();await f.connect();assert(f.media.muted);assert.equal(f.media.connection.microphone,undefined);await f.media.microphone();assert(!f.media.muted);await f.media.microphone();assert(f.media.muted);
 const connection=f.media.connection;let release;connection.localParticipant.setMicrophoneEnabled=value=>value?new Promise(resolve=>release=resolve):Promise.resolve(connection.stopped=true);const pending=f.media.microphone();await new Promise(resolve=>setImmediate(resolve));assert(release);f.media.disconnect();release();await pending;assert(connection.stopped);assert(f.media.muted);
});

test('raising a hand is optional; server updates never open capture and creator mute stops it',async()=>{
 const f=fixture();await f.connect();await f.media.hand();assert(f.media.muted);assert.equal(f.media.connection.microphone,undefined);assert.deepEqual(f.media.voiceState().requests,['me']);
 f.media.syncVoice({mode:'open',microphones:{me:{muted:false}},requests:[],revision:4});assert(f.media.muted);assert.equal(f.media.connection.microphone,undefined);await f.media.microphone();assert(!f.media.muted);
 f.media.syncVoice({mode:'open',microphones:{me:{muted:true}},requests:[],revision:6});assert(f.media.muted);assert.equal(f.media.connection.microphone,false);f.media.syncVoice({mode:'open',microphones:{me:{muted:false}},requests:[],revision:3});assert(f.media.isMuted('me'));await f.media.microphone();assert(!f.media.muted,'A participant can turn their own microphone back on without a grant.');f.media.disconnect();
});

test('creator mute arriving during device capture stops the late microphone',async()=>{
 const f=fixture();await f.connect();const connection=f.media.connection;let release;connection.localParticipant.setMicrophoneEnabled=value=>value?new Promise(resolve=>release=resolve):Promise.resolve(connection.stopped=true);
 const pending=f.media.microphone();await new Promise(resolve=>setImmediate(resolve));assert(release);f.media.syncVoice({mode:'open',microphones:{me:{muted:true}},requests:[],revision:f.media.voiceState().revision+1});release();await pending;assert(f.media.muted);assert(connection.stopped);f.media.disconnect();
});
test('camera publishing permission alone cannot bypass the microphone source grant or its original playback gesture',async()=>{
 const f=fixture();await f.connect();const connection=f.media.connection,order=[],request=f.studio.client.request;connection.localParticipant.permissions={canPublish:true,canPublishSources:['camera']};connection.startAudio=async()=>order.push('play');f.studio.client.request=(method,url,data)=>{if(url.endsWith('/voice'))order.push('grant');return request(method,url,data);};const pending=f.media.microphone();await new Promise(resolve=>setImmediate(resolve));assert.equal(connection.microphone,undefined);assert.deepEqual(order,['play','grant']);connection.localParticipant.permissions.canPublishSources.push('microphone');await pending;assert.equal(connection.microphone,true);f.media.disconnect();
});

test('a failed capture from an abandoned connection cannot change the new microphone state',async()=>{
 const f=fixture();await f.connect();let rejectCapture;f.media.connection.localParticipant.setMicrophoneEnabled=value=>value?new Promise((resolve,reject)=>rejectCapture=reject):Promise.resolve();const abandoned=f.media.microphone();await new Promise(resolve=>setImmediate(resolve));assert(rejectCapture);
 f.media.disconnect();await f.connect();await f.media.microphone();assert(!f.media.muted);rejectCapture(Error('Old device failure'));await assert.rejects(abandoned,/Old device failure/);assert(!f.media.muted);assert.equal(f.media.connection.microphone,true);f.media.disconnect();
});
test('room changes cannot let a late token response attach to a different room',async()=>{
 const f=fixture();let release;f.studio.client.request=()=>new Promise(resolve=>release=resolve);const old=f.media.connect(f.studio.room);await Promise.resolve();f.media.disconnect();release({url:'ws://127.0.0.1:7880',token:'disposable'});assert.equal(await old,false);assert(!f.media.connection);
});

test('a transient voice connection failure retries muted and leaving cancels any reconnect',async()=>{
 const f=fixture(),load=f.media.options.loadSDK;let calls=0;f.media.options.retryDelays=[1];f.media.options.loadSDK=async()=>{if(++calls===1)throw Error('Temporary local outage');return load();};
 assert.equal(await f.media.connect(f.studio.room),false);assert.equal(f.media.status,'reconnecting');await new Promise(resolve=>setTimeout(resolve,30));assert.equal(f.media.status,'connected');assert(f.media.muted);assert.equal(f.media.connection.microphone,undefined);
 f.media.connection.emit('Disconnected');f.media.disconnect();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(f.media.status,'disconnected');assert.equal(calls,2);assert(!f.media.connection);
});
test('proximity and deafening control only local playback, and outgoing presence stays bounded',async()=>{
 const f=fixture();await f.connect();let volume;f.media.audio.set('guest',{track:{setVolume:value=>volume=value,detach:()=>[]},element:{remove(){}}});f.receive({sequence:1,pose:pose(8),muted:false});f.media.proximity=true;f.media.tick();assert(volume>0&&volume<1);f.media.deafened=true;f.media.tick();assert.equal(volume,0);assert.equal(f.messages[0].options.topic,'st.pose.v1');assert(JSON.stringify(f.messages[0].value).length<1200);f.media.disconnect();
});

test('a stalled SDK reconnect obtains fresh access instead of leaving every media control disabled',async t=>{
 const f=fixture(),load=f.media.options.loadSDK;let loads=0;f.media.options.loadSDK=async()=>{loads++;return load();};f.media.options.reconnectTimeoutMs=5;t.after(()=>f.media.disconnect());await f.connect();const abandoned=f.media.connection;
 abandoned.emit('Reconnecting');assert.equal(f.media.status,'reconnecting');await new Promise(resolve=>setTimeout(resolve,35));assert.equal(f.media.status,'connected');assert.equal(loads,2);assert.notEqual(f.media.connection,abandoned);assert(abandoned.disconnected);assert(f.media.muted&&!f.media.cameraEnabled);
 const current=f.media.connection;abandoned.emit('Reconnected');assert.equal(f.media.connection,current);current.emit('Reconnecting');f.media.disconnect();await new Promise(resolve=>setTimeout(resolve,20));assert.equal(loads,2);assert.equal(f.media.connection,null);
});

test('an authenticated chat survives the media reconnect and merges poll and acknowledgement exactly once',async t=>{
 const f=fixture();t.after(()=>f.media.disconnect());
 f.studio.room.chatEnabled=true;f.studio.client.capabilities.roomRealtime.enabled=false;
 assert.equal(await f.media.connect(f.studio.room),false);assert(f.media.canChat);
 const request=f.studio.client.request;
 const own={id:'me',name:'Yo',at:12,order:2,mid:'own',text:'Segundo'};
 const incoming={id:'guest',name:'Invitada',at:12,order:1,mid:'theirs',text:'Primero'};
 let nonce,tries=0;
 f.studio.client.request=async(method,path,data)=>{
  if(!path.endsWith('/chat'))return request(method,path,data);
  assert.equal(path,'/rooms/room/chat');assert.equal(data.text,own.text);
  if(++tries===1){nonce=data.nonce;throw Error('Interrupted');}
  assert.equal(data.nonce,nonce);return{message:own};
 };
 await assert.rejects(f.media.send(own.text),/Interrupted/);assert.deepEqual(f.media.chat,[]);
 assert(await f.media.send(own.text));f.media.receiveChat([incoming,own]);f.media.receiveChat([own,incoming]);
 f.receive({text:'Unconfirmed'},'guest','st.chat.v1');
 assert.deepEqual(f.media.chat,[incoming,own]);assert.equal(f.media.unread,1);
 f.studio.client.capabilities.roomRealtime.enabled=true;await f.connect();await f.media.reconnect();
 assert.deepEqual(f.media.chat,[incoming,own]);assert.equal(f.media.unread,1);assert(f.media.muted);
 f.media.disconnect();assert.equal(f.media.unread,0);assert.deepEqual(f.media.chat,[]);
});

test('leaving even the same room invalidates a pending message and a replacement camera ignores the old unsubscribe',async t=>{
 const f=fixture();t.after(()=>f.media.disconnect());f.studio.room.chatEnabled=true;
 await f.connect();const original=f.studio.client.request;
 let release;f.studio.client.request=()=>new Promise(resolve=>release=resolve);
 const pending=f.media.send('Anterior');f.media.disconnect();f.studio.client.request=original;await f.connect();
 release({message:{mid:'previous',id:'me',text:'Anterior',at:1}});assert.equal(await pending,false);assert.deepEqual(f.media.chat,[]);
 const newTrack={kind:'video',detach:()=>[]},entry={track:newTrack,element:{remove(){}}};
 f.media.videos.set('guest',entry);
 f.media.connection.emit('TrackUnsubscribed',{kind:'video'},{source:'camera'},{identity:'guest'});
 assert.equal(f.media.videos.get('guest'),entry);
});

test('a new participant SID can restart its pose counter without an old disconnect erasing the new stream',async t=>{
 const f=fixture();t.after(()=>f.media.disconnect());await f.connect();
 const peer=sid=>({identity:'guest',sid});const remote=f.media.connection.remoteParticipants=new Map();
 const poseFrom=(sid,sequence)=>f.media.receive(new TextEncoder().encode(JSON.stringify({sequence,pose:pose(sequence)})),peer(sid),'st.pose.v1');
 remote.set('guest',peer('one'));poseFrom('one',10);
 remote.set('guest',peer('two'));poseFrom('two',1);poseFrom('one',11);
 f.media.connection.emit('ParticipantDisconnected',peer('one'));
 assert.equal(f.media.received.get('guest').stream,'two');assert.equal(f.media.received.get('guest').sequence,1);
});

test('manual reconnect waits for the previous engine and coalesces repeated clicks',async t=>{
 const f=fixture(),load=f.media.options.loadSDK;let loads=0,closed;f.media.options.loadSDK=async()=>{loads++;return load();};t.after(()=>f.media.disconnect());await f.connect();f.media.connection.disconnect=()=>new Promise(resolve=>{closed=resolve;});
 const first=f.media.reconnect(),second=f.media.reconnect();assert.equal(first,second);assert.equal(loads,1);assert.equal(f.media.status,'connecting');closed();assert(await first);assert.equal(loads,2);assert.equal(f.media.status,'connected');assert.equal(f.media.reconnectRequest,null);
});

test('camera and screen tracks already present in the SDK recover without duplicate video decoders',async t=>{
 const f=fixture();t.after(()=>f.media.disconnect());await f.connect();const nodes=[];f.media.options.document={createElement:()=>({readyState:2,videoWidth:480,videoHeight:360,setAttribute(){},play:async()=>{},remove(){}}),body:{appendChild(node){nodes.push(node);}}};
 const track=()=>({kind:'video',attach(node){this.element=node;return node;},detach(){return this.element?[this.element]:[];}}),camera=track(),screen=track();let subscriptions=0;
 const publications=new Map([['camera',{source:'camera',trackSid:'TR_camera',track:camera}],['screen',{source:'screen_share',trackSid:'TR_screen',track:screen}],['pending',{source:'camera',trackSid:'TR_pending',setSubscribed(){subscriptions++;}}]]);
 f.media.connection.remoteParticipants=new Map([['guest',{identity:'guest',trackPublications:publications}]]);f.studio.room.voice.cameras={guest:{enabled:true}};f.studio.room.voice.presentation={presenterId:'guest',trackSid:'TR_screen'};
 f.media.reconcileSubscriptions();assert.equal(f.media.videoElement('guest'),camera.element);assert.equal(f.media.screen.element(),screen.element);assert.equal(nodes.length,2);f.media.reconcileSubscriptions();assert.equal(nodes.length,2);assert.equal(subscriptions,1);
 publications.delete('pending');f.media.reconcileSubscriptions();assert.equal(f.media.subscriptionRetries.size,0);
});
test('visual packets never overwrite a locally held product or change custody',()=>{
 const object=new T.Object3D(),product={object,heldBy:{},vehicleOwnerId:'fork'},runtime={products:new Map([[object,product]]),records:new Map(),setProductMatrix(){throw Error('A local hold must remain authoritative.');}},studio={room:{role:'participant'},roomMedia:{status:'connected'},editor:{simulation:runtime}},visual=new RoomVisuals(studio);visual.receive({sequence:1,items:[{kind:'p',id:object.uuid,...pose(3)}]});visual.tick();assert.equal(object.position.x,0);assert.equal(product.vehicleOwnerId,'fork');visual.clear();assert.equal(visual.targets.size,0);
});
