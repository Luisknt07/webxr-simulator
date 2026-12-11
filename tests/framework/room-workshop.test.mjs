import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three'),{RoomWorkshop,XRWristConsole,workshopSchema:schema}=require('../support/load-room-presence.cjs');
const behaviorSchema=require('../../modules/logistica-industrial/contracts/behaviors.js');
const {hitHandle}=require('../../packages/render-three/src/SpatialPanel.cjs');
const flush=async()=>{for(let n=0;n<12;n++)await Promise.resolve();};
function fixture(){
 const canvases=[],dom={createElement(tag){assert.equal(tag,'canvas');const canvas={width:0,height:0,strokes:0},drawing={fillRect(){},strokeRect(){},fillText(){},beginPath(){},moveTo(){},lineTo(){},stroke(){canvas.strokes++;}};canvas.getContext=()=>drawing;canvases.push(canvas);return canvas;}},storage=new Map(),scene=new THREE.Scene(),root=new THREE.Group(),camera=new THREE.PerspectiveCamera(),controller=new THREE.Group(),rayContext=new THREE.Group();rayContext.name='raycasterContext';controller.add(rayContext);controller.position.set(0,1.6,0);camera.position.set(0,1.6,1);scene.add(root,camera,controller);scene.updateMatrixWorld(true);const states={},ray={states,controllers:[{controller,enabled:true,inputSource:{handedness:'left'}}],addState(name,state){states[name]=state;},activateState(){},deactivateState(){},cancelSelect(){},clearHover(){}},studio={ctx:{scene,camera,raycontrol:ray,document:dom,handedness:'right'},client:{user:{id:'me'}},editor:{root,currentProject:{id:'project'},roomId:'hall'},room:null,pose:()=>({position:[0,1.6,0],quaternion:[0,0,0,1]}),message(text){this.lastMessage=text;},guard:async fn=>fn(),immersiveMenu:{open(){},dirty:false},roomMedia:{muted:true,deafened:false,microphone:async()=>{},listen:async()=>{}}};const w=studio.workshop=new RoomWorkshop(studio,{document:dom,storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});w.tick();return{w,studio,dom,scene,root,controller,ray,canvases,storage};
}
test('measurement uses world meters, planar polygon area and rejects crossings, degenerate and non-planar areas',()=>{
 assert.equal(schema.metrics([[0,0,0],[3,4,0]]).length,5);assert.deepEqual(schema.metrics([[0,0,0],[4,0,0],[4,0,3],[0,0,3]],true),{length:14,area:12});assert.throws(()=>schema.metrics([[0,0,0],[1,0,0],[2,0,0]],true));assert.throws(()=>schema.metrics([[0,0,0],[2,2,0],[0,3,0],[3,0,0]],true));assert.throws(()=>schema.metrics([[0,0,0],[1,0,0],[1,1,0],[0,1,.1]],true));assert.throws(()=>schema.webSource('data:text/html,hello'));assert.equal(schema.webSource('https://example.com/movie.mp4').type,'video');
});

