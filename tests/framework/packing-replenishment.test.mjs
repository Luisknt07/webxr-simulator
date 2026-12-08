import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../support/public-demo-fixture.cjs';
import {captureSimulation,restoreSimulation} from '../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import ReceptionDisplay from '../../projects/smarttwin/PublicDemoReceptionDisplay.js';

test('the packing monitor purchases supplies for the bench and the challenge accepts the same replenished units after restore',()=>{
  const f=fixture({manual:true});
  try {
    const rt=f.runtime,ch=rt.packingChallenge,manual=rt.manualProducts;
    const tray=ch.supplyRecord.components.source,screen=new ReceptionDisplay(f.operations),view={config:{stationView:'packing'}};
    const press=key=>screen.press(null,view,key);
    assert.equal(press('dest-line'),false);
    assert.ok(press('provider:PR-02'));
    const guest=new ReceptionDisplay(f.operations,{canOperate:()=>false});
    assert.equal(guest.press(null,view,'prepare'),false);
    for(const key of ['sku:PACK-PART','new-sku','size:0','color:2'])assert.ok(press(key));
    assert.equal(guest.press(null,view,'save-sku'),false);
    assert.ok(press('save-sku'));
    const variant=ch.supplyStatus().catalog.find(row=>row.id==='EMP-1');
    assert.equal(variant.type,'cylinder');
    assert.equal(variant.width,.051);
    assert.equal(variant.color,'#438e75');
    assert.ok(press('new-sku'));assert.ok(press('cancel-sku'));
    assert.equal(ch.supplyStatus().catalog.length,ch.baseCatalog.length+1);
    const sensor=ch.createSupplyProduct({id:'PART-QA',name:'Sensor de prueba',type:'box',width:.10,height:.06,depth:.06,mass:.12});
    assert.throws(()=>ch.createSupplyProduct({...sensor,width:1,id:'LARGE'}),/dimensiones/);
    assert.throws(()=>ch.createSupplyProduct(sensor));
    assert.throws(()=>ch.orderSupply(sensor.id,1.5));
    assert.equal(tray.queue.length,0);
    for(const code of ['PACK-BOX',sensor.id]){
      assert.ok(press('sku:'+code));assert.ok(press('prepare'));
    }
    assert.equal(f.operations.orders.length,0);
    assert.equal(tray.queue.length,2);
    assert.ok(tray.queue.every(entry=>entry.product?.object.visible));
    const footprints=tray.queue.map(({product})=>product.bounds.clone().applyMatrix4(product.object.matrixWorld));
    assert.ok(!footprints[0].intersectsBox(footprints[1]));
    assert.ok(manual.policy(tray.queue[1].product).allowed);
    assert.deepEqual(ch.supplyStatus().stock[sensor.id],{ordered:1,available:1,pending:0});
    const purchases=ch.supplyStatus().purchases;
    assert.equal(purchases.length,2);
    assert.equal(purchases[1].supplierId,'PR-02');
    assert.equal(purchases[1].quantity,1);
    assert.ok(purchases[1].unitPriceCents>0 && purchases[1].brand && purchases[1].origin);
    assert.equal(purchases[1].totalCents,purchases[1].unitPriceCents);
    assert.notEqual(purchases[0].lot,purchases[1].lot);
    assert.deepEqual(tray.queue.map(e=>e.purchaseId),purchases.map(o=>o.id));
    const take=(x,z)=>{
      const entry=tray.queue[0],p=entry.product;
      assert.ok(p?.object.visible,'the first item is physically available on the tray');
      const deck=p.bounds.clone().applyMatrix4(p.object.matrixWorld);
      assert.ok(Math.abs(deck.min.y-.925)<.02,'tray is level with the work surface');
      assert.equal(manual.policy(p).allowed,true);
      rt.document.getRoot(rt.roomId).attach(p.object);
      const pose=p.object.matrixWorld.clone();
      pose.elements[12]=x;pose.elements[14]=z;
      rt.setProductMatrix(p,pose);
      rt.sourceRuntime.picked(p);
      return p;
    };
    const box=take(-1.2,-6.72),unit=take(-1.18,-6.40);
    assert.ok(box.packing);assert.equal(rt.productMetadata(box).units,0);
    assert.ok(Math.abs(rt.productMetadata(box).mass-.7)<.001);
    const boxId=ch.idOf(box),unitId=ch.idOf(unit);
    const metal=rt.products.get(f.built.packingUnits[12]),bottle=rt.products.get(f.built.packingUnits[0]);
    assert.equal(ch.start(),true);
    for(const p of [metal,unit,bottle]){
      assert.equal(ch.registerScan(p),true);
      assert.equal(manual.pack(p,manual.packPlan(p,2,box)),true);
    }
    assert.ok(rt.command(ch.stationId,'closePackingBox',boxId));
    assert.ok(rt.command(ch.stationId,'tapePackingBox',boxId));
    const snap=JSON.parse(JSON.stringify(captureSimulation(rt)));
    restoreSimulation(rt,snap,{reuse:true});
    restoreSimulation(rt,snap);
    const restored=ch.product(boxId);
    assert.equal(ch.tapeRemaining,ch.tapePerRoll-1);
    assert.ok(ch.supplyStatus().catalog.some(row=>row.id===sensor.id));
    assert.ok(ch.attempt.scanned.includes(unitId));
    assert.equal(restored.packing.sealed,true);
    assert.equal(restored.packing.items.size,3);
    assert.equal(ch.product(unitId).packedInto,restored);
    assert.equal(ch.purchaseFor(ch.product(unitId)).id,purchases[1].id);
    assert.ok(rt.command(ch.stationId,'untapePackingBox',boxId));
    assert.ok(rt.command(ch.stationId,'openPackingBox',boxId));
    manual.unpack(ch.product(unitId));
    assert.ok(!ch.product(unitId).packedInto);
    assert.equal(rt.productMetadata(restored).units,2);
    assert.ok(ch.orderSupply('PACK-BOTTLE',16));
    assert.throws(()=>ch.orderSupply('PACK-PART',9),/Espacio/);
    assert.equal(ch.supplyRecord.components.source.queue.length,16);
  } finally {f.close();}
});

