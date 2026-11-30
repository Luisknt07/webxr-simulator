import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),fixture=require('../support/public-demo-fixture.cjs'),T=require('three'),schema=require('../../modules/logistica-industrial/contracts/behaviors');
const v=(x=0,y=0,z=0)=>new T.Vector3(x,y,z);
const near=(a,b,e=.006)=>assert(Math.abs(a-b)<e,`${a} != ${b}`);
function physical(f){return f.document.getObjects('hall').filter(o=>f.document.getBehaviors(o).some(c=>c.type==='collision'&&c.enabled)).flatMap(o=>{const meshes=[];o.traverse(n=>{if(n.isMesh&&n.visible&&n.geometry&&!n.userData.editorGeometryReplaced)meshes.push(n);});return meshes;});}

test('both dock openings lead into hollow cargo interiors with continuous real floor support',()=>{
 const f=fixture({manual:true});try{
  const meshes=physical(f);f.scene.updateMatrixWorld(true);
  for(const dock of f.built.docks){
   near(dock.bounds.max[0]-dock.bounds.min[0],2.48);near(dock.bounds.max[1],2.9);
   for(const dx of [-.8,0,.8])for(const y of [.25,1.6,2.5]){
    const ray=new T.Raycaster(v(dock.x+dx,y,dock.z-dock.outward*.4),v(0,0,dock.outward),0,.9);
    assert.equal(ray.intersectObjects(meshes,false).length,0,'The truck portal must be an actual opening.');
   }
   for(const distance of [-.45,0,.25,.6,2.5]){
    const hits=new T.Raycaster(v(dock.x+.95,1,dock.z+dock.outward*distance),v(0,-1,0),0,2).intersectObjects(meshes,false);
    assert(hits.length,'No unsupported gap is allowed between hall, leveler and trailer.');near(hits[0].point.y,0);
   }
   const queue=f.record(dock.queue).components.palletQueue;assert.equal(queue.pallets.length,3);assert.equal(queue.config.palletBayColumns,1);
   const positions=queue.pallets.map(p=>p.object.getWorldPosition(v()));assert(positions.every(p=>Math.abs(p.x-dock.x)<1e-6));
  }
  assert.equal(f.record(f.built.docks[0].queue).components.palletQueue.queue.length,2);assert.equal(f.record(f.built.destination).components.palletQueue.queue.length,0);
  const bodies=f.document.getObjects('hall').filter(o=>/^(REC-01|DES-01) ·/.test(o.name)||/camión (REC|DES)-01/.test(o.name));
  const costs=require('../support/practice-render-costs.cjs')(bodies.map(o=>o.children[0]));assert(costs.drawCalls<=20&&costs.triangles<2000,JSON.stringify(costs));assert.equal(costs.lights,0);
  for(const object of f.built.incomingStock){const p=f.runtime.products.get(object),box=p.bounds.clone().applyMatrix4(object.matrixWorld);near(box.min.y,.005);assert.equal(f.runtime.productMetadata(p).mass,33);assert.equal(p.item.palletOwnerId,f.built.docks[0].queue.userData.editorId);}
 }finally{f.close();}
});

test('the native forklift can cross the dispatch threshold without touching its portal, roof or cargo walls',()=>{
 const f=fixture({manual:true});try{
  const a=f.runtime.vehicleRuntime,r=f.record(f.built.vehicle),truck=r.components.vehicle;
  r.object.position.set(12.4,0,8.2);r.object.quaternion.set(0,0,0,1);truck.driving=true;truck.parkingBrake=false;truck.actualSpeed=0;truck.longitudinalAcceleration=0;
  a.applyPose(r,{...truck.pose,lift:0,tilt:0},false);f.scene.updateMatrixWorld(true);a.setInput(r,{throttle:1});
  for(let i=0;i<6*60&&r.object.position.z<11;i++){a.setInput(r,{throttle:1});f.scene.updateMatrixWorld(true);f.runtime.execute(1/60);assert(!truck.blocked,truck.warning);}
  assert(r.object.position.z>10.7,'The real vehicle must enter the cargo space, not stop at the wall.');
  const bounds=a.bodyBox(r);assert(bounds.min.x>11.16&&bounds.max.x<13.64);
 }finally{f.close();}
});

test('the real forks unload a supported arrival pallet and release the same load inside the dispatch truck',()=>{
 const f=fixture({manual:true});try{
  const s=f.runtime,a=s.vehicleRuntime,r=f.record(f.built.vehicle),truck=r.components.vehicle,source=f.record(f.built.docks[0].queue),target=f.record(f.built.destination);
  const p=source.components.palletQueue.queue.map(e=>e.product).sort((a,b)=>b.object.position.z-a.object.position.z)[0],object=p.object;
  const pickup=a.pickupDock(r,{yaw:Math.PI},p);assert(pickup);r.object.position.copy(pickup.position);r.object.quaternion.setFromAxisAngle(v(0,1,0),pickup.yaw);truck.driving=true;truck.parkingBrake=false;
  a.applyPose(r,{...truck.pose,lift:pickup.toolY-truck.originWorld.y-truck.config.forkBaseHeight,tilt:0},false);f.scene.updateMatrixWorld(true);
  for(let i=0;i<60;i++){a.setInput(r,{lift:1});f.scene.updateMatrixWorld(true);s.execute(1/60);}
  assert(truck.entry&&truck.entry.product===p,truck.warning);assert.equal(source.components.palletQueue.queue.length,1);
  const destination=a.missionDestination(r,{targetId:target.id,action:'drop'});assert(destination);const drop=a.dropDock(r,{reverse:false},destination);assert(drop);
  r.object.position.copy(drop.position);r.object.quaternion.setFromAxisAngle(v(0,1,0),drop.yaw);a.applyPose(r,{...truck.pose,lift:drop.toolY-truck.originWorld.y-truck.config.forkBaseHeight+.12,tilt:0},false);f.scene.updateMatrixWorld(true);
  for(let i=0;i<90;i++){a.setInput(r,{lift:-1});f.scene.updateMatrixWorld(true);s.execute(1/60);}
  for(let i=0;i<240&&truck.entry;i++){a.setInput(r,{throttle:-1});f.scene.updateMatrixWorld(true);s.execute(1/60);}
  assert(!truck.entry,truck.warning);assert.equal(target.components.palletQueue.queue.length,1);assert.equal(p.object,object);assert.equal(p.item.palletOwnerId,target.id);near(s.productMetadata(p).mass,33);
 }finally{f.close();}
});

test('single-file pallet bays preserve legacy two-column defaults and validated serialized settings',()=>{
 const legacy=schema.defaultBehavior('palletQueue'),legacyLayout=schema.palletQueues.layout({...legacy,palletCapacity:4});assert.equal(new Set(legacyLayout.pallets.map(p=>p.position[0])).size,2);
 const config={...legacy,palletBayColumns:1,palletCapacity:3,capacity:3,acceptsPallets:true},saved=schema.normalizeBehaviors([config])[0],layout=schema.palletQueues.layout(saved);
 assert.equal(saved.palletBayColumns,1);assert.equal(new Set(layout.pallets.map(p=>p.position[0])).size,1);assert.equal(new Set(layout.pallets.map(p=>p.position[2])).size,3);
 assert.throws(()=>schema.normalizeBehaviors([{...config,palletBayColumns:1.5}]));
});
