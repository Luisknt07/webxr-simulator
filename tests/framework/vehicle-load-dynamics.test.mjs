import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),h=require('../legacy/test-vehicle-runtime.js'),T=h.THREE;
function tick(f,seconds,input={},hz=60){for(let i=0;i<Math.round(seconds*hz);i++){f.scene.updateMatrixWorld(true);f.api.setInput(f.record,input);f.runtime.time+=1/hz;f.api.step(1/hz);f.runtime.manualProducts.step(1/hz);}}
function mass(f,kg){const p=f.runtime.products.get(f.pallet);p.classification={...p.classification,mass:kg};p.record.components.product.config={...p.record.components.product.config,mass:kg};return p;}

test('actual loaded chassis accelerates and brakes according to total mass in both directions',()=>{
 const traces=[];
 for(const kg of [33,1700])for(const direction of [-1,1]){
  const f=h.fixture('forklift-electric-4w',false,true),p=mass(f,kg);f.v.driving=true;
  try{
   assert(f.api.pickup(f.record,p));tick(f,.5,{lift:1});tick(f,1,{throttle:direction});const launch=Math.abs(f.v.actualSpeed);
   // Equal initial speed isolates the same brake force acting on different mass.
   f.v.actualSpeed=direction*2;f.v.longitudinalAcceleration=0;f.v.loadDynamics=null;const start=f.v.distance;
   tick(f,1.8,{brake:1});assert.equal(f.v.actualSpeed,0);assert.equal(f.v.entry?.product,p);
   traces.push({kg,direction,launch,braking:f.v.distance-start,factor:f.api.loadPhysics.inertiaFactor(f.record)});
  }finally{f.runtime.stop();}
 }
 for(const direction of [-1,1]){const light=traces.find(t=>t.kg===33&&t.direction===direction),heavy=traces.find(t=>t.kg===1700&&t.direction===direction);assert(heavy.launch<light.launch*.8,JSON.stringify(traces));assert(heavy.braking>light.braking*1.1,JSON.stringify(traces));assert(light.factor>.98);}
 console.log('Loaded driving measurements:',JSON.stringify(traces));
});

test('raising heavy cargo reduces the turning envelope while a light pallet retains normal steering',()=>{
 const factors=[];
 for(const kg of [33,1700]){const f=h.fixture('forklift-electric-4w',false,true),p=mass(f,kg);f.v.driving=true;try{assert(f.api.pickup(f.record,p));f.api.applyPose(f.record,{...f.v.pose,lift:2.3},false);factors.push(f.api.loadPhysics.turnFactor(f.record));}finally{f.runtime.stop();}}
 assert(factors[0]>.98);assert(factors[1]<.6,JSON.stringify(factors));
});

test('native rigid pallet colliders leave both pockets open and keep all original actors and mass',()=>{
 const f=h.fixture(),p=f.runtime.products.get(f.pallet);try{
  const object=p.object,m=f.runtime.productMetadata(p).mass;f.runtime.manualProducts.fall(p);f.runtime.manualProducts.step(1/60);
  const entry=f.runtime.manualProducts.rigidWorld.bodies.get(p);assert(entry.body.shapes.length>=19);
  for(const side of [-1,1]){const point=new T.Vector3(side*f.config.forkSpread/2,.075,0),bodyPoint=point.sub(entry.center).multiply(entry.scale);
   assert(!entry.body.shapes.some((shape,i)=>{const offset=entry.body.shapeOffsets[i],half=shape.halfExtents;return half&&Math.abs(bodyPoint.x-offset.x)<half.x&&Math.abs(bodyPoint.y-offset.y)<half.y&&Math.abs(bodyPoint.z-offset.z)<half.z;}),'A real empty pocket must contain no rigid solid.');}
  assert.equal(p.object,object);assert.equal(f.runtime.productMetadata(p).mass,m);
 }finally{f.runtime.stop();}
});