test('authored workshop surfaces remain visible in the editor and keep their own use state across reopening',async()=>{
 const f=fixture(),editor=f.studio.editor,boardOwner=new THREE.Group(),wall=new THREE.Group();
 f.w.showStationInEditor = true;
 const thumbnail=f.w.view.constructor.resourcePreview('board','Pizarra interactiva',f.dom);
 thumbnail.traverse(part=>assert(!part.userData.editorRuntimeHelper,'Catalogue camera fit must include the preview.'));
 assert(!new THREE.Box3().setFromObject(thumbnail).isEmpty());f.w.view.disposeNode(thumbnail);
 const board=behaviorSchema.defaultBehavior('workshopBoard'),monitor=behaviorSchema.defaultBehavior('workshopBrowser');
 Object.assign(board,{title:'Anotaciones de laboratorio',color:'#e14343'});
 Object.assign(monitor,{title:'Material de clase',startUrl:'https://example.test/first',offsetZ:.2,width:3});
 Object.assign(boardOwner.userData,{editorId:'custom-board',editorDescriptor:{type:'workshopSurface'},editorBehaviors:[board]});
 Object.assign(wall.userData,{editorId:'custom-wall',editorBehaviors:[monitor]});
 boardOwner.position.set(0,1.6,-2); wall.position.set(4,1.6,-2); wall.scale.set(7,3,.3);
 f.root.add(boardOwner,wall);
 editor.document={getObjects:()=>f.root.children,getBehaviors:object=>behaviorSchema.normalizeBehaviors(object.userData.editorBehaviors)};
 editor.active=true; editor.changeVersion=1; f.w.tick();
 const boardId=schema.surfaces.itemId('board','custom-board'),monitorId=schema.surfaces.itemId('browser','custom-wall');
 const preview=f.w.view.nodes.get(boardId).node,screen=f.w.view.nodes.get(monitorId).node;
 assert.equal(preview.parent,boardOwner);assert.equal(screen.parent,wall);assert.equal(preview.userData.editorVisualOwnerId,boardOwner.userData.editorId);
 assert.equal(f.w.view.group.visible,false);assert(preview.visible&&screen.visible);
 assert(Math.abs(screen.getWorldScale(new THREE.Vector3()).x-1.25)<1e-6);
 const first=screen.getWorldPosition(new THREE.Vector3());wall.position.x+=2;f.w.tick();
 assert(Math.abs(screen.getWorldPosition(new THREE.Vector3()).x-first.x-2)<1e-6);

 editor.active=false; f.w.tick(); f.w.stationAction('draw',boardId);
 f.w.press(f.controller);assert.equal(f.w.gesture.boardId,boardId);
 f.controller.position.x=.28;f.w.tick();await f.w.release(f.controller);await f.w.queue;
 assert.equal(f.w.items.find(item=>item.boardId===boardId).color,'#e14343');
 await f.w.navigate(monitorId,'https://example.test/live');
 const saved=JSON.parse(f.storage.get('smarttwin-workshop:'+f.w.contextKey));
 assert.deepEqual(saved.map(item=>item.kind).sort(),['browser','stroke']);
 assert(!saved.some(item=>item.id===boardId));
 await assert.rejects(f.w.send('delete',{id:boardId}),/editor/);
 f.w.dispose();assert.equal(preview.parent,null);

 const reopened=f.studio.workshop=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:key=>f.storage.get(key),setItem:(key,value)=>f.storage.set(key,value)}});
 reopened.tick();assert(reopened.items.some(item=>item.boardId===boardId));
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/live');
 monitor.startUrl='https://example.test/revised';editor.changeVersion++;reopened.tick();
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/revised');
 f.root.remove(boardOwner);editor.changeVersion++;reopened.tick();
 assert(!reopened.items.some(item=>item.id===boardId||item.boardId===boardId));
 reopened.dispose();
});

test('restoring a local workshop layout updates both panels and keeps current workshop content',async()=>{
 const f=fixture();
 try {
  await f.w.prepareStation({position:[0,1.6,-3],quaternion:[0,0,0,1]});
  const board=f.w.items.find(item=>item.stationSlot==='board');
  const monitor=f.w.items.find(item=>item.stationSlot==='browser');
  const saved=f.w.captureLocalPanelPoses();
  await f.w.send('transform',{id:board.id,pose:{position:[1,1.6,-2],quaternion:[0,1,0,0]}});
  await f.w.send('transform',{id:monitor.id,pose:{position:[2,1.6,-3],quaternion:[0,1,0,0]}});
  await f.w.navigate(monitor.id,'https://example.test/monitor');
  const revision=f.w.revision;
  await f.w.restoreLocalPanelPoses(saved);
  assert.equal(f.w.revision,revision+1);
  assert.deepEqual(f.w.captureLocalPanelPoses(),saved);
  assert.equal(f.w.items.find(item=>item.id===monitor.id).url,'https://example.test/monitor');
  for(const pose of saved) assert.deepEqual(f.w.view.nodes.get(pose.id).node.position.toArray(),pose.position);
  const stored=JSON.parse(f.storage.get('smarttwin-workshop:'+f.w.contextKey));
  assert.deepEqual(stored.map(({id,position,quaternion})=>({id,position,quaternion})),saved);

  const newRevision=f.w.revision;
  await f.w.restoreLocalPanelPoses([{id:board.id,position:[2000,0,0],quaternion:[0,0,0,1]}]);
  assert.equal(f.w.revision,newRevision);
  const pending=f.w.restoreLocalPanelPoses(saved);
  f.studio.room={id:'shared',role:'host'};
  await pending;
  await f.w.restoreLocalPanelPoses(saved);
  assert.equal(f.w.captureLocalPanelPoses(),undefined);
  assert.equal(f.w.revision,newRevision);
 }finally{f.w.dispose();}
});

