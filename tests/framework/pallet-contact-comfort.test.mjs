import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),fixture=require('../support/public-demo-fixture.cjs'),T=require('three');
const center=p=>p.object.getWorldPosition(new T.Vector3());

test('loose pallets rest inside the hollow trailer without solver ejection or a collision chain',()=>{
 const f=fixture({manual:true}),s=f.runtime,a=s.vehicleRuntime,stock=f.built.incomingStock.map(o=>s.products.get(o)),starts=stock.map(center);
 try{
  for(const p of stock){s.palletQueueRuntime.picked(p);a.clearLock(p);p.directVelocity=new T.Vector3();p.directAngular=new T.Vector3();s.manualProducts.fall(p);}
  let peak=0,vertical=0,speed=0;
  for(let i=0;i<240;i++){f.scene.updateMatrixWorld(true);s.execute(1/60);stock.forEach((p,n)=>{const pos=center(p);peak=Math.max(peak,pos.distanceTo(starts[n]));vertical=Math.max(vertical,pos.y-starts[n].y);speed=Math.max(speed,p.freeMotion?.velocity.clone().setY(0).length()||0);});}
  const shell=f.built.docks[0].shell;const staticShell=[...s.manualProducts.rigidWorld.statics].find(([mesh])=>{for(let node=mesh;node;node=node.parent)if(node===shell)return true;return false;})?.[1];
  assert(staticShell);assert.equal(staticShell.body.shapes.length,4,'The two walls, roof and rear panel must leave the cargo volume empty.');
  assert(peak<.025&&vertical<.01&&speed<.1,JSON.stringify({peak,vertical,speed}));
  stock.forEach(p=>{assert.equal(s.productMetadata(p).mass,33);assert.equal(p.sourceEntry.units,4);assert(new T.Vector3(0,1,0).applyQuaternion(p.object.getWorldQuaternion(new T.Quaternion())).y>.995);});
  console.log('Trailer rest measurements:',JSON.stringify({peak,vertical,speed}));
 }finally{f.close();}
});

test('holding forward with misaligned forks cannot launch either truck pallet at desktop or XR rates',()=>{
 const traces=[];
 for(const [hz,lateral]of [[30,.18],[72,.25],[120,-.25]]){
  const f=fixture({manual:true}),s=f.runtime,a=s.vehicleRuntime,r=f.record(f.built.vehicle),v=r.components.vehicle,stock=f.built.incomingStock.map(o=>s.products.get(o)),p=stock[1],starts=stock.map(center),owner=s.records.get(p.item.palletOwnerId),entries=stock.map(p=>p.sourceEntry);
  try{
   const dock=a.pickupDock(r,{yaw:Math.PI},p);r.object.position.copy(dock.position).add(new T.Vector3(lateral,0,1.25));r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);v.driving=true;v.parkingBrake=false;f.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
   let peak=0;for(let i=0;i<hz*6;i++){f.scene.updateMatrixWorld(true);a.setInput(r,{throttle:1});s.execute(1/hz);stock.forEach((p,n)=>{peak=Math.max(peak,center(p).distanceTo(starts[n]));assert(p.object.matrixWorld.elements.every(Number.isFinite));});}
   assert(v.blocked,'Misaligned wood contact must still stop the truck.');assert(peak<.01,JSON.stringify({hz,lateral,peak}));assert.equal(owner.components.palletQueue.queue.length,2);assert.equal([...s.products.values()].filter(p=>entries.includes(p.sourceEntry)).length,2);assert.equal(v.entry,null);assert.equal(v.lostLoads||0,0);
   stock.forEach((p,n)=>{assert.equal(p.sourceEntry,entries[n]);assert.equal(p.item.palletOwnerId,owner.id);assert.equal(s.productMetadata(p).mass,33);assert(!p.freeMotion);assert.equal(p.sourceEntry.units,4);});
   traces.push({hz,lateral,peak,stock:owner.components.palletQueue.queue.length});
  }finally{f.close();}
 }
 console.log('Gentle insertion measurements:',JSON.stringify(traces));
});

