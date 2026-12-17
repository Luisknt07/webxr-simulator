import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import fs from 'node:fs';
const require=createRequire(import.meta.url),THREE=require('three');
const source=file=>fs.readFileSync(file,'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
const Events=new Function(source('packages/render-three/src/EventDispatcher.js').replace('default class EventDispatcher','return class EventDispatcher'))();
const Ray=new Function('THREE','EventDispatcher',source('packages/render-three/src/RayControl.js').replace('default class RayControl','return class RayControl'))(THREE,Events);
const Teleport=new Function('THREE',source('packages/render-three/src/Teleport.js').replace('default class Teleport','return class Teleport'))(THREE);
const {createXRGrip,updateXRGrip,disposeXRGrip}=require('../support/load-xr-grip.js')(THREE);
const {RoomWorkshop}=require('../support/load-room-presence.cjs');
const behaviorSchema=require('../../modules/logistica-industrial/contracts/behaviors.js');
const vec=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);

test('whole-hand grip uses measured wrist and curled finger joints, tolerates an occluded thumb and cancels a missing wrist',()=>{
 const scene=new THREE.Scene(),controller=new THREE.Group();scene.add(controller);const renderer={xr:{getReferenceSpace:()=>({})}},grip=createXRGrip(renderer,controller,0);scene.add(grip);
 const names=['wrist','thumb-tip','index-finger-tip','index-finger-phalanx-proximal','middle-finger-phalanx-proximal','pinky-finger-phalanx-proximal','middle-finger-tip','ring-finger-tip','pinky-finger-tip'],hand=new Map(names.map(name=>[name,{name}])),source={hand,handedness:'right'};
 const frame=(closed,{thumb=true,wrist=true}={})=>({getJointPose:joint=>{if(joint.name==='thumb-tip'&&!thumb||joint.name==='wrist'&&!wrist)return null;const proximal=joint.name.includes('proximal'),tip=joint.name.includes('tip'),z=joint.name==='wrist'?0:proximal?-.06:tip?(closed?-.04:-.18):0,x=joint.name==='thumb-tip'?.06:0;return{radius:.007,transform:{matrix:new THREE.Matrix4().makeTranslation(x,1.2,z).toArray()}};}});
 try{updateXRGrip(renderer,controller,source,frame(false));assert.equal(controller.userData.xrHandContact.grasping,false);updateXRGrip(renderer,controller,source,frame(true,{thumb:false}));const contact=controller.userData.xrHandContact;assert(contact.valid&&contact.grasping&&grip.visible);assert.equal(contact.pinching,false);assert(contact.graspMatrix.every(Number.isFinite));updateXRGrip(renderer,controller,source,frame(true,{thumb:false,wrist:false}));assert.equal(controller.userData.xrHandContact.valid,false);assert.equal(controller.userData.xrHandContact.grasping,false);assert.equal(grip.visible,false);updateXRGrip(renderer,controller,source,frame(false));assert.equal(controller.userData.xrHandContact.grasping,false);}finally{disposeXRGrip(controller);}
});

test('measured tool grip stays in the palm during a pinch and resets on controller takeover',()=>{
 for(const side of [-1,1]){
  const rig=new THREE.Group(),controller=new THREE.Group(),renderer={xr:{getReferenceSpace:()=>({})}};
  const grip=createXRGrip(renderer,controller,0);rig.add(controller,grip);rig.position.set(4,.9,-2);rig.rotation.set(.1,.7,-.4);
  const joints={'wrist':[0,0,0],'index-finger-phalanx-proximal':[0,.03,-.08],'middle-finger-phalanx-proximal':[0,0,-.08],
   'pinky-finger-phalanx-proximal':[0,-.03,-.08],'index-finger-tip':[0,.02,-.11],'thumb-tip':[0,.02,-.06]};
  const source={handedness:side===1?'right':'left',hand:new Map(Object.keys(joints).map(key=>[key,key]))};
  const frame={getJointPose:key=>({transform:{matrix:new THREE.Matrix4().makeTranslation(...joints[key]).toArray()}})};
  try{
   updateXRGrip(renderer,controller,source,frame);rig.updateMatrixWorld(true);
   const pose=grip.xrToolFrame.matrixWorld.clone(),start=grip.position.clone();
   assert(grip.xrToolFrame.getWorldPosition(vec()).distanceTo(rig.localToWorld(vec(-side*.0248,0,-.04)))<1e-6);
   joints['thumb-tip']=[0,.02,-.11];updateXRGrip(renderer,controller,source,frame);
   assert(controller.userData.xrHandContact.pinching);assert(grip.position.distanceTo(start)>.02);
   pose.elements.forEach((n,i)=>assert(Math.abs(n-grip.xrToolFrame.matrixWorld.elements[i])<1e-6));
   updateXRGrip(renderer,controller,{handedness:source.handedness,gripSpace:{}},{getPose:()=>frame.getJointPose('wrist')});
   assert(grip.xrToolFrame.matrix.equals(new THREE.Matrix4()));
  }finally{disposeXRGrip(controller);}
 }
});

