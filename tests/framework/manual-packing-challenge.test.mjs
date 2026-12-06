import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../support/public-demo-fixture.cjs';
import {captureSimulation,restoreSimulation} from '../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import {packingControls,pressPackingAction,productActionArea} from '../../modules/logistica-industrial/practices/configurable/runtime/PackingChallengeTablet.js';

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

test('the wrist tablet works on the scanned carton and keeps grab and flap buttons separate',()=>{
  const f=fixture({manual:true});
  try {
    const challenge=f.runtime.packingChallenge, product=f.runtime.products.get(f.built.packingBoxes[1]);
    const page={name:'Lectura',part:1}, terminal={selection:{product},runtime:f.runtime,canOperate:()=>false,
      refresh(){this.packingButtons=packingControls(this,page,challenge.status());}};
    terminal.refresh();
    assert.deepEqual(terminal.packingButtons.actions,[]);
    assert.equal(pressPackingAction(terminal,80,405),false);
    terminal.canOperate=()=>true;
    terminal.refresh();
    assert.equal(pressPackingAction(terminal,productActionArea.x+4,productActionArea.y+4),false);
    assert.equal(pressPackingAction(terminal,80,405),true);
    assert.equal(product.packing.closed,true);
    assert.deepEqual(terminal.packingButtons.actions,['tapePackingBox','openPackingBox']);
    assert.equal(pressPackingAction(terminal,680,405),true);
    assert.equal(product.packing.closed,false);
    assert.notEqual(f.runtime.products.get(f.built.packingBoxes[0]).packing.closed,true);
  } finally {f.close();}
});

test('a free carton keeps its twelve original bottles through closure, taping, restore and reopening',()=>{
  const f=fixture({manual:true});
  try {
    const runtime=f.runtime, manual=runtime.manualProducts, challenge=runtime.packingChallenge;
    let carton=runtime.products.get(f.built.packingBoxes[0]);
    const bottles=f.built.packingUnits.slice(0,12).map(o=>runtime.products.get(o));
    for(const bottle of bottles) assert.ok(manual.pack(bottle,manual.packPlan(bottle,2,carton)));
    const ids=bottles.map(p=>p.record.id), mass=runtime.productMetadata(carton).mass;
    const act=action=>runtime.command(carton.record.id,action);
    assert.throws(()=>act('tapePackingBox'),/solapas/);
    assert.ok(act('closePackingBox'));
    assert.equal(manual.containerBoxes(carton).length,1);
    assert.equal(manual.unpack(bottles[0]),false);
    const lid=challenge.lids.get(carton.object);
    challenge.updateLids(.3);
    assert.ok(lid.fold>0&&lid.fold<1);
    assert.equal(lid.strip.visible,false);
    assert.ok(act('tapePackingBox'));
    challenge.updateLids(.5);challenge.updateLids(.6);
    assert.equal(lid.strip.visible,true);
    assert.throws(()=>act('openPackingBox'),/cinta/);
    // Previously saved cartons only carry the sealed flag.
    delete carton.packing.closed;
    const snapshot=JSON.parse(JSON.stringify(captureSimulation(runtime)));
    restoreSimulation(runtime,snapshot,{reuse:true});
    carton=challenge.product(carton.record.id);
    assert.ok(challenge.lids.get(carton.object).strip.visible);
    assert.equal(manual.containerBoxes(carton).length,1);
    assert.equal(runtime.productMetadata(carton).mass,mass);
    assert.ok(act('untapePackingBox'));
    assert.equal(manual.policy(challenge.product(ids[0])).allowed,false);
    assert.ok(act('openPackingBox'));
    challenge.updateLids(.7);challenge.updateLids(.7);
    assert.equal(challenge.lids.get(carton.object).strip.visible,false);
    assert.equal(manual.containerBoxes(carton).length,5);
    assert.deepEqual([...carton.packing.items.keys()].map(p=>p.record.id),ids);
    const first=challenge.product(ids[0]);
    assert.equal(manual.policy(first).allowed,true);
    manual.unpack(first);
    assert.equal(first.packedInto,null);
    assert.equal(runtime.productMetadata(carton).units,11);
    assert.ok(Math.abs(runtime.productMetadata(carton).mass+runtime.productMetadata(first).mass-mass)<1e-7);
  } finally {f.close();}
});

