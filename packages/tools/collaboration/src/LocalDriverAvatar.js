import * as THREE from 'three';
import {createAvatarRig} from './AvatarRig.js';
import {capturePresence} from './AvatarTracking.js';
import {GLOVE_SURFACES} from '../shared/avatar-appearance.cjs';

const contactSpeeds=[['leftFoot',1.45],['rightGrip',1.6]];

export default class LocalDriverAvatar {
  constructor(ctx){this.ctx=ctx;this.handColors=new Map();this.contacts=new Map();}
  matchHands(pose, surface) {
    const active=new Set();
    if(this.ctx.vrMode&&pose&&surface)for(const data of this.ctx.raycontrol?.controllers||[]){
      if(!pose[data.inputSource?.handedness])continue;
      const material=data.grip?.xrInputVisual?.skin?.material;
      if(!material?.color)continue;
      active.add(material);
      let saved=this.handColors.get(material);
      if(!saved){saved={color:material.color.clone(),roughness:material.roughness,surface:null};this.handColors.set(material,saved);}
      if(saved.surface!==surface){material.color.set(surface.color).convertSRGBToLinear();material.roughness=surface.roughness;saved.surface=surface;}
    }
    for(const [material,saved] of this.handColors)if(!active.has(material)){
      material.color.copy(saved.color);material.roughness=saved.roughness;this.handColors.delete(material);
    }
  }
  moveContacts(cab, driverId, time) {
    if(this.driverId!==driverId)this.contacts.clear();
    const dt=Math.min(.1,Math.max(0,(time-this.contactTime)/1000))||0;
    this.driverId=driverId;
    this.contactTime=time;
    const origin=new THREE.Vector3().fromArray(cab.hips);
    const orientation=new THREE.Quaternion().fromArray(cab.quaternion).normalize(),inverse=orientation.clone().inverse();
    const adjusted={...cab};
    // Only transitions between controls need easing. Work in cab coordinates
    // so brisk steering or reversing never puts the body behind the seat.
    for(const [key,speed] of contactSpeeds){
      const target=new THREE.Vector3().fromArray(cab[key]).sub(origin).applyQuaternion(inverse);
      const previous=this.contacts.get(key)||target.clone();
      const distance=previous.distanceTo(target);
      if(distance>1e-6)previous.lerp(target,Math.min(1,speed*dt/distance));
      this.contacts.set(key,previous);
      adjusted[key]=previous.clone().applyQuaternion(orientation).add(origin).toArray();
    }
    if(cab.wheelGrips){
      const distance=new THREE.Vector3().fromArray(adjusted.rightGrip).distanceTo(new THREE.Vector3().fromArray(cab.wheelGrips.rightWrist));
      adjusted.wheelGrips={...cab.wheelGrips,rightWeight:Math.max(0,1-distance/.09)};
    }
    return adjusted;
  }
  update(user,time) {
    const ctx=this.ctx,driver=ctx.operatorVehicle;
    if(!driver||!user?.avatar||!ctx.scene||ctx.roomTransition){
      this.disposeRig();
      const gloves=ctx.vrMode&&!ctx.roomTransition&&GLOVE_SURFACES[user?.avatar?.appearance?.gloves];
      this.matchHands(gloves?capturePresence(ctx,{wristOnly:true}):null,gloves);
      return;
    }
    const pose=capturePresence(ctx,{wristOnly:true});
    if(!pose?.cab||!pose.active){if(this.rig)this.rig.root.visible=false;this.contacts.clear();this.matchHands();return;}
    const key=user.id+':'+JSON.stringify(user.avatar);
    if(this.key!==key){
      this.dispose();this.key=key;
      this.rig=createAvatarRig(user.avatar);
      this.rig.root.name='Operador local en cabina';
      Object.assign(this.rig.root.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
      ctx.scene.add(this.rig.root);
    }
    const rig=this.rig;rig.root.visible=rig.status==='ready';
    if(!rig.root.visible)return;
    this.matchHands(pose,rig.handSurface);
    const hands={};
    for(const side of ['left','right'])if(pose[side])hands[side]={
      position:new THREE.Vector3().fromArray(pose[side].position),quaternion:new THREE.Quaternion().fromArray(pose[side].quaternion)
    };
    rig.root.position.fromArray(pose.position);
    const cab=this.moveContacts(pose.cab,driver.id,time);
    rig.update({quaternion:new THREE.Quaternion().fromArray(pose.quaternion),mode:pose.mode,seated:true,cab,hands,firstPerson:ctx.vrMode||!driver.chase});
  }
  disposeRig(){this.contacts.clear();if(this.rig)this.rig.dispose();this.rig=null;this.key=null;}
  dispose(){this.matchHands();this.disposeRig();}
}