function tracked(ctx,ray,parent,name='right'){
 const controller=new THREE.Group();parent.add(controller);
 const hand=new Map(['wrist','thumb-tip','index-finger-tip','index-finger-phalanx-distal'].map(name=>[name,{}]));
 const inputSource={handedness:name,targetRayMode:'tracked-pointer',hand},poses=new Map();
 ctx.renderer.xr.getReferenceSpace=()=>({});
 const grip=createXRGrip(ctx.renderer,controller,0);parent.add(grip);
 const data=ray.addController(controller,inputSource);data.grip=grip;
 controller.addEventListener('selectstart',()=>ray.onSelectStart({target:controller}));controller.addEventListener('selectend',()=>ray.onSelectEnd({target:controller}));
 const place=(tip,normal=vec(0,0,1),{thumb=true,distal=true,pinch=false}={})=>{
  parent.updateWorldMatrix(true,false);const local=p=>parent.worldToLocal(p.clone());
  const points={'index-finger-tip':tip,'index-finger-phalanx-distal':tip.clone().addScaledVector(normal,.026),wrist:tip.clone().addScaledVector(normal,.12),'thumb-tip':tip.clone().add(vec(pinch?.015:.07,0,0))};
  poses.clear();for(const [name,joint]of hand){if(name==='thumb-tip'&&!thumb||name==='index-finger-phalanx-distal'&&!distal)continue;const p=local(points[name]);poses.set(joint,{radius:.007,transform:{matrix:new THREE.Matrix4().makeTranslation(p.x,p.y,p.z).toArray()}});}
  updateXRGrip(ctx.renderer,controller,inputSource,{getJointPose:joint=>poses.get(joint)});ctx.scene.updateMatrixWorld(true);
 };
 return{controller,inputSource,data,grip,place,dispose(){ray.removeController(controller);disposeXRGrip(controller);}};
}

test('gesture detection and the rendered hand share one measured pose per joint per frame',()=>{
 const scene=new THREE.Scene(),controller=new THREE.Group();scene.add(controller);
 const renderer={xr:{getReferenceSpace:()=>({})}},grip=createXRGrip(renderer,controller,0);scene.add(grip);
 const names=['wrist','thumb-tip','index-finger-tip','middle-finger-phalanx-proximal','middle-finger-tip','ring-finger-tip'];
 const hand=new Map(names.map(name=>[name,{name}])),counts=new Map();
 const frame={getJointPose(joint){counts.set(joint,(counts.get(joint)||0)+1);return{radius:.007,transform:{matrix:new THREE.Matrix4().toArray()}};}};
 try{
  updateXRGrip(renderer,controller,{hand,handedness:'left'},frame);
  assert.equal(counts.size,names.length);
  assert.ok([...counts.values()].every(value=>value===1));
 }finally{disposeXRGrip(controller);}
});
function fixture(){
 const scene=new THREE.Scene(),rig=new THREE.Group();scene.add(rig);rig.position.set(2,.2,1);rig.rotation.y=.42;
 const session=new THREE.EventDispatcher();session.visibilityState='visible';
 const ctx={scene,cameraRig:rig,vrMode:true,renderer:{xr:{getSession:()=>session}},editor:{active:false}};
 const ray=ctx.raycontrol=new Ray(ctx),hand=tracked(ctx,ray,rig);
 const plane=new THREE.Mesh(new THREE.PlaneBufferGeometry(.5,.4),new THREE.MeshBasicMaterial());plane.position.set(0,1.2,-.5);rig.add(plane);
 const events={down:0,up:0,cancel:0,hits:[]};
 const state={controller:'both',handTouchable:true,captureSelect:true,consumeSelect:true,colliderMesh:plane,onSelectStart:(hit,token)=>{events.down++;events.hits.push(hit);assert(token.userData.xrDirectTouch);},onSelectEnd:()=>events.up++,onSelectCancel:()=>events.cancel++};
 ray.addState('panel',state,true);
 const step=()=>{scene.updateMatrixWorld(true);ray.execute(ctx,.016,0);};
 const place=(gap,options={})=>{scene.updateMatrixWorld(true);const normal=vec(0,0,1).transformDirection(plane.matrixWorld),point=plane.localToWorld(vec(0,0,gap));hand.place(point,normal,options);step();};
 return{ctx,scene,rig,session,ray,hand,plane,state,events,place,step,dispose(){hand.dispose();ray.dispose();}};
}