test('the bench directs the operator to replenish the missing material',()=>{
  const f=fixture({manual:true});
  try{
    const ch=f.runtime.packingChallenge;
    assert.ok(ch.start());
    for(const id of ch.units)ch.product(id).object.visible=false;
    assert.match(ch.status().instruction,/Se acabaron los productos/);
    ch.orderSupply('PACK-PART',1);
    assert.equal(ch.status().step,'scan');
    for(const id of ch.boxes)ch.product(id).object.visible=false;
    assert.match(ch.status().instruction,/caja abierta/);
    ch.orderSupply('PACK-BOX',1);
    assert.equal(ch.status().step,'scan');
  } finally {f.close();}
});

test('one completed seal consumes one charge and the monitor can replace an exhausted roll',()=>{
  const f=fixture({manual:true});
  try{
    const ch=f.runtime.packingChallenge,box=f.record(f.built.packingBox),command=action=>f.runtime.command(box.id,action);
    const view={config:{stationView:'packing'}},screen=new ReceptionDisplay(f.operations);
    assert.ok(command('closePackingBox'));
    for(let i=ch.tapePerRoll;i>0;i--){
      assert.ok(command('tapePackingBox'));
      assert.ok(command('tapePackingBox'));
      assert.equal(ch.tapeRemaining,i-1);
      assert.ok(command('untapePackingBox'));
    }
    assert.throws(()=>command('tapePackingBox'),/agotada/);
    assert.ok(screen.press(null,view,'refill-tape'));
    assert.equal(ch.tapeRemaining,ch.tapePerRoll);
    assert.throws(()=>screen.press(null,view,'refill-tape'),/todavía/);
    assert.equal(ch.attempt.purchases.length,1);
    assert.equal(ch.attempt.purchases[0].sku,'PACK-TAPE');
    assert.equal(ch.attempt.activeTapeLot,ch.attempt.purchases[0].lot);
    assert.ok(command('tapePackingBox'));
    assert.equal(ch.tapeRemaining,ch.tapePerRoll-1);
  }finally{f.close();}
});
