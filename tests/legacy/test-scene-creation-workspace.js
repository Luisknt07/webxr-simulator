const __layout = require("../../tooling/layout.cjs");
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), THREE = require('three');
const schema = require('../../modules/logistica-industrial/contracts/behaviors'), {validateDocument} = require('../../apps/api/server/validation');
const read = file => fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-scene-creation-workspace.js"), '..', file)), 'utf8').replace(/^import .*$/gm, '');
const authorSource = read("tests/legacy/test-studio-authoring.js");
const {harness, Element} = new Function('require', '__dirname', authorSource.slice(0, authorSource.indexOf('\nasync function run()')) + '\nreturn {harness,Element};')(require, __dirname);
// Compile the UI modules as JavaScript too: these modules have no build-only syntax.
new Function('STUDY_SCENES', read("packages/tools/editor/src/SceneCreationDialog.js").replace('export default class SceneCreationDialog', 'return class SceneCreationDialog'))([]);
const probe = harness(), study = require('../support/load-study-scenes')(THREE, schema, probe.document.constructor);
const Tools = study.loadStudioTools({prompt: () => 'Unused'}, {createElement: () => new Element()});
function fixture() { const f = harness(); f.editor.projectGeneration = 1; f.editor.clearNavigation = () => {}; f.editor.home = () => {}; f.tools = new Tools(f.editor); return f; }
async function run() {
  const f = fixture(), before = await f.document.serialize(); const blank = await study.compileBlankProject({name: 'Proyecto vacío', nativeDocument: f.document});
  validateDocument(blank.document, value => value); assert.equal(blank.name, 'Proyecto vacío'); assert.equal(blank.document.studio.scenes.length, 1); assert.equal(blank.document.studio.startRoomId, 'hall');
  assert.equal(blank.document.studio.environments[0].sky, 'day'); assert.equal(blank.document.rooms.hall.additions.length, 3); assert.equal(blank.document.rooms.hall.overrides.length, 1);
  assert.deepEqual(await f.document.serialize(), before, 'Compiling a blank project never changes the current document.');
  f.editor.sceneCreationDialog = {async request() { return null; }}; await f.tools.newScene(); assert.deepEqual(await f.document.serialize(), before);
  f.editor.sceneCreationDialog.request = async () => ({kind: 'empty', name: 'Nivel vacío'}); await f.tools.newScene(); assert.equal(f.editor.roomId, 'sound'); assert.equal(f.document.studio.scenes.find(scene => scene.id === 'sound').name, 'Nivel vacío');
  const guided = fixture(); let guidedRoom; guided.editor.sceneCreationDialog = {async request() { return {kind: 'guided', name: 'Nivel guiado'}; }}; guided.editor.sceneGuide = {open() { guidedRoom = guided.editor.roomId; }}; await guided.tools.newScene(); assert.equal(guidedRoom, 'sound', 'Guided construction opens only after a blank destination exists.');
  const project = fixture(); let writes = 0, payload; project.editor.sceneCreationDialog = {async request() { return {kind: 'empty', name: 'Proyecto independiente'}; }}; project.editor.projectTabs = {};
  project.editor.projectClient = {async createProject(name, document) { writes++; payload = document; return {id: 'new', name, revision: 1, document}; }};
  project.editor.applyServerProject = async saved => project.document.load(saved.document, {activeRoomId: 'hall'});
  await project.tools.newProject(); assert.equal(writes, 1); assert.equal(payload.studio.scenes.length, 1); assert.equal(project.editor.creatingProject, false);
  const camera = fixture(), requests = [];
  camera.editor.projectTabs = {};
  camera.editor.ctx.studio = {client:{capabilities:{sceneFeatures:{tour360:'optional'}}}};
  camera.editor.canEditDocument = () => true;
  camera.editor.shell = {
    refresh() {},
    openWorkspace(id) {
      this.workspace = id;
      requests.push(id);
      const generation = camera.editor.projectGeneration;
      this.workcontent = new EventTarget();
      this.workcontent.addEventListener('studio-open-scanner', event => {
        if (camera.editor.projectGeneration !== generation) return;
        requests.push(event.type);
        event.preventDefault();
      });
    }
  };
  camera.editor.projectClient = {async createProject(name,document) {
    requests.push('create');
    const saved = validateDocument(document, value => value);
    assert.equal(saved.studio.scenes.length,1);
    assert.equal(saved.studio.scenes[0].name,'Escáner 3D');
    assert.equal(saved.studio.environments[0].features.tour360,true);
    assert(!saved.studio.environments[0].pointCloud);
    return {id:'scan', name, revision:1, document:saved};
  }};
  camera.editor.applyServerProject = async saved => camera.document.load(saved.document, {activeRoomId:'hall'});
  camera.editor.sceneCreationDialog = {async request(options) {assert(options.scanner);return null;}};
  assert.equal(await camera.tools.newProject('Prueba de cámara 3D',{scanner:true}),null);
  assert.deepEqual(requests,[]);
  camera.editor.sceneCreationDialog.request = async options => ({kind:'scanner',name:options.name});
  camera.editor.ctx.studio.client.capabilities.sceneFeatures.tour360 = 'blocked';
  await assert.rejects(camera.tools.newProject('Prueba de cámara 3D',{scanner:true}),/bloqueado/);
  assert.deepEqual(requests,[]);
  camera.editor.ctx.studio.client.capabilities.sceneFeatures.tour360 = 'optional';
  assert.equal((await camera.tools.newProject('Prueba de cámara 3D',{scanner:true})).id,'scan');
  assert.deepEqual(requests,['create','environment','studio-open-scanner']);
  camera.tools.openScanner();
  assert.deepEqual(requests.slice(2),['studio-open-scanner','studio-open-scanner']);
  camera.editor.projectGeneration++;
  camera.tools.openScanner();
  assert.deepEqual(requests.slice(4), ['environment','studio-open-scanner'], 'Changing projects replaces the old environment form.');
  camera.editor.canEditDocument = () => false;
  assert.throws(()=>camera.tools.openScanner(),/permiso de edición/);
  const gallery = fixture(); gallery.editor.projectTabs = {};
  const [nativeId, native] = [...gallery.document.native].find(([, entry]) => entry.roomId === 'hall' && entry.object !== gallery.document.getRoot('hall'));
  native.behaviors = [{type:'portal', room:3, event:'press'}];
  gallery.editor.accessView = {async catalogScene(source, id) {
    assert.equal(source, 'library'); assert.equal(id, 'original-hall'); return require('../../projects/smarttwin/scenes/original-hall.json');
  }};
  gallery.editor.sceneCreationDialog = {async request() {return {kind:'template', name:'Galería propia', templateId:'original:hall'};}};
  gallery.editor.projectClient = {async createProject(name, document) {
    assert.equal(name, 'Galería propia'); validateDocument(document, value => value);
    assert.equal(document.studio.scenes.length, 1);
    const linked = document.rooms.hall.overrides.find(row => row.id === nativeId).behaviors[0];
    assert.equal(linked.room, 3); assert.equal(linked.destination, 'original');
    const panels = document.rooms.hall.additions.filter(row => row.descriptor.type === 'workshopSurface');
    assert.deepEqual(panels.map(row => row.behaviors[0].type), ['workshopBoard','workshopBrowser']);
    assert(panels[0].behaviors[0].allowDrawing);
    const monitor = panels[1].behaviors[0];
    assert.equal(monitor.showAddress, false);
    assert.equal(monitor.startMode, 'video');
    assert.equal(monitor.startUrl, schema.studio.demoWorkshopPanels.defaultMonitor.startUrl);
    assert.equal(require('../../projects/smarttwin/scenes/original-hall.json').project.document.rooms.hall.additions.length, 0);
    return {id:'gallery', name, revision:1, document};
  }};
  gallery.editor.applyServerProject = async saved => gallery.document.load(saved.document, {activeRoomId:'hall'});
  assert.equal((await gallery.tools.newProject()).id, 'gallery');
  const copy = gallery.document;
  const board = copy.getObject('custom-museum-board'), monitor = copy.getObject('custom-museum-web');
  copy.setLocked(board, true);
  assert.throws(() => copy.remove(board), /Desbloquea/);
  copy.setLocked(board, false);
  copy.remove(board);
  copy.setBehaviors(monitor, copy.getBehaviors(monitor).map(config=>({...config,startUrl:''})));
  copy.setProperty(monitor, 'visible', false);
  await copy.load(await copy.serialize(), {activeRoomId:'hall'});
  assert.equal(copy.getObject('custom-museum-board'), null);
  const reopened = copy.getObject('custom-museum-web');
  assert.equal(copy.getBehaviors(reopened)[0].startUrl, '', 'Clearing the sample must survive reopening.');
  assert.equal(reopened.visible, false);
  copy.setProperty(reopened, 'visible', true);
  assert.equal(reopened.visible, true);
  const failed = fixture(), failedBefore = await failed.document.serialize(); failed.editor.projectTabs = {}; failed.editor.sceneCreationDialog = project.editor.sceneCreationDialog; failed.editor.projectClient = {async createProject() { throw new Error('Project quota reached'); }};
  await assert.rejects(() => failed.tools.newProject(), /quota/); assert.deepEqual(await failed.document.serialize(), failedBefore); assert.equal(failed.editor.creatingProject, false); assert.equal(failed.editor.creatingStudy, false);
  const concurrent = fixture(); let resolve; concurrent.editor.sceneCreationDialog = {request() { return new Promise(done => { resolve = done; }); }}; const pending = concurrent.tools.newProject(); await assert.rejects(() => concurrent.tools.newProject(), /actual/); resolve(null); await pending;
  console.log('Scene creation: UI syntax, empty level environment, scanner entry and permissions, cancel, guided destination, pure preparation, one project write, quota rollback and creation lock passed.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