test('measured index presses exact mesh/UV without a target ray, debounces jitter and never synthesizes a pinch',()=>{
 const f=fixture();try{
  f.hand.controller.visible=false;f.place(.12);f.place(.03);assert.equal(f.events.down,0);f.place(.006);
  assert.equal(f.events.down,1);assert(Math.abs(f.events.hits[0].uv.x-.5)<1e-5);assert.equal(f.hand.data.active,false);
  for(const gap of [.005,.008,.002,.007])f.place(gap);assert.equal(f.events.down,1);
  f.place(.006,{thumb:false});assert.equal(f.events.cancel,0,'Index contact remains valid when only the thumb is occluded.');
  f.place(.03);assert.equal(f.events.up,1);f.place(.006);assert.equal(f.events.down,1,'A short withdrawal must not retrigger.');
  f.place(.12);f.place(.006);assert.equal(f.events.down,2);
  f.place(.006,{distal:false});assert.equal(f.events.cancel,1);assert(!f.hand.controller.userData.xrTouchActive);
  f.place(.006);assert.equal(f.events.down,2,'Resting on a cap after tracking recovers must not actuate.');
 }finally{f.dispose();}
});

test('contact cancels on menus, obstruction, session blur and state removal; native pinch cannot click through it',()=>{
 const f=fixture();try{
  f.place(.12);f.place(.006);f.hand.controller.visible=true;
  f.ray.onSelectStart({target:f.hand.controller});assert.equal(f.hand.data.active,false);
  f.session.visibilityState='visible-blurred';f.session.dispatchEvent({type:'visibilitychange'});assert.equal(f.events.cancel,1);
  f.session.visibilityState='visible';f.place(.006);assert.equal(f.events.down,1);f.place(.12);f.place(.006);assert.equal(f.events.down,2);
  f.ctx.publicDialogOpen=true;f.step();assert.equal(f.events.cancel,2);f.ctx.publicDialogOpen=false;
  f.ctx.collisionWorld={rayBlocked:()=>true};f.place(.12);f.place(.006);assert.equal(f.events.down,2);
  delete f.ctx.collisionWorld;f.place(.12);f.place(.006);assert.equal(f.events.down,3);
  f.ray.deactivateState('panel');assert.equal(f.events.cancel,3);assert.equal(f.hand.data.handTouch.entry,null);
  f.ray.activateState('panel');f.place(.12);f.place(.006);assert.equal(f.events.down,4);
  f.session.dispatchEvent({type:'end'});assert.equal(f.events.cancel,4,'Session end cancels immediately even when visibility has not changed.');
  f.ctx.renderer.xr.getSession=()=>null;f.place(.006);assert.equal(f.events.down,4);assert(!f.hand.controller.userData.xrTouchActive);
 }finally{f.dispose();}
 assert.equal((f.session._listeners.squeezestart||[]).length,0);
});

