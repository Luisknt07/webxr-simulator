import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three');
const source=fs.readFileSync(new URL('../../packages/render-three/BrowserInput.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class BrowserInput','return class BrowserInput');
const teleportSource=fs.readFileSync(new URL('../../packages/render-three/src/Teleport.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class Teleport','return class Teleport');
const Teleport=new Function('THREE',teleportSource)(THREE);
const collisionSource=fs.readFileSync(new URL('../../packages/render-three/src/CollisionWorld.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default class CollisionWorld','return class CollisionWorld');
const CollisionWorld=new Function('THREE','getGeometryTree',collisionSource)(THREE,()=>{throw Error('Fixture uses actual native Geometry triangles.');});
class Events{
 get textContent(){return this.children.length ? this.children.map(node=>node.textContent).join('') : this.text||'';}
 set textContent(value){this.children=[];this.text=value;}
 get firstElementChild(){return this.children[0];}
 constructor(tagName='DIV'){this.tagName=tagName;this.events=new Map();this.children=[];this.attributes=new Map();this.captured=new Set();this.hidden=false;this.isConnected=true;}
 addEventListener(type,fn){const rows=this.events.get(type)||new Set();rows.add(fn);this.events.set(type,rows);}
 removeEventListener(type,fn){const rows=this.events.get(type);if(rows)rows.delete(fn);}
 fire(type,event={}){const e={target:this,prevented:false,stopped:false,preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;},...event};for(const fn of this.events.get(type)||[])fn(e);return e;}
 setAttribute(name,value){this.attributes.set(name,String(value));}getAttribute(name){return this.attributes.get(name);}
 appendChild(node){this.children.push(node);return node;}remove(){this.isConnected=false;}
 setPointerCapture(id){this.captured.add(id);}hasPointerCapture(id){return this.captured.has(id);}releasePointerCapture(id){this.captured.delete(id);this.fire('lostpointercapture',{pointerId:id});}
 getBoundingClientRect(){return{x:0,y:0,width:100,height:100};}
}
class Ray{
 constructor(){this.controllers=[];this.states={};this.currentStates=[];this.raycasterContext=new THREE.Group();}
 addState(name,state){this.states[name]=state;this.currentStates.push(state);}deactivateState(name){this.currentStates=this.currentStates.filter(state=>state!==this.states[name]);}
 setLineStyle(){}addController(controller,inputSource,aim){const data={controller,inputSource,aim};this.controllers.push(data);return data;}
 removeController(controller){this.controllers=this.controllers.filter(row=>row.controller!==controller);}execute(){}onSelectStart(){}onSelectEnd(){}cancelSelect(){}
}
class Locomotion{reset(){}dispose(){}tick(){}}
function fixture(){
 const document=new Events(),window=new Events(),canvas=new Events('CANVAS');document.body=new Events('BODY');document.createElement=tag=>new Events(tag.toUpperCase());canvas.ownerDocument=document;
 const ctx={room:0,roomId:'hall',desktopFlight:false,vrMode:false,scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),cameraRig:new THREE.Group(),renderer:{xr:{getController:()=>new THREE.Group(),getSession:()=>null}}};ctx.camera.position.set(0,1.65,0);ctx.cameraRig.add(ctx.camera);ctx.scene.add(ctx.cameraRig);
 const room=new THREE.Group(),floor=new THREE.Mesh(new THREE.BoxGeometry(30,.2,30),new THREE.MeshBasicMaterial()),wall=new THREE.Mesh(new THREE.BoxGeometry(6,4,.2),new THREE.MeshBasicMaterial());floor.position.y=-.1;wall.position.set(0,2,-1);room.add(floor,wall);ctx.scene.add(room);
 const world=new CollisionWorld(ctx,{getRoot:()=>room});world.setRoom('hall');ctx.collisionWorld=world;
 let capsules=0;const move=world.moveCapsule.bind(world);world.moveCapsule=(...args)=>{capsules++;return move(...args);};
 const Input=new Function('{TouchSticks,touchRadians}','THREE','RayControl','XRLocomotion','Teleport','createXRGrip','updateXRGrip','disposeXRGrip','document','window','originalNavigation',source)(require('../../packages/render-three/src/TouchSticks.mjs'),THREE,Ray,Locomotion,Teleport,()=>new THREE.Group(),()=>{},()=>{},document,window,require('../../packages/render-three/src/OriginalNavigationAssets.cjs'));
 const input=new Input(ctx,canvas,{canWalk:()=>!ctx.drivingVehicle}),position=()=>{ctx.scene.updateMatrixWorld(true);return ctx.camera.getWorldPosition(new THREE.Vector3());};
 world.dispose=()=>{room.traverse(node=>{if(node.geometry)node.geometry.dispose();if(node.material)node.material.dispose();});};
 const key=(code,extra={})=>window.fire('keydown',{code,ctrlKey:false,metaKey:false,altKey:false,target:canvas,...extra});
 const up=(code,extra={})=>window.fire('keyup',{code,ctrlKey:false,...extra});
 const buttons=Object.fromEntries(input.flightTouch.children.map(button=>[button.getAttribute('data-flight-axis'),button]));
 return{ctx,input,document,window,canvas,room,wall,floor,world,position,key,up,buttons,capsules:()=>capsules};
}
const pointer=id=>({pointerId:id,button:0});
const near=(actual,expected)=>assert(Math.abs(actual-expected)<1e-8,actual+' != '+expected);

test('thumbs own independent axes and the stick responds at first contact, runs only beyond the rim, and stops on rotation',()=>{
 const {input,ctx,window,canvas,world}=fixture();
 window.innerWidth=390;window.innerHeight=844;
 const left=input.movePad,right=input.touch.children[1];
 const finger=(id,x,y)=>({...pointer(id),pointerType:'touch',clientX:x,clientY:y});
 try {
   left.fire('pointerdown',finger(1,50,48));near(input.axes.y,0);
   left.fire('pointermove',finger(1,50,28));assert(input.axes.y>0&&input.axes.y<.5);
   left.fire('pointermove',finger(1,50,-14));near(input.axes.y,1);assert(input.running);
   right.fire('pointerdown',finger(2,60,55));
   const before=ctx.camera.quaternion.clone();
   right.fire('pointermove',finger(2,12,40));assert(ctx.camera.quaternion.angleTo(before)>.2);
   right.fire('pointerup',finger(2,12,40));near(input.axes.y,1);assert.equal(input.pointers.size,1);
   left.fire('pointermove',finger(1,90,10));near(Math.hypot(input.axes.x,input.axes.y),1);
   left.fire('pointerup',finger(1,90,10));near(input.axes.x,0);near(input.axes.y,0);assert(!input.running);
   left.fire('pointerdown',finger(3,50,12));near(input.axes.y,1);assert(!input.running);
   window.fire('orientationchange');assert.equal(input.pointers.size,0);near(input.axes.y,0);
   assert(!left.hasPointerCapture(3));
   canvas.fire('pointerdown',finger(4,94,536));
   canvas.fire('pointermove',finger(4,94,500));assert(input.axes.y>.7);
   ctx.publicDialogOpen=true;input.step(.02);ctx.publicDialogOpen=false;
   canvas.fire('pointermove',finger(4,94,456));near(input.axes.y,0);assert.equal(input.pointers.size,0);
 } finally {input.dispose();world.dispose();}
});

test('a free swipe never activates a machine, a tap is deliberate and Use has one cancellable hold',()=>{
 const {input,ctx,window,canvas,world}=fixture();
 const trace=[];
 window.innerWidth=844;window.innerHeight=390;
 input.ray.onSelectStart=()=>trace.push('start');
 input.ray.onSelectEnd=()=>trace.push('end');
 input.ray.cancelSelect=()=>trace.push('cancel');
 const at=x=>({...pointer(14),pointerType:'touch',clientX:x,clientY:150,buttons:1});
 try {
   const pose=ctx.camera.quaternion.clone();
   canvas.fire('pointerdown',at(460));canvas.fire('pointermove',at(462));
   assert(ctx.camera.quaternion.equals(pose));
   canvas.fire('pointermove',at(520));canvas.fire('pointerup',at(520));
   assert(!ctx.camera.quaternion.equals(pose));assert.deepEqual(trace,[]);
   canvas.fire('pointerdown',at(450));canvas.fire('pointerup',at(451));
   assert.deepEqual(trace,['start','end']);
   input.useButton.fire('pointerdown',at(370));assert.equal(trace.at(-1),'start');
   input.useButton.fire('pointerup',at(370));input.useButton.fire('click',{detail:1});
   assert.deepEqual(trace,['start','end','start','end']);
   input.useButton.fire('pointerdown',at(370));input.useButton.fire('pointercancel',at(370));
   assert.deepEqual(trace.slice(-2),['start','cancel']);assert.equal(input.usePointer,null);
 } finally {input.dispose();world.dispose();}
});

test('the desktop workshop and magnifier hold through mouse look and cancel on lost capture',()=>{
 for(const tool of ['workshop','painting']) for(const locked of [true,false]){
  const {input,ctx,canvas,document,world}=fixture();
  input.options.desktopPointerLock=locked;
  document.pointerLockElement=locked?canvas:null;
  const events=[];
  input.ray.onSelectStart=()=>events.push('press');
  input.ray.onSelectEnd=()=>events.push('release');
  input.ray.cancelSelect=()=>events.push('cancel');
  const mouse={...pointer(1),pointerType:'mouse',clientX:40,clientY:40};
  try{
   ctx.workshopToolActive=tool==='workshop';
   if(tool==='painting')ctx.desktopControllerData.currentIntersection={state:{holdSelect:true}};
   canvas.fire('pointerdown',mouse);
   assert.deepEqual(events,['press']);
   const before=ctx.camera.quaternion.clone();
   if(locked)document.fire('pointermove',{movementX:14,movementY:-8});
   else canvas.fire('pointermove',{...mouse,clientX:54,clientY:32,buttons:1});
   assert(!ctx.camera.quaternion.equals(before));
   assert.deepEqual(events,['press']);
   canvas.fire('pointerup',mouse);
   assert.deepEqual(events,['press','release']);

   canvas.fire('pointerdown',mouse);
   if(locked){document.pointerLockElement=null;document.fire('pointerlockchange');document.pointerLockElement=canvas;}
   else canvas.releasePointerCapture(mouse.pointerId);
   canvas.fire('pointerup',mouse);
   assert.deepEqual(events,['press','release','press','cancel']);

   ctx.workshopToolActive=false;
   ctx.desktopControllerData.currentIntersection=null;
   canvas.fire('pointerdown',mouse);
   assert.equal(events.length,4);
   canvas.fire('pointerup',mouse);
   assert.deepEqual(events.slice(4),['press','release']);
  }finally{input.dispose();world.dispose();}
 }
});

test('touch holds the centre lens without stealing the walking thumb or firing a second tap',()=>{
 const {input,ctx,canvas,window,world}=fixture(),events=[];
 window.innerWidth=390;window.innerHeight=844;
 const finger=(id,x,y)=>({...pointer(id),pointerType:'touch',clientX:x,clientY:y,buttons:1});
 const lens=finger(2,195,422),walk=finger(1,70,600);
 input.ray.onSelectStart=()=>events.push('press');
 input.ray.onSelectEnd=()=>events.push('release');
 input.ray.cancelSelect=()=>events.push('cancel');
 ctx.desktopControllerData.currentIntersection={state:{holdSelect:true}};
 try{
  canvas.fire('pointerdown',walk);
  assert.equal(input.pointers.get(1).kind,'move');assert.deepEqual(events,[]);
  canvas.fire('pointerdown',lens);assert.deepEqual(events,['press']);
  const before=ctx.camera.quaternion.clone();
  canvas.fire('pointermove',finger(2,210,420));assert(!ctx.camera.quaternion.equals(before));
  canvas.fire('pointerup',lens);assert.deepEqual(events,['press','release']);
  canvas.fire('pointerup',walk);
  canvas.fire('pointerdown',lens);canvas.fire('pointercancel',lens);
  assert.deepEqual(events,['press','release','press','cancel']);
  input.ray.execute=()=>{ctx.desktopControllerData.currentIntersection=null;};
  canvas.fire('pointerdown',lens);
  assert.equal(events.length,4,'A stale hover cannot press a different control');
 }finally{input.dispose();world.dispose();}
});

test('either held Shift doubles walking speed, releases normally, normalizes diagonals and retains real wall collisions',()=>{
 for(const shift of ['ShiftLeft','ShiftRight']){
  const f=fixture();try{
   f.wall.visible=false;f.key('KeyW');let before=f.position();f.input.step(.1);near(f.position().z-before.z,-.2);
   f.key(shift);before=f.position();f.input.step(.1);near(f.position().z-before.z,-.4);
   f.key('KeyD');before=f.position();f.input.step(.1);near(f.position().distanceTo(before),.4);
   f.up('KeyD');f.up(shift);before=f.position();f.input.step(.1);near(f.position().z-before.z,-.2);
   f.key('ShiftLeft');f.key('ShiftRight');f.up('ShiftLeft');before=f.position();f.input.step(.1);near(f.position().z-before.z,-.4);
   f.window.fire('blur');before=f.position();f.input.step(.1);assert(f.position().equals(before));f.key('KeyW');before=f.position();f.input.step(.1);near(f.position().z-before.z,-.2,'Refocusing cannot revive a held Shift.');
   f.input.reset();f.ctx.cameraRig.position.set(0,0,0);f.wall.visible=true;f.key('KeyW');f.key(shift);for(let i=0;i<10;i++)f.input.step(.1);assert(f.position().z>-.8,'Running cannot cross the native wall.');
  }finally{f.input.dispose();f.world.dispose();}
 }
 for(const flag of ['vrMode','drivingVehicle','publicDialogOpen','studioMenuOpen']){
  const f=fixture();try{f.key('KeyS');f.key('ShiftLeft');f.ctx[flag]=true;const before=f.position();f.input.step(.1);assert(f.position().equals(before));assert.equal(f.input.keys.size,0);f.ctx[flag]=false;f.key('KeyS');f.input.step(.1);near(f.position().z-before.z,.2);}finally{f.input.dispose();f.world.dispose();}
 }
});

test('desktop and touch walking settle down the physical ramp while flight and vehicle guards retain their own control',()=>{
 for(const touch of [false,true]){
  const f=fixture();f.wall.visible=false;f.room.remove(f.floor);f.floor.geometry.dispose();f.floor.material.dispose();
  const add=(size,p)=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(...size),new THREE.MeshBasicMaterial());mesh.position.fromArray(p);f.room.add(mesh);};
  add([4,.24,2],[0,-.12,-1]);add([4,.24,2],[0,-1.27,13]);
  const p=[[-2,0,0],[2,0,0],[2,-1.15,12],[-2,-1.15,12],[-2,-1.4,0],[2,-1.4,0],[2,-1.4,12],[-2,-1.4,12]],faces=[[0,3,2],[0,2,1],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[3,7,6],[3,6,2],[0,4,7],[0,7,3],[1,2,6],[1,6,5]],buffer=new THREE.BufferGeometry();buffer.setAttribute('position',new THREE.Float32BufferAttribute(faces.flatMap(face=>face.flatMap(i=>p[i])),3));const geometry=new THREE.Geometry().fromBufferGeometry(buffer);buffer.dispose();f.room.add(new THREE.Mesh(geometry,new THREE.MeshBasicMaterial()));
  f.ctx.cameraRig.position.z=-.5;
  if(touch)f.input.axes.y=-1;else f.key('KeyS');
  for(let i=0;i<65;i++){f.world.beginFrame();f.input.step(.1);f.world.endFrame();}
  assert(Math.abs(f.position().y-.502)<.008,'Walking input must follow the actual depressed apron.');assert(f.position().z>12.4);
  f.ctx.drivingVehicle='fork-1';const stopped=f.position();f.input.step(.1);assert(f.position().equals(stopped),'Pedestrian floor following cannot overwrite vehicle seating.');
  f.input.dispose();f.world.dispose();
 }
});

