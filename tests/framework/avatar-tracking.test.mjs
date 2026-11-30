import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),T=require('three');
const {capturePresence,captureXRBody,validPresence,HAND_JOINTS,BODY_JOINTS,XRHandMesh,PresenceAvatar,LocalDriverAvatar}=require('../support/load-room-presence.cjs');

function rimClearance(rig, wheel, part='legs', vertexFilter) {
 const inverse=new T.Matrix4().getInverse(wheel.object.matrixWorld),bind=new T.Vector4(),joint=new T.Vector4(),sum=new T.Vector4(),boneMatrix=new T.Matrix4();
 let gap=Infinity;
 for(const mesh of rig.parts.get(part)){
  if(!mesh.isSkinnedMesh)continue;
  mesh.skeleton.update();
  const attrs=mesh.geometry.attributes,transform=inverse.clone().multiply(mesh.matrixWorld).multiply(mesh.bindMatrixInverse);
  for(let i=0;i<attrs.position.count;i++){
   if(vertexFilter&&!vertexFilter(mesh,i))continue;
   bind.set(attrs.position.getX(i),attrs.position.getY(i),attrs.position.getZ(i),1).applyMatrix4(mesh.bindMatrix);
   sum.set(0,0,0,0);
   for(const accessor of ['getX','getY','getZ','getW']){
    const weight=attrs.skinWeight[accessor](i);if(!weight)continue;
    boneMatrix.fromArray(mesh.skeleton.boneMatrices,attrs.skinIndex[accessor](i)*16);
    sum.add(joint.copy(bind).applyMatrix4(boneMatrix).multiplyScalar(weight));
   }
   sum.applyMatrix4(transform);
   gap=Math.min(gap,Math.hypot(Math.hypot(sum.x,sum.y)-wheel.radius,sum.z)-wheel.tubeRadius);
  }
 }
 return gap;
}

