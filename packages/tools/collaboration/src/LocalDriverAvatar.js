import * as THREE from 'three';
import {createAvatarRig} from './AvatarRig.js';
import {capturePresence} from './AvatarTracking.js';

export default class LocalDriverAvatar {
  constructor(ctx){this.ctx=ctx;this.lastUpdate=-Infinity;}
  update(user,time) {
    const ctx=this.ctx,driver=ctx.operatorVehicle;
    if(!driver||!user?.avatar||!ctx.scene||ctx.roomTransition){this.dispose();return;}
    if(time-this.lastUpdate<1000/30)return;
    this.lastUpdate=time;
    const pose=capturePresence(ctx);
    if(!pose?.cab||!pose.active){if(this.rig)this.rig.root.visible=false;return;}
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
    const hands={};
    for(const side of ['left','right'])if(pose[side])hands[side]={
      position:new THREE.Vector3().fromArray(pose[side].position),quaternion:new THREE.Quaternion().fromArray(pose[side].quaternion)
    };
    rig.root.position.fromArray(pose.position);
    rig.update({quaternion:new THREE.Quaternion().fromArray(pose.quaternion),mode:pose.mode,seated:true,cab:pose.cab,hands,firstPerson:ctx.vrMode||!driver.chase});
  }
  dispose(){if(this.rig)this.rig.dispose();this.rig=null;this.key=null;}
}