test('walking uses the real capsule collision world while enabled desktop flight crosses it in native Three coordinates',()=>{
 const f=fixture();f.key('KeyW');for(let i=0;i<10;i++)f.input.step(.1);assert(f.capsules()>=10);assert(f.position().z>-.8,'Walking cannot cross the real wall.');assert(Math.abs(f.position().y-1.65)<.003,'Native floor skin keeps the walking eye at ground height.');
 f.input.reset();f.ctx.desktopFlight=true;f.key('KeyW');const count=f.capsules(),before=f.position();f.input.step(.1);assert.equal(f.capsules(),count,'Flight does not run ground capsule resolution.');near(f.position().distanceTo(before),.3);for(let i=0;i<5;i++)f.input.step(.1);assert(f.position().z<-1.1,'Flight reaches the other side of the actual wall.');f.input.dispose();f.world.dispose();
});

test('a resumed or non-finite desktop walking frame cannot create an unbounded surface-follow sweep',()=>{
 const f=fixture();f.wall.visible=false;f.key('KeyS');let before=f.position();f.input.step(1000);assert(Math.abs(f.position().z-before.z-.2)<.0001);before=f.position();f.input.step(Infinity);assert(f.position().equals(before));f.input.dispose();f.world.dispose();
});

test('flight follows the real look vector, normalizes diagonals, supports Ctrl boost and clamps world altitude/delta',()=>{
 const f=fixture();f.ctx.desktopFlight=true;f.ctx.camera.quaternion.setFromEuler(new THREE.Euler(.4,.3,0,'YXZ'));f.key('KeyW');let before=f.position();f.input.step(.1);near(f.position().distanceTo(before),.3);assert(f.position().y>before.y,'Looking upward advances upward in drone mode.');
 f.input.reset();f.key('KeyW');f.key('KeyD');f.key('KeyQ');before=f.position();f.input.step(.1);near(f.position().distanceTo(before),.3);
 f.input.reset();f.key('KeyQ');before=f.position();f.input.step(.1);near(f.position().y-before.y,.3);
 f.key('ControlLeft',{ctrlKey:true});before=f.position();f.input.step(.1);near(f.position().y-before.y,.9);f.up('ControlLeft');before=f.position();f.input.step(.1);near(f.position().y-before.y,.3);
 f.input.reset();f.key('KeyQ',{ctrlKey:true});before=f.position();f.input.step(100);near(f.position().y-before.y,.9,'A stalled frame cannot teleport the camera.');
 for(let i=0;i<50;i++)f.input.step(.1);near(f.position().y,30);f.input.reset();f.key('KeyE',{ctrlKey:true});for(let i=0;i<50;i++)f.input.step(.1);near(f.position().y,1.65);
 f.input.reset();before=f.position();f.key('KeyQ');f.input.step(Infinity);assert(f.position().equals(before));f.input.dispose();f.world.dispose();
});

