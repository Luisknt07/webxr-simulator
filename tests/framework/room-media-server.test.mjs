import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {createHmac,createHash} from 'node:crypto';
import apiModule from '../../apps/api/server/api.js';
import mediaModule from '../../apps/api/server/room-media.cjs';
import workshopSchema from '../../packages/tools/collaboration/shared/workshop.cjs';
const secret='Disposable-local-room-secret-for-native-tests-only',key='localTestKey';

test('room chat works without media, preserves identity and never appears in snapshots or another audience',()=>fixture(async({api,request,owner,room})=>{
 const base='/api/studio/rooms/'+room.id;
 const guest=await request('/api/studio/register',{username:'chat_reader',password:'Disposable-chat-reader-2026',displayName:'Ana'});
 const send=(nonce,text,cookie=owner.cookie)=>request(base+'/chat',{text,nonce,name:'Other',id:'other'},cookie);
 const read=async(cookie,after='')=>(await request(base+'?chatAfter='+after,undefined,cookie)).data.room;
 assert.equal((await send('a','Hello',guest.cookie)).status,403);
 assert.equal((await send('early','Only the original audience')).status,200);
 const join=()=>request('/api/studio/rooms/join',{code:room.code,role:'observer'},guest.cookie);
 const initial=(await join()).data.room;
 assert(initial.chatEnabled);assert.deepEqual((await read(guest.cookie)).chat,[]);
 assert.equal((await request(base+'/voice',{action:'request'},guest.cookie)).status,200);
 assert.deepEqual((await read(owner.cookie)).voice.requests,[guest.data.user.id]);
 assert.equal((await request(base+'/voice',{action:'unmute'},guest.cookie)).status,503);
 assert.equal((await request(base+'/voice',{action:'cancel'},guest.cookie)).status,200);
 assert.deepEqual((await read(owner.cookie)).voice.requests,[]);
 const result=await send('one','  Buen día  ',guest.cookie);
 assert.equal(result.status,200);
 const m=result.data.message;
 assert.equal(m.name,'Ana');assert.equal(m.id,guest.data.user.id);assert.equal(m.text,'Buen día');
 assert.equal((await send('one','Buen día',guest.cookie)).data.message.mid,m.mid);
 assert.equal((await send('one','Otro mensaje',guest.cookie)).status,409);
 for(const invalid of ['',' ','a'.repeat(401),'line\nbreak',{}])assert.equal((await send('bad',invalid)).status,400);
 const messages=await read(owner.cookie);
 assert.equal(messages.sequence,initial.sequence);assert.equal(messages.chat.length,2);
 assert(!JSON.stringify(messages.events).includes('Buen día'));assert(!JSON.stringify(messages.state).includes('Buen día'));
 assert.deepEqual((await read(owner.cookie,m.mid)).chat,[]);
 const answer=(await send('two','Recibido')).data.message;
 assert.deepEqual((await read(guest.cookie,m.mid)).chat,[answer]);
 await request(base+'/leave',{},guest.cookie);
 assert.equal((await send('left','stale',guest.cookie)).status,403);
 await join();assert.deepEqual((await read(guest.cookie)).chat,[]);
 assert.equal((await request(base+'?revision=abc',undefined,owner.cookie)).status,400);
 const now=api.studio.now();api.studio.now=()=>now+121000;
 assert.deepEqual((await read(owner.cookie)).chat,[]);
 await send('new','after expiration');
 await request(base+'/close',{},owner.cookie);assert(!api.studio.roomChats.has(room.id));
},false,true));

test('a delayed host drains every action in order before journal retirement, without redundant state downloads',()=>fixture(async({api,request,owner,room})=>{
 const base='/api/studio/rooms/'+room.id,db=api.studio.db;
 const poll=async(after,revision)=>(await request(base+'?after='+after+(revision===undefined?'':'&revision='+revision),undefined,owner.cookie)).data.room;
 assert.equal((await poll(0,room.revision)).state,undefined);
 // Seed the retained window without issuing a thousand HTTP requests.
 const insert=db.prepare('INSERT INTO studio_room_events VALUES(?,?,?,?,?,?)');
 db.exec('BEGIN');
 for(let i=1;i<=1000;i++)insert.run(room.id,i,room.hostId,'action','{"type":"simulation","action":"pause"}',Date.now());
 db.prepare('UPDATE studio_rooms SET next_sequence=1001 WHERE id=?').run(room.id);db.exec('COMMIT');
 const result=await request(base+'/action',{type:'simulation',action:'resume'},owner.cookie);
 assert.equal(result.data.sequence,1001);
 const first=await poll(0);assert(first.needsSnapshot);assert(first.hasMore);
 assert.equal(first.events.length,1000);assert.equal(first.sequence,1000);assert.equal(first.events[0].sequence,1);
 const rest=await poll(first.sequence,first.revision);assert(!rest.hasMore);assert(!rest.state);
 assert.deepEqual(rest.events.map(e=>e.sequence),[1001]);assert.equal(rest.events[0].payload.action,'resume');
 const saved=await request(base+'/state',{state:{paused:false},expectedRevision:room.revision,appliedSequence:1001},owner.cookie,{},'PUT');
 assert.equal(saved.status,200);
 const fresh=await poll(1001,room.revision);assert(fresh.state);assert.equal(fresh.stateSequence,1001);
 assert.equal((await poll(fresh.sequence,fresh.revision)).state,undefined);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM studio_room_events WHERE room_id=?').get(room.id).n,1000);
},false,true));

test('a suspended tab cannot displace a new room member but may always leave',()=>fixture(async({api,request,owner,room})=>{
 const service=api.studio,base='/api/studio/rooms/'+room.id,now=service.now();service.roomLimit=1;
 const guest=await request('/api/studio/register',{username:'slot_reader',password:'Disposable-slot-reader-2026'});
 service.now=()=>now+46000;
 assert.equal((await request('/api/studio/rooms/join',{code:room.code},guest.cookie)).status,200);
 assert.equal((await request(base,undefined,owner.cookie)).data.code,'room_full');
 assert.equal((await request(base+'/leave',{},owner.cookie)).status,200);
},false,true));
test('station setup is atomic and repeatable; members navigate the monitor with revision and lease checks',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop',first=await request(route,{action:'prepare-station'},owner.cookie);assert.equal(first.status,200);assert(first.data.stationPrepared);assert.equal(first.data.items.length,2);assert(first.data.items.some(v=>v.stationSlot==='board'));const monitor=first.data.items.find(v=>v.stationSlot==='browser');assert.equal(monitor.type,'home');const again=await request(route,{action:'prepare-station'},owner.cookie);assert.equal(again.data.revision,first.data.revision);assert.deepEqual(again.data.items.map(v=>v.id),first.data.items.map(v=>v.id));
 const guest=await request('/api/studio/register',{username:'station_guest',password:'Disposable-station-guest-2026',displayName:'Participante'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);assert.equal((await request(route,{action:'prepare-station'},guest.cookie)).status,403);
 const navigate=await request(route,{action:'navigate',id:monitor.id,url:'https://example.test/lesson',expectedRevision:1},guest.cookie);assert.equal(navigate.status,200);assert.equal(navigate.data.items.find(v=>v.id===monitor.id).url,'https://example.test/lesson');assert.equal((await request(route,{action:'navigate',id:monitor.id,url:'https://example.test/stale',expectedRevision:1},guest.cookie)).status,409);
 const held=await request(route,{action:'lock',id:monitor.id},owner.cookie);assert.equal((await request(route,{action:'navigate',id:monitor.id,url:'https://example.test/blocked',expectedRevision:2},guest.cookie)).status,409);await request(route,{action:'release',id:monitor.id,token:held.data.token},owner.cookie);
 assert.equal((await request(route,{action:'navigate',id:monitor.id,url:'javascript:alert(1)',expectedRevision:2},guest.cookie)).status,400);const tutorial=await request(route,{action:'navigate',id:monitor.id,url:'smarttwin://tutorial',expectedRevision:2},guest.cookie);assert.equal(tutorial.status,200);assert.equal(tutorial.data.items.find(v=>v.id===monitor.id).asset,'modules/logistica-industrial/practices/assets/tutorials/cedi-01-guide.mp4');
}, true, true));

