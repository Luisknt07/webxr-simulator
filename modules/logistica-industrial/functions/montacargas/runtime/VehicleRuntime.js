import * as THREE from 'three';
import vehicles from '../schema/vehicles.js';
import {updateVehiclePose} from './VehiclePrefabs.js';
import {getGeometryTree} from '../../../../../packages/render-three/src/GeometryAcceleration.js';

const INPUT_KEYS=['throttle','steer','brake','lift','tilt','reach','sideShift','turret'];
const zeroInput=()=>({throttle:0,steer:0,brake:0,lift:0,tilt:0,reach:0,sideShift:0,turret:0});
function visible(object){for(let node=object;node;node=node.parent)if(!node.visible)return false;return true;}
const clamp=THREE.Math.clamp;
function approach(value,target,amount){return value<target?Math.min(target,value+amount):Math.max(target,value-amount);}
function matrixRotation(matrix){const rotation=new THREE.Quaternion();matrix.decompose(new THREE.Vector3(),rotation,new THREE.Vector3());return rotation;}
function footprint(bounds,matrix,y=bounds.min.y){return [[bounds.min.x,y,bounds.min.z],[bounds.max.x,y,bounds.min.z],[bounds.max.x,y,bounds.max.z],[bounds.min.x,y,bounds.max.z]].map(point=>new THREE.Vector3().fromArray(point).applyMatrix4(matrix).toArray());}
function within(object,parent){for(let node=object;node;node=node.parent)if(node===parent)return true;return false;}
function tineSection(config, side, transform, start, end) {
  const box = new THREE.Box3(), corner = new THREE.Vector3();
  for (const z of [start, end]) for (const dx of [-config.forkWidth/2, config.forkWidth/2]) for (const y of [-config.forkThickness, 0]) {
    box.expandByPoint(corner.set(side * config.forkSpread/2 + dx, y, z).applyMatrix4(transform));
  }
  return box;
}

function tineBounds(config, side) {
  const x = side * config.forkSpread / 2, half = config.forkWidth / 2;
  return new THREE.Box3(new THREE.Vector3(x - half, -config.forkThickness, .02), new THREE.Vector3(x + half, 0, config.forkLength));
}

function tineRadius(matrix, extent) {
  const e = matrix.elements;
  return extent.x * Math.hypot(e[0],e[1],e[2]) + extent.y * Math.hypot(e[4],e[5],e[6]) + extent.z * Math.hypot(e[8],e[9],e[10]);
}

function forkSweep(from, to, extent, worldRadius) {
  const start = new THREE.Vector3(), end = new THREE.Vector3(), a = new THREE.Quaternion(), b = new THREE.Quaternion();
  from.decompose(start, a, new THREE.Vector3());
  to.decompose(end, b, new THREE.Vector3());
  a.normalize(); b.normalize();
  // An edited parent can have non-uniform scale. Preserve the complete
  // linear part, including shear, while interpolating the rigid rotation.
  const residual = (matrix, rotation) => new THREE.Matrix4().makeRotationFromQuaternion(rotation.clone().inverse()).multiply(matrix);
  const axesA = residual(from, a), axesB = residual(to, b), delta = new THREE.Matrix4();
  for (let i = 0; i < 12; i++) delta.elements[i] = axesB.elements[i] - axesA.elements[i];
  const angle = a.angleTo(b), change = tineRadius(delta, extent);
  const travel = start.distanceTo(end) + worldRadius * angle + change;
  const position = new THREE.Vector3(), axes = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  return {
    steps: Math.max(1, Math.ceil(travel / .01)),
    arcMargin: worldRadius * (1 - Math.cos(angle / 2)) + change,
    at(t, matrix) {
      if (t === 0 || t === 1) return matrix.copy(t === 0 ? from : to);
      for (let i = 0; i < 12; i++) axes.elements[i] = axesA.elements[i] + delta.elements[i] * t;
      return matrix.makeRotationFromQuaternion(rotation.copy(a).slerp(b, t)).multiply(axes).setPosition(position.copy(start).lerp(end, t));
    }
  };
}