test('catalogue surfaces are common resources and room writes reference the saved project revision',()=>{
 const catalogue=require('../../modules/logistica-industrial/contracts/resourceCatalog.js');
 for(const id of ['library:workshop.board','library:workshop.browser']){
  const resource=catalogue.RESOURCES.find(value=>value.id===id);
  assert.equal(resource.status,'functional');assert.equal(resource.moduleId,undefined);
  assert.equal(catalogue.libraryTaxonomy.location(resource).subgroup,'interface');
 }
 const {validateDocument}=require('../../apps/api/server/validation.js'),RoomState=require('../../apps/api/server/room-workshop.cjs');
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:');
 const record=(id,type)=>({id,name:id,descriptor:{type:'workshopSurface'},position:[0,1.6,-2],quaternion:[0,0,0,1],scale:[1,1,1],behaviors:[behaviorSchema.defaultBehavior(type)]});
 const document=validateDocument({format:'hello-webxr-editor',version:1,imports:[],rooms:{
  hall:{overrides:[],additions:[record('custom-board','workshopBoard'),record('custom-monitor','workshopBrowser')]},
  sound:{overrides:[],additions:[record('custom-other','workshopBoard')]}
 }},item=>item);
 assert.throws(()=>behaviorSchema.normalizeBehaviors([{type:'workshopBrowser',startUrl:'javascript:alert(1)'}]),/HTTPS/);
 assert.throws(()=>behaviorSchema.normalizeBehaviors([{type:'workshopBrowser',startUrl:'https://user:secret@example.test'}]),/credenciales/);
 db.exec("CREATE TABLE studio_rooms(id TEXT PRIMARY KEY); INSERT INTO studio_rooms VALUES ('room'); CREATE TABLE studio_members(room_id TEXT,user_id TEXT,active INTEGER,role TEXT,seen_at INTEGER);");
 let projectReads=0;
 const server=new RoomState({db,now:()=>1000,access:{checkQuota(){}},store:{getProject(id,revision){
  assert.equal(id,'project');assert.equal(revision,7);projectReads++;return{document};
 }}});
 const room={id:'room',project_id:'project',project_revision:7,room_id:'hall',host_id:'host'},host={id:'host'},guest={id:'guest'};
 const boardId=schema.surfaces.itemId('board','custom-board'),monitorId=schema.surfaces.itemId('browser','custom-monitor');
 const draw=id=>({action:'create',item:{kind:'stroke',boardId:id,points:[[0,0,0],[.2,.2,0]]}});
 try{
  assert.throws(()=>server.apply(guest,room,{role:'observer'},draw(boardId)),error=>error.status===403);
  const snapshot=server.apply(guest,room,{role:'participant'},draw(boardId));
  assert(snapshot.items.some(item=>item.boardId===boardId));
  assert.throws(()=>server.apply(guest,room,{role:'participant'},draw(schema.surfaces.itemId('board','custom-other'))),/disponible/);
  assert.throws(()=>server.apply(host,room,{role:'host'},{action:'delete',id:boardId}),/editor/);
  const nav={action:'navigate',id:monitorId,url:'https://example.test/class',expectedRevision:0};
  const updated=server.apply(guest,room,{role:'participant'},nav);
  assert.equal(updated.items.find(item=>item.id===monitorId).url,nav.url);
  assert.throws(()=>server.apply(guest,room,{role:'participant'},nav),/cambió/);
  const cleared=server.apply(host,room,{role:'host'},{action:'clear-board',id:boardId});
  assert(!cleared.items.some(item=>item.boardId===boardId));
  assert.equal(projectReads,1);
 }finally{db.close();}
});
test('real board ray hits become local strokes; the 3D marker records a separate world trace and local preferences survive reload',async()=>{
 const f=fixture(),board=await f.w.create('board');f.w.setMode('draw');f.w.press(f.controller);assert(f.w.gesture);f.controller.position.x=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;const stroke=f.w.items.find(v=>v.kind==='stroke');assert.equal(stroke.boardId,board.id);assert(Math.abs(stroke.points[1][0]-.2)<.001);assert.equal(f.w.view.nodes.get(stroke.id).node.visible,false);assert(f.w.view.nodes.get(board.id).node.userData.boardCanvas.strokes>0);
 f.w.setMode('pen3d');f.w.press(f.controller);f.controller.position.x=.4;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&!v.boardId));assert(f.w.view.nodes.size===3);assert(f.storage.size>0);f.w.dispose();assert.equal(f.w.view.nodes.size,0);assert.equal(f.root.children.length,0);
});
test('modular dragging snaps translation and rotation, commits one authoritative pose and cancellation restores the saved pose',async()=>{
 const f=fixture();await f.w.create('module',{module:'block'});f.controller.position.y=.5;f.scene.updateMatrixWorld(true);f.w.setMode('move');f.w.press(f.controller);await f.w.queue;await flush();assert(f.w.gesture&&!f.w.gesture.waiting);f.controller.position.x=.43;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert.equal(f.w.selected().position[0],.4);assert.equal(f.w.selected().revision,2);f.controller.position.x=.4;f.scene.updateMatrixWorld(true);f.w.press(f.controller);await f.w.queue;await flush();f.controller.position.x=.9;f.scene.updateMatrixWorld(true);f.w.tick();f.ray.controllers[0].enabled=false;f.w.tick();assert.equal(f.w.gesture,null);assert.equal(f.w.view.nodes.get(f.w.selectedId).node.position.x,.4);f.w.dispose();
});
test('watch follows the non-primary tracked wrist, supports opposite-hand rays, mirrors the existing monitor and retires its own resources',()=>{
 const f=fixture(),xr={getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera};f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr};f.studio.ctx.cameraRig=f.scene;const map=new THREE.CanvasTexture(f.canvases[0]||{});let disposed=0;map.addEventListener('dispose',()=>disposed++);f.studio.roomPresentation={screenMaterial:{map}};const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});const watch=new XRWristConsole(f.studio);watch.tick();assert(watch.group.visible);assert.equal(watch.owner,f.controller);assert(watch.group.position.distanceTo(f.controller.position)<.2);assert(!watch.state.isSelectable({distance:.5},f.controller));assert(watch.state.isSelectable({distance:.5},new THREE.Group()));watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});watch.tick();assert(watch.video.visible);assert.equal(watch.video.material.map,map);f.ray.controllers[0].enabled=false;watch.tick(1000);assert(!watch.group.visible,'Losing the wrist owner hides its target immediately.');watch.tick(1350);assert(watch.group.visible&&watch.owner===null,'One controller uses a reachable body panel.');f.ray.controllers[1].enabled=false;watch.tick();assert(!watch.group.visible);f.studio.ctx.vrMode=false;watch.tick();assert.equal(watch.group,null);assert(!f.ray.states[watch.name]);assert.equal(disposed,0,'A wrist view must never dispose the shared presentation texture.');watch.dispose();f.w.dispose();map.dispose();
});

