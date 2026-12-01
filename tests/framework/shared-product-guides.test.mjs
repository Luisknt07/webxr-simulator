import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three'),demo=require('../support/public-demo-fixture.cjs');
const file=path.resolve('tests/legacy/test-shared-grabs.js'),source=fs.readFileSync(file,'utf8');
const {setup,SharedGrabs,productIdentity,captureSimulation,clock}=new Function('require','__dirname',source.slice(0,source.indexOf('async function run()'))+'\nreturn{setup,SharedGrabs,productIdentity,captureSimulation,clock:value=>now=value};')(createRequire(file),path.dirname(file));
const read=name=>fs.readFileSync(path.resolve('packages/tools/collaboration/src/'+name+'.js'),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class','class');
const RoomVisuals=new Function('THREE','validPose','productIdentity',read('RoomVisuals')+'\nreturn RoomVisuals;')(T,v=>Array.isArray(v.position)&&Array.isArray(v.quaternion),productIdentity);
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};

test('both XR hands must still be on a heavy carton when its shared reservation is granted',async()=>{
 const f=setup(),r=f.runtime,carton=f.document.addPrefab('hall','product','box-small');
 const config=f.document.getBehaviors(carton).find(row=>row.type==='product');
 f.document.setBehaviors(carton,[{...config,mass:12,width:.5,depth:.3,height:.22}]);
 f.document.setTransform(carton,{position:[0,1,0]});f.ctx.vrMode=true;
 const hands=require('../support/xr-test-hands.cjs')(T),left=new T.Group(),right=new T.Group();
 let grabs;
 try{
  r.start('hall');const product=r.products.get(carton),key=productIdentity(product);
  hands.track(f,left);hands.track(f,right);left.position.set(-.26,1.1,0);right.position.set(.26,1.1,0);f.scene.updateMatrixWorld(true);
  let acknowledge,sequence=0;const events=[];
  const action=async payload=>{events.push(payload);const result={sequence:++sequence};if(payload.type==='grab')await new Promise(resolve=>{acknowledge=resolve;});return result;};
  grabs=new SharedGrabs({room:{id:'room',role:'participant'},editor:{simulation:r},client:{user:{id:'guest'}},connection:{action},message(){}});
  left.dispatchEvent({type:'squeezestart'});right.dispatchEvent({type:'squeezestart'});await settle();
  assert.equal(grabs.stateFor(product),'pending');right.dispatchEvent({type:'squeezeend'});acknowledge();await settle();
  assert.equal(grabs.stateFor(product),null);assert.equal(r.held.size,0);assert.equal(events.at(-1).type,'release');
  left.dispatchEvent({type:'squeezeend'});left.dispatchEvent({type:'squeezestart'});right.dispatchEvent({type:'squeezestart'});await settle();
  acknowledge();await settle();assert.equal(grabs.local.get(key)?.product===product,true);assert.equal(product.directGrips.size,2);
  left.dispatchEvent({type:'squeezeend'});await settle();assert.equal(r.held.size,0);assert.equal(events.at(-1).type,'release');
 }finally{grabs?.dispose();r.stop();}
});

test('a replicated upright reset lifts off the real floor before rotating and retains collision validation',async()=>{
 const f=setup();let grabs;try{
  const object=f.document.addPrefab('hall','product');f.document.setTransform(object,{position:[0,1,0]});f.runtime.start('hall');f.ctx.editor.simulation=f.runtime;const p=f.runtime.products.get(object),key=productIdentity(p),q=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),Math.PI/2);f.runtime.setProductMatrix(p,new T.Matrix4().compose(new T.Vector3(0,.126,0),q,p.scale));
  const room={id:'room',hostId:'host',role:'host',participants:[{id:'owner',online:true,pose:{position:[0,1.6,1.5],quaternion:[0,0,0,1]}}],locks:[{objectId:key,userId:'owner'}]},s={room,client:{user:{id:'host'}},editor:{simulation:f.runtime},connection:{action:async()=>({})},message(){}};grabs=new SharedGrabs(s);clock(100);await grabs.applyEvent({type:'action',sequence:11,userId:'owner',payload:{type:'grab',objectId:key}},room);const entry=grabs.remote.get(key);assert(entry);for(let i=0;i<4;i++)assert(grabs.moveRemote(entry,{position:[0,.126,0],quaternion:[0,0,0,1]}));assert(new T.Vector3(0,1,0).transformDirection(object.matrixWorld).y>.9999);assert(object.getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3(0,.126,0))<1e-5);assert(!f.ctx.collisionWorld.testBox(p.bounds.clone().applyMatrix4(object.matrixWorld),f.runtime.productCollisionOptions(p,entry.controller)));
 }finally{if(grabs)grabs.dispose();f.runtime.stop();}
});

