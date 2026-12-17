import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import Terminal from '../../modules/logistica-industrial/practices/configurable/runtime/PracticeWarehouseTerminal.js';
import {scannedPhoto} from '../../modules/logistica-industrial/practices/configurable/runtime/WarehouseProductPhoto.js';
import loadProductPrefabs from '../support/load-product-prefabs.js';
import loadGrip from '../support/load-xr-grip.js';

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
  object.position.z=-1;device.labels.set(product,{root,code:'REC-01-P01'});device.opened=true;device.scannerEquipped=true;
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
    assert.equal(device.readFlash.parent,label);assert.equal(device.readFlash.geometry,label.geometry);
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
    device.updateReadFlash(device.flashStartedAt+301);assert.equal(device.readFlash.parent,null);
    device.setScanner(false);assert.equal(device.gun.visible,false);assert.equal(device.laser.visible,false);
  }finally{device.dispose();wall.geometry.dispose();wall.material.dispose();}
});

test('the loose bottle has one serial printed around its colored sleeve and the optical ray hits the ink on either curved edge',()=>{
  const {room,device,ctx}=fixture();
  const {createProduct}=loadProductPrefabs(THREE);
  const bottle=createProduct('bottle',{width:.075,height:.18,depth:.09});
  const product={object:bottle,bounds:new THREE.Box3().setFromObject(bottle)};
  const print=[];
  device.dom.createElement=()=>({
    getContext:()=>({fillRect:(...args)=>print.push(args),fillText(){},
      createImageData:(w,h)=>({data:new Uint8Array(w*h*4)}),putImageData(){}})
  });
  device.identity=()=>({code:'DEM-A74',boxes:[]});
  try{
    const parent=new THREE.Group();parent.position.set(.4,.65,-.9);parent.rotation.y=.62;room.add(parent);parent.add(bottle);
    device.addLabel(product,'DEM-A74');
    const labels=device.labels.get(product).root.children;
    assert.equal(labels.length,1);
    let sleeve;bottle.traverse(n=>{if(n.material?.userData.warehouseLabelSurface==='sleeve')sleeve=n;});
    assert.equal(sleeve.material.map.userData.productTextureKind,'wrap');
    assert(!bottle.userData.industrialStickerAnchors.some(a=>a.id==='shipping'));
    const face=labels[0],tex=face.material.map;
    assert.equal(tex.generateMipmaps,true);assert.equal(tex.minFilter,THREE.LinearMipMapLinearFilter);assert(tex.image.width>=512);
    assert(print.slice(1).every(rect=>rect.every(Number.isInteger)),'No bar uses subpixel canvas edges.');
    // Read a horizontal line through the printed bars independently of the
    // encoder, including both guard characters, spacers and quiet zones.
    const line=new Uint8Array(tex.image.width);
    for(const [x,y,w,h] of print.slice(1))if(y<=45&&y+h>45)line.fill(1,x,x+w);
    const runs=[];
    for(const pixel of line){
      if(runs.at(-1)?.ink===pixel)runs.at(-1).width++;
      else runs.push({ink:pixel,width:1});
    }
    const narrow=Math.min(...runs.map(r=>r.width));
    assert(runs.shift().width>=10*narrow);assert(runs.pop().width>=10*narrow);
    const symbols=new Map([[148,'*'],[25,'D'],[280,'E'],[322,'M'],[133,'-'],[265,'A'],[37,'7'],[49,'4']]);
    let decoded='';
    while(runs.length){
      const glyph=runs.splice(0,9);
      assert.equal(glyph.length,9);
      const mask=glyph.reduce((bits,run)=>(bits<<1)|Number(run.width>2*narrow),0);
      assert(symbols.has(mask));decoded+=symbols.get(mask);
      if(runs.length)assert.equal(runs.shift().ink,0);
    }
    assert.equal(decoded,'*DEM-A74*');
    parent.updateWorldMatrix(true,true);
    const vertices=face.geometry.attributes.position,count=vertices.count/2;
    for(const i of [1,3,5]){
      const target=new THREE.Vector3().fromBufferAttribute(vertices,i).add(new THREE.Vector3().fromBufferAttribute(vertices,i+count)).multiplyScalar(.5);
      face.localToWorld(target);
      const normal=new THREE.Vector3().fromBufferAttribute(face.geometry.attributes.normal,i).transformDirection(face.matrixWorld);
      const eye=target.clone().addScaledVector(normal,.23);eye.y+=.2;
      ctx.camera.position.copy(eye);ctx.camera.lookAt(target);device.setRay();
      assert.equal(device.readTarget()?.product,product,'Readable curved segment '+i);
    }
    // Operator looking down at the bench, with the real camera-to-gun offset.
    const center=face.getWorldPosition(new THREE.Vector3());
    const normal=new THREE.Vector3(0,0,1).applyQuaternion(face.getWorldQuaternion(new THREE.Quaternion()));
    ctx.camera.position.copy(center).addScaledVector(normal,.32);ctx.camera.position.y+=.54;
    ctx.camera.lookAt(center);device.scan();
    assert(device.confirmedRead?.product===product,'The overhead reader captured the bottle on its work surface.');
    assert.equal(device.readFlash.parent,face);

    // The WMS photograph must use the same printed sleeve as this captured
    // unit. Helpers such as the confirmation flash stay outside the portrait.
    const materials=[];
    Object.assign(ctx.renderer,{getContext:()=>({isContextLost:()=>false}),
      getRenderTarget(){},getActiveCubeFace(){},getActiveMipmapLevel(){},setRenderTarget(){},readRenderTargetPixels(){},
      render(scene){scene.traverse(n=>{if(n.isMesh)materials.push(n.material);});},
      info:{autoReset:true,render:{}},xr:{enabled:false},shadowMap:{enabled:true}});
    device.catalogPhoto=()=>null;
    assert.equal(scannedPhoto(device,product,null,{name:'Botella'}).source,'model');
    assert(materials.includes(face.material));assert(!materials.includes(device.readFlash.material));
    Object.assign(product.object.userData,{editorRuntimeHelper:true,editorCollisionBody:true});
    materials.length=0;
    assert.equal(scannedPhoto(device,product,null,{name:'Botella de reposición'}).source,'model');
    assert(materials.includes(face.material));assert(!materials.includes(device.readFlash.material));
  }finally{device.dispose();}
});