test('a real forklift anchors all four human rigs to its pedals and wheel and follows the selected hydraulic lever',async()=>{
 const f=require('../legacy/test-vehicle-driving.js').setup(false);
 assert(f.driving.mount(f.record.id));
 try{
  const operator=f.driving.operatorPose(),state={...operator,seated:true,mode:'desktop',locomotion:'seated'};
  assert(validPresence(state));
  const far=structuredClone(state);far.cab.leftFoot[0]+=5;assert(!validPresence(far));
  const lever=f.driving.cab.controls.find(row=>row.kind==='lever'&&row.channel==='lift');
  f.driving.cab.showInput({lift:.7,brake:1,throttle:0});
  const active=f.driving.operatorPose();
  assert.notDeepEqual(active.cab.rightGrip,operator.cab.rightGrip);
  assert.notDeepEqual(active.cab.leftFoot,operator.cab.leftFoot);
  assert(new T.Vector3().fromArray(active.cab.rightGrip).distanceTo(lever.descriptor.grip.getWorldPosition(new T.Vector3()))<.05);
  for(const base of ['human-f07','human-f04','human-m04','human-m06']){
   const peer=new PresenceAvatar({displayName:'Operador',avatar:{base,bodyMode:'upper'}});
   await peer.rig.ready;assert(peer.receive({...state,...active}));
   peer.tick(null);
   assert(peer.rig.parts.get('legs').every(mesh=>mesh.visible));
   for(const [bone,key]of [['L Hand','leftGrip'],['R Hand','rightGrip'],['L Foot','leftFoot'],['R Foot','rightFoot']]){
    const position=peer.rig.bones.get('Bip01 '+bone).getWorldPosition(new T.Vector3());
    assert(position.distanceTo(new T.Vector3().fromArray(active.cab[key]))<.025,base+' '+bone);
   }
   const wheel=f.api.rig(f.record).controls.wheel;
   wheel.object.updateWorldMatrix(true,false);
   for(const mode of ['desktop','vr']){
    for(const pose of [operator,active]){
     peer.rig.root.position.fromArray(pose.position);
     peer.rig.update({seated:true,cab:pose.cab,mode,quaternion:new T.Quaternion().fromArray(pose.quaternion),hands:{}});
     const clearance=rimClearance(peer.rig,wheel);
     assert(Number.isFinite(clearance)&&clearance>.006,base+' '+mode+' rim clearance '+clearance.toFixed(4)+' m');
    }
   }
   peer.dispose();
  }
 }finally{f.driving.dispose();}
});
test('desktop cab animation keeps every avatar seated through both steering locks without stretching the sleeves',async()=>{
 const f=require('../legacy/test-vehicle-driving.js').setup(false);
 assert(f.driving.mount(f.record.id));
 const steering=f.driving.cab.controls.find(control=>control.kind==='wheel');
 const native=f.api.rig(f.record),wheel=native.controls.wheel;
 try{
  for(const base of ['human-f07','human-f04','human-m04','human-m06']){
   const local=new LocalDriverAvatar(f.ctx),user={id:base,avatar:{base,bodyMode:'upper'}};
   try{
    local.update(user,0);await local.rig.ready;
    const rig=local.rig,bone=name=>rig.bones.get('Bip01 '+name),previous={};
    for(let sample=0;sample<=96;sample++){
     // One turn in each direction, with the same continuous chassis motion
     // seen in advance/reverse and with a render cadence faster than 30 Hz.
     f.record.object.translateZ(sample<48?.021:-.021);
     f.record.object.rotateY(.012*Math.cos(sample*Math.PI/48));
     f.driving.cab.poseValue(steering,Math.sin(sample*Math.PI/48));
     f.driving.follow();
     local.update(user,1000+sample*1000/90);
     const {cab}=f.driving.operatorPose({exact:true});
     assert(bone('Pelvis').getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3().fromArray(cab.hips))<1e-5,
      base+' must move with the seat at every rendered frame');
     for(const side of ['left','right']){
      const prefix=side[0].toUpperCase()+' ',upper=bone(prefix+'UpperArm'),lower=bone(prefix+'Forearm'),wrist=bone(prefix+'Hand');
      assert(rig.parts.get(side+'Arm').every(mesh=>mesh.visible));
      assert(rig.parts.get(side+'Hand').every(mesh=>mesh.visible));
      for(const [parent,child] of [[upper,lower],[lower,wrist]]){
       const natural=rig.rest.get(parent).position.distanceTo(rig.rest.get(child).position)*rig.renderScale;
       const actual=parent.getWorldPosition(new T.Vector3()).distanceTo(child.getWorldPosition(new T.Vector3()));
       assert(Math.abs(actual-natural)<.001,base+' '+side+' must keep the native bone length');
      }
      const wristWorld=wrist.getWorldPosition(new T.Vector3());
      assert(wristWorld.distanceTo(new T.Vector3().fromArray(cab[side+'Grip']))<.001);
      const wristOnWheel=wheel.object.worldToLocal(wristWorld);
      assert(Math.abs(Math.hypot(wristOnWheel.x,wristOnWheel.y)-wheel.radius-.063)<.001);
      assert(Math.abs(wristOnWheel.z-.053)<.001);
      const fingerPoint=joint=>wheel.object.worldToLocal(bone(prefix+joint).getWorldPosition(new T.Vector3()));
      const knuckle=fingerPoint('Finger2'),tip=fingerPoint('Finger22');
      assert(knuckle.z>.01&&tip.z<-.012&&Math.abs(Math.hypot(tip.x,tip.y)-wheel.radius)<.04,
       base+' '+side+' fingers must wrap the real rim');
      const thumb=bone(prefix+'Finger02').getWorldPosition(new T.Vector3());
      assert(thumb.distanceTo(new T.Vector3().fromArray(cab.wheelGrips.thumbContacts[side]))<.004,
       base+' '+side+' thumb must rest against the rim as the operator turns');
      if(sample===0||sample===24||sample===72){
       const thumbSurface=rimClearance(rig,wheel,side+'Hand',(mesh,index)=>{
        const {skinIndex,skinWeight}=mesh.geometry.attributes;
        let influence=0;
        for(const accessor of ['getX','getY','getZ','getW']){
         const joint=mesh.skeleton.bones[skinIndex[accessor](index)];
         if((joint.userData.name||joint.name).startsWith('Bip01 '+prefix+'Finger0'))influence+=skinWeight[accessor](index);
        }
        return influence>.7;
       });
       assert(thumbSurface>-.003&&thumbSurface<.004,base+' '+side+' thumb skin must meet the rim surface');
       assert(rimClearance(rig,wheel,side+'Hand')>-.003,base+' '+side+' hand must clear the solid ring');
      }
      const rotation=lower.getWorldQuaternion(new T.Quaternion());
      if(previous[side])assert(rotation.angleTo(previous[side])<.09,base+' '+side+' forearm must turn continuously');
      previous[side]=rotation;
     }
     if(sample===24||sample===72)assert(rimClearance(rig,wheel)>.006);
    }
   }finally{local.dispose();}
  }
 }finally{f.driving.dispose();}
});
test('desktop operator reaches the lift lever and brake progressively in the moving cab',async()=>{
 const f=require('../legacy/test-vehicle-driving.js').setup(false);
 assert(f.driving.mount(f.record.id));
 const local=new LocalDriverAvatar(f.ctx),user={id:'operator',avatar:{base:'human-f07'}};
 try{
  local.update(user,0);await local.rig.ready;
  const keys=['leftFoot','rightGrip'];
  const relative=point=>f.api.rig(f.record).cabin.worldToLocal(new T.Vector3().fromArray(point));
  local.update(user,1000);
  const start=keys.map(key=>relative(local.rig.last.cab[key]));
  f.driving.cab.showInput({lift:.7,brake:1,throttle:0});
  const target=f.driving.operatorPose({exact:true}).cab;
  const targetContacts=keys.map(key=>relative(target[key]));
  for(let frame=1;frame<=25;frame++){
   f.record.object.position.z+=.019;f.record.object.rotateY(.01);f.driving.follow();
   local.update(user,1000+frame*1000/60);
   const displayed=keys.map(key=>relative(local.rig.last.cab[key]));
   if(frame===1)displayed.forEach((point,i)=>{
    assert(point.distanceTo(start[i])>.005&&point.distanceTo(start[i])<.032);
    assert(point.distanceTo(targetContacts[i])>.035);
   });
   if(frame===25)displayed.forEach((point,i)=>assert(point.distanceTo(targetContacts[i])<.001));
  }
 }finally{local.dispose();f.driving.dispose();}
});
test('looking down from the seat leaves the visible torso attached to its neutral neckline',async()=>{
 const f=require('../legacy/test-vehicle-driving.js').setup(false);
 assert(f.driving.mount(f.record.id));
 const local=new LocalDriverAvatar(f.ctx);
 try{
  for(const base of ['human-f04','human-f07','human-m04','human-m06']){
   const user={id:base,avatar:{base,appearance:{version:1,outfitStyle:'lab-coat',body:{build:.75,shoulders:-.55}}}};
   local.update(user,0);await local.rig.ready;local.update(user,100);
   const rig=local.rig,head=rig.bones.get('Bip01 Head'),neck=rig.bones.get('Bip01 Neck');
   const neutral=head.getWorldQuaternion(new T.Quaternion());
   for(const [pitch,yaw] of [[-.62,0],[-.95,.24],[-1.24,-.32]]){
    f.ctx.camera.rotation.set(pitch,yaw,0,'YXZ');
    local.update(user,200+Math.abs(pitch)*100);
    const inverseSeat=new T.Quaternion().fromArray(rig.last.cab.quaternion).inverse();
    const neckline=neck.getWorldPosition(new T.Vector3()).sub(rig.root.getWorldPosition(new T.Vector3())).applyQuaternion(inverseSeat);
    assert(neckline.y<-.085&&neckline.z>.085,base+' neckline must clear the cab camera');
    assert(head.getWorldQuaternion(new T.Quaternion()).angleTo(neutral)<1e-5,
     'Camera pitch must not pull the head-weighted neckline through the near plane');
    assert(rig.parts.get('head').every(mesh=>!mesh.visible));
    assert(rig.parts.get('torso').every(mesh=>mesh.visible));
   }
   rig.update({...rig.last,firstPerson:false});
   assert(head.getWorldQuaternion(new T.Quaternion()).angleTo(neutral)>.5);
   assert(rig.parts.get('head').every(mesh=>mesh.visible));
  }
 }finally{local.dispose();f.driving.dispose();}
});
test('a seated local XR sleeve joins the measured wrists on consecutive frames and releases lost tracking',async()=>{
 const f=require('../legacy/test-vehicle-driving.js').setup(false);
 assert(f.driving.mount(f.record.id));f.ctx.vrMode=true;
 const local=new LocalDriverAvatar(f.ctx),steering=f.driving.cab.controls.find(control=>control.kind==='wheel');
 const user={id:'cab-qa',avatar:{base:'human-f07',bodyMode:'upper'}};
 const tracks=['left','right'].map(side=>{
  const skin=new XRHandMesh(side),grip=new T.Group();
  f.ctx.cameraRig.add(skin.root);grip.xrInputVisual={skin};
  f.ctx.raycontrol.controllers.push({inputSource:{handedness:side,hand:{}},grip});
  return {side,skin,originalColor:skin.material.color.clone()};
 });
 try{
  local.update(user,0);await local.rig.ready;
  for(let frame=0;frame<15;frame++){
   f.driving.cab.poseValue(steering,Math.sin(frame*Math.PI/7));
   f.record.object.position.x+=.06;f.record.object.rotation.y+=.12;f.driving.follow();
   const {cab}=f.driving.operatorPose({exact:true});
   for(const {side,skin} of tracks){
    const point=new T.Vector3().fromArray(cab[side+'Grip']).add(new T.Vector3(0,Math.sin(frame*.6)*.035,0));
    const reference=f.ctx.cameraRig.worldToLocal(point);
    skin.tracked(new Map(HAND_JOINTS.map((name,i)=>[name,new T.Matrix4().makeTranslation(reference.x+i*.001,reference.y,reference.z)])));
   }
   local.update(user,100+frame*(1000/90));
   for(const {side,skin} of tracks){
    const wrist=local.rig.bones.get('Bip01 '+side[0].toUpperCase()+' Hand').getWorldPosition(new T.Vector3());
    const native=skin.bones.get('wrist').getWorldPosition(new T.Vector3());
    assert(wrist.distanceTo(native)<1e-6,'Use the exact measurement and current vehicle transform each frame.');
    assert(local.rig.parts.get(side+'Arm').some(mesh=>mesh.visible));
    assert(local.rig.parts.get(side+'Hand').every(mesh=>!mesh.visible));
    assert(skin.material.color.equals(new T.Color(local.rig.skinTone).convertSRGBToLinear()));
   }
  }
  tracks.forEach(({skin})=>{skin.root.visible=false;});local.update(user,300);
  for(const {skin,side,originalColor} of tracks){
   assert(local.rig.parts.get(side+'Arm').every(mesh=>!mesh.visible));
   assert(local.rig.parts.get(side+'Hand').every(mesh=>!mesh.visible));
   assert(skin.material.color.equals(originalColor));
  }
 }finally{
  local.dispose();tracks.forEach(({skin})=>skin.dispose());f.driving.dispose();
 }
});
test('flight swaps the humanoid for the drone and walking restores its rig',async()=>{
 const peer=new PresenceAvatar({displayName:'Piloto',avatar:{base:'human-f07'}});
 await peer.rig.ready;
 const pose={position:[0,3,0],quaternion:[0,0,0,1],mode:'desktop'};
 assert(peer.receive({...pose,locomotion:'fly'}));peer.tick(null);
 assert(peer.drone.object.visible&&!peer.rig.root.visible);
 peer.receive({...pose,active:false,locomotion:'fly'});peer.tick(null);assert(!peer.drone.object.visible);
 peer.receive({...pose,locomotion:'walk'});peer.tick(null);
 assert(!peer.drone&&peer.rig.root.visible);peer.dispose();
});