test('the real bottle keeps its shape in the destination hologram and all guides disappear while physics remains paused',()=>{
 const f=demo({manual:true}),r=f.runtime;try{
  f.ctx.editor.simulation=r;const product=r.products.get(f.built.packingUnits[0]),box=r.products.get(f.built.packingBox),hand=new T.Group();f.scene.add(hand);
  const position=box.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(.7,.35,0)),tilt=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),.65),scale=product.object.getWorldScale(new T.Vector3());r.setProductMatrix(product,new T.Matrix4().compose(position,tilt,scale));
  const before=product.object.matrixWorld.clone(),originals=new Set();product.object.traverse(n=>{if(n.geometry)originals.add(n.geometry);});let disposed=0;originals.forEach(g=>g.addEventListener('dispose',()=>disposed++));
  product.heldBy=hand;assert(r.productFeedback.hold(product.object));const candidate=r.updateProductPlacement(product,hand),entry=r.productFeedback.bindings.get(product.object);
  assert(candidate&&candidate.kind==='container'&&candidate.goal&&!candidate.snapped);assert.equal(r.manualProducts.packPlan(product),null,'The distant guide never authorizes an actual pack.');
  assert(!entry.helper.isBox3Helper);assert(entry.helper.geometry.attributes.position.count>24&&entry.helper.geometry.attributes.position.count<=16000);assert.equal(entry.destination.geometry,entry.helper.geometry);assert(entry.destination.children.some(n=>n.isMesh&&originals.has(n.geometry)));assert(entry.destination.visible&&entry.arrow.visible&&entry.connector.visible);
  assert(new T.Vector3(0,1,0).transformDirection(candidate.matrix).y>.99,'The preview shows the upright orientation that fits the box.');assert(product.object.matrixWorld.equals(before),'A goal cannot turn or move the real held bottle.');
  const distances=entry.connector.geometry.attributes.lineDistance;r.productFeedback.update(.016);assert.equal(entry.connector.geometry.attributes.lineDistance,distances,'Moving the guide reuses its GPU attributes.');
  const time=r.time;product.heldBy=null;r.productFeedback.update(.09);r.productFeedback.update(.1);assert.equal(r.time,time);assert.equal(r.productFeedback.bindings.size,0);assert.equal(r.productFeedback.root.children.length,0);assert.equal(disposed,0,'Borrowed source meshes are never disposed by the hologram.');
 }finally{f.close();}
});

test('fast held poses need the current owner and grab epoch, reject replays, and still sweep the real collision wall',async()=>{
 const f=setup();let grabs;try{
  const object=f.document.addPrefab('hall','product'),wall=new T.Mesh(new T.BoxBufferGeometry(.08,3,3),new T.MeshBasicMaterial());wall.position.set(.7,1,0);f.root.add(wall);f.document.setTransform(object,{position:[0,1.1,0]});f.runtime.start('hall');f.ctx.collisionWorld.invalidate(wall);f.ctx.editor.simulation=f.runtime;
  const product=f.runtime.products.get(object),key=productIdentity(product),room={id:'room',hostId:'host',role:'host',participants:[{id:'owner',online:true,pose:{position:[0,1.6,1.5],quaternion:[0,0,0,1]}}],locks:[{objectId:key,userId:'owner'}]},s={room,client:{user:{id:'host'}},editor:{simulation:f.runtime},connection:{action:async()=>({})},message(){}};grabs=new SharedGrabs(s);s.sharedGrabs=grabs;clock(100);
  await grabs.applyEvent({type:'action',sequence:11,userId:'owner',payload:{type:'grab',objectId:key}},room);assert.equal(grabs.remote.get(key).lease,11);assert.equal(f.runtime.productFeedback.bindings.size,0,'Remote hands do not leave the other user\'s local guides in the host view.');
  const original=object.getWorldPosition(new T.Vector3());f.runtime.updateHeldProducts();assert(object.getWorldPosition(new T.Vector3()).distanceTo(original)<1e-8,'A remote acquisition does not pull the load toward the owner\'s head before its first pose arrives.');
  const packet=(sequence,lease=11,x=.2)=>({version:1,sequence,lease,objectId:key,pose:{position:[x,1.1,0],quaternion:[0,0,0,1]}});
  assert(!grabs.receiveVisual(packet(1),'intruder','A'));assert(!grabs.receiveVisual(packet(1,10),'owner','A'));assert(grabs.receiveVisual(packet(1),'owner','A'));assert(!grabs.receiveVisual(packet(1),'owner','A'));const at=object.getWorldPosition(new T.Vector3());
  await grabs.applyEvent({type:'action',sequence:12,userId:'owner',payload:{type:'pose-object',objectId:key,pose:{position:[0,1.1,0],quaternion:[0,0,0,1]}}},room);assert(object.getWorldPosition(new T.Vector3()).distanceTo(at)<1e-8,'A delayed HTTP pose does not rewind a fresh fast pose.');
  assert(!grabs.receiveVisual({...packet(2),pose:{position:[0,1.1,0],quaternion:[0,0,0,2]}},'owner','A'));assert(!grabs.receiveVisual(packet(2,11,20),'owner','A'));assert(grabs.receiveVisual(packet(2,11,1.1),'owner','A'));assert(product.bounds.clone().applyMatrix4(object.matrixWorld).max.x<=.661,'Fast visual input cannot push a held body through the physical wall.');
  await grabs.applyEvent({type:'action',sequence:13,userId:'owner',payload:{type:'release',objectId:key,ownerId:'owner'}},room);await grabs.applyEvent({type:'action',sequence:14,userId:'owner',payload:{type:'grab',objectId:key}},room);assert(!grabs.receiveVisual(packet(999,11),'owner','A'),'Packets from a previous acquisition cannot move a new lease.');
 }finally{if(grabs)grabs.dispose();f.runtime.stop();}
});