/** Grounded kinematic industrial trucks. No rigid-body stability certification. */
export default class VehicleRuntime {
  constructor(runtime){this.runtime=runtime;this.carrierMeshes=new WeakMap();this.loadPhysics=vehicles.loadPhysics.create(THREE,this);}
  attach(record,component){const c=component.config;let visualRoot=record.object;record.object.traverse(node=>{if(node.userData.vehicleRig)visualRoot=node;});
    const pose=vehicles.initialPose(c);
    Object.assign(component,{enabled:true,powered:c.powered,running:c.running&&!c.emergency,parkingBrake:c.parkingBrake,paused:c.paused,emergency:c.emergency,lights:c.lights,
      speed:c.speed,actualSpeed:0,steering:0,longitudinalAcceleration:0,input:zeroInput(),inputAge:Infinity,visualRoot,pose,initialPose:Object.assign({},pose),entry:null,queue:[],loadMatrix:null,
      distance:0,elapsed:0,runSeconds:0,idleSeconds:0,blockedSeconds:0,received:0,delivered:0,receivedUnits:0,deliveredUnits:0,blocked:false,hydraulicMoving:false,warning:'',hornCount:0,driving:false,
      batteryPercent:c.batteryPercent,loadCenter:c.loadCenter,originWorld:record.object.getWorldPosition(new THREE.Vector3()),homeMatrix:record.object.matrixWorld.clone(),routeIndex:0,trailerId:'',towedBy:'',reverseElapsed:0,
      ownerId:record.id,missionStage:'route',missionStatus:'Preparada',missionWaiting:'',missionElapsed:0,missionDock:null,missionDelivery:null,missionCandidate:null,missionEntryId:'',missionObstacle:false,missionsCompleted:0});
    const homeYaw=Math.atan2(new THREE.Vector3(0,0,1).transformDirection(component.homeMatrix).x,new THREE.Vector3(0,0,1).transformDirection(component.homeMatrix).z);
    component.route=vehicles.parseWaypoints(c).map(point=>Object.assign({},point,{position:new THREE.Vector3(point.x,0,point.z).applyMatrix4(component.homeMatrix),speed:point.speed||c.speed},point.yaw===undefined?{}:{yaw:point.yaw+homeYaw}));
    updateVehiclePose(visualRoot,pose);
    ['enabled','powered','running','parkingBrake','paused','emergency','lights'].forEach(key=>record.writable.push({key,type:'boolean',label:key}));
    record.writable.push({key:'speed',type:'number',label:'Límite de velocidad · m/s',min:.1,max:5});
  }
  record(value){return typeof value==='string'?this.runtime.records.get(value):value;}
  component(value){const record=this.record(value);return record&&record.components.vehicle;}
  rig(record){const c=record.components.vehicle;return c.visualRoot.userData.vehicleRig;}
  operational(v){return v.enabled&&v.powered&&v.running&&!v.paused&&!v.emergency&&v.batteryPercent>0;}
  setInput(value,input={}){const record=this.record(value),v=record&&record.components.vehicle;if(!v)return false;const next=zeroInput();INPUT_KEYS.forEach(key=>{const n=input[key];if(n!==undefined&&(!Number.isFinite(n)||Math.abs(n)>1))throw new Error('Entrada de conducción fuera de rango: '+key);next[key]=n||0;});next.brake=clamp(next.brake,0,1);v.input=next;v.inputAge=0;return true;}
  warn(record,message){const v=record.components.vehicle;if(v.warning!==message)this.runtime.event(record.id,'vehicle-warning',message);v.warning=message;return false;}
  variables(record){const v=record.components.vehicle,c=v.config,load=v.entry&&this.runtime.productMetadata(v.entry.product);const tool=this.rig(record).forks;const height=tool?tool.getWorldPosition(new THREE.Vector3()).y-v.originWorld.y:0;
    return {...this.runtime.vehicleTraining&&this.runtime.vehicleTraining.variables(record),enabled:v.enabled,powered:v.powered,running:v.running,parkingBrake:v.parkingBrake,paused:v.paused,emergency:v.emergency,lights:v.lights,speed:v.speed,actualSpeed:v.actualSpeed,
      lift:this.liftHeight(v),forkHeight:height,tilt:v.pose.tilt,reach:v.pose.reach,sideShift:v.pose.sideShift,turret:v.pose.turret,steer:v.pose.steer,
      boomAngle:v.pose.boomAngle,loadKg:load?load.mass:0,capacityKg:this.capacity(v,load),payloadKg:c.payloadKg,loaded:!!v.entry,inFlight:v.entry?1:0,queued:v.entry?1:0,
      entryCount:v.received,exitCount:v.delivered,received:v.received,delivered:v.delivered,receivedUnits:v.receivedUnits,deliveredUnits:v.deliveredUnits,
      distance:v.distance,actualAcceleration:v.longitudinalAcceleration||0,lostLoads:v.lostLoads||0,loadSlipM:v.loadContact&&v.loadContact.slipM||0,loadSupportMarginM:v.loadContact&&v.loadContact.marginM||0,loadNormalN:v.loadContact&&v.loadContact.normalN||0,runSeconds:v.runSeconds,idleSeconds:v.idleSeconds,blockedSeconds:v.blockedSeconds,blocked:v.blocked,hydraulicMoving:v.hydraulicMoving,warning:v.warning,batteryPercent:v.batteryPercent,
      hornCount:v.hornCount,trailerId:v.trailerId,towedBy:v.towedBy,family:c.family,variant:c.variant,missionStage:v.missionStage,missionStatus:v.missionStatus,waitingForLoad:v.missionWaiting==='source',waitingForCapacity:v.missionWaiting==='capacity',routeIndex:v.routeIndex,routePoints:v.route.length,missionsCompleted:v.missionsCompleted,missionObstacle:v.missionObstacle};
  }
  liftHeight(v){return v.config.family==='telehandler'?Math.max(0,(v.config.boomLength+v.pose.reach)*Math.sin(v.pose.boomAngle)):v.pose.lift;}
  capacity(v,metadata,actualCenter){const center=Number.isFinite(actualCenter)?actualCenter:v.entry?v.loadCenter:metadata?metadata.depth/2:v.config.loadCenter;return vehicles.effectiveCapacity(v.config,{lift:this.liftHeight(v),reach:v.pose.reach,loadCenter:Math.max(v.config.loadCenter,center)});}
  command(value,action,amount){const record=this.record(value),v=record&&record.components.vehicle;if(!v)return false;
    if(action==='resetMission'){if(Math.abs(v.actualSpeed)>.025)return false;this.unreserve(v);v.routeIndex=0;v.missionStage='route';v.missionElapsed=0;v.missionDock=null;v.missionDelivery=null;v.missionObstacle=false;v.missionStatus='Misión reiniciada; conserva la carga actual.';return true;}
    if(action==='start'){v.missionObstacle=false;v.blocked=false;}
    if(action==='pause'){if(!v.powered||!v.running||v.emergency)return false;if(this.runtime.setVariable)this.runtime.setVariable(record.id,'paused',!v.paused);else v.paused=!v.paused;if(v.paused){v.actualSpeed=0;v.longitudinalAcceleration=0;}return true;}
    if(action==='pickup'||action==='takeLoad')return this.pickup(record,undefined,true);
    if(action==='release'||action==='dropLoad')return this.release(record,undefined,true);
    if(action==='horn'){v.hornCount++;this.runtime.event(record.id,'vehicle-horn','Bocina');return true;}
    if(action==='couple'||action==='uncouple')return action==='couple'?this.couple(record):this.uncouple(record);
    const key=action==='powerOn'||action==='powerOff'?'powered':action==='start'||action==='stop'?'running':action==='emergency'||action==='resetEmergency'?'emergency':action==='parkingBrake'?'parkingBrake':action==='lights'?'lights':null;
    if(key){const next=['powerOn','start','emergency'].includes(action)?true:['powerOff','stop','resetEmergency'].includes(action)?false:typeof amount==='boolean'?amount:!v[key];
      if(key==='running'&&next&&(!v.powered||v.emergency))throw new Error('Enciende y rearma el vehículo antes de habilitarlo.');
      if(this.runtime.setVariable)this.runtime.setVariable(record.id,key,next);else v[key]=next;
      if(key==='running'||key==='powered'&&!next||key==='emergency'&&next)v.paused=false;
      if(key==='powered'&&!next||key==='emergency'&&next){v.running=false;v.actualSpeed=0;v.input=zeroInput();}if(action==='stop'||key==='powered'&&!next||key==='emergency')v.longitudinalAcceleration=0;if(action==='resetEmergency')v.warning='';return true;}
    throw new Error('Mando de vehículo no compatible: '+action);
  }
  productPockets(product){let pockets=product.object.userData.forkPockets||product.object.userData.sourceProduct&&product.object.userData.sourceProduct.forkPockets;if(!pockets)product.object.traverse(node=>{if(!pockets&&node.userData.forkPockets)pockets=node.userData.forkPockets;});return pockets;}
  pocketClearance(record,product,side,forkMatrix,productMatrix){const c=record.components.vehicle.config,forks=this.rig(record).forks,pockets=this.productPockets(product);if(!pockets||!forks)return null;product.object.updateWorldMatrix(true,false);const matrix=forkMatrix||forks.matrixWorld,palletMatrix=productMatrix||product.object.matrixWorld;
    const inverse=new THREE.Matrix4().getInverse(palletMatrix),transform=new THREE.Matrix4().multiplyMatrices(inverse,matrix),normal=new THREE.Vector3(0,1,0).transformDirection(palletMatrix),up=new THREE.Vector3(0,1,0).transformDirection(matrix);
    if(normal.dot(up)<.98)return null;const forward=new THREE.Vector3(0,0,1).transformDirection(transform),axis=Math.abs(forward.x)>Math.abs(forward.z)?'x':'z';
    if(Math.max(Math.abs(forward.x),Math.abs(forward.z))<.985||pockets.approachAxes&&!pockets.approachAxes.includes(axis))return null;
    const across=axis==='x'?'z':'x',centers=axis==='x'?pockets.centersZ:pockets.centersX,width=axis==='x'?(pockets.widthZ||pockets.width):(pockets.widthX||pockets.width);
    if(!Array.isArray(centers)||!Number.isFinite(width)||!Number.isFinite(pockets.minY)||!Number.isFinite(pockets.maxY))return null;
    const overlap=product.bounds.clone().applyMatrix4(new THREE.Matrix4().getInverse(transform)),start=Math.max(0,overlap.min.z),end=Math.min(c.forkLength,overlap.max.z);if(end<=start)return null;
    const section=tineSection(c,side,transform,start,end);
    const index=centers.findIndex(center=>section.min[across]>=center-width/2-1e-5&&section.max[across]<=center+width/2+1e-5);if(index<0||section.min.y<pockets.minY-1e-5||section.max.y>pockets.maxY+1e-5)return null;
    const scale=product.object.getWorldScale(new THREE.Vector3());
    return {index,axis,across,start,end,gap:Math.max(0,pockets.maxY-section.max.y)*Math.abs(scale.y),verticalM:(pockets.maxY-pockets.minY-(section.max.y-section.min.y))*Math.abs(scale.y),lateralM:Math.min(section.min[across]-(centers[index]-width/2),centers[index]+width/2-section.max[across])*Math.abs(scale[across]),widthM:width*Math.abs(scale[across])};
  }
  compatible(product){const m=this.runtime.productMetadata(product);return m.loadMode==='pallet'||m.productType==='pallet'||!!this.productPockets(product);}
  pickupRestriction(record,product){
    const interlock=record&&record.components.vehicle&&record.components.vehicle.operatorInterlock;
    if(!interlock||interlock.scope!=='load'||!Array.isArray(interlock.sourceIds)||!product)return '';
    const owner=product.sourceEntry&&product.sourceEntry.ownerId||product.item&&product.item.palletOwnerId||product.vehicleOwnerId;
    return interlock.sourceIds.includes(owner)?interlock.instruction+' Usa «'+interlock.label+'».':'';
  }
  transferableCart(record,product){if(!product.vehicleOwnerId)return true;const owner=this.runtime.records.get(product.vehicleOwnerId),cart=owner&&owner.components.vehicle;if(!cart||cart.config.family!=='cart'||record.components.vehicle.config.family==='cart'||!cart.enabled||cart.paused||cart.emergency||cart.driving||Math.abs(cart.actualSpeed)>.05||!cart.entry||cart.entry.product!==product)return false;const tractor=this.runtime.records.get(cart.towedBy);return !tractor||Math.abs(tractor.components.vehicle.actualSpeed)<=.05;}
  forkCandidate(record,product){const v=record.components.vehicle,c=v.config,rig=this.rig(record),forks=rig.forks;if(!forks||product.heldBy||product.robotOwnerId||product.robotReservedBy||product.vehicleReservedBy&&product.vehicleReservedBy!==record.id||!this.transferableCart(record,product)||!visible(product.object))return null;
    const metadata=this.runtime.productMetadata(product);if(c.family!=='cart'&&!this.compatible(product))return null;
    if(this.runtime.processorRuntime&&!this.runtime.processorRuntime.canPickup(product)||this.runtime.palletQueueRuntime&&!this.runtime.palletQueueRuntime.canPickup(product))return null;
    const stockOwner=product.item&&this.runtime.records.get(product.item.palletOwnerId);if(stockOwner&&!this.runtime.palletQueueRuntime.rackAccess(stockOwner,product,record,true))return null;
    const conveyor=product.item&&this.runtime.records.get(product.item.beltId);if(conveyor&&conveyor.components.conveyor&&Math.abs(conveyor.components.conveyor.actualSpeed)>.025)return null;
    forks.updateWorldMatrix(true,false);product.object.updateWorldMatrix(true,false);
    const inverseFork=new THREE.Matrix4().getInverse(forks.matrixWorld),localBox=product.bounds.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverseFork,product.object.matrixWorld)),center=localBox.getCenter(new THREE.Vector3()),size=localBox.getSize(new THREE.Vector3());
    if(c.family==='cart')return Math.abs(center.x)<c.width*.4&&Math.abs(center.z)<c.length*.4&&Math.abs(localBox.min.y)<.1&&size.x<=c.width*1.3&&size.z<=c.length*1.3?{product,metadata,distance:center.length(),engage:0}:null;
    const start=Math.max(0,localBox.min.z),end=Math.min(c.forkLength,localBox.max.z),required=Math.min(c.forkLength*.58,size.z*.65);
    // Both tines must support the load centre inside their actual inserted
    // span. A long pallet resting only on its rear edge is not a secure load.
    // Actual clearance in two different pockets is the lateral authority.
    if(localBox.min.z<.005||end-start<required||center.z<start+.025||center.z>end-.025||size.x<c.forkSpread+c.forkWidth-.01)return null;
    const pockets=this.productPockets(product);if(!pockets)return null;
    let engage=0;const used=new Set();
    for(const side of [-1,1]){const clearance=this.pocketClearance(record,product,side);if(!clearance||used.has(clearance.index))return null;used.add(clearance.index);engage=Math.max(engage,clearance.gap);}if(engage>.085)return null;
    return {product,metadata,distance:center.length(),engage:Math.max(0,engage),loadCenter:center.z*Math.abs(forks.getWorldScale(new THREE.Vector3()).z),localBox,center,start,end,required};
  }
  pickupPlan(record,selectedProduct){const v=record.components.vehicle,c=v.config,refused=reason=>({ready:false,reason,candidate:null});if(!this.operational(v)||v.entry||Math.abs(v.actualSpeed)>.06)return refused('Habilita y detén el vehículo antes de tomar una carga.');if(!this.rig(record).forks)return refused('Este equipo utiliza enganche; no eleva cargas.');
    let candidate=null;this.runtime.products.forEach(product=>{if(selectedProduct&&product!==selectedProduct)return;const next=this.forkCandidate(record,product);if(next&&(!candidate||next.distance<candidate.distance))candidate=next;});
    if(!candidate)return refused('Introduce ambas horquillas alineadas en las entradas del pallet y ajusta la altura.');
    const {product,metadata}=candidate,plan={ready:false,candidate,reason:''};
    const preparationReason=this.pickupRestriction(record,product);if(preparationReason){plan.reason=preparationReason;return plan;}
    const trainingReason=this.runtime.vehicleTraining&&this.runtime.vehicleTraining.validatePickup(record,product);if(trainingReason){plan.reason=trainingReason;return plan;}
    const existing=product.sourceEntry,owner=existing&&this.runtime.records.get(existing.ownerId),inventory=owner&&(owner.components.source||owner.components.processor&&owner.components.processor.output);
    if(inventory&&inventory.queue[0]!==existing){plan.reason='Sólo se puede retirar la carga accesible de la estación.';return plan;}
    const pose=Object.assign({},v.pose);if(c.family==='telehandler'){const target=Math.sin(pose.boomAngle)+candidate.engage/(c.boomLength+pose.reach);if(target>Math.sin(c.boomAngleLimit)+1e-6){plan.reason='No queda recorrido de elevación para apoyar el pallet.';return plan;}pose.boomAngle=Math.asin(clamp(target,-.08,Math.sin(c.boomAngleLimit)));}else{if(pose.lift+candidate.engage>c.maxLift+1e-6){plan.reason='No queda recorrido de elevación para apoyar el pallet.';return plan;}pose.lift+=candidate.engage;}
    const capacity=this.capacity(Object.assign({},v,{pose}),metadata,candidate.loadCenter);plan.capacityKg=capacity;plan.pose=pose;
    if(metadata.mass>capacity+1e-6){plan.reason='La carga supera la capacidad didáctica disponible para esta altura y alcance.';return plan;}
    // Preview the same physical engagement used by pickup, without touching
    // inventory, warnings, counters, authored state or the live pose object.
    const before=v.pose,previous=this.mechanismBoxes(record);let clear;
    try{v.pose=pose;updateVehiclePose(v.visualRoot,pose);const world=this.runtime.ctx.collisionWorld;clear=this.mechanismClear(record,previous)&&!(world&&(world.testBox(product.bounds.clone().applyMatrix4(product.object.matrixWorld),this.cargoCollisionOptions(record,product))||this.carrierIntersects(record,product,product.object.matrixWorld)))&&!(c.family==='telehandler'&&this.rig(record).forks.getWorldPosition(new THREE.Vector3()).y-v.originWorld.y>c.maxLift+c.forkBaseHeight+.001);
      // A pallet jack's ground rollers must pass the pallet's lower boards
      // before lifting. Tine insertion alone accepted a shallow position that
      // became trapped on the first hydraulic movement. Preview the actual
      // wood/roller triangles at a small transport lift; retain every body and
      // pocket collision and leave both the load and live pose untouched.
      if(clear&&(this.rig(record).loadRollers||[]).length){
        const forks=this.rig(record).forks,relative=new THREE.Matrix4().getInverse(forks.matrixWorld).multiply(product.object.matrixWorld),top=Math.min(c.maxLift,pose.lift+Math.max(.035,Math.min(.15,c.carryLift))),samples=Math.min(12,Math.max(1,Math.ceil((top-pose.lift)/.012)));
        for(let sample=1;sample<=samples;sample++){
          const raised=Object.assign({},pose,{lift:pose.lift+(top-pose.lift)*sample/samples});v.pose=raised;updateVehiclePose(v.visualRoot,raised);
          const matrix=new THREE.Matrix4().multiplyMatrices(forks.matrixWorld,relative);
          if(this.carrierIntersects(record,product,matrix)){clear=false;plan.reason='Introduce más las uñas hasta que los rodillos pasen los travesaños inferiores del pallet.';break;}
        }
      }
    }
    finally{v.pose=before;updateVehiclePose(v.visualRoot,before);}
    plan.ready=clear;plan.reason=clear?'Ambas uñas insertadas; centro de carga apoyado.':plan.reason||'No hay espacio para apoyar la carga sobre las horquillas.';return plan;
  }
  pickup(record,selectedProduct,explicit=false){const v=record.components.vehicle,c=v.config,plan=this.pickupPlan(record,selectedProduct),refuse=reason=>{if(explicit&&this.runtime.vehicleTraining&&this.runtime.vehicleTraining.onAttemptFailed)this.runtime.vehicleTraining.onAttemptFailed(record,'pickup',Object.assign({},plan,{reason}));return this.warn(record,reason);};if(!plan.ready)return refuse(plan.reason);const candidate=plan.candidate,{product,metadata}=candidate,existing=product.sourceEntry,owner=existing&&this.runtime.records.get(existing.ownerId),inventory=owner&&(owner.components.source||owner.components.processor&&owner.components.processor.output);
    if(!this.applyPose(record,plan.pose,true))return refuse('No hay espacio para apoyar la carga sobre las horquillas.');
    if(this.runtime.manualProducts){this.runtime.manualProducts.free.delete(product);this.runtime.manualProducts.sleeping.delete(product);}product.freeMotion=null;product.unstableCargo=false;
    const entry=this.runtime.sourceRuntime.entryForProduct(record,product);
    if(inventory)this.runtime.sourceRuntime.remove(owner,entry,'vehículo',inventory);
    if(owner&&owner.components.palletQueue)this.runtime.palletQueueRuntime.picked(product);
    const cart=owner&&owner.components.vehicle;if(cart&&cart.entry===entry){cart.entry=null;cart.queue=[];cart.loadMatrix=null;cart.delivered++;cart.deliveredUnits+=entry.units;this.runtime.event(owner.id,'vehicle-delivered','Carga retirada del carro por un vehículo compatible.');}
    const beltOwner=product.item&&this.runtime.records.get(product.item.beltId),belt=beltOwner&&beltOwner.components.conveyor;if(belt){belt.packages=belt.packages.filter(item=>item!==product.item);belt.inFlight=belt.packages.length;belt.exitCount++;belt.exitUnits+=entry.units;this.runtime.packageCount--;product.item.beltId=null;}
    product.object.updateWorldMatrix(true,true);const matrix=product.object.matrixWorld.clone(),forks=this.rig(record).forks;
    entry.ownerId=record.id;entry.lineage=(entry.lineage||[]).concat(record.id).slice(-64);v.entry=entry;v.queue=[entry];v.loadCenter=candidate.loadCenter||c.loadCenter;v.loadMatrix=new THREE.Matrix4().getInverse(forks.matrixWorld).multiply(matrix);forks.add(product.object);this.runtime.setProductMatrix(product,matrix);
    product.item.box.copy(product.bounds).applyMatrix4(matrix);product.item.previous.copy(product.item.box);product.item.swept.copy(product.item.box);
    product.vehicleOwnerId=record.id;product.object.userData.vehicleOwnerId=record.id;product.processorLocked=true;product.processorOwnerId=record.id;
    if(v.missionCandidate===product){this.unreserve(v);v.missionEntryId=entry.id;v.missionStage='carry-lift';}
    Object.defineProperty(product.object,'industrialHeld',{value:true,configurable:true,writable:true,enumerable:false});this.runtime.sourceRuntime.entries.add(entry);v.received++;v.receivedUnits+=entry.units;v.warning='';this.runtime.invalidateCollision(product.object);
    if(inventory)this.runtime.sourceRuntime.materialize(owner,inventory);this.runtime.event(record.id,'vehicle-picked','Pallet tomado · '+metadata.mass.toFixed(1)+' kg.');if(this.runtime.vehicleTraining)this.runtime.vehicleTraining.onPickup(record,product);return true;
  }
  clearLock(product){delete product.vehicleOwnerId;delete product.object.userData.vehicleOwnerId;product.processorLocked=false;product.processorOwnerId='';this.runtime.restoreProductCollision(product);}
  restoreLock(record,product){product.vehicleOwnerId=record.id;product.object.userData.vehicleOwnerId=record.id;product.processorLocked=true;product.processorOwnerId=record.id;Object.defineProperty(product.object,'industrialHeld',{value:true,configurable:true,writable:true,enumerable:false});}
  seating(record,product,matrix){const v=record.components.vehicle,c=v.config;if(!v.entry||v.entry.product!==product||product.vehicleOwnerId!==record.id||!v.loadMatrix)return null;const forks=this.rig(record).forks,current=product.object.matrixWorld,delta=new THREE.Vector3().setFromMatrixPosition(matrix).y-new THREE.Vector3().setFromMatrixPosition(current).y,pose=Object.assign({},v.pose);if(Math.abs(delta)>.060001)return null;
    if(c.family==='telehandler'){const sine=Math.sin(pose.boomAngle)+delta/(c.boomLength+pose.reach);if(sine<-.08||sine>Math.sin(c.boomAngleLimit))return null;pose.boomAngle=Math.asin(sine);}else{pose.lift+=delta;if(pose.lift<-.00001||pose.lift>c.maxLift+.00001)return null;pose.lift=Math.max(0,pose.lift);}
    const metadata=this.runtime.productMetadata(product),priorCapacity=this.capacity(v,metadata),nextCapacity=this.capacity(Object.assign({},v,{pose}),metadata);if(metadata.mass>nextCapacity+1e-6&&nextCapacity<priorCapacity-1e-6)return null;
    const before=v.pose,previous=this.mechanismBoxes(record);let result=null;try{v.pose=pose;updateVehiclePose(v.visualRoot,pose);const forkMatrix=forks.matrixWorld.clone(),actual=new THREE.Matrix4().multiplyMatrices(forkMatrix,v.loadMatrix),left=this.pocketClearance(record,product,-1,forkMatrix,matrix),right=this.pocketClearance(record,product,1,forkMatrix,matrix),validSlots=c.family==='cart'||left&&right&&left.index!==right.index,world=this.runtime.ctx.collisionWorld,options=world&&this.cargoCollisionOptions(record,product),actualBox=product.bounds.clone().applyMatrix4(actual),movement=actualBox.getCenter(new THREE.Vector3()).sub(product.item.box.getCenter(new THREE.Vector3()));if(validSlots&&this.mechanismClear(record,previous)&&!(world&&(world.sweepBox(product.item.box,movement,options).blocked||world.testBox(actualBox,options)||this.carrierIntersects(record,product,actual)||world.testBox(product.bounds.clone().applyMatrix4(matrix),options)||this.carrierIntersects(record,product,matrix))))result={pose,forkMatrix,matrix:actual};}finally{v.pose=before;updateVehiclePose(v.visualRoot,before);}return result;
  }
  receivingForks(record,product,matrix){const fit=this.seating(record,product,matrix);return fit?[this.rig(record).forks]:[];}
  freeSupport(record,product,current){const world=this.runtime.ctx.collisionWorld,options=this.collisionOptions(record,product),bounds=product.bounds,box=bounds.clone().applyMatrix4(current),up=new THREE.Vector3(0,1,0).transformDirection(current),maximumGap=.06;
    const refused=reason=>({ready:false,reason,kind:'floor',support:null});
    if(up.y<.998)return refused('Nivela el pallet antes de apoyarlo; conserva la inclinación mientras está sujeto.');
    const samples=[];for(const x of [-.36,.36])for(const z of [-.36,.36])samples.push(new THREE.Vector3((bounds.min.x+bounds.max.x)/2+x*(bounds.max.x-bounds.min.x),bounds.min.y,(bounds.min.z+bounds.max.z)/2+z*(bounds.max.z-bounds.min.z)).applyMatrix4(current));
    const contacts=samples.map(point=>({point,y:-Infinity,object:null}));
    if(world){
      if(world.testBox(box,options))return refused('La carga intersecta un obstáculo; ajusta su posición antes de soltar.');
      const query=box.clone();query.min.y-=maximumGap+.01;query.max.y=box.min.y+.01;
      world.triangles(query,options,(triangle,object)=>{if(Math.abs(triangle.getNormal(new THREE.Vector3()).y)<.98)return false;for(const contact of contacts){const ray=new THREE.Ray(contact.point.clone().add(new THREE.Vector3(0,.006,0)),new THREE.Vector3(0,-1,0)),hit=ray.intersectTriangle(triangle.a,triangle.b,triangle.c,false,new THREE.Vector3());if(hit&&hit.y<=contact.point.y+.005&&hit.y>=contact.point.y-maximumGap&&hit.y>contact.y){contact.y=hit.y;contact.object=object;}}return false;});
    }else contacts.forEach(contact=>{if(contact.point.y>=record.components.vehicle.originWorld.y-.005&&contact.point.y-record.components.vehicle.originWorld.y<=maximumGap)contact.y=record.components.vehicle.originWorld.y;});
    if(contacts.some(contact=>!Number.isFinite(contact.y)))return refused('Baja la carga: necesita apoyo bajo los cuatro sectores del pallet, no sólo una esquina.');
    const shifts=contacts.map(contact=>contact.y+.003-contact.point.y);if(Math.max(...shifts)-Math.min(...shifts)>.012)return refused('El apoyo es desigual; nivela y coloca todo el pallet sobre una superficie estable.');
    const movement=new THREE.Vector3(0,Math.max(...shifts),0),matrix=current.clone().setPosition(new THREE.Vector3().setFromMatrixPosition(current).add(movement));
    if(world&&(world.sweepBox(box,movement,options).blocked||world.testBox(bounds.clone().applyMatrix4(matrix),options)))return refused('Un obstáculo impide apoyar completamente el pallet.');
    const object=contacts[0].object;let actor=object;while(actor&&!actor.userData.editorId)actor=actor.parent;
    return {ready:true,reason:'Pallet próximo a un apoyo completo y nivelado.',kind:'floor',matrix,support:{kind:'surface',id:actor&&actor.userData.editorId||'',name:object&&object.name||'Piso / superficie',gapM:Math.max(0,-movement.y),samples:contacts.map(contact=>[contact.point.x,contact.y,contact.point.z])}};
  }
  releasePlan(record,destination,assisted=false){const v=record.components.vehicle,entry=v.entry,runtime=this.runtime,refused=(reason,extra={})=>Object.assign({ready:false,reason,kind:'floor'},extra);if(!entry)return refused('No hay una carga sujeta.');if(!this.operational(v)||Math.abs(v.actualSpeed)>.06)return refused('Habilita y detén el vehículo antes de depositar la carga.');const product=entry.product;product.object.updateWorldMatrix(true,true);const current=product.object.matrixWorld.clone();
    if(!destination){const stock=runtime.palletQueueRuntime&&runtime.palletQueueRuntime.findPlacement(product,.35,matrix=>this.receivingForks(record,product,matrix)),belt=runtime.findProductBelt&&runtime.findProductBelt(product,.16);let processor=null;if(runtime.processorRuntime)runtime.records.forEach(target=>{const machine=target.components.processor;if(!machine||!visible(target.object)||!runtime.processorRuntime.fits(target,entry))return;const matrix=runtime.sourceRuntime.frontMatrix(target,product.bounds,product.scale,machine.input.position),distance=new THREE.Vector3().setFromMatrixPosition(current).distanceTo(new THREE.Vector3().setFromMatrixPosition(matrix));if(distance<=.30&&(!processor||distance<processor.distance))processor={record:target,matrix,distance,accepted:runtime.processorRuntime.canReceive(target,entry,true)};});
      if(stock){if(!stock.accepted)return refused('El almacén próximo está lleno o no admite esta carga.',{targetId:stock.record.id});destination={kind:'stock',matrix:stock.matrix,placement:stock,targetId:stock.record.id};}
      else if(processor){if(!processor.accepted)return refused('La estación próxima no admite esta carga o está ocupada.',{targetId:processor.record.id});destination={kind:'processor',matrix:processor.matrix||runtime.sourceRuntime.frontMatrix(processor.record,product.bounds,product.scale,processor.record.components.processor.input.position),targetId:processor.record.id};}
      else if(belt){const item=Object.assign({},product.item,{bounds:product.bounds,scale:product.scale,route:belt.route||'main',lateral:belt.lateral,mechanismStage:'receive',mechanismHeight:0,mechanismYaw:0});let matrix=runtime.packageMatrix(belt.record,belt.belt,belt.offset,item),orientation=matrixRotation(matrix).inverse().multiply(matrixRotation(current));item.orientationOffset=Math.atan2(new THREE.Vector3(0,0,1).applyQuaternion(orientation).x,new THREE.Vector3(0,0,1).applyQuaternion(orientation).z);matrix=runtime.packageMatrix(belt.record,belt.belt,belt.offset,item);destination={kind:'belt',matrix,targetId:belt.record.id,candidate:belt,orientationOffset:item.orientationOffset};}
    }
    const trainingReason=runtime.vehicleTraining&&runtime.vehicleTraining.validateDrop(record,destination);if(trainingReason)return refused(trainingReason,Object.assign({},destination||{},{trainingRejected:true}));
    if(!destination||destination.kind==='floor'){const support=this.freeSupport(record,product,current);if(!support.ready)return support;const seat=this.seating(record,product,support.matrix);if(!seat)return refused('Baja o nivela las horquillas: un obstáculo impide el ajuste final del apoyo.');const final=this.freeSupport(record,product,seat.matrix);if(!final.ready)return final;return Object.assign(support,{matrix:seat.matrix,pose:seat.pose});}
    const target=runtime.records.get(destination.targetId);if(!target||!visible(target.object))return refused('El destino no está disponible.',destination);
    const position=new THREE.Vector3().setFromMatrixPosition(current),wanted=new THREE.Vector3().setFromMatrixPosition(destination.matrix),movement=wanted.clone().sub(position),yaw=matrixRotation(current).angleTo(matrixRotation(destination.matrix)),horizontal=Math.hypot(movement.x,movement.z),vertical=Math.abs(movement.y),manual=v.config.mode==='manual'||v.driving,tolerance=Math.max(manual ? .06 : .025,v.config.dockTolerance),yawTolerance=manual ? .12 : .08;
    const plan=Object.assign({},destination,{ready:false,errors:{lateralM:horizontal,verticalM:vertical,yawRad:yaw},tolerances:{positionM:assisted ? .95 : tolerance,verticalM:assisted ? 1.5 : .06,yawRad:assisted ? Math.PI/4 : yawTolerance},support:{kind:destination.kind,id:target.id,name:target.object.name||target.id,gapM:Math.max(0,-movement.y)}});
    if(horizontal>(assisted ? .95 : tolerance)||vertical>(assisted ? 1.5 : .06)||yaw>(assisted ? Math.PI/4 : yawTolerance)){plan.reason='Acerca la carga al contorno del destino y bájala hasta el apoyo.';return plan;}
    if(destination.kind==='stock'){const stock=target.components.palletQueue,p=destination.placement;if(!stock||!stock.enabled||stock.queue.length>=stock.config.capacity||stock.queue.includes(entry)||stock.items.some(item=>(item.palletIndex||0)===(p.palletIndex||0)&&item.palletSlot===p.slot)){plan.reason='El almacén está lleno o su posición está ocupada.';return plan;}if(stock.rack&&!runtime.palletQueueRuntime.rackAccess(target,product,record,false,p.palletIndex)){plan.reason='Accede por la cara habilitada y utiliza el alcance necesario para esta posición.';return plan;}}
    else if(destination.kind==='processor'&&!runtime.processorRuntime.canReceive(target,entry,true)||destination.kind==='source'&&(!target.components.source||!target.components.source.enabled||target.components.source.queue.length||!runtime.sourceRuntime.fits(target,entry))||destination.kind==='belt'&&(!runtime.admissionReady(target,target.components.conveyor,false)||!runtime.productCompatible(target,target.components.conveyor,product,false)||target.components.conveyor.packages.length>=target.components.conveyor.config.maxPackages||runtime.packageCount>=500)){plan.reason='El destino no tiene capacidad o no admite este pallet.';return plan;}
    const seat=assisted?null:this.seating(record,product,destination.matrix);if(!assisted&&!seat){plan.reason='Baja o nivela las horquillas: las uñas deben permanecer dentro de sus huecos al apoyar.';return plan;}if(seat)plan.pose=seat.pose;
    const world=runtime.ctx.collisionWorld,options=this.collisionOptions(record,product),box=product.bounds.clone().applyMatrix4(current),targetBox=product.bounds.clone().applyMatrix4(destination.matrix);
    if(world&&((!assisted&&world.sweepBox(box,movement,options).blocked)||world.testBox(targetBox,options))){plan.reason='Un obstáculo o una carga ocupan el apoyo del destino.';return plan;}
    plan.ready=true;plan.assistance=assisted||manual&&(horizontal>.025||yaw>.08)?{translationM:horizontal,verticalM:vertical,yawRad:yaw}:null;plan.reason=plan.assistance?'Apoyo confirmado dentro del margen de ayuda. Al depositar se centra el pallet en la ubicación marcada.':'Carga alineada con un destino compatible y libre.';return plan;
  }
  release(record,destination,explicit=false,assisted=false){const v=record.components.vehicle,entry=v.entry;if(!entry){if(explicit&&this.runtime.vehicleTraining&&this.runtime.vehicleTraining.onAttemptFailed)this.runtime.vehicleTraining.onAttemptFailed(record,'drop',{reason:'No hay una carga sujeta.'});return false;}const plan=this.releasePlan(record,destination,assisted),refuse=reason=>{if(explicit&&this.runtime.vehicleTraining&&this.runtime.vehicleTraining.onAttemptFailed)this.runtime.vehicleTraining.onAttemptFailed(record,'drop',Object.assign({},plan,{reason}));return this.warn(record,reason);};if(!plan.ready)return refuse(plan.reason);const product=entry.product,runtime=this.runtime,target=runtime.records.get(plan.targetId);if(plan.pose&&!this.applyPose(record,plan.pose,true))return refuse('El apoyo cambió; conserva la carga y vuelve a comprobarlo.');const receivingIgnore=plan.kind==='belt'?this.receivingForks(record,product,plan.matrix):[];this.clearLock(product);let accepted=false;
    if(plan.kind==='stock')accepted=runtime.palletQueueRuntime.receive(target,entry,true,plan.placement);
    else if(plan.kind==='processor')accepted=runtime.processorRuntime.receive(target,entry,true);
    else if(plan.kind==='source')accepted=runtime.sourceRuntime.receive(target,entry);
    else if(plan.kind==='belt'){const previous=product.item&&product.item.orientationOffset;if(plan.orientationOffset!==undefined&&product.item)product.item.orientationOffset=plan.orientationOffset;accepted=runtime.captureProduct(product,plan.candidate||{record:target,belt:target.components.conveyor,offset:plan.offset,lateral:0,route:'main'},receivingIgnore);if(!accepted&&product.item)product.item.orientationOffset=previous;if(accepted)entry.ownerId='';}
    else{const root=runtime.document.getRoot(runtime.roomId)||runtime.ctx.scene;root.add(product.object);runtime.setProductMatrix(product,plan.matrix);entry.ownerId='';accepted=true;}
    if(!accepted){this.restoreLock(record,product);return refuse('El destino cambió; conserva la carga y vuelve a comprobar su capacidad.');}
    if(product.item){product.item.box.copy(product.bounds).applyMatrix4(product.object.matrixWorld);product.item.previous.copy(product.item.box);product.item.swept.copy(product.item.box);}
    v.delivered++;v.deliveredUnits+=entry.units;v.entry=null;v.queue=[];v.loadMatrix=null;v.warning='';runtime.invalidateCollision(product.object);runtime.event(record.id,'vehicle-delivered','Carga depositada · conserva identidad y contenido.');if(runtime.vehicleTraining)runtime.vehicleTraining.onDrop(record,product,plan);return true;
  }
  dockingMetrics(record,product){const v=record.components.vehicle,c=v.config,forks=this.rig(record).forks,pockets=product&&this.productPockets(product);if(!product||!forks||!pockets)return null;product.object.updateWorldMatrix(true,true);forks.updateWorldMatrix(true,false);
    const transform=new THREE.Matrix4().getInverse(forks.matrixWorld).multiply(product.object.matrixWorld),box=product.bounds.clone().applyMatrix4(transform),center=box.getCenter(new THREE.Vector3()),size=box.getSize(new THREE.Vector3()),inverse=new THREE.Matrix4().getInverse(product.object.matrixWorld).multiply(forks.matrixWorld),forward=new THREE.Vector3(0,0,1).transformDirection(inverse),axis=Math.abs(forward.x)>Math.abs(forward.z)?'x':'z',angles=(pockets.approachAxes||['x','z']).reduce((all,value)=>all.concat(value==='x'?[Math.PI/2,-Math.PI/2]:[0,Math.PI]),[]),angle=Math.atan2(forward.x,forward.z),wrap=value=>Math.atan2(Math.sin(value),Math.cos(value));let yaw=Math.PI;angles.forEach(value=>{const difference=wrap(angle-value);if(Math.abs(difference)<Math.abs(yaw))yaw=difference;});
    const scale=forks.getWorldScale(new THREE.Vector3()),top=new THREE.Vector3(0,pockets.maxY,0).applyMatrix4(product.object.matrixWorld).y,forkY=forks.getWorldPosition(new THREE.Vector3()).y,left=this.pocketClearance(record,product,-1),right=this.pocketClearance(record,product,1),required=Math.min(c.forkLength*.58,size.z*.65)*Math.abs(scale.z),actual=Math.max(0,Math.min(c.forkLength,box.max.z)-Math.max(0,box.min.z))*Math.abs(scale.z),clear=[left,right].filter(Boolean);
    // Measure the tips at the mouth even before the first millimetre of
    // insertion. A zero depth by itself cannot distinguish wood from a gap.
    const start=clamp(box.min.z,0,c.forkLength),end=clamp(box.max.z,start,c.forkLength);
    const tips=tineSection(c,-1,inverse,start,end).union(tineSection(c,1,inverse,start,end));
    const above=tips.max.y-pockets.maxY,below=pockets.minY-tips.min.y;
    const nearEntrance=box.min.z<c.forkLength+.65&&box.max.z>0;
    const heightAction=!nearEntrance?null:above>.001&&below>.001?'level':above>.001?'lower':below>.001?'raise':null;
    return {axis,center,heightAction,errors:{lateralM:center.x*Math.abs(scale.x),verticalM:forkY-top,yawRad:yaw},insertion:{actualM:actual,requiredM:required,ratio:required?actual/required:0,loadCenterM:center.z*Math.abs(scale.z),supported:actual>=required&&center.z>=Math.max(0,box.min.z)+.025&&center.z<=Math.min(c.forkLength,box.max.z)-.025&&!!left&&!!right&&left.index!==right.index},clearances:{forkGapM:clear.length===2?Math.min(left.lateralM,right.lateralM):null,pocketWidthM:clear.length?Math.min(...clear.map(value=>value.widthM)):null,verticalM:clear.length===2?Math.min(left.verticalM,right.verticalM):null},aligned:!!left&&!!right&&left.index!==right.index};
  }
  dockingGeometry(record,product,targetMatrix){const c=record.components.vehicle.config,rig=this.rig(record),forks=rig.forks,origin=record.object.getWorldPosition(new THREE.Vector3()),forward=new THREE.Vector3(0,0,1).transformDirection(record.object.matrixWorld),chassis=new THREE.Box3(new THREE.Vector3(-c.width/2,0,-c.length/2),new THREE.Vector3(c.width/2,0,c.length/2)),geometry={frame:{position:origin.toArray(),yaw:Math.atan2(forward.x,forward.z)},chassis:footprint(chassis,record.object.matrixWorld),forks:[],target:null,pockets:[]};
    if(forks&&vehicles.supports(c).forks)for(const side of [-1,1])geometry.forks.push(footprint(new THREE.Box3(new THREE.Vector3(side*c.forkSpread/2-c.forkWidth/2,0,0),new THREE.Vector3(side*c.forkSpread/2+c.forkWidth/2,0,c.forkLength)),forks.matrixWorld));
    if(!product)return geometry;const matrix=targetMatrix||product.object.matrixWorld;geometry.target=footprint(product.bounds,matrix);const pockets=this.productPockets(product);if(!pockets||!forks)return geometry;
    const inverse=new THREE.Matrix4().getInverse(product.object.matrixWorld).multiply(forks.matrixWorld),direction=new THREE.Vector3(0,0,1).transformDirection(inverse),axis=Math.abs(direction.x)>Math.abs(direction.z)?'x':'z',across=axis==='x'?'z':'x',centers=axis==='x'?pockets.centersZ:pockets.centersX,width=axis==='x'?(pockets.widthZ||pockets.width):(pockets.widthX||pockets.width),y=(pockets.minY+pockets.maxY)/2;
    (centers||[]).forEach(center=>{const box=product.bounds.clone();box.min[across]=center-width/2;box.max[across]=center+width/2;geometry.pockets.push(footprint(box,matrix,y));});return geometry;
  }
  /** Fresh detached telemetry; no reservation, inventory or authoring changes. */
  getDockingState(value){const record=this.record(value),v=record&&record.components.vehicle;if(!v)return null;record.object.updateWorldMatrix(true,true);const phase=v.entry?'drop':'pickup';let plan=phase==='drop'?this.releasePlan(record):this.pickupPlan(record),product=v.entry&&v.entry.product||plan.candidate&&plan.candidate.product;
    if(!product&&this.rig(record).forks){const tool=this.rig(record).forks.getWorldPosition(new THREE.Vector3());let distance=Infinity;this.runtime.products.forEach(candidate=>{if(candidate.heldBy||candidate.robotOwnerId||candidate.vehicleOwnerId&&!this.transferableCart(record,candidate)||!visible(candidate.object)||!this.compatible(candidate))return;const next=candidate.object.getWorldPosition(new THREE.Vector3()).distanceTo(tool);if(next<Math.min(distance,v.config.forkLength+1.6)){distance=next;product=candidate;}});}
    const metrics=this.dockingMetrics(record,product),metadata=product&&this.runtime.productMetadata(product),target=plan.targetId&&this.runtime.records.get(plan.targetId),id=target&&target.id||product&&product.record&&product.record.id||product&&product.sourceEntry&&product.sourceEntry.ownerId||'',capacity=plan.capacityKg===undefined?this.capacity(v,metadata,metrics&&metrics.insertion.loadCenterM):plan.capacityKg;let reason=plan.reason;
    let heightAction=null;
    if(!plan.ready&&metrics&&phase==='pickup'&&reason.startsWith('Introduce ambas')){
      if(Math.abs(metrics.errors.yawRad)>.174)reason='Alinea el rumbo de las dos uñas con las entradas del pallet.';
      else if(Math.abs(metrics.errors.lateralM)>.13)reason='Centra ambas uñas en los dos huecos del pallet.';
      else if(metrics.heightAction){
        heightAction=metrics.heightAction;
        reason=heightAction==='lower'?'Baja las horquillas hasta el hueco antes de avanzar.':
          heightAction==='raise'?'Eleva las horquillas hasta el hueco antes de avanzar.':'Nivela el mástil para que ambas horquillas quepan en las entradas.';
      }
      else if(metrics.insertion.actualM<metrics.insertion.requiredM)reason='Avanza lentamente: falta profundidad real de inserción.';
      else if(metrics.insertion.loadCenterM>v.config.forkLength-.025)reason='El centro de la carga queda fuera del apoyo de las uñas.';
      else if(!metrics.aligned)reason='Ajusta altura, separación o inclinación: ambas uñas deben caber por completo.';
    }
    const attached=!!v.entry,raised=this.liftHeight(v)>.6,stable=attached&&metadata.mass<=capacity+1e-6,adjustable=this.operational(v)&&Math.abs(v.actualSpeed)<=.06&&(!v.blocked||heightAction)&&product&&(!metadata||metadata.mass<=capacity+1e-6)&&(/^(Introduce|Alinea|Centra|Avanza|El centro|Ajusta|Baja|Eleva|Nivela|El apoyo)/.test(reason));
    const destination=plan.targetId?{id:plan.targetId,kind:plan.kind}:null;if(destination&&plan.placement){if(Number.isInteger(plan.placement.palletIndex))destination.palletIndex=plan.placement.palletIndex;if(typeof plan.placement.locationCode==='string'&&plan.placement.locationCode)destination.locationCode=plan.placement.locationCode;}
    return {phase,targetId:id,targetName:target&&target.object.name||product&&product.object.name||id||'Sin objetivo próximo',preparationRequired:phase==='pickup'&&!!this.pickupRestriction(record,product),ready:!!plan.ready,severity:plan.ready?'ready':adjustable?'near':'blocked',reason,heightAction,errors:plan.errors||metrics&&metrics.errors||{lateralM:null,verticalM:null,yawRad:null},insertion:metrics&&metrics.insertion||{actualM:0,requiredM:0,ratio:0},clearances:metrics&&metrics.clearances||{forkGapM:null,pocketWidthM:null,verticalM:null},support:plan.support||null,destination,stability:{attached,stable,loadKg:metadata?metadata.mass:0,capacityKg:capacity,loadCenterM:attached?v.loadCenter:metrics&&metrics.insertion.loadCenterM||v.config.loadCenter,raised,turnSpeedLimited:raised||Math.abs(v.steering)>.001,kinematicCoupling:attached},geometry:this.dockingGeometry(record,product,phase==='drop'&&plan.matrix),units:{length:'m',angle:'rad',mass:'kg'}};
  }
  attachedParts(record){const document=this.runtime.document,parts=[],roomId=this.runtime.roomId;if(!document.additions)return parts;const rig=this.rig(record);document.additions.forEach(entry=>{const descriptor=entry.descriptor,attachment=descriptor&&descriptor.attachment,object=entry.object;if(!descriptor||descriptor.type!=='cad'||!attachment||attachment.targetId!==record.id||entry.roomId!==roomId||!object||!visible(object))return;const anchor=(attachment.part==='forks'?rig.forks:attachment.part==='cabin'?rig.cabin||rig.driverSeat:record.object)||record.object;anchor.updateWorldMatrix(true,false);object.updateWorldMatrix(true,true);const local=new THREE.Matrix4().compose(object.position,object.quaternion,object.scale),matrix=new THREE.Matrix4().multiplyMatrices(anchor.matrixWorld,local),inverse=new THREE.Matrix4().getInverse(object.matrixWorld),bounds=new THREE.Box3();object.traverse(mesh=>{if(!mesh.geometry)return;if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();bounds.union(mesh.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)));});if(!bounds.isEmpty())parts.push({object,matrix,bounds:bounds.applyMatrix4(matrix)});});return parts;}
  syncAttachedParts(record){this.attachedParts(record).forEach(part=>{const object=part.object;object.matrixAutoUpdate=false;object.matrix.copy(part.matrix);if(object.parent)object.matrix.premultiply(new THREE.Matrix4().getInverse(object.parent.matrixWorld));object.matrixWorldNeedsUpdate=true;object.updateMatrixWorld(true);this.runtime.invalidateCollision(object);});}
  collisionOptions(record,ignoreProduct){const options=this.runtime.packageCollisionOptions(record,ignoreProduct&&(ignoreProduct.item||{mesh:ignoreProduct.object}));options.ignore.push(record.object);this.attachedParts(record).forEach(part=>options.ignore.push(part.object));if(ignoreProduct)options.ignore.push(ignoreProduct.object);return options;}
  // Cargo and truck turn together. Sweep the world AABB against the external
  // environment, then test the truck's real triangles in the cargo's own frame.
  // Testing its mast against an expanded world AABB would invent intersections
  // during every turn even though their relative pose has never changed.
  cargoCollisionOptions(record,product){return this.collisionOptions(record,product);}
  productIntersectsBox(product, matrix, box, worldToBox) {
    const productToBox = matrix.clone();
    if (worldToBox) productToBox.premultiply(worldToBox);
    const transform = productToBox.multiply(new THREE.Matrix4().getInverse(product.object.matrixWorld));
    const placed = new THREE.Matrix4(), inverse = new THREE.Matrix4(), local = new THREE.Box3(), triangle = new THREE.Triangle();
    let collision = false;
    product.object.traverse(mesh => {
      if (collision || !mesh.isMesh || !mesh.geometry || !visible(mesh)) return;
      for (let node = mesh; node; node = node.parent) {
        if (node.userData.editorCollisionDisabled || node.userData.editorNonCollidable) return;
        if (node === product.object) break;
      }
      const geometry = mesh.geometry;
      if (!geometry.attributes || !geometry.attributes.position) return;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      placed.multiplyMatrices(transform, mesh.matrixWorld);
      local.copy(box).applyMatrix4(inverse.getInverse(placed));
      if (!geometry.boundingBox.intersectsBox(local)) return;
      const tree = getGeometryTree(geometry);
      collision = !!tree && tree.query(local, surface => {
        triangle.a.copy(surface.a).applyMatrix4(placed);
        triangle.b.copy(surface.b).applyMatrix4(placed);
        triangle.c.copy(surface.c).applyMatrix4(placed);
        return box.intersectsTriangle(triangle);
      });
    });
    return collision;
  }
  carrierIntersects(record,product,matrix){const world=this.runtime.ctx.collisionWorld;if(!world)return false;const v=record.components.vehicle,rig=this.rig(record),forks=rig.forks,left=forks&&this.pocketClearance(record,product,-1,forks.matrixWorld,matrix),right=forks&&this.pocketClearance(record,product,1,forks.matrixWorld,matrix),openSlots=left&&right&&left.index!==right.index;
    const meshes=root=>{let cached=this.carrierMeshes.get(root);if(!cached||cached.children!==root.children.length){const list=[];root.traverse(mesh=>{if(!mesh.isMesh||!mesh.geometry||within(mesh,product.object))return;for(let node=mesh;node;node=node.parent){if(!mesh.userData.editorCollisionBody&&(node.userData.editorHelper||node.userData.editorRuntimeHelper))return;if(node===root)break;}list.push(mesh);});cached={list,children:root.children.length};this.carrierMeshes.set(root,cached);}return cached.list;};
    const inverse=new THREE.Matrix4().getInverse(matrix),box=product.bounds.clone().expandByScalar(-.001),localBox=new THREE.Box3(),toCargo=new THREE.Matrix4(),toMesh=new THREE.Matrix4(),triangle=new THREE.Triangle();
    const intersects=(mesh,placed)=>{if(!visible(mesh)||world.isSolid&&!world.isSolid(mesh)||openSlots&&within(mesh,forks))return false;const geometry=mesh.geometry;if(!geometry.attributes||!geometry.attributes.position)return false;if(!geometry.boundingBox)geometry.computeBoundingBox();toCargo.multiplyMatrices(inverse,placed);toMesh.getInverse(toCargo);localBox.copy(box).applyMatrix4(toMesh);if(!geometry.boundingBox.intersectsBox(localBox))return false;
      if((rig.loadRollers||[]).some(value=>mesh===value.wheel||mesh===value.axle)&&!this.productIntersectsBox(product,matrix,geometry.boundingBox.clone().applyMatrix4(placed)))return false;
      const tree=getGeometryTree(geometry);return !!tree&&tree.query(localBox,surface=>{triangle.a.copy(surface.a).applyMatrix4(toCargo);triangle.b.copy(surface.b).applyMatrix4(toCargo);triangle.c.copy(surface.c).applyMatrix4(toCargo);return box.intersectsTriangle(triangle);});};
    for(const mesh of meshes(record.object))if(intersects(mesh,mesh.matrixWorld))return true;
    for(const part of this.attachedParts(record)){const relative=new THREE.Matrix4().getInverse(part.object.matrixWorld),placed=new THREE.Matrix4();for(const mesh of meshes(part.object)){placed.multiplyMatrices(part.matrix,new THREE.Matrix4().multiplyMatrices(relative,mesh.matrixWorld));if(intersects(mesh,placed))return true;}}
    return false;
  }
  bodyBox(record){const v=record.components.vehicle,c=v.config;return new THREE.Box3(new THREE.Vector3(-c.width/2,.045,-c.length/2),new THREE.Vector3(c.width/2,vehicles.supports(c).risingCab?c.height+v.pose.lift:c.height,c.length/2)).applyMatrix4(record.object.matrixWorld);}
  mechanismBoxes(record, driving = false){
    const v=record.components.vehicle,c=v.config,rig=this.rig(record);
    const result={mast:null,forks:[],parts:this.attachedParts(record),matrix:rig.forks&&rig.forks.matrixWorld.clone()};
    if(rig.mast){
      // Keep a small gap in front of the telescoping rails at a contact stop,
      // so inserted forks can lift the pallet without crossing the mast.
      const front = driving ? Math.max(.09, (rig.mastFront || 0) + .012) : .09;
      result.mast=new THREE.Box3(new THREE.Vector3(-c.width*.35,.02,-.08),new THREE.Vector3(c.width*.35,c.mastHeight+v.pose.lift,front)).applyMatrix4(rig.mast.matrixWorld);
    }
    if(rig.forks&&vehicles.supports(c).forks)for(const side of [-1,1])result.forks.push(tineBounds(c,side).applyMatrix4(rig.forks.matrixWorld));
    return result;
  }
  mechanismClear(record,previous,driving = false){const world=this.runtime.ctx.collisionWorld;if(!world)return true;const v=record.components.vehicle,c=v.config,rig=this.rig(record),options=this.collisionOptions(record,v.entry&&v.entry.product),boxes=this.mechanismBoxes(record,driving),swept=(box,before,settings)=>before&&world.sweepBox(before,box.getCenter(new THREE.Vector3()).sub(before.getCenter(new THREE.Vector3())),settings).blocked;
    if(boxes.mast&&(swept(boxes.mast,previous&&previous.mast,options)||world.testBox(boxes.mast,options)))return false;
    for(const part of boxes.parts){if(world.isSolid&&!world.isSolid(part.object))continue;const before=previous&&previous.parts.find(value=>value.object===part.object);if(swept(part.bounds,before&&before.bounds,options)||world.testBox(part.bounds,options))return false;}
    if(!rig.forks||!vehicles.supports(c).forks)return true;
    const forkOptions = {ignore:options.ignore, extraBoxes:[]};
    if (!this.forksClearOfProducts(record, previous, boxes, forkOptions.ignore)) return false;
    return boxes.forks.every((box, i) => !swept(box,previous && previous.forks[i],forkOptions) && !world.testBox(box,forkOptions));
  }

  forksClearOfProducts(record, previous, boxes, checkedProducts) {
    if (!this.runtime.products.size) return true;
    const c = record.components.vehicle.config, from = previous && previous.matrix || boxes.matrix, to = boxes.matrix;
    const extent = new THREE.Vector3((c.forkSpread + c.forkWidth) / 2, c.forkThickness, c.forkLength);
    const worldRadius = Math.max(tineRadius(from, extent), tineRadius(to, extent));
    // A sphere around the travelling heel contains both blades through any
    // rotation. Empty aisles need no interpolated poses or triangle queries.
    const area = new THREE.Box3().setFromPoints([new THREE.Vector3().setFromMatrixPosition(from), new THREE.Vector3().setFromMatrixPosition(to)]).expandByScalar(worldRadius);
    const candidates = [], bounds = new THREE.Box3();
    for (const product of this.runtime.products.values()) {
      if (product.vehicleOwnerId === record.id || !visible(product.object)) continue;
      bounds.copy(product.bounds).applyMatrix4(product.object.matrixWorld);
      if (area.intersectsBox(bounds)) candidates.push({product, bounds:bounds.clone()});
    }
    if (!candidates.length) return true;
    const motion = forkSweep(from, to, extent, worldRadius), probe = new THREE.Box3();
    const pose = new THREE.Matrix4(), inverse = new THREE.Matrix4();
    for(const side of [-1,1]){
      const index=side<0?0:1,box=boxes.forks[index],before=previous&&previous.forks[index];
      const sweptFork=box.clone().union(before || box).expandByScalar(motion.arcMargin);
      // A supporting face can touch the underside of a deck without penetrating it.
      const innerTine = tineBounds(c, side).expandByScalar(-.0001);
      for(const {product,bounds:productBox} of candidates){
        if(!sweptFork.intersectsBox(productBox))continue;
        const pocket = this.pocketClearance(record, product, side);
        const wasOverlapping = before && before.intersectsBox(productBox);
        if (motion.steps === 1 && pocket && !wasOverlapping) continue;
        if (motion.steps === 1 && wasOverlapping) {
          const priorPocket = this.pocketClearance(record, product, side, previous.matrix);
          if (priorPocket && pocket && priorPocket.axis === pocket.axis && priorPocket.index === pocket.index) continue;
        }
        for(let sample=0;sample<=motion.steps;sample++){
          motion.at(sample / motion.steps, pose);
          probe.copy(innerTine).applyMatrix4(pose);
          if(!productBox.intersectsBox(probe) || this.pocketClearance(record,product,side,pose)) continue;
          if(this.productIntersectsBox(product,product.object.matrixWorld,innerTine,inverse.getInverse(pose))) return false;
        }
      }
    }
    // The pocket sweep above resolves contact with each nearby load. Rechecking a
    // joined pallet mesh as a closed volume can fill its open fork channels.
    if (checkedProducts) for (const {product} of candidates) {
      if (!checkedProducts.includes(product.object)) checkedProducts.push(product.object);
    }
    return true;
  }
  carry(record,check=true){const v=record.components.vehicle;if(!v.entry)return true;const product=v.entry.product,tool=this.rig(record).forks;record.object.updateWorldMatrix(true,true);const matrix=new THREE.Matrix4().multiplyMatrices(tool.matrixWorld,v.loadMatrix),box=product.bounds.clone().applyMatrix4(matrix),world=this.runtime.ctx.collisionWorld;
    if(check&&world){const options=this.cargoCollisionOptions(record,product),movement=box.getCenter(new THREE.Vector3()).sub(product.item.box.getCenter(new THREE.Vector3())),sweep=world.sweepBox(product.item.box,movement,options);if(sweep.blocked||world.testBox(box,options)||this.carrierIntersects(record,product,matrix)){v.blocked=true;return false;}}
    this.runtime.setProductMatrix(product,matrix);product.item.box.copy(box);product.item.previous.copy(box);product.item.swept.copy(box);return true;
  }
  applyPose(record,pose,check=true){const v=record.components.vehicle;if(check&&Object.keys(pose).length===Object.keys(v.pose).length&&Object.keys(pose).every(key=>pose[key]===v.pose[key]))return true;const before=Object.assign({},v.pose),previous=check?this.mechanismBoxes(record):null,metadata=v.entry&&this.runtime.productMetadata(v.entry.product),priorCapacity=this.capacity(v,metadata);v.pose=Object.assign({},pose);
    if(metadata&&metadata.mass>this.capacity(v,metadata)+1e-6&&this.capacity(v,metadata)<priorCapacity-1e-6){v.pose=before;return this.warn(record,'Alcance o elevación limitados por la capacidad didáctica; retrae o baja la carga.');}
    updateVehiclePose(v.visualRoot,v.pose);if(check&&v.config.family==='telehandler'&&this.rig(record).forks.getWorldPosition(new THREE.Vector3()).y-v.originWorld.y>v.config.maxLift+v.config.forkBaseHeight+.001){v.pose=before;updateVehiclePose(v.visualRoot,before);return this.warn(record,'Límite de elevación configurado para el brazo telescópico.');}if(check&&!this.mechanismClear(record,previous)||!this.carry(record,check)){v.pose=before;updateVehiclePose(v.visualRoot,before);v.blocked=true;return false;}this.syncAttachedParts(record);if(check)v.blocked=false;return true;
  }
  routeInput(record,goal){const v=record.components.vehicle,p=record.object.getWorldPosition(new THREE.Vector3()),forward=new THREE.Vector3(0,0,1).applyQuaternion(record.object.getWorldQuaternion(new THREE.Quaternion())),input=vehicles.missions.drive({x:p.x,z:p.z,yaw:Math.atan2(forward.x,forward.z),speed:v.actualSpeed,limit:v.speed,deceleration:v.config.brakeDeceleration,wheelbase:v.config.wheelbase,steerLimit:v.config.steerLimit},{x:goal.position.x,z:goal.position.z,yaw:goal.yaw,speed:goal.speed||v.speed,reverse:goal.reverse,tolerance:goal.tolerance||v.config.dockTolerance});
    // The legacy corridor planner returns positive world-Y curvature (left
    // from the +Z-facing cab). Public manual/pose steering is positive RIGHT.
    input.steer=-input.steer;return input;}
  unreserve(v){if(v.missionCandidate&&v.missionCandidate.vehicleReservedBy===v.ownerId)delete v.missionCandidate.vehicleReservedBy;v.missionCandidate=null;}
  missionAdvance(v){this.unreserve(v);v.routeIndex++;if(v.routeIndex>=v.route.length)v.routeIndex=v.config.routeLoop?0:v.route.length;v.missionStage='route';v.missionDock=null;v.missionDelivery=null;v.missionElapsed=0;v.missionStatus=v.routeIndex>=v.route.length?'Ruta finalizada':'Siguiente punto';}
  missionProduct(record,point){const v=record.components.vehicle,id=point.targetId||v.config.sourceId,target=this.runtime.records.get(id);if(target){const c=target.components;if(c.product)return this.runtime.products.get(target.object);if(c.source||c.processor){const inventory=c.source||c.processor.output,entry=inventory.queue[0];return entry&&entry.product;}if(c.palletQueue){const entry=c.palletQueue.queue.find(entry=>entry.product&&this.runtime.palletQueueRuntime.canPickup(entry.product));return entry&&entry.product;}if(c.conveyor){if(Math.abs(c.conveyor.actualSpeed)>.025)return null;const item=c.conveyor.packages.find(item=>item.product&&this.compatible(item.product));return item&&item.product;}if(c.vehicle&&c.vehicle.config.family==='cart')return c.vehicle.entry&&c.vehicle.entry.product;}
    if(id)return null;let candidate=null;this.runtime.products.forEach(product=>{const next=this.forkCandidate(record,product);if(next&&(!candidate||next.distance<candidate.distance))candidate=next;});return candidate&&candidate.product;}
  pickupDock(record,point,product){const v=record.components.vehicle,c=v.config,rig=this.rig(record);if(!product||!visible(product.object))return null;product.object.updateWorldMatrix(true,true);const box=product.bounds.clone().applyMatrix4(product.object.matrixWorld),center=box.getCenter(new THREE.Vector3()),rotation=product.object.getWorldQuaternion(new THREE.Quaternion()),direction=new THREE.Vector3(0,0,1).applyQuaternion(rotation),yaw=point.yaw===undefined?Math.atan2(direction.x,direction.z):point.yaw,forward=new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw)),forks=rig.forks,pockets=this.productPockets(product);if(!forks||!pockets)return null;
    const mastFront=rig.mastFront ? record.object.worldToLocal(rig.mast.localToWorld(new THREE.Vector3(0,0,rig.mastFront))).z : 0;
    const front=Math.max(c.length/2,mastFront);
    const toolLocal=record.object.worldToLocal(forks.getWorldPosition(new THREE.Vector3())),recordScale=record.object.getWorldScale(new THREE.Vector3()),along=Math.abs(forward.x)*(box.max.x-box.min.x)+Math.abs(forward.z)*(box.max.z-box.min.z),bodyClearance=Math.max(.08,(front-toolLocal.z)*Math.abs(recordScale.z)+.05);let loadCenter=Math.max(along/2+bodyClearance,c.loadCenter);const station=this.runtime.records.get(point.targetId||c.sourceId);let structure;station&&station.object.traverse(node=>{if(!structure&&node.userData.industrialSource)structure={object:node,layout:node.userData.industrialSource};});if(structure){const localForward=forward.clone().transformDirection(new THREE.Matrix4().getInverse(structure.object.matrixWorld)),scale=structure.object.getWorldScale(new THREE.Vector3()),extent=Math.abs(localForward.x*structure.layout.length*scale.x)/2+Math.abs(localForward.z*structure.layout.width*scale.z)/2,offset=center.clone().sub(structure.object.getWorldPosition(new THREE.Vector3())).dot(forward);loadCenter=Math.max(loadCenter,extent+offset+.08);}
    if(loadCenter>along/2+c.forkLength-Math.min(c.forkLength*.58,along*.65))return null;const position=center.clone().addScaledVector(forward,-(toolLocal.z*Math.abs(recordScale.z)+loadCenter));position.addScaledVector(new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),-toolLocal.x*Math.abs(recordScale.x));position.y=v.originWorld.y;
    const top=new THREE.Vector3(0,pockets.maxY,0).applyMatrix4(product.object.matrixWorld).y-.004;
    return {position,yaw,speed:Math.min(.25,v.speed),tolerance:Math.min(.012,c.dockTolerance),toolY:point.lift===undefined?top:v.originWorld.y+c.forkBaseHeight+point.lift,productId:product.sourceEntry?product.sourceEntry.id:product.record&&product.record.id||'',reverse:false};
  }
  missionDestination(record,point){const v=record.components.vehicle,entry=v.entry,product=entry&&entry.product;if(!product)return null;const id=point.targetId||v.config.outputId,target=this.runtime.records.get(id),runtime=this.runtime;if(!target)return id?null:{kind:'floor',matrix:null,targetId:''};const c=target.components;if(!visible(target.object))return null;
    if(c.palletQueue){if(!runtime.palletQueueRuntime.operational(c.palletQueue))return null;const placement=runtime.palletQueueRuntime.placement(target,product,[],undefined,false,matrix=>this.receivingForks(record,product,matrix));return placement?{kind:'stock',matrix:placement.matrix,placement,targetId:id}:null;}
    if(c.processor){if(!runtime.processorRuntime.canReceive(target,entry))return null;return {kind:'processor',matrix:runtime.sourceRuntime.frontMatrix(target,product.bounds,product.scale,c.processor.input.position),targetId:id};}
    if(c.source){if(!c.source.enabled||!c.source.running||c.source.paused||c.source.queue.length||!runtime.sourceRuntime.fits(target,entry))return null;return {kind:'source',matrix:runtime.sourceRuntime.frontMatrix(target,product.bounds,product.scale,c.source.position),targetId:id};}
    if(c.conveyor){if(!runtime.admissionReady(target,c.conveyor,false)||!runtime.productCompatible(target,c.conveyor,product,false))return null;const offset=-runtime.pathLength(c.conveyor.config)/2+Math.max(.15,runtime.productMetadata(product).width/2+.05),item=Object.assign({},product.item,{route:'main',lateral:0});return {kind:'belt',matrix:runtime.packageMatrix(target,c.conveyor,offset,item),offset,targetId:id};}return null;
  }
  dropDock(record,point,destination){const v=record.components.vehicle,product=v.entry.product,c=v.config;if(destination.kind==='floor'){product.object.updateWorldMatrix(true,true);const box=product.bounds.clone().applyMatrix4(product.object.matrixWorld);return {position:point.position.clone(),yaw:point.yaw,speed:Math.min(.25,v.speed),tolerance:Math.min(.012,c.dockTolerance),toolY:this.rig(record).forks.getWorldPosition(new THREE.Vector3()).y+v.originWorld.y+.005-box.min.y,reverse:point.reverse===true};}product.object.updateWorldMatrix(true,true);const current=product.object.getWorldPosition(new THREE.Vector3()),rotation=product.object.getWorldQuaternion(new THREE.Quaternion()),vehicleRotation=record.object.getWorldQuaternion(new THREE.Quaternion()),relative=vehicleRotation.clone().inverse().multiply(rotation),desired=matrixRotation(destination.matrix).multiply(relative.inverse()),forward=new THREE.Vector3(0,0,1).applyQuaternion(desired),yaw=Math.atan2(forward.x,forward.z),offset=current.clone().sub(record.object.getWorldPosition(new THREE.Vector3())).applyQuaternion(vehicleRotation.clone().inverse()),target=new THREE.Vector3().setFromMatrixPosition(destination.matrix),position=target.clone().sub(offset.applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw)));position.y=v.originWorld.y;
    return {position,yaw,speed:Math.min(.25,v.speed),tolerance:Math.min(.012,c.dockTolerance),toolY:this.rig(record).forks.getWorldPosition(new THREE.Vector3()).y+target.y-current.y-.001,reverse:false,targetId:destination.targetId};}
  missionDrop(record,point){const v=record.components.vehicle,destination=v.missionDelivery||this.missionDestination(record,point);if(!destination)return false;if(destination.kind==='floor')return this.release(record);const entry=v.entry,product=entry.product,target=this.runtime.records.get(destination.targetId);if(!target)return false;product.object.updateWorldMatrix(true,true);const difference=product.object.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3().setFromMatrixPosition(destination.matrix)),rotation=product.object.getWorldQuaternion(new THREE.Quaternion()),wanted=matrixRotation(destination.matrix);if(difference>v.config.dockTolerance||rotation.angleTo(wanted)>.08)return false;
    if(destination.kind==='stock'){const stock=target.components.palletQueue,p=destination.placement;if(!stock||!this.runtime.palletQueueRuntime.operational(stock)||stock.queue.length>=stock.config.capacity||stock.items.some(item=>(item.palletIndex||0)===(p.palletIndex||0)&&item.palletSlot===p.slot))return false;const world=this.runtime.ctx.collisionWorld,options=this.runtime.palletQueueRuntime.collisionOptions(target,product.item);options.ignore.push(product.object,...this.receivingForks(record,product,p.matrix));if(world&&world.testBox(p.bounds,options))return false;}
    if(destination.kind==='processor'&&!this.runtime.processorRuntime.operational(target.components.processor)||destination.kind==='source'&&(!target.components.source.enabled||!target.components.source.running||target.components.source.paused||target.components.source.emergency||target.components.source.powered===false))return false;
    if(!this.release(record,destination))return false;v.missionsCompleted++;return true;
  }
  heightInput(record,input,toolY){const v=record.components.vehicle,c=v.config,tool=this.rig(record).forks;if(toolY===undefined||!tool)return true;const requested=toolY-v.originWorld.y-c.forkBaseHeight,max=c.family==='telehandler'?Math.min(c.maxLift,(c.boomLength+Math.min(c.maxReach,c.maxBoomExtension))*Math.sin(c.boomAngleLimit)):c.maxLift;if(requested<-.001||requested>max+.001){v.missionObstacle=true;this.warn(record,'La altura de misión supera el recorrido físico configurado.');return false;}
    if(c.family==='telehandler'){const extension=Math.max(0,requested/Math.sin(c.boomAngleLimit)-c.boomLength);if(v.pose.reach<extension+.001&&extension>0)input.reach=1;}
    const error=toolY-tool.getWorldPosition(new THREE.Vector3()).y;if(Math.abs(error)<.00025){input.lift=0;return !input.reach;}input.lift=clamp(error/(c.family==='telehandler'?.12:Math.max(.03,c.liftSpeed*.25)),-1,1);return false;}
  automatic(record,delta=1/60){const v=record.components.vehicle,point=v.route[v.routeIndex],stopped=()=>Object.assign(zeroInput(),{brake:1});v.missionWaiting='';if(!this.operational(v))return stopped();if(v.missionObstacle){v.missionStatus='Obstáculo: libera el pasillo y pulsa Marcha.';return stopped();}if(!point){v.missionStatus=v.config.sourceId||v.config.outputId?'Define una ruta con puntos de recogida y entrega.':'Ruta finalizada';return stopped();}
    if(v.missionCandidate&&(!this.runtime.products.has(v.missionCandidate.object)||v.missionCandidate.vehicleReservedBy!==record.id)){this.unreserve(v);v.missionStage='prepare';v.missionDock=null;return stopped();}
    const action=point.action||'drive';if(v.missionStage==='route'){const input=Object.assign(zeroInput(),this.routeInput(record,point)),heightReady=point.lift===undefined||this.heightInput(record,input,v.originWorld.y+v.config.forkBaseHeight+point.lift);v.missionStatus='Pasillo · punto '+(v.routeIndex+1);if(!input.arrived||!heightReady)return input;if(input.misaligned){v.missionStatus='Aproximación sin alinear: ajusta los puntos y el radio de giro.';return stopped();}if(['drive','approach'].includes(action)){this.missionAdvance(v);return stopped();}v.missionStage=action==='wait'?'wait':'prepare';v.missionElapsed=0;}
    if(v.missionStage==='wait'){v.missionElapsed+=delta;v.missionStatus='Espera programada';if(v.missionElapsed>=(point.hold||0))this.missionAdvance(v);return stopped();}
    if(v.missionStage==='prepare'){if(action==='pickup'){if(v.entry){v.missionStatus='Descarga la carga actual antes de recoger otra.';return stopped();}const product=this.missionProduct(record,point);if(product&&!product.heldBy&&!product.robotOwnerId&&!product.robotReservedBy&&(!product.vehicleReservedBy||product.vehicleReservedBy===record.id)){v.missionDock=this.pickupDock(record,point,product);if(v.missionDock){v.missionCandidate=product;product.vehicleReservedBy=record.id;}}v.missionStatus='Esperando pallet accesible del origen';v.missionWaiting='source';}else{if(!v.entry){this.missionAdvance(v);return stopped();}const destination=this.missionDestination(record,point);v.missionDelivery=destination;v.missionDock=destination&&this.dropDock(record,point,destination);v.missionStatus='Esperando capacidad de entrega';v.missionWaiting='capacity';}if(!v.missionDock)return stopped();v.missionWaiting='';v.missionStage='height';}
    if(v.missionStage==='height'){const input=stopped();v.missionStatus='Ajustando altura de horquillas';if(this.heightInput(record,input,v.missionDock.toolY)){v.missionDock=action==='pickup'?this.pickupDock(record,point,v.missionCandidate):this.dropDock(record,point,v.missionDelivery);if(v.missionDock)v.missionStage='dock';else v.missionStage='prepare';}return input;}
    if(v.missionStage==='dock'){const input=Object.assign(zeroInput(),this.routeInput(record,v.missionDock));v.missionStatus='Atraque a baja velocidad';if(!input.arrived)return input;if(input.misaligned){v.missionStatus='Atraque sin alinear: utiliza una aproximación recta.';return stopped();}v.missionElapsed+=delta;if(v.missionElapsed<(point.hold||0))return stopped();if(action==='pickup'){const product=this.missionProduct(record,point);if(!product||!this.pickup(record,product)){v.missionStatus=v.warning||'Esperando carga';return stopped();}v.missionEntryId=v.entry.id;v.missionStage='carry-lift';}else{if(!this.missionDrop(record,point)){v.missionStage='prepare';return stopped();}v.missionStage='withdraw';}return stopped();}
    if(v.missionStage==='carry-lift'){const input=stopped(),target=Math.min(v.config.maxLift,Math.max(this.liftHeight(v),v.config.carryLift));v.missionStatus='Elevando pallet para retirada';if(this.heightInput(record,input,v.originWorld.y+v.config.forkBaseHeight+target))v.missionStage='withdraw';return input;}
    if(v.missionStage==='withdraw'){const input=Object.assign(zeroInput(),this.routeInput(record,{position:point.position,yaw:v.missionDock.yaw,speed:Math.min(.3,v.speed),reverse:true,tolerance:.04}));v.missionStatus='Salida del muelle en reversa';if(input.arrived){this.missionAdvance(v);}return input;}return stopped();
  }
  couple(record){const v=record.components.vehicle;if(v.config.family!=='tow'||v.trailerId||Math.abs(v.actualSpeed)>.05)return false;const hitch=this.rig(record).hitch.getWorldPosition(new THREE.Vector3());let nearest=null;this.runtime.records.forEach(other=>{const trailer=other.components.vehicle;if(!trailer||trailer.config.family!=='cart'||trailer.towedBy||Math.abs(trailer.actualSpeed)>.05||trailer.driving)return;const point=this.rig(other).trailerHitch.getWorldPosition(new THREE.Vector3()),distance=point.distanceTo(hitch);if(distance<.35&&(!nearest||distance<nearest.distance))nearest={other,trailer,distance};});if(!nearest)return this.warn(record,'Acerca el enganche posterior a la lanza de un carro detenido y sin conductor.');const load=nearest.trailer.entry?this.runtime.productMetadata(nearest.trailer.entry.product).mass:0;if(load+150>v.config.maxTowKg)return this.warn(record,'Remolque supera la carga de arrastre configurada.');v.trailerId=nearest.other.id;nearest.trailer.towedBy=record.id;nearest.trailer.parkingBrake=false;return true;}
  uncouple(record){const v=record.components.vehicle;if(!v.trailerId||Math.abs(v.actualSpeed)>.05)return false;const other=this.runtime.records.get(v.trailerId);if(other&&other.components.vehicle){other.components.vehicle.towedBy='';other.components.vehicle.parkingBrake=true;other.components.vehicle.actualSpeed=0;}v.trailerId='';return true;}
  trailerPose(record,delta=1/60){const v=record.components.vehicle,other=this.runtime.records.get(v.trailerId);if(!other||!other.components.vehicle)return true;const trailer=other.components.vehicle,hitch=this.rig(record).hitch.getWorldPosition(new THREE.Vector3()),current=other.object.getWorldPosition(new THREE.Vector3()),direction=hitch.clone().sub(current).setY(0).normalize(),distance=trailer.config.length/2+.35;
    const target=hitch.clone().addScaledVector(direction,-distance);target.y=trailer.originWorld.y;const rotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(direction.x,direction.z));const p=other.object.position.clone(),q=other.object.quaternion.clone(),previous=this.mechanismBoxes(other);if(other.object.parent){target.applyMatrix4(new THREE.Matrix4().getInverse(other.object.parent.matrixWorld));rotation.premultiply(other.object.parent.getWorldQuaternion(new THREE.Quaternion()).inverse());}other.object.position.copy(target);other.object.quaternion.copy(rotation);other.object.updateMatrix();other.object.updateWorldMatrix(true,true);const world=this.runtime.ctx.collisionWorld,options=this.collisionOptions(other,trailer.entry&&trailer.entry.product);options.ignore.push(record.object);if(world&&world.testBox(this.bodyBox(other),options)||!this.mechanismClear(other,previous)||!this.carry(other,true)){other.object.position.copy(p);other.object.quaternion.copy(q);other.object.updateMatrix();other.object.updateWorldMatrix(true,true);return false;}trailer.distance+=other.object.getWorldPosition(new THREE.Vector3()).distanceTo(current);trailer.pose.wheelRoll+=Math.abs(v.actualSpeed)*delta/trailer.config.wheelRadius;updateVehiclePose(trailer.visualRoot,trailer.pose);this.syncAttachedParts(other);return true;}
  drive(record,delta,input){const v=record.components.vehicle,c=v.config,trailerRecord=this.runtime.records.get(v.trailerId),trailer=trailerRecord&&trailerRecord.components.vehicle;if(v.entry&&v.entry.product.vehicleReservedBy&&v.entry.product.vehicleReservedBy!==record.id||trailer&&(trailer.paused||trailer.emergency||trailer.parkingBrake||trailer.entry&&trailer.entry.product.vehicleReservedBy)){v.actualSpeed=0;v.blocked=true;return;}const pieces=Math.min(32,Math.max(1,Math.ceil(v.speed*delta/.05),Math.ceil(Math.abs(v.actualSpeed/c.wheelbase*Math.tan(c.steerLimit)*delta)/.04)));if(pieces>1&&delta>.001){for(let i=0;i<pieces;i++){this.drive(record,delta/pieces,input);if(v.blocked)break;}return;}const brake=v.parkingBrake||input.brake>0||!this.operational(v);let limit=v.speed,lift=this.liftHeight(v);if(v.entry&&lift>.6)limit*=lift>1.5?.18:.4;if(v.entry&&Math.abs(v.pose.turret)>.1)limit*=.25;
    const manual=c.mode!=='automatic'||v.driving||this.runtime.ctx.drivingVehicle===record.id,requestedSteer=input.steer*c.steerLimit;
    const natural=this.loadPhysics.enabled(record),inertiaFactor=natural?this.loadPhysics.inertiaFactor(record):1;
    const lateral=(c.maxLateralAcceleration||.75)*(natural?this.loadPhysics.turnFactor(record):1),yawLimit=c.maxYawRate||.65;
    const governingSteer=Math.max(Math.abs(requestedSteer),Math.abs(v.steering));
    if(manual&&governingSteer>.001){const turn=Math.tan(governingSteer);limit=Math.min(limit,Math.sqrt(lateral*c.wheelbase/turn),yawLimit*c.wheelbase/turn);}
    const priorSpeed=v.actualSpeed,desired=brake?0:input.throttle*(input.throttle>=0?limit:Math.min(c.reverseSpeed,limit)),opposite=v.actualSpeed*desired<0,target=opposite?0:desired;
    if(manual){
      const error=target-v.actualSpeed,slowing=Math.abs(target)<Math.abs(v.actualSpeed),jerk=brake||opposite?Math.max(6,(c.accelerationJerk||.9)*8):slowing?Math.max(3,(c.accelerationJerk||.9)*4):c.accelerationJerk||.9;
      // Brake, lift-off and a lower governed speed cut propulsive torque
      // immediately; coasting/braking then ramps without a velocity jump.
      if((brake||opposite||slowing)&&v.actualSpeed*(v.longitudinalAcceleration||0)>0)v.longitudinalAcceleration=0;
      const previousAcceleration=v.longitudinalAcceleration||0;
      if(brake||opposite||slowing){
        const magnitude=(brake||opposite?c.brakeDeceleration:Math.min(c.brakeDeceleration*.45,c.coastDeceleration||.65))*inertiaFactor,wanted=Math.sign(error)*Math.min(magnitude,Math.sqrt(2*jerk*Math.abs(error)));
        v.longitudinalAcceleration=approach(previousAcceleration,wanted,jerk*delta);
      }else{
        // Gentle take-up is symmetric in D/R and also applies to old saved
        // profiles. Torque grows continuously over the first 0.45 m/s.
        const t=clamp(Math.abs(v.actualSpeed)/.45,0,1),takeUp=.3+.7*t*t*(3-2*t);
        const magnitude=c.acceleration*takeUp*inertiaFactor;
        // Critically damped velocity tracking eases acceleration back to zero
        // BEFORE cruise speed. A positive sqrt(error) demand instead keeps
        // pushing until the final frame and then abruptly discards torque.
        const requestedJerk=clamp(4*error-4*previousAcceleration,-jerk,jerk);
        v.longitudinalAcceleration=clamp(previousAcceleration+requestedJerk*delta,-magnitude,magnitude);
      }
      const next=v.actualSpeed+(brake||opposite||slowing?v.longitudinalAcceleration:(previousAcceleration+v.longitudinalAcceleration)*.5)*delta;
      if(Math.abs(error)<1e-8||Math.sign(error)*(target-next)<=0){v.actualSpeed=target;v.longitudinalAcceleration=0;}else v.actualSpeed=next;
    }else{v.actualSpeed=approach(v.actualSpeed,target,delta*(brake||opposite?c.brakeDeceleration:Math.abs(target)<Math.abs(v.actualSpeed)?c.brakeDeceleration*.45:c.acceleration));v.longitudinalAcceleration=(v.actualSpeed-priorSpeed)/Math.max(delta,1e-8);}
    const speed=Math.abs(v.actualSpeed),steeringLimit=manual?Math.min(c.steerLimit,Math.atan(lateral*c.wheelbase/Math.max(.01,speed*speed)),Math.atan(yawLimit*c.wheelbase/Math.max(.01,speed))):c.steerLimit;
    const steerTarget=clamp(requestedSteer,-steeringLimit,steeringLimit),steerRate=manual?(Math.abs(input.steer)<1e-5?c.steerReturnRate||.85:c.steerRate||.65)/(1+speed*.35):2.5;
    v.steering=approach(v.steering,steerTarget,delta*steerRate);
    // Rear-wheel steering: a positive right command steers the rear wheels
    // towards cab-left (+X), so the nose yaws towards cab-right (-X) in advance.
    // Reverse uses the same physical axle angle and naturally reverses yaw.
    const distance=(manual?(priorSpeed+v.actualSpeed)*.5:v.actualSpeed)*delta,yaw=-v.actualSpeed/c.wheelbase*Math.tan(v.steering)*delta;if(Math.abs(distance)<1e-8){if(v.pose.steer!==v.steering){v.pose.steer=v.steering;updateVehiclePose(v.visualRoot,v.pose);}return;}
    const p=record.object.position.clone(),q=record.object.quaternion.clone(),oldRoll=v.pose.wheelRoll,priorBody=this.bodyBox(record),priorMechanism=this.mechanismBoxes(record,true);
    const worldPosition=record.object.getWorldPosition(new THREE.Vector3()),worldQuaternion=record.object.getWorldQuaternion(new THREE.Quaternion()),nextRotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw).multiply(worldQuaternion);
    const movement=new THREE.Vector3(0,0,distance).applyQuaternion(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw/2).multiply(worldQuaternion));const next=worldPosition.add(movement);
    if(manual){
      // Rear-steered trucks roll without lateral slip at the non-steering
      // front axle. Reconstructing the chassis centre exposes the opposite
      // tail swing to the existing swept body/fork/cargo collision checks.
      next.add(new THREE.Vector3(0,0,c.wheelbase/2).applyQuaternion(worldQuaternion)).sub(new THREE.Vector3(0,0,c.wheelbase/2).applyQuaternion(nextRotation));
    }
    if(record.object.parent){next.applyMatrix4(new THREE.Matrix4().getInverse(record.object.parent.matrixWorld));nextRotation.premultiply(record.object.parent.getWorldQuaternion(new THREE.Quaternion()).inverse());}
    record.object.position.copy(next);record.object.quaternion.copy(nextRotation);record.object.updateMatrix();
    v.pose.steer=v.steering;v.pose.wheelRoll+=distance/c.wheelRadius;
    updateVehiclePose(v.visualRoot,v.pose,record.object);
    const world=this.runtime.ctx.collisionWorld,options=this.collisionOptions(record,v.entry&&v.entry.product),body=this.bodyBox(record),bodyMovement=body.getCenter(new THREE.Vector3()).sub(priorBody.getCenter(new THREE.Vector3()));const blocked=world&&(world.sweepBox(priorBody,bodyMovement,options).blocked||world.testBox(body,options))||!this.mechanismClear(record,priorMechanism,true)||!this.carry(record,true)||!this.trailerPose(record,delta);
    if(blocked){if(manual)this.loadPhysics.impact(record,bodyMovement,Math.max(Math.abs(priorSpeed),Math.abs(v.actualSpeed)),delta,input);record.object.position.copy(p);record.object.quaternion.copy(q);record.object.updateMatrix();v.pose.wheelRoll=oldRoll;updateVehiclePose(v.visualRoot,v.pose,record.object);this.carry(record,false);v.actualSpeed=0;v.longitudinalAcceleration=0;if(manual&&!v.blocked&&this.runtime.vehicleTraining&&this.runtime.vehicleTraining.onCollision)this.runtime.vehicleTraining.onCollision(record);v.blocked=true;return;}
    v.blocked=false;v.distance+=Math.abs(distance);v.batteryPercent=Math.max(0,v.batteryPercent-Math.abs(distance)*c.batteryDrainPerMeter);this.syncAttachedParts(record);this.runtime.invalidateCollision(record.object,{worldMatricesCurrent:true});
  }
  step(delta){this.runtime.records.forEach(record=>{const v=record.components.vehicle;if(!v)return;v.hydraulicMoving=false;if(v.towedBy){const tractor=this.runtime.records.get(v.towedBy);v.actualSpeed=tractor&&tractor.components.vehicle?tractor.components.vehicle.actualSpeed:0;return;}v.elapsed+=delta;v.inputAge+=delta;if(!visible(record.object))return;if(v.paused){v.actualSpeed=0;v.longitudinalAcceleration=0;v.idleSeconds+=delta;return;}
      const manual=v.driving||this.runtime.ctx.drivingVehicle===record.id;
      const input=v.config.mode==='automatic'&&!manual?this.automatic(record,delta):v.inputAge<.3?v.input:Object.assign(zeroInput(),{brake:1});
      if(this.operational(v)){this.loadPhysics.before(record,input,delta);const c=v.config,f=vehicles.supports(c),hydraulic=this.loadPhysics.enabled(record)?this.loadPhysics.factor(record):1,pose=Object.assign({},v.pose,{lights:v.lights});
        if(f.boom){pose.boomAngle=clamp(pose.boomAngle+input.lift*delta*.25*hydraulic,-.08,c.boomAngleLimit);pose.reach=clamp(pose.reach+input.reach*delta*c.reachSpeed*hydraulic,0,Math.min(c.maxReach,c.maxBoomExtension));}
        else if(f.lift)pose.lift=clamp(pose.lift+input.lift*delta*c.liftSpeed*hydraulic,0,c.maxLift);
        if(f.tilt)pose.tilt=clamp(pose.tilt+input.tilt*delta*.10*hydraulic,-c.tiltLimit,c.tiltLimit);if(f.reach&&!f.boom)pose.reach=clamp(pose.reach+input.reach*delta*c.reachSpeed*hydraulic,0,c.maxReach);if(f.sideShift)pose.sideShift=clamp(pose.sideShift+input.sideShift*delta*.1*hydraulic,-c.maxSideShift,c.maxSideShift);if(f.turret)pose.turret=clamp(pose.turret+input.turret*delta*.4*hydraulic,-c.turretLimit,c.turretLimit);
        const prior=v.pose;if(this.applyPose(record,pose,true))v.hydraulicMoving=['lift','tilt','reach','sideShift','turret','boomAngle'].some(key=>Math.abs((v.pose[key]||0)-(prior[key]||0))>1e-8);
      }
      this.drive(record,delta,input);this.loadPhysics.after(record,input,delta);if(v.blocked&&v.config.mode==='automatic'&&!manual){v.missionObstacle=true;v.missionStatus='Obstáculo: libera el pasillo y pulsa Marcha.';}if(v.blocked||v.missionWaiting==='capacity')v.blockedSeconds+=delta;else if(Math.abs(v.actualSpeed)>.01||v.hydraulicMoving)v.runSeconds+=delta;else v.idleSeconds+=delta;
      if(v.actualSpeed<-.05&&!vehicles.supports(v.config).manual){v.reverseElapsed+=delta;if(v.reverseElapsed>=.75){v.reverseElapsed=0;this.runtime.event(record.id,'vehicle-reverse-alarm','Aviso de reversa');}}else v.reverseElapsed=.75;
    });}
  stop(){this.runtime.records.forEach(record=>{const v=record.components.vehicle;if(!v)return;this.unreserve(v);if(v.entry&&v.entry.product)this.clearLock(v.entry.product);v.input=zeroInput();v.actualSpeed=0;v.longitudinalAcceleration=0;v.trailerId='';v.towedBy='';updateVehiclePose(v.visualRoot,v.initialPose);});}
}
