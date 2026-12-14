const __layout = require("../../../tooling/layout.cjs");
'use strict';
// Real selected snapshot, production prefab geometry, collision queries and
// logistics runtime. There is no SceneEditor, backend or native room fixture.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const ROOT = __layout.map(path.resolve(__layout.oldDir("apps/public-viewer/tests/runtime.cjs"), '../../..')), THREE = require('three');
const schema = require(__layout.map(path.join(ROOT, "modules/logistica-industrial/contracts/behaviors.js")));
const fixtureSource = fs.readFileSync(__layout.map(path.join(ROOT, "tests/legacy/test-conveyor-mechanisms.js")), 'utf8');
const fixtures = new Function('require', '__dirname', fixtureSource.slice(0, fixtureSource.indexOf('async function run()')) + '\nreturn {Runtime, CollisionWorld, prefabs};')
  (require('node:module').createRequire(__layout.map(path.join(ROOT, "tests/legacy/test-conveyor-mechanisms.js"))), __layout.map(path.join(ROOT, 'scripts')));
const prefabLoader = require(path.join(ROOT, 'tests/support/load-robot-prefabs.js'))(THREE);
assert.equal(prefabLoader.resolve('../../robots/runtime/RobotPrefabs.js').createRobot, prefabLoader.createRobot);
assert.equal(prefabLoader.resolve('../../montacargas/runtime/VehiclePrefabs.js').createVehicle, prefabLoader.createVehicle);
assert.throws(() => prefabLoader.resolve('../../other/RobotPrefabs.js?code=arbitrary'), /no compatible/);
const adapterSource = fs.readFileSync(__layout.map(path.join(ROOT, 'apps/public-viewer/SelectedSceneDocument.js')), 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export default class SelectedSceneDocument', 'return class SelectedSceneDocument');
const {facilityFinishSlot} = require('../../../modules/logistica-industrial/runtime/FacilityLayout.js');
const {physicalSurfaceMaterial} = require('../../../modules/logistica-industrial/runtime/FacilitySurfaceFinishes.js');
const SelectedSceneDocument = new Function('THREE', 'behaviorSchema', 'createIndustrialPrefab', 'bakedPositions', 'facilityFinishSlot', 'physicalSurfaceMaterial', adapterSource)(
  THREE, schema, fixtures.prefabs.createIndustrialPrefab, require('../../../packages/tools/cad/schema/position-codec.cjs'), facilityFinishSlot, physicalSurfaceMaterial);
const sceneFile = ['projects/smarttwin/scenes/vr-robot-dispatch.json', "projects/smarttwin/scenes/vr-robot-dispatch.json"].map(value => __layout.map(path.join(ROOT, value))).find(value => fs.existsSync(value));
const snapshot = JSON.parse(fs.readFileSync(sceneFile, 'utf8')), saved = JSON.stringify(snapshot), scene = new THREE.Scene();
const document = new SelectedSceneDocument(snapshot, scene), ctx = {scene};
ctx.collisionWorld = new fixtures.CollisionWorld(ctx, document);
const simulation = new fixtures.Runtime(ctx, document);
const VehicleRuntime = require(__layout.map(path.join(ROOT, "tests/support/load-vehicle-runtime.js")))(THREE);
simulation.vehicleRuntime = new VehicleRuntime(simulation);
simulation.start('hall');
const seedPublicDemoStock = require(path.join(ROOT, 'projects/smarttwin/PublicDemoStock.cjs'));
assert.equal(seedPublicDemoStock(THREE, simulation), 6, 'The demo adopts its four rack pallets and two incoming truck pallets into native custody.');
const vehicle = [...simulation.records.values()].find(record => record.components.vehicle), robot = [...simulation.records.values()].find(record => record.components.robot), belt = simulation.records.get(vehicle.components.vehicle.config.sourceId);
const records = [...simulation.records.values()], robots = records.filter(record => record.components.robot), conveyors = records.filter(record => record.components.conveyor);
const racks = records.filter(record => record.components.palletQueue && record.components.palletQueue.rack);
const monitors = [...document.additions.values()].filter(entry => document.getBehaviors(entry.object).some(config => config.type === 'lineMonitor'));
const sources = records.filter(record => record.components.source);
assert(robot && belt && vehicle); assert.equal(robots.length, 1, 'The public demo uses one operational robot.');
assert.equal(conveyors.length, 6, 'Four carton transfers feed the robot and two conveyors transport its pallets.');
assert.equal(document.additions.size, snapshot.project.document.rooms.hall.additions.length, 'The viewer instantiates the authored installation without adding hidden equipment.');
assert.equal(racks.length, 1, 'The public rack must have a real warehouse runtime, not a decorative primitive.');
assert(racks[0].components.palletQueue.rack.layout.cells.length >= 4, 'The rack has individually addressed pallet slots.');
assert(racks[0].components.palletQueue.queue.length > 0, 'The public rack starts with real stocked loads.');
assert.equal(monitors.length, 9, 'The receiving dashboard and the station monitors are authored in the installation.');
assert(sources.length >= 2);
for (const record of sources) {
  const config = record.components.source.config;
  assert(!config.autoGenerate && config.initialCount === 0, 'Sources produce stock only when ordered or fed from connected equipment.');
  if (config.delivery === 'automatic') assert(config.totalLimit > 0 && config.totalLimit <= 32, 'Automatic production has a finite order budget.');
}
for (const record of robots) assert(record.components.robot.config.enabled && record.components.robot.config.powered,
  'Both robots must be enabled and powered in the published configuration.');
const architecture = [...document.additions.values()].map(entry => entry.object), walls = architecture.filter(object => /CEDI.*RV pared/.test(object.name)), roof = architecture.filter(object => /CEDI.*RV cubierta industrial cerrada/.test(object.name));
assert.equal(walls.length, 2, 'The side walls and two opposite goods openings enclose the public cell.');
assert.equal(architecture.filter(object=>document.getBehaviors(object).some(b=>b.type==='hingeDoor')).length,1,'Personnel use the separate pedestrian exit; the two goods portals are truck docks.');
assert.equal(records.filter(record=>record.components.palletQueue&&/pallets del camión|despacho al camión/.test(record.object.name)).length,2);
assert.equal(roof.length, 1, 'The selected public cell must have one enclosed industrial roof.');
assert.equal(architecture.filter(object => /RV luminaria LED de techo/.test(object.name)).length, 4);
scene.updateMatrixWorld(true);
for (const wall of walls) {
  const west = wall.position.x < 0, side = west ? 'oeste' : 'este';
  const glass = architecture.find(object => object.name === 'CEDI · vidrio del ventanal ' + side);
  const frame = architecture.find(object => object.name === 'CEDI · perfiles del ventanal ' + side);
  const direction = new THREE.Vector3(west ? -1 : 1, 0, 0);
  assert(glass && frame);
  for (const z of [-7.3,-4.4,-1.45,1.45,4.4,7.3]) {
    const ray = new THREE.Raycaster(new THREE.Vector3(wall.position.x - direction.x,4.55,z),direction,0,2);
    assert(ray.intersectObject(glass,true).length > 0);
    assert.equal(ray.intersectObjects([wall,frame],true).length,0,'Daylight passes through each real upper opening.');
    ray.ray.origin.y = 1.65;
    assert(ray.intersectObject(wall,true).length > 0,'The original pedestrian-height boundary stays closed.');
  }
}
for (let i=0;i<walls.length;i++) for (let j=i+1;j<walls.length;j++) {
  const a=new THREE.Box3().setFromObject(walls[i]), b=new THREE.Box3().setFromObject(walls[j]);
  const overlap=Math.max(0,Math.min(a.max.x,b.max.x)-Math.max(a.min.x,b.min.x))*Math.max(0,Math.min(a.max.y,b.max.y)-Math.max(a.min.y,b.min.y))*Math.max(0,Math.min(a.max.z,b.max.z)-Math.max(a.min.z,b.min.z));
  assert(overlap<1e-8,'Wall boxes must meet without overlapping volume.');
}
assert.equal(document.getObject('custom-public-2').visible, false, 'The camera marker must not render in the lesson.');
for (const entry of document.additions.values()) for (const node of entry.nodes.values()) for (const behavior of document.getBehaviors(node)) assert.notEqual(behavior.targetId, '@root');
let peakProducts = simulation.products.size;
const Operations=require(path.join(ROOT,'projects/smarttwin/PublicDemoOperations.js')).default,operations=new Operations(simulation);operations.createOrder(operations.catalog[0].id,8);operations.authorize();
const advance = (seconds, stop = () => false) => {
  for (let frame = 0; frame < Math.ceil(60 * seconds) && !stop(); frame++) {
    scene.updateMatrixWorld(true); operations.step(1/60);simulation.execute(1 / 60); peakProducts = Math.max(peakProducts, simulation.products.size);
    for (const record of robots) assert.equal(record.components.robot.fault, '', record.id + ': ' + record.components.robot.warning);
  }
};
advance(90, () => belt.components.conveyor.packages.length && robots.every(record => record.components.robot.completed >= 1));
assert.equal(robot.components.robot.fault, '', robot.components.robot.warning);
assert(robots.every(record => record.components.robot.completed >= 1), 'The real robot must complete a fault-free cycle.');
advance(30, () => !belt.components.conveyor.actualSpeed);
const analytics = monitors.map(entry => {
  const config = document.getBehaviors(entry.object).find(config => config.type === 'lineMonitor');
  return simulation.getAnalyticsSnapshot(config.targetId, config.scope || 'line');
});
assert(analytics.every(value => value && value.observedSeconds > 0 && value.machines.length > 0),
  'The authored dashboard must resolve to measured simulation telemetry.');
for (const record of robots) assert(analytics.some(value => value.machines.some(machine => machine.id === record.id)), 'The robot appears in measured monitor telemetry.');
const item = belt.components.conveyor.packages[0], produced = item && item.product;
assert(produced); assert.equal(belt.components.conveyor.actualSpeed, 0, 'The real belt must stop for manual fork collection.');
const metadata = simulation.productMetadata(produced);
assert.equal(metadata.units, 4); assert.equal(metadata.mass, 33); assert.equal(metadata.loadMode, 'pallet');
assert(simulation.vehicleRuntime.productPockets(produced));
// Exercise the revised warehouse's stocked pallet with the published wide
// tines. Production remains independently verified above and below.
const product = [...simulation.products.values()].find(p=>p.record?.components.product?.config.sku==='DEMO-STOCK-01'), entry = product.sourceEntry;
const stock = simulation.records.get(product.item.palletOwnerId).components.palletQueue, stockCount=stock.queue.length;
const api = simulation.vehicleRuntime, v = vehicle.components.vehicle, direction = new THREE.Vector3(0, 0, -1), yaw = Math.PI;
const dock = api.pickupDock(vehicle, {yaw}, product); assert(dock);
// The revised home is in the truck aisle. Start this contact check at the
// rack's actual approach pose, then insert using normal driving and collisions.
vehicle.object.position.copy(dock.position).addScaledVector(direction, -2);
vehicle.object.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), dock.yaw);
scene.updateMatrixWorld(true); simulation.invalidateCollision(vehicle.object); v.driving = true;
assert(api.applyPose(vehicle, {...v.pose, lift: dock.toolY - v.originWorld.y - v.config.forkBaseHeight}, true));
api.command(vehicle, 'parkingBrake', false);
const tick = input => {api.setInput(vehicle, input); scene.updateMatrixWorld(true); simulation.execute(1 / 60);};
for (let frame = 0; dock.position.clone().sub(vehicle.object.position).dot(direction) > .015 && frame < 60 * 40; frame++) tick({throttle: .08});
for (let frame = 0; frame < 90; frame++) tick({brake: 1});
assert(api.getDockingState(vehicle).ready, JSON.stringify({warning:v.warning,position:vehicle.object.position.toArray(),state:api.getDockingState(vehicle)})); assert(api.pickup(vehicle, product), v.warning);
assert.equal(v.entry, entry); assert.equal(stock.queue.length, stockCount-1); assert.equal(entry.product.object, product.object);
assert.equal(simulation.productMetadata(product).units, 4);
api.setInput(vehicle, {brake: 1}); advance(120);
const completed = robots.map(record => ({id: record.id, completed: record.components.robot.completed, fault: record.components.robot.fault}));
assert(completed.every(record => record.completed > 0 && !record.fault));
assert.equal(completed.find(record => record.id === 'custom-public-4').completed, 8, 'The main robot places eight individual boxes onto two pallets.');
assert.equal(sources.find(record=>!record.components.source.config.autoGenerate).components.source.receivedUnits,8,'All arriving boxes feed the native robot workbench.');
const finite = sources.map(record => ({id: record.id, generated: record.components.source.generated, limit: record.components.source.config.totalLimit}));
assert(finite.every(source => source.generated <= source.limit));
assert(peakProducts <= 40 && simulation.products.size <= 40, 'Finite production and manual stock must prevent unbounded product growth.');
assert.equal(JSON.stringify(snapshot), saved, 'Read-only loading and simulation must not mutate the snapshot.');
simulation.stop(); assert.equal(simulation.products.size, 0);
simulation.start('hall');
assert.equal(seedPublicDemoStock(THREE, simulation), 6);
for (const record of robots) assert.equal(simulation.records.get(record.id).components.robot.completed, 0, 'Restart restores the robot counter.');
assert(simulation.records.get(racks[0].id).components.palletQueue.queue.length > 0, 'Restart restores the authored rack stock.'); simulation.stop();
document.dispose(); assert.equal(document.objects.size, 0); assert.equal(document.root.parent, null);
assert.throws(() => new SelectedSceneDocument({project: {document: {format: 'other'}}}, scene), /compatible/);
console.log(JSON.stringify({app: 'public-viewer', objects: architecture.length, robots: completed, conveyors: conveyors.length, rackSlots: racks[0].components.palletQueue.rack.layout.cells.length,
  monitorMachines: analytics.map(value => value.machines.length), finiteSources: finite, peakProducts, walls:4, roof:1, beltStop:true, physicalForkPickup:true, pickupSource:'rack', sameEntry:true, units:4, mass:33, restart:true, dispose:true}));
