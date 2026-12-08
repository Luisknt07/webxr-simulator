import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fixture from '../support/public-demo-fixture.cjs';
import StationProgress from '../../modules/logistica-industrial/runtime/StationProgress.js';

const {Group} = createRequire(import.meta.url)('three');

test('reopening a saved shift restores purchases, units, panel placement and the operator together', async () => {
  const f = fixture({manual:true});
  try {
    const simulation = f.runtime, frame = new Group(), rig = new Group();
    const demo = {paused:true, setPaused(value) { this.paused = value; }};
    const panel = {owner:{userData:{editorId:'packing'}}, frame, grip:{}};
    const monitors = {ctx:{cameraRig:rig,demo},simulation,extension:{operations:f.operations},
      entries:new Map([['packing',panel]]), invalidate() {}};
    const saves = new Map();
    const storage = async (key, value) => {
      if (value) saves.set(key,structuredClone(value));
      return structuredClone(saves.get(key));
    };
    const open = () => monitors.progress = new StationProgress(monitors,storage);
    const before = open();
    simulation.packingChallenge.orderSupply('PACK-SENSOR',3);
    frame.position.set(2,1,-3);
    frame.scale.setScalar(1.4);
    frame.rotation.set(.1,.42,-.17);
    const orientation = frame.quaternion.clone();
    rig.position.set(1,0,2);
    await before.run('save');
    assert.match(before.message,/guardado/);
    simulation.packingChallenge.orderSupply('PACK-SENSOR',2);
    frame.position.set(0,0,0);
    rig.position.set(0,0,0);
    frame.scale.setScalar(1);
    frame.rotation.set(0,0,0);
    demo.paused = false;
    const after = open();
    await after.run('status');
    assert.ok(after.hasSave);
    await after.run('resume');
    assert.match(after.message,/reanudada/);
    assert.deepEqual(simulation.packingChallenge.supplyStatus().stock['PACK-SENSOR'],{ordered:3,available:3,pending:0});
    assert.deepEqual(frame.position.toArray(),[2,1,-3]);
    assert.deepEqual(frame.scale.toArray(),[1.4,1.4,1.4]);
    assert.ok(Math.abs(frame.quaternion.dot(orientation)) > .999999);
    assert.deepEqual(rig.position.toArray(),[1,0,2]);
    assert.ok(panel.grip.moved && demo.paused);
    saves.get(after.scope()).panels[0].pop();
    await after.run('resume');
    assert.deepEqual(frame.quaternion.toArray(),[0,0,0,1]);
  } finally { f.close(); }
});
