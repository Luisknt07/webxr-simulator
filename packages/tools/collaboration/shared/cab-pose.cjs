'use strict';

const POINTS=['hips','leftFoot','rightFoot','leftGrip','rightGrip'];
function normalizeCabPose(value,eyes) {
  if(!value||typeof value!=='object'||!Array.isArray(eyes))return null;
  const {quaternion}=value;
  if(!Array.isArray(quaternion)||quaternion.length!==4||!quaternion.every(Number.isFinite)||Math.abs(Math.hypot(...quaternion)-1)>.01)return null;
  const result={quaternion:quaternion.slice()};
  for(const key of POINTS){
    const p=value[key];
    if(!Array.isArray(p)||p.length!==3||!p.every(n=>Number.isFinite(n)&&Math.abs(n)<=10000)||Math.hypot(p[0]-eyes[0],p[1]-eyes[1],p[2]-eyes[2])>1.8)return null;
    result[key]=p.slice();
  }
  return result;
}
module.exports={normalizeCabPose};
