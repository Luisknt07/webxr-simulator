import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import WarehouseMonitorRuntime from '../../modules/logistica-industrial/runtime/WarehouseMonitorRuntime.js';

const legacyPath = new URL('../legacy/test-conveyor-mechanisms.js', import.meta.url);
const require = createRequire(legacyPath);
const THREE = require('three');
const schema = require('../../modules/logistica-industrial/contracts/behaviors.js');
const {warehouseTemplate} = require('../../modules/logistica-industrial/contracts/warehouseLibrary.cjs');
const {PUBLIC_DEMO} = require('../../projects/smarttwin/public-scenes.js');
const project = require('../../projects/smarttwin/scenes/vr-robot-dispatch.json').project.document;
test('the public warehouse and the insertable template share the full current layout and four working surfaces',()=>{
  const records=project.rooms.hall.additions;
  assert.deepEqual(warehouseTemplate(project,'complete').objects.map(row=>row.record),records);
  const workshop=warehouseTemplate(project,'workshop').objects.map(row=>row.record);
  assert.equal(workshop.length,4);
  assert(workshop.every(row=>records.some(source=>source.id===row.id)));
  const controls=workshop.flatMap(row=>row.behaviors);
  assert(controls.some(row=>row.type==='workshopBoard'&&row.pattern==='grid'));
  assert(controls.some(row=>row.type==='workshopBrowser'&&!row.showAddress&&row.startMode==='video'&&
    row.startUrl===PUBLIC_DEMO.monitorUrl));
  assert.notEqual(PUBLIC_DEMO.monitorUrl,schema.studio.demoWorkshopPanels.defaultMonitor.startUrl);
  assert(controls.some(row=>row.type==='workshopBrowser'&&row.startMode==='presentation'&&row.showShare));
  assert(controls.some(row=>row.type==='facilityPlan'&&row.showGrid&&row.showEquipment));
});
const validate = require('../../apps/api/server/validation.js').validateDocument;
const setupSource = readFileSync(legacyPath, 'utf8');
const {setup} = new Function('require', '__dirname', setupSource.slice(0, setupSource.indexOf('async function run()')) + '\nreturn {setup};')(
  require, fileURLToPath(new URL('.', legacyPath)));

async function createScenario(section) {
  const fixture = setup();
  const {document, runtime, scene} = fixture;
  for (const roomId of schema.studio.ROOM_IDS) if (roomId !== 'hall') document.registerRoom(roomId, new THREE.Group());
  const study = require('../support/load-study-scenes.js')(THREE, schema, document.constructor);
  const empty = await study.compileBlankProject({nativeDocument: document});
  await document.load(empty.document);
  const tools = study.loadStudioTools().prototype;
  const editor = {roomId: 'hall', document, projectGeneration: 1, transform: {}, orbit: {target: new THREE.Vector3()},
    async perform(action) {return action();}, select() {}};
  const template = warehouseTemplate(project, section);
  const historyLength = document.undoStack.length;
  const copies = await tools.placeTemplate.call({editor}, template, {independent: true, preserveName: true, preservePosition: true, replaceDefaultFloor: section === 'complete'});
  assert.equal(copies.length, template.objects.length);
  assert.equal(document.undoStack.length, historyLength + 1);
  const saved = await document.serialize();
  validate(saved, () => {throw Error('Unexpected external import');});
  assert(document.undo());
  assert.equal(document.additions.size, 3);
  assert(document.redo());
  await document.load(saved);
  runtime.vehicleRuntime = new (require('../support/load-vehicle-runtime.js')(THREE))(runtime);
  return {...fixture, saved, start() {scene.updateMatrixWorld(true); runtime.start('hall', {initialStock: 'supported'});}, dispose() {runtime.stop();}};
}