test('board input respects intervening geometry and late room responses cannot populate another session',async()=>{
 const f=fixture();await f.w.create('board');const wall=new THREE.Mesh(new THREE.BoxBufferGeometry(2,2,.1),new THREE.MeshBasicMaterial());wall.position.set(0,1.6,-1);f.root.add(wall);f.scene.updateMatrixWorld(true);assert.equal(f.w.hit(f.controller,true),null,'A wall must block drawing on the board behind it.');f.root.remove(wall);wall.geometry.dispose();wall.material.dispose();assert(f.w.hit(f.controller,true));let resolve;f.studio.client.request=()=>new Promise(done=>resolve=done);f.studio.room={id:'first',role:'participant'};f.w.syncContext();const pending=f.w.poll();f.studio.room={id:'second',role:'participant'};f.w.syncContext();resolve({revision:9,items:[{id:'old-room'}]});await pending;assert.equal(f.w.items.length,0);assert.equal(f.w.roomId,'second');f.w.dispose();
});

test('expanded wrist tools remain anchored while hands and view move and both hands can select the stable panel',()=>{
 const f=fixture();f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera}};
 const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});
 const watch=new XRWristConsole(f.studio);watch.tick(1000);watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick(1010);
 const anchor=watch.workspace.position.clone(),orientation=watch.workspace.quaternion.clone(),wrist=watch.group.position.clone();
 f.controller.position.x+=.25;f.studio.ctx.camera.position.x+=.15;f.scene.updateMatrixWorld(true);watch.tick(1050);
 assert(watch.group.position.distanceTo(wrist)>.01);assert.equal(watch.workspace.position.distanceTo(anchor),0);assert(watch.workspace.quaternion.equals(orientation));
 assert(watch.state.isSelectable({object:watch.panel.mesh,distance:1},f.controller));assert(watch.state.isSelectable({object:watch.panel.mesh,distance:1},other));assert(!watch.state.isSelectable({object:watch.face.mesh,distance:.1},f.controller));
 watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();assert(!watch.workspace.visible);assert(!watch.state.isSelectable({object:watch.panel.mesh,distance:1},other));
 watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();assert(watch.workspace.position.distanceTo(anchor)>.1,'Reopening brings the window back in front of the view.');
 const workspace=watch.workspace;f.studio.ctx.vrMode=false;watch.tick();assert.equal(workspace.parent,null);assert.equal(watch.workspace,null);watch.dispose();f.w.dispose();
});

