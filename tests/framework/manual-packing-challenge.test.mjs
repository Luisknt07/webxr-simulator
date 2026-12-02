import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../support/public-demo-fixture.cjs';
import {captureSimulation,restoreSimulation} from '../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import {selectedFullBox,pressPackingAction,productActionArea} from '../../modules/logistica-industrial/practices/configurable/runtime/PackingChallengeTablet.js';

test('a participant may pack after the host confirms the scan while the physical snapshot is deferred',()=>{
  const f=fixture({manual:true});
  try {
    const local=f.runtime.packingChallenge;
    local.start();
    const before=captureSimulation(f.runtime);
    assert.equal(local.registerScan(f.runtime.products.get(f.built.packingUnits[0])),true);
    const confirmation=local.scanRegister();
    restoreSimulation(f.runtime,before,{reuse:true});
    const bottle=f.runtime.products.get(f.built.packingUnits[0]), box=f.runtime.products.get(f.built.packingBoxes[0]);
    assert.equal(local.allowsUnit(box,bottle),false);
    local.syncScanRegister({...confirmation,started:confirmation.started+1});
    assert.equal(local.allowsUnit(box,bottle),false);
    local.syncScanRegister(confirmation);
    assert.equal(local.allowsUnit(box,bottle),true);
    assert.equal(local.allowsUnit(box,f.runtime.products.get(f.built.packingUnits[1])),false);
  } finally {f.close();}
});

test('the tablet tapes the selected full carton and respects the observer role',()=>{
  const product={record:{id:'second'}}, state={available:true,phase:'running',unitsPerBox:3,readyBoxId:'first',
    boxProgress:['first','second'].map(id=>({id,count:3,sealed:false}))};
  let taped;
  const terminal={selection:{product},pages:[{name:'Lectura',part:1}],page:0,canOperate:()=>false,refresh(){},
    runtime:{packingChallenge:{status:()=>state,seal:target=>{taped=target;}}}};
  assert.equal(selectedFullBox(terminal,state),true);
  const {x,y}=productActionArea;
  pressPackingAction(terminal,x+4,y+4);assert.equal(taped,undefined);
  terminal.canOperate=()=>true;
  assert.equal(pressPackingAction(terminal,x+4,y+4),true);assert.equal(taped,product);
  state.boxProgress[1].sealed=true;
  assert.equal(selectedFullBox(terminal,state),false);
});

test('manual station requires twelve distinct scans, four taped cartons and delivery of the same pallet by forklift',()=>{
  const f=fixture({manual:true});
  try {
    const runtime=f.runtime, challenge=runtime.packingChallenge, station=f.record(f.built.packingPallet);
    assert.equal(challenge.status().phase,'ready');
    const boxes=f.built.packingBoxes.map(o=>runtime.products.get(o)), bottles=f.built.packingUnits.slice(0,12).map(o=>runtime.products.get(o));
    assert.equal(challenge.registerScan(bottles[0]),false);
    const missions=f.operations.missions;
    missions.start({route:'packing',role:'operator',goal:'time',layout:'lower',slots:[1,6],sku:'demo-carton-natural'});
    f.tick(.15);
    assert.ok(station.components.palletQueue.pallets[0].assemblyProduct);
    assert.throws(()=>challenge.seal(boxes[0]),/escaneados/);
    assert.equal(runtime.palletQueueRuntime.placement(station,boxes[0]),null);
    assert.equal(runtime.manualProducts.packPlan(bottles[0],2,boxes[0]),null);
    for(const [i,box] of boxes.entries()){
      for(const bottle of bottles.slice(i*3,i*3+3)){
        assert.equal(challenge.registerScan(bottle),true);
        assert.equal(challenge.registerScan(bottle),false);
        const plan=runtime.manualProducts.packPlan(bottle,2,box);
        assert.ok(plan,'three real bottles fit in the native carton');
        assert.equal(runtime.manualProducts.pack(bottle,plan),true);
      }
      assert.equal(challenge.seal(box),true);
      assert.equal(runtime.manualProducts.policy(bottles[i*3]).allowed,false);
      assert.ok(box.object.children.some(child=>child.name==='Tapas y cinta de embalaje'));
      const entry=box.sourceEntry;
      assert.ok(runtime.palletQueueRuntime.receive(station,entry,true),'taped carton fits on the floor pallet');
    }
    f.tick(.1);
    assert.equal(challenge.status().palletized,4);
    missions.observe();assert(missions.active,'Palletization alone does not complete delivery to the rack.');
    const pallet=station.components.palletQueue.queue[0];
    assert.equal(pallet.members.length,4);
    assert.ok(Math.abs(runtime.productMetadata(pallet.product).mass-(25+4*.7+12*.35))<.01);
    const snapshot=JSON.parse(JSON.stringify(captureSimulation(runtime)));
    restoreSimulation(runtime,snapshot,{reuse:true});
    assert.equal(challenge.status().sealed,4);
    assert.equal(challenge.status().phase,'running');
    const live=f.record(f.built.packingPallet).components.palletQueue.queue[0], rack=f.record(f.built.rack);
    const vehicle=f.record(f.built.vehicle), truck=vehicle.components.vehicle, api=runtime.vehicleRuntime;
    function dockAt(dock) {
      assert.ok(dock,'There must be a physically reachable approach');
      vehicle.object.position.copy(dock.position);
      vehicle.object.quaternion.setFromAxisAngle(new f.THREE.Vector3(0,1,0),dock.yaw);
      f.scene.updateMatrixWorld(true);
      assert.ok(api.applyPose(vehicle,{...truck.pose,lift:dock.toolY-truck.originWorld.y-truck.config.forkBaseHeight,tilt:0},false));
      f.scene.updateMatrixWorld(true);
    }
    dockAt(api.pickupDock(vehicle,{yaw:Math.PI},live.product));
    assert.ok(api.pickup(vehicle,live.product),truck.warning);
    assert.equal(challenge.status().phase,'running');
    const destination=api.missionDestination(vehicle,{targetId:rack.id,action:'drop'});
    dockAt(api.dropDock(vehicle,{reverse:false},destination));
    api.carry(vehicle,false);f.scene.updateMatrixWorld(true);
    assert.ok(api.release(vehicle,destination),truck.warning);
    assert.ok(rack.components.palletQueue.queue.some(entry=>entry.id===live.id));
    challenge.update();
    assert.equal(challenge.status().phase,'completed');
    missions.observe();assert.equal(missions.results[0].outcome,'passed');assert.equal(missions.results[0].quantity,4);
    const elapsed=challenge.status().elapsed;
    f.tick(.1);assert.equal(challenge.status().elapsed,elapsed);
  } finally {f.close();}
});
