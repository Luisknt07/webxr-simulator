import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three'),schema=require('../../modules/logistica-industrial/contracts/behaviors.js');
const text=fs.readFileSync('tests/legacy/test-conveyor-mechanisms.js','utf8');
const {setup}=new Function('require','__dirname',text.slice(0,text.indexOf('async function run()'))+'\nreturn {setup};')(require,path.resolve('tests/legacy'));
const {buildPublicDemoScene}=require('../../projects/smarttwin/PublicDemoScene.cjs');
const {validateDocument}=require('../../apps/api/server/validation.js');
function fixture(){
 const f=setup(),study=require('../support/load-study-scenes.js')(THREE,schema,f.document.constructor);
 study.studySceneBase(f.document,'hall');const base=study.buildStudyScene(f.document,'hall','vr-robot-transfer',{scene:f.scene,publicDemo:true});
 const built=buildPublicDemoScene({THREE,schema,document:f.document,roomId:'hall',scene:f.scene,base,ConveyorAssembly:study.ConveyorAssembly});
 return Object.assign(f,{built});
}
function dispose(f){f.runtime.stop();const geometry=new Set(),materials=new Set();f.scene.traverse(n=>{if(n.geometry)geometry.add(n.geometry);(Array.isArray(n.material)?n.material:[n.material]).filter(Boolean).forEach(m=>materials.add(m));});geometry.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}

test('public recipe keeps the robot flow, reachable stock, two truck docks and a separate pedestrian exit',async()=>{
 const f=fixture();try{
  const saved=await f.document.serialize(),rows=saved.rooms.hall.additions;
  const count=type=>rows.filter(row=>row.behaviors.some(b=>b.type===type)).length;
  assert(!rows.some(row=>/tirante de techo del monitor|anclaje superior del monitor/.test(row.name)));
  assert.equal(count('robot'),1);assert.equal(count('conveyor'),6);assert.equal(count('lineMonitor'),9);assert.equal(count('hingeDoor'),1);assert.equal(count('info'),7);assert.equal(count('control'),0);
  assert(!rows.some(row=>row.name==='CEDI · RV pared frontal'||/guía de la práctica/.test(row.name)));
  validateDocument(saved,()=>{throw Error('No external imports');});
  assert.equal(f.built.rackLayout.cells.length,12);assert.equal(f.built.rackStock.length,4);
  assert(rows.filter(row=>row.behaviors.some(b=>b.type==='source'&&b.autoGenerate)).length===0);
  assert(f.built.rackLayout.cells.every(cell=>cell.position[1]+f.built.rack.position.y<=3));
  const floor=rows.find(row=>row.descriptor.type==='industrialFloor').descriptor;
  assert(floor.walkways.some(box=>box[0]<-6.4&&box[2]>-6.4&&box[1]<-9&&box[3]===10),'The pedestrian lane reaches its own exit.');assert.equal(f.built.docks.length,2);assert.equal(f.built.incomingStock.length,2);
  assert(floor.crossings.length&&floor.bays.length&&floor.zones.length>=3);
  const {dashboard,transfer}=f.built;
  const monitor=f.document.getBehaviors(dashboard).find(row=>row.type==='lineMonitor');
  assert.equal(monitor.targetId,transfer.source.userData.editorId);
  assert.equal(monitor.scope,'line');
  const stations=rows.flatMap(row=>row.behaviors.filter(b=>b.type==='lineMonitor'));
  assert.equal(new Set(stations.map(b=>b.targetId)).size,9);
  assert.equal(monitor.stationView,'receiving');
  assert.equal(stations.filter(b=>b.stationView==='packing').length,1);
  assert.ok(stations.filter(b=>b!==monitor && b.stationView!=='receiving').every(b=>b.scope==='module'));
  assert(dashboard.position.distanceTo(transfer.source.position)<2,'The complete line controls belong beside the intake.');
  const station=f.document.getObjects('hall').filter(object=>object.name.startsWith('Puesto de operación · '));
  assert.equal(station.length,2);
  const [firstArm,secondArm]=station.map(object=>new THREE.Box3().setFromObject(object));
  const screen=new THREE.Box3().setFromObject(dashboard);
  const rail=new THREE.Box3().setFromObject(transfer.source.getObjectByName('Bastidor / FIFO'));
  assert(dashboard.scale.z<=.02,'A slim semitransparent face needs no full-size backing cabinet.');
  for(const arm of [firstArm,secondArm]){
   assert(arm.intersectsBox(rail)&&arm.intersectsBox(screen),'Each arm joins the existing table frame to the rear of the screen.');
   assert(arm.min.y>floor.floorY+.7&&arm.min.x>screen.min.x,'The mount clears the floor and the active control face.');
   assert(transfer.belts.every(belt=>!new THREE.Box3().setFromObject(belt).intersectsBox(arm)));
  }
  const aisle=floor.walkways.find(box=>box[0]<-6.8&&box[2]>-6.8&&box[1]<dashboard.position.z&&box[3]>dashboard.position.z);
  assert(aisle);
  for(const bounds of [firstArm,secondArm,screen]){
   assert(bounds.min.x>aisle[2]+.05,'The whole station stays outside the marked pedestrian aisle.');
  }
  assert([transfer.source,...transfer.belts].every(object=>!new THREE.Box3().setFromObject(object).intersectsBox(screen)),'The monitor clears the equipment and its local controls.');
  const eye=new THREE.Vector3((aisle[0]+aisle[2])/2,1.6,dashboard.position.z);
  const outward=new THREE.Vector3(0,0,1).applyQuaternion(dashboard.quaternion);
  const face=dashboard.localToWorld(new THREE.Vector3(0,0,.516));
  assert(outward.dot(eye.clone().sub(face))>0,'The front of the monitor faces the pedestrian aisle.');
  f.ctx.collisionWorld.setRoom('hall');
  assert(f.ctx.collisionWorld.canOccupyCapsule(eye));
  assert(!f.ctx.collisionWorld.rayBlocked(eye,face),'The front of the monitor is reachable from the aisle.');
  assert(f.built.messages.every(object=>object.position.distanceTo(eye)>f.document.getBehaviors(object).find(row=>row.type==='info').revealDistance),'Contextual guides cannot cover the monitor from its operating position.');
  const exit=f.built.doors[0].position;for(const [x,z,yaw]of floor.arrows){if(x===-6.8)assert((exit.z-z)*-Math.cos(yaw)>0,'The left pedestrian arrows lead to the personnel exit.');else assert((exit.x-x)*-Math.sin(yaw)>0,'The cross-aisle pedestrian arrows lead toward the exit lane.');}
  const walls=f.document.getObjects('hall').filter(o=>/pared|dintel/.test(o.name));f.scene.updateMatrixWorld(true);
  assert.equal(floor.signs.filter(s=>s[6]===1).length,6);assert.equal(floor.signs.filter(s=>s.length===5).length,2);
  for(const [x,z,yaw,,,height,surface] of floor.signs){
   if(surface!==1)continue;
   const normal=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
   for(const dx of [-.68,.68])for(const dy of [-.25,.25]){
    const point=new THREE.Vector3(x+dx*Math.cos(yaw),floor.floorY+height+dy,z-dx*Math.sin(yaw));
    const hits=new THREE.Raycaster(point.addScaledVector(normal,.1),normal.clone().negate(),0,.2).intersectObjects(walls,true);
    assert(hits.length&&Math.abs(hits[0].distance-.1)<1e-4,'Every corner of a wall sign touches an actual wall face.');
   }
  }
  for(const row of rows.filter(row=>row.behaviors.some(b=>b.type==='info')))assert.equal(row.behaviors.find(b=>b.type==='info').presentation,'contextual');
 }finally{dispose(f);}
});