async function workshopFixture() {
 const f = fixture();
 f.ray.deactivateState('panel');
 f.rig.remove(f.plane);
 f.rig.position.set(0,0,0);
 f.rig.quaternion.set(0,0,0,1);
 const camera = f.ctx.camera = new THREE.PerspectiveCamera();
 camera.position.set(0,1.65,-1);
 f.rig.add(camera);
 f.ctx.renderer.xr.getCamera = () => camera;
 const root = new THREE.Group();
 f.scene.add(root);
 const w = new RoomWorkshop({ctx:f.ctx,client:{user:{id:'guest'}},editor:{root,currentProject:{id:'demo'},roomId:'hall'},message(){}}, {
  document:{createElement:()=>({getContext:()=>null})},storage:null
 });
 await w.prepareStation({position:[0,1.6,-3],quaternion:[0,0,0,1]});
 w.tick();
 f.scene.updateMatrixWorld(true);
 return {...f,w,step(){f.step();w.tick();},dispose(){w.dispose();f.dispose();}};
}

test('a trigger and a hand pinch operate the workshop bars and resize the workshop panels in VR',async()=>{
 const f = await workshopFixture();
 const left = new THREE.Group();
 f.rig.add(left);
 const controllerData = f.ray.addController(left,{handedness:'left',targetRayMode:'tracked-pointer'});
 try {
  const {editor}=f.w.studio;
  const owners=['website','presentation'].map((startMode,index)=>{
   const owner=new THREE.Group(), config=behaviorSchema.defaultBehavior('workshopBrowser');
   Object.assign(config,{startMode,startUrl:'https://example.test/',showAddress:startMode==='website'});
   Object.assign(owner.userData,{editorId:'custom-'+startMode,editorDescriptor:{type:'workshopSurface'},editorBehaviors:[config]});
   owner.position.set(index===0?-5:5,1.6,-3);
   editor.root.add(owner);
   return owner;
  });
  editor.document={getObjects:()=>owners,getBehaviors:object=>behaviorSchema.normalizeBehaviors(object.userData.editorBehaviors)};
  f.w.tick();
  assert.equal(f.w.projectSurfaces.size,2);

  for (const {item,node,frame,grip,bar,resizeMarks} of f.w.view.nodes.values()) {
   const data = item.kind === 'board' || item.type === 'presentation' ? controllerData : f.hand.data;
   const controller = data.controller;
   const step = () => {
    if (data.inputSource.hand) f.hand.place(controller.getWorldPosition(vec()),vec(0,0,1),{pinch:true});
    f.step();
   };
   const aim = target => {
    controller.position.copy(frame.getWorldPosition(vec())).add(vec(-.18,0,2));
    controller.position.y = 1.25;
    controller.quaternion.setFromUnitVectors(vec(0,0,-1),target.clone().sub(controller.position).normalize());
    step();
    assert(data.currentIntersection?.state === f.w.controlsState,`${item.kind} control must be under the ray`);
   };
   const toolbar = action => {
    const plane = bar.planes[0], {spatialPanelControls:controls} = plane.userData;
    const index = controls.findIndex(control => control.id === action);
    assert(index >= 0);
    plane.updateWorldMatrix(true,false);
    plane.geometry.computeBoundingBox();
    const {min,max} = plane.geometry.boundingBox;
    return plane.localToWorld(vec(min.x + (max.x-min.x)*(index+.5)/controls.length,0,0));
   };
   const press = kind => {
    f.ray.onSelectStart({target:controller});
    if (kind) assert.equal(grip.gesture?.grip.kind,kind);
   };
   const release = () => {
    f.ray.onSelectEnd({target:controller});
    assert(!grip.gesture,'Releasing the original input ends the drag');
   };
   const shift = (x,y,z=0) => {controller.position.add(vec(x,y,z));step();};
   const click = action => {aim(toolbar(action));press();release();};

   const controlCount=item.kind==='browser'?6:5;
   assert.equal(bar.planes[0].userData.spatialPanelControls.length,controlCount);

   const initial = frame.position.clone();
   aim(toolbar('move'));
   assert(bar.hints[0].visible,'An aimed icon needs its label.');
   press('move');
   shift(.18,.12,.1);
   release();
   assert(frame.position.distanceTo(initial) > .15);

   aim(toolbar('rotate'));
   press('rotate');
   shift(.27,0);
   const turned = frame.quaternion.clone();
   assert(Math.abs(turned.y) > .02 && Math.abs(turned.x) < 1e-6 && Math.abs(turned.z) < 1e-6);
   shift(0,.3);
   release();
   assert(1-Math.abs(frame.quaternion.dot(turned)) < 1e-8);
   aim(toolbar('align'));
   press();
   release();
   assert(Math.abs(frame.quaternion.w) > .999999);

   const face = resizeMarks.parent, {max} = face.geometry.boundingBox;
   face.updateWorldMatrix(true,false);
   aim(face.localToWorld(vec(max.x-.2,max.y-.2,0)));
   assert.equal(resizeMarks.material.opacity,1);
   press('resize');
   shift(.22,.14);
   release();
   assert(frame.scale.x > 1.05);

   if (item.kind==='browser') {
    const size=frame.scale.x, target=toolbar('resize');
    const outward=target.clone().sub(frame.getWorldPosition(vec())).setZ(0).normalize().multiplyScalar(.24);
    aim(target);
    press('resize');
    shift(outward.x,outward.y);
    release();
    assert(frame.scale.x>size+.04,'A visible toolbar grip scales the monitor outside the player');
    assert.equal(frame.scale.x,frame.scale.y);
   }

   const layout = f.w.view.capturePanelLayout()[item.id];
   aim(toolbar('minimize'));
   press();
   release();
   assert.equal(bar.mode,'minimized');
   assert(!face.visible && bar.planes[0].parent === frame);
   click('restore');
   assert(face.visible);
   assert.equal(bar.planes[0].userData.spatialPanelControls.length,controlCount);
   click('close');
   assert.equal(bar.mode,'closed');
   assert(!face.visible && bar.planes[0].parent === node);
   click('restore');
   assert.equal(bar.mode,'open');
   assert(face.visible);
   assert.deepEqual(f.w.view.capturePanelLayout()[item.id],layout);
   assert.equal(bar.planes[0].userData.spatialPanelControls.length,controlCount);
  }
 } finally {f.dispose();}
});

