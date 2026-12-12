import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fixture from '../support/public-demo-fixture.cjs';
import StationProgress from '../../modules/logistica-industrial/runtime/StationProgress.js';

const require = createRequire(import.meta.url);
const {Group, Euler, Quaternion} = require('three');
const {SpatialPanelGrip} = require('../../packages/render-three/src/SpatialPanelGrip.cjs');

test('reopening a saved shift restores purchases, units, panel placement and the operator together', async () => {
  const f = fixture({manual:true});
  try {
    const simulation = f.runtime, frame = new Group(), rig = new Group();
    const demo = {paused:true, setPaused(value) { this.paused = value; }};
    const panel = {owner:{userData:{editorId:'packing'}}, frame, grip:new SpatialPanelGrip(frame)};
    const savedWorkshopPoses = [{id:'board',position:[2,1,3],quaternion:[0,0,0,1]}];
    const otherWorkshopPoses = [{id:'board',position:[3,1,4],quaternion:[0,0,0,1]}];
    const savedLayout = {board:{position:[.6,0,0],quaternion:[0,0,0,1],scale:1.2}};
    const view = {layout:savedLayout, capturePanelLayout() { return this.layout; },
      restorePanelLayout(layout = {}) { this.layout = layout; }};
    const workshop = {poses:savedWorkshopPoses, captureLocalPanelPoses() { return this.poses; },
      async restoreLocalPanelPoses(poses) { this.poses = poses; }, view};
    const monitors = {ctx:{cameraRig:rig,demo,workshop},simulation,extension:{operations:f.operations},
      entries:new Map([['packing',panel]]), invalidate() {}};
    const saves = new Map();
    const storage = async (action, scope, value) => {
      if (action === 'save') {
        const id = saves.size + 1;
        saves.set(id,{scope,data:structuredClone(value)});
        return id;
      }
      if (action === 'list') {
        return Array.from(saves,([id,row]) => ({id,scope:row.scope,savedAt:row.data.savedAt}))
          .filter(row => row.scope === scope).reverse();
      }
      if (saves.get(value)?.scope === scope) return structuredClone(saves.get(value).data);
    };
    const open = () => monitors.progress = new StationProgress(monitors,storage);
    const before = open();
    simulation.packingChallenge.orderSupply('PACK-SENSOR',3);
    frame.position.set(2,1,-3);
    frame.scale.setScalar(1.4);
    frame.rotation.set(.1,.42,-.17,'YXZ');
    const orientation = new Quaternion().setFromEuler(new Euler(.1,.42,0,'YXZ'));
    rig.position.set(1,0,2);
    await before.run('save');
    assert.match(before.message,/Copia de la escena guardada/);
    simulation.packingChallenge.orderSupply('PACK-SENSOR',2);
    frame.position.set(0,0,0);
    rig.position.set(0,0,0);
    frame.scale.setScalar(1);
    frame.rotation.set(0,0,0);
    demo.paused = false;
    workshop.poses = otherWorkshopPoses;
    view.layout = {};
    await before.run('save');
    const after = open();
    await after.run('status');
    assert.deepEqual(after.saves.map(row => row.id),[2,1]);
    await after.run('resume',1);
    assert.match(after.message,/reanudada/);
    assert.deepEqual(simulation.packingChallenge.supplyStatus().stock['PACK-SENSOR'],{ordered:3,available:3,pending:0});
    assert.deepEqual(frame.position.toArray(),[2,1,-3]);
    assert.deepEqual(frame.scale.toArray(),[1.4,1.4,1.4]);
    assert.ok(Math.abs(frame.quaternion.dot(orientation)) > .999999);
    assert.deepEqual(rig.position.toArray(),[1,0,2]);
    assert.ok(panel.grip.moved && demo.paused);
    assert.deepEqual(workshop.poses,savedWorkshopPoses);
    assert.deepEqual(view.layout,savedLayout);
    saves.get(1).data.panels[0].pop();
    delete saves.get(1).data.workshopPanelPoses;
    delete saves.get(1).data.workshop;
    workshop.poses = otherWorkshopPoses;
    await after.run('resume',1);
    assert.deepEqual(frame.quaternion.toArray(),[0,0,0,1]);
    assert.deepEqual(workshop.poses,otherWorkshopPoses);
    assert.deepEqual(view.layout,{});
    await after.run('resume',55);
    assert.match(after.message,/ya no está disponible/i);
  } finally { f.close(); }
});