test('the same eight cartons traverse every belt and the real robot makes two 33kg pallets without collisions',()=>{
 const f=require('../support/public-demo-fixture.cjs')();try{
  const operations=f.operations,record=f.record;
  const belts=f.built.transfer.belts.map(object=>record(object).components.conveyor),seen=belts.map(()=>new Set()),robot=record(f.built.robot).components.robot;
  for(let frame=0;frame<150*30&&robot.completed<8;frame++){
   f.tick(1/30);belts.forEach((belt,index)=>belt.packages.forEach(item=>seen[index].add(item.product.object)));assert.equal(robot.fault,'');
  }
  const s=operations.snapshot();assert.equal(s.generated,8);assert.equal(s.arrived,8);assert.equal(s.palletized,8);assert.equal(s.pallets,2);assert.equal(s.waiting,0);
  const assemblies=[...f.runtime.products.values()].filter(product=>product.sourceEntry?.load?.physicalAssembly);
  const manualPallet=record(f.built.packingPallet).components.palletQueue.pallets[0].assemblyProduct;
  assert(manualPallet && assemblies.includes(manualPallet));
  assert.equal(manualPallet.sourceEntry.units,0,'The idle manual station keeps its own empty floor pallet.');
  const pallets=assemblies.filter(product=>product.sourceEntry.originId===record(f.built.palletizer).id);
  assert.equal(assemblies.length,pallets.length+1);
  assert.equal(pallets.length,2);const originals=new Set(pallets.flatMap(product=>product.sourceEntry.members.map(entry=>entry.product.object)));assert.equal(originals.size,8);
  for(const crossed of seen)assert.deepEqual(crossed,originals,'The physical pallet members crossed every transport segment.');
  for(const product of pallets){assert.equal(f.runtime.productMetadata(product).mass,33);assert.equal(product.sourceEntry.members.length,4);assert(product.sourceEntry.members.every(entry=>entry.product.object.parent===product.object));}
 }finally{dispose(f);}
});