test('the address keyboard uses the headset pose and accepts both an index tap and a controller trigger',async()=>{
 const f=await workshopFixture();
 const controller=new THREE.Group();
 f.rig.add(controller);
 const trigger=f.ray.addController(controller,{handedness:'left',targetRayMode:'tracked-pointer'});
 try {
  const headset=new THREE.PerspectiveCamera();
  headset.position.set(.3,1.22,-.8);
  headset.rotation.set(-.28,.55,0,'YXZ');
  f.rig.add(headset);
  f.ctx.renderer.xr.isPresenting=true;
  f.ctx.renderer.xr.getCamera=()=>headset;
  f.scene.updateMatrixWorld(true);
  f.w.dom={createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})};
  const monitor=[...f.w.view.nodes.values()].find(entry=>entry.item.kind==='browser');
  f.w.openAddress(monitor.item);
  const address=f.w.monitorAddress, face=address.mesh;
  const eye=headset.getWorldPosition(vec());
  const forward=vec(0,0,-1).applyQuaternion(headset.quaternion).setY(0).normalize();
  const center=eye.clone().addScaledVector(forward,.48).add(vec(0,-.24));
  assert(face.getWorldPosition(vec()).distanceTo(center)<1e-6);
  const normal=vec(0,0,1).transformDirection(face.matrixWorld);
  assert(normal.distanceTo(eye.clone().sub(center).normalize())<1e-6);
  const {width,height}=face.geometry.parameters, canvas=face.material.map.image;
  const point=key=>{
   const cap=address.regions.find(region=>region.key===key);
   assert(cap);
   return face.localToWorld(vec(width*((cap.x+cap.width/2)/canvas.width-.5),height*(.5-(cap.y+cap.height/2)/canvas.height)));
  };

  f.hand.controller.visible=false;
  const touch=(key,gap)=>{f.hand.place(point(key).addScaledVector(normal,gap),normal);f.step();};
  touch('key:0:0',.12);
  touch('key:0:0',.006);
  touch('key:0:0',.004);
  assert.equal(address.value,'1','Keeping the index on a key enters it once');
  touch('key:0:0',.12);
  touch('key:0:9',.006);
  assert.equal(address.value,'10','Another key is reachable after lifting the index');
  touch('key:0:9',.12);

  headset.position.x+=.1;
  headset.rotateY(.2);
  f.step();
  assert(face.getWorldPosition(vec()).distanceTo(center)<1e-6,'Head motion leaves the active keys in place');
  const click=key=>{
   controller.position.copy(eye).add(vec(-.16,-.18,.03));
   controller.quaternion.setFromUnitVectors(vec(0,0,-1),point(key).sub(controller.position).normalize());
   f.step();
   assert.equal(trigger.currentIntersection?.intersection.object,face);
   f.ray.onSelectStart({target:controller});
   f.ray.onSelectEnd({target:controller});
  };
  click('key:1:2');
  assert.equal(address.value,'10e');
  click('close');
  assert.equal(address.mesh,null);
  assert(!f.w.controlsState.colliderMesh.includes(face));
  f.w.openAddress(monitor.item);
  f.ctx.studioMenuOpen=true;
  f.w.tick();
  assert.equal(address.mesh,null,'A different immersive menu takes over the keyboard input');
 } finally {f.dispose();}
});