test('real hand skin, without gripSpace, preserves all fingers through a translated/rotated vehicle rig',async()=>{
 const scene=new T.Scene(),rig=new T.Group(),camera=new T.PerspectiveCamera();scene.add(rig);rig.add(camera);rig.position.set(4,.2,-8);rig.rotation.y=.7;camera.position.set(0,1.65,0);
 const skin=new XRHandMesh('left');rig.add(skin.root);const native=new Map();HAND_JOINTS.forEach((name,i)=>native.set(name,new T.Matrix4().compose(new T.Vector3(-.3+i*.002,1.2,-.4),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),i*.01),new T.Vector3(1,1,1))));skin.tracked(native);
 const grip=new T.Group();grip.visible=false;grip.xrInputVisual={skin};
 const ctx={vrMode:true,camera,cameraRig:rig,raycontrol:{controllers:[{inputSource:{handedness:'left'},grip}]}};
 const packet=capturePresence(ctx);assert(validPresence(packet));assert.equal(packet.left.source,'tracked');assert.equal(packet.left.joints.length,25);
 for(let i=0;i<25;i++){const expected=skin.bones.get(HAND_JOINTS[i]).getWorldPosition(new T.Vector3());assert(expected.distanceTo(new T.Vector3().fromArray(packet.left.joints[i]))<.0001);}
 const remote=new PresenceAvatar({displayName:'Manos reales',avatar:{base:'human-f07',bodyMode:'tracked'}});await remote.rig.ready;remote.receive(packet);remote.tick(null);scene.add(remote.object);scene.updateMatrixWorld(true);
 const received=remote.rig.remoteHands.left;assert(received&&received.root.visible);for(let i=0;i<25;i++){const target=new T.Vector3().fromArray(packet.left.joints[i]),actual=received.bones.get(HAND_JOINTS[i]).getWorldPosition(new T.Vector3());assert(actual.distanceTo(target)<.0001,HAND_JOINTS[i]);}
 skin.root.visible=false;const lost=capturePresence(ctx);assert(!lost.left);remote.receive(lost);remote.tick(null);assert(!received.root.visible,'Lost tracking must hide the stale hand.');
 skin.root.visible=true;skin.mode='controller';assert.equal(capturePresence(ctx).left.source,'controller');remote.dispose();skin.dispose();
});