test('dashboard commands preserve the lot, emergency stays latched and reset requires an explicit start',()=>{
 const f=require('../support/public-demo-fixture.cjs')();try{
  const o=f.operations;f.tick(4);o.command('stop');
  const poses=[...f.runtime.products.values()].map(p=>[p.object,p.object.matrixWorld.toArray()]),count=o.snapshot().generated;f.tick(1);
  assert.equal(o.snapshot().generated,count);for(const [object,matrix]of poses)assert.deepEqual(object.matrixWorld.toArray(),matrix);
  o.command('emergency');o.command('emergency');const members=f.runtime.lineLookup.get(o.refs().source.id).memberIds;
  assert(members.every(id=>f.runtime.machineComponent(f.runtime.records.get(id)).emergency));
  assert.throws(()=>o.command('start'),/emergencia/);o.command('resetEmergency');assert(members.every(id=>!f.runtime.machineComponent(f.runtime.records.get(id)).running));
  o.command('start');f.tick(1);assert(o.snapshot().generated>=count);assert(members.every(id=>!f.runtime.machineComponent(f.runtime.records.get(id)).emergency));
  const robot=o.refs().robot;o.command('stop',robot.id);assert(!robot.components.robot.running);assert(o.refs().source.components.source.running);o.command('start',robot.id);assert(robot.components.robot.running);
 }finally{dispose(f);}
});

test('the personnel exit swings independently, clears its real opening and restores everything on stop',()=>{
 const f=fixture(),canvases=[];
 const dom={createElement(){const drawing={fillRect(){},clearRect(){},fillText(){},measureText:text=>({width:String(text).length*8})};const canvas={getContext:()=>drawing};canvases.push(canvas);return canvas;}};
 const source=fs.readFileSync('packages/tools/editor/src/BehaviorRuntime.js','utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class BehaviorRuntime','return class BehaviorRuntime');
 const Runtime=new Function('THREE','behaviorSchema','document','spatialPanel',source)(THREE,schema,dom,require('../../packages/render-three/src/SpatialPanel.cjs'));
 f.ctx.camera=new THREE.PerspectiveCamera();f.scene.add(f.ctx.camera);f.ctx.camera.position.set(-6,1.6,8.3);
 const adapter={getObjects:()=>f.built.doors,getBehaviors:object=>f.document.getBehaviors(object).filter(b=>b.type==='hingeDoor')};
 const runtime=new Runtime(f.ctx,adapter,null,()=>{});
 try{
  f.scene.updateMatrixWorld(true);f.ctx.collisionWorld.setRoom('hall');runtime.start('hall');assert.equal(runtime.states.length,1);
  f.scene.updateMatrixWorld(true);const headers=[],lintels=f.document.getObjects('hall').filter(o=>/dintel/.test(o.name));f.scene.traverse(n=>{if(n.userData.industrialSpatialSign)headers.push(n);});assert.equal(headers.length,2);
  for(const header of headers){
   const normal=new THREE.Vector3(0,0,1).transformDirection(header.matrixWorld);
   for(const x of [-.575,.575])for(const y of [-.28,.28]){
    const corner=header.localToWorld(new THREE.Vector3(x,y,0));const hit=new THREE.Raycaster(corner,normal.clone().negate(),0,.02).intersectObjects(lintels,true)[0];
    assert(hit&&Math.abs(hit.distance-.001)<1e-5,'Door lettering lies 1 mm from a lintel across its whole face.');
   }
  }
  for(const door of f.built.doors){
   const start=door.position.clone(),rotation=door.quaternion.clone(),x=start.x;
   const z=start.z,side=z<0?1:-1;f.ctx.camera.position.set(x,1.6,z+side*1.7);f.scene.updateMatrixWorld(true);
   const blocked=()=>f.ctx.collisionWorld.rayBlocked(new THREE.Vector3(x,1.2,z+side*1.5),new THREE.Vector3(x,1.2,z-side*1.5));
   assert(blocked(),'Closed door must occupy the doorway.');
   const state=runtime.states.find(entry=>entry.state.colliderMesh===door).state;assert(state.isSelectable());assert(state.handTouchable&&state.captureSelect);state.onSelectStart();
   for(let i=0;i<60;i++)runtime.execute(1/60,i/60);
   assert(door.userData.hingeDoorOpen);assert(!blocked(),'Opening the leaf must really free the wall opening.');
   const hinge=new THREE.Vector3(-door.scale.x/2,0,0).applyQuaternion(door.quaternion).add(door.position);
   assert(hinge.distanceTo(start.clone().add(new THREE.Vector3(-door.scale.x/2,0,0).applyQuaternion(rotation)))<1e-8);
   state.onSelectStart();for(let i=0;i<60;i++)runtime.execute(1/60,i/60);assert(blocked());assert(door.position.distanceTo(start)<1e-8);
  }
  runtime.stop();assert.equal(runtime.states.length,0);assert(f.built.doors.every(door=>!door.children.some(n=>n.userData.editorRuntimeHelper)));
 }finally{runtime.stop();dispose(f);}
});