test('revoked membership closes local external media and retires workshop data instead of continuing to poll it',async()=>{
 const f=fixture();f.studio.room={id:'private-room',role:'participant'};f.w.syncContext();let closed=0;f.w.onCloseBrowser=()=>closed++;f.studio.client.request=async()=>{throw Object.assign(Error('membership revoked'),{status:403});};await f.w.poll();assert(f.w.blocked&&!f.w.editable);assert.equal(f.w.items.length,0);assert.equal(f.w.view.group.parent,null);assert.equal(closed,1);f.w.tick();assert.equal(f.w.view.group.parent,null);await assert.rejects(f.w.send('create',{item:{kind:'board'}}));f.w.dispose();
});

test('preview geometry is reused and remote workshop poses interpolate without changing the durable snapshot',async()=>{
 const f=fixture();await f.w.create('module',{module:'block'});const item=JSON.parse(JSON.stringify(f.w.selected()));f.studio.room={id:'room',role:'participant'};f.w.syncContext();f.w.receive({revision:1,items:[item],moving:[{id:item.id,ownerId:'other',leaseId:'lease-one'}],sampledAt:1});const node=f.w.view.nodes.get(item.id).node,origin=node.position.clone(),packet={id:item.id,leaseId:'lease-one',sequence:1,pose:{position:[origin.x+.5,origin.y,origin.z],quaternion:[0,0,0,1]}};
 assert(!f.w.receiveVisual(packet,'forged','stream'));assert(f.w.receiveVisual(packet,'other','stream'));assert(!f.w.receiveVisual(packet,'other','stream'));assert.deepEqual(f.w.items[0].position,item.position);f.w.view.lastTick=performance.now()-16;f.w.view.tick();assert(node.position.x>origin.x&&node.position.x<origin.x+.5,'Render follows the target gradually.');f.w.receive({revision:2,items:[item],moving:[],sampledAt:2});assert(!f.w.receiveVisual({...packet,sequence:2},'other','stream'));
 let geometry;for(let i=0;i<120;i++){f.w.view.preview([[0,0,0],[i/100,1,0]]);geometry=geometry||f.w.view.previewLine.geometry;assert.equal(f.w.view.previewLine.geometry,geometry);}let disposed=0;geometry.addEventListener('dispose',()=>disposed++);f.w.view.preview([]);assert(!f.w.view.previewLine.visible);f.w.dispose();assert.equal(disposed,1);
});
test('wrist rejects hidden tiles, preserves portrait aspect, waits before changing anchors and disables editing for observers',()=>{
 const f=fixture();f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera}};const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});const canvas=f.dom.createElement('canvas');canvas.width=720;canvas.height=1280;const map=new THREE.CanvasTexture(canvas);f.studio.roomPresentation={screenMaterial:{map}};const watch=new XRWristConsole(f.studio);watch.tick(100);watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});assert.equal(watch.monitor,0);watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick(116);watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});watch.tick(132);assert(Math.abs(watch.video.scale.x-(720/1280)/(16/9))<1e-6);f.studio.room={id:'room',role:'observer'};watch.page=1;assert(watch.disabled(0));assert(!watch.disabled(8));f.ray.controllers[1].enabled=false;watch.tick(150);assert.equal(watch.bodyMode,false);watch.tick(300);assert.equal(watch.bodyMode,false);watch.tick(500);assert.equal(watch.bodyMode,true);watch.dispose();f.w.dispose();map.dispose();
});
test('a pending measurement cannot create duplicates or discard points from a new tool',async()=>{
 const f=fixture();let resolve;f.w.create=()=>new Promise(done=>resolve=done);f.w.mode='distance';f.w.points=[[0,0,0],[1,0,0]];const pending=f.w.finishMeasure();const request=f.w.measurePending;await f.w.finishMeasure();assert.equal(f.w.measurePending,request);f.w.setMode('area');f.w.points=[[2,0,0],[3,0,0],[3,0,1]];resolve();await pending;assert.equal(f.w.points.length,3);assert.equal(f.w.measurePending,null);f.w.dispose();
});