test('direct video shares its playhead and pause, rejects other controllers and retires state on source change',()=>fixture(async({request,owner,room})=>{
 const base='/api/studio/rooms/'+room.id, route=base+'/workshop';
 const created=await request(route,{action:'create',item:{kind:'browser',url:'smarttwin://tutorial'}},owner.cookie);
 assert.equal(created.status,200);
 const id=created.data.id, url='smarttwin://tutorial';
 const update=(playing,time,expectedRevision,cookie=owner.cookie)=>request(route,{action:'playback',id,url,playing,time,expectedRevision},cookie);
 assert.equal((await update(true,-1,1)).status,400);
 const start=await update(true,7.25,1);assert.equal(start.status,200);
 const active=start.data.items.find(item=>item.id===id);
 assert.equal(active.playback.time,7.25);assert(active.playback.playing);assert(active.playback.updatedAt<=start.data.sampledAt);
 const guest=await request('/api/studio/register',{username:'playback_receiver',password:'Disposable-playback-guest-2026'});
 await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const late=await request(route,undefined,guest.cookie);assert.deepEqual(late.data.items.find(item=>item.id===id).playback,active.playback);
 assert.equal((await update(false,9,2,guest.cookie)).status,403);
 assert.equal((await update(false,9,1)).status,409);
 const pause=await update(false,12.5,2);assert.equal(pause.status,200);
 assert.equal(pause.data.items.find(item=>item.id===id).playback.playing,false);
 const replay=await request(route,undefined,guest.cookie);assert.equal(replay.data.items.find(item=>item.id===id).playback.time,12.5);
 const source=await request(route,{action:'navigate',id,url:'https://example.test/new.mp4',expectedRevision:3},owner.cookie);
 assert.equal(source.status,200);assert.equal(source.data.items.find(item=>item.id===id).playback,undefined);
 assert.equal((await update(true,10,4)).status,409);
}));
test('a scanned unit has one holder; a valid packing release identifies its recipient carton in the shared history',()=>fixture(async({request,owner,room})=>{
 const guest=await request('/api/studio/register',{username:'packing_guest',password:'Disposable-packing-guest-2026'});
 await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const route='/api/studio/rooms/'+room.id;
 const action=(payload,cookie=guest.cookie)=>request(route+'/action',payload,cookie);
 const objectId='actor:bottle-2',containerId='actor:packing-carton';
 const deposit={type:'release',objectId,containerId,pose:{position:[1,1,1],quaternion:[0,0,0,1]}};
 assert.equal((await action({type:'grab',objectId})).status,200);
 assert.equal((await action({...deposit,containerId:objectId})).status,400);
 assert.equal((await action({type:'grab',objectId},owner.cookie)).status,409);
 assert.equal((await action(deposit)).status,200);
 const state=(await request(route+'?after=0',undefined,owner.cookie)).data.room;
 assert.equal(state.locks.length,0);
 assert.ok(state.events.some(event=>event.payload.type==='release'&&event.payload.objectId===objectId&&event.payload.containerId===containerId));
 assert.equal((await action({type:'grab',objectId},owner.cookie)).status,200);
},false));

async function fixture(run,enabled=true,emptyLevel=false){
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'smarttwin-room-media-')),calls=[],api=apiModule.createApiHandler({dataDir:directory,requireSecureCookies:false,maintenanceIntervalMs:0,roomMedia:enabled?{url:'ws://127.0.0.1:7880',apiKey:key,apiSecret:secret,fetch:async(url,options)=>{calls.push({url,options});return Response.json({});}}:{}}),server=http.createServer(api);
 try{
  await api.studio.bootstrapOwner({username:'room_owner',password:'Disposable-room-owner-2026',invitationOnly:false});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const request=async(route,body,cookie,headers={},method=body===undefined?'GET':'POST')=>{const response=await fetch(origin+route,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...(cookie?{Cookie:cookie}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body)});return{status:response.status,data:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
  const owner=await request('/api/studio/login',{username:'room_owner',password:'Disposable-room-owner-2026'}),scene=api.studio.access.publicCatalog().scenes[0],source=api.studio.access.publicProject(scene.id);
  const document=emptyLevel?{format:'hello-webxr-editor',version:1,imports:[],rooms:{[scene.roomId]:{overrides:[],additions:[]}},
   studio:{version:1,scenes:[{id:scene.roomId,name:'Nivel de prueba'}],startRoomId:scene.roomId}}:source.document;
  const saved=await request('/api/projects',{name:'Sala de prueba',document},owner.cookie);assert.equal(saved.status,201,JSON.stringify(saved.data));
  const created=await request('/api/studio/rooms',{projectId:saved.data.project.id,projectRevision:saved.data.project.revision,roomId:scene.roomId,state:{},name:'Práctica compartida'},owner.cookie);assert.equal(created.status,201,JSON.stringify(created.data));await run({api,request,owner,room:created.data.room,calls,origin});
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));api.close();assert.equal(path.dirname(fs.realpathSync(directory)),fs.realpathSync(os.tmpdir()));fs.rmSync(directory,{recursive:true,force:true});}
}

test('catalog sessions work at the personal project limit and reuse one immutable source without authoring privileges',()=>fixture(async({api,request})=>{
 const guest=await request('/api/studio/register',{username:'quota_creator',password:'Disposable-quota-creator-2026',displayName:'Creador sin administración'}),cookie=guest.cookie,user=guest.data.user;
 assert(!user.superadmin);const scene=api.studio.access.publicCatalog().scenes[0],source=api.studio.access.publicProject(scene.id);
 for(let n=0;n<2;n++)assert.equal((await request('/api/projects',{name:'Proyecto personal '+n,document:source.document},cookie)).status,201);
 assert.equal((await request('/api/projects',{name:'Tercero',document:source.document},cookie)).data.code,'project_quota_exceeded');
 const before=api.studio.access.usage(user.id);assert.equal(before.projects,2);
 // View-only accounts may host a simulation, without being promoted to editor.
 api.studio.db.prepare("UPDATE studio_users SET role='viewer' WHERE id=?").run(user.id);
 const projectIds=new Set();for(let n=0;n<3;n++){
  const created=await request('/api/studio/rooms',{projectId:source.id,projectRevision:source.revision,roomId:scene.roomId,state:{version:1},name:'Sesión '+n},cookie);assert.equal(created.status,201,JSON.stringify(created.data));const room=created.data.room;
  assert.equal(room.role,'host');assert.equal(room.hostId,user.id);assert(room.permissions.manage);projectIds.add(room.projectId);
  const project=(await request('/api/projects/'+room.projectId,undefined,cookie)).data.project;assert.equal(project.access.canEdit,false);assert.equal(project.access.canShare,false);assert.equal(project.access.sourceProjectId,source.id);
  assert.equal((await request('/api/projects/'+room.projectId,{name:'No editable',document:project.document,expectedRevision:1},cookie,{},'PUT')).status,403);
  await request('/api/studio/rooms/'+room.id+'/leave',{},cookie);
 }
 assert.equal(projectIds.size,1);assert.equal(api.studio.access.usage(user.id).projects,2);assert.equal((await request('/api/projects',undefined,cookie)).data.projects.length,2);
 assert.equal((await request('/api/studio/me',undefined,cookie)).data.user.permissions.editor,false);
 const recent=(await request('/api/studio/rooms',undefined,cookie)).data.rooms;assert.equal(recent.length,3);assert(recent.every(room=>room.role==='host'&&!room.authorityOnline));
 const resumed=await request('/api/studio/rooms/join',{code:recent[0].code,role:'observer'},cookie);assert.equal(resumed.status,200);assert.equal(resumed.data.room.role,'host');
 assert.equal((await request('/api/studio/rooms',{projectId:source.id,projectRevision:source.revision+1,roomId:scene.roomId,state:{}},cookie)).status,409);
 assert.equal((await request('/api/studio/rooms',{projectId:source.id,projectRevision:source.revision,roomId:'not-in-source',state:{}},cookie)).data.code,'room_scene_invalid');
 assert.equal((await request('/api/studio/rooms',{projectId:'public-not-published',projectRevision:1,roomId:scene.roomId,state:{}},cookie)).status,404);
 // A new publication revision can keep the same document. Its source revision
 // still has to survive a leave/create cycle, rather than reusing old metadata.
 const originalPublic=api.studio.access.publicProject.bind(api.studio.access);api.studio.access.publicProject=id=>({...originalPublic(id),revision:source.revision+1});
 const newer=await request('/api/studio/rooms',{projectId:source.id,projectRevision:source.revision+1,roomId:scene.roomId,state:{}},cookie);assert.equal(newer.status,201);
 assert(!projectIds.has(newer.data.room.projectId));assert.equal((await request('/api/projects/'+newer.data.room.projectId,undefined,cookie)).data.project.access.sourceRevision,source.revision+1);
}));

