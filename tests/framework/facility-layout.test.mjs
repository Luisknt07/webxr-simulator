import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import createFixture from '../support/public-demo-fixture.cjs';
import {facilityLayoutSession, previewFacility} from '../../modules/logistica-industrial/runtime/FacilityLayout.js';
import {FACILITY_FINISH_PRESETS, facilityLayoutControls} from '../../modules/logistica-industrial/runtime/FacilityLayoutControls.js';
import {captureSimulation, restoreSimulation} from '../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import FacilityComponents, {facilityComponentGeometry} from '../../modules/logistica-industrial/runtime/FacilityComponents.js';
import FacilitySurfaceFinishes from '../../modules/logistica-industrial/runtime/FacilitySurfaceFinishes.js';
import facilityDesigns from '../../modules/logistica-industrial/functions/presentacion/schema/facility-designs.cjs';
import materialSchema from '../../packages/render-three/schema/materials.js';

const proposal = (width, depth, height, anchorX = 'max', anchorZ = 'center') =>
  ({version: 1, width, depth, height, anchorX, anchorZ});

test('facility dimensions adapt the building, loading docks and routes through a saved turn', async t => {
  const f = createFixture({manual: true}), {runtime, document, ctx} = f;
  t.after(() => f.close());
  ctx.demo = {simulation: runtime, operations: f.operations, restart: () => runtime.start('hall', {initialStock: 'strict'})};
  const session = facilityLayoutSession(runtime), site = session.inspect();
  const find = name => site.items.find(item => item.name.includes(name));
  const floor = find('suelo continuo'), side = find('pared lateral izquierda'), glass = find('vidrio del ventanal oeste');
  const roof = find('cubierta industrial'), dock = find('pallets del camión REC-01'), rack = find('rack doble');
  const vehicle = find('único montacargas'), marks = find('rutas R1/R2/R3/R4');
  assert.ok(site.editable);
  assert.deepEqual(site.bounds.min.toArray(), [-9, 0, -10]);
  assert.deepEqual(site.bounds.max.toArray(), [15, 5.6, 10]);

  const invalid = previewFacility(site, proposal(19, 15, 3));
  assert.ok(invalid.issues.some(issue => issue.includes('acceso')));
  assert.ok(invalid.issues.some(issue => issue.includes(rack.name)));
  await assert.rejects(session.apply(proposal(19, 15, 3)), /espacio|abertura/);
  assert.equal(session.mounted, undefined);

  const model = proposal(28, 24, 6.5), expanded = previewFacility(site, model);
  assert.deepEqual(expanded.issues, []);
  assert.deepEqual(expanded.bounds.min.toArray(), [-13, 0, -12]);
  assert.equal(expanded.changes.get(side.id).position.x, -13);
  assert.ok(Math.abs(expanded.changes.get(glass.id).position.x - glass.position.x + 4) < .0001);
  assert.equal(expanded.changes.get(dock.id).position.z, dock.position.z - 2);
  assert.equal(expanded.changes.has(rack.id), false);

  const authored = await document.serialize(), cells = runtime.records.get(rack.id).components.palletQueue.rack.layout.cells.length;
  const priorWaypoints = runtime.records.get(vehicle.id).components.vehicle.config.waypointsJson;
  const markingVisual = marks.entry.object.children[0];
  await session.apply(model);
  assert.deepEqual(floor.entry.object.scale.toArray(), [28, .12, 24]);
  assert.ok(Math.abs(roof.entry.object.position.y - 6.58) < .0001);
  assert.equal(dock.entry.object.position.z, dock.position.z - 2);
  assert.equal(runtime.records.get(rack.id).components.palletQueue.rack.layout.cells.length, cells);
  assert.notEqual(runtime.records.get(vehicle.id).components.vehicle.config.waypointsJson, priorWaypoints);
  assert.notEqual(marks.entry.object.children[0], markingVisual);
  assert.deepEqual(marks.entry.descriptor.bounds, [-13, -12, 15, 12]);
  const includesGeometry = [floor, side, glass, roof, dock, marks].map(row => row.id);
  const authoredShell = snapshot => snapshot.rooms.hall.additions.filter(row => includesGeometry.includes(row.id));
  assert.deepEqual(authoredShell(await document.serialize()), authoredShell(authored));

  const controls = facilityLayoutControls(session);
  controls.sync();
  const baseWidth = controls.draft.width;
  controls.nudge('width', 1, .001);
  assert.equal(controls.draft.width, Number((baseWidth + .001).toFixed(6)));
  assert.ok(controls.different && controls.canApply);
  controls.nudge('width', -1, .001);
  assert.equal(controls.draft.width, baseWidth);
  controls.edit('depth', 25);
  const turn = runtime.runSequence, time = runtime.time, records = Array.from(runtime.records.values());
  const cargo = Array.from(runtime.products.values()), assets = Array.from(document.additions.values(), ({object}) => [object, object.matrix.clone()]);
  controls.chooseAppearance('concrete-workshop');
  const surfaces = session.appearanceMaterials('hall');
  controls.editFinish('slab', 'color', '#829eb1', true);
  assert.equal(session.appearanceFinishes('hall').get(floor.entry.object.children[0]).color, '#829eb1');
  assert.equal(session.appearance().finishes, undefined);
  session.cancelFinishPreview();
  assert.equal(session.appearanceFinishes('hall'), null);
  controls.editFinish('slab', 'color', '#829eb1');
  controls.chooseLighting('inspection');
  assert.equal(session.appearanceMaterials('hall'), surfaces);
  assert.equal(session.lighting().id, 'inspection');
  assert.equal(controls.appearance, 'concrete-workshop');
  assert.equal(surfaces.get(side.entry.object).preset, 'poured-concrete');
  assert.match(surfaces.get(roof.entry.object).texture, /concrete-neutral/);
  for (const row of [dock, rack, vehicle, glass, marks]) assert(!surfaces.has(row.entry.object));
  assert.equal(controls.draft.depth, 25);
  assert.equal(runtime.runSequence, turn);
  assert.equal(runtime.time, time);
  Array.from(runtime.records.values()).forEach((record, index) => assert.equal(record, records[index]));
  Array.from(runtime.products.values()).forEach((product, index) => assert.equal(product, cargo[index]));
  assets.forEach(([object, matrix]) => assert(object.matrix.equals(matrix)));
  assert.equal(document.studio.facilityAppearances, undefined);

  const saved = captureSimulation(runtime);
  assert.deepEqual(saved.facilityLayout, {...model, minX: -13, minZ: -12});
  assert.deepEqual(saved.facilityAppearance, {id: 'concrete-workshop', components: {walls: 'panels'}, finishes: {slab: {color: '#829eb1'}}, lighting: 'inspection'});
  controls.chooseAppearance('original');
  assert.equal(session.appearanceMaterials('hall'), null);
  const west = previewFacility(session.inspect(), proposal(31, 24, 6.5, 'min'), session.mounted.bounds);
  assert.deepEqual(west.issues, []);
  assert.equal(west.bounds.min.x, -13);
  assert.equal(west.bounds.max.x, 18);
  await session.apply(proposal(23, 19, 5));
  assert.equal(floor.entry.object.scale.x, 23);
  assert.equal(floor.entry.object.scale.z, 19);
  assert.equal(dock.entry.object.position.z, dock.position.z + .5);
  restoreSimulation(runtime, saved, {reuse: true});
  assert.equal(session.appearanceId(), 'concrete-workshop');
  assert.equal(session.appearance().finishes.slab.color, '#829eb1');
  assert.equal(session.lighting().id, 'inspection');
  assert.equal(floor.entry.object.scale.x, 28);
  assert.equal(dock.entry.object.position.z, dock.position.z - 2);
  assert.equal(runtime.records.get(rack.id).components.palletQueue.rack.layout.cells.length, cells);

  await session.apply(null);
  assert.equal(session.mounted, null);
  assert.equal(floor.entry.object.scale.x, 24);

  runtime.stop();
  assert.deepEqual(floor.entry.object.scale.toArray(), floor.scale.toArray());
  assert.equal(dock.entry.object.position.z, dock.position.z);
  assert.equal(marks.entry.object.children[0], markingVisual);
  assert.deepEqual(marks.entry.descriptor.bounds, [-9, -10, 15, 10]);
});

