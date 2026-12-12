const __layout = require("../../tooling/layout.cjs");
'use strict';
// Real monitor authoring and guide dialogs with a small keyboard/DOM adapter.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), THREE = require('three');
const guide = require('../../packages/project-model/shared/guided-scene-plan');
const original = fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-monitor-widget.js"), 'test-guided-scene-builder.js')), 'utf8');
const {harness, monitor, buildGuidedScene, guidedPlanDiagram, release} = new Function('require', '__dirname', original.slice(0, original.indexOf('\nasync function run()')) + '\nreturn {harness,monitor,buildGuidedScene,guidedPlanDiagram,release};')(require, __dirname);
const code = fs.readFileSync(__layout.map(path.join(__layout.oldDir("scripts/test-monitor-widget.js"), '../src/editor/SceneGuideChat.js')), 'utf8').replace(/^import .*$/gm, '').replace('export default class SceneGuideChat', 'return class SceneGuideChat');
const SceneGuideChat = new Function('guidePlan', 'buildGuidedScene', 'guidedPlanDiagram', code)(guide, buildGuidedScene, guidedPlanDiagram);
function makeDom() {
  const dom = {activeElement: null};
  class Element {
    constructor(tag) { this.tagName = tag; this.children = []; this.parentNode = null; this.attributes = {}; this.hidden = false; this.disabled = false; this.value = ''; }
    set textContent(value) { this.text = String(value); this.children.forEach(child => { child.parentNode = null; }); this.children = []; }
    get textContent() { return (this.text || '') + this.children.map(child => child.textContent).join(''); }
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; }
    setAttribute(key, value) { this.attributes[key] = String(value); }
    querySelectorAll(tags) { return this.children.flatMap(child => (tags.split(',').includes(child.tagName) ? [child] : []).concat(child.querySelectorAll(tags))); }
    focus() { dom.activeElement = this; }
  }
  dom.createElement = tag => new Element(tag); dom.body = new Element('body'); dom.activeElement = dom.body; return dom;
}
function fixture() {
  const f = harness.setup(), dom = makeDom(), messages = [];
  const editor = {
    active: true, editable: true, roomId: 'hall', projectGeneration: 1, document: f.document,
    ctx: {document: dom, scene: f.scene}, hooks: {renderScene: f.scene}, orbit: {target: new THREE.Vector3()},
    inspector: {scrollTop: 100}, toast: message => messages.push(message), focus() {},
    canEditDocument() { return this.editable; },
    select(object) { this.selected = object; },
    showInspectorTab(tab) { this.inspectorTab = tab; },
    async perform(action) { try { return await action(); } catch (error) { messages.push(error.message); return undefined; } }
  };
  return Object.assign(f, {editor, dom, messages});
}
async function run() {
  {
    const f = fixture(), machine = f.document.addPrefab('hall', 'conveyor'); f.editor.selected = machine; const tools = new monitor.MonitorWidgetTools(f.editor), before = f.document.undoStack.length;
    const inserted = await tools.add(); assert(inserted); assert.equal(f.document.undoStack.length, before + 1, 'Inserting a configured monitor is one undo action.');
    assert.equal(tools.config(inserted).targetId, machine.userData.editorId);
    assert.equal(tools.config(inserted).scope, 'module');
    assert.equal(f.editor.selected, inserted);
    assert.equal(f.editor.inspectorTab, 'object');
    assert.equal(f.editor.inspector.scrollTop, 0);
    assert(tools.bindingOptions(inserted).some(option => option.value === machine.userData.editorId));
    assert.equal(f.dom.body.children.length, 0, 'Monitor settings open in the inspector.');

    f.editor.editable = false;
    f.editor.select(machine);
    tools.openBinding(inserted);
    assert.equal(f.editor.selected, machine);
    assert.equal(await tools.add(), undefined);
    assert.equal(f.document.undoStack.length, before + 1);
    release(f);
  }
  {
    const f = fixture(), ui = new SceneGuideChat(f.editor); ui.open(); assert(ui.layer); ui.prompt.value = 'Quiero tres transportadores de rodillos en L con 3 tipos de productos y monitor'; ui.interpret(); assert.equal(ui.plan.conveyorCount, 3); assert.equal(ui.plan.shape, 'l');
    ui.prompt.value = 'Una montaña nevada'; ui.interpret(); assert.equal(ui.build.disabled, true); ui.setMode('manual'); assert.equal(ui.chat.hidden, true); assert.equal(ui.build.disabled, false);
    ui.fields.environment.checked = false; const before = f.document.undoStack.length; await ui.construct(); assert.equal(ui.layer, null); assert.equal(f.document.undoStack.length, before + 1); assert(f.messages.some(value => value.includes('Línea creada'))); release(f);
  }
  {
    const f = fixture(), ui = new SceneGuideChat(f.editor); ui.open(); f.editor.projectGeneration++; const count = f.document.getObjects('hall').length; await ui.construct(); assert(ui.layer); assert(ui.error.textContent.includes('cambió')); assert.equal(f.document.getObjects('hall').length, count); ui.dispose(); release(f);
  }
  {
    const f = fixture(), ui = new SceneGuideChat(f.editor); ui.open(); f.editor.perform = async () => undefined; await ui.construct(); assert(ui.layer, 'A swallowed editor operation failure must not close the proposal or claim success.'); assert(ui.error.textContent.includes('No se pudo')); assert(!f.messages.some(value => value.includes('Línea creada'))); ui.dispose(); release(f);
  }
  console.log('Monitor widget and guide: inspector selection, local binding, scope, one undo, editing permissions, stale-project guards and assisted review passed.');
}
run().catch(error => { console.error(error); process.exitCode = 1; });
