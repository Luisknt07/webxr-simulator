import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const T = require('three');
const {SpatialPanelGrip, SpatialPanelFrame} = require('../../packages/render-three/src/SpatialPanelGrip.cjs');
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
    assert.ok(send('pointermove',{movementX:60,movementY:-35}));
    assert.ok(frame.position.x > .1 && frame.position.y > .06);
    assert.ok(send('wheel',{deltaY:200,deltaMode:0}));
    assert.ok(Math.abs(frame.position.z + .4) < 1e-6);
    assert.ok(send('wheel',{deltaY:-200,deltaMode:0}));
    assert.ok(Math.abs(frame.position.z) < 1e-6);
    assert.ok(send('pointerup'));
    assert.equal(grip.gesture,null);
    assert.equal(send('wheel',{deltaY:100}),false);
    doc.pointerLockElement = null;
    const project = (x,y) => {
      root.updateWorldMatrix(true,true);
      const p = face.localToWorld(new T.Vector3(x,y,0)).project(camera);
      return {clientX:(p.x+1)*400,clientY:(1-p.y)*300};
    };
    const cursor = project(.47,.47);
    assert.ok(send('pointerdown',cursor));
    send('pointermove',{clientX:cursor.clientX+50,clientY:cursor.clientY-50});
    assert.ok(frame.scale.x > 1);
    send('pointercancel');
    assert.equal(grip.gesture,null);
    const rotate = project(.09,.45);
    assert.ok(send('pointerdown',rotate));
    const destination = {clientX:rotate.clientX+75,clientY:rotate.clientY+45};
    send('pointermove',destination);
    assert.ok(Math.abs(frame.quaternion.y) > .03);
    assert.ok(Math.abs(frame.quaternion.x) < 1e-6 && Math.abs(frame.quaternion.z) < 1e-6);
    const dragged = frame.quaternion.clone();
    assert.ok(send('wheel',{deltaY:100}));
    assert.ok(Math.abs(frame.quaternion.dot(dragged)) > .999999);
    send('pointerup',destination);
    assert.equal(send('pointerdown',project(0,0)),false);
  } finally {dispose(); face.geometry.dispose(); face.material.dispose();}
  assert.equal(handlers.size,0);
});

