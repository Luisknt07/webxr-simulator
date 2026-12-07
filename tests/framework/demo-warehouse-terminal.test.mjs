import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import DemoWarehouseTerminal from '../../projects/smarttwin/DemoWarehouseTerminal.js';

const require=createRequire(import.meta.url);
const fixture=require('../support/public-demo-fixture.cjs');

test('the demo tablet follows the original truck cartons and restores the actual order, inspection and movements',()=>{
  const f=fixture({manual:true});
  try {
    const op=f.operations;
    const terminal=Object.create(DemoWarehouseTerminal.prototype);
    Object.assign(terminal,{operations:op,runtime:f.runtime,loadIndex:new Map(op.loads().map(row=>[row.id,row])),codes:new Map(),logs:[]});
    const pallet=[...f.runtime.products.values()].find(p=>p.record?.components.product?.config.sku==='REC-01-P01');
    const native=terminal.identity(pallet),carton=native.boxes[0];
    terminal.nativeLoads=op.loads();
    const stock=terminal.describe(f.runtime.products.get(f.built.packingUnits[0]));
    const stockLines=terminal.sections([stock],stock).find(page=>page.name==='Lectura').lines;
    assert.ok(stockLines.includes('Existencia inicial · INI-PACK-BOTTLE'));
    for(const offer of stock.article.offers)assert.ok(stockLines.some(line=>line.startsWith('Reposición · '+offer.supplier+' · USD ')));
    assert.equal(native.code,'REC-01-P01');assert.deepEqual(native.boxes.map(b=>b.boxId),[1,2,3,4].map(i=>'REC-01-P01-C'+i));
    assert.equal(terminal.describe(pallet,carton).massKg,2);
    assert.equal(terminal.catalogPhoto(terminal.describe(pallet)),null);
    assert.equal(terminal.catalogPhoto(terminal.describe(pallet,carton),carton),null);
    f.runtime.manualProducts.expose(pallet);
    assert.deepEqual(terminal.identity(pallet).boxes.map(b=>b.boxId),native.boxes.map(b=>b.boxId));
    const entry=pallet.sourceEntry,live=f.runtime.manualProducts.detach(pallet,entry.members[0]);
    assert.equal(terminal.identity(live).code,carton.boxId);
    assert.equal(terminal.identity(pallet).boxes.length,3);
    const order=op.createOrder(op.catalog[0].id,1);op.authorize(order.id);
    f.tick(1);
    const admitted=[...op.bindings].find(([,id])=>id===order.id);
    assert.ok(admitted);
    terminal.loadIndex=new Map(op.loads().map(row=>[row.id,row]));
    const product=[...f.runtime.products.values()].find(p=>p.sourceEntry?.id===admitted[0]);
    const read=terminal.describe(product);
    assert.equal(terminal.catalogPhoto(read)?.src,'modules/logistica-industrial/assets/wms/'+op.catalog[0].id+'.webp');
    for(const item of op.catalog)assert.match(terminal.catalogPhoto({sku:item.id,units:1,type:item.type}).src,new RegExp(item.id+'\\.webp$'));
    assert.equal(terminal.catalogPhoto({sku:op.catalog[0].id,units:4,contents:['C01','C02','C03','C04']}),null);
    op.inspect(admitted[0]);const copy=op.exportLedger();
    assert.ok(copy.movements.some(row=>row.id===admitted[0]&&row.kind==='Inspección'&&row.orderId===order.id));
    const receiver=new op.constructor(f.runtime);receiver.applyLedger(JSON.parse(JSON.stringify(copy)));
    assert.deepEqual(receiver.exportLedger(),copy);
    receiver.applyLedger({...copy,sequence:70});assert.equal(receiver.createOrder(receiver.catalog[0].id,1).id,'L071');
  } finally {f.close();}
});