test('warehouse library assembles a blank project with fresh linked machines, rack stock and workshop surfaces', async () => {
  const f = await createScenario('complete');
  try {
    assert(!JSON.stringify(f.saved).includes('custom-public-'));
    assert(f.saved.rooms.hall.additions.some(row => row.behaviors.some(b => b.type === 'workshopBoard')));
    assert(f.saved.rooms.hall.additions.some(row => row.behaviors.some(b => b.type === 'workshopBrowser' && b.startMode === 'presentation')));
    assert(f.saved.rooms.hall.additions.some(row => row.behaviors.some(b => b.type === 'facilityPart' && b.role === 'slab')));
    assert(!f.saved.rooms.hall.additions.some(row => row.name === 'Suelo del nivel'));

    const monitor = [...f.document.additions.values()].find(({object}) => f.document.getBehaviors(object).some(b => b.stationView === 'receiving')).object;
    const [receiving] = f.document.getBehaviors(monitor).filter(b => b.type === 'lineMonitor');
    const source = f.document.getObject(receiving.targetId);
    const config = f.document.getBehaviors(source).find(b => b.type === 'source');
    const catalog = schema.productSources.normalizeCatalog(config.catalog).map((item, index) => ({...item, id: 'CUSTOM-CARGO-' + index}));
    f.document.setBehaviors(source, f.document.getBehaviors(source).map(b => b.type === 'source' ? {...b, catalog: JSON.stringify(catalog)} : b));
    f.document.setProperty(source, 'name', 'Entrada personalizada');
    const rack = f.document.getObject(receiving.receivingRackId);
    f.document.setTransform(rack, {position: rack.position.clone().add(new THREE.Vector3(0, 0, .35)).toArray()});
    f.start();

    const monitors = new WarehouseMonitorRuntime(f.runtime);
    const {operations} = monitors.forMonitor(receiving, monitor);
    const refs = operations.refs();
    assert.equal(refs.source.object, source);
    assert.equal(refs.rack.components.palletQueue.queue.length, 4);
    assert.equal(refs.dock.components.palletQueue.queue.length, 2);
    assert.equal(refs.dispatch.id, receiving.dispatchId);
    assert.equal(refs.vehicle.components.vehicle.config.sourceId, refs.pickup.id);
    assert.equal(JSON.parse(refs.vehicle.components.vehicle.config.waypointsJson).at(-1).targetId, refs.dispatch.id);
    assert.equal(f.runtime.packingChallenge.station.config.packingRackId, refs.rack.id);
    assert.equal(f.runtime.packingChallenge.boxes.size, 4);
    const order = operations.createOrder(catalog[0].id, 4);
    operations.authorize(order.id);
    for (let frame = 0; frame < 110 * 30 && !refs.pickup.components.conveyor.packages.length; frame++) {
      f.scene.updateMatrixWorld(true);
      monitors.step(1 / 30);
      f.runtime.execute(1 / 30);
    }
    const state = operations.snapshot();
    assert.equal(state.generated, 4);
    assert.equal(state.palletized, 4);
    assert.equal(state.ready, 1);
    assert.equal(refs.robot.components.robot.fault, '');
    monitors.dispose();
  } finally {f.dispose();}
});

test('the library packing station runs independently with its own supplies and authored product links', async () => {
  const f = await createScenario('packing');
  try {
    f.start();
    const challenge = f.runtime.packingChallenge;
    assert(challenge.start());
    assert.equal(challenge.station.config.packingRackId, '');
    assert.equal(challenge.boxes.size, 4);
    assert.equal(challenge.units.size, 16);
    const monitors = new WarehouseMonitorRuntime(f.runtime);
    const config = f.saved.rooms.hall.additions.flatMap(row => row.behaviors).find(b => b.stationView === 'packing');
    assert.equal(monitors.forMonitor(config).operations.packingChallenge.supplyRecord.id, config.targetId);
    monitors.dispose();
  } finally {f.dispose();}
});

test('receiving monitors retain separate controls and ledgers for two native feeders', () => {
  const {runtime, document, scene} = setup();
  try {
    const configs = ['A', 'B'].map((name, index) => {
      const feeder = document.addPrefab('hall', 'source');
      document.setProperty(feeder, 'name', name);
      document.setTransform(feeder, {position: [index * 5, 1, 0]});
      const current = document.getBehaviors(feeder).find(item => item.type === 'source');
      const catalog = JSON.stringify([{...schema.productSources.singleSpec(current), id: 'STOCK-' + name}]);
      document.setBehaviors(feeder, [{...current, catalog, generationMode: index === 0 ? 'sequence' : 'single', autoGenerate: false, initialCount: 0, totalLimit: 2}]);
      const monitor = document.addPrimitive('hall', 'box');
      const config = {type: 'lineMonitor', stationView: 'receiving', targetId: feeder.userData.editorId};
      document.setBehaviors(monitor, [config]);
      return config;
    });
    scene.updateMatrixWorld(true);
    runtime.start('hall');
    const monitors = new WarehouseMonitorRuntime(runtime);
    const [first, second] = configs.map(config => monitors.forMonitor(config).operations);
    assert.equal(second.catalog[0].id, 'product');
    const order = first.createOrder('STOCK-A', 2);
    first.authorize(order.id);
    monitors.step(1);
    assert.equal(first.refs().source.components.source.generatedUnits, 1);
    assert.equal(second.refs().source.components.source.generatedUnits, 0);
    const ledger = monitors.exportLedger();
    assert.equal(ledger.version, 2);
    assert.deepEqual(ledger.stations.map(item => item.ledger.orders.length), [1, 0]);
    monitors.dispose();
  } finally {runtime.stop();}
});