test('the locked sketch tip and the ink use identical coalesced mouse movement',()=>{
  const handlers=new Map(),doc={defaultView:{addEventListener:(k,v)=>handlers.set(k,v),removeEventListener:k=>handlers.delete(k)}};
  const canvas=doc.pointerLockElement={ownerDocument:doc,getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const camera=new T.PerspectiveCamera(50,4/3,.01,10);
  const face=new T.Mesh(new T.PlaneBufferGeometry(6,6),new T.MeshBasicMaterial());
  face.position.z=-2;
  const hits=[];
  let tip;
  const dispose=bindDesktop({camera,renderer:{domElement:canvas}},[{planes:[face],active:true}],()=>true,{
    whenLocked:true,sample:(_,pos)=>{tip=pos?.clone();},
    stroke:()=>({move:hit=>hits.push(hit.point.clone().project(camera)),end(){}})
  });
  const send=(type,props={})=>handlers.get(type)({type,button:0,pointerId:1,target:canvas,stopImmediatePropagation(){},...props});
  const step=(movementX,movementY)=>({type:'pointermove',movementX,movementY});
  try{
    send('pointerdown');
    send('pointermove',{...step(80,30),getCoalescedEvents:()=>[step(40,15),step(40,15)]});
    assert.equal(hits.length,2);
    assert(Math.abs(hits[1].x-.2)<1e-6 && Math.abs(hits[1].y+.1)<1e-6);
    assert(Math.hypot(hits[1].x-tip.x,hits[1].y-tip.y)<1e-6);
    send('pointermove',{...step(-80,-30),getCoalescedEvents:()=>[step(0,0),step(0,0)]});
    assert.equal(hits.length,3);
    assert(tip.length()<1e-6);
    send('pointerup');
    assert.equal(tip,undefined);
  }finally{dispose();face.geometry.dispose();face.material.dispose();}
});

test('overlapping panel systems route a press to the nearest visible surface', () => {
  const win = new EventTarget(), doc = {defaultView:win};
  const canvas = {ownerDocument:doc, getBoundingClientRect:()=>({left:0,top:0,width:800,height:600})};
  const ctx = {camera:new T.PerspectiveCamera(50,4/3,.01,100),renderer:{domElement:canvas}};
  const surface = depth => {
    const owner = new T.Group(), face = new T.Mesh(new T.PlaneBufferGeometry(1,1),new T.MeshBasicMaterial());
    owner.position.z = depth;
    owner.add(face);
    return {owner,planes:[face],active:true};
  };
  const receiving = surface(-2), presentation = surface(-3), clicks = [];
  const bind = (entry, name) => bindDesktop(ctx, new Map([[name,entry]]), ()=>true, {
    whenLocked:true, at:()=>entry.button !== false && name, activate:()=>clicks.push(name)
  });
  const disposePresentation = bind(presentation,'presentation');
  const disposeReceiving = bind(receiving,'receiving');
  const send = (type, pointerType) => {
    const event = Object.assign(new Event(type,{cancelable:true}), {button:0,pointerId:1,pointerType,clientX:400,clientY:300});
    Object.defineProperty(event,'target',{value:canvas});
    return !win.dispatchEvent(event);
  };
  const click = pointerType => {send('pointerdown',pointerType); send('pointerup',pointerType);};
  try {
    doc.pointerLockElement = canvas;
    click('mouse');
    assert.deepEqual(clicks,['receiving']);
    doc.pointerLockElement = null;
    click('touch');
    assert.deepEqual(clicks,['receiving','receiving']);
    receiving.button = false;
    click('mouse');
    assert.equal(clicks.length,2, 'A surface without a button at the pointer still covers the screen behind it.');
    receiving.button = true;
    send('pointerdown','mouse');
    presentation.owner.position.z = -1;
    send('pointerup','mouse');
    assert.equal(clicks.length,2, 'Release cannot activate a different or newly covered screen.');
    click('mouse');
    assert.equal(clicks.at(-1),'presentation');
    presentation.owner.visible = false;
    click('mouse');
    assert.equal(clicks.at(-1),'receiving');
    presentation.owner.visible = true;
    disposePresentation();
    click('mouse');
    assert.equal(clicks.at(-1),'receiving');
  } finally { disposeReceiving(); disposePresentation(); }
});

function panel() {
  const owner = new T.Group(), frame = new SpatialPanelFrame(), front = new T.Group(), back = new T.Group();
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
        const p = panel(), face = p[side];
        p.frame.rotation.set(.27,-.19,.12);
        const start = pointOn(face, x * .49, y * .49);
        const anchor = pointOn(face, -x * .49, -y * .49), controller = pointer(face, start, desktop);
        const hit = {object:face, uv:{x:x > 0 ? .98 : .02, y:y > 0 ? .98 : .02}, point:start};
        assert.ok(p.grip.begin(hit, controller));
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
  const {grip, frame, front} = panel(), hand = new T.Group(), rig = new T.Group();
  const start = pointOn(front, 0, .45), hit = {object:front, point:start, uv:{x:.5, y:.95}};
  rig.position.set(-1, 0, 2);
  rig.add(hand);
  rig.updateWorldMatrix(true, true);
  const tip = rig.worldToLocal(start.clone());
  hand.userData.xrHandContact = {indexTip:tip, pokeValid:true};
  const input = {controller:hand, userData:{xrDirectTouch:true}};
  assert.equal(grip.begin({...hit, uv:{x:.5, y:.5}}, input), false);
  assert.ok(grip.begin(hit, input));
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

test('direct rotation locks to one axis until release and can be aligned again', () => {
  for (const side of ['front','back']) {
    const p = panel(), face = p[side], hand = new T.Group(), rig = new T.Group();
    rig.add(hand);
    const start = pointOn(face,.09,.45), tip = start.clone();
    hand.userData.xrHandContact = {indexTip:tip,pokeValid:true};
    const input = {controller:hand,userData:{xrDirectTouch:true}};
    const begin = () => p.grip.begin({object:face,point:tip.clone(),uv:{x:.59,y:.95}},input,rig);
    const center = p.frame.getWorldPosition(new T.Vector3());
    assert.ok(begin());
    tip.x += .001;
    hand.rotation.z = .7;
    p.grip.update();
    assert.ok(Math.abs(p.frame.quaternion.w) > .999999);
    tip.x += .24;
    p.grip.update();
    const yaw = p.frame.quaternion.clone();
    assert.ok(Math.abs(yaw.y) > .02 && Math.abs(yaw.x) < 1e-6 && Math.abs(yaw.z) < 1e-6);
    tip.y += .5;
    p.grip.end(input);
    assert.ok(Math.abs(p.frame.quaternion.dot(yaw)) > .999999);
    tip.copy(pointOn(face,.09,.45));
    assert.ok(begin());
    tip.y += 15;
    p.grip.end(input);
    const angles = new T.Euler().setFromQuaternion(p.frame.quaternion,'YXZ');
    assert.ok(Math.abs(Math.abs(angles.x)-Math.PI/3) < 1e-6 && Math.abs(angles.z) < 1e-6);
    p.grip.align();
    assert.ok(Math.abs(p.frame.quaternion.w) > .999999);
    assert.ok(p.frame.getWorldPosition(new T.Vector3()).distanceTo(center) < 1e-6);
    const width = pointOn(face,.5,0).sub(pointOn(face,-.5,0));
    const height = pointOn(face,0,.5).sub(pointOn(face,0,-.5));
    assert.ok(Math.abs(width.length()-2.08) < 1e-6 && Math.abs(height.length()-1.17) < 1e-6);
    assert.ok(Math.abs(width.dot(height)) < 1e-6);
  }
});

test('controller roll alone leaves a mounted panel level, moving the ray turns it', () => {
  const p = panel(), start = pointOn(p.front,.09,.45);
  const controller = pointer(p.front,start,false);
  const wrist = new T.Group();
  controller.userData.gripObject = wrist;
  assert.ok(p.grip.begin({object:p.front,point:start,uv:{x:.59,y:.95}},controller));
  wrist.rotation.z = .62;
  p.grip.update();
  assert.ok(Math.abs(p.frame.quaternion.w) > .999999);
  controller.position.x += .3;
  p.grip.end(controller);
  assert.ok(Math.abs(p.frame.quaternion.y) > .02 && Math.abs(p.frame.quaternion.z) < 1e-6);
});

test('Sketch can look with right drag, Alt or navigation mode without starting a stroke and releases pointer capture',()=>{
  const handlers=new Map(),doc={defaultView:{addEventListener:(k,v)=>handlers.set(k,v),removeEventListener:k=>handlers.delete(k)}};
  const canvas={ownerDocument:doc,getBoundingClientRect:()=>({left:0,top:0,width:800,height:600}),
    setPointerCapture(id){this.captured=id;},hasPointerCapture(id){return this.captured===id;},releasePointerCapture(){this.captured=null;}};
  const moves=[];
  let active=true,exploring=false;
  const dispose=bindDesktop({camera:new T.PerspectiveCamera(),renderer:{domElement:canvas}},[],()=>true,{
    primaryLook:()=>exploring,canLook:()=>active,look:(x,y)=>moves.push([x,y]),space:()=>assert.fail('unexpected paint')
  });
  const send=(type,props={})=>handlers.get(type)({type,button:0,pointerId:1,clientX:250,clientY:100,target:canvas,stopImmediatePropagation(){},...props});
  try{
    for(const props of [{button:2},{altKey:true}]){
      send('pointerdown',props);
      assert.equal(canvas.captured,1);
      send('pointermove',{clientX:310,clientY:70});
      send('pointerup',props);
      assert.equal(canvas.captured,null);
    }
    exploring=true;
    send('pointerdown');send('pointermove',{clientX:258,clientY:117});send('pointerup');
    assert.equal(canvas.captured,null);
    active=false;send('pointerdown',{button:2});
    assert.equal(canvas.captured,null);
    assert.deepEqual(moves,[[60,-30],[60,-30],[8,17]]);
  }finally{dispose();}
});