test('manual station requires twelve distinct scans, four taped cartons and delivery of the same pallet by forklift',()=>{
  const f=fixture({manual:true});
  try {
    const runtime=f.runtime, challenge=runtime.packingChallenge, station=f.record(f.built.packingPallet);
    assert.equal(challenge.status().phase,'ready');
    assert.equal(challenge.status().step,'start');
    const boxes=f.built.packingBoxes.map(o=>runtime.products.get(o)), bottles=f.built.packingUnits.slice(0,12).map(o=>runtime.products.get(o));
    assert.equal(challenge.registerScan(bottles[0]),false);
    const missions=f.operations.missions;
    missions.start({route:'packing',role:'operator',goal:'time',layout:'lower',slots:[1,6],sku:'demo-carton-natural'});
    f.tick(.15);
    assert.ok(station.components.palletQueue.pallets[0].assemblyProduct);
    assert.throws(()=>runtime.command(boxes[0].record.id,'closePackingBox'),/escaneados/);
    assert.equal(runtime.palletQueueRuntime.placement(station,boxes[0]),null);
    assert.equal(runtime.manualProducts.packPlan(bottles[0],2,boxes[0]),null);
    for(const [i,box] of boxes.entries()){
      for(const bottle of bottles.slice(i*3,i*3+3)){
        assert.equal(challenge.status().step,'scan');
        assert.equal(challenge.registerScan(bottle),true);
        assert.equal(challenge.registerScan(bottle),false);
        assert.equal(challenge.status().step,'pack');
        assert.equal(challenge.status().targetId,bottle.record.id);
        const plan=runtime.manualProducts.packPlan(bottle,2,box);
        assert.ok(plan,'three real bottles fit in the native carton');
        assert.equal(runtime.manualProducts.pack(bottle,plan),true);
      }
      const command=action=>runtime.command(box.record.id,action);
      assert.equal(challenge.status().step,'fold');
      assert.equal(challenge.status().targetId,box.record.id);
      assert.equal(command('closePackingBox'),true);
      assert.equal(challenge.status().step,'tape');
      assert.equal(runtime.palletQueueRuntime.placement(station,box),null);
      assert.equal(command('tapePackingBox'),true);
      assert.equal(command('tapePackingBox'),true);
      assert.equal(challenge.status().sealed,i+1);
      assert.equal(challenge.status().step,'pallet');
      assert.equal(challenge.status().targetId,box.record.id);
      if(i===0){
        assert.equal(command('untapePackingBox'),true);
        assert.equal(challenge.status().sealed,0);
        assert.equal(command('openPackingBox'),true);
        runtime.manualProducts.unpack(bottles[0]);
        assert.throws(()=>command('closePackingBox'),/escaneados/);
        assert.ok(runtime.manualProducts.pack(bottles[0],runtime.manualProducts.packPlan(bottles[0],2,box)));
        assert.ok(command('closePackingBox'));assert.ok(command('tapePackingBox'));
      }
      assert.equal(runtime.manualProducts.policy(bottles[i*3]).allowed,false);
      assert.ok(box.object.children.some(child=>child.name==='Tapas y cinta de embalaje'));
      const entry=box.sourceEntry;
      assert.ok(runtime.palletQueueRuntime.receive(station,entry,true),'taped carton fits on the floor pallet');
    }
    f.tick(.1);
    assert.equal(challenge.status().palletized,4);
    assert.equal(challenge.status().step,'deliver');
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
    assert.equal(challenge.status().step,'done');
    missions.observe();assert.equal(missions.results[0].outcome,'passed');assert.equal(missions.results[0].quantity,4);
    const elapsed=challenge.status().elapsed;
    f.tick(.1);assert.equal(challenge.status().elapsed,elapsed);
  } finally {f.close();}
});