test('the shared controls edit the authored facility and carry local simulation changes back into the project', async t => {
  const f = createFixture({manual: true}), {runtime, document, ctx} = f;
  t.after(() => f.close());
  runtime.stop();
  const editor = ctx.editor = {active: true, editorEnabled: true, simulation: runtime, roomId: 'hall', changeVersion: 0,
    canEditDocument: () => true, startRuntime: options => runtime.start('hall', options)};
  document.onChange = () => { editor.changeVersion++; };
  const session = facilityLayoutSession(runtime);
  const dialog = facilityLayoutControls(session), board = facilityLayoutControls(session);
  assert.equal(dialog, board);
  dialog.sync();
  const floor = dialog.site.items.find(row => row.role === 'slab');
  const markings = dialog.site.markings[0];
  document.undoStack.length = 0;
  assert(dialog.openKeypad('width', 'dialog'));
  dialog.setKeypadValue('501,25');
  assert.equal(dialog.acceptKeypad(), false);
  assert.match(dialog.keypad.error, /2 a 500/);
  dialog.setKeypadValue('28.125');
  assert.equal(board.keypad.value, '28,125');
  assert.equal(board.draft.width, 24);
  assert.equal(board.canApply, false);
  dialog.cancelKeypad('dialog');
  assert(board.openKeypad('width', 'board'));
  for (const key of ['2', '8', ',', '5', '⌫', '0']) board.pressKeypad(key);
  assert.equal(board.keypad.value, '28,0');
  assert(board.acceptKeypad());
  board.edit('anchorX', 'max');
  assert.equal(board.draft.width, 28);
  assert.deepEqual(board.proposal.bounds.min.toArray(), [-13, 0, -10]);
  assert.equal(await dialog.apply(), true);
  assert.equal(document.undoStack.length, 1);
  assert.deepEqual(markings.entry.descriptor.bounds, [-13, -10, 15, 10]);
  assert.equal(floor.entry.object.scale.x, 28);
  assert.equal(board.draft.width, 28);
  document.undo();
  board.sync();
  assert.equal(board.draft.width, 24);
  document.redo();
  editor.active = false;
  runtime.start('hall');
  board.sync();
  board.edit('depth', 24);
  assert.equal(await board.apply(), false);
  assert(dialog.confirming);
  assert.equal(await board.apply(), true);
  assert.equal(floor.entry.object.scale.z, 24);
  const findFloor = serialized => serialized.rooms.hall.additions.find(row => row.id === floor.id);
  assert.equal(findFloor(await document.serialize()).scale[2], 20);

  runtime.stop();
  editor.active = true;
  session.adoptTurn();
  dialog.sync();
  assert.equal(session.active, null);
  assert.equal(dialog.draft.depth, 24);
  const saved = await document.serialize();
  assert.deepEqual(findFloor(saved).scale, [28, .12, 24]);
  assert.deepEqual(saved.rooms.hall.additions.find(row => row.id === markings.id).descriptor.bounds, [-13, -12, 15, 12]);
  assert.deepEqual(session.workshopOffset(-9).toArray(), [-4, 0, 0]);
  editor.active = false;
  runtime.start('hall');
  assert.deepEqual(floor.entry.object.scale.toArray(), [28, .12, 24]);
  assert.equal(captureSimulation(runtime).facilityLayout, undefined);

  const run = runtime.runSequence;
  board.sync();
  board.chooseAppearance('production-hall');
  assert.equal(dialog.appearance, 'production-hall');
  assert.equal(session.appearanceMaterials('hall').get(floor.entry.object).color, '#678a7c');
  const roof = board.site.items.find(row => row.role === 'roof').entry.object;
  assert.equal(session.appearancePresentation('hall').components.get(roof.children[0]).type, 'barrel');
  board.chooseAppearanceOption('components', 'roof', 'gable');
  dialog.chooseAppearanceOption('textures', 'slab', 'tile');
  dialog.chooseAppearanceOption('textures', 'walls', 'concrete');
  board.chooseAppearanceOption('textures', 'roof', 'light-panel');
  dialog.editFinish('walls', 'color', '#75968a');
  board.editFinish('walls', 'roughness', .55);
  board.chooseAppearanceOption('textures', 'walls', 'original');
  board.chooseLighting('warm');
  assert.equal(dialog.appearanceOption('components', 'roof'), 'gable');
  assert.equal(board.appearanceOption('textures', 'slab'), 'tile');
  assert.equal(session.appearancePresentation('hall').components.get(roof.children[0]).type, 'gable');
  assert.equal(session.appearanceMaterials('hall').get(roof).name, 'Panel liso marfil');
  assert.equal(session.appearanceMaterials('hall').get(floor.entry.object).preset, 'tile-concrete');
  board.chooseAppearanceOption('textures', 'slab', 'original');
  assert.equal(dialog.finishTextureLabel('slab'), 'Textura original');
  assert.equal(session.appearanceMaterials('hall').has(floor.entry.object), false);
  const polished = FACILITY_FINISH_PRESETS.find(preset => preset.id === 'polished');
  dialog.editFinish('slab', 'color', '#a6c1c5');
  board.updateFinish('slab', polished.values);
  assert(dialog.isFinishPresetActive('slab', polished));
  const floorMesh = floor.entry.object.children[0];
  assert.deepEqual(session.appearanceFinishes('hall').get(floorMesh), {color: '#a6c1c5', ...polished.values});
  board.editFinish('slab', 'color', undefined);
  assert.deepEqual(session.appearanceFinishes('hall').get(floorMesh), polished.values);
  dialog.editFinish('slab', 'color', '#678b9a');
  assert.equal(board.appearanceOption('textures', 'slab'), 'original');
  assert.equal(runtime.runSequence, run);
  assert.equal(document.studio.facilityAppearances, undefined);
  runtime.stop();
  editor.active = true;
  session.adoptTurn();
  const designed = await document.serialize();
  assert.deepEqual(designed.studio.facilityAppearances, [{id: 'production-hall', roomId: 'hall',
    components: {walls: 'panels', roof: 'gable', beams: 'truss'}, textures: {slab: 'original', walls: 'original', roof: 'light-panel'},
    finishes: {slab: {color: '#678b9a', ...polished.values}, walls: {color: '#75968a', roughness: .55}}, lighting: 'warm'}]);
  assert.deepEqual(designed.rooms, saved.rooms);
  document.undo();
  assert.equal(session.appearanceId(), 'original');
  document.redo();
  assert.equal(session.appearanceId(), 'production-hall');
});