test('session history is private and only its creator can finish it, including after leaving and at a full storage quota',()=>fixture(async({api,request,owner,calls})=>{
 const creator=await request('/api/studio/register',{username:'history_creator',password:'Disposable-history-creator-2026',displayName:'Anfitrión'}),outsider=await request('/api/studio/register',{username:'history_outsider',password:'Disposable-history-outsider-2026',displayName:'Otra persona'}),scene=api.studio.access.publicCatalog().scenes[0],source=api.studio.access.publicProject(scene.id);
 const created=await request('/api/studio/rooms',{projectId:source.id,projectRevision:source.revision,roomId:scene.roomId,state:{},name:'Sala de la cuenta normal'},creator.cookie);assert.equal(created.status,201);const room=created.data.room,route='/api/studio/rooms/'+room.id;
 assert.equal((await request('/api/studio/rooms',undefined,outsider.cookie)).data.rooms.length,0);
 await request('/api/studio/rooms/join',{code:room.code},owner.cookie);assert.equal((await request(route+'/close',{},owner.cookie)).status,403,'A site administrator joining as participant cannot close somebody else session.');
 await request(route+'/media',{},creator.cookie);await request(route+'/media',{},owner.cookie);await request(route+'/action',{type:'grab',objectId:'held-box'},owner.cookie);
 const board=await request(route+'/workshop',{action:'create',item:{kind:'board'}},creator.cookie);assert.equal(board.status,200);assert.equal((await request(route+'/workshop',{action:'lock',id:board.data.id},owner.cookie)).status,200);
 await request(route+'/leave',{},creator.cookie);assert.equal((await request('/api/studio/rooms',undefined,creator.cookie)).data.rooms.length,1);
 const occupied=api.studio.access.usage(creator.data.user.id).usedBytes;
 api.studio.access.setQuota(creator.data.user.id,{storageBytes:1024});
 assert.equal((await request(route+'/close',{},creator.cookie)).status,200);await Promise.all([...api.studio.media.pending]);
 assert.equal((await request(route,undefined,owner.cookie)).status,404);assert.equal((await request('/api/studio/rooms/join',{code:room.code},outsider.cookie)).status,404);
 assert.equal(api.studio.db.prepare('SELECT COUNT(*) AS n FROM studio_locks WHERE room_id=?').get(room.id).n,0);assert.equal(api.studio.db.prepare('SELECT COUNT(*) AS n FROM studio_members WHERE room_id=? AND active=1').get(room.id).n,0);
 for(const table of ['studio_workshop_locks','studio_room_workshops','studio_room_events'])assert.equal(api.studio.db.prepare('SELECT COUNT(*) AS n FROM '+table+' WHERE room_id=?').get(room.id).n,0);assert(api.studio.access.usage(creator.data.user.id).usedBytes<occupied,'Finalizing releases the transient state storage.');
 assert.equal((await request('/api/studio/rooms',undefined,creator.cookie)).data.rooms.length,0);assert.equal((await request('/api/projects/'+room.projectId,undefined,owner.cookie)).status,403);
 assert(calls.some(call=>call.url.endsWith('/RemoveParticipant')&&JSON.parse(call.options.body).identity===owner.data.user.id));
}));
test('only authenticated room members receive short-lived microphone/data grants and no server secret',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/media';assert.equal((await request(route,{})).status,401);assert.equal((await request(route,{},owner.cookie,{Origin:'https://other.invalid'})).status,403);
 const other=await request('/api/studio/register',{username:'other_user',password:'Disposable-other-user-2026',displayName:'Otro'});assert.equal(other.status,201);assert.equal((await request(route,{},other.cookie)).status,403);
 const response=await request(route,{},owner.cookie);assert.equal(response.status,200);assert(!JSON.stringify(response.data).includes(secret));const [header,body,signature]=response.data.token.split('.'),claims=JSON.parse(Buffer.from(body,'base64url'));assert.equal(signature,createHmac('sha256',secret).update(header+'.'+body).digest('base64url'));assert.equal(claims.sub,owner.data.user.id);assert.equal(claims.video.room,'smarttwin-'+room.id);assert.deepEqual(claims.video.canPublishSources,['microphone','camera']);assert.equal(claims.video.canPublishData,true);assert.equal(claims.video.roomAdmin,undefined);assert(claims.exp-claims.nbf<=125);
 const me=await request('/api/studio/me',undefined,owner.cookie);assert.equal(me.data.capabilities.roomRealtime.enabled,true);assert.equal(me.data.capabilities.maxRoomParticipants,10);
}));
test('leaving and logging out revoke the media participant through the local server API',()=>fixture(async({api,request,owner,room,calls})=>{
 const route='/api/studio/rooms/'+room.id;await request(route+'/media',{},owner.cookie);await request(route+'/leave',{},owner.cookie);await Promise.all([...api.studio.media.pending]);assert.equal(calls.length,1);assert.equal(calls[0].url,'http://127.0.0.1:7880/twirp/livekit.RoomService/RemoveParticipant');assert.equal(JSON.parse(calls[0].options.body).identity,owner.data.user.id);assert.equal((await request(route+'/media',{},owner.cookie)).status,403);
 await request('/api/studio/rooms/join',{code:room.code},owner.cookie);await request(route+'/media',{},owner.cookie);await request('/api/studio/logout',{},owner.cookie);await Promise.all([...api.studio.media.pending]);assert.equal(calls.length,2);assert.equal(api.studio.media.sessions.size,0);
}));
test('the eleventh participant is refused while ten members can connect',()=>fixture(async({request,room})=>{
 for(let i=0;i<10;i++){const user=await request('/api/studio/register',{username:'participant_'+i,password:'Disposable-participant-2026',displayName:'Participante '+i});assert.equal(user.status,201);const joined=await request('/api/studio/rooms/join',{code:room.code},user.cookie);assert.equal(joined.status,i<9?200:409);if(i===9)assert.equal(joined.data.code,'room_full');}
}));
test('an installation without its own media service reports unavailable without contacting a vendor',()=>fixture(async({request,owner,room})=>{const result=await request('/api/studio/rooms/'+room.id+'/media',{},owner.cookie);assert.equal(result.status,503);assert.equal(result.data.code,'room_media_unconfigured');},false));
test('public unencrypted service URLs and missing secrets fail configuration',()=>{assert.throws(()=>new mediaModule.RoomMedia({}, {url:'ws://public.example',apiKey:key,apiSecret:secret}));assert.throws(()=>new mediaModule.RoomMedia({}, {url:'wss://voice.example',apiKey:key,apiSecret:'short'}));});
test('signed local webhooks reject tampering and remove a participant reusing an old join token after leaving',()=>fixture(async({api,request,owner,room,calls})=>{
 const body={event:'participant_joined',room:{name:'smarttwin-'+room.id},participant:{identity:owner.data.user.id}},now=Math.floor(Date.now()/1000),token=mediaModule.sign(secret,key,{exp:now+60,nbf:now-5,sha256:createHash('sha256').update(JSON.stringify(body)).digest('base64')}),route='/api/studio/room-media/webhook';
 assert.equal((await request(route,body)).status,401);assert.equal((await request(route,{...body,id:'tampered'},undefined,{Authorization:token})).status,401);
 assert.equal((await request(route,body,undefined,{Authorization:Buffer.from('null').toString('base64url')+'.'+Buffer.from('null').toString('base64url')+'.invalid'})).status,401);
 await request('/api/studio/rooms/'+room.id+'/media',{},owner.cookie);assert.equal((await request(route,body,undefined,{Authorization:token})).status,200);assert.equal(calls.length,1);assert.equal(JSON.parse(calls[0].options.body).permission.canPublish,false);
 await request('/api/studio/rooms/'+room.id+'/leave',{},owner.cookie);await Promise.all([...api.studio.media.pending]);assert.equal(calls.length,2);assert.equal((await request(route,body,undefined,{Authorization:token})).status,200);assert.equal(calls.length,3);
}));