test('optional body snapshots retain measured/emulated/unknown flags, transform with the rig, and clear on loss',()=>{
 const rig=new T.Group();rig.position.set(2,0,-3);const ctx={vrMode:true,cameraRig:rig,renderer:{xr:{getReferenceSpace:()=>({})}}},matrix=new T.Matrix4().makeTranslation(0,1,0).toArray();
 const body=new Map(BODY_JOINTS.map((name,i)=>[name,{name,index:i}]));
 captureXRBody(ctx,{body,getPose:space=>space.index===2?null:{transform:{matrix},emulatedPosition:space.index===0?false:space.index===1?true:undefined}});
 assert.equal(ctx.xrBodyPacket.joints[0][7],0);assert.equal(ctx.xrBodyPacket.joints[1][7],1);assert.equal(ctx.xrBodyPacket.joints[2],null);assert.equal(ctx.xrBodyPacket.joints[3][7],2);assert.deepEqual(ctx.xrBodyPacket.joints[0].slice(0,3),[2,1,-3]);
 const packet={position:[2,1.65,-3],quaternion:[0,0,0,1],mode:'vr',body:ctx.xrBodyPacket};assert(validPresence(packet));assert(Buffer.byteLength(JSON.stringify(packet))<14000);
 const malicious=structuredClone(packet);malicious.body.joints[0][7]=9;assert(!validPresence(malicious));malicious.body.joints[0][7]=0;malicious.body.joints[0][0]+=100;assert(!validPresence(malicious),'A peer cannot stretch a body across the facility.');captureXRBody(ctx,{body:null});assert.equal(ctx.xrBodyPacket,null);captureXRBody(ctx,{get body(){throw Error('Not available');}});assert.equal(ctx.xrBodyPacket,null);
});