test('live PBR adjustments retain the installed maps and restore the authored finish', () => {
  const map = new THREE.Texture(), normal = new THREE.Texture(), srm = new THREE.Texture();
  const material = new THREE.MeshPhysicalMaterial({color: '#b0c4cc', roughness: .94, metalness: 1, side: THREE.DoubleSide,
    map, normalMap: normal, roughnessMap: srm, metalnessMap: srm});
  const original = material.color.clone();
  materialSchema.architecturalRenderer.installShader(THREE, material, materialSchema.getPreset('tile-concrete'));
  const mesh = new THREE.Mesh(new THREE.BoxBufferGeometry(), material), view = new FacilitySurfaceFinishes();
  const params = {color: '#789fae', roughness: .38, metalness: .6, clearcoat: .7, normalStrength: 1.2, reflections: 1.4, translucency: .35};
  view.sync(new Map([[mesh, params]]));
  const shader = {uniforms: {}, vertexShader: '#include <uv_vertex>', fragmentShader: '#include <metalnessmap_fragment>'};
  material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.architectureMetalOverride.value, 1);
  assert.match(shader.fragmentShader, /mix\(texelRoughness\.b, 1\.0, architectureMetalOverride\)/);
  assert.equal(mesh.material, material);
  assert.equal(material.map, map);
  assert.equal(material.normalMap, normal);
  assert.equal(material.roughnessMap, srm);
  assert.equal(material.metalnessMap, srm);
  assert.equal(material.metalness, .6);
  assert.equal(material.roughness, .38);
  assert.equal(material.clearcoat, .7);
  assert.equal(material.envMapIntensity, 1.4);
  assert.deepEqual(material.normalScale.toArray(), [1.2, 1.2]);
  assert.equal(material.opacity, .65);
  assert.equal(material.transparent, true);
  assert.equal(material.depthWrite, false);
  assert(material.color.equals(new THREE.Color(params.color).convertSRGBToLinear()));
  view.dispose();
  assert.equal(shader.uniforms.architectureMetalOverride.value, 0);
  assert.equal(material.opacity, 1);
  assert.equal(material.depthWrite, true);
  assert.equal(material.side, THREE.DoubleSide);
  assert(material.color.equals(original));
  mesh.geometry.dispose(); material.dispose(); map.dispose(); normal.dispose(); srm.dispose();
  assert.throws(() => facilityDesigns.normalize({id: 'original', finishes:{slab:{roughness: 1.2}}}), /fuera de rango/);
});

