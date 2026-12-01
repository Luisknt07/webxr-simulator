'use strict';
const massProperties=require('../../../../../packages/physics/shared/product-mass.cjs');
// Bounded contact model for manually driven trucks. SI units; the configured
// capacity remains the hydraulic limit. Custody is committed by VehicleRuntime.
function create(T,api){
 const rt=api.runtime,V=()=>new T.Vector3(),Q=()=>new T.Quaternion(),M=()=>new T.Matrix4(),clamp=T.Math.clamp;
 const model={};
 model.enabled=record=>{const v=record.components.vehicle;return v.config.naturalHandling!==false&&!!api.rig(record).forks&&!['cart','tow'].includes(v.config.family)&&(v.driving||rt.ctx.drivingVehicle===record.id);};
 model.factor=record=>{const v=record.components.vehicle,m=v.entry&&rt.productMetadata(v.entry.product);return m?1/(1+.7*m.mass/Math.max(1,api.capacity(v,m))):1;};
 model.inertiaFactor=record=>{const v=record.components.vehicle,m=v.entry?rt.productMetadata(v.entry.product).mass:0,self=v.config.vehicleMassKg||3200;return self/(self+m);};
 model.turnFactor=record=>{
  const v=record.components.vehicle;if(!v.entry)return 1;const p=v.entry.product,m=rt.productMetadata(p).mass,self=v.config.vehicleMassKg||3200;
  const center=massProperties.center(T,rt,p).applyMatrix4(p.object.matrixWorld),height=(self*.55+m*Math.max(.1,center.y-v.originWorld.y))/(self+m);
  return Math.min(1,.65/Math.max(.1,height));
 };
 model.impact=(record,movement,speed,dt,input={})=>{
  if(!model.enabled(record)||movement.lengthSq()<1e-10||speed<.001)return false;const v=record.components.vehicle,parts=api.mechanismBoxes(record),body=api.bodyBox(record),direction=movement.clone().setY(0).normalize(),self=v.config.vehicleMassKg||3200;
  for(const p of rt.products.values()){
   if(p.vehicleOwnerId||p.robotOwnerId||p.heldBy||p.packedInto||p.robotReservedBy||p.vehicleReservedBy||p.item&&p.item.beltId||!api.compatible(p)||rt.manualProducts.settings(p).mode==='fixed')continue;
   const box=p.bounds.clone().applyMatrix4(p.object.matrixWorld),center=box.getCenter(V());if(Math.abs(box.min.y-v.originWorld.y)>.08||center.sub(body.getCenter(V())).dot(direction)<=0)continue;
   // Only wood/cargo contact transmits force. Empty entry space is not solid.
   if(![body,...parts.forks].some(part=>{const probe=part.clone().expandByScalar(.008);return box.intersectsBox(probe)&&api.productIntersectsBox(p,p.object.matrixWorld,probe);}))continue;
   const owner=rt.records.get(p.item&&p.item.palletOwnerId||p.sourceEntry&&p.sourceEntry.ownerId);
   if(owner&&(!owner.components.palletQueue||owner.components.palletQueue.rack||!rt.palletQueueRuntime.canPickup(p)))continue;
   // A light tine touch stops the truck without ejecting stored cargo from
   // its bay. Only a substantial collision can dislodge an unrestrained load.
   if(owner&&speed<1.2){api.warn(record,'Contacto leve con el pallet. Suelta el acelerador y comprueba el apoyo de ambas horquillas.');return false;}
   const mass=rt.productMetadata(p).mass,velocity=p.freeMotion&&p.freeMotion.velocity||V(),closing=Math.max(0,speed-velocity.dot(direction));
   // The truck already stops at contact. Do not turn the requested motor
   // torque into repeated kicks on a much lighter stationary pallet.
   const change=Math.min(.12,closing*.2*self/(self+mass));
   if(change<.002)return false;
   if(owner){rt.palletQueueRuntime.picked(p);if(p.item.palletOwnerId)return false;api.clearLock(p);}
   p.directVelocity=velocity.clone().addScaledVector(direction,change).clampLength(0,.2);p.directAngular=p.freeMotion&&p.freeMotion.angular?p.freeMotion.angular.clone():V();rt.manualProducts.fall(p);rt.invalidateCollision(p.object);
   api.warn(record,'Contacto con un pallet: se desplaza según su masa y el rozamiento del suelo. Detente y alinea los huecos.');return true;
  }
  return false;
 };
 model.before=(record,input,dt)=>{
  if(!model.enabled(record)||!api.operational(record.components.vehicle))return;
  const v=record.components.vehicle;if(Math.abs(v.actualSpeed)>.06||Math.abs(input.lift)<.01||rt.time<(v.contactProbeAt||0))return;v.contactProbeAt=rt.time+1/12;
  const travel=v.config.liftSpeed*dt+.003;
  if(!v.entry&&input.lift>0){
   const tool=api.rig(record).forks.getWorldPosition(V());let closest=null;
   for(const p of rt.products.values()){if(p.object.getWorldPosition(V()).distanceTo(tool)>v.config.forkLength+1)continue;const belt=p.item&&rt.records.get(p.item.beltId),conveyor=belt&&belt.components.conveyor;if(conveyor&&api.compatible(p)){const metrics=api.dockingMetrics(record,p);if(metrics&&metrics.aligned&&metrics.insertion.actualM>.02&&conveyor.running){rt.setVariable(belt.id,'running',false);rt.event(record.id,'vehicle-loading-interlock','Banda detenida por presencia de horquillas. Reiníciala desde CONTROL después de retirar la carga.');}}
    const contact=api.forkCandidate(record,p);if(contact&&contact.engage<=travel&&(!closest||contact.distance<closest.distance))closest=contact;}
   if(closest)api.pickup(record,closest.product,false);
  }else if(v.entry&&input.lift<0){
   const plan=api.releasePlan(record);if(!plan.ready)return;
   const current=v.entry.product.object.getWorldPosition(V()),desired=V().setFromMatrixPosition(plan.matrix);
   // No magnetic placement: only the last physical millimetres of lowering.
   if(Math.abs(current.y-desired.y)<=travel)api.release(record,undefined,false);
  }
 };
 model.lose=(record,state,force,reason)=>{
  const v=record.components.vehicle,entry=v.entry;if(!entry)return;const p=entry.product,tool=api.rig(record).forks,matrix=p.object.matrixWorld.clone(),q=tool.getWorldQuaternion(Q());
  api.clearLock(p);(rt.document.getRoot(rt.roomId)||rt.ctx.scene).add(p.object);rt.setProductMatrix(p,matrix);entry.ownerId='';v.entry=null;v.queue=[];v.loadMatrix=null;v.loadDynamics=null;v.lostLoads=(v.lostLoads||0)+1;
  p.directVelocity=state.velocity.clone().add(new T.Vector3(state.vx,0,state.vz).applyQuaternion(q)).clampLength(0,5);
  // Gravity and real fork contacts supply the tipping moment. Adding a fixed
  // spin here made a small loss of support look like a launched pallet.
  p.directAngular=V();p.unstableCargo=true;
  rt.manualProducts.fall(p);p.freeMotion.forkIgnore={object:tool,until:rt.time+.4};rt.invalidateCollision(p.object);api.warn(record,reason);rt.event(record.id,'vehicle-load-lost',reason);
  if(rt.vehicleTraining&&rt.vehicleTraining.onCollision)rt.vehicleTraining.onCollision(record);
 };
 model.after=(record,input,dt)=>{
  if(!model.enabled(record))return;const v=record.components.vehicle;if(!v.entry){v.loadDynamics=null;v.loadContact=null;return;}
  if(!(dt>0))return;
  const p=v.entry.product,tool=api.rig(record).forks;tool.updateWorldMatrix(true,false);const q=tool.getWorldQuaternion(Q()),metadata=rt.productMetadata(p),localCenter=massProperties.center(T,rt,p),center=localCenter.clone().applyMatrix4(v.loadMatrix);
  let s=v.loadDynamics;const fresh=!s||s.id!==v.entry.id;if(fresh)s=v.loadDynamics={id:v.entry.id,last:V(),velocity:V(),vx:0,vz:0,unsafe:0,slip:0};
  // Sample the supported centre, including angular acceleration, but subtract
  // its own relative slip so sliding cannot feed back as fictitious inertia.
  const anchor=center.clone();anchor.z-=s.slip;const point=anchor.applyMatrix4(tool.matrixWorld);
  const velocity=fresh?new T.Vector3(0,0,v.actualSpeed).applyQuaternion(record.object.getWorldQuaternion(Q())):point.clone().sub(s.last).divideScalar(dt),teleported=!fresh&&point.distanceTo(s.last)>.5,acceleration=fresh?V():velocity.clone().sub(s.velocity).divideScalar(dt);s.last.copy(point);
  if(teleported){s.velocity.set(0,0,0);s.vx=s.vz=0;return;}
  const inverse=q.clone().inverse(),gravity=new T.Vector3(0,-9.81,0).applyQuaternion(inverse),inertia=acceleration.applyQuaternion(inverse).multiplyScalar(-1),force=gravity.clone().add(inertia),normal=Math.max(.1,-force.y),settings=rt.manualProducts.settings(p),muStatic=clamp(settings.friction*.7,0,1.2),muKinetic=muStatic*.78;
  // Open longitudinal pockets allow sliding. Transverse runners initially
  // resist side translation; their two-tine support polygon governs tipping.
  const beforeBox=p.bounds.clone().applyMatrix4(v.loadMatrix);let slide=0;const steps=Math.max(1,Math.ceil(dt/(1/120))),step=dt/steps;
  for(let i=0;i<steps;i++){
   const prior=s.vz;if(Math.abs(prior)<.003&&Math.abs(force.z)<=muStatic*normal)s.vz=0;else{const az=force.z-muKinetic*normal*Math.sign(Math.abs(prior)>.003?prior:force.z);s.vz=clamp(prior+az*step,-2.5,2.5);if(prior&&Math.sign(prior)!==Math.sign(s.vz)&&Math.abs(force.z)<=muStatic*normal)s.vz=0;}
   slide+=(prior+s.vz)*.5*step;
  }
  // The heel/backrest is a physical stop for rearward motion.
  if(slide<0&&beforeBox.min.z+slide<.008){slide=Math.min(0,.008-beforeBox.min.z);s.vz=0;}
  const previous=v.loadMatrix.clone();v.loadMatrix.elements[14]+=slide;
  if(Math.abs(slide)>.000001&&!api.carry(record,true)){v.loadMatrix.copy(previous);api.carry(record,false);s.vz=0;slide=0;}s.slip+=slide;
  const box=p.bounds.clone().applyMatrix4(v.loadMatrix);center.copy(localCenter).applyMatrix4(v.loadMatrix);
  const pockets=api.productPockets(p),base=(p.manualBaseBounds||p.bounds).clone();if(pockets)base.max.y=pockets.maxY;
  const supportY=base.applyMatrix4(v.loadMatrix).max.y,height=Math.max(.04,center.y-supportY),zmpX=center.x+height*force.x/normal,zmpZ=center.z+height*force.z/normal;
  const left=v.config.forkSpread/2+v.config.forkWidth/2,back=Math.max(.02,box.min.z),front=Math.min(v.config.forkLength,box.max.z),margin=Math.min(left-Math.abs(zmpX),zmpZ-back,front-zmpZ),ratio=metadata.mass/Math.max(1,api.capacity(v,metadata));
  s.unsafe=margin<-.04?s.unsafe+dt:Math.max(0,s.unsafe-dt*2);s.velocity.copy(velocity);v.loadCenter=center.z;
  v.loadContact={massKg:metadata.mass,normalN:metadata.mass*normal,capacityKg:api.capacity(v,metadata),slipM:s.slip,speedMps:s.vz,marginM:margin,centerM:center.toArray(),friction:muStatic,stability:margin<0?'unstable':Math.abs(s.vz)>.025?'sliding':ratio>.9?'near-capacity':'supported',hydraulicFactor:model.factor(record),inertiaFactor:model.inertiaFactor(record),turnFactor:model.turnFactor(record)};
  if(s.unsafe>.4||center.z>v.config.forkLength+.015||center.z<-.02){model.lose(record,s,force,'Carga perdida: el centro de presión salió del apoyo de las horquillas. Frena, baja y asegura la zona.');return;}
  if(Math.abs(s.vz)>.04)api.warn(record,'La carga se desliza: reduce la velocidad, baja y corrige la inclinación del mástil.');
  else if(margin<.035)api.warn(record,'Apoyo reducido: centra e introduce más las horquillas antes de transportar.');
 };
 return model;
}
module.exports={create};