test('XR including a missing session, driving, modal and typing never receive desktop-flight transforms or stale resumed input',()=>{
 for(const flag of ['vrMode','drivingVehicle','publicDialogOpen','studioMenuOpen','voicePanelOpen','assistantPanelOpen','externalDevicePanelOpen']){
  const f=fixture();f.ctx.desktopFlight=true;f.key('KeyQ');f.input.step(.1);f.ctx[flag]=flag==='drivingVehicle'?'fork-1':true;const before=f.position(),rotation=f.ctx.camera.quaternion.clone();f.input.step(.1);f.key('KeyQ');f.input.step(.1);assert(f.position().equals(before),flag);assert(f.ctx.camera.quaternion.equals(rotation),flag);assert.equal(f.input.keys.size,0);assert(f.input.flightTouch.hidden);f.ctx[flag]=false;f.input.step(.1);assert(f.position().equals(before),'Reopening '+flag+' cannot revive held flight keys.');f.input.dispose();f.world.dispose();
 }
 const f=fixture();f.ctx.desktopFlight=true;for(const target of [{tagName:'INPUT'},{tagName:'TEXTAREA'},{tagName:'SELECT'},{tagName:'DIV',isContentEditable:true}]){const before=f.position();f.key('KeyQ',{target});f.input.step(.1);assert(f.position().equals(before));}
 const before=f.position();f.key('KeyW',{metaKey:true});f.key('KeyQ',{altKey:true});f.input.step(.1);assert(f.position().equals(before));f.ctx.desktopFlight=false;f.key('KeyQ');f.key('KeyW',{ctrlKey:true});f.input.step(.1);assert(f.position().equals(before));f.input.dispose();f.world.dispose();
});

