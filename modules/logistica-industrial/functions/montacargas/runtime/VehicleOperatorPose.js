import * as THREE from 'three';

const up=new THREE.Vector3(0,1,0);
const faceForward=new THREE.Quaternion().setFromAxisAngle(up,Math.PI);
const round=values=>values.map(value=>Math.round(value*10000)/10000);
const point=(object,x=0,y=0,z=0)=>{object.updateWorldMatrix(true,false);return object.localToWorld(new THREE.Vector3(x,y,z));};

/** Read the cab's manufactured contact frames. Their measured positions stay
 * independent of the avatar, inputs and vehicle collision geometry. */
export function captureOperatorPose(rig,activeControls=[],{exact=false}={}) {
  const {driverSeat,seatCushion,cabin,controls}=rig||{};
  if(!driverSeat||!seatCushion||!cabin||!controls?.wheel||controls.pedals.length!==2)return null;
  cabin.updateWorldMatrix(true,false);
  const wheel=controls.wheel,radius=wheel.radius||.17;
  const twist=wheel.restQuaternion.clone().inverse().multiply(wheel.object.quaternion);
  const turn=2*Math.atan2(twist.z,twist.w);
  const hand=sign=>{
    if(wheel.gripOnly)return {position:point(wheel.grip,sign*.075,.018,.035)};
    // Start at the lower sides of the rim. The simulated hands move around the
    // rim as the driver turns, repositioning before either wrist overextends.
    const neutral=sign>0?.30:Math.PI-.30;
    const angle=neutral+.30*Math.sin(turn)-turn;
    const radial=new THREE.Vector3(Math.cos(angle),Math.sin(angle),0);
    const wristRadius=radius+.063;
    const position=point(wheel.object,radial.x*wristRadius,radial.y*wristRadius,.053);
    if(!exact)return {position};
    // The wrist is just outside the rim. Orient the palm across the tube,
    // with the thumb towards the upper arc and the fingers wrapping it.
    const direction=radial.clone().multiplyScalar(-.043).setZ(-.015).normalize();
    const thumb=new THREE.Vector3(sign*radial.y,-sign*radial.x,0);
    const frame=new THREE.Matrix4().makeBasis(direction,thumb,new THREE.Vector3().crossVectors(direction,thumb));
    const rotation=wheel.object.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromRotationMatrix(frame));
    const thumbAngle=angle-sign*.30,thumbRadius=radius+.002;
    // Place the distal joint behind the pad so the skinned thumb meets the rim.
    const thumbContact=point(wheel.object,Math.cos(thumbAngle)*thumbRadius,Math.sin(thumbAngle)*thumbRadius,(wheel.tubeRadius||.017)+.020);
    return {position,rotation:rotation.toArray(),thumbContact:thumbContact.toArray()};
  };
  const lever=activeControls.find(control=>control.kind==='lever'&&(control.owner||Math.abs(control.object.userData.cabDisplayValue||0)>.04));
  const grip=lever?.descriptor.grip;
  const brake=controls.pedals.find(pedal=>pedal.id==='brake'),throttle=controls.pedals.find(pedal=>pedal.id==='throttle');
  const activeBrake=activeControls.some(control=>control.kind==='pedal'&&control.channel==='brake'&&(control.owner||control.object.userData.cabDisplayValue>.04));
  const ankle=pedal=>point(pedal.grip,0,.061,-.070);
  const packet=values=>exact?values:round(values);
  const quaternion=packet(cabin.getWorldQuaternion(new THREE.Quaternion()).multiply(faceForward).normalize().toArray());
  const position=packet(point(driverSeat).toArray());
  const leftHand=hand(1),rightHand=hand(-1);
  const cab={
    quaternion,
    hips:packet(point(seatCushion,0,.150,-.018).toArray()),
    leftFoot:packet((activeBrake?ankle(brake):point(cabin,brake.object.position.x,rig.cabDimensions.floor+.104,.21)).toArray()),
    rightFoot:packet(ankle(throttle).toArray()),
    leftGrip:packet(leftHand.position.toArray()),
    rightGrip:packet((grip?point(grip,0,.013,-.032):rightHand.position).toArray())
  };
  if(exact&&leftHand.rotation)cab.wheelGrips={
    left:leftHand.rotation,right:rightHand.rotation,rightWrist:rightHand.position.toArray(),
    thumbContacts:{left:leftHand.thumbContact,right:rightHand.thumbContact}
  };
  return {position,quaternion,cab};
}