test('XR head capture reads the measured matrix, never stale local ArrayCamera values; hidden sessions are inactive',()=>{
 const camera=new T.PerspectiveCamera(),head=new T.ArrayCamera();head.position.set(999,999,999);head.matrixWorld.compose(new T.Vector3(3,1.7,-4),new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),.6),new T.Vector3(1,1,1));const session={visibilityState:'visible'},ctx={camera,vrMode:true,renderer:{xr:{isPresenting:true,getCamera:()=>head,getSession:()=>session}}};
 const pose=capturePresence(ctx);assert.deepEqual(pose.position,[3,1.7,-4]);assert(pose.active);assert(Math.abs(pose.quaternion[1]-Math.sin(.3))<.0001);session.visibilityState='hidden';assert.equal(capturePresence(ctx).active,false);
});

test('all four local humans retain skin weights, licences, hashes and bounded embedded textures',()=>{
 const dir=new URL('../../packages/tools/collaboration/assets/humans/',import.meta.url),provenance=JSON.parse(fs.readFileSync(new URL('provenance.json',dir)));assert.equal(provenance.license,'MIT');assert(fs.readFileSync(new URL('LICENSE.md',dir),'utf8').includes('Copyright (c) 2020 Microsoft'));assert.equal(provenance.avatars.length,4);
 for(const avatar of provenance.avatars){const bytes=fs.readFileSync(new URL(avatar.file,dir));assert.equal(createHash('sha256').update(bytes).digest('hex'),avatar.sha256);assert(bytes.length<4*1024*1024);const json=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));assert(json.skins.length>=1);assert(json.skins.every(s=>s.joints.length>=70));assert(json.images.every(i=>i.bufferView!==undefined&&!i.uri));assert(json.meshes.every(m=>m.primitives.every(p=>p.attributes.JOINTS_0!==undefined&&p.attributes.WEIGHTS_0!==undefined)));assert(avatar.triangles<=12000);}
});