test('both hands hold the handle, aim through the emitter and release cleanly even when the pointing ray diverges',()=>{
  const {createXRGrip,updateXRGrip,disposeXRGrip}=loadGrip(THREE);
  for(const handedness of ['left','right']){
    const {ctx,device,room,product,captured}=fixture();
    const rig=new THREE.Group(),controller=new THREE.Group(),renderer={xr:{getReferenceSpace:()=>({})}};
    const grip=createXRGrip(renderer,controller,0),source={handedness,gripSpace:{},gamepad:{buttons:[{value:0}]}};
    const matrix=new THREE.Matrix4().makeTranslation(0,-.051,0),frame={getPose:()=>({transform:{matrix:matrix.toArray()}})};
    room.add(rig);rig.add(controller,grip);controller.position.set(.46,.18,-.15);controller.rotation.y=-1;
    ctx.vrMode=true;ctx.handedness=handedness;ctx.raycontrol={controllers:[{controller,inputSource:source}]};
    const tick=()=>{updateXRGrip(renderer,controller,source,frame,1/72);device.mountTools();room.updateMatrixWorld(true);};
    const point=obj=>obj.getWorldPosition(new THREE.Vector3());
    try{
      for(let i=0;i<36;i++)tick();
      const gun=device.gun,skin=grip.xrInputVisual.skin;
      assert.equal(skin.pose.profile,'trigger');assert.equal(controller.userData.xrHeldObject.handle,gun.handle);
      assert(point(gun.handle).distanceTo(point(grip))<1e-6);
      assert(point(gun.handle).distanceTo(point(controller))>.3);
      assert(skin.pose.limits.every(n=>n>.5),'The fingers wrap around the handle, not around the barrel or laser.');
      const thumb=gun.handle.worldToLocal(point(skin.bones.get('thumb-tip')));
      assert(Math.abs(thumb.x)>.016&&Math.sign(thumb.x)===(handedness==='left'?1:-1));
      const index=skin.bones.get('index-finger-tip'),before=point(index),start=gun.trigger.position.z;
      source.gamepad.buttons[0].value=1;for(let i=0;i<24;i++)tick();
      assert(point(index).distanceTo(before)>.01&&gun.trigger.position.z>start);
      device.updateLaser(Date.now());assert(device.scan(controller));assert.deepEqual(captured,[product]);
      assert(device.ray.ray.origin.distanceTo(point(device.laser))<1e-6);
      assert(device.ray.ray.direction.distanceTo(new THREE.Vector3(0,0,-1))<1e-6);
      rig.position.set(.4,.8,1.2);rig.rotation.set(.18,.6,-.31);
      tick();device.drawLaser(Date.now());assert(!device.laserSpot.visible);
      assert(new THREE.Vector3(0,1,0).applyQuaternion(device.laser.quaternion).distanceTo(new THREE.Vector3(0,0,-1))<1e-6);
      for(let i=0;i<32;i++){
        matrix.makeRotationY(i*.14).setPosition(new THREE.Vector3(i*.005,.2,-.45));tick();
        assert(point(gun.handle).distanceTo(point(grip))<1e-6);
      }
      frame.getPose=()=>null;tick();device.updateLaser(Date.now()+500);
      assert(!gun.visible&&!device.laser.visible&&!device.scan(controller));assert(!controller.userData.xrHeldObject);
      frame.getPose=()=>({transform:{matrix:matrix.toArray()}});tick();
      assert(gun.visible);assert(point(gun.handle).distanceTo(point(grip))<1e-6);
      device.setScanner(false);assert(!controller.userData.xrHeldObject);
    }finally{device.dispose();disposeXRGrip(controller);}
  }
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