test('a normal approach contact keeps the truck pallet in its bay and preserves inventory',()=>{
 const f=require('../support/public-demo-fixture.cjs')({manual:true}),s=f.runtime,a=s.vehicleRuntime,r=f.record(f.built.vehicle),v=r.components.vehicle;
 const p=s.products.get(f.built.incomingStock[1]),owner=s.records.get(p.item.palletOwnerId),count=owner.components.palletQueue.queue.length,entry=p.sourceEntry,object=p.object;
 try{
  const dock=a.pickupDock(r,{yaw:Math.PI},p);r.object.position.copy(dock.position).add(new T.Vector3(.25,0,1.25));r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);v.driving=true;v.parkingBrake=false;f.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
  const initial=p.object.getWorldPosition(new T.Vector3());
  for(let i=0;i<360;i++){f.scene.updateMatrixWorld(true);a.setInput(r,{throttle:1});s.execute(1/60);}
  assert(v.blocked,'Wood still stops a misaligned tine.');assert.equal(p.item.palletOwnerId,owner.id);assert.equal(owner.components.palletQueue.queue.length,count);assert.equal(p.sourceEntry,entry);assert.equal(p.sourceEntry.ownerId,owner.id);assert.equal(p.object,object);assert.equal(s.productMetadata(p).mass,33);assert.equal(v.entry,null);assert(p.object.getWorldPosition(new T.Vector3()).distanceTo(initial)<.005);assert(!p.freeMotion);
 }finally{f.close();}
});

test('the last millimetres of a seated fork can withdraw through the pallet mouth while the boards still block other movements', () => {
 const f = h.fixture(), {api, record, pallet, scene, object, v} = f;
 try {
  const product = f.runtime.products.get(pallet), forks = api.rig(record).forks;
  const mouth = product.bounds.clone().applyMatrix4(pallet.matrixWorld).min.z;
  const ceiling = new T.Vector3(0, api.productPockets(product).maxY, 0).applyMatrix4(pallet.matrixWorld).y;
  const seatedLift = ceiling - forks.getWorldPosition(new T.Vector3()).y;
  function place(insertion, side = 0, raised = 0, yaw = 0) {
   object.position.set(side, 0, 0);
   object.rotation.set(0, yaw, 0);
   scene.updateMatrixWorld(true);
   api.applyPose(record, {...v.pose, lift: seatedLift + raised}, false);
   scene.updateMatrixWorld(true);
   const tip = new T.Vector3(0, 0, v.config.forkLength).applyMatrix4(forks.matrixWorld);
   object.position.z += mouth + insertion - tip.z;
   scene.updateMatrixWorld(true);
  }
  for (const [inside, outside] of [[.004, -.001], [.3, -.15]]) {
   place(inside);
   const before = api.mechanismBoxes(record, true);
   for (const side of [-1, 1]) assert(api.pocketClearance(record, product, side));
   place(outside);
   assert.equal(api.pocketClearance(record, product, -1), null);
   assert(api.mechanismClear(record, before, true), 'Retracting directly out of the clearance cannot strike the board it was supporting.');
  }
  place(.07, -.055, 0, .025);
  f.root.rotation.y = Math.PI / 4;
  scene.updateMatrixWorld(true);
  const angled = api.mechanismBoxes(record, true);
  for (const side of [-1, 1]) assert(api.pocketClearance(record, product, side));
  object.translateZ(-.15);
  scene.updateMatrixWorld(true);
  assert(api.mechanismClear(record, angled, true), 'A slightly skewed but clear withdrawal also works at a diagonal warehouse heading.');
  f.root.rotation.y = 0;
  for (const [side, raised, yaw] of [[.25, 0, 0], [0, .03, 0], [0, 0, .3]]) {
   place(.25);
   const before = api.mechanismBoxes(record, true);
   place(.25, side, raised, yaw);
   assert.equal(api.mechanismClear(record, before, true), false, 'A turn, side shift or lift into pallet wood has to stop.');
  }
  place(.035, .25);
  const againstWood = api.mechanismBoxes(record, true);
  place(-.01, .25);
  assert.equal(api.mechanismClear(record, againstWood, true), false, 'Starting in a solid block cannot claim a verified pocket exit.');
  place(.004);
  const leaving = api.mechanismBoxes(record, true), adjacent = pallet.clone(true);
  adjacent.position.x = v.config.forkSpread / 2;
  adjacent.position.z = leaving.forks[1].min.z - .03 - product.bounds.max.z;
  f.root.add(adjacent);
  f.runtime.products.set(adjacent, {...product, object:adjacent});
  object.translateZ(-.15);
  scene.updateMatrixWorld(true);
  assert.equal(api.forksClearOfProducts(record, leaving, api.mechanismBoxes(record, true)), false, 'A second pallet still blocks the heel while the tip leaves the first pallet.');
 } finally { f.runtime.stop(); }
});

