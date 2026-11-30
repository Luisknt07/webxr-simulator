'use strict';
const C=require('cannon-es'),profiles=require('../shared/object-physics.cjs'),massProperties=require('../shared/product-mass.cjs'),boxCompounds=require('../shared/box-compounds.cjs');
const STEP=1/120,MAX_BODIES=128,MAX_STATICS=512;
// Only the authoritative simulator advances this world. Scene meshes, leases,
// logical queues and persisted identities continue to belong to the simulator.
function create(T,runtime,handling){
 const world=new C.World({gravity:new C.Vec3(0,-9.81,0),allowSleep:true});world.broadphase=new C.SAPBroadphase(world);world.solver.iterations=12;world.solver.tolerance=.001;
 world.defaultContactMaterial.friction=.45;world.defaultContactMaterial.restitution=.08;world.defaultContactMaterial.contactEquationStiffness=1e7;world.defaultContactMaterial.contactEquationRelaxation=4;
 const bodies=new Map(),statics=new Map(),forkKeys=new WeakMap(),compounds=new WeakMap(),material=new C.Material({friction:1,restitution:1}),V=()=>new T.Vector3(),Q=()=>new T.Quaternion(),M=()=>new T.Matrix4();let accumulator=0,scanAt=0,noticeAt=-Infinity;
 const api={world,bodies,statics,stats:{steps:0,substeps:0,active:0,sleeping:0,staticBodies:0,retired:0}};
 const visible=o=>{for(;o;o=o.parent)if(!o.visible)return false;return true;};
 const pose=p=>{p.object.updateWorldMatrix(true,false);const pos=V(),q=Q(),scale=V();p.object.matrixWorld.decompose(pos,q,scale);return{pos,q,scale};};
 const config=p=>profiles.resolve(Object.assign({},p.sourceEntry&&p.sourceEntry.spec,p.object.userData.sourceProduct,p.record&&p.record.components.product&&p.record.components.product.config),runtime.productMetadata(p));
 const finite=v=>[v.x,v.y,v.z].every(Number.isFinite),cv=v=>new C.Vec3(v.x,v.y,v.z),cq=q=>new C.Quaternion(q.x,q.y,q.z,q.w);
 const copy=(body,p,center)=>{const a=pose(p),position=center.clone().applyMatrix4(p.object.matrixWorld);body.position.copy(cv(position));body.quaternion.copy(cq(a.q));body.aabbNeedsUpdate=true;return a;};
 function shape(body,p,settings){
  const a=pose(p),dimensions=p.bounds.getSize(V()).multiply(a.scale).toArray().map(v=>Math.max(.004,Math.abs(v))),center=p.bounds.getCenter(V()),axis=['x','y','z'].indexOf(settings.axis),height=dimensions[axis],other=dimensions.filter((_,i)=>i!==axis),radius=Math.max(...other)/2;
  const localCenter=massProperties.center(T,runtime,p);localCenter[settings.axis]+=settings.centerOfMassY*p.bounds.getSize(V())[settings.axis];const offset=localCenter.clone().sub(center).multiply(a.scale);
  const orientation=Q().setFromUnitVectors(new T.Vector3(0,1,0),new T.Vector3().setComponent(axis,1));
  const add=(s,along=0)=>{const point=V().setComponent(axis,along).sub(offset);body.addShape(s,cv(point),cq(orientation));};
  const assembly=handling.rigidContactBoxes&&handling.rigidContactBoxes(p);
  if(assembly){for(const box of assembly){const size=box.getSize(V()).multiply(a.scale),point=box.getCenter(V()).sub(localCenter).multiply(a.scale);body.addShape(new C.Box(cv(size.multiplyScalar(.5))),cv(point));}}
  else if(p.packing){
   const b=p.bounds,i=p.packing.inner,boxes=[new T.Box3(b.min.clone(),new T.Vector3(b.max.x,i.min.y,b.max.z)),new T.Box3(b.min.clone(),new T.Vector3(i.min.x,b.max.y,b.max.z)),new T.Box3(new T.Vector3(i.max.x,b.min.y,b.min.z),b.max.clone()),new T.Box3(b.min.clone(),new T.Vector3(b.max.x,b.max.y,i.min.z)),new T.Box3(new T.Vector3(b.min.x,b.min.y,i.max.z),b.max.clone())];
   for(const box of boxes){const size=box.getSize(V()).multiply(a.scale),point=box.getCenter(V()).sub(localCenter).multiply(a.scale);body.addShape(new C.Box(cv(size.multiplyScalar(.5))),cv(point));}
  }else if(settings.shape==='sphere')body.addShape(new C.Sphere(Math.max(...dimensions)/2),cv(offset.clone().negate()));
  else if(settings.shape==='bottle'){add(new C.Cylinder(radius*.92,radius,height*.76,16),-height*.12);add(new C.Cylinder(radius*.42,radius*.92,height*.1,16),height*.31);add(new C.Cylinder(radius*.42,radius*.42,height*.14,12),height*.43);}
  else if(settings.shape==='cylinder')add(new C.Cylinder(radius,radius,height,20));
  else body.addShape(new C.Box(new C.Vec3(dimensions[0]/2,dimensions[1]/2,dimensions[2]/2)),cv(offset.clone().negate()));
  return{center:localCenter,scale:a.scale,settings,minRadius:Math.max(.008,Math.min(...dimensions)/2)};
 }
 function make(p,dynamic){
  const settings=config(p),mass=dynamic?runtime.productMetadata(p).mass:0,body=new C.Body({mass,material:new C.Material({friction:settings.friction,restitution:settings.restitution}),linearDamping:settings.linearDamping,angularDamping:settings.angularDamping,allowSleep:true,sleepSpeedLimit:.055,sleepTimeLimit:.45});
  const info=shape(body,p,settings);body.updateMassProperties();copy(body,p,info.center);world.addBody(body);return Object.assign({body,product:p,lastMatrix:p.object.matrixWorld.clone()},info);
 }
 api.remove=p=>{const e=bodies.get(p);if(e){world.removeBody(e.body);bodies.delete(p);}const s=statics.get(p.object);if(s){world.removeBody(s.body);statics.delete(p.object);}};
 api.activate=p=>{
  if(config(p).mode==='fixed')return false;
  api.remove(p);
  if(bodies.size>=MAX_BODIES){const oldest=[...bodies.values()].find(e=>e.body.sleepState===C.Body.SLEEPING);if(oldest){api.remove(oldest.product);api.stats.retired++;}else{if(runtime.time>=noticeAt){noticeAt=runtime.time+5;runtime.notify('Muchas cargas activas: se simplifica temporalmente la física de las nuevas.');}return false;}}
  const e=make(p,true),f=p.freeMotion||{},gain=e.settings.throwGain;const velocity=f.velocity||V(),angular=f.angular||V();e.body.velocity.copy(cv(velocity.clone().clampLength(0,6).multiplyScalar(gain)));e.body.angularVelocity.copy(cv(angular.clone().clampLength(0,12).multiplyScalar(gain)));e.body.wakeUp();p.physicsSleeping=false;bodies.set(p,e);return true;
 };
 function syncStatic(key,box,matrix,product){
  let e=statics.get(key);
  if(product){if(!e){e=make(product,false);statics.set(key,e);}copy(e.body,product,e.center);return;}
  for(const axis of ['x','y','z'])if(box.max[axis]-box.min[axis]<.002){const middle=(box.min[axis]+box.max[axis])/2;box.min[axis]=middle-.001;box.max[axis]=middle+.001;}
  const signature=box.min.toArray().concat(box.max.toArray()).join(',');
  if(e&&e.signature!==signature){world.removeBody(e.body);statics.delete(key);e=null;}
  if(!e){const size=box.getSize(V());if(Math.min(size.x,size.y,size.z)<.00001)return;const body=new C.Body({mass:0,material});body.addShape(new C.Box(cv(size.multiplyScalar(.5))));e={body,signature,localCenter:box.getCenter(V())};world.addBody(body);statics.set(key,e);}
  const pos=V(),q=Q(),scale=V();matrix.decompose(pos,q,scale);e.body.position.copy(cv(e.localCenter.clone().applyMatrix4(matrix)));e.body.quaternion.copy(cq(q));e.body.aabbNeedsUpdate=true;
 }
 function environment(){
  const collision=runtime.ctx.collisionWorld;if(!collision||!collision.collisionEntries)return;const needed=new Set(),products=[...runtime.products.values()],ignore=products.map(p=>p.object),queries=[...bodies.values()].filter(e=>e.body.sleepState!==C.Body.SLEEPING).map(e=>e.product.bounds.clone().applyMatrix4(e.product.object.matrixWorld).expandByScalar(.6+e.body.velocity.length()*.04));
  if(!queries.length&&runtime.time<scanAt)return;scanAt=runtime.time+.1;if(!queries.length)for(const e of bodies.values())queries.push(e.product.bounds.clone().applyMatrix4(e.product.object.matrixWorld).expandByScalar(.2));
  for(const query of queries){
   for(const entry of collision.collisionEntries(query,{ignore})){
    if(needed.size>=MAX_STATICS)break;const object=entry.object,geometry=object.geometry;if(!geometry.boundingBox)geometry.computeBoundingBox();if(!geometry.boundingBox||geometry.boundingBox.isEmpty())continue;
    if(object.userData.cadVisual){
     if(!compounds.has(geometry))compounds.set(geometry,boxCompounds(T,geometry));const boxes=compounds.get(geometry);
     if(boxes&&boxes.length>1){
      const position=V(),rotation=Q(),scale=V();object.matrixWorld.decompose(position,rotation,scale);const signature=scale.toArray().join(',');let e=statics.get(object);
      if(e&&(e.geometry!==geometry||e.signature!==signature)){world.removeBody(e.body);statics.delete(object);e=null;}
      if(!e){const body=new C.Body({mass:0,material});for(const box of boxes){const size=box.getSize(V()).multiply(scale).toArray().map(Math.abs),center=box.getCenter(V()).multiply(scale);body.addShape(new C.Box(new C.Vec3(size[0]/2,size[1]/2,size[2]/2)),cv(center));}e={body,geometry,signature};world.addBody(body);statics.set(object,e);}
      e.body.position.copy(cv(position));e.body.quaternion.copy(cq(rotation));e.body.aabbNeedsUpdate=true;needed.add(object);continue;
     }
    }
    if(object.userData.vehicleForkBlade){
     let actor=object;while(actor&&!actor.userData.editorId)actor=actor.parent;const record=actor&&runtime.records.get(actor.userData.editorId),vehicle=record&&record.components.vehicle,api=runtime.vehicleRuntime,tool=vehicle&&api&&api.rig(record).forks;
     if(tool){
      let keys=forkKeys.get(tool);if(!keys){keys=[{},{}];forkKeys.set(tool,keys);}const position=V(),rotation=Q(),scale=V();tool.matrixWorld.decompose(position,rotation,scale);const matrix=M().compose(position,rotation,new T.Vector3(1,1,1)),c=vehicle.config;
      for(let i=0;i<2;i++){const side=i?1:-1,box=new T.Box3(new T.Vector3(side*c.forkSpread/2-c.forkWidth/2,-c.forkThickness,0),new T.Vector3(side*c.forkSpread/2+c.forkWidth/2,0,c.forkLength));box.min.multiply(scale);box.max.multiply(scale);syncStatic(keys[i],box,matrix);needed.add(keys[i]);}
      continue;
     }
    }
    const a=V(),q=Q(),scale=V();object.matrixWorld.decompose(a,q,scale);const local=geometry.boundingBox.clone();local.min.multiply(scale);local.max.multiply(scale);const min=local.min.clone().min(local.max),max=local.max.clone().max(local.min);local.set(min,max);
    const matrix=M().compose(a,q,new T.Vector3(1,1,1));syncStatic(object,local,matrix);needed.add(object);
   }
   for(const p of products){if(bodies.has(p)||p.packedInto||!visible(p.object)||!query.intersectsBox(p.bounds.clone().applyMatrix4(p.object.matrixWorld)))continue;if(needed.size>=MAX_STATICS)break;syncStatic(p.object,null,null,p);needed.add(p.object);}
  }
  for(const [key,e]of statics)if(!needed.has(key)){world.removeBody(e.body);statics.delete(key);}
  api.stats.staticBodies=statics.size;
 }
 function available(p){return runtime.products.has(p.object)&&visible(p.object)&&!p.heldBy&&!p.robotOwnerId&&!p.vehicleOwnerId&&!p.packedInto&&!p.processorLocked&&!(p.sourceEntry&&p.sourceEntry.ownerId)&&!(p.item&&(p.item.beltId||p.item.palletOwnerId));}
 api.supported=p=>{
  const e=bodies.get(p);if(!e)return null;e.body.updateAABB();const b=e.body.aabb,min=b.lowerBound,max=b.upperBound,depth=Math.max(.02,max.y-min.y);let supported=false;
  for(const [x,z]of [[.5,.5],[.1,.1],[.1,.9],[.9,.1],[.9,.9]]){const from=new C.Vec3(min.x+(max.x-min.x)*x,min.y+depth*.6,min.z+(max.z-min.z)*z),to=new C.Vec3(from.x,min.y-.035,from.z);world.raycastAll(from,to,{skipBackfaces:true},hit=>{if(hit.body!==e.body&&hit.hitPointWorld.y>=min.y-.035)supported=true;});if(supported)break;}return supported;
 };
 api.step=dt=>{
  for(const [p,e]of bodies){if(!available(p)){api.remove(p);handling.free.delete(p);handling.sleeping.delete(p);p.freeMotion=null;continue;}
   p.object.updateWorldMatrix(true,false);if(!p.object.matrixWorld.equals(e.lastMatrix)){copy(e.body,p,e.center);e.body.wakeUp();}
  }
  for(const p of handling.free)if(!available(p)){handling.free.delete(p);p.freeMotion=null;}else if(!bodies.has(p))api.activate(p);
  if(!bodies.size)return;environment();accumulator=Math.min(accumulator+Math.max(0,dt),.1);let iterations=0;
  while(accumulator>=STEP-1e-10&&iterations++<12){
   let count=1;for(const e of bodies.values())if(e.body.sleepState!==C.Body.SLEEPING)count=Math.max(count,Math.min(4,Math.ceil(e.body.velocity.length()*STEP/(e.minRadius*.5))));
   for(let n=0;n<count;n++){world.step(STEP/count);api.stats.substeps++;}accumulator-=STEP;api.stats.steps++;
   // Rolling resistance removes energy only at a real contact. It never
   // stops a thrown bottle's rotation in mid-air or snaps it upright.
   const touching=new Set();for(const c of world.contacts){touching.add(c.bi);touching.add(c.bj);}
   for(const e of bodies.values())if(touching.has(e.body)&&e.body.sleepState!==C.Body.SLEEPING){const speed=e.body.angularVelocity.length(),drag=e.settings.rollingResistance*9.81*STEP/Math.max(.025,e.minRadius);if(speed>0)e.body.angularVelocity.scale(Math.max(0,1-drag/speed),e.body.angularVelocity);e.rest=e.body.velocity.lengthSquared()+e.body.angularVelocity.lengthSquared()*e.minRadius*e.minRadius<.0004?(e.rest||0)+STEP:0;if(e.rest>.45)e.body.sleep();}else e.rest=0;
  }
  api.stats.active=api.stats.sleeping=0;
  for(const [p,e]of bodies){const b=e.body;if(!finite(b.position)||!finite(b.velocity)||!finite(b.angularVelocity)||![b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w].every(Number.isFinite)||b.position.y< -20){api.remove(p);handling.free.delete(p);handling.sleeping.delete(p);p.freeMotion=null;continue;}
   const rotation=new T.Quaternion(b.quaternion.x,b.quaternion.y,b.quaternion.z,b.quaternion.w).normalize(),position=new T.Vector3(b.position.x,b.position.y,b.position.z),offset=e.center.clone().multiply(e.scale).applyQuaternion(rotation);runtime.setProductMatrix(p,M().compose(position.sub(offset),rotation,e.scale));e.lastMatrix.copy(p.object.matrixWorld);
   if(b.sleepState===C.Body.SLEEPING){p.freeMotion=null;p.physicsSleeping=true;handling.free.delete(p);handling.sleeping.add(p);api.stats.sleeping++;}
   else{p.physicsSleeping=false;p.freeMotion={velocity:new T.Vector3(b.velocity.x,b.velocity.y,b.velocity.z),angular:new T.Vector3(b.angularVelocity.x,b.angularVelocity.y,b.angularVelocity.z),rest:0};handling.free.add(p);handling.sleeping.delete(p);api.stats.active++;
    if(b.velocity.y<=.1){const plan=handling.packPlan(p);if(plan){const inverse=M().getInverse(plan.parent.object.matrixWorld),current=p.bounds.clone().applyMatrix4(inverse.multiply(p.object.matrixWorld));if(current.min.y-plan.bounds.min.y<.035){api.remove(p);handling.pack(p,plan);continue;}}}
    const belt=runtime.findProductBelt(p,.025);if(belt&&Math.abs(b.velocity.y)<.2&&runtime.captureProduct(p,belt)){api.remove(p);handling.free.delete(p);p.freeMotion=null;}
   }
  }
 };
 api.restore=()=>{api.clear();handling.free.clear();handling.sleeping.clear();for(const p of runtime.products.values())if(available(p)){if(p.freeMotion)handling.free.add(p);else if(p.physicsSleeping&&bodies.size<MAX_BODIES){const e=make(p,true);e.body.sleep();bodies.set(p,e);handling.sleeping.add(p);}}};
 api.clear=()=>{for(const b of [...world.bodies])world.removeBody(b);bodies.clear();statics.clear();accumulator=0;scanAt=0;};
 return api;
}
module.exports={create,STEP,MAX_BODIES,MAX_STATICS};
