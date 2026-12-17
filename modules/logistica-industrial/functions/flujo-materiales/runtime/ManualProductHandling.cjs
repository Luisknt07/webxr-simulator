'use strict';
const packingBox=require('../../../../../packages/physics/shared/packing-box.cjs');

// Native product custody stays in SimulationRuntime. This bounded, 60 Hz
// contact solver adds direct rigid grips, loose-body motion and open packing.
function create(THREE,runtime){
 const V=()=>new THREE.Vector3(),Q=()=>new THREE.Quaternion(),M=()=>new THREE.Matrix4(),Y=new THREE.Vector3(0,1,0);
 const world=object=>{object.updateWorldMatrix(true,false);return object.matrixWorld.clone();};
 const size=p=>p.bounds.getSize(V()).multiply(p.scale).toArray().map(Math.abs);
 const visible=o=>{for(;o;o=o.parent)if(!o.visible)return false;return true;};
 const boundsOf=object=>{object.updateWorldMatrix(true,true);const inverse=M().getInverse(object.matrixWorld),box=new THREE.Box3();object.traverse(node=>{if(!node.geometry||node.userData.editorGeometryReplaced)return;if(!node.geometry.boundingBox)node.geometry.computeBoundingBox();box.union(node.geometry.boundingBox.clone().applyMatrix4(M().multiplyMatrices(inverse,node.matrixWorld)));});return box;};
 const helper={runtime,free:new Set(),sleeping:new Set(),pending:new Map(),signals:new Map(),armed:new Map(),origins:new Map(),proxies:new Map(),scanAt:0};
 const waitForOpenHand=new WeakSet();
 helper.inputBlocked=()=>{
  const ctx=runtime.ctx, visibility=ctx.raycontrol?.inputSession?.visibilityState;
  return ctx.raycontrol?.enabled===false||ctx.studioMenuOpen||ctx.publicDialogOpen||ctx.voicePanelOpen||
   ctx.workshopToolActive||ctx.drivingVehicle||ctx.editor?.active||Boolean(visibility&&visibility!=='visible');
 };
 helper.resetHandActivation=(onlyHand=null)=>{
  for(const [product,grip] of helper.pending)if(!onlyHand||grip.controller===onlyHand)helper.pending.delete(product);
  for(const row of runtime.ctx.raycontrol?.controllers||[]){
   const hand=row.controller,contact=hand?.userData.xrHandContact;
   if(!contact||onlyHand&&hand!==onlyHand)continue;
   helper.armed.set(hand,false);
   if(contact.grasping||contact.pinching)waitForOpenHand.add(hand);
  }
 };
 const physicsProfiles=require('../../../../../packages/physics/shared/object-physics.cjs');
 helper.rigidWorld=require('../../../../../packages/physics/runtime/RigidProductWorld.cjs').create(THREE,runtime,helper);
 helper.settings=p=>physicsProfiles.resolve(Object.assign({},p.sourceEntry&&p.sourceEntry.spec,p.object.userData.sourceProduct,p.record&&p.record.components.product&&p.record.components.product.config),runtime.productMetadata(p));
 const clock=()=>typeof performance!=='undefined'?performance.now()/1000:Date.now()/1000;
 helper.resetMotion=p=>{p.motionSample={matrix:world(p.object),time:runtime.time,wall:clock()};p.directVelocity=V();p.directAngular=V();};
 helper.sampleMotion=p=>{
  const current=world(p.object),now=clock(),last=p.motionSample;if(!last){helper.resetMotion(p);return;}
  const beforeQ=Q(),afterQ=Q();last.matrix.decompose(V(),beforeQ,V());current.decompose(V(),afterQ,V());
  const simElapsed=runtime.time-last.time,elapsed=simElapsed>1e-6?simElapsed:now-last.wall,translation=V().setFromMatrixPosition(current).sub(V().setFromMatrixPosition(last.matrix)),delta=afterQ.multiply(beforeQ.inverse()).normalize();
  if(translation.lengthSq()<1e-12&&1-Math.abs(delta.w)<1e-10){if(elapsed>.12){p.directVelocity.set(0,0,0);p.directAngular.set(0,0,0);}return;}
  const seconds=Math.max(1/120,Math.min(.2,elapsed));p.directVelocity.lerp(translation.divideScalar(seconds).clampLength(0,6),.65);
  if(delta.w<0){delta.x*=-1;delta.y*=-1;delta.z*=-1;delta.w*=-1;}const angle=2*Math.acos(Math.min(1,delta.w)),axis=V().set(delta.x,delta.y,delta.z);if(axis.lengthSq()>1e-12)axis.normalize().multiplyScalar(Math.min(12,angle/seconds));p.directAngular.lerp(axis,.65);p.motionSample={matrix:current,time:runtime.time,wall:now};
 };
 const packingInterior=bounds=>{
  const inner=bounds.clone(),size=inner.getSize(V()),wall=Math.max(.006,Math.min(size.x,size.z)*.065);
  inner.min.add(new THREE.Vector3(wall,size.y*.085,wall));inner.max.add(new THREE.Vector3(-wall,-.006,-wall));
  return inner;
 };
 const packingLimit=32;
 helper.enablePacking=p=>{
  if(p.packing)return;
  p.packing={inner:packingInterior(p.bounds),items:new Map(),limit:packingLimit};
  const entry=helper.ensureEntry(p);
  if(!Array.isArray(entry.members)){entry.members=[];entry.units=0;}
  entry.load.containerTare??=p.classification.mass;
 };
 helper.register=p=>{
  // Keep the authored basis, not the last pose left by a falling rigid body.
  // It is plain Matrix4 state and survives ordinary execution checkpoints.
  if(!p.restMatrix)p.restMatrix=world(p.object);
  if(p.record)helper.origins.set(p.object,{parent:p.object.parent,index:p.object.parent&&p.object.parent.children.indexOf(p.object),matrix:p.object.matrix.clone(),auto:p.object.matrixAutoUpdate});
  const c=p.record&&p.record.components.product&&p.record.components.product.config;
  if(c&&c.packingEnabled)helper.enablePacking(p);
  const settings=helper.settings(p);if(settings.mode==='dynamic'&&settings.startAwake)helper.fall(p);
 };
 helper.policy=p=>{
  if(packingBox.isClosed(p.packedInto?.packing))return{allowed:false,reason:p.packedInto.packing.sealed?'Retira la cinta y abre las solapas de la caja.':'Abre las solapas de la caja para retirar el producto.'};
  const m=runtime.productMetadata(p),s=size(p),span=Math.max(...s),pallet=m.loadMode==='pallet'||m.productType==='pallet'||m.productType==='cage';
  const settings=helper.settings(p);if(settings.mode==='fixed'||!settings.grabbable)return{allowed:false,reason:'Este objeto está anclado o tiene el agarre desactivado.'};
  if(pallet&&(m.units>1||p.sourceEntry&&p.sourceEntry.members&&p.sourceEntry.members.length))return{allowed:false,reason:'Pallet cargado: utiliza el montacargas. Puedes retirar las cajas accesibles.'};
  if(m.mass>25||span>1.4)return{allowed:false,reason:'Esta carga requiere equipo de manutención por su masa o tamaño.'};
  return{allowed:true,two:m.mass>8||span>.45,mass:m.mass};
 };
 helper.pose=(controller,input='pinch')=>{
  if(!controller)return null;
  const contact=controller.userData.xrHandContact,grip=controller.userData.gripObject;
  if(contact){
   if(!contact.valid||!grip||!grip.visible)return null;
   if(input==='grasp'&&contact.graspMatrix){
    const palm=M().fromArray(contact.graspMatrix);
    if(grip.parent)palm.premultiply(world(grip.parent));
    return palm;
   }
   if(input!=='grasp'&&contact.pinchValid===false)return null;
  }
  if(grip){if(!grip.visible)return null;return world(grip);}
  return controller.visible===false?null:world(controller);
 };
 helper.near=(p,controller,input='pinch',tolerance)=>{
  if(!visible(p.object)||runtime.ctx.drivingVehicle||runtime.warehouseTerminal?.usesToolHand(controller))return null;
  if(waitForOpenHand.has(controller))return null;
  const a=helper.pose(controller,input);if(!a)return null;
  if(tolerance===undefined)tolerance=input==='grasp' ? .055 : controller.userData.xrHandContact ? .022 : .045;
  p.object.updateWorldMatrix(true,false);
  const point=V().setFromMatrixPosition(a),local=p.object.worldToLocal(point.clone());
  let closest=p.bounds.clampPoint(local,V()).applyMatrix4(p.object.matrixWorld);
  if(point.distanceToSquared(closest)>tolerance*tolerance||!helper.policy(p).allowed)return null;
  if(p.packing){
   let best=Infinity;
   for(const box of packingBox.contactBoxes(THREE,p)){
    const candidate=box.clampPoint(local,V()).applyMatrix4(p.object.matrixWorld),d=candidate.distanceToSquared(point);
    if(d<best){best=d;closest=candidate;}
   }
  }
  const distance=point.distanceTo(closest);
  if(distance>tolerance)return null;const hit={object:p.object,point:closest,origin:point,distance,direct:true};return runtime.validInteraction(p.object,hit,controller,true)?hit:null;
 };
 helper.nearest=(controller,input)=>{
  let best=null;
  const consider=p=>{
   const hit=helper.near(p,controller,input);
   if(hit&&(!best||hit.distance<best.hit.distance))best={product:p,hit};
  };
  for(const p of runtime.products.values())consider(p);
  for(const proxy of helper.proxies.values())if(helper.accessible(proxy.parent,proxy.product))consider(proxy.product);
  return best;
 };
 const gripState=(p,controller,input,pose)=>({
  input,sawPinch:input==='pinch'&&!!controller.userData.xrHandContact?.pinching,
  offset:M().getInverse(pose).multiply(world(p.object))
 });
 const heldPose=(p,hand)=>helper.pose(hand,p.directGrips.get(hand).input);
 helper.second=(p,controller,input)=>{
  if(!p.directGrips||p.directGrips.has(controller)||runtime.held.has(controller)||!helper.near(p,controller,input))return false;
  const first=heldPose(p,p.heldBy),second=helper.pose(controller,input);
  if(!first||!second)return false;
  if(helper.policy(p).two&&V().setFromMatrixPosition(first).distanceTo(V().setFromMatrixPosition(second))<.08)return false;
  p.directGrips.set(controller,gripState(p,controller,input,second));runtime.held.set(controller,p);controller.userData.xrHeldObject=helper.handContact(p,second);helper.rebase(p);return true;
 };
 helper.rebase=p=>{
  const grips=[...p.directGrips.keys()];if(grips.length<2)return;
  const a=heldPose(p,grips[0]),b=heldPose(p,grips[1]);if(!a||!b)return;
  if(V().setFromMatrixPosition(a).distanceTo(V().setFromMatrixPosition(b))<.08){p.twoGrip=null;return;}
  p.twoGrip={a:V().setFromMatrixPosition(a),b:V().setFromMatrixPosition(b),pose:world(p.object),handQ:Q().setFromRotationMatrix(a),handQB:Q().setFromRotationMatrix(b)};
 };
 helper.request=(p,controller,input)=>{
  if(!runtime.running||helper.inputBlocked())return false;
  if(!helper.near(p,controller,input))return false;
  if(runtime.held.has(controller))return false;
  if(p.heldBy)return helper.second(p,controller,input);
  const policy=helper.policy(p);
  if(policy.two){const prior=helper.pending.get(p);if(!prior||prior.controller===controller||!helper.near(p,prior.controller,prior.input)){helper.pending.set(p,{controller,input});runtime.notify('Acerca y cierra la otra mano: esta carga necesita dos manos.');return false;}
   if(V().setFromMatrixPosition(helper.pose(controller,input)).distanceTo(V().setFromMatrixPosition(helper.pose(prior.controller,prior.input)))<.08)return false;
   helper.pending.delete(p);return runtime.pickupProduct(p,prior.controller,prior.input,true,{controller,input});
  }
  return runtime.pickupProduct(p,controller,input,true);
 };
 helper.begin=(p,controller,input)=>{
  helper.rigidWorld.remove(p);helper.free.delete(p);helper.sleeping.delete(p);p.freeMotion=null;helper.unpack(p);
  const pose=helper.pose(controller,input);if(!pose)return;
  p.directGrips=new Map([[controller,gripState(p,controller,input,pose)]]);p.directVelocity=V();p.directAngular=V();p.directLast=world(p.object);p.directAt=runtime.time;p.nextManualPreview=0;
  controller.userData.xrHeldObject=helper.handContact(p,pose);
 };
 // Use the same physical envelope for both hands. The original grip offset
 // remains authoritative even when the hand touches the rim of an open box.
 helper.handContact=(p,pose)=>{
  const type=runtime.productMetadata(p).productType,dimensions=size(p).sort((a,b)=>a-b);
  const contact={object:p.object,held:true,contactBounds:p.bounds,profile:'generic'};
  if(p.packing&&!packingBox.isClosed(p.packing)){
   contact.contactBoxes=packingBox.contactBoxes(THREE,p);contact.profile='drawer';
  }else if(['bottle','cylinder','drum'].includes(type)){
   contact.shape='cylinder';contact.profile=type==='bottle'?'pole':'knob';
  }else if(dimensions[2]<=.045)contact.profile='pinch';
  else if(dimensions[0]<.025&&dimensions[1]>.065)contact.profile='plate';
  else if(dimensions[2]>dimensions[1]*2.8)contact.profile='stick';
  else if(pose&&dimensions[1]>=.125&&['box','crate','tote','pallet','cage'].includes(type)){
   // Remember the face in cargo coordinates. Each palm keeps its own point
   // as the two hands rotate the box. This never moves the physical load.
   const local=p.object.worldToLocal(V().setFromMatrixPosition(pose));
   const point=p.bounds.clampPoint(local,V()),normal=V();
   let nearest=Infinity;
   for(const axis of ['x','y','z'])for(const sign of [-1,1]){
    const edge=(sign<0?p.bounds.min:p.bounds.max)[axis];
    const gap=Math.abs((edge-local[axis])*p.scale[axis]);
    if(gap>=nearest)continue;
    nearest=gap;normal.set(0,0,0);normal[axis]=sign;
   }
   if(nearest<.065){
    for(const axis of ['x','y','z'])if(normal[axis])point[axis]=(normal[axis]<0?p.bounds.min:p.bounds.max)[axis];
    contact.support={point,normal};contact.profile='support';
   }
  }else if(type==='jerrycan'||type==='crate'||type==='tote')contact.profile='drawer';
  else if(type==='sack')contact.profile='bowling';
  return contact;
 };
 helper.dropHand=(p,controller,force=false)=>{
  if(!p.directGrips||!p.directGrips.has(controller))return false;
  if(p.directGrips.size===1)return runtime.releaseProduct(p,force);
  p.directGrips.delete(controller);runtime.held.delete(controller);delete controller.userData.xrHeldObject;
  const next=p.directGrips.keys().next().value;p.heldBy=next;p.holdInput=p.directGrips.get(next).input;
  if(helper.policy(p).two)return runtime.releaseProduct(p,true);
  const pose=heldPose(p,next);if(pose)p.directGrips.get(next).offset=M().getInverse(pose).multiply(world(p.object));p.twoGrip=null;helper.resetMotion(p);
  return true;
 };
 helper.cancelGrabs=(hand,selectedProduct)=>{
  runtime.held.forEach((product,owner)=>{
   if((hand&&owner!==hand)||(selectedProduct&&selectedProduct!==product)||!product.directGrips?.has(owner))return;
   helper.resetMotion(product);
   if(owner.userData.xrHandContact)waitForOpenHand.add(owner);
  });
  // A room reservation can still be in flight before a product appears in held.
  runtime.releaseHeldProducts(hand,undefined,selectedProduct);
 };
 helper.end=p=>{if(p.directGrips)for(const c of p.directGrips.keys()){runtime.held.delete(c);delete c.userData.xrHeldObject;}p.directGrips=null;p.twoGrip=null;};
 helper.options=(p,c)=>{
  const options=runtime.productCollisionOptions(p,c);
  const fork=p.freeMotion&&p.freeMotion.forkIgnore;if(fork&&runtime.time<fork.until)options.ignore.push(fork.object);
  if(p.directGrips)for(const hand of p.directGrips.keys()){options.ignore.push(hand);const grip=hand.userData.gripObject;if(grip)options.ignore.push(grip);}
  return options;
 };
 helper.translate=(bounds,movement,options)=>{
  const collision=runtime.ctx.collisionWorld;
  if(!collision)return movement;
  if(collision.slideBox)return collision.slideBox(bounds,movement,options);
  const swept=collision.sweepBox(bounds,movement,options).movement;
  return collision.testBox(bounds.clone().translate(swept),options)?V():swept;
 };
 helper.move=(p,wanted,controller)=>{
  const initial=world(p.object),pivot=p.bounds.getCenter(V()),center=pivot.clone().applyMatrix4(initial);
  const motion=pivot.clone().applyMatrix4(wanted).sub(center).clampLength(0,.3);
  const currentRotation=Q(),wantedRotation=Q();
  initial.decompose(V(),currentRotation,V());wanted.decompose(V(),wantedRotation,V());
  const turn=wantedRotation.normalize().multiply(currentRotation.normalize().inverse());
  const angle=Q().angleTo(turn);
  if(motion.lengthSq()<1e-12&&angle<1e-6)return initial;
  const options=helper.options(p,controller),collision=runtime.ctx.collisionWorld;
  const travelled=motion.lengthSq()>1e-12?helper.translate(p.bounds.clone().applyMatrix4(initial),motion,options):V();
  center.add(travelled);
  let accepted=initial.clone().setPosition(V().setFromMatrixPosition(initial).add(travelled));
  if(angle>=1e-6){
   // Test rotation about the visible center independently: a wrist touching a
   // carton may still slide up its side, even if there is no clearance to turn.
   const arc=Math.min(angle,Math.PI/3),steps=Math.ceil(arc/(Math.PI/36)),basis=initial.clone().setPosition(V());
   for(let step=1;step<=steps;step++){
    const rotation=Q().slerp(turn,arc*step/(steps*angle));
    const candidate=M().makeRotationFromQuaternion(rotation).multiply(basis);
    candidate.setPosition(center.clone().sub(pivot.clone().applyMatrix4(candidate)));
    if(collision&&collision.testBox(p.bounds.clone().applyMatrix4(candidate),options))break;
    accepted=candidate;
   }
  }
  if(!accepted.equals(initial))runtime.setProductMatrix(p,accepted);
  return accepted;
 };
 helper.resetOrientation=(p,controller)=>{
  const current=world(p.object),reference=p.restMatrix;if(!reference)return false;
  if([0,1,2,4,5,6,8,9,10].every(i=>Math.abs(current.elements[i]-reference.elements[i])<1e-9)){p.holdMatrix=current;return true;}
  const center=p.bounds.getCenter(V()).applyMatrix4(current),target=reference.clone().setPosition(V());target.setPosition(center.clone().sub(p.bounds.getCenter(V()).applyMatrix4(target)));
  const before=p.bounds.clone().applyMatrix4(current),w=runtime.ctx.collisionWorld,radius=p.bounds.getSize(V()).multiply(p.object.getWorldScale(V())).length()/2;
  if(w){
   // A fallen cylinder's visual bounds can extend below its physical support.
   // Sweep a thin footprint from its centre to find the top of the floor or table.
   const probe=before.clone();probe.min.y=center.y;probe.max.y=center.y+.01;
   const support=w.sweepBox(probe,V().set(0,before.min.y-center.y-Math.max(.03,radius),0),helper.options(p,controller));
   if(support.blocked){
    const lift=radius+support.movement.y+.003;
    if(lift>.0001){
     const raised=current.clone();raised.elements[13]+=lift;
     for(let i=0;i<3;i++)helper.move(p,raised,controller);
     target.elements[13]+=lift;
    }
   }
  }
  for(let i=0;i<3;i++)helper.move(p,target,controller);
  p.holdMatrix=world(p.object);helper.resetMotion(p);return true;
 };
 helper.moveSupported=(p,wanted,controller)=>{
  const current=world(p.object),before=p.bounds.clone().applyMatrix4(current),from=p.bounds.getCenter(V()).applyMatrix4(current),to=p.bounds.getCenter(V()).applyMatrix4(wanted),radius=p.bounds.getSize(V()).multiply(p.object.getWorldScale(V())).length()/2,height=Math.max(from.y,to.y,before.min.y+radius+.006);
  const lifted=current.clone();lifted.elements[13]+=height-from.y;for(let i=0;i<3;i++)helper.move(p,lifted,controller);
  const turned=wanted.clone();turned.elements[13]+=height-to.y;for(let i=0;i<3;i++)helper.move(p,turned,controller);
  const rotation=Q(),target=Q();world(p.object).decompose(V(),rotation,V());wanted.decompose(V(),target,V());if(rotation.normalize().angleTo(target.normalize())<.003)for(let i=0;i<3;i++)helper.move(p,wanted,controller);
  return world(p.object);
 };
 helper.updateGrip=p=>{
  const policy=helper.policy(p);if(!policy.allowed||policy.two&&p.directGrips.size<2){runtime.notify(policy.reason||'Esta carga necesita dos manos.');runtime.releaseProduct(p,true);return;}
  const [primary,secondary]=p.directGrips.keys(),a=heldPose(p,primary),b=secondary&&heldPose(p,secondary);
  if(!a||secondary&&!b){helper.cancelGrabs(!a?primary:secondary);return;}
  let target=a.clone().multiply(p.directGrips.get(primary).offset);
  if(b&&p.twoGrip){const base=p.twoGrip,pa=V().setFromMatrixPosition(a),pb=V().setFromMatrixPosition(b),before=base.b.clone().sub(base.a),after=pb.clone().sub(pa);if(before.length()>.05&&after.length()>.05){
   const axis=after.clone().normalize(),swing=Q().setFromUnitVectors(before.normalize(),axis),handDelta=Q().setFromRotationMatrix(a).multiply(base.handQ.clone().inverse()).slerp(Q().setFromRotationMatrix(b).multiply(base.handQB.clone().inverse()),.5),twistQ=handDelta.multiply(swing.clone().inverse()),projection=axis.clone().multiplyScalar(new THREE.Vector3(twistQ.x,twistQ.y,twistQ.z).dot(axis)),twist=new THREE.Quaternion(projection.x,projection.y,projection.z,twistQ.w).normalize(),delta=twist.multiply(swing),position=V(),rotation=Q(),scale=V();base.pose.decompose(position,rotation,scale);position.sub(base.a.clone().add(base.b).multiplyScalar(.5)).applyQuaternion(delta).add(pa.add(pb).multiplyScalar(.5));target=M().compose(position,delta.multiply(rotation),scale);
  }}
  helper.move(p,target,primary);helper.sampleMotion(p);
  helper.preview(p,primary);
 };
 helper.preview=(p,controller)=>{
  const now=typeof performance!=='undefined'?performance.now()/1000:Date.now()/1000;
  if(now<(p.nextManualPreview||0))return;
  p.nextManualPreview=now+.1;
  runtime.updateProductPlacement(p,controller);
 };
 helper.fall=p=>{if(helper.settings(p).mode==='fixed')return;helper.rigidWorld.remove(p);helper.free.add(p);helper.sleeping.delete(p);p.physicsSleeping=false;p.freeMotion={velocity:p.directVelocity?p.directVelocity.clone():V(),angular:p.directAngular?p.directAngular.clone():V(),rest:0};};
 helper.legacyPhysics=(dt,only)=>{
  for(const p of helper.free){if(only&&!only.has(p))continue;const f=p.freeMotion;if(!f||p.heldBy||p.vehicleOwnerId||p.robotOwnerId||p.packedInto||p.item&&(p.item.beltId||p.item.palletOwnerId)||!runtime.products.has(p.object)){helper.free.delete(p);p.freeMotion=null;continue;}
   if(f.velocity.y<=0){const placement=helper.packPlan(p);if(placement){const inverse=M().getInverse(world(placement.parent.object)),current=p.bounds.clone().applyMatrix4(inverse.multiply(world(p.object)));if(current.min.y-placement.bounds.min.y<.035){helper.pack(p,placement);continue;}}}
   f.velocity.y=Math.max(-6,f.velocity.y-9.81*dt);const w=runtime.ctx.collisionWorld;if(!w){helper.free.delete(p);continue;}const options=helper.options(p),position=p.object.getWorldPosition(V());let landed=false;
   for(const axis of ['x','z','y']){const box=p.bounds.clone().applyMatrix4(p.object.matrixWorld),motion=V();motion[axis]=f.velocity[axis]*dt;const hit=w.sweepBox(box,motion,options);position.add(hit.movement);runtime.setProductMatrix(p,world(p.object).setPosition(position));if(hit.blocked){if(axis==='y'&&f.velocity.y<0){landed=true;if(p.unstableCargo&&Math.abs(f.velocity.y)>1.2)helper.spillPallet(p,f.velocity,f.angular);f.velocity.y=Math.abs(f.velocity.y)>.55?-f.velocity.y*.10:0;f.velocity.x*=Math.max(0,1-12*dt);f.velocity.z*=Math.max(0,1-12*dt);f.angular.multiplyScalar(.7);}else f.velocity[axis]=0;}}
   if(f.angular.lengthSq()>.001){const pos=V(),q=Q(),scale=V(),center=p.bounds.getCenter(V()).applyMatrix4(p.object.matrixWorld);world(p.object).decompose(pos,q,scale);const angle=Math.min(.10,f.angular.length()*dt),candidate=M().compose(pos,q.premultiply(Q().setFromAxisAngle(f.angular.clone().normalize(),angle)),scale);candidate.setPosition(pos.add(center.sub(p.bounds.getCenter(V()).applyMatrix4(candidate))));if(!w.testBox(p.bounds.clone().applyMatrix4(candidate),options))runtime.setProductMatrix(p,candidate);else f.angular.multiplyScalar(.2);}
   if(landed){const belt=runtime.findProductBelt(p,.06);if(belt&&runtime.captureProduct(p,belt)){helper.free.delete(p);continue;}f.rest=f.velocity.length()<.045&&f.angular.length()<.1?f.rest+dt:0;if(f.rest>.22){p.freeMotion=null;helper.free.delete(p);helper.sleeping.add(p);}}
   if(position.y< -10){f.velocity.set(0,0,0);helper.free.delete(p);}
  }
 };
 helper.physics=dt=>{if(runtime.ctx.collisionWorld&&runtime.ctx.collisionWorld.collisionEntries){helper.rigidWorld.step(dt);const overflow=new Set([...helper.free].filter(p=>!helper.rigidWorld.bodies.has(p)));helper.rigidWorld.stats.overflow=overflow.size;if(overflow.size)helper.legacyPhysics(dt,overflow);}else helper.legacyPhysics(dt);};
 helper.restorePhysics=()=>helper.rigidWorld.restore();
 helper.containerBoxes=p=>packingBox.contactBoxes(THREE,p).map(box=>box.applyMatrix4(p.object.matrixWorld));
 helper.assemblyLocalBoxes=p=>{
  if(!p.manualBaseBounds||!p.sourceEntry||!p.sourceEntry.members)return null;const inverse=M().getInverse(world(p.object)),boxes=[p.manualBaseBounds.clone()];
  for(const member of p.sourceEntry.members){const child=member.product||member.archivedProduct;if(child)boxes.push(child.bounds.clone().applyMatrix4(inverse.clone().multiply(world(child.object))));}return boxes;
 };
 // Native pallet solids survive visual batching, including their open pockets.
 // Imported products without this description keep their existing shape.
 helper.rigidContactBoxes=p=>{
  const inverse=M().getInverse(world(p.object)),boxes=[];let described=false;
  p.object.traverse(node=>{const base=node.userData.palletBaseContactBoxes;if(!base)return;described=true;const matrix=inverse.clone().multiply(node.matrixWorld);
   for(const pair of base)boxes.push(new THREE.Box3(V().fromArray(pair[0]),V().fromArray(pair[1])).applyMatrix4(matrix));
   if(!p.manualBaseBounds)for(const pair of node.userData.palletCargoContactBoxes||[])boxes.push(new THREE.Box3(V().fromArray(pair[0]),V().fromArray(pair[1])).applyMatrix4(matrix));
  });
  if(!described)return helper.assemblyLocalBoxes(p);
  if(p.manualBaseBounds&&p.sourceEntry)for(const member of p.sourceEntry.members||[]){const child=member.product||member.archivedProduct;if(child)boxes.push(child.bounds.clone().applyMatrix4(inverse.clone().multiply(world(child.object))));}
  return boxes;
 };
 helper.collision=(record,excluded,options)=>{
  for(const p of runtime.products.values())if(p.manualBaseBounds&&visible(p.object)&&excluded&&excluded.mesh!==p.object){const boxes=helper.assemblyLocalBoxes(p);if(!boxes)continue;options.ignore.push(p.object);const aggregate=p.bounds.clone().applyMatrix4(world(p.object));options.extraBoxes=options.extraBoxes.filter(box=>!box.equals(aggregate));options.extraBoxes.push(...boxes.map(box=>box.applyMatrix4(p.object.matrixWorld)));}
  for(const p of runtime.products.values()){
   if(!p.packing||!visible(p.object)||!excluded||excluded.mesh===p.object)continue;
   options.ignore.push(p.object);
   const aggregate=p.bounds.clone().applyMatrix4(p.object.matrixWorld);
   options.extraBoxes=options.extraBoxes.filter(box=>!box.equals(aggregate));
   options.extraBoxes.push(...helper.containerBoxes(p));
   for(const child of p.packing.items.keys()){
    if(child.object!==excluded.mesh)options.extraBoxes.push(child.bounds.clone().applyMatrix4(child.object.matrixWorld));
   }
  }
  return options;
 };
 helper.ensureEntry=p=>{if(!p.sourceEntry){const record=p.record||{id:'manual-packing',components:{}},entry=runtime.sourceRuntime.entryForProduct(record,p);if(p.record&&runtime.productMetadata(p).loadMode==='pallet'){entry.id='native:'+p.record.id;p.object.userData.sourceProductId=entry.id;}}return p.sourceEntry;};
 helper.expose=parent=>{
  const metadata=runtime.productMetadata(parent);if(metadata.loadMode!=='pallet'||metadata.units<1)return;
  const owner=helper.ensureEntry(parent);
  if(!owner.members||!owner.members.length){
   const children=[];parent.object.traverse(child=>{if(child.userData.industrialPalletCargo)children.push(child);});if(!children.length||children.length>64)return;
   const base=new THREE.Box3(),inverse=M().getInverse(world(parent.object));parent.object.traverse(node=>{if(!node.geometry)return;for(let p=node;p&&p!==parent.object;p=p.parent)if(p.userData.industrialPalletCargo||p.userData.editorRuntimeHelper)return;if(!node.geometry.boundingBox)node.geometry.computeBoundingBox();base.union(node.geometry.boundingBox.clone().applyMatrix4(inverse.clone().multiply(node.matrixWorld)));});if(!base.isEmpty())parent.manualBaseBounds=base;
   const config=parent.record&&parent.record.components.product.config||{},tare=Math.min(metadata.mass,config.palletTareKg>=0?config.palletTareKg:require('../schema/palletTypes.js').dimensions(config,true).tare),payload=metadata.mass-tare;if(payload<=0)return;
   owner.members=children.map((object,i)=>{const local=boundsOf(object),scale=object.getWorldScale(V()),dimensions=local.getSize(V()).multiply(scale),id=(metadata.sku||'pallet').slice(0,32)+'-C'+(i+1),spec={id,name:'Caja '+(i+1)+' · '+(metadata.sku||'pallet'),type:object.userData.industrialPalletCargo.type,width:Math.abs(dimensions.x),height:Math.abs(dimensions.y),depth:Math.abs(dimensions.z),mass:payload/children.length,color:metadata.color,quality:metadata.quality,defect:metadata.defect,base:'flat'},record={id:(parent.record?parent.record.id:owner.id)+'/cargo-'+i,object,components:{product:{config:Object.assign({},spec,{sku:id,productType:spec.type,loadMode:'individual',units:1})}},manualCargo:true};
    const indices=[];for(let node=object;node&&node!==parent.object;node=node.parent)indices.unshift(node.parent.children.indexOf(node));const nativeCargo=parent.record?{actorId:parent.record.id,path:indices}:null;
    return{id:owner.id+':cargo'+i,originId:owner.originId,ownerId:owner.id,spec,load:{loadMode:'individual'},units:1,lineage:(owner.lineage||[]).slice(),manualRecord:record,nativeCargo,product:{object,record:null,nativeCargo,bounds:local,scale,heldBy:null,classification:Object.assign({},spec,{sku:id,productType:spec.type,loadMode:'individual',units:1})}};
   });owner.load.palletTare=tare;owner.load.physicalAssembly=true;
   helper.rigidWorld.remove(parent);
  }
  for(const member of owner.members){const p=member.product||member.archivedProduct;if(!p||helper.proxies.has(p.object)||runtime.products.has(p.object))continue;p.sourceEntry=member;
   const name=runtime.statePrefix+'unpack-'+(++runtime.productSequence),state={colliderMesh:p.object,directOnly:true,controller:'both',raycaster:true,consumeSelect:true,captureSelect:true,
    handGrabHit:controller=>runtime.ctx.vrMode&&helper.accessible(parent,p)?helper.near(p,controller):null,
    isSelectable:(hit,controller)=>helper.accessible(parent,p)&&(!runtime.ctx.vrMode||hit?.direct||!!helper.near(p,controller))&&runtime.validInteraction(p.object,hit,controller,false),
    onSelectStart:(hit,controller)=>{if(!helper.accessible(parent,p)||!runtime.validInteraction(p.object,hit,controller,true))return;if(runtime.ctx.vrMode){const data=runtime.ctx.raycontrol.controllers.find(row=>row.controller===controller);helper.request(p,controller,data&&data.inputSource.hand?'pinch':'grip-select');}else runtime.pickupProduct(p,controller);},
    onSelectEnd:(hit,controller)=>helper.endSelect(controller),onSelectCancel:(hit,controller)=>{if(runtime.ctx.vrMode)helper.cancelGrabs(controller,p);}};
   helper.proxies.set(p.object,{parent,member,product:p,name,state});runtime.ctx.raycontrol.addState(name,state);runtime.ctx.raycontrol.activateState(name);runtime.states.push({name,state});
  }
 };
 helper.accessible=(parent,child)=>{
  if(runtime.products.get(parent.object)!==parent||parent.heldBy||parent.robotOwnerId||parent.vehicleOwnerId||parent.robotReservedBy||parent.vehicleReservedBy||!visible(parent.object))return false;
  const inverse=M().getInverse(world(parent.object)),box=child.bounds.clone().applyMatrix4(inverse.clone().multiply(world(child.object)));
  return !(parent.sourceEntry.members||[]).some(member=>{const other=member.product||member.archivedProduct;if(!other||other.object===child.object)return false;const b=other.bounds.clone().applyMatrix4(inverse.clone().multiply(world(other.object)));return b.min.y>=box.max.y-.015&&b.min.x<box.max.x-.005&&b.max.x>box.min.x+.005&&b.min.z<box.max.z-.005&&b.max.z>box.min.z+.005;});
 };
 helper.detach=(parent,member)=>{
  const old=member.product||member.archivedProduct;if(!old||!helper.accessible(parent,old))return null;const matrix=world(old.object),owner=parent.sourceEntry;
  let live=old;if(member.manualRecord){live=runtime.registerProduct(old.object,member.manualRecord);live.record=null;live.nativeCargo=member.nativeCargo;}else{runtime.products.set(old.object,old);if(old.stateEntry){runtime.ctx.raycontrol.addState(old.stateEntry.name,old.stateEntry.state);runtime.ctx.raycontrol.activateState(old.stateEntry.name);runtime.states.push(old.stateEntry);}}
  if(member.nativeCargo&&helper.origins.has(live.object))helper.origins.get(live.object).index=member.nativeCargo.path[member.nativeCargo.path.length-1];
  live.sourceEntry=member;member.product=live;owner.members=owner.members.filter(m=>m!==member);owner.units=owner.members.reduce((n,m)=>n+m.units,0);member.ownerId='';runtime.sourceRuntime.entries.add(member);runtime.processorRuntime.archive.delete(member.id);delete live.palletAssemblyOwner;delete live.object.userData.sourcePalletAssemblyMember;
  const root=runtime.document.getRoot(runtime.roomId);root.add(live.object);runtime.setProductMatrix(live,matrix);const proxy=helper.proxies.get(live.object);if(proxy){runtime.ctx.raycontrol.deactivateState(proxy.name);delete runtime.ctx.raycontrol.states[proxy.name];helper.proxies.delete(live.object);runtime.states=runtime.states.filter(s=>s.name!==proxy.name);}
  parent.object.userData.sourceUnits=owner.units;if(parent.object.userData.sourceProduct)parent.object.userData.sourceProduct.units=owner.units;
  // Keep the base and remaining real carton bodies as the aggregate envelope.
  const box=parent.manualBaseBounds?parent.manualBaseBounds.clone():parent.bounds.clone();if(!parent.manualBaseBounds)box.max.y=box.min.y+(owner.spec.height||.144);const inverse=M().getInverse(world(parent.object));for(const m of owner.members){const p=m.product||m.archivedProduct;if(p)box.union(p.bounds.clone().applyMatrix4(inverse.clone().multiply(world(p.object))));}parent.bounds.copy(box);if(parent.item&&parent.item.box)parent.item.box.copy(box).applyMatrix4(parent.object.matrixWorld);helper.rigidWorld.remove(parent);runtime.invalidateCollision(parent.object);runtime.event('simulation','pallet-carton-picked','Caja retirada del pallet; quedan '+owner.units+' unidades.');return live;
 };
 helper.packPlan=(p,previewDistance=0,container=null)=>{
  if(p.packing||runtime.productMetadata(p).loadMode==='pallet')return null;
  const preview=Number.isFinite(previewDistance)&&previewDistance>0,reach=preview?Math.min(2,previewDistance):0,current=world(p.object),currentCenter=p.bounds.getCenter(V()).applyMatrix4(current);let best=null;
  for(const parent of runtime.products.values()){
   if(container&&parent!==container||!parent.packing||parent===p||parent.heldBy&&parent.heldBy===p.heldBy||parent.packedInto||!visible(parent.object)||!runtime.packingChallenge.allowsUnit(parent,p))continue;
   if(Y.clone().transformDirection(world(parent.object)).y<.85)continue;
   const packing=parent.packing,inner=packing.inner,local=M().getInverse(world(parent.object)).multiply(current);
   if(preview&&inner.clone().applyMatrix4(parent.object.matrixWorld).distanceToPoint(currentCenter)>reach)continue;
   const settings=helper.settings(p),axis=['bottle','cylinder'].includes(settings.shape)?settings.axis:'y',localUp=axis==='x'?new THREE.Vector3(1,0,0):axis==='z'?new THREE.Vector3(0,0,1):Y;
   let up=localUp.clone().transformDirection(local);
   if((preview||p.heldBy)&&up.y<.9999){const center=p.bounds.getCenter(V()).applyMatrix4(local),position=V().setFromMatrixPosition(local);local.premultiply(M().makeRotationFromQuaternion(Q().setFromUnitVectors(up,Y)));local.setPosition(position);local.setPosition(position.add(center.sub(p.bounds.getCenter(V()).applyMatrix4(local))));up=Y.clone();}
   const bounds=p.bounds.clone().applyMatrix4(local),dimensions=bounds.getSize(V()),center=bounds.getCenter(V());
   if(up.y<.94||packing.items.size>=packing.limit||dimensions.x>inner.max.x-inner.min.x||dimensions.z>inner.max.z-inner.min.z||dimensions.y>inner.max.y-inner.min.y)continue;
   if(!preview&&(center.x<inner.min.x-.04||center.x>inner.max.x+.04||center.z<inner.min.z-.04||center.z>inner.max.z+.04||bounds.min.y<inner.min.y-.03||bounds.min.y>inner.max.y+.18))continue;
   if(!preview&&bounds.min.y<inner.max.y-.03&&(bounds.min.x<inner.min.x-.003||bounds.max.x>inner.max.x+.003||bounds.min.z<inner.min.z-.003||bounds.max.z>inner.max.z+.003))continue;
   const occupied=[...packing.items.values()].map(slot=>slot.bounds),levels=Array.from(new Set([inner.min.y,...occupied.map(b=>b.max.y+.003)])).sort((a,b)=>a-b),columns=Math.floor((inner.max.x-inner.min.x+.004)/(dimensions.x+.004)),rows=Math.floor((inner.max.z-inner.min.z+.004)/(dimensions.z+.004)),xStart=inner.min.x+(inner.max.x-inner.min.x-(columns*dimensions.x+(columns-1)*.004))/2,zStart=inner.min.z+(inner.max.z-inner.min.z-(rows*dimensions.z+(rows-1)*.004))/2;
   for(const y of levels)for(let ix=0;ix<columns;ix++)for(let iz=0;iz<rows;iz++){
    const x=xStart+ix*(dimensions.x+.004),z=zStart+iz*(dimensions.z+.004),box=new THREE.Box3(new THREE.Vector3(x,y,z),new THREE.Vector3(x+dimensions.x,y+dimensions.y,z+dimensions.z));if(box.max.y>inner.max.y+.0001||occupied.some(other=>box.clone().expandByScalar(-.0005).intersectsBox(other)))continue;
    const delta=box.getCenter(V()).sub(center),horizontal=Math.hypot(delta.x,delta.z);if(!preview&&horizontal>.22)continue;
    const matrix=local.clone().setPosition(V().setFromMatrixPosition(local).add(delta)).premultiply(parent.object.matrixWorld),distance=p.bounds.getCenter(V()).applyMatrix4(matrix).distanceTo(currentCenter),score=preview?distance:horizontal+Math.abs(delta.y)*.1;
    if(preview&&distance>reach)continue;if(!best||score<best.score)best={parent,matrix,bounds:box,score,distance};
   }
  }return best;
 };
 // Desktop fingers cannot track depth. Only the reticle entering a real, nearby
 // opening from above assists placement. The native release still commits it.
 helper.approachAimedBox=(p,controller,reach)=>{
  if(p.packing||runtime.productMetadata(p).loadMode==='pallet')return null;
  const camera=runtime.ctx.camera,eye=camera.getWorldPosition(V()),sight=new THREE.Ray(eye,camera.getWorldDirection(V()));
  let container=null,nearest=reach;
  for(const candidate of runtime.products.values()){
   if(!candidate.packing||packingBox.isClosed(candidate.packing)||candidate===p||!visible(candidate.object)||candidate.heldBy||candidate.vehicleOwnerId||candidate.robotOwnerId)continue;
   const matrix=world(candidate.object),ray=sight.clone().applyMatrix4(M().getInverse(matrix)),inner=candidate.packing.inner;
   if(ray.direction.y>=-.001||ray.origin.y<=inner.max.y)continue;
   const top=ray.at((inner.max.y-ray.origin.y)/ray.direction.y,V());
   if(top.x<inner.min.x||top.x>inner.max.x||top.z<inner.min.z||top.z>inner.max.z)continue;
   top.applyMatrix4(matrix);
   const distance=top.distanceTo(eye),w=runtime.ctx.collisionWorld;
   if(distance>nearest||w&&w.rayBlocked&&w.rayBlocked(eye,top,{ignore:[p.object,controller]}))continue;
   nearest=distance;container=candidate;
  }
  return container?helper.moveToContainerOpening(p,container,controller,reach):null;
 };
 helper.moveToContainerOpening=(p,container,controller,reach=1.65)=>{
  if(!container?.packing||runtime.products.get(container.object)!==container||container.heldBy||container.vehicleOwnerId||container.robotOwnerId){
   return {ok:false,message:'La caja ya no está disponible.'};
  }
  const plan=helper.packPlan(p,reach,container);
  if(!plan)return {ok:false,message:'No hay un espacio compatible en la caja. Sigues sosteniendo el producto.'};
  const target=plan.matrix.clone(),rim=container.packing.inner.clone().applyMatrix4(container.object.matrixWorld).max.y;
  const bottom=p.bounds.clone().applyMatrix4(target).min.y;
  target.elements[13]+=rim+.025-bottom;
  const current=world(p.object),currentBottom=p.bounds.clone().applyMatrix4(current).min.y;
  const lifted=current.clone();
  lifted.elements[13]+=Math.max(0,rim+.025-currentBottom);
  const above=target.clone();above.elements[13]+=Math.max(currentBottom-(rim+.025),0);
  const collision=runtime.ctx.collisionWorld,ownFrame=collision?.beginFrame&&collision.endFrame&&!collision.frameActive;
  if(ownFrame)collision.beginFrame();
  try {
   for(const waypoint of [lifted,above,target]){
    const wantedPosition=V().setFromMatrixPosition(waypoint);
    for(let step=0;step<8;step++){
     const before=world(p.object),after=helper.move(p,waypoint,controller);
     if(V().setFromMatrixPosition(after).distanceTo(wantedPosition)<.002||after.equals(before))break;
    }
    if(p.object.getWorldPosition(V()).distanceTo(wantedPosition)>.008)break;
   }
  }finally{if(ownFrame)collision.endFrame();}
  p.holdMatrix=world(p.object);helper.resetMotion(p);
  return helper.packPlan(p,0,container)?{ok:true,container}:{ok:false,message:'Acerca el producto por encima del borde de la caja. Sigues sosteniéndolo.'};
 };
 helper.pack=(p,plan)=>{
  const parent=plan.parent;if(parent===p||parent.packing.items.has(p)||p.packedInto||parent.packing.items.size>=parent.packing.limit||!runtime.packingChallenge.allowsUnit(parent,p))return false;
  const entry=helper.ensureEntry(p),owner=helper.ensureEntry(parent);
  if(!owner.members){owner.members=[];owner.load.containerTare=runtime.productMetadata(parent).mass;}
  runtime.sourceRuntime.entries.delete(entry);owner.members.push(entry);owner.units=owner.members.reduce((n,m)=>n+m.units,0);entry.ownerId=owner.id;parent.packing.items.set(p,{bounds:plan.bounds});p.packedInto=parent;
  parent.object.add(p.object);runtime.setProductMatrix(p,plan.matrix);helper.rigidWorld.remove(p);helper.free.delete(p);helper.sleeping.delete(p);p.physicsSleeping=false;p.freeMotion=null;p.directVelocity=V();p.directAngular=V();runtime.invalidateCollision(parent.object);runtime.event('simulation','container-packed','Caja: '+owner.units+' unidades colocadas; masa total '+runtime.productMetadata(parent).mass.toFixed(2)+' kg.');return true;
 };
 helper.unpack=p=>{
  if(packingBox.isClosed(p.packedInto?.packing))return false;
  const parent=p.packedInto;if(!parent)return;const matrix=world(p.object),entry=p.sourceEntry,owner=parent.sourceEntry;parent.packing.items.delete(p);owner.members=owner.members.filter(e=>e!==entry);owner.units=owner.members.reduce((n,m)=>n+m.units,0);entry.ownerId='';runtime.sourceRuntime.entries.add(entry);p.packedInto=null;const root=runtime.document.getRoot(runtime.roomId);root.add(p.object);runtime.setProductMatrix(p,matrix);runtime.invalidateCollision(parent.object);
 };
 const gridCapacity=(space,unit,limit)=>Math.min(limit,
  Math.floor((space.x+.004)/(unit.x+.004))*Math.floor((space.z+.004)/(unit.z+.004))*Math.floor((space.y+.003)/(unit.y+.003)));
 helper.cartonCapacity=(spec,unit)=>{
  const bounds=new THREE.Box3(V(),new THREE.Vector3(spec.width,spec.height,spec.depth));
  return gridCapacity(packingInterior(bounds).getSize(V()),unit,packingLimit);
 };
 helper.capacityForSize=(p,unit)=>p?.packing?gridCapacity(p.packing.inner.getSize(V()).multiply(p.scale),unit,p.packing.limit):0;
 helper.capacity=(p,unit)=>helper.capacityForSize(p,unit.bounds.getSize(V()).multiply(unit.scale));
 helper.spillPallet=(parent,velocity,angular)=>{helper.expose(parent);const owner=parent.sourceEntry;if(!owner||!owner.members)return;for(const member of [...owner.members].reverse()){const child=helper.detach(parent,member);if(!child)continue;child.directVelocity=velocity.clone().clampLength(0,5);child.directAngular=angular.clone();helper.fall(child);}parent.unstableCargo=false;};
 const changeGrip=(product,hand,input)=>{
  const pose=helper.pose(hand,input);
  if(!pose)return false;
  product.directGrips.set(hand,gripState(product,hand,input,pose));
  if(product.heldBy===hand)product.holdInput=input;
  helper.rebase(product);
  helper.resetMotion(product);
  return true;
 };
 helper.endSelect=hand=>{
  const product=runtime.held.get(hand),contact=hand?.userData.xrHandContact;
  if(product?.directGrips?.get(hand)?.input==='pinch'&&contact?.valid&&contact.grasping&&changeGrip(product,hand,'grasp'))return;
  runtime.releaseHeldProducts(hand,'pinch');
  runtime.releaseHeldProducts(hand,'grip-select');
 };
 helper.poll=()=>{
  const input=runtime.ctx.raycontrol;if(!input)return;
  if(runtime.time>=(helper.assemblyScanAt||0)){helper.assemblyScanAt=runtime.time+.25;const eye=runtime.ctx.camera&&runtime.ctx.camera.getWorldPosition(V());for(const p of [...runtime.products.values()]){if(!eye||runtime.ctx.drivingVehicle)continue;const b=p.bounds.clone().applyMatrix4(world(p.object));if(b.distanceToPoint(eye)<2.2)helper.expose(p);}for(const [object,proxy]of helper.proxies){if(runtime.products.get(proxy.parent.object)!==proxy.parent){runtime.ctx.raycontrol.deactivateState(proxy.name);delete runtime.ctx.raycontrol.states[proxy.name];runtime.states=runtime.states.filter(s=>s.name!==proxy.name);helper.proxies.delete(object);continue;}const enabled=!runtime.ctx.drivingVehicle&&visible(proxy.parent.object)&&(!eye||proxy.product.bounds.clone().applyMatrix4(world(proxy.product.object)).distanceToPoint(eye)<2.3);proxy.state.colliderMesh=enabled?proxy.product.object:[];}}
  if(!runtime.ctx.vrMode)return;
  const blocked=helper.inputBlocked();
  for(const data of input.controllers||[]){
   if(data.desktop||!data.inputSource?.hand)continue;
   const hand=data.controller,contact=hand.userData.xrHandContact;
   if(blocked||data.enabled===false||!contact?.valid){
    if(runtime.held.has(hand)||helper.signals.get(hand)||contact?.grasping||contact?.pinching)waitForOpenHand.add(hand);
    helper.cancelGrabs(hand);
    helper.armed.set(hand,false);helper.signals.set(hand,false);continue;
   }
   if(!contact.grasping&&!contact.pinching)waitForOpenHand.delete(hand);
   if(waitForOpenHand.has(hand))continue;
   if(!contact.grasping)helper.armed.set(hand,true);
   const was=helper.signals.get(hand),down=!!contact.grasping&&helper.armed.get(hand);
   helper.signals.set(hand,!!down);
   const held=runtime.held.get(hand),grip=held?.directGrips?.get(hand);
   if(grip?.input==='grasp'){
    if(!contact.grasping&&!(contact.pinching&&changeGrip(held,hand,'pinch')))runtime.releaseHeldProducts(hand,'grasp');
   }else if(grip?.input==='pinch'){
    if(contact.pinching)grip.sawPinch=true;
    else if(grip.sawPinch||contact.pinchValid===false){
     if(!(contact.grasping&&changeGrip(held,hand,'grasp')))runtime.releaseHeldProducts(hand,'pinch');
    }
   }else if(!held&&down&&!was&&!data.active){
    if(runtime.warehouseTerminal?.tryGrabDock(hand)||runtime.warehouseTerminal?.usesToolHand(hand))continue;
    const hit=helper.nearest(hand,'grasp');
    if(hit)helper.request(hit.product,hand,'grasp');
   }else if(was&&!down)runtime.releaseHeldProducts(hand,'grasp');
  }
  for(const [p,pending]of helper.pending)if(blocked||!helper.near(p,pending.controller,pending.input,.12))helper.pending.delete(p);
 };
 helper.step=dt=>{
  helper.physics(dt);
  for(const p of runtime.products.values())if(p.unstableCargo&&Y.clone().transformDirection(p.object.matrixWorld).y<.7)helper.spillPallet(p,p.freeMotion&&p.freeMotion.velocity||V(),p.freeMotion&&p.freeMotion.angular||V());
  if(runtime.time>=helper.scanAt){helper.scanAt=runtime.time+.1;for(const p of helper.sleeping){if(!runtime.products.has(p.object)||p.heldBy||p.packedInto){helper.sleeping.delete(p);continue;}const w=runtime.ctx.collisionWorld,box=p.bounds.clone().applyMatrix4(p.object.matrixWorld),support=helper.rigidWorld.supported(p);if(support===false||support===null&&w&&!w.sweepBox(box,new THREE.Vector3(0,-.004,0),helper.options(p)).blocked){helper.sleeping.delete(p);p.directVelocity=V();p.directAngular=V();helper.fall(p);}}}
  for(const p of runtime.products.values())if(p.packing&&!packingBox.isClosed(p.packing)&&p.packing.items.size){const up=Y.clone().transformDirection(p.object.matrixWorld);if(up.y<.5)for(const child of [...p.packing.items.keys()]){const offset=child.object.getWorldPosition(V()).sub(p.object.getWorldPosition(V()));child.directVelocity=(p.directVelocity||V()).clone().add((p.directAngular||V()).clone().cross(offset)).clampLength(0,3);child.directAngular=(p.directAngular||V()).clone();helper.unpack(child);helper.fall(child);}}
 };
 helper.stop=()=>{helper.rigidWorld.clear();for(const [object,origin]of [...helper.origins].sort((a,b)=>(a[1].index||0)-(b[1].index||0))){if(origin.parent&&object.parent!==origin.parent)origin.parent.add(object);if(origin.parent&&Number.isInteger(origin.index)){const children=origin.parent.children,index=children.indexOf(object);children.splice(index,1);children.splice(Math.min(origin.index,children.length),0,object);}object.matrix.copy(origin.matrix);object.matrixAutoUpdate=origin.auto;object.matrix.decompose(object.position,object.quaternion,object.scale);}helper.origins.clear();helper.free.clear();helper.sleeping.clear();helper.pending.clear();helper.signals.clear();helper.armed.clear();helper.proxies.clear();};
 return helper;
}
module.exports={create,PackingChallenge:require('./PackingChallenge.cjs')};
