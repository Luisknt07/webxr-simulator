import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),fixture=require('../support/public-demo-fixture.cjs');
const {buildGuidanceTargets}=require('../../modules/logistica-industrial/functions/montacargas/runtime/VehicleGuidancePlanner.js');
const {defaultPlan}=require('../../projects/smarttwin/DemoMissions.js');

test('reception requires authorization, preserves declared SKU/quality and cancels only pending quantities',()=>{
 const f=fixture({manual:true}),o=f.operations;try{
  f.tick(4);assert.equal(o.snapshot().generated,0);assert.equal(o.orders.length,0);
  const product=o.addProduct({id:'QA-CRATE',name:'Retornable dañado',type:'crate',quality:'defective',mass:3});
  const order=o.createOrder(product.id,3);f.tick(1);assert.equal(o.snapshot().generated,0);o.authorize(order.id);o.pauseReceiving();f.tick(1);assert.equal(o.snapshot().generated,0);o.pauseReceiving();
  o.command('stop');f.tick(1);assert.equal(o.snapshot().generated,0);o.command('start');
  // Keep the new real load on the reception tray for inspection and withdrawal.
  o.holdReceiving();assert(o.snapshot().receptionHeld);f.tick(.2);
  let load=o.snapshot().loads.find(p=>p.sku===product.id);assert(load&&load.withdrawable);assert.equal(load.mass,3);assert.equal(load.quality,'defective');
  assert.equal(o.inspect(load.id).inspected,true);const entry=o.entry(load.id),body=entry.product?.object;o.withdraw(load.id);assert(!o.snapshot().loads.some(p=>p.id===load.id));assert.equal(o.snapshot().withdrawn,1);assert(!body||!f.runtime.products.has(body));
  o.cancelOrder(order.id);assert.equal(order.admitted,1);f.tick(4);assert.equal(o.snapshot().generated,1);assert.equal(o.snapshot().total,1,'Cancelling pending goods must retain already admitted quantities in the indicators.');
  const payload=o.refs().robot.components.robot.config.payloadKg;
  assert.throws(()=>o.addProduct({...product,id:'heavy',mass:payload+1}),new RegExp(payload+' kg'));assert.throws(()=>o.createOrder(product.id,17),/16/);assert.throws(()=>o.createOrder('missing',1),/tipología/);
 }finally{f.close();}
});

for(const count of [3,4]) test(count+' crates form a real pallet that can be forked, inspected and shipped',()=>{
 const f=fixture({manual:true}),o=f.operations,s=f.runtime,T=f.THREE;try{
  if(count===4)o.missions.start({...defaultPlan(),route:'dispatch',sku:'demo-crate'});
  else o.createOrder('demo-crate',count);
  o.authorize();const robot=f.record(f.built.robot).components.robot;
  for(let i=0;i<160*30&&!(robot.completed===count&&!robot.entry&&['idle','return'].includes(robot.phase));i++){f.tick(1/30);assert.equal(robot.fault,'');}
  assert.equal(robot.completed,count);if(count===3)assert(o.finishPallet());f.tick(22);
  const belt=f.record(f.built.pickup),product=belt.components.conveyor.packages[0]?.product;assert(product,'The closed partial pallet reaches collection physically.');
  const entry=product.sourceEntry,mass=25+count*2;assert.equal(entry.units,count);assert.equal(entry.members.length,count);assert.equal(s.productMetadata(product).mass,mass);assert(entry.members.every(m=>m.spec.id==='demo-crate'&&m.product.object.parent===product.object));
  entry.members[0].spec.quality='defective';entry.members[0].spec.defect='damaged';assert.equal(o.snapshot().loads.find(p=>p.id===entry.id).quality,'defective','Inspection must reveal a damaged carton inside an assembled pallet.');
  const truck=f.record(f.built.vehicle),v=truck.components.vehicle,api=s.vehicleRuntime;
  const outlet=f.schema.conveyorLayout.ports(belt.components.conveyor.config).output,approach=s.pathVector(belt,-outlet.tx,-outlet.tz).normalize();
  // Stand closer to the side panels than the outlet. R1 must still lead
  // the operator to the accessible, endwise pickup instead of the chassis.
  truck.object.position.copy(product.object.getWorldPosition(new T.Vector3())).add(new T.Vector3(0,0,3.5));truck.object.position.y=0;f.scene.updateMatrixWorld(true);
  const guidance=buildGuidanceTargets({simulation:s,ctx:f.ctx},truck).find(value=>value.product===product);
  assert(guidance?.allowed,guidance?.reason);assert.equal(guidance.targetId,belt.id);
  const dock=guidance.dock;assert(dock);
  assert(new T.Vector3(Math.sin(dock.yaw),0,Math.cos(dock.yaw)).dot(approach)>.999,'The two front pockets must face the marked R1 approach at the conveyor outlet.');
  s.setVariable(belt.id,'running',false);truck.object.position.copy(dock.position).addScaledVector(approach,-1.25);truck.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);
  v.driving=true;f.scene.updateMatrixWorld(true);s.invalidateCollision(truck.object);
  assert(api.applyPose(truck,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight},true));
  api.command(truck,'parkingBrake',false);
  for(let i=0;i<1200&&dock.position.clone().sub(truck.object.position).dot(approach)>.015;i++){api.setInput(truck,{throttle:.12});f.tick(1/30);assert(!v.blocked,v.warning);}
  api.setInput(truck,{brake:1});f.tick(1.5);api.setInput(truck,{});api.command(truck,'parkingBrake',true);
  assert(truck.object.position.distanceTo(dock.position)<.06,'The forklift must physically reach the conveyor from R1.');
  assert(api.pickup(truck,product),v.warning);assert.equal(v.entry,entry);
  const dispatch=f.record(f.built.destination),placement=s.palletQueueRuntime.placement(dispatch,product);assert(placement);const destination={kind:'stock',targetId:dispatch.id,matrix:placement.matrix,placement};
  const drop=api.dropDock(truck,{},destination);truck.object.position.copy(drop.position);truck.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),drop.yaw);f.scene.updateMatrixWorld(true);assert(api.applyPose(truck,{...v.pose,lift:drop.toolY-v.originWorld.y-v.config.forkBaseHeight},false));api.carry(truck,false);f.scene.updateMatrixWorld(true);assert(api.release(truck,destination),v.warning);
  assert.throws(()=>o.ship(entry.id),/inspecciónala/);o.inspect(entry.id);assert(o.snapshot().loads.find(p=>p.id===entry.id).shippable);o.ship(entry.id);const result=o.snapshot();assert.equal(result.shipped,1);assert.equal(result.shippedUnits,count);assert.equal(result.shipments[0].mass,mass);assert.equal(dispatch.components.palletQueue.queue.length,0);assert(!s.products.has(product.object));
  if(count===4){
    assert.equal(o.missions.active,null);assert.equal(o.missions.results.at(-1).outcome,'passed');assert.equal(o.missions.results.at(-1).quantity,4);
    o.missions.start({...defaultPlan(),route:'dispatch',sku:'demo-crate'});
    assert.equal(o.orders.length,2,'El despacho anterior ya dejó libre la línea.');
  }
 }finally{f.close();}
});