test('direct video is explicitly pausable and no more than two local video decoders remain active',async()=>{
 const f=fixture(),create=f.dom.createElement;f.dom.body={appendChild(){}};f.dom.createElement=tag=>tag==='canvas'?create(tag):{paused:true,setAttribute(){},addEventListener(){},async play(){this.paused=false;},pause(){this.paused=true;},removeAttribute(name){delete this[name];},load(){},remove(){this.removed=true;}};const ids=[];for(let n=0;n<3;n++){const result=await f.w.create('browser',{url:'https://example.test/'+n+'.mp4'});ids.push(result.id);await f.w.view.playVideo(f.w.selected());}assert.equal(f.w.view.videos.size,2);assert(!f.w.view.videos.has(ids[0]));const item=f.w.selected(),entry=f.w.view.videos.get(item.id);f.studio.ctx.vrMode=true;f.w.openBrowser(item);assert(entry.video.paused);await f.w.openBrowser(item);assert(!entry.video.paused);f.w.view.stopVideo(item.id);assert(entry.video.removed&&entry.video.paused);assert(!f.w.view.videos.has(item.id));f.w.dispose();assert.equal(f.w.view.videos.size,0);
});
test('measurement captions face the real XR view rather than the desktop mirror camera',async()=>{
 const f=fixture();await f.w.create('measure',{points:[[0,0,0],[1,0,0]],position:[0,0,0]});const xrCamera=new THREE.PerspectiveCamera();xrCamera.rotation.y=.7;xrCamera.updateMatrixWorld(true);f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getCamera:()=>xrCamera}};f.w.view.tick();const label=[...f.w.view.billboards][0],world=label.getWorldQuaternion(new THREE.Quaternion());assert(world.angleTo(xrCamera.quaternion)<1e-6);assert(world.angleTo(f.studio.ctx.camera.quaternion)>.5);f.w.dispose();
});
test('the factory station starts in a guest scene even when browser storage is unavailable',async()=>{
 const f=fixture();
 try{
  f.studio.client.user=null;
  f.studio.editor.document={getObjects:()=>[{name:'Embalaje manual · tablero de trabajo'}]};
  f.w.storage={getItem:()=>null,setItem:()=>{throw Error('Storage unavailable');}};
  f.w.tick();await f.w.queue;await flush();
  assert(f.w.stationPrepared);
  assert.deepEqual(f.w.items.map(item=>item.stationSlot),['board','browser']);
  const ids=f.w.items.map(item=>item.id);
  f.w.tick();assert.deepEqual(f.w.items.map(item=>item.id),ids);
  const pen=f.w.view.controls.find(node=>node.userData.workshopAction==='draw');
  f.studio.ctx.drivingVehicle='vehicle';f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'select');
  delete f.studio.ctx.drivingVehicle;f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'draw');
 }finally{f.w.dispose();}
});
test('prepared station has physical tool controls, stores one board and monitor, and keeps writing on the same board',async()=>{
 const f=fixture();try{await f.w.prepareStation({position:[0,1.6,-2.5],quaternion:[0,0,0,1]});await f.w.prepareStation();assert.equal(f.w.items.length,2);const board=f.w.items.find(v=>v.stationSlot==='board'),monitor=f.w.items.find(v=>v.stationSlot==='browser');assert.equal(monitor.type,'home');assert(f.w.stationPrepared);assert(f.w.view.controls.length>=12);
  const pen=f.w.view.controls.find(v=>v.userData.workshopAction==='draw');f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'draw');assert.equal(f.w.selectedId,board.id);f.controller.position.set(-1.7,1.6,0);f.scene.updateMatrixWorld(true);f.w.press(f.controller);assert(f.w.gesture);f.controller.position.x+=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&v.boardId===board.id));
  const space=f.w.view.controls.find(v=>v.userData.workshopAction==='pen3d');f.w.controlPress({object:space},f.controller);assert.equal(f.w.mode,'pen3d');f.w.press(f.controller);f.controller.position.y+=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&!v.boardId));
  await f.w.navigate(monitor.id,'https://example.test/presentation');assert.equal(f.w.items.find(v=>v.id===monitor.id).url,'https://example.test/presentation');assert(f.w.view.controls.every(v=>v.parent),'Navigation retires old monitor controls.');
  f.w.showStationInEditor = true;
  f.w.factoryStation = true;
  f.studio.editor.active = true;
  f.w.view.tick();
  assert(f.w.view.group.visible && f.w.view.nodes.get(board.id).node.visible);
  assert.equal(f.w.view.nodes.get(monitor.id).node.visible, false);
  f.studio.editor.active = false;
  f.w.view.tick();
  assert(f.w.view.nodes.get(monitor.id).node.visible);
  const count=f.w.items.length,other=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:k=>f.storage.get(k),setItem:(k,v)=>f.storage.set(k,v)}});other.syncContext();assert(other.stationPrepared);assert.equal(other.items.length,count);assert(other.items.some(v=>v.stationSlot==='board'));other.dispose();
 }finally{f.w.dispose();}
});
test('station monitor borrows the existing presentation without another decoder or disposing its texture',async()=>{
 const f=fixture();await f.w.prepareStation();const item=f.w.items.find(v=>v.stationSlot==='browser'),node=f.w.view.nodes.get(item.id).node,home=node.userData.browserHomeMap,map=new THREE.CanvasTexture(f.dom.createElement('canvas'));let disposed=0,homeDisposed=0;map.addEventListener('dispose',()=>disposed++);home.addEventListener('dispose',()=>homeDisposed++);f.studio.roomPresentation={element:{readyState:4},videoTexture:map};f.w.view.tick();assert.equal(node.userData.browserPanel.material.map,map);assert.equal(f.w.view.videos.size,0);f.w.dispose();assert.equal(disposed,0);assert.equal(homeDisposed,1);map.dispose();
});

