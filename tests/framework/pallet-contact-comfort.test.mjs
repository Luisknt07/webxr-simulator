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
