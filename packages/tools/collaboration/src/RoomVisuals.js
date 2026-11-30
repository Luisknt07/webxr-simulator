import * as THREE from 'three';
import {productIdentity} from '../../../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import {validPose} from './PresenceAvatar.js';

// Ephemeral visuals only. Durable queues, mass, custody, collisions and machine
// state still come from the host's authenticated Studio checkpoints/actions.
export default class RoomVisuals {
 constructor(studio){this.studio=studio;this.targets=new Map();this.sequence=0;this.cursor=0;this.vehicleCursor=0;this.lastSend=0;this.matrix=new THREE.Matrix4();this.scale=new THREE.Vector3();}
 clear(){this.targets.clear();this.lastSend=0;this.lastFast=0;this.fastCursor=0;this.cursor=0;this.vehicleCursor=0;this.stream=null;this.supportsGrabs=false;}
 drives(id){const target=this.targets.get('p:'+id);return this.studio.roomMedia.status==='connected'&&!!target&&performance.now()-target.at<2000;}
 receive(value,stream='legacy'){
  if(!value||value.version!==undefined&&value.version!==1||!Number.isSafeInteger(value.sequence)||value.sequence<0||!Array.isArray(value.items)||value.items.length>8)return;
  this.supportsGrabs=value.grabProtocol===1;
  if(this.stream!==stream){this.targets.clear();this.stream=stream;}
  for(const item of value.items){if(!item||!['p','v'].includes(item.kind)||typeof item.id!=='string'||item.id.length>200||!validPose(item))continue;
   if(item.scale!==undefined&&(!Array.isArray(item.scale)||item.scale.length!==3||item.scale.some(n=>!Number.isFinite(n)||Math.abs(n)<.0001||Math.abs(n)>1000)))continue;
   const key=item.kind+':'+item.id,old=this.targets.get(key);if(old&&old.sequence>=value.sequence)continue;
   if(!old&&this.targets.size>=4096)continue;
   const pose={};if(item.kind==='v'&&item.pose&&typeof item.pose==='object')for(const name of ['lift','tilt','sideShift','reach','turret','steer'])if(Number.isFinite(item.pose[name])&&Math.abs(item.pose[name])<1000)pose[name]=item.pose[name];
   if(item.releaseSequence!==undefined&&(!Number.isSafeInteger(item.releaseSequence)||item.releaseSequence<0))continue;
   this.targets.set(key,{...item,pose,sequence:value.sequence,at:performance.now(),position:new THREE.Vector3().fromArray(item.position),quaternion:new THREE.Quaternion().fromArray(item.quaternion).normalize()});
  }
 }
 tick(delta=1/60){
  const studio=this.studio,room=studio.room,media=studio.roomMedia,runtime=studio.editor.simulation;if(!room||!runtime||!media||media.status!=='connected')return;
  const now=performance.now(),sample=(kind,id,object,pose)=>{object.updateWorldMatrix(true,false);const p=object.getWorldPosition(new THREE.Vector3()),q=object.getWorldQuaternion(new THREE.Quaternion()),scale=object.getWorldScale(new THREE.Vector3()),round=n=>Math.round(n*10000)/10000;return{kind,id,position:p.toArray().map(round),quaternion:q.toArray().map(round),scale:scale.toArray().map(round),...(pose?{pose}: {})};};
  if(room.role==='host'){
   const fast=now-(this.lastFast||0)>=50,normal=now-this.lastSend>=100;if(!fast&&!normal)return;const items=[],products=Array.from(runtime.products.values()),moving=products.filter(p=>p.heldBy||p.freeMotion),fastSet=new Set();
   if(fast){this.lastFast=now;const count=Math.min(24,moving.length);for(let i=0;i<count;i++){const product=moving[((this.fastCursor||0)+i)%moving.length];items.push({...sample('p',productIdentity(product),product.object),held:!!product.heldBy,releaseSequence:product.replicationReleaseSequence||0});fastSet.add(product);}this.fastCursor=moving.length?((this.fastCursor||0)+count)%moving.length:0;}
   if(normal){this.lastSend=now;const vehicles=Array.from(runtime.records.values()).filter(record=>record.components.vehicle),vehicleBudget=Math.min(24,vehicles.length);for(let i=0;i<vehicleBudget;i++){const record=vehicles[(this.vehicleCursor+i)%vehicles.length];items.push(sample('v',record.id,record.object,{...record.components.vehicle.pose}));}this.vehicleCursor=vehicles.length?(this.vehicleCursor+vehicleBudget)%vehicles.length:0;
    const rest=products.filter(p=>!fastSet.has(p)),budget=Math.min(96-items.length,rest.length);for(let i=0;i<budget;i++){const product=rest[(this.cursor+i)%rest.length];items.push({...sample('p',productIdentity(product),product.object),held:!!product.heldBy,releaseSequence:product.replicationReleaseSequence||0});}this.cursor=rest.length?(this.cursor+budget)%rest.length:0;}
   const sequence=++this.sequence;for(let i=0;i<items.length;i+=6){const sent=media.publish({version:1,grabProtocol:1,sequence,items:items.slice(i,i+6)},'st.visual.v1');if(sent)sent.catch(()=>{});}return;
  }
  const products=new Map();runtime.products.forEach(p=>products.set(productIdentity(p),p));
  for(const [key,target]of this.targets){
   if(now-target.at>2000){this.targets.delete(key);continue;}const product=target.kind==='p'?products.get(target.id):null,record=target.kind==='v'?runtime.records.get(target.id):null,object=product&&product.object||record&&record.object;
   const grabs=studio.sharedGrabs,release=grabs&&grabs.releasing.get(target.id),released=release&&Number.isSafeInteger(release.sequence)&&Number.isSafeInteger(target.releaseSequence)&&target.releaseSequence>=release.sequence&&target.held===false;
   if(!object||product&&(product.heldBy||grabs&&(grabs.local.has(target.id)||grabs.pending.has(target.id)||release&&!released)))continue;
   const alpha=1-Math.exp(-(target.held?42:24)*Math.min(.1,Math.max(0,delta)));object.updateWorldMatrix(true,false);const position=object.getWorldPosition(new THREE.Vector3()),quaternion=object.getWorldQuaternion(new THREE.Quaternion());
   if(product&&position.distanceToSquared(target.position)<1e-10&&quaternion.angleTo(target.quaternion)<1e-5&&(!target.scale||object.getWorldScale(this.scale).distanceToSquared(new THREE.Vector3().fromArray(target.scale))<1e-10))continue;
   if(position.distanceToSquared(target.position)>9)position.copy(target.position);else position.lerp(target.position,alpha);quaternion.slerp(target.quaternion,alpha).normalize();
   if(product){if(target.scale)this.scale.fromArray(target.scale);else object.matrixWorld.decompose(new THREE.Vector3(),new THREE.Quaternion(),this.scale);runtime.setProductMatrix(product,this.matrix.compose(position,quaternion,this.scale));}
   else{object.position.copy(object.parent?object.parent.worldToLocal(position):position);if(object.parent)quaternion.premultiply(object.parent.getWorldQuaternion(new THREE.Quaternion()).inverse());object.quaternion.copy(quaternion);if(target.scale){object.scale.fromArray(target.scale);if(object.parent)object.scale.divide(object.parent.getWorldScale(new THREE.Vector3()));}object.updateMatrix();if(runtime.vehicleRuntime)runtime.vehicleRuntime.applyPose(record,{...record.components.vehicle.pose,...target.pose},false);}
  }
 }
}
