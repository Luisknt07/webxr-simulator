import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const T = require('three');
const {SpatialPanelGrip} = require('../../packages/render-three/src/SpatialPanelGrip.cjs');

function panel() {
  const owner = new T.Group(), frame = new T.Group(), front = new T.Group(), back = new T.Group();
  owner.position.set(3, 1.5, -2);
  owner.rotation.y = .37;
  owner.scale.set(2.08, 1.17, .018);
  owner.add(frame);
  frame.add(front, back);
  front.position.z = .516;
  back.position.z = -.516;
  back.rotation.y = Math.PI;
  return {owner, frame, front, back, grip:new SpatialPanelGrip(frame)};
}

function pointOn(face, x, y) {
  face.updateWorldMatrix(true, false);
  return face.localToWorld(new T.Vector3(x, y, 0));
}

function pointer(face, point, desktop) {
  const controller = new T.Group(), normal = face.getWorldDirection(new T.Vector3());
  controller.position.copy(point).add(normal);
  controller.quaternion.setFromUnitVectors(new T.Vector3(0, 0, -1), normal.negate());
  controller.userData.isDesktop = desktop;
  return controller;
}

test('either side and every corner resize around the opposite corner in world space', () => {
  for (const desktop of [true, false]) {
    for (const side of ['front', 'back']) {
      for (const [x, y] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const p = panel(), face = p[side], start = pointOn(face, x * .49, y * .49);
        const anchor = pointOn(face, -x * .49, -y * .49), controller = pointer(face, start, desktop);
        const hit = {object:face, uv:{x:x > 0 ? .98 : .02, y:y > 0 ? .98 : .02}, point:start};
        assert.ok(p.grip.begin(hit, controller, p.back));
        controller.position.addScaledVector(start.clone().sub(anchor), .4);
        p.grip.end(controller);
        assert.ok(Math.abs(p.frame.scale.x - 1.4) < 1e-6);
        assert.ok(anchor.distanceTo(pointOn(face, -x * .49, -y * .49)) < 1e-6);
        assert.deepEqual(p.owner.position.toArray(), [3, 1.5, -2]);
        assert.deepEqual(p.owner.scale.toArray(), [2.08, 1.17, .018]);
      }
    }
  }
});

test('direct fingertip drag remains captured by one hand and never catches button presses', () => {
  const {grip, frame, front, back} = panel(), hand = new T.Group(), rig = new T.Group();
  const start = pointOn(front, 0, .45), hit = {object:front, point:start, uv:{x:.5, y:.95}};
  rig.position.set(-1, 0, 2);
  rig.add(hand);
  rig.updateWorldMatrix(true, true);
  const tip = rig.worldToLocal(start.clone());
  hand.userData.xrHandContact = {indexTip:tip, pokeValid:true};
  const input = {controller:hand, userData:{xrDirectTouch:true}};
  assert.equal(grip.begin({...hit, uv:{x:.5, y:.5}}, input, back), false);
  assert.ok(grip.begin(hit, input, back));
  grip.end({});
  assert.ok(grip.gesture);
  const before = frame.getWorldPosition(new T.Vector3());
  const delta = new T.Vector3(.16, .23, -.3);
  tip.add(delta);
  grip.update();
  assert.ok(frame.getWorldPosition(new T.Vector3()).distanceTo(before.add(delta)) < 1e-6);
  tip.y += 3;
  grip.end(input, true);
  assert.ok(frame.getWorldPosition(new T.Vector3()).distanceTo(before) < 1e-6);
  assert.equal(grip.gesture, null);
});
