import meeting from '../shared/meeting-seats.cjs';
import * as THREE from 'three';
import {acquireHuman,humanChoice} from './HumanAvatarAssets.js';
import XRHandMesh from '../../../render-three/src/XRHandMesh.js';
import {HAND_JOINTS,BODY_JOINTS} from './AvatarTracking.js';
import {createHumanAppearance} from './HumanAvatarAppearance.js';
import {GLOVE_SURFACES} from '../shared/avatar-appearance.cjs';

const UP=new THREE.Vector3(0,1,0),SIDE=new THREE.Vector3(1,0,0),vector=row=>new THREE.Vector3().fromArray(row);
const seatedLean=new THREE.Quaternion().setFromAxisAngle(SIDE,-.13);
// Only this remote skin is retargeted. Device input and collisions are untouched.
export function createAvatarRig(config={}){
 const root=new THREE.Group(),head=new THREE.Group(),torso=new THREE.Group(),hands={left:new THREE.Group(),right:new THREE.Group()};root.add(head,torso,hands.left,hands.right);
 const rig={root,head,torso,hands,status:'loading',model:null,disposed:false,remoteHands:{},parts:new Map(),bones:new Map(),rest:new Map(),last:null};
 const choice=humanChoice(config),mode=['tracked','upper','complete'].includes(config.bodyMode)?config.bodyMode:'upper';
 const origin=new THREE.Vector3(),modified=new Set(),jointPosition=new THREE.Vector3(),jointRotation=new THREE.Quaternion(),one=new THREE.Vector3(1,1,1);
 const wheelHands={};
 // A marker is only a temporary loading/error fallback. Every profile loads
 // one of the shipped humans, including legacy identity/capsule appearances.
 const markerMaterial=new THREE.MeshStandardMaterial({color:config.bodyColor||'#5cead5',roughness:.85,metalness:0});markerMaterial.color.convertSRGBToLinear();
 const markerGeometry=new THREE.SphereBufferGeometry(1,12,8),markers=[];
 const marker=(parent,scale,y=0)=>{const mesh=new THREE.Mesh(markerGeometry,markerMaterial);mesh.scale.fromArray(scale);mesh.position.y=y;mesh.raycast=()=>{};parent.add(mesh);markers.push(mesh);return mesh;};
 marker(head,[.12,.15,.12],-.04);const neutralTorso=marker(torso,[.22,.27,.13],-.43);for(const side of ['left','right'])marker(hands[side],[.055,.065,.055]);
 const clearMarkers=()=>{if(!markers.length)return;for(const mesh of markers)mesh.parent.remove(mesh);markers.length=0;markerGeometry.dispose();markerMaterial.dispose();};
 function updateMarkers(state){
  const q=state.quaternion||new THREE.Quaternion(),yaw=new THREE.Quaternion().setFromAxisAngle(UP,new THREE.Euler().setFromQuaternion(q,'YXZ').y);head.quaternion.copy(q);torso.quaternion.copy(yaw);neutralTorso.visible=mode!=='tracked';root.updateWorldMatrix(true,false);root.getWorldPosition(origin);
  for(const side of ['left','right']){const target=state.hands&&state.hands[side];hands[side].visible=!!target;if(target){hands[side].position.copy(target.position).sub(origin);hands[side].quaternion.copy(target.quaternion);}}
 }
 const bone=name=>rig.bones.get('Bip01 '+name),relative=p=>p.clone().sub(origin);
 function setWorld(b,p,q){
  if(!b)return;b.parent.updateWorldMatrix(true,false);const parentInverse=new THREE.Matrix4().getInverse(b.parent.matrixWorld);
  if(p)b.position.copy(p.clone().applyMatrix4(root.matrixWorld).applyMatrix4(parentInverse));
  if(q){const world=root.getWorldQuaternion(new THREE.Quaternion()).multiply(q);b.quaternion.copy(b.parent.getWorldQuaternion(new THREE.Quaternion()).inverse().multiply(world));}modified.add(b);b.updateWorldMatrix(false,false);
 }
 function restPoint(b,yaw){return rig.rest.get(b).position.clone().multiplyScalar(rig.renderScale||1).applyQuaternion(yaw);}
 function aim(b,child,from,to,yaw){if(!b||!child)return;const axis=rig.rest.get(child).position.clone().sub(rig.rest.get(b).position).applyQuaternion(yaw).normalize(),direction=to.clone().sub(from).normalize();const q=new THREE.Quaternion().setFromUnitVectors(axis,direction).multiply(yaw.clone().multiply(rig.rest.get(b).quaternion));setWorld(b,from,q);}
 function show(part,visible){for(const mesh of rig.parts.get(part)||[])mesh.visible=visible;}
 function calibrateWheelHand(side){
  const prefix=side==='left'?'L ':'R ',rest=name=>rig.rest.get(bone(prefix+name));
  const wrist=rest('Hand'),index=rest('Finger1'),middle=rest('Finger2'),ring=rest('Finger3'),little=rest('Finger4');
  if(!wrist||!index||!middle||!ring||!little)return;
  const along=middle.position.clone().lerp(ring.position,.5).sub(wrist.position).normalize();
  const thumb=index.position.clone().sub(little.position);
  thumb.addScaledVector(along,-thumb.dot(along)).normalize();
  const normal=new THREE.Vector3().crossVectors(along,thumb);
  const inverseFrame=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(along,thumb,normal)).inverse();
  normal.multiplyScalar(side==='left'?-1:1);
  const joints=[];
  for(const finger of ['1','2','3','4'])for(const [suffix,next,angle] of [['','1',1.2],['1','2',.85]]){
   const name='Finger'+finger+suffix,current=rest(name),child=rest('Finger'+finger+next);
   if(!current||!child)continue;
   const axis=child.position.clone().sub(current.position).cross(normal).normalize().applyQuaternion(current.quaternion.clone().inverse());
   joints.push({bone:bone(prefix+name),axis,angle});
  }
  wheelHands[side]={offset:inverseFrame.multiply(wrist.quaternion),joints,thumb:['Finger0','Finger01','Finger02'].map(name=>bone(prefix+name))};
 }
 function opposeThumb(hand,wrist,orientation,contact,weight){
  const [base,joint,tip]=hand.thumb;
  if(!contact||!base||!joint||!tip)return;
  const start=relative(base.getWorldPosition(new THREE.Vector3()));
  const end=relative(tip.getWorldPosition(new THREE.Vector3())).lerp(relative(vector(contact)),weight);
  const direction=end.clone().sub(start),reach=direction.length();
  if(reach<1e-5)return;
  direction.divideScalar(reach);
  const first=rig.rest.get(base).position.distanceTo(rig.rest.get(joint).position)*rig.renderScale;
  const second=rig.rest.get(joint).position.distanceTo(rig.rest.get(tip).position)*rig.renderScale;
  const length=THREE.Math.clamp(reach,Math.abs(first-second)+.001,first+second-.001);
  const bend=relative(joint.getWorldPosition(new THREE.Vector3())).sub(start);
  bend.addScaledVector(direction,-bend.dot(direction)).normalize();
  const along=(first*first-second*second+length*length)/(2*length);
  const middle=start.clone().addScaledVector(direction,along).addScaledVector(bend,Math.sqrt(Math.max(0,first*first-along*along)));
  const thumbEnd=start.clone().addScaledVector(direction,length);
  const handRotation=orientation.clone().multiply(rig.rest.get(wrist).quaternion.clone().inverse());
  aim(base,joint,start,middle,handRotation);
  aim(joint,tip,middle,thumbEnd,handRotation);
 }
 function gripWheel(side,forearm,wrist,from,to,grips){
  const hand=wheelHands[side],rotation=grips?.[side],weight=side==='right'?grips?.rightWeight??1:1;
  if(!hand||!rotation||weight<.001)return;
  const inverseRoot=root.getWorldQuaternion(new THREE.Quaternion()).inverse();
  const current=inverseRoot.clone().multiply(wrist.getWorldQuaternion(new THREE.Quaternion()));
  const resolved=current.clone().slerp(new THREE.Quaternion().fromArray(rotation).multiply(hand.offset),weight);
  // Share axial rotation with the forearm, keeping the elbow and wrist on
  // their solved points and avoiding all of the twist at the sleeve seam.
  const axis=to.clone().sub(from).normalize();
  const relative=resolved.clone().multiply(current.inverse());
  const twist=2*Math.atan2(relative.x*axis.x+relative.y*axis.y+relative.z*axis.z,relative.w);
  const angle=THREE.Math.clamp(Math.atan2(Math.sin(twist),Math.cos(twist)),-.95,.95);
  const forearmRotation=inverseRoot.multiply(forearm.getWorldQuaternion(new THREE.Quaternion()));
  setWorld(forearm,null,new THREE.Quaternion().setFromAxisAngle(axis,angle).multiply(forearmRotation));
  setWorld(wrist,null,resolved);
  const turn=new THREE.Quaternion();
  for(const joint of hand.joints){
   joint.bone.quaternion.multiply(turn.setFromAxisAngle(joint.axis,joint.angle*weight));
   modified.add(joint.bone);
  }
  opposeThumb(hand,wrist,resolved,grips.thumbContacts?.[side],weight);
 }
 function reset(){for(const b of modified){const r=rig.rest.get(b);b.position.copy(r.localPosition);b.quaternion.copy(r.localQuaternion);b.scale.copy(r.localScale);}modified.clear();rig.model.position.set(0,0,0);rig.model.quaternion.set(0,0,0,1);root.updateWorldMatrix(true,true);root.getWorldPosition(origin);}
 rig.profile=config;
 rig.ready=acquireHuman(choice.id).then(async resource=>{
  if(rig.disposed){resource.release();return;}rig.resource=resource;rig.model=resource.model;root.add(rig.model);root.updateWorldMatrix(true,true);
  rig.model.traverse(o=>{
   if(o.isBone){rig.bones.set(o.userData.name||o.name,o);rig.rest.set(o,{position:o.getWorldPosition(new THREE.Vector3()).sub(root.getWorldPosition(new THREE.Vector3())),quaternion:root.getWorldQuaternion(new THREE.Quaternion()).inverse().multiply(o.getWorldQuaternion(new THREE.Quaternion())),localPosition:o.position.clone(),localQuaternion:o.quaternion.clone(),localScale:o.scale.clone()});}
   if(o.isMesh){let parent=o;while(parent&&!parent.userData.avatarPart)parent=parent.parent;const part=parent&&parent.userData.avatarPart||o.name;if(!rig.parts.has(part))rig.parts.set(part,[]);rig.parts.get(part).push(o);}
  });
  if(!bone('Head')||!bone('L UpperArm')||!bone('R UpperArm'))throw Error('El modelo humano no tiene el esqueleto esperado.');
  for(const side of ['left','right'])calibrateWheelHand(side);
  rig.eyeInHead=root.getWorldPosition(new THREE.Vector3()).applyMatrix4(new THREE.Matrix4().getInverse(bone('Head').matrixWorld));
  rig.appearance=createHumanAppearance(rig.model,choice.id,{anchor:head});await rig.appearance.ready;if(rig.disposed)return rig;
  clearMarkers();rig.status='ready';rig.customize(rig.profile);if(rig.last)rig.update(rig.last);return rig;
 }).catch(error=>{if(rig.resource){rig.resource.release();rig.resource=null;}if(!rig.disposed){rig.status='error';rig.error='No se pudo cargar el avatar. Vuelve a elegirlo en Mi avatar.';}return rig;});
 function styleHand(hand){const surface=rig.handSurface||{color:choice.skin,roughness:.58};hand.material.color.set(surface.color).convertSRGBToLinear();hand.material.roughness=surface.roughness;}
 rig.customize=profile=>{
  rig.profile=profile;if(!rig.appearance||rig.status!=='ready')return;
  const appearance=rig.appearance.apply(profile.appearance);
  rig.skinTone=appearance.skinTone==='original'?choice.skin:appearance.skinTone;
  rig.handSurface=GLOVE_SURFACES[appearance.gloves]||{color:rig.skinTone,roughness:.58};
  for(const hand of Object.values(rig.remoteHands))styleHand(hand);
 };
 rig.update=state=>{
  rig.last=state;if(!rig.model||rig.status!=='ready'){updateMarkers(state);return;}
  // Desktop collision/navigation uses a 1.6 m eye height. Keep the original
  // proportions while placing the soles at that same floor, including men.
  rig.renderScale=state.mode==='vr'?1:1.6/choice.eyeHeight;rig.model.scale.setScalar(rig.renderScale);reset();
  const q=state.quaternion||new THREE.Quaternion(),euler=new THREE.Euler().setFromQuaternion(q,'YXZ'),yaw=new THREE.Quaternion().setFromAxisAngle(UP,euler.y),body=state.body&&state.body.joints;
  const joint=name=>{const row=body&&body[BODY_JOINTS.indexOf(name)];return row?relative(vector(row)):null;};
  const cab=state.seated&&state.cab,hips=joint('hips'),chest=joint('chest');
  const seatRotation=cab?new THREE.Quaternion().fromArray(cab.quaternion).normalize():null;
  const place=state.seated&&!cab&&!body&&state.position?.isVector3?
    state.meetingPlace||meeting.seats[meeting.seatIndex({seated:true,position:state.position.toArray()})]:null;
  let bodyRotation=seatRotation?seatRotation.clone().multiply(seatedLean):yaw;
  const seatedYaw=place?new THREE.Quaternion().setFromAxisAngle(UP,place.yaw):null;
  if(place)bodyRotation=seatedYaw.clone().multiply(new THREE.Quaternion().setFromAxisAngle(SIDE,-.18));
  const lShoulder=joint('left-arm-upper'),rShoulder=joint('right-arm-upper');
  if(lShoulder&&rShoulder){const across=rShoulder.clone().sub(lShoulder);if(across.length()>.12&&across.length()<.9)bodyRotation=new THREE.Quaternion().setFromAxisAngle(UP,Math.atan2(-across.z,across.x));}
  if(state.mode!=='vr'&&!body&&state.movement&&Number.isFinite(state.movement.yaw)&&!state.seated){const turn=Math.atan2(Math.sin(state.movement.yaw-euler.y),Math.cos(state.movement.yaw-euler.y));bodyRotation.setFromAxisAngle(UP,euler.y+Math.max(-1,Math.min(1,turn)));}
  const pelvis=bone('Pelvis'),neck=bone('Neck');
  const seatOffset=cab?relative(vector(cab.hips)).sub(restPoint(pelvis,bodyRotation)):new THREE.Vector3();
  if(place)seatOffset.set(0,.59-origin.y,-.024).applyQuaternion(seatedYaw).sub(restPoint(pelvis,bodyRotation));
  const unadjusted=b=>restPoint(b,bodyRotation).add(seatOffset);
  let trunkAdjustment=null,trunkHeight=0;
  const pelvisHeight=rig.rest.get(pelvis)?.position.y;
  if(seatRotation&&state.firstPerson&&neck){
   // Tall rigs can place the neck in the cab camera even after hiding the head.
   // Recline the upper spine around the anchored hips in the seat's frame.
   const n=unadjusted(neck).applyQuaternion(seatRotation.clone().inverse());
   const drop=THREE.Math.clamp(n.y+.092,0,.14),back=THREE.Math.clamp(.090-n.z,0,.14);
   if(drop>.002||back>.002){
    trunkAdjustment=new THREE.Vector3(0,-drop,back).applyQuaternion(seatRotation);
    trunkHeight=Math.max(.20,rig.rest.get(neck).position.y-pelvisHeight);
   }
  }
  const posedRest=b=>{
   const position=unadjusted(b);
   if(trunkAdjustment){const fraction=THREE.Math.clamp((rig.rest.get(b).position.y-pelvisHeight)/trunkHeight,0,1);position.addScaledVector(trunkAdjustment,fraction);}
   return position;
  };
  rig.model.position.copy(seatOffset);rig.model.quaternion.copy(bodyRotation);root.updateWorldMatrix(true,true);
  if(trunkAdjustment)for(const name of ['Spine','Spine1','Spine2','Neck']){const upper=bone(name);if(upper)setWorld(upper,posedRest(upper),null);}
  if(hips&&chest&&hips.distanceTo(chest)>.15&&hips.distanceTo(chest)<.9){
   bodyRotation=new THREE.Quaternion().setFromUnitVectors(UP,chest.clone().sub(hips).normalize()).multiply(bodyRotation);
   for(const name of ['Pelvis','Spine','Spine1','Spine2']){const b=bone(name),rest=rig.rest.get(b),a=(rest.position.y-rig.rest.get(bone('Pelvis')).position.y)/Math.max(.01,rig.rest.get(bone('Spine2')).position.y-rig.rest.get(bone('Pelvis')).position.y),p=hips.clone().lerp(chest,Math.max(0,Math.min(1,a)));setWorld(b,p,bodyRotation.clone().multiply(rest.quaternion));}
  }
  const h=bone('Head'),headRest=rig.rest.get(h);
  // The torso retains skin weights from the neck/head seam. Keep that seam
  // in its seated pose when the driver looks through the first-person camera.
  if(!cab||!state.firstPerson)setWorld(h,cab?posedRest(h):state.mode==='vr'?headRest.position.clone().applyQuaternion(q):null,q.clone().multiply(headRest.quaternion));
  head.quaternion.copy(q);torso.quaternion.copy(bodyRotation);
  const vr=state.mode==='vr';head.visible=!state.firstPerson;head.scale.setScalar(rig.renderScale);show('head',!state.firstPerson);show('torso',!!cab||mode!=='tracked');let legs=!vr||!!place;
  if(vr&&mode==='complete'&&hips){legs=true;for(const s of ['left','right'])if(!joint(s+'-upper-leg')||!joint(s+'-lower-leg')||!joint(s+'-foot-ankle'))legs=false;}
  show('legs',mode==='complete'&&legs);
  if(!vr&&mode!=='tracked')show('legs',true);
  if(cab){
   show('legs',true);
   for(const side of ['left','right']){
    const prefix=side==='left'?'L ':'R ',thigh=bone(prefix+'Thigh'),calf=bone(prefix+'Calf'),foot=bone(prefix+'Foot');
    const start=posedRest(thigh),desired=relative(vector(cab[side+'Foot'])),direction=desired.clone().sub(start);
    const upperLength=rig.rest.get(thigh).position.distanceTo(rig.rest.get(calf).position)*rig.renderScale;
    const lowerLength=rig.rest.get(calf).position.distanceTo(rig.rest.get(foot).position)*rig.renderScale;
    const distance=Math.max(.05,Math.min(upperLength+lowerLength-.001,direction.length()));
    direction.normalize();
    const bend=new THREE.Vector3(side==='left'?-.15:.15,.65,-1).applyQuaternion(bodyRotation);
    bend.addScaledVector(direction,-bend.dot(direction)).normalize();
    const along=(upperLength**2-lowerLength**2+distance**2)/(2*distance);
    const knee=start.clone().addScaledVector(direction,along).addScaledVector(bend,Math.sqrt(Math.max(0,upperLength**2-along**2)));
    const ankle=start.clone().addScaledVector(direction,distance);
    aim(thigh,calf,start,knee,bodyRotation);aim(calf,foot,knee,ankle,bodyRotation);
    setWorld(foot,ankle,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),-.12).premultiply(bodyRotation).multiply(rig.rest.get(foot).quaternion));
   }
  }
  if(legs&&body)for(const s of ['left','right']){const prefix=s==='left'?'L ':'R ',a=joint(s+'-upper-leg'),b=joint(s+'-lower-leg'),c=joint(s+'-foot-ankle');if(a&&b&&c){aim(bone(prefix+'Thigh'),bone(prefix+'Calf'),a,b,bodyRotation);aim(bone(prefix+'Calf'),bone(prefix+'Foot'),b,c,bodyRotation);}}
  const movement=state.movement||{},stride=!vr&&!body&&!state.seated?Math.min(1,Math.max(0,movement.speed||0)/1.4):0,phase=Number.isFinite(movement.phase)?movement.phase:0,time=Number.isFinite(movement.time)?movement.time:0;
  // Locomotion is an explicitly represented animation for desktop/mobile.
  // Measured XR/body joints and wrist targets always take precedence.
  if((!vr||place)&&!body&&!cab)for(const s of ['left','right']){const prefix=s==='left'?'L ':'R ',cycle=phase+(s==='left'?0:Math.PI),swing=Math.sin(cycle)*.36*stride,knee=Math.max(0,-Math.sin(cycle))*.6*stride+(state.seated?1.35:0),thigh=swing+(place?1.53:state.seated?1.25:0);for(const [name,angle]of [['Thigh',thigh],['Calf',thigh-knee],['Foot',0]]){const b=bone(prefix+name);if(b)setWorld(b,null,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0),angle).premultiply(bodyRotation).multiply(rig.rest.get(b).quaternion));}}
  for(const s of ['left','right']){
   const prefix=s==='left'?'L ':'R ',sign=s==='left'?-1:1,upper=bone(prefix+'UpperArm'),lower=bone(prefix+'Forearm'),wrist=bone(prefix+'Hand'),goal=state.hands&&state.hands[s];
   const shoulder=joint(s+'-arm-upper')||posedRest(upper);let elbow=joint(s+'-arm-lower'),hand=goal?relative(goal.position):cab&&!vr?relative(vector(cab[s+'Grip'])):joint(s+'-hand-wrist');
   const a=rig.rest.get(upper).position.distanceTo(rig.rest.get(lower).position)*rig.renderScale,b=rig.rest.get(lower).position.distanceTo(rig.rest.get(wrist).position)*rig.renderScale;
   if(place&&!hand)hand=new THREE.Vector3(sign*.17,.821-origin.y,-.505).applyQuaternion(seatedYaw);
   if(!hand)hand=shoulder.clone().add(new THREE.Vector3(sign*(.035+.005*Math.sin(time*1.6)), -(a+b)*.93, -.025+Math.sin(phase+(s==='left'?Math.PI:0))*.18*stride+.008*Math.sin(time*1.6)).applyQuaternion(bodyRotation));
   const unit=hand.clone().sub(shoulder).normalize(),maximum=a+b-(cab?.002:.001);
   if(unit.lengthSq()<1e-8)unit.set(0,-1,0).applyQuaternion(bodyRotation);
   if((cab||place)&&goal)shoulder.addScaledVector(unit,THREE.Math.clamp(hand.distanceTo(shoulder)-maximum,0,.042));
   const distance=hand.distanceTo(shoulder),reachable=cab?(!goal||distance<=maximum+.002):!!place&&!goal||distance<1.25*(a+b);
   if(!elbow){
    const bend=((cab||place)?new THREE.Vector3(sign*.46,-1,.24):new THREE.Vector3(sign*.75,-.3,.65)).applyQuaternion(bodyRotation);
    bend.addScaledVector(unit,-bend.dot(unit)).normalize();
    const minimum=cab?Math.max(.03,Math.abs(a-b)+.002):.03;
    const length=THREE.Math.clamp(distance,minimum,maximum),along=(a*a-b*b+length*length)/(2*length);
    elbow=shoulder.clone().addScaledVector(unit,along).addScaledVector(bend,Math.sqrt(Math.max(0,a*a-along*along)));
    if((cab||place)&&!goal)hand=shoulder.clone().addScaledVector(unit,length);
   }
   show(s+'Arm',(!!cab||mode!=='tracked')&&reachable&&(!vr||!!place||!!goal||!!body));aim(upper,lower,shoulder,elbow,bodyRotation);aim(lower,wrist,elbow,hand,bodyRotation);
   // The native XR mesh determines the visible wrist position. Joining the
   // sleeve here avoids a gap even when the device is close to full extension.
   if(place&&!goal){
    const finger=bone(prefix+'Finger2')||bone(prefix+'Finger1');
    if(finger)aim(wrist,finger,hand,hand.clone().add(new THREE.Vector3(-sign*.2,-.04,-1).applyQuaternion(seatedYaw)),seatedYaw);
   }else if(goal||cab&&!vr)setWorld(wrist,hand,null);
   if(cab&&!vr&&!goal)gripWheel(s,lower,wrist,elbow,hand,cab.wheelGrips);
   const handNode=hands[s];handNode.position.copy(hand);if(goal)handNode.quaternion.copy(goal.quaternion);show(s+'Hand',!goal&&(!vr||!!place)&&(!!cab||mode!=='tracked'));
   let remote=rig.remoteHands[s];
   if(goal&&goal.joints&&!state.firstPerson){
    if(!remote){remote=rig.remoteHands[s]=new XRHandMesh(s);styleHand(remote);remote.networkMatrices=new Map(HAND_JOINTS.map(name=>[name,new THREE.Matrix4()]));root.add(remote.root);}
    HAND_JOINTS.forEach((name,i)=>{const row=goal.joints[i];jointPosition.fromArray(row).sub(origin);jointRotation.fromArray(row,3);remote.networkMatrices.get(name).compose(jointPosition,jointRotation,one);});remote.tracked(remote.networkMatrices);handNode.visible=true;
   }else{if(remote)remote.root.visible=false;handNode.visible=!!goal;}
   // Legacy peers have a wrist target, but no invented finger gestures.
   if(goal&&!goal.joints&&!state.firstPerson){show(s+'Hand',true);setWorld(wrist,hand,bodyRotation.clone().multiply(rig.rest.get(wrist).quaternion));}
  }
  rig.appearance.syncVisibility(!!cab);
  root.updateWorldMatrix(true,true);head.position.copy(rig.eyeInHead).applyMatrix4(h.matrixWorld);root.worldToLocal(head.position);root.updateWorldMatrix(true,true);
 };
 rig.dispose=()=>{if(rig.disposed)return;rig.disposed=true;clearMarkers();for(const s of Object.keys(rig.remoteHands))rig.remoteHands[s].dispose();if(rig.appearance)rig.appearance.dispose();if(rig.resource)rig.resource.release();if(root.parent)root.parent.remove(root);};
 return rig;
}