test('an index touch draws across a board corner after a level change and lifting it ends the stroke',async()=>{
 const f = await workshopFixture();
 try {
  const board = [...f.w.view.nodes.values()].find(entry => entry.item.kind === 'board');
  const face = board.resizeMarks.parent;
  f.hand.controller.visible = false;
  f.ray.deactivateAll();
  f.w.ctx.roomTransition = true;
  f.w.tick();
  assert(!f.ray.currentStates.includes(f.w.controlsState));
  f.w.ctx.roomTransition = false;
  f.w.tick();
  assert(f.ray.currentStates.includes(f.w.controlsState));
  f.w.stationAction('draw',board.item.id);
  const touch = (x,y,gap) => {f.hand.place(face.localToWorld(vec(x,y,gap)));f.step();};
  touch(-1.08,.58,.12);
  touch(-1.08,.58,.005);
  assert.equal(f.w.gesture?.boardId,board.item.id);
  assert(!board.grip.gesture,'The drawing corner must not resize the board');
  touch(-.93,.48,.005);
  touch(-.65,.36,.005);
  touch(-.65,.36,.12);
  await f.w.queue;
  assert(!f.w.gesture,'Lifting the finger must end the stroke');
  const strokes = f.w.items.filter(item => item.boardId === board.item.id);
  assert.equal(strokes.length,1);
  assert.equal(strokes[0].points.length,3);
  assert(Math.abs(strokes[0].points[2][0]+.65) < .01);
 } finally {f.dispose();}
});

