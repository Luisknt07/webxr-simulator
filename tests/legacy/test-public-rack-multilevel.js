'use strict';
// Load the shipped scene, not a substitute rack. Precision fixture poses
// exercise all authored heights against real prefabs, pockets and collisions.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, 'test-conveyor-mechanisms.js'), 'utf8');
const {THREE, setup} = new Function('require', '__dirname', source.slice(0, source.indexOf('async function run()')) + '\nreturn {THREE,setup};')(require, __dirname);
const VehicleRuntime = require('../support/load-vehicle-runtime')(THREE);
const seedStock = require('../../projects/smarttwin/PublicDemoStock.cjs');
const schema = require('../../modules/logistica-industrial/contracts/behaviors');

async function run() {
  const project = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../projects/smarttwin/scenes/vr-robot-dispatch.json'))).project;
  const f = setup(); await f.document.load(project.document);
  f.runtime.vehicleRuntime = new VehicleRuntime(f.runtime);
  f.scene.updateMatrixWorld(true); f.runtime.start('hall', {initialStock:'supported'}); f.ctx.collisionWorld.setRoom('hall');
  assert.equal(seedStock(THREE, f.runtime), 0, 'The common startup already registered the supported initial pallets.');
  const rows = [...f.runtime.records.values()], rack = rows.find(r => r.components.palletQueue?.rack), stock = rack.components.palletQueue;
  const incoming=[...f.runtime.products.values()].filter(p=>/^REC-01-P0[12]$/.test(p.record?.components.product?.config.sku||''));
  assert.equal(incoming.length,2);
  assert(incoming.every(p=>f.runtime.records.get(p.item.palletOwnerId)?.components.palletQueue.queue.includes(p.sourceEntry)));
  const truck = rows.find(r => r.components.vehicle), api = f.runtime.vehicleRuntime, v = truck.components.vehicle;
  assert.equal(stock.config.rackBays, 2); assert.equal(stock.config.rackLevels, 3); assert.equal(stock.rack.layout.cells.length, 12);
  assert.equal(stock.queue.length, 4); assert.equal(stock.config.capacity, 12);
  const authoredRack=project.document.rooms.hall.additions.find(row=>row.behaviors.some(value=>value.type==='palletQueue'&&value.rackSystem));
  assert.equal(rack.id,authoredRack.id);
  assert(stock.queue.every(entry=>entry.product.record.components.product.config.sourceId===rack.id));
  assert.equal(new Set(stock.rack.layout.cells.map(c => c.code)).size, 12);
  assert.equal(new Set(stock.queue.map(e => stock.rack.layout.cells[e.product.item.palletIndex].level)).size, 3);
  v.parkingBrake = false; v.actualSpeed = 0;
  for (const entry of stock.queue.slice()) {
    const product = entry.product, mesh = product.object, cell = stock.rack.layout.cells[product.item.palletIndex], code = cell.code;
    const dock = api.pickupDock(truck, {yaw:Math.PI, targetId:rack.id}, product); assert(dock, code);
    assert(dock.toolY - v.originWorld.y - v.config.forkBaseHeight < v.config.maxLift, 'The real truck must reach ' + code);
    // Lift in the aisle first: lifting through a beam while the forks are
    // already inserted below its support is correctly rejected.
    truck.object.position.copy(dock.position).add(new THREE.Vector3(0, 0, 1.1)); truck.object.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dock.yaw);
    truck.object.updateWorldMatrix(true, true);
    const liftPose = Object.assign({}, v.pose, {lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight});
    assert(api.applyPose(truck, liftPose, true), 'Mast/forks clear structure at ' + code);
    truck.object.position.copy(dock.position); truck.object.updateWorldMatrix(true, true);
    assert(api.mechanismClear(truck, null), 'The raised mast fits the actual docking opening at ' + code);
    f.scene.updateMatrixWorld(true);
    const plan = api.pickupPlan(truck); assert(plan.ready, code + ': ' + plan.reason); assert.equal(plan.candidate.product, product);
    assert(api.pickup(truck), code + ': ' + v.warning); assert.equal(v.entry, entry); assert.equal(product.object.parent, api.rig(truck).forks);
    const raised = Object.assign({}, v.pose, {lift:v.pose.lift+.08});
    assert(api.applyPose(truck, raised, true), 'Actual mast and carried load clear the upper tie at ' + code);
    assert(api.applyPose(truck, Object.assign({}, raised, {lift:raised.lift-.08}), true));
    f.scene.updateMatrixWorld(true);
    const drop = api.releasePlan(truck); assert(drop.ready, code + ': ' + drop.reason); assert.equal(drop.kind, 'stock');
    assert.equal(drop.targetId, rack.id); assert.equal(drop.placement.palletIndex, cell.index);
    assert(api.release(truck), code + ': ' + v.warning);
    assert.equal(stock.queue.find(e => e.id === entry.id), entry); assert.equal(product.object, mesh); assert.equal(entry.units, 4);
    assert.equal(f.runtime.productMetadata(product).mass, 33); assert.equal(product.object.userData.sourceRackLocationCode, code);
  }
  const more = schema.warehouseRacks.layout(Object.assign({}, stock.config, {rackLevels:4}));
  assert.equal(more.cells.length, 16);
  assert(more.cells.some(c => c.level===3 && c.y > Math.max(...stock.rack.layout.cells.map(cell=>cell.y))));
  assert(more.bounds[4] > stock.rack.layout.bounds[4], 'More levels extend the actual framing and add real support heights.');
  assert.equal(stock.queue.length, 4); f.runtime.stop();
  console.log('Public double rack: 4 original-custody pallets across 3 levels, two separate trailer pallets, real pickup and return in both bays, and preserved codes, units and mass.');
}
if (require.main === module) run().catch(error => {console.error(error); process.exitCode=1;});
module.exports = {run};
