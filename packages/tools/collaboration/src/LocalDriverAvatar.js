import * as THREE from 'three';
import {createAvatarRig} from './AvatarRig.js';
import {capturePresence} from './AvatarTracking.js';

export default class LocalDriverAvatar {
  constructor(ctx){this.ctx=ctx;this.lastUpdate=-Infinity;this.handColors=new Map();}
  matchHands(pose, tone) {
    const active=new Set();
    if(this.ctx.vrMode&&pose&&tone)for(const data of this.ctx.raycontrol?.controllers||[]){
      if(!pose[data.inputSource?.handedness])continue;
      const material=data.grip?.xrInputVisual?.skin?.material;
      if(!material?.color)continue;
      active.add(material);
      let saved=this.handColors.get(material);
      if(!saved){saved={color:material.color.clone(),tone:null};this.handColors.set(material,saved);}
      if(saved.tone!==tone){material.color.set(tone).convertSRGBToLinear();saved.tone=tone;}
    }
    for(const [material,saved] of this.handColors)if(!active.has(material)){
      material.color.copy(saved.color);this.handColors.delete(material);
    }
  }
  update(user,time) {
    const ctx=this.ctx,driver=ctx.operatorVehicle;
    if(!driver||!user?.avatar||!ctx.scene||ctx.roomTransition){this.dispose();return;}
    if(!ctx.vrMode&&time-this.lastUpdate<1000/30)return;
    this.lastUpdate=time;
    const pose=capturePresence(ctx,{wristOnly:true});
    if(!pose?.cab||!pose.active){if(this.rig)this.rig.root.visible=false;this.matchHands();return;}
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
    this.matchHands(pose,rig.skinTone);
    const hands={};
    for(const side of ['left','right'])if(pose[side])hands[side]={
      position:new THREE.Vector3().fromArray(pose[side].position),quaternion:new THREE.Quaternion().fromArray(pose[side].quaternion)
    };
    rig.root.position.fromArray(pose.position);
    rig.update({quaternion:new THREE.Quaternion().fromArray(pose.quaternion),mode:pose.mode,seated:true,cab:pose.cab,hands,firstPerson:ctx.vrMode||!driver.chase});
  }
  dispose(){this.matchHands();if(this.rig)this.rig.dispose();this.rig=null;this.key=null;}
}