const industrialText=fs.readFileSync('tests/legacy/test-industrial-xr.js','utf8');
const industrial=new Function('require','__dirname',industrialText.slice(0,industrialText.indexOf('async function run()'))+'\nreturn{setup,advance,aim,button,select};')(require,require('node:path').resolve('tests/legacy'));
test('production industrial cap accepts measured index, and real cargo uses pinch-down/up with native squeeze isolation',()=>{
 const f=industrial.setup();f.runtime.start('hall');industrial.advance(f);
 f.left.dispatchEvent({type:'disconnected'});
 const hand=tracked(f.ctx,f.ctx.raycontrol,f.scene,'left');
 try{
  const button=industrial.button(f,'powerOn'),normal=vec(0,0,1).transformDirection(button.object.matrixWorld);
  // Native cylinders are rotated onto the panel's +Z normal.
  const point=button.cap.getWorldPosition(vec()).addScaledVector(normal,.016);
  hand.controller.visible=false;hand.place(point.clone().addScaledVector(normal,.12),normal);industrial.advance(f);
  const before=f.runtime.getControlFeedback(button.id).sequence;
  hand.place(point.clone().addScaledVector(normal,.004),normal);industrial.advance(f);
  assert.equal(f.runtime.getControlFeedback(button.id).sequence,before+1);
  hand.place(point.clone().addScaledVector(normal,.15),normal);industrial.advance(f);
  const product=f.runtime.products.get(f.cartons[0]),center=product.bounds.getCenter(vec()).applyMatrix4(product.object.matrixWorld);
  hand.controller.visible=true;industrial.aim(f,hand.controller,center);hand.place(center,vec(0,0,1),{pinch:true});industrial.advance(f);
  industrial.select(f,hand.controller,'selectstart');assert.equal(product.heldBy===hand.controller,true,'Native pinch-down picks the box.');assert.equal(product.holdInput,'pinch');
  assert.equal(hand.controller.userData.xrHeldObject.object,product.object);
  industrial.advance(f);const position=product.object.getWorldPosition(vec());
  hand.controller.visible=false;
  hand.place(center.clone().add(vec(0,.08,0)),vec(0,0,1),{pinch:true});industrial.advance(f);assert(product.object.getWorldPosition(vec()).y>position.y+.04,'Measured fingers still carry the load when the target ray disappears.');
  industrial.select(f,hand.controller,'squeezestart');industrial.select(f,hand.controller,'squeezeend');assert.equal(product.heldBy===hand.controller,true);
  industrial.select(f,hand.controller,'selectend');assert.equal(product.heldBy,null);
  assert.equal(hand.controller.userData.xrHeldObject,undefined,'Dropping retires the visual grip together with custody.');
  industrial.advance(f,.1);const next=product.bounds.getCenter(vec()).applyMatrix4(product.object.matrixWorld);
  hand.place(next,vec(0,0,1),{pinch:true});industrial.advance(f);industrial.select(f,hand.controller,'selectstart');assert.equal(product.heldBy===hand.controller,true,'A fresh direct pinch can pick the box without a target ray.');
  hand.place(next,vec(0,0,1),{thumb:false});industrial.advance(f);assert.equal(product.heldBy,null,'Lost measured pinch tracking cancels cargo custody.');
 }finally{hand.dispose();f.visuals.dispose();f.runtime.stop();f.ctx.raycontrol.dispose();}
});

test('native r112 session squeeze reaches the correct controller once and retires on session change',()=>{
 const f=fixture(),source={handedness:'left'},controller=new THREE.Group();f.rig.add(controller);f.ray.addController(controller,source);
 let down=0,up=0;controller.addEventListener('squeezestart',()=>down++);controller.addEventListener('squeezeend',()=>up++);
 try{f.step();f.step();f.session.dispatchEvent({type:'squeezestart',inputSource:source});f.session.dispatchEvent({type:'squeezeend',inputSource:source});assert.deepEqual([down,up],[1,1]);f.ray.syncXRSession(null);f.session.dispatchEvent({type:'squeezestart',inputSource:source});assert.equal(down,1);}finally{f.dispose();}
});

test('the actual forklift caps accept index presses while stopped and cancel held horn when tracking disappears',()=>{
 const h=require('../legacy/test-vehicle-driving.js'),f=h.setup(true);f.driving.dispose();
 f.ctx.raycontrol=new Ray(f.ctx);f.driving=new h.Driving(f.ctx,f.runtime,{document:f.dom,window:f.window});assert(f.driving.mount(f.record.id));
 const hand=tracked(f.ctx,f.ctx.raycontrol,f.cameraRig),cab=f.driving.cab;
 const step=()=>{f.scene.updateMatrixWorld(true);f.ctx.raycontrol.execute(f.ctx,.016,0);f.driving.beforeStep();};
 const place=(id,gap,options)=>{const c=cab.controls.find(c=>c.channel===id);f.scene.updateMatrixWorld(true);const normal=new THREE.Vector3().fromArray(c.descriptor.pressAxis).negate().transformDirection(c.object.matrixWorld),point=c.object.getWorldPosition(vec()).addScaledVector(normal,.006+gap);hand.place(point,normal,options);step();};
 const press=id=>{place(id,.13);place(id,.003);};
 try{
  f.driving.command('powerOff');step();hand.controller.visible=false;press('ignition');assert(f.v.powered&&f.v.running);
  press('lights');assert.equal(f.v.lights,true);place('lights',.13);press('emergency');assert(f.v.emergency&&!f.v.running);
  press('resetEmergency');assert(!f.v.emergency&&!f.v.running);press('ignition');assert(f.v.running);
  press('horn');const count=f.v.hornCount;f.runtime.time+=.3;step();assert(f.v.hornCount>count);
  place('horn',.003,{distal:false});const ended=f.v.hornCount;f.runtime.time+=1;step();assert.equal(f.v.hornCount,ended);
  assert(cab.touchStates.length>=6);
 }finally{hand.dispose();f.driving.dispose();assert(!f.ctx.raycontrol.currentStates.some(s=>s.handTouchOnly));f.runtime.stop();f.ctx.raycontrol.dispose();}
});

