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

test('contact releases an accessible floor pallet from truck stock without duplicating its entry',()=>{
 const f=require('../support/public-demo-fixture.cjs')({manual:true}),s=f.runtime,a=s.vehicleRuntime,r=f.record(f.built.vehicle),v=r.components.vehicle;
 const p=s.products.get(f.built.incomingStock[1]),owner=s.records.get(p.item.palletOwnerId),count=owner.components.palletQueue.queue.length,entry=p.sourceEntry,object=p.object;
 try{
  const dock=a.pickupDock(r,{yaw:Math.PI},p);r.object.position.copy(dock.position).add(new T.Vector3(.25,0,1.25));r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);v.driving=true;v.parkingBrake=false;f.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
  for(let i=0;i<300&&p.item.palletOwnerId;i++){f.scene.updateMatrixWorld(true);a.setInput(r,{throttle:1});s.execute(1/60);}
  assert(!p.item.palletOwnerId,JSON.stringify({warning:v.warning,blocked:v.blocked,running:v.running,powered:v.powered,position:r.object.position.toArray(),pallet:p.object.getWorldPosition(new T.Vector3()).toArray(),speed:v.actualSpeed,owner:owner.id,rack:!!owner.components.palletQueue.rack}));assert.equal(owner.components.palletQueue.queue.length,count-1);assert.equal(p.sourceEntry,entry);assert.equal(p.sourceEntry.ownerId,'');assert.equal(p.object,object);assert.equal(s.productMetadata(p).mass,33);assert.equal(v.entry,null);
 }finally{f.close();}
});
