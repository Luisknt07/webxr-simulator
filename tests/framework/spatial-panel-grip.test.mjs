import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const T = require('three');
const {SpatialPanelGrip} = require('../../packages/render-three/src/SpatialPanelGrip.cjs');
const bindDesktop = require('../../packages/render-three/src/DesktopPanelPointer.cjs');

test('desktop begins on press, captures a locked drag, and leaves panel buttons clickable', () => {
  const handlers = new Map(), doc = {defaultView:{
    addEventListener:(name,fn)=>handlers.set(name,fn), removeEventListener:name=>handlers.delete(name)
  }};
  const canvas = {ownerDocument:doc, getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const camera = new T.PerspectiveCamera(50,4/3,.01,100);
  const root = new T.Group(), frame = new T.Group();
  const face = new T.Mesh(new T.PlaneBufferGeometry(.98,.98),new T.MeshBasicMaterial());
  root.add(frame); frame.add(face); root.position.z = -2;
  const grip = new SpatialPanelGrip(frame);
  const dispose = bindDesktop({camera,renderer:{domElement:canvas}},[{frame,grip,planes:[face],active:true}],()=>true);
  const send = (type,fields={}) => {
    let consumed = false;
    handlers.get(type)({type,target:canvas,button:0,pointerId:1,cancelable:true,clientX:400,clientY:300,
      movementX:0,movementY:0,preventDefault(){consumed=true;},stopImmediatePropagation(){},...fields});
    return consumed;
  };
  try {
    doc.pointerLockElement = canvas;
    assert.equal(send('pointerdown'),false);
    camera.position.y = .45;
    assert.ok(send('pointerdown'));
    assert.ok(grip.gesture);
    assert.ok(send('pointermove',{movementX:60}));
    assert.ok(frame.position.x > .1);
    assert.ok(send('pointerup'));
    assert.equal(grip.gesture,null);
    doc.pointerLockElement = null;
    root.updateWorldMatrix(true,true);
    const corner = face.localToWorld(new T.Vector3(.47,.47,0)).project(camera);
    const cursor = {clientX:(corner.x+1)*400,clientY:(1-corner.y)*300};
    assert.ok(send('pointerdown',cursor));
    send('pointermove',{clientX:cursor.clientX+50,clientY:cursor.clientY-50});
    assert.ok(frame.scale.x > 1);
    send('pointercancel');
    assert.equal(grip.gesture,null);
  } finally {dispose(); face.geometry.dispose(); face.material.dispose();}
  assert.equal(handlers.size,0);
});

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