test('a painted outline or a QR label adds no solid surface to the stock geometry', () => {
 const f = h.fixture('forklift-electric-4w', false, false), stock = new T.Group();
 const material = new T.MeshBasicMaterial(), geometry = new T.BoxBufferGeometry(.12, .12, .002);
 try {
  stock.userData.editorRuntimeHelper = true;
  for (const [index, flag] of ['editorCollisionDisabled', 'editorNonCollidable', null].entries()) {
   const group = new T.Group();
   if (flag) group.userData[flag] = true;
   group.position.x = index;
   group.add(new T.Mesh(geometry, material));
   stock.add(group);
  }
  stock.updateMatrixWorld(true);
  for (let i = 0; i < 3; i++) {
   const box = new T.Box3(new T.Vector3(i-.03,-.03,-.02), new T.Vector3(i+.03,.03,.02));
   assert.equal(f.api.productIntersectsBox({object:stock},stock.matrixWorld,box), i === 2);
  }
 } finally { geometry.dispose(); material.dispose(); f.runtime.stop(); }
});

test('a tilted forklift under nonuniform scale tests the actual tip at both endpoints and in the middle of its sweep', () => {
 const f = h.fixture('forklift-electric-4w', false, false), {api, record, scene, object, v} = f;
 const geometry = new T.BoxBufferGeometry(.006,.006,.006), material = new T.MeshBasicMaterial(), block = new T.Mesh(geometry, material);
 try {
  f.root.scale.set(1.5,1,.7);
  scene.updateMatrixWorld(true);
  api.applyPose(record,{...v.pose,tilt:.24,lift:.5},false);
  scene.updateMatrixWorld(true);
  const start = api.mechanismBoxes(record,true);
  const corner = new T.Vector3(v.config.forkSpread/2, -v.config.forkThickness/2, v.config.forkLength-.01);
  const a = corner.clone().applyMatrix4(start.matrix);
  object.position.x += .30;
  scene.updateMatrixWorld(true);
  const end = api.mechanismBoxes(record,true), b = corner.clone().applyMatrix4(end.matrix);
  geometry.computeBoundingBox();
  scene.add(block);
  f.runtime.products.set(block,{object:block,bounds:geometry.boundingBox.clone()});
  block.position.copy(a); block.updateMatrixWorld(true);
  assert.equal(api.forksClearOfProducts(record,start,start),false);
  block.position.copy(b); block.updateMatrixWorld(true);
  assert.equal(api.forksClearOfProducts(record,end,end),false);
  block.position.copy(a).lerp(b,.5); block.updateMatrixWorld(true);
  assert(api.forksClearOfProducts(record,start,start));
  assert(api.forksClearOfProducts(record,end,end));
  assert.equal(api.forksClearOfProducts(record,start,end),false);
 } finally { f.runtime.products.delete(block); geometry.dispose(); material.dispose(); f.runtime.stop(); }
});