test('a local release waits for a host checkpoint that contains it and ignores old held echoes in the meantime',async()=>{
 const f=setup();let grabs;try{
  const object=f.document.addPrefab('hall','product');f.document.setTransform(object,{position:[0,1.1,0]});f.runtime.start('hall');const product=f.runtime.products.get(object),key=productIdentity(product),hand=new T.Group();hand.position.set(0,1.1,.35);f.scene.add(hand);let sequence=10;
  const room={id:'room',hostId:'host',role:'participant',stateSequence:0,participants:[],locks:[{objectId:key,userId:'owner'}]},s={room,roomMedia:{status:'connected'},client:{user:{id:'owner'}},editor:{simulation:f.runtime},connection:{action:async()=>({sequence:++sequence})},message(){}};grabs=new SharedGrabs(s);s.sharedGrabs=grabs;clock(100);
  assert(f.runtime.pickupProduct(product,hand));await settle();assert(grabs.local.has(key));assert(f.runtime.releaseProduct(product,true));await settle();assert(grabs.releasing.has(key));
  await grabs.applyEvent({type:'action',sequence:12,userId:'owner',payload:{type:'release',objectId:key,ownerId:'owner'}},room);grabs.receiveRoom({...room,stateSequence:11,locks:[]});assert(grabs.holding);
  const before=object.getWorldPosition(new T.Vector3()),visuals=new RoomVisuals(s);visuals.receive({version:1,sequence:100,items:[{kind:'p',id:key,held:true,position:[2,1.1,0],quaternion:[0,0,0,1]}]});visuals.tick();assert(object.getWorldPosition(new T.Vector3()).distanceTo(before)<1e-8);
  visuals.receive({version:1,sequence:101,items:[{kind:'p',id:key,held:false,releaseSequence:12,position:[before.x,before.y-.25,before.z],quaternion:[0,0,0,1]}]});visuals.tick();assert(object.getWorldPosition(new T.Vector3()).y<before.y-.02,'A confirmed free-body pose can fall immediately without waiting for the slower checkpoint.');assert(grabs.holding,'The old pending checkpoint remains fenced until it includes this release.');grabs.receiveRoom({...room,stateSequence:12,locks:[]});assert(!grabs.holding);visuals.clear();
 }finally{if(grabs)grabs.dispose();f.runtime.stop();}
});

test('a real XR contact acquires only one asynchronous lease and sends bounded fast poses while HTTP is pending',async()=>{
 const f=demo({manual:true}),r=f.runtime;let grabs;try{
  f.ctx.vrMode=true;f.ctx.raycontrol.enabled=true;f.ctx.editor.simulation=r;const controller=new T.Group(),grip=new T.Group();f.scene.add(controller,grip);controller.userData.gripObject=grip;const data={controller,inputSource:{handedness:'right'},enabled:true};f.ctx.raycontrol.controllers=[data];r.bindProductGrip(data);const product=r.products.get(f.built.packingUnits[0]),key=productIdentity(product),point=product.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.1,0));controller.position.copy(point);grip.position.copy(point);f.scene.updateMatrixWorld(true);let sequence=20;const actions=[],packets=[];
  const s={room:{id:'room',hostId:'host',role:'participant',participants:[],locks:[{objectId:key,userId:'owner'}]},roomVisuals:{supportsGrabs:true},client:{user:{id:'owner'}},editor:{simulation:r},connection:{action:async p=>{actions.push(p);return{sequence:++sequence};}},roomMedia:{status:'connected',publish:(p,topic)=>{packets.push({p,topic});return Promise.resolve();}},message(){}};grabs=new SharedGrabs(s);product.nextManualPreview=1e12;clock(100);controller.dispatchEvent({type:'squeezestart'});await settle();assert.equal(product.heldBy,controller);assert.equal(product.directGrips.size,1);assert.equal(actions.filter(a=>a.type==='grab').length,1);assert.equal(product.nextManualPreview,0,'A new grip cannot inherit another browser clock and suppress its placement guide.');
  assert.doesNotThrow(()=>captureSimulation(r,{allowHeld:true}),'An authoritative checkpoint cannot capture private XR controller handles.');
  const entry=grabs.local.get(key);entry.sending=true;for(let t=120;t<=620;t+=20){clock(t);grabs.tick();}assert(packets.length>=8&&packets.length<=11);assert(packets.every(({p,topic})=>topic==='st.grab.v1'&&p.lease===21&&JSON.stringify(p).length<1024));assert.equal(actions.filter(a=>a.type==='pose-object').length,0,'A pending durable request cannot stall fast movement.');entry.sending=false;controller.dispatchEvent({type:'squeezeend'});await settle();assert.equal(product.heldBy,null);
 }finally{if(grabs)grabs.dispose();f.close();}
});
