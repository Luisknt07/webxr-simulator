import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import Terminal from '../../modules/logistica-industrial/practices/configurable/runtime/PracticeWarehouseTerminal.js';

function fixture() {
  const room=new THREE.Group(),camera=new THREE.PerspectiveCamera(70,1,.01,30);
  const canvas=new EventTarget();
  canvas.getBoundingClientRect=()=>({left:10,top:20,width:400,height:400});
  const ctx={camera,renderer:{domElement:canvas}};
  const device=new Terminal({editor:{ctx,document:{getRoot:()=>room}},manifest:{roomId:'hall'},current:()=>true},
    {createElement:()=>({getContext:()=>null})});
  const object=new THREE.Group(),root=new THREE.Group(),product={object};
  const label=new THREE.Mesh(new THREE.PlaneBufferGeometry(.16,.10),new THREE.MeshBasicMaterial());
  label.userData.editorRuntimeHelper=true;root.add(label);object.add(root);room.add(object);
  object.position.z=-1;device.labels.set(product,{root,code:'REC-01-P01'});device.opened=true;
  device.mountTools();device.refresh=()=>{};
  const captured=[];device.capture=p=>captured.push(p);
  const color=()=>device.laser.material.color.getHex();
  return {room,ctx,canvas,device,product,object,label,captured,color};
}

test('aiming and confirmation on the real scanner aperture only read exposed labels within range',()=>{
  const {room,device,product,object,label,captured,color}=fixture(),now=Date.now();
  const point=new THREE.Vector3(),end=new THREE.Vector3();
  const wall=new THREE.Mesh(new THREE.BoxBufferGeometry(.18,.18,.04),new THREE.MeshBasicMaterial());
  try{
    device.updateLaser(now);
    assert.equal(color(),0xffbe43);assert.equal(device.laserSpot.visible,true);assert.deepEqual(captured,[]);
    label.getWorldPosition(point);
    device.laserSpot.getWorldPosition(end);assert(end.distanceTo(point)<.0001);
    assert.equal(device.scan(),true);assert.deepEqual(captured,[product]);assert.equal(color(),0x39f79b);
    object.position.x+=.01;device.updateLaser(now+50);
    label.getWorldPosition(point);device.laserSpot.getWorldPosition(end);
    assert(end.distanceTo(point)<.0001,'The pulse stays on the moving label.');
    device.updateLaser(now+1000);assert.equal(color(),0xffbe43);
    room.add(wall);wall.position.z=-.7;
    device.updateLaser(now+1150);assert.equal(color(),0xff433d);assert.equal(device.laserSpot.visible,false);
    assert.equal(device.handleDesktopSelect(),false);assert.deepEqual(captured,[product]);
    // The centre sight clears the post, but the side-mounted reader does not.
    wall.scale.set(.23,1,1);wall.position.x=.08;wall.position.y=-.05;
    device.updateLaser(now+1300);assert.equal(color(),0xff433d);
    assert.equal(device.handleDesktopSelect(),false);
    room.remove(wall);object.position.set(0,0,-3.51);
    device.updateLaser(now+1450);assert.equal(color(),0xff433d);
    assert.equal(device.handleDesktopSelect(),false);assert.deepEqual(captured,[product]);
    object.position.z=-.12;device.updateLaser(now+1600);assert.equal(color(),0xffbe43);
    device.toggle();assert.equal(device.gun.visible,false);assert.equal(device.laser.visible,false);
  }finally{device.dispose();wall.geometry.dispose();wall.material.dispose();}
});

test('free desktop cursor, centre reticle and XR hand aim light the same sticker that a press reads',()=>{
  const {canvas,ctx,object,product,device,captured,color}=fixture(),now=Date.now();
  const left=new THREE.Group(),right=new THREE.Group();
  try{
    object.position.x=.4;
    const event=new Event('pointermove');event.clientX=210+(.4/Math.tan(35*Math.PI/180))*200;event.clientY=220;
    canvas.dispatchEvent(event);
    device.updateLaser(now);assert.equal(color(),0xffbe43);
    assert.equal(device.handleDesktopSelect(event),true);assert.deepEqual(captured,[product]);
    canvas.dispatchEvent(new Event('pointerleave'));device.updateLaser(now+125);assert.equal(color(),0xff433d);
    left.position.x=.4;right.position.x=-.4;ctx.vrMode=true;ctx.handedness='left';
    ctx.raycontrol={controllers:[{controller:left,inputSource:{handedness:'left'}},{controller:right,inputSource:{handedness:'right'}}]};
    device.mountTools();device.updateLaser(now+750);assert.equal(device.gun.parent,left);assert.equal(color(),0xffbe43);
    assert.equal(device.scan(right),false);assert.deepEqual(captured,[product]);assert.equal(device.scan(left),true);
    assert.equal(captured.length,2);assert.equal(color(),0x39f79b);
    left.userData.xrRaySuppressed=true;device.updateLaser(now+875);assert.equal(device.laser.visible,false);
  }finally{device.dispose();}
});