test('touch altitude is held, additive, released on cancel/capture loss/global-up/blur and cannot revive after mode changes',()=>{
 const f=fixture();assert(f.input.flightTouch.hidden);f.ctx.desktopFlight=true;f.input.step(0);assert(!f.input.flightTouch.hidden);assert.equal(f.input.movePad.textContent,'Volar');
 f.buttons.up.fire('pointerdown',pointer(1));let before=f.position();f.input.step(.1);near(f.position().y-before.y,.3);assert(f.buttons.up.hasPointerCapture(1));
 f.buttons.down.fire('pointerdown',pointer(2));near(f.input.axes.z,0);f.buttons.up.fire('pointercancel',pointer(1));near(f.input.axes.z,-1);f.window.fire('pointerup',pointer(2));near(f.input.axes.z,0);assert(!f.buttons.down.hasPointerCapture(2));
 f.buttons.up.fire('pointerdown',pointer(3));f.buttons.up.fire('lostpointercapture',pointer(3));near(f.input.axes.z,0);
 f.buttons.up.fire('pointerdown',pointer(4));f.window.fire('blur');near(f.input.axes.z,0);assert(!f.buttons.up.hasPointerCapture(4));assert.equal(f.input.flightPointers.size,0);
 f.buttons.up.fire('pointerdown',pointer(5));f.ctx.desktopFlight=false;f.input.step(.1);assert(f.input.flightTouch.hidden);near(f.input.axes.z,0);f.ctx.desktopFlight=true;before=f.position();f.input.step(.1);assert(f.position().equals(before));assert.equal(f.input.flightPointers.size,0);
 f.buttons.up.fire('keydown',{key:'Enter'});near(f.input.axes.z,1);f.buttons.up.fire('keyup',{key:'Enter'});near(f.input.axes.z,0);f.buttons.up.fire('keydown',{key:' '});f.buttons.up.fire('blur');near(f.input.axes.z,0);
 f.buttons.down.fire('pointerdown',pointer(6));f.document.hidden=true;f.document.fire('visibilitychange');near(f.input.axes.z,0);f.input.dispose();assert.equal(f.window.events.get('pointercancel').size,0);assert.equal(f.buttons.up.events.get('pointerdown').size,0);f.world.dispose();
});

test('Sketch sliders allow walking but keep native arrow keys and typing local',()=>{
 const {ctx,key,up,input,position,world}=fixture();
 ctx.workshopToolActive=true;
 const slider={tagName:'INPUT',type:'range',dataset:{walkKeys:'true'}};
 try{
  for(const target of [slider,{tagName:'BUTTON'},{...slider,type:'color'}]){
   const before=position();
   assert.ok(key('KeyD',{target}).prevented);
   input.step(.08);up('KeyD',{target});
   assert(position().x>before.x);
   const stopped=position();input.step(.08);assert.deepEqual(position(),stopped);
  }
  assert.equal(key('ArrowRight',{target:slider}).prevented,false);
  for(const target of [{tagName:'TEXTAREA'},{tagName:'INPUT'},{isContentEditable:true}]){
   assert.equal(key('KeyW',{target}).prevented,false);
  }
  assert.equal(input.keys.size,0);
 }finally{input.dispose();world.dispose();}
});