test('original hand ray teleport requires a fresh pinch, rejects intervening walls and preserves headset offset',()=>{
 const f=fixture();f.ray.deactivateState('panel');f.ctx.camera=new THREE.PerspectiveCamera();f.rig.add(f.ctx.camera);f.ctx.camera.position.set(.2,1.65,.1);
 f.ctx.renderer.xr.isPresenting=true;f.ctx.renderer.xr.getCamera=()=>{f.scene.updateMatrixWorld(true);return f.ctx.camera;};
 const floor=new THREE.Mesh(new THREE.PlaneBufferGeometry(20,20),new THREE.MeshBasicMaterial());floor.rotation.x=-Math.PI/2;floor.userData.editorBehaviors=[{type:'teleport'}];f.scene.add(floor);
 f.ctx.collisionWorld={root:f.scene,canOccupyCapsule:()=>true,rayBlocked:()=>false};
 const teleport=f.ctx.teleport=new Teleport(f.ctx);teleport.installRayState();
 try{
  f.hand.place(vec(2,1,1));f.hand.controller.position.set(0,1.2,0);f.hand.controller.rotation.x=-.7;teleport.tick();f.step();
  assert(f.hand.data.currentIntersection?.state.teleport);const start=f.rig.position.clone();f.ray.onSelectEnd({target:f.hand.controller});assert(f.rig.position.equals(start));
  const target=f.hand.data.currentIntersection.intersection.point.clone();f.ray.onSelectStart({target:f.hand.controller});f.ray.onSelectEnd({target:f.hand.controller});
  const head=f.ctx.camera.getWorldPosition(vec());assert(Math.abs(head.x-target.x)<1e-6&&Math.abs(head.z-target.z)<1e-6);assert.equal(f.ctx.camera.position.x,.2);
  f.ctx.collisionWorld.rayBlocked=()=>true;f.step();assert.equal(f.hand.data.currentIntersection,null);
 }finally{teleport.dispose();f.dispose();}
});

test('free-space tools capture release over a wrist and cancel on lost session without clicking the wrist',()=>{
 const f=fixture();try{f.ray.deactivateState('panel');f.hand.controller.visible=true;f.place(.12);const events={down:0,up:0,cancel:0},tool={controller:'both',workshopTool:true,raycaster:false,captureSelect:true,consumeSelect:true,isInputActive:()=>true,onSelectStart:()=>events.down++,onSelectEnd:()=>events.up++,onSelectCancel:()=>events.cancel++};f.ray.addState('free-tool',tool,true);f.ray.onSelectStart({target:f.hand.controller});assert.equal(events.down,1);assert(f.hand.data.selectionCapture.some(e=>e.state===tool));f.ray.activateState('panel');f.hand.data.currentIntersection={state:f.state,intersection:{object:f.plane,uv:{x:.5,y:.5}}};f.hand.data.intersections.panel=f.hand.data.currentIntersection.intersection;f.ray.onSelectEnd({target:f.hand.controller});assert.equal(events.up,1);assert.equal(f.events.down,0);f.ray.deactivateState('panel');f.hand.data.currentIntersection=null;f.ray.onSelectStart({target:f.hand.controller});f.session.visibilityState='hidden';f.session.dispatchEvent({type:'visibilitychange'});assert.equal(events.cancel,1);assert(!f.hand.data.active);}finally{f.dispose();}
});
