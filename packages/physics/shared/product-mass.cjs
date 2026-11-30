'use strict';
// Centre in the original actor's local coordinates; never changes its pivot.
function center(T,runtime,p){
 const bounds=p.bounds,metadata=runtime.productMetadata(p),result=bounds.getCenter(new T.Vector3()),members=p.sourceEntry&&p.sourceEntry.members;
 if(p.manualBaseBounds&&members&&members.length){
  const inverse=new T.Matrix4().getInverse(p.object.matrixWorld),weighted=new T.Vector3();let cargoMass=0;
  for(const member of members){const child=member.product||member.archivedProduct;if(!child)continue;const mass=runtime.productMetadata(child).mass;weighted.addScaledVector(child.bounds.getCenter(new T.Vector3()).applyMatrix4(inverse.clone().multiply(child.object.matrixWorld)),mass);cargoMass+=mass;}
  const tare=Math.max(0,metadata.mass-cargoMass);weighted.addScaledVector(p.manualBaseBounds.getCenter(new T.Vector3()),tare);
  if(cargoMass+tare>0)return weighted.divideScalar(cargoMass+tare);
 }
 return result;
}
module.exports={center};
