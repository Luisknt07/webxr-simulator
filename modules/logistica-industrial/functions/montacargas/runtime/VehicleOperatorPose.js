import * as THREE from 'three';

const up=new THREE.Vector3(0,1,0);
const faceForward=new THREE.Quaternion().setFromAxisAngle(up,Math.PI);
const round=values=>values.map(value=>Math.round(value*10000)/10000);
const point=(object,x=0,y=0,z=0)=>{object.updateWorldMatrix(true,false);return object.localToWorld(new THREE.Vector3(x,y,z));};

/** Read the cab's manufactured contact frames. Their measured positions stay
 * independent of the avatar, inputs and vehicle collision geometry. */
export function captureOperatorPose(rig,activeControls=[]) {
  const {driverSeat,seatCushion,cabin,controls}=rig||{};
  if(!driverSeat||!seatCushion||!cabin||!controls?.wheel||controls.pedals.length!==2)return null;
  cabin.updateWorldMatrix(true,false);
  const wheel=controls.wheel,radius=wheel.radius||.17;
  const hand=(sign)=>point(wheel.object,sign*radius,.018,.035);
  const lever=activeControls.find(control=>control.kind==='lever'&&(control.owner||Math.abs(control.object.userData.cabDisplayValue||0)>.04));
  const grip=lever?.descriptor.grip;
  const brake=controls.pedals.find(pedal=>pedal.id==='brake'),throttle=controls.pedals.find(pedal=>pedal.id==='throttle');
  const activeBrake=activeControls.some(control=>control.kind==='pedal'&&control.channel==='brake'&&(control.owner||control.object.userData.cabDisplayValue>.04));
  const ankle=pedal=>point(pedal.grip,0,.061,-.070);
  const quaternion=round(cabin.getWorldQuaternion(new THREE.Quaternion()).multiply(faceForward).normalize().toArray());
  const position=round(point(driverSeat).toArray());
  return {position,quaternion,cab:{
    quaternion,
    hips:round(point(seatCushion,0,.150,-.018).toArray()),
    leftFoot:round((activeBrake?ankle(brake):point(cabin,brake.object.position.x,rig.cabDimensions.floor+.104,.21)).toArray()),
    rightFoot:round(ankle(throttle).toArray()),
    leftGrip:round(hand(1).toArray()),
    rightGrip:round((grip?point(grip,0,.013,-.032):hand(-1)).toArray())
  }};
}