test('prepared board and browser are rounded floating surfaces without the old shells, legs or feet',async()=>{
 const f = fixture();
 try {
  await f.w.prepareStation();
  for (const item of f.w.items.filter(item => item.stationSlot)) {
   const {node, frame, planes, bar} = f.w.view.nodes.get(item.id);
   assert.equal(frame.parent, node);
   assert(!frame.children.some(part => part.geometry && /^Box/.test(part.geometry.type) && part.geometry.parameters.height > .3));
   assert(!frame.children.some(part => part.position.y < -1.4));
   const face = item.kind === 'board' ? frame.children.find(part => part.userData.workshopBoard) : node.userData.browserPanel;
   assert.equal(face.parent, frame);
   assert.equal(face.geometry.type, 'ShapeBufferGeometry');
   assert(face.material.transparent && face.material.depthTest && !face.material.depthWrite);
   assert(planes.includes(face));
   const strip = bar.planes[0], title = planes.find(part => part.userData.workshopAction === 'panel-move');
   strip.geometry.computeBoundingBox();
   title.geometry.computeBoundingBox();
   assert.equal(strip.position.y,title.position.y);
   assert(strip.position.y+strip.geometry.boundingBox.min.y > face.geometry.boundingBox.max.y);
   assert(strip.position.x+strip.geometry.boundingBox.min.x > title.position.x+title.geometry.boundingBox.max.x);
   assert.equal(strip.userData.spatialPanelControls.length,5);
   const tool = f.w.view.controls.find(part => part.userData.workshopId === item.id &&
    part.userData.workshopAction === (item.kind === 'board' ? 'draw' : 'browser'));
   assert(face.geometry.boundingBox.min.y-tool.position.y < .25,'The main tools stay close to the surface.');
   assert(!planes.some(part => part.userData.spatialPanelHandle?.kind === 'resize'));
   const marks = face.getObjectByName('WorkshopResizeMarks');
   assert(marks);
   marks.geometry.computeBoundingBox();
   assert(face.geometry.boundingBox.containsBox(marks.geometry.boundingBox));
   for (const x of [-1,1]) for (const y of [-1,1]) {
    const uv = {x:.5+x*.47,y:.5+y*.46};
    assert.deepEqual(hitHandle({object:face,uv}),{kind:'resize',x,y});
   }
   assert.equal(hitHandle({object:face,uv:{x:.5,y:.5}}),null);
  }
  assert(f.w.view.controls.length >= 16);
 } finally { f.w.dispose(); }
});

test('the board corner can start a stroke while the drawing tool is active',async()=>{
 const f = fixture();
 try {
  await f.w.prepareStation();
  const board = f.w.items.find(item => item.stationSlot === 'board');
  const {frame,grip} = f.w.view.nodes.get(board.id);
  const face = frame.children.find(part => part.userData.workshopBoard);
  face.updateWorldMatrix(true,false);
  const point = face.localToWorld(new THREE.Vector3(-1.14,.64,0));
  const normal = new THREE.Vector3(0,0,1).transformDirection(face.matrixWorld);
  f.controller.position.copy(point).add(normal);
  f.controller.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),normal.negate());
  const hit = f.w.hit(f.controller);
  assert.equal(hit.object,face);
  assert.equal(hitHandle(hit).kind,'resize');
  f.w.setMode('draw');
  f.w.controlPress(hit,f.controller);
  assert.equal(f.w.gesture?.boardId,board.id);
  assert.equal(grip.gesture,null);
 } finally { f.w.dispose(); }
});