test('aligned forks enter stored truck pallets while the chassis and mast stop at the load',()=>{
 const f=fixture({manual:true}),s=f.runtime,a=s.vehicleRuntime,r=f.record(f.built.vehicle),v=r.components.vehicle,world=f.ctx.collisionWorld;
 const [first,second]=f.built.incomingStock.map(o=>s.products.get(o)).sort((a,b)=>center(b).z-center(a).z);
 const axis=new T.Vector3(0,1,0),starts=[center(first),center(second)];
 const tick=(hz,input)=>{
  world.beginFrame();
  try{a.setInput(r,input);s.time+=1/hz;a.step(1/hz);}finally{world.endFrame();}
 };
 function approach(product,hz){
  const dock=a.pickupDock(r,{yaw:Math.PI},product);
  r.object.position.copy(dock.position).add(new T.Vector3(0,0,.35));
  r.object.quaternion.setFromAxisAngle(axis,dock.yaw);
  v.driving=true;v.parkingBrake=false;v.blocked=false;v.actualSpeed=v.longitudinalAcceleration=v.steering=0;
  a.applyPose(r,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight,tilt:0},false);
  f.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
  const load=product.item.box.clone().expandByScalar(-.003);
  let contactFrames=0;
  for(let frame=0;frame<hz*5&&contactFrames<hz/4;frame++){
   tick(hz,{throttle:1});
   if(v.blocked)contactFrames++;
   for(const part of [a.bodyBox(r),a.mechanismBoxes(r,true).mast])assert(!part.expandByScalar(-.003).intersectsBox(load),'Only the aligned horizontal tines may enter the pallet.');
  }
  assert(contactFrames>=hz/4,'Holding forward must stop the truck at the pallet.');
  assert(a.dockingMetrics(r,product).insertion.supported,'The stop must retain enough insertion for lifting.');
  const plan=a.pickupPlan(r,product),heel=a.rig(r).forks.getWorldPosition(new T.Vector3()).z;
  assert(plan.ready,JSON.stringify({reason:plan.reason,heelGap:heel-product.item.box.max.z,lift:v.pose.lift}));
 }
 try{
  approach(first,72);
  assert(center(first).distanceTo(starts[0])<.01&&center(second).distanceTo(starts[1])<.01);
  for(let frame=0;frame<72;frame++)tick(72,{lift:1});
  assert(v.entry?.product===first,a.pickupPlan(r,first).reason||v.warning);
  for(let frame=0;frame<180;frame++)tick(72,{throttle:-1});
  assert(center(first).distanceTo(starts[0])>.4,'The first pallet can be withdrawn on the forks.');
  assert(center(second).distanceTo(starts[1])<.01,'The next pallet stays in its bay.');

  const destination=f.record(f.built.destination);
  const drop=a.dropDock(r,{reverse:false},a.missionDestination(r,{targetId:destination.id,action:'drop'}));
  assert(drop);
  r.object.position.copy(drop.position);r.object.quaternion.setFromAxisAngle(axis,drop.yaw);
  v.actualSpeed=v.longitudinalAcceleration=0;
  f.scene.updateMatrixWorld(true);
  a.applyPose(r,{...v.pose,lift:drop.toolY-v.originWorld.y-v.config.forkBaseHeight+.12,tilt:0},false);
  s.invalidateCollision(r.object);
  for(let frame=0;frame<90;frame++)tick(72,{lift:-1});
  for(let frame=0;frame<288&&v.entry;frame++)tick(72,{throttle:-1});
  assert(!v.entry&&first.item.palletOwnerId===destination.id,'The first pallet can be deposited intact.');
  approach(second,90);
  for(let frame=0;frame<90;frame++)tick(90,{lift:1});
  assert(v.entry?.product===second,a.pickupPlan(r,second).reason||v.warning);
 }finally{f.close();}
});