test('participants independently control simultaneous microphones; only the creator can mute others',()=>fixture(async({api,request,owner,room})=>{
 const mutedTracks=[],peers=new Map(),route='/api/studio/rooms/'+room.id,guest=await request('/api/studio/register',{username:'voice_guest',password:'Disposable-voice-guest-2026',displayName:'Estudiante'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const a=owner.data.user.id,b=guest.data.user.id;peers.set(a,false);peers.set(b,false);let maximum=0;
 api.studio.media.fetch=async(url,options)=>{const body=JSON.parse(options.body);if(url.endsWith('/ListParticipants'))return Response.json({participants:Array.from(peers,([identity,canPublish])=>({identity,permission:{canPublish}}))});if(url.endsWith('/GetParticipant'))return Response.json({tracks:[{sid:'TR_'+body.identity,source:'MICROPHONE',muted:false}]});if(url.endsWith('/MutePublishedTrack'))mutedTracks.push(body.identity);if(url.endsWith('/UpdateParticipant'))peers.set(body.identity,body.permission.canPublish);if(url.endsWith('/RemoveParticipant'))peers.delete(body.identity);maximum=Math.max(maximum,[...peers.values()].filter(Boolean).length);return Response.json({});};
 assert.equal((await request(route,undefined,owner.cookie)).data.room.voice.mode,'open');assert((await request(route,undefined,owner.cookie)).data.room.voice.microphones[b].muted);
 assert.equal((await request(route+'/voice',{action:'mute',participantId:a},guest.cookie)).status,403);assert.equal((await request(route+'/voice',{action:'mute-all'},guest.cookie)).status,403);
 assert.equal((await request(route+'/voice',{action:'unmute',participantId:b},owner.cookie)).status,403);
 assert.equal((await request(route+'/voice',{action:'request'},guest.cookie)).status,200);assert.deepEqual((await request(route,undefined,owner.cookie)).data.room.voice.requests,[b]);
 const changes=await Promise.all([request(route+'/voice',{action:'unmute'},owner.cookie),request(route+'/voice',{action:'unmute'},guest.cookie)]);assert(changes.every(row=>row.status===200));assert.equal(maximum,2);assert.equal(peers.get(b),true);assert.equal(peers.get(a),true);
 await request(route+'/voice',{action:'mute',participantId:b},owner.cookie);assert.equal(peers.get(b),true,'Muting retains the existing publication capability.');assert(mutedTracks.includes(b));assert(api.studio.media.voice.state(room.id).microphones[b].muted);assert.equal(peers.get(a),true);assert.equal((await request(route+'/voice',{action:'unmute'},guest.cookie)).status,200);assert.equal(peers.get(b),true);
 await request(route+'/voice',{action:'mute-all'},owner.cookie);assert(api.studio.media.voice.state(room.id).microphones[b].muted);assert(!api.studio.media.voice.state(room.id).microphones[a].muted,'Mute others must leave the creator microphone unchanged.');await request(route+'/voice',{action:'mute'},owner.cookie);assert(api.studio.media.voice.state(room.id).microphones[a].muted);assert(mutedTracks.includes(a));assert.equal(peers.get(a),true);
 await request(route+'/voice',{action:'unmute'},guest.cookie);const joins=await request(route+'/media',{},guest.cookie),claims=JSON.parse(Buffer.from(joins.data.token.split('.')[1],'base64url'));assert.equal(claims.video.canPublish,false);assert((await request(route,undefined,owner.cookie)).data.room.voice.microphones[b].muted,'Rejoining always starts muted.');
}));

test('a media-server failure cannot enable capture and mute failure leaves the authoritative state muted',()=>fixture(async({api,request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id,guest=await request('/api/studio/register',{username:'voice_failure',password:'Disposable-voice-failure-2026',displayName:'Estudiante'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);let allowed=0;
 api.studio.media.fetch=async(url,options)=>{if(url.endsWith('/ListParticipants'))return Response.json({participants:[{identity:owner.data.user.id}]});if(JSON.parse(options.body).permission?.canPublish)allowed++;return new Response('{}',{status:503});};
 const result=await request(route+'/voice',{action:'unmute'},guest.cookie);assert.equal(result.status,503);assert.equal(allowed,1);assert((await request(route,undefined,owner.cookie)).data.room.voice.microphones[guest.data.user.id].muted);
 const muted=await request(route+'/voice',{action:'mute',participantId:guest.data.user.id},owner.cookie);assert.equal(muted.status,503);assert((await request(route,undefined,owner.cookie)).data.room.voice.microphones[guest.data.user.id].muted);
}));

test('a site superadmin joining somebody else session has no microphone moderation privilege',()=>fixture(async({api,request,owner})=>{
 const guest=await request('/api/studio/register',{username:'session_creator',password:'Disposable-voice-creator-2026',displayName:'Creador'}),scene=api.studio.access.publicCatalog().scenes[0],source=api.studio.access.publicProject(scene.id);
 const saved=await request('/api/projects',{name:'Sesión del participante',document:source.document},guest.cookie),created=await request('/api/studio/rooms',{projectId:saved.data.project.id,projectRevision:saved.data.project.revision,roomId:scene.roomId,state:{},name:'Sesión propia'},guest.cookie);assert.equal(created.status,201);
 const room=created.data.room;await request('/api/studio/rooms/join',{code:room.code},owner.cookie);const route='/api/studio/rooms/'+room.id+'/voice';assert(owner.data.user.superadmin);
 assert.equal((await request(route,{action:'mute',participantId:guest.data.user.id},owner.cookie)).status,403);assert.equal((await request(route,{action:'mute-all'},owner.cookie)).status,403);assert.equal((await request(route,{action:'unmute'},owner.cookie)).status,200);
 assert.equal((await request(route,{action:'mute',participantId:owner.data.user.id},guest.cookie)).status,200);
}));

test('camera is self opt-in, independent from microphone moderation, and reset by a fresh media session',()=>fixture(async({request,owner,room,calls})=>{
 const guest=await request('/api/studio/register',{username:'camera_guest',password:'Disposable-camera-guest-2026',displayName:'Cámara'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);const route='/api/studio/rooms/'+room.id;
 await request(route+'/media',{},guest.cookie);const initial=(await request(route,undefined,guest.cookie)).data.room.voice;assert(initial.microphones[guest.data.user.id].muted);assert(!initial.cameras[guest.data.user.id].enabled);
 await request(route+'/voice',{action:'camera-off'},guest.cookie);assert.equal(JSON.parse(calls.at(-1).options.body).permission.canPublish,false,'An off command cannot grant camera access before the first opt-in.');
 assert.equal((await request(route+'/voice',{action:'camera-on',participantId:guest.data.user.id},owner.cookie)).status,403);
 assert.equal((await request(route+'/voice',{action:'camera-on'},guest.cookie)).status,200);let permission=JSON.parse(calls.at(-1).options.body).permission;assert.deepEqual(permission.canPublishSources,['CAMERA']);assert(permission.canPublish);
 assert.equal((await request(route+'/voice',{action:'unmute'},guest.cookie)).status,200);permission=JSON.parse(calls.at(-1).options.body).permission;assert.deepEqual(permission.canPublishSources,['MICROPHONE','CAMERA']);
 await request(route+'/voice',{action:'mute',participantId:guest.data.user.id},owner.cookie);permission=JSON.parse(calls.at(-1).options.body).permission;assert.deepEqual(permission.canPublishSources,['MICROPHONE','CAMERA']);
 await request(route+'/voice',{action:'camera-off'},guest.cookie);permission=JSON.parse(calls.at(-1).options.body).permission;assert.equal(permission.canPublish,true);assert.deepEqual(permission.canPublishSources,['MICROPHONE','CAMERA']);assert(!(await request(route,undefined,guest.cookie)).data.room.voice.cameras[guest.data.user.id].enabled);
 await request(route+'/voice',{action:'camera-on'},guest.cookie);await request(route+'/media',{},guest.cookie);assert(!(await request(route,undefined,guest.cookie)).data.room.voice.cameras[guest.data.user.id].enabled);
}));

test('objects wait for the authoritative host, while release and conversation membership remain possible',()=>fixture(async({request,owner,room})=>{
 const guest=await request('/api/studio/register',{username:'authority_guest',password:'Disposable-authority-guest-2026',displayName:'Participante'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);const route='/api/studio/rooms/'+room.id;
 assert.equal((await request(route+'/action',{type:'grab',objectId:'box-test'},guest.cookie)).status,200);await request(route+'/leave',{},owner.cookie);const state=(await request(route,undefined,guest.cookie)).data.room;assert.equal(state.authorityOnline,false);
 const blocked=await request(route+'/action',{type:'control',objectId:'control-test',action:'start'},guest.cookie);assert.equal(blocked.status,409);assert.equal(blocked.data.code,'room_authority_offline');assert.equal((await request(route+'/action',{type:'release',objectId:'box-test'},guest.cookie)).status,200);
 await request('/api/studio/rooms/join',{code:room.code},owner.cookie);assert((await request(route,undefined,guest.cookie)).data.room.authorityOnline);assert.equal((await request(route+'/action',{type:'grab',objectId:'box-test'},guest.cookie)).status,200);
}));
test('a delayed join permission update cannot overtake the participant camera opt-in',()=>fixture(async({api,request,owner,room})=>{
 const media=api.studio.media;let releaseFirst,updates=0;const permissions=[];media.fetch=async(url,options)=>{if(url.endsWith('/UpdateParticipant')){updates++;permissions.push(JSON.parse(options.body).permission);if(updates===1)await new Promise(resolve=>releaseFirst=resolve);}return Response.json({});};
 const synchronization=media.voice.enforce(room.id,owner.data.user.id);await new Promise(resolve=>setImmediate(resolve));assert(releaseFirst);const command=request('/api/studio/rooms/'+room.id+'/voice',{action:'camera-on'},owner.cookie);
 try{await new Promise(resolve=>setTimeout(resolve,30));assert.equal(updates,1,'Join synchronization and device commands must use one ordered permission queue.');}finally{releaseFirst();}
 await synchronization;assert.equal((await command).status,200);assert.deepEqual(permissions.at(-1).canPublishSources,['CAMERA']);assert(media.voice.state(room.id).cameras[owner.data.user.id].enabled);
}));

const screenPose={monitor:{position:[1,1.8,-3],quaternion:[0,0,0,1]}};
test('a catalog room keeps the customized revision, authored panels and access to the assets it uses',()=>fixture(async({api,request,origin})=>{
 api.studio.publicSceneId='vr-robot-dispatch';
 const author=await request('/api/studio/register',{username:'layout_author',password:'Disposable-layout-author-2026'});
 assert.equal(author.status,201);
 const route='/api/library/original-scenes/public/vr-robot-dispatch';
 const opened=await request(route+'?edit=1',undefined,author.cookie);
 assert.equal(opened.status,200);
 const document=opened.data.project.document;
 const hall=document.rooms.hall, walls=hall.additions.filter(item=>item.name.includes('RV pared lateral'));
 assert.equal(walls.length,2);
 for(const wall of walls){wall.position[1]=2.8;wall.scale[1]=5.6;}
 hall.additions=hall.additions.filter(item=>item.id!=='custom-demo-workshop-browser');
 const modelId='import-room-triangle', unrelatedId='import-unused-triangle';
 for(const id of [modelId,unrelatedId]){
  const mesh=Buffer.from(`o ${id}\nv 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n`);
  document.imports.push({id,path:id+'.obj',dataUrl:'data:text/plain;base64,'+mesh.toString('base64')});
 }
 hall.additions.push({...walls[0],id:'custom-imported-room-model',name:'Modelo de la sala',descriptor:{importId:modelId},behaviors:[]});
 const saved=await request(route,{name:'Instalación personalizada',expectedRevision:0,document},author.cookie,{},'PUT');
 assert.equal(saved.status,200,JSON.stringify(saved.data));
 const assetUrl=id=>saved.data.project.document.imports.find(item=>item.id===id).url;
 const current=(await request(route,undefined,author.cookie)).data.project;
 assert.equal(current.document.studio.demoWorkshopPanels,1);
 const created=await request('/api/studio/rooms',{projectId:current.id,projectRevision:current.revision,roomId:'hall'},author.cookie);
 assert.equal(created.status,201,JSON.stringify(created.data));
 const room=created.data.room;
 const guest=await request('/api/studio/register',{username:'layout_guest',password:'Disposable-layout-guest-2026'});
 const assetStatus=async id=>(await fetch(origin+assetUrl(id),{method:'HEAD',headers:{Cookie:guest.cookie}})).status;
 assert.equal(await assetStatus(modelId),403);
 await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const shared=(await request('/api/projects/'+room.projectId,undefined,guest.cookie)).data.project;
 assert.equal(shared.name,'Instalación personalizada');
 assert.deepEqual(shared.document.rooms.hall.additions.filter(item=>item.name.includes('RV pared lateral')).map(item=>item.scale[1]),[5.6,5.6]);
 assert(!shared.document.rooms.hall.additions.some(item=>item.id==='custom-demo-workshop-browser'));
 assert.equal(shared.document.studio.demoWorkshopPanels,1);
 assert.equal(await assetStatus(modelId),200);
 assert.equal(await assetStatus(unrelatedId),403);
 await request('/api/studio/rooms/'+room.id+'/leave',{},guest.cookie);
 assert.equal(await assetStatus(modelId),403);
}));

test('the movable screen exists while idle and its shared pose survives stop, move and restart',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id, voice=route+'/voice', workshop=route+'/workshop';
 const id=workshopSchema.ROOM_PRESENTATION_MONITOR_ID;
 const placed=(await request(voice,{action:'screen-place',...screenPose},owner.cookie)).data.voice.presentation;
 assert.equal(placed.presenterId,null);
 assert.deepEqual(placed.monitor,{...screenPose.monitor,panelId:id});
 const guest=await request('/api/studio/register',{username:'monitor_guest',password:'Disposable-monitor-guest-2026'});
 await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const idle=(await request(workshop,undefined,guest.cookie)).data.items;
 assert.equal(idle.find(item=>item.id===id).url,'smarttwin://presentation');
 const first=await request(voice,{action:'screen-on',...screenPose},owner.cookie);
 assert.equal(first.status,200);
 const lock=(await request(workshop,{action:'lock',id},guest.cookie)).data;
 assert.equal((await request(voice,{action:'screen-place',...screenPose},owner.cookie)).status,409);
 const movedPose={position:[4,2,-5],quaternion:[0,0,0,1]};
 const moved=await request(workshop,{action:'transform',id,token:lock.token,expectedRevision:1,pose:movedPose},guest.cookie);
 assert.equal(moved.status,200);
 await request(workshop,{action:'release',id,token:lock.token},guest.cookie);
 const playing=(await request(route,undefined,guest.cookie)).data.room.voice.presentation;
 assert.deepEqual(playing.monitor,{...movedPose,panelId:id});
 assert.equal(playing.shareId,first.data.voice.presentation.shareId);
 await request(voice,{action:'screen-off',shareId:first.data.voice.presentation.shareId},owner.cookie);
 const stopped=(await request(route,undefined,guest.cookie)).data.room.voice.presentation;
 assert.equal(stopped.presenterId,null);
 assert.deepEqual(stopped.monitor,{...movedPose,panelId:id});
 assert.deepEqual((await request(workshop,undefined,guest.cookie)).data.items.find(item=>item.id===id).position,movedPose.position);
 const next=await request(voice,{action:'screen-on',...screenPose},guest.cookie);
 assert.equal(next.status,200);
 assert.deepEqual(next.data.voice.presentation.monitor,stopped.monitor);
 assert.equal((await request(workshop,undefined,guest.cookie)).data.items.filter(item=>item.kind==='browser').length,1);
 const activeRemoval=await request(workshop,{action:'delete',id},owner.cookie);
 assert.equal(activeRemoval.data.code,'presentation_in_use');
 await request(voice,{action:'screen-off',shareId:next.data.voice.presentation.shareId},owner.cookie);
 assert.equal((await request(workshop,{action:'delete',id},owner.cookie)).status,200);
 assert.equal((await request(route,undefined,guest.cookie)).data.room.voice.presentation.monitor,null);
},true,true));

test('screen sharing is exclusive, source verified, and only its presenter or room creator can stop or place it',()=>fixture(async({api,request,owner,room,calls})=>{
 const route='/api/studio/rooms/'+room.id,voice=route+'/voice',guests=[];
 const monitor=await request(route+'/workshop',{action:'create',item:{kind:'browser',url:'https://example.test/presentation'}},owner.cookie);
 assert.equal(monitor.status,200);const panelId=monitor.data.id;
 assert.equal((await request(voice,{action:'screen-on',...screenPose,panelId:'unknown-panel'},owner.cookie)).status,400);
 for(let n=0;n<2;n++){const guest=await request('/api/studio/register',{username:'screen_guest_'+n,password:'Disposable-screen-guest-2026',displayName:'Invitado'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);guests.push(guest);}
 const start=(guest)=>request(voice,{action:'screen-on',...screenPose,panelId},guest.cookie),results=await Promise.all(guests.map(start));assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);const index=results.findIndex(r=>r.status===200),presenter=guests[index],other=guests[1-index],lease=results[index].data.voice.presentation;
 assert.equal(lease.presenterId,presenter.data.user.id);assert.equal(lease.trackSid,null);assert.deepEqual(lease.monitor,{...screenPose.monitor,panelId});assert.equal((await request(voice,{action:'screen-place',...screenPose},other.cookie)).status,403);assert.equal((await request(voice,{action:'screen-off',shareId:lease.shareId},other.cookie)).status,403);
 const interrupted=await request(route+'/workshop',{action:'navigate',id:panelId,url:'https://example.test/clip.mp4',expectedRevision:1},other.cookie);
 assert.equal(interrupted.data.code,'presentation_in_use');
 assert.equal((await request(route,undefined,other.cookie)).data.room.voice.presentation.monitor.panelId,panelId);
 const permission=JSON.parse(calls.filter(c=>c.url.endsWith('/UpdateParticipant')).at(-1).options.body).permission;assert.deepEqual(permission.canPublishSources,['SCREEN_SHARE']);
 assert.equal((await request(voice,{action:'screen-ready',shareId:lease.shareId,trackSid:'TR_native_screen'},other.cookie)).status,403);
 assert.equal((await request(voice,{action:'screen-ready',shareId:lease.shareId,trackSid:'TR_native_screen'},presenter.cookie)).status,409,'The SID must actually exist on this participant and be a display source.');
 const original=api.studio.media.fetch;api.studio.media.fetch=async(url,opts)=>url.endsWith('/GetParticipant')?Response.json({tracks:[{sid:'TR_native_screen',source:'SCREEN_SHARE'}]}):original(url,opts);
 assert.equal((await request(voice,{action:'screen-ready',shareId:lease.shareId,trackSid:'TR_native_screen'},presenter.cookie)).status,200);
 await request(voice,{action:'camera-on'},presenter.cookie);await request(voice,{action:'unmute'},presenter.cookie);await request(voice,{action:'camera-off'},presenter.cookie);await request(voice,{action:'mute'},presenter.cookie);
 const combined=JSON.parse(calls.filter(c=>c.url.endsWith('/UpdateParticipant')).at(-1).options.body).permission;assert.deepEqual(combined.canPublishSources,['MICROPHONE','CAMERA','SCREEN_SHARE'],'Independent device updates must preserve the ongoing screen grant.');
 assert.equal((await request(voice,{action:'screen-place',monitor:{...screenPose.monitor,position:[2,2,-4]}},owner.cookie)).status,200);assert.equal((await request(voice,{action:'screen-off',shareId:lease.shareId},owner.cookie)).status,200);const stopped=(await request(route,undefined,presenter.cookie)).data.room.voice.presentation;assert.equal(stopped.presenterId,null);assert.deepEqual(stopped.monitor.position,[2,2,-4]);
 const next=await start(other),nextLease=next.data.voice.presentation;assert.equal(next.status,200);assert.notEqual(nextLease.shareId,lease.shareId);await request(voice,{action:'screen-off',shareId:lease.shareId},owner.cookie);await api.studio.media.voice.presentation.unpublished(room.id,presenter.data.user.id,'TR_native_screen');assert.equal(api.studio.media.voice.presentation.state(room.id).shareId,nextLease.shareId,'Late stop and unpublish events cannot end a new presentation.');
 await request(route+'/leave',{},other.cookie);assert.equal(api.studio.media.voice.presentation.state(room.id).presenterId,null);assert.deepEqual(api.studio.media.voice.presentation.state(room.id).monitor.position,[2,2,-4]);
}));
test('screen reservations expire, reject malformed monitor poses, roll back media failures and reset on a fresh session',()=>fixture(async({api,request,owner,room})=>{
 const voice='/api/studio/rooms/'+room.id+'/voice',media=api.studio.media;
 for(const monitor of [{position:[0,0,0],quaternion:[0,0,0,0]},{position:[1e8,0,0],quaternion:[0,0,0,1]}])assert.equal((await request(voice,{action:'screen-on',monitor},owner.cookie)).status,400);
 const original=media.fetch;media.fetch=async()=>new Response('{}',{status:503});assert.equal((await request(voice,{action:'screen-on',...screenPose},owner.cookie)).status,503);assert.equal(media.voice.presentation.state(room.id).presenterId,null);media.fetch=original;
 let result=await request(voice,{action:'screen-on',...screenPose},owner.cookie);assert.equal(result.status,200);const now=media.now;media.now=()=>now()+31000;assert.equal(media.voice.state(room.id).presentation.presenterId,null,'A browser abandoned before publication cannot block the room.');media.now=now;
 result=await request(voice,{action:'screen-on',...screenPose},owner.cookie);assert.equal(result.status,200);
 const selected=result.data.voice.presentation.monitor;
 assert.match(selected.panelId,/^surface:browser:/,'Sharing should reuse the monitor authored in the active level.');
 await request('/api/studio/rooms/'+room.id+'/media',{},owner.cookie);
 assert.equal(media.voice.presentation.state(room.id).presenterId,null);
 assert.deepEqual(media.voice.presentation.state(room.id).monitor,selected);
}));

test('creator screen stop mutes first and retires its permission only after unpublish, with a deadline for an unresponsive presenter',()=>fixture(async({api,request,owner,room})=>{
 const media=api.studio.media,route='/api/studio/rooms/'+room.id+'/voice',guest=await request('/api/studio/register',{username:'screen_retirement',password:'Disposable-screen-retirement-2026',displayName:'Presentador'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);const id=guest.data.user.id,permissions=[],muted=[],removed=[];let published=true;
 media.fetch=async(url,opts)=>{const body=JSON.parse(opts.body);if(url.endsWith('/GetParticipant'))return Response.json({tracks:published?[{sid:'TR_retiring_screen',source:'SCREEN_SHARE'}]:[]});if(url.endsWith('/UpdateParticipant'))permissions.push(body.permission);if(url.endsWith('/MutePublishedTrack'))muted.push(body.track_sid);if(url.endsWith('/RemoveParticipant'))removed.push(body.identity);return Response.json({});};
 let lease=(await request(route,{action:'screen-on',...screenPose},guest.cookie)).data.voice.presentation;await request(route,{action:'screen-ready',shareId:lease.shareId,trackSid:'TR_retiring_screen'},guest.cookie);
 await request(route,{action:'screen-off',shareId:lease.shareId},owner.cookie);assert.deepEqual(muted,['TR_retiring_screen']);assert.deepEqual(permissions.at(-1).canPublishSources,['SCREEN_SHARE'],'Do not overtake the receiver ontrack callback by revoking an existing publication.');assert.equal(media.voice.presentation.state(room.id).presenterId,null);assert.equal((await request(route,{action:'screen-on',...screenPose},guest.cookie)).status,409);
 published=false;await media.voice.presentation.unpublished(room.id,id,'TR_retiring_screen');assert.deepEqual(permissions.at(-1).canPublishSources,[]);assert.equal(media.voice.presentation.retiring.size,0);
 lease=(await request(route,{action:'screen-on',...screenPose},guest.cookie)).data.voice.presentation;published=true;await request(route,{action:'screen-ready',shareId:lease.shareId,trackSid:'TR_retiring_screen'},guest.cookie);await request(route,{action:'screen-off',shareId:lease.shareId},owner.cookie);
 const now=media.now;media.now=()=>now()+11000;media.voice.presentation.audit();await Promise.all([...media.pending]);media.now=now;assert(removed.includes(id),'A presenter refusing to unpublish cannot retain the source grant.');assert.equal(media.voice.presentation.retiring.size,0);
}));

test('the shared workshop persists boards, strokes, modular poses and validated measurements for late members',()=>fixture(async({api,request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop',guest=await request('/api/studio/register',{username:'workshop_guest',password:'Disposable-workshop-guest-2026',displayName:'Constructor'});assert.equal((await request(route,undefined,guest.cookie)).status,403);await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const create=async item=>{const r=await request(route,{action:'create',item},guest.cookie);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};const board=await create({kind:'board',position:[0,1.5,-3]});await create({kind:'stroke',boardId:board.id,points:[[0,0,0],[.3,.2,0]],color:'#e14343'});const module=await create({kind:'module',module:'wall',size:[2,2.5,.1],position:[0,1.25,-4]});const measure=await create({kind:'measure',area:true,points:[[0,0,0],[4,0,0],[4,0,3],[0,0,3]],metrics:{area:999}});assert.equal(measure.items.at(-1).metrics.area,12);assert.equal(measure.items.at(-1).metrics.length,14);
 const snapshot=await request(route,undefined,owner.cookie);assert.equal(snapshot.data.items.length,4);assert.equal((await request(route+'?since='+snapshot.data.revision,undefined,owner.cookie)).data.items,undefined);assert(api.studio.access.usage(owner.data.user.id).roomBytes>Buffer.byteLength(JSON.stringify(room.state||{})));
 const lock=await request(route,{action:'lock',id:module.id},guest.cookie);assert.equal(lock.status,200);assert.equal((await request(route,{action:'lock',id:module.id},owner.cookie)).status,409);assert.equal((await request(route,{action:'transform',id:module.id,token:'forged',expectedRevision:1,pose:{position:[2,1.25,-4]}},guest.cookie)).status,409);
 const moved=await request(route,{action:'transform',id:module.id,token:lock.data.token,expectedRevision:1,pose:{position:[2,1.25,-4],quaternion:[0,0,0,1]}},guest.cookie);assert.equal(moved.status,200);assert.equal(moved.data.items.find(v=>v.id===module.id).revision,2);assert.equal((await request(route,{action:'transform',id:module.id,token:lock.data.token,expectedRevision:1,pose:{position:[3,1,-4]}},guest.cookie)).status,409);
 await request('/api/studio/rooms/'+room.id+'/leave',{},guest.cookie);const recovered=await request(route,{action:'lock',id:module.id},owner.cookie);assert.equal(recovered.status,200,'An absent member cannot retain the construction lease.');await request(route,{action:'release',id:module.id,token:recovered.data.token},owner.cookie);
 await request(route,{action:'clear-board',id:board.id},owner.cookie);const cleaned=(await request(route,undefined,owner.cookie)).data.items;assert(cleaned.some(v=>v.id===board.id));assert(!cleaned.some(v=>v.boardId===board.id));assert(cleaned.some(v=>v.kind==='measure'));
}));
test('the workshop rejects observer writes, unsafe links, invalid polygons, unbounded input and cross-author deletion',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop',observer=await request('/api/studio/register',{username:'workshop_observer',password:'Disposable-workshop-observer-2026',displayName:'Observador'});await request('/api/studio/rooms/join',{code:room.code,role:'observer'},observer.cookie);assert.equal((await request(route,{action:'create',item:{kind:'board'}},observer.cookie)).status,403);
 for(const item of [{kind:'browser',url:'javascript:alert(1)'},{kind:'browser',url:'https://name:secret@example.com'},{kind:'module',module:'__proto__'},{kind:'module',module:'block',size:[1e8,1,1]},{kind:'stroke',points:[[0,0,0],[0,0,0]]},{kind:'measure',area:true,points:[[0,0,0],[1,0,0],[1,1,0],[0,1,.5]]},{kind:'stroke',boardId:'missing',points:[[0,0,0],[1,1,0]]}])assert.equal((await request(route,{action:'create',item},owner.cookie)).status,400,JSON.stringify(item));
 const youtube=await request(route,{action:'create',item:{kind:'browser',url:'https://youtu.be/M7lc1UVf-VE'}},owner.cookie);assert.equal(youtube.status,200);assert.match(youtube.data.items[0].embed,/youtube-nocookie.com\/embed\/M7lc1UVf-VE/);assert.equal(youtube.data.revision,1,'Rejected actions cannot change the durable room revision.');
 const guest=await request('/api/studio/register',{username:'workshop_other',password:'Disposable-workshop-other-2026',displayName:'Otro'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);assert.equal((await request(route,{action:'delete',id:youtube.data.id},guest.cookie)).status,403);assert.equal((await request(route,undefined,guest.cookie)).data.items.length,1);
}));

test('shared board undo is atomic for each author and erased strokes cannot be extended by an in-flight write',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop';
 const guest=await request('/api/studio/register',{username:'board_guest',password:'Disposable-board-guest-2026'});
 await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const board=await request(route,{action:'create',item:{kind:'board'}},owner.cookie);
 assert.equal(board.status,200);
 const boardId=board.data.id;
 const draw=(x,cookie,continuation=false)=>request(route,{action:'create',continuation,
  item:{kind:'stroke',boardId,strokeGroup:'same-group',points:[[x,0,0]]}},cookie);
 const own=await draw(-.4,owner.cookie),first=await draw(.1,guest.cookie),second=await draw(.4,guest.cookie,true);
 for(const result of [own,first,second])assert.equal(result.status,200);
 assert.equal((await request(route,{action:'delete',id:own.data.id},guest.cookie)).status,403);
 assert.equal((await request(route,{action:'clear-board',id:boardId},guest.cookie)).status,403);
 const observer=await request('/api/studio/register',{username:'board_observer',password:'Disposable-board-observer-2026'});
 await request('/api/studio/rooms/join',{code:room.code,role:'observer'},observer.cookie);
 const late=await request(route,undefined,observer.cookie);
 assert.equal(late.data.items.filter(item=>item.boardId===boardId).length,3);
 assert.equal((await draw(.5,observer.cookie)).status,403);
 const undone=await request(route,{action:'delete',id:first.data.id},guest.cookie);
 assert.equal(undone.status,200);
 assert.deepEqual(undone.data.items.map(item=>item.id),[boardId,own.data.id]);
 assert.equal((await draw(.6,guest.cookie,true)).data.code,'workshop_stroke_removed');
 const cleared=await request(route,{action:'clear-board',id:boardId},owner.cookie);
 assert.deepEqual(cleared.data.items.map(item=>item.id),[boardId]);
},true,true));

test('duplicate writes survive reconnect, leases remain transient, and revocation precedes replay',()=>fixture(async({api,request,owner,room})=>{
 const guest=await request('/api/studio/register',{username:'scan_guest',password:'Test-scan-guest-2026'});
 const route='/api/studio/rooms/'+room.id,tool=route+'/workshop';
 const join=role=>request('/api/studio/rooms/join',{code:room.code,role},guest.cookie);
 const post=(body,cookie=guest.cookie)=>request(tool,body,cookie);
 assert.equal((await join('participant')).status,200);
 const create={action:'create',operationId:'create_block_1',item:{kind:'module',module:'block'}};
 const responses=await Promise.all([post(create),post(create)]);
 assert.deepEqual(responses.map(r=>r.status),[200,200]);
 assert.equal(responses.filter(r=>r.data.replayed).length,1);
 const {id,revision}=responses[0].data;
 for(const {data} of responses){
  assert.equal(data.id,id);assert.equal(data.items.length,1);assert.equal(data.revision,1);
 }
 const conflict=await post({...create,item:{kind:'board'}});
 assert.equal(conflict.status,409);assert.equal(conflict.data.code,'room_operation_conflict');
 const lock=await post({action:'lock',id});
 assert.equal(lock.data.revision,revision);
 assert.equal((await post({action:'lock',id},owner.cookie)).status,409);
 const move={action:'transform',operationId:'move_block_2',id,token:lock.data.token,expectedRevision:1,
  pose:{position:[1,1,-2],quaternion:[0,0,0,1]}};
 const moved=await post(move);assert.equal(moved.data.revision,2);
 const rejected=await post({...move,operationId:'different_move'});
 assert.equal(rejected.status,409);assert.equal(rejected.data.code,'workshop_conflict');
 assert.equal((await post({action:'release',id,token:move.token})).data.revision,2);
 const action={type:'control',objectId:'drive',action:'start',operationId:'begin_check'};
 const send=body=>request(route+'/action',body,guest.cookie);
 const first=await send(action);assert.equal(first.status,200);
 assert.equal((await request(route+'/leave',{},guest.cookie)).status,200);
 assert.equal((await post(create)).status,403);
 const late=await join('participant');
 assert.equal(late.data.room.events.filter(e=>e.type==='action').length,1);
 const retried=await send(action);
 assert.equal(retried.data.sequence,first.data.sequence);assert.equal(retried.data.replayed,true);
 const again=await post(create);
 assert.equal(again.data.revision,2);assert.equal(again.data.id,id);
 assert.deepEqual(again.data.items[0].position,[1,1,-2]);
 const poll=await request(tool+'?since=2',undefined,owner.cookie);
 assert(!poll.data.items);assert.deepEqual(poll.data.moving,[]);
 assert.equal((await post({action:'lock',id})).status,200);
 await join('observer');assert.equal((await post(create)).status,403);assert.equal((await send(action)).status,403);
 assert.equal((await post({action:'lock',id},owner.cookie)).status,200);
 const receipts=()=>api.studio.db.prepare('SELECT * FROM studio_room_receipts WHERE room_id=?').all(room.id);
 assert.equal(receipts().length,3);assert(!JSON.stringify(receipts()).includes(move.token));
 await request(route+'/close',{},owner.cookie);
 assert.equal(receipts().length,0);assert.equal((await post(create)).status,404);
},false,true));

test('late arrivals get only the host clock and a local card index, leaving the guide clears it',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id;
 const guest=await request('/api/studio/register',{username:'clock_guest',password:'Test-clock-guest-2026'});
 const clock={actor:'drone',phase:.25,playing:false,rate:1.5};
 const panorama={route:'cloud',id:'museum',index:0,guide:true,pos:[1,0,1],target:[0,0,0],clock,card:1};
 const send=(cookie,values)=>request(route+'/pose',{position:[0,0,0],quaternion:[0,0,0,1],panorama:{...panorama,...values}},cookie);
 assert.equal((await send(owner.cookie,{clock:{...clock,phase:2}})).status,400);
 assert.equal((await send(owner.cookie,{card:12})).status,400);
 assert.equal((await send(owner.cookie,{guideAt:1,url:'private',volume:.8,gps:[1,2]})).status,200);
 const joined=await request('/api/studio/rooms/join',{code:room.code},guest.cookie);
 const data=joined.data.room,lead=data.participants.find(p=>p.id===room.hostId).pose;
 assert(lead.guideAt>1&&lead.guideAt<=data.serverTime);
 assert.deepEqual(lead.panorama,panorama);
 assert.equal((await send(guest.cookie,{})).status,200);
 const poll=async()=> (await request(route,undefined,guest.cookie)).data.room;
 const other=(await poll()).participants.find(p=>p.id!==room.hostId).pose;
 assert(!other.guideAt&&!other.panorama.guide&&!other.panorama.clock&&other.panorama.card===undefined);
 await request(route+'/leave',{},owner.cookie);
 const after=await poll();assert(!after.authorityOnline);
 assert(!after.participants.some(p=>p.id===room.hostId));assert.equal(after.revision,0);
},false,true));

test('workshop leases rotate per acquisition, hide authorization tokens, and reject a late release from a previous grab',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop',created=await request(route,{action:'create',item:{kind:'module',module:'block'}},owner.cookie),id=created.data.id,first=await request(route,{action:'lock',id},owner.cookie),renewed=await request(route,{action:'lock',id,token:first.data.token},owner.cookie);assert.equal(renewed.data.token,first.data.token);assert.equal(renewed.data.leaseId,first.data.leaseId);const next=await request(route,{action:'lock',id},owner.cookie);assert.notEqual(next.data.token,first.data.token);assert.notEqual(next.data.leaseId,first.data.leaseId);assert.equal((await request(route,{action:'release',id,token:first.data.token},owner.cookie)).status,409);const state=await request(route,undefined,owner.cookie);assert.equal(state.data.moving[0].leaseId,next.data.leaseId);assert(!JSON.stringify(state.data).includes(next.data.token));await request(route,{action:'release',id,token:next.data.token},owner.cookie);assert.equal((await request(route,undefined,owner.cookie)).data.moving.length,0);
}));
test('workshop screen budgets reject extra boards without losing existing shared content',()=>fixture(async({request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop';for(let n=0;n<12;n++)assert.equal((await request(route,{action:'create',item:{kind:'board'}},owner.cookie)).status,200);assert.equal((await request(route,{action:'create',item:{kind:'board'}},owner.cookie)).status,409);const state=(await request(route,undefined,owner.cookie)).data;assert.equal(state.items.length,12);assert.equal(state.revision,12);
}));

test('changing to observer hides the old visual lease and still permits releasing the users own reservation',()=>fixture(async({api,request,owner,room})=>{
 const guest=await request('/api/studio/register',{username:'workshop_demoted',password:'Disposable-workshop-demoted-2026',displayName:'Observador'});await request('/api/studio/rooms/join',{code:room.code},guest.cookie);const route='/api/studio/rooms/'+room.id+'/workshop',created=await request(route,{action:'create',item:{kind:'module',module:'block'}},guest.cookie),lock=await request(route,{action:'lock',id:created.data.id},guest.cookie);api.studio.db.prepare('UPDATE studio_members SET role=? WHERE room_id=? AND user_id=?').run('observer',room.id,guest.data.user.id);assert.equal((await request(route,undefined,owner.cookie)).data.moving.length,0);assert.equal((await request(route,{action:'release',id:created.data.id,token:lock.data.token},guest.cookie)).status,200);assert.equal((await request(route,{action:'lock',id:created.data.id},owner.cookie)).status,200);
}));

test('collaborative art replicates concurrent strokes, protected layers, author history and reconnects',()=>fixture(async({api,request,owner,room})=>{
 const route='/api/studio/rooms/'+room.id+'/workshop';
 async function join(username,role){
  const u=await request('/api/studio/register',{username,password:'Disposable-artistic-2026',displayName:username});
  const joined=await request('/api/studio/rooms/join',{code:room.code,role},u.cookie);
  assert.equal(joined.status,200);return u;
 }
 const guest=await join('artist_two');
 const act=async(user,body,status=200,path=route)=>{
  const r=await request(path,body,user.cookie);
  assert.equal(r.status,status,JSON.stringify(r.data).slice(0,300));return r.data;
 };
 const read=(user,since)=>act(user,undefined,200,route+(since==null?'':'?changes=1&since='+since));
 const {id}=await act(owner,{action:'create',item:{kind:'board',canvasFormat:'portrait'}});
 const add={action:'edit-layers',op:'add',id,layer:'base',expectedRevision:1};
 const layer=await act(guest,add);
 assert.equal(layer.items[0].layers.length,2);
 await act(owner,add,409);
 const set={action:'edit-layers',id,layer:layer.selected,op:'set',key:'locked',value:true,expectedRevision:2};
 await act(guest,set,403);
 const draw=(name,color)=>({action:'create',operationId:name,baseRevision:layer.revision,
  item:{kind:'stroke',layerId:layer.selected,boardId:id,points:[[0,0,0],[.1,.1,0]],color,strokeGroup:name}});
 const a=draw('art_operation_a','#2166dd'),b=draw('art_operation_b','#ff2211');
 const concurrent=await Promise.all([act(owner,a),act(guest,b)]);
 assert.deepEqual(concurrent.map(r=>r.appended.length).sort(),[1,2]);
 const retry=await act(guest,b);
 assert.equal(retry.replayed,true);assert.equal(retry.appended.length,2);
 const delta=await read(owner,layer.revision);
 const rebuilt=layer.items.concat(delta.appended);
 assert.deepEqual(rebuilt,(await read(guest)).items);
 const spectator=await join('watch_art','observer');
 assert.deepEqual((await read(spectator)).items,rebuilt);
 await act(spectator,draw('read_only_a','#cc1111'),403);
 await act(spectator,set,403);
 const undo={action:'ink-history',boardId:id,redo:false};
 await act(guest,undo);
 const changed=await read(owner,delta.revision);
 assert.equal(changed.items.length,2);assert.equal(changed.items[1].color,a.item.color);
 const redo=await act(guest,{...undo,redo:true});
 assert.deepEqual(redo.items,rebuilt);
 await act(owner,set);
 await act(guest,draw('locked_art','#cc2233'),409);
 await act(guest,undo,409);
 await act(owner,{...set,expectedRevision:3,value:false});
 const mask={action:'create',item:{kind:'stroke',boardId:id,layerId:layer.selected,mask:'hide',brush:'eraser',shape:'free',line:'solid',points:[[0,0,0]],width:.015,hardness:.8}};
 await act(guest,mask,403);await act(owner,mask);
 const paint3D={action:'create',item:{kind:'stroke',brush:'spray',shape:'free',line:'solid',points:[[0,0,0]],surface:'ink-test',faces:[0]}};
 await act(guest,paint3D);
 await act(owner,{...paint3D,item:{...paint3D.item,surface:'ink-next'}});
 const history={action:'ink-history',surface:true,surfaceId:'ink-test',redo:false};
 const result=await act(guest,history);
 assert.deepEqual(result.items.filter(i=>i.surface).map(i=>i.surface),['ink-next']);
 await act(guest,{...history,redo:true});
 const before=await read(guest);
 await act(owner,draw('final_paint','#ff1199'));
 api.studio.workshop.streams.clear();
 const reconnected=await read(guest,before.revision);
 assert.deepEqual(reconnected.items,(await read(spectator)).items);
 assert.equal(reconnected.items.length,before.items.length+1);
 const waitPath=route+'?changes=1&wait=1&since='+reconnected.revision;
 const waitForListener=async()=>{
  for(let i=0;i<80&&!api.studio.workshop.listeners?.size;i++)await new Promise(r=>setTimeout(r,4));
  assert.equal(api.studio.workshop.listeners.size,1);
 };
 const listening=act(spectator,undefined,200,waitPath);await waitForListener();
 await act(guest,draw('wake_listener','#abc123'));
 const next=await listening;
 assert.equal(next.appended[0].color,'#abc123');assert.equal(next.revision,reconnected.revision+1);
 assert.equal(api.studio.workshop.listeners.size,0);
 const imported={action:'open-artwork',operationId:'import_layered_01',board:reconnected.items.find(i=>i.id===id),
  target:id,activeLayer:layer.selected,strokes:reconnected.items.filter(i=>i.boardId===id)};
 const share=route+'?import=1';
 await act(guest,imported,403,share);await act(spectator,imported,403,share);
 await act(owner,{...imported,strokes:[...imported.strokes,paint3D.item]},400,share);
 assert.equal((await read(guest)).revision,next.revision);
 const copy=await act(owner,imported,200,share);
 assert.notEqual(copy.id,id);assert.equal(copy.selected,layer.selected);
 assert(copy.items.filter(s=>s.boardId===copy.id).every(s=>s.ownerId===copy.items[0].ownerId));
 assert.equal(copy.items.filter(s=>s.boardId===copy.id).length,imported.strokes.length);
 assert.deepEqual((await read(guest)).items,copy.items);
 assert.equal((await act(owner,imported,200,share)).replayed,true);
 const statue={action:'open-artwork',target:'ink-test',strokes:[paint3D.item]};
 await act(owner,statue,409,share);
 await act(owner,{...statue,target:'ink-empty',strokes:[{...paint3D.item,surface:'ink-empty',paintLayer:8}]},200,share);
 const rev=(await read(guest)).revision;
 const leaving=act(guest,undefined,403,route+'?changes=1&wait=1&since='+rev);await waitForListener();
 await request('/api/studio/rooms/'+room.id+'/leave',{},guest.cookie);
 await act(owner,draw('after_leave','#ff0000'));
 await leaving;assert.equal(api.studio.workshop.listeners.size,0);
 await act(guest,undefined,403);
 const {default:landscape}=await import('../../packages/tools/collaboration/src/LandscapeStudy.js');
 const study=landscape(workshopSchema.sketch.layers.stack()[0]);
 const saved=await act(owner,{action:'open-artwork',...study,pose:{position:[0,1,-1],quaternion:[0,0,0,1]}},200,share);
 assert.equal(saved.items.filter(s=>s.boardId===saved.id).length,study.strokes.length);
 assert.deepEqual((await read(spectator)).items,saved.items);
},false,true));