test('VR has no invented walking legs; complete mode only shows legs with valid device data',async()=>{
 const a=new PresenceAvatar({displayName:'Sin piernas inventadas',avatar:{base:'human-m04',bodyMode:'complete'}});await a.rig.ready;const pose={position:[0,1.65,0],quaternion:[0,0,0,1],mode:'vr'};a.receive(pose);a.tick(null);assert(a.rig.parts.get('legs').every(mesh=>!mesh.visible));a.receive({...pose,position:[2,1.2,0]});a.tick(null);assert(a.rig.parts.get('legs').every(mesh=>!mesh.visible));a.dispose();
});

test('repeated retargeting never mutates network hand targets or stretches wrist targets across the scene',async()=>{
 const avatar=new PresenceAvatar({displayName:'Objetivos inmutables',avatar:{base:'human-f07',bodyMode:'upper'}});await avatar.rig.ready;
 const pose={position:[-5,1.65,1],quaternion:[0,0,0,1],mode:'vr',left:{position:[-5.3,1.3,.6],quaternion:[0,0,0,1]},right:{position:[-4.7,1.3,.6],quaternion:[0,0,0,1]}};avatar.receive(pose);
 for(let i=0;i<120;i++)avatar.tick(null,1/60);
 for(const side of ['left','right']){assert.deepEqual(avatar.target.hands[side].position.toArray(),pose[side].position);assert(avatar.hands[side].getWorldPosition(new T.Vector3()).distanceTo(new T.Vector3().fromArray(pose[side].position))<1e-5);}
 avatar.dispose();
});