test('facility components keep their clearance and collision surface while changing native geometry', () => {
  const span = new THREE.Vector3(24, .16, 20);
  const gable = facilityComponentGeometry({type: 'gable', role: 'roof', size: span});
  const barrel = facilityComponentGeometry({type: 'barrel', role: 'roof', size: span});
  assert.equal(gable.boundingBox.min.y, -.5);
  assert.equal(barrel.boundingBox.min.y, -.5);
  assert.ok((gable.boundingBox.max.y - .5) * span.y > 2);
  assert.equal(gable.boundingBox.min.x, -.5);
  assert.equal(barrel.boundingBox.max.z, .5);
  assert.ok(gable.attributes.position.count < barrel.attributes.position.count);
  const shed = facilityComponentGeometry({type: 'shed', role: 'roof', size: span});
  assert.equal(shed.boundingBox.min.y, -.5);
  assert.ok(shed.boundingBox.max.y > .5);
  assert.ok(shed.attributes.position.count < gable.attributes.position.count);
  gable.dispose(); barrel.dispose(); shed.dispose();
  for (const [type, role, size] of [
    ['panels', 'side', new THREE.Vector3(.16, 5.6, 20)], ['ribbed', 'end', new THREE.Vector3(24, 5.6, .16)],
    ['horizontal-panels', 'side', new THREE.Vector3(.16, 5.6, 20)],
    ['horizontal-panels', 'end', new THREE.Vector3(24, 5.6, .16)],
    ['i-beam', 'beam', new THREE.Vector3(24, .25, .16)], ['truss', 'beam', new THREE.Vector3(24, .25, .16)],
    ['box-girder', 'beam', new THREE.Vector3(24, .25, .16)]
  ]) {
    const geometry = facilityComponentGeometry({type, role, size});
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(geometry.boundingBox.min[axis] + .5) < .001);
      assert.ok(Math.abs(geometry.boundingBox.max[axis] - .5) < .001);
    }
    assert.ok(geometry.attributes.position.count > 36 && geometry.attributes.position.count < 4800);
    assert.equal(geometry.attributes.position.count, geometry.attributes.uv.count);
    assert.ok(geometry.attributes.normal.array.every(Number.isFinite));
    geometry.dispose();
  }

  const source = new THREE.Mesh(new THREE.BoxBufferGeometry(), new THREE.MeshStandardMaterial()), original = source.geometry;
  const view = new FacilityComponents(), setup = {key: 'gable', type: 'gable', role: 'roof', label: 'Dos aguas', size: span};
  const open = new Map([[source, setup]]);
  view.sync(open);
  const model = source.children[0], replacement = model.geometry;
  let disposed = 0;
  replacement.addEventListener('dispose', () => disposed++);
  assert.notEqual(replacement, original);
  assert.equal(source.layers.mask, 0);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, -2, 0), new THREE.Vector3(0, 1, 0));
  assert.equal(ray.intersectObject(source, true)[0].object, source);
  const prior = source.material; source.material = new THREE.MeshStandardMaterial({color: 0x658477});
  view.sync(new Map(open));
  assert.equal(model.geometry, replacement);
  assert.equal(model.material, source.material);
  assert.equal(disposed, 0);
  view.dispose();
  assert.equal(source.layers.mask, 1);
  assert.equal(source.children.length, 0);
  assert.equal(source.geometry, original);
  assert.equal(disposed, 1);
  prior.dispose(); source.material.dispose(); original.dispose();
  assert.deepEqual(facilityDesigns.normalize('metal-logistics'), {id: 'metal-logistics'});
  assert.deepEqual(facilityDesigns.preset('insulated-warehouse').components,
    {walls: 'horizontal-panels', roof: 'shed', beams: 'box-girder'});
  assert.deepEqual(facilityDesigns.normalize({id: 'maintenance-bay', textures: {slab: 'sealed-concrete', roof: 'galvanized-satin'}}).textures,
    {slab: 'sealed-concrete', roof: 'galvanized-satin'});
  assert.throws(() => facilityDesigns.normalize({id: 'original', textures: {roof: 'external-map'}}), /no compatible/);
});
