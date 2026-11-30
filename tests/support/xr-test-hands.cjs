'use strict';

// Hardware boundary only: supply measured controller/grip poses, then let the
// real runtime enforce proximity, ownership, mass, collisions and release.
module.exports=THREE=>{
 // A failed identity assertion must not expand an entire connected factory.
 const inspect=Symbol.for('nodejs.util.inspect.custom');
 if(!THREE.Object3D.prototype[inspect])Object.defineProperty(THREE.Object3D.prototype,inspect,{configurable:true,value(){return this.type+'('+this.uuid+', '+JSON.stringify(this.name)+')';}});
 const worldPosition=(hand,point)=>{if(hand.parent){hand.parent.updateWorldMatrix(true,false);hand.position.copy(hand.parent.worldToLocal(point.clone()));}else hand.position.copy(point);};
 function track(f,hand){
  if(!hand.parent)f.scene.add(hand);
  if(!hand.userData.gripObject){const grip=new THREE.Group();grip.name='Test tracked grip';hand.add(grip);hand.userData.gripObject=grip;}
  hand.visible=hand.userData.gripObject.visible=true;
  const input=f.ctx.raycontrol;input.controllers=input.controllers||[];
  let data=input.controllers.find(entry=>entry.controller===hand);
  if(!data){data={controller:hand,enabled:true,inputSource:{handedness:'right',targetRayMode:'tracked-pointer'}};input.controllers.push(data);}
  data.grip=hand.userData.gripObject;f.runtime.bindProductGrip(data);return data;
 }
 function touch(f,product,hand){
  track(f,hand);product.object.updateWorldMatrix(true,false);
  const point=product.bounds.getCenter(new THREE.Vector3());point.z=product.bounds.max.z+.025/Math.max(Math.abs(product.scale.z),1e-6);point.applyMatrix4(product.object.matrixWorld);
  worldPosition(hand,point);hand.quaternion.set(0,0,0,1);f.scene.updateMatrixWorld(true);return hand;
 }
 function moveCenter(f,product,hand,target){
  f.scene.updateMatrixWorld(true);const grip=hand.userData.gripObject||hand,binding=product.directGrips&&product.directGrips.get(hand);
  if(!binding)throw Error('The test hand must hold the product before carrying it.');
  const offset=product.bounds.getCenter(new THREE.Vector3()).applyMatrix4(binding.offset).applyQuaternion(grip.getWorldQuaternion(new THREE.Quaternion()));
  const point=hand.getWorldPosition(new THREE.Vector3()).add(target.clone().sub(offset).sub(grip.getWorldPosition(new THREE.Vector3())));
  worldPosition(hand,point);f.scene.updateMatrixWorld(true);
 }
 return{track,touch,moveCenter};
};
