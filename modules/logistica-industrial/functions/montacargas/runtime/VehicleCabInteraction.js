import * as THREE from 'three';
import vehicles from '../schema/vehicles.js';
import VehicleCabLabels from './VehicleCabLabels.js';
import VehicleCabPointerInput from './VehicleCabPointerInput.js';

const CHANNELS = new Set(['lift', 'tilt', 'reach', 'sideShift', 'turret']);
const clamp = value => Math.max(-1, Math.min(1, value));
const visible = object => {for (let node = object; node; node = node.parent) if (!node.visible) return false; return true;};
const pressed = (hand,control=hand.control||hand.hover) => {
  if(hand.source.hand){
    const contact=hand.controller.userData.xrHandContact;if(!contact||!contact.valid)return false;
    if(control&&control.kind==='wheel'&&contact.grasping)return true;
    if(contact.pinching)return true;
    // A real pinch around a 40 mm knob cannot close to the empty-air 25 mm
    // gesture threshold. Use measured pads around this one physical control;
    // leave the global ray/teleport/cargo gesture unchanged.
    if(!control||control.kind!=='lever'||!control.descriptor.gripRadius||!contact.thumbTip||!contact.indexTip)return false;
    const parent=hand.data.grip&&hand.data.grip.parent||hand.controller.parent;if(!parent)return false;
    if(!hand.wrapThumb){hand.wrapThumb=new THREE.Vector3();hand.wrapIndex=new THREE.Vector3();hand.wrapCenter=new THREE.Vector3();hand.wrapScale=new THREE.Vector3();}
    parent.updateWorldMatrix(true,false);
    const thumb=hand.wrapThumb.copy(contact.thumbTip).applyMatrix4(parent.matrixWorld),index=hand.wrapIndex.copy(contact.indexTip).applyMatrix4(parent.matrixWorld);
    const scale=control.object.getWorldScale(hand.wrapScale),radius=control.descriptor.gripRadius*Math.max(Math.abs(scale.x),Math.abs(scale.y),Math.abs(scale.z));
    const gap=thumb.distanceTo(index),threshold=Math.min(.085,2*radius+.026);
    if(hand.control===control)return gap<=threshold+.020;
    if(gap>threshold)return false;
    (control.descriptor.grip||control.object).getWorldPosition(hand.wrapCenter);thumb.sub(hand.wrapCenter);index.sub(hand.wrapCenter);
    return thumb.length()<=radius+.022&&index.length()<=radius+.022&&thumb.dot(index)<0;
  }
  const pad=hand.source.gamepad,button=pad&&pad.buttons&&pad.buttons[1];return button?!!(button.pressed||button.value>.6):hand.eventGrip===true;
};
const neutral = hand => !pressed(hand) && !(hand.source.gamepad && (hand.source.gamepad.axes || []).some(value => Number.isFinite(value) && Math.abs(value) > .18)) &&
  !(hand.source.gamepad && (hand.source.gamepad.buttons || []).some(button => button && (button.pressed || button.value > .6)));

/** Local cab interactions only. Tracking remains owned by WebXR, while the
 * existing VehicleRuntime retains all motion, payload and safety decisions. */
export default class VehicleCabInteraction {
  constructor(driving) {
    this.driving = driving; this.ctx = driving.ctx; this.hands = new Map(); this.controls = []; this.consumedSources = new Set(); this.releasedSources = new Set(); this.neutralChannels = new Set();
    this.input = this.ctx.raycontrol;this.cancelled=data=>{
      // An inactive ray (desktop mirror or disconnected second controller)
      // does not own another hand's control or a native mouse/touch capture.
      if(!this.ctx.vrMode||data&&data.desktop)return;
      if(!data||!data.controller){this.reset();return;}
      const hand=this.hands.get(data.controller);if(!hand)return;
      // Hiding the ray of an occupied hand is deliberate, not tracking loss.
      // RayControl cancels its empty ray selection when that flag is set.
      if(hand.control&&data.controller.userData.xrRaySuppressed&&data.enabled!==false&&(!this.input||this.input.enabled!==false)&&!this.driving.blocked()&&this.pose(hand))return;
      this.release(hand);hand.hover=null;hand.grabBlocked=true;this.feedback(hand);if(hand.ghost)hand.ghost.visible=false;this.syncLabels();
    };
    this.labels = new VehicleCabLabels(this.ctx, {document: driving.document});
    this.pointer=new VehicleCabPointerInput(this);
    if (this.input && this.input.addEventListener) this.input.addEventListener('controllerInputCancelled', this.cancelled);
  }
  mount(root) {
    if(this.root===root&&this.controls.length){this.reset();return;}
    this.clear();this.root=root; const rig = root && root.userData.vehicleRig, controls = rig && rig.controls;
    if (!controls) return;
    const features = vehicles.supports(rig.config || {});
    const add = (descriptor, kind) => {
      if (!descriptor || !descriptor.object || !descriptor.object.parent || kind === 'lever' && (!CHANNELS.has(descriptor.id) || !features[descriptor.id])) return;
      const axis = new THREE.Vector3().fromArray(descriptor.axis || [0, 0, 1]).normalize();
      const u = new THREE.Vector3(1, 0, 0); if (Math.abs(u.dot(axis)) > .9) u.set(0, 1, 0);
      u.addScaledVector(axis, -u.dot(axis)).normalize(); const v = new THREE.Vector3().crossVectors(axis, u).normalize();
      this.controls.push({descriptor, kind, object: descriptor.object, channel: kind === 'wheel' ? 'steer' : descriptor.id, axis, u, v,
        rest: descriptor.restQuaternion ? descriptor.restQuaternion.clone() : descriptor.object.quaternion.clone(), frame: new THREE.Matrix4(), inverse: new THREE.Matrix4(),
        origin: new THREE.Vector3().fromArray(descriptor.pivotLocal || [0, 0, 0]), restPosition:descriptor.restPosition?descriptor.restPosition.clone():descriptor.object.position.clone(),value: 0, owner: null});
    };
    add(controls.wheel || controls.steering, 'wheel'); (controls.levers || []).forEach(value => add(value, 'lever'));
    (controls.buttons||[]).forEach(value=>add(value,'button'));(controls.pedals||[]).forEach(value=>add(value,'pedal'));
    this.touchStates=[];
    if(this.input&&this.input.addState)for(const control of this.controls.filter(c=>c.kind==='button')){
      const owner={source:{},control:null},name=(this.driving.simulation.statePrefix||'vehicle-')+'cab-touch-'+control.channel;
      const release=()=>this.release(owner);
      const state={controller:'both',vrOnly:true,handTouchable:true,handTouchOnly:true,colliderMesh:control.descriptor.hitObject||control.object,
        isSelectable:(hit,token)=>{
          if(!(token&&token.userData.xrDirectTouch&&this.driving.id&&!this.driving.blocked()&&(!control.owner||control.owner===owner)))return false;
          const axis=new THREE.Vector3().fromArray(control.descriptor.pressAxis||[0,0,1]).transformDirection(control.object.matrixWorld);
          return token.getWorldPosition(new THREE.Vector3()).sub(control.object.getWorldPosition(new THREE.Vector3())).dot(axis)<-.004;
        },
        onSelectStart:hit=>{this.frame(control);this.take(owner,control,hit.point);},onSelectEnd:release,onSelectCancel:release};
      this.input.addState(name,state,true);this.touchStates.push({name,state,owner});
    }
    this.labels.mount(root, this.controls); this.syncLabels();
  }
  setGuidance(control) {this.labels.setGuidance(control); this.syncLabels();}
  syncLabels() {this.labels.sync(!!this.driving.id && !this.driving.blocked(), this.hands);}
  pose(hand) {
    // A lost gripSpace pose must release the control, never reuse a stale hand.
    if (hand.source.hand) {
      const contact=hand.controller.userData.xrHandContact,grip=hand.data.grip;if(!contact||!contact.valid||!grip||!visible(grip))return null;
      // Follow the measured palm without overwriting any tracked joint.
      if(contact.grasping&&!contact.pinching&&contact.graspMatrix){
        if(!hand.graspPose){hand.graspPose=new THREE.Object3D();hand.graspPose.matrixAutoUpdate=false;}
        hand.graspPose.matrix.fromArray(contact.graspMatrix);if(grip.parent){grip.parent.updateWorldMatrix(true,false);hand.graspPose.matrix.premultiply(grip.parent.matrixWorld);}return hand.graspPose;
      }
      return grip;
    }
    if (hand.data.grip && hand.source.gripSpace) return visible(hand.data.grip) ? hand.data.grip : null;
    return hand.data.grip && visible(hand.data.grip) ? hand.data.grip : visible(hand.data.controller) ? hand.data.controller : null;
  }
  syncHands() {
    const connected = new Set();
    for (const data of this.input && this.input.controllers || []) {
      const source = data.inputSource, controller = data.controller;
      if (!controller || data.desktop || data.enabled === false || !source || source.targetRayMode && source.targetRayMode !== 'tracked-pointer' || !['left', 'right'].includes(source.handedness)) continue;
      connected.add(controller); let hand = this.hands.get(controller);
      if (hand && hand.source !== source) {this.removeHand(hand); hand = null;}
      if (!hand) {
        hand = {data, source, controller, armed: false, previousGrip: false, eventGrip: null, control: null, hover: null, grabBlocked: false};
        hand.start = () => {hand.eventGrip = true;}; hand.end = () => {hand.eventGrip = false;};
        controller.addEventListener('squeezestart', hand.start); controller.addEventListener('squeezeend', hand.end);
        this.hands.set(controller, hand);
      }
      hand.data = data;
    }
    for (const hand of Array.from(this.hands.values())) if (!connected.has(hand.controller)) this.removeHand(hand);
  }
  frame(control) {
    const object = control.object; object.parent.updateWorldMatrix(true, false);
    control.frame.multiplyMatrices(object.parent.matrixWorld, new THREE.Matrix4().compose(object.position, control.rest, object.scale)); control.inverse.getInverse(control.frame);
  }
  local(control, point) {return point.clone().applyMatrix4(control.inverse).sub(control.origin);}
  angle(control, point) {const local = this.local(control, point); return Math.atan2(local.dot(control.v), local.dot(control.u));}
  wheelOrientation(hand,control){
    if(!hand.wheelPose)hand.wheelPose={position:new THREE.Vector3(),scale:new THREE.Vector3(),frame:new THREE.Quaternion(),local:new THREE.Quaternion(),previous:new THREE.Quaternion(),delta:new THREE.Quaternion()};
    const p=hand.wheelPose,pose=this.pose(hand);control.frame.decompose(p.position,p.frame,p.scale);pose.getWorldQuaternion(p.local);p.local.premultiply(p.frame.inverse());return p;
  }
  distance(control, point) {
    const descriptor = control.descriptor;
    if (control.kind !== 'wheel' || descriptor.gripOnly) return descriptor.grip ? descriptor.grip.getWorldPosition(new THREE.Vector3()).distanceTo(point) : control.object.getWorldPosition(new THREE.Vector3()).distanceTo(point);
    const local = this.local(control, point), plane = local.clone().addScaledVector(control.axis, -local.dot(control.axis));
    if (plane.lengthSq() < 1e-6) return Infinity;
    return plane.normalize().multiplyScalar(descriptor.radius || .17).add(control.origin).applyMatrix4(control.frame).distanceTo(point);
  }
  ghost(hand, pose, active) {
    if (!hand.ghost) {
      const geometry = new THREE.SphereBufferGeometry(.022, 10, 6), material = new THREE.MeshBasicMaterial({color: '#75efd0', transparent: true, opacity: .20, depthWrite: false});
      hand.ghost = new THREE.Mesh(geometry, material); hand.ghost.name = 'Contacto de mano · cabina'; hand.ghost.userData.editorRuntimeHelper = true;
    }
    if (hand.ghost.parent !== pose) pose.add(hand.ghost);
    hand.ghost.visible = !!hand.hover && !hand.control; hand.ghost.material.color.set(active ? '#f4cb62' : '#75efd0');
  }
  feedback(hand, reserved = false) {
    const control = hand.control || hand.hover;
    // Shared with the ray and hand presentation. Never move tracked poses;
    // only the occupied hand loses its ray while the other remains usable.
    hand.controller.userData.xrRaySuppressed = !!(hand.control || reserved);
    if (control) {
      const descriptor=control.descriptor, rim=control.kind==='wheel'&&!descriptor.gripOnly;
      hand.controller.userData.vehicleCabGrip = {kind: control.kind, channel: control.channel, held: !!hand.control,
        object: rim ? control.object : descriptor.hitObject || descriptor.grip || control.object,
        profile: control.kind==='button'?'point':rim?'pole':control.kind==='lever'?'joystick':'drawer',
        shape:rim?'torus':control.kind==='lever'?'sphere':'box',radius:rim?descriptor.radius||.17:undefined,
        axis:descriptor.axis,center:rim?descriptor.pivotLocal||[0,0,0]:undefined};
    }
    else delete hand.controller.userData.vehicleCabGrip;
  }
  take(hand, control, point) {
    if (!this.canTake(control)) return false;
    const record = this.driving.record(), vehicle = record && record.components.vehicle;
    // Start from the physical control angle, not the logical steering sign.
    // A rim faces the operator (inputSign=-1); a rear-pointing tiller uses+1.
    // Regrabbing either at a nonzero steer must not flip it on the first frame.
    control.value = control.kind === 'wheel' ? clamp((vehicle && vehicle.pose.steer || 0) / (vehicle && vehicle.config.steerLimit || 1) * (control.descriptor.inputSign === undefined ? 1 : control.descriptor.inputSign)) : 0;
    if (control.kind === 'wheel') {
      // Road-wheel steering is rate-limited and can lag a directly held rim.
      // Regrab the angle the hand actually sees, rather than that older pose.
      const relative = control.rest.clone().inverse().multiply(control.object.quaternion);
      const twist = relative.x * control.axis.x + relative.y * control.axis.y + relative.z * control.axis.z;
      const angle = 2 * Math.atan2(twist, relative.w), wrapped = Math.atan2(Math.sin(angle), Math.cos(angle));
      if (Number.isFinite(wrapped)) control.value = clamp(wrapped / (control.descriptor.maxAngle || 1.25));
    }
    hand.control = control; control.owner = hand;hand.lastControlSample=undefined; hand.startPoint = this.local(control, point); hand.lastLocal = hand.startPoint.clone();
    hand.lastAngle = this.angle(control, point); hand.rotation = control.value * (control.descriptor.maxAngle || 1.25);
    // Mouse/touch drags have screen-space rotation, without an XR hand pose.
    if(control.kind==='wheel'&&!hand.pointer){const pose=this.wheelOrientation(hand,control);pose.previous.copy(pose.local);}
    if(control.kind==='button'){control.repeatAt=0;this.pressButton(control);}
    if(control.kind==='pedal')this.setValue(control,1);
    this.haptic(hand, .25); return true;
  }
  haptic(hand, strength) {
    try {const pad = hand.source.gamepad, actuator = pad && pad.hapticActuators && pad.hapticActuators[0]; if (actuator && actuator.pulse) {const pending = actuator.pulse(strength, 25); if (pending && pending.catch) pending.catch(() => {});}} catch (_) { /* Optional feedback. */ }
  }
  release(hand, requireNeutral = true) {
    const control = hand.control;
    if (control) {
      if(hand.source)this.releasedSources.add(hand.source); delete control.object.userData.cabControlValue;
      if(control.kind!=='button')this.neutralChannels.add(control.channel);
      if (control.kind === 'lever'||control.kind==='pedal') control.object.quaternion.copy(control.rest);if(control.kind==='pedal')control.object.position.copy(control.restPosition);
      if(control.kind==='button')control.object.position.copy(control.restPosition);
      control.owner = null; control.value = 0; hand.control = null;
    }
    if (requireNeutral) hand.armed = false;
  }
  updateControl(hand, point) {
    const control = hand.control, descriptor = control.descriptor;
    const local = this.local(control, point);
    if (hand.lastLocal.distanceTo(local) > .4 || this.distance(control, point) > (descriptor.releaseDistance || .42)) {this.release(hand); return;}
    if(control.kind==='button'||control.kind==='pedal')return;
    if (control.kind === 'wheel') {
      const angle = this.angle(control, point); let delta = angle - hand.lastAngle;
      if (delta > Math.PI) delta -= Math.PI * 2; if (delta < -Math.PI) delta += Math.PI * 2;
      const pose=this.wheelOrientation(hand,control);pose.delta.copy(pose.previous).inverse().premultiply(pose.local);pose.previous.copy(pose.local);
      const twist=2*Math.atan2(pose.delta.x*control.axis.x+pose.delta.y*control.axis.y+pose.delta.z*control.axis.z,pose.delta.w),wrist=Math.atan2(Math.sin(twist),Math.cos(twist));
      // Rim travel is authoritative. A wrist twist also turns the wheel when
      // the grip stays in place; the two rotation samples are never added.
      if(Math.abs(delta)<.012&&Math.abs(wrist)>Math.max(.004,Math.abs(delta)))delta=wrist;
      if (Math.abs(delta) > Math.PI / 2) {this.release(hand); return;}
      const limit = descriptor.maxAngle || 1.25; hand.rotation = Math.max(-limit, Math.min(limit, hand.rotation + delta)); control.value = hand.rotation / limit; hand.lastAngle = angle;
    } else control.value = clamp(local.clone().sub(hand.startPoint).dot(control.axis) / (descriptor.travel || .13));
    hand.lastLocal.copy(local);this.setValue(control,control.value);
  }
  canTake(control){const r=this.driving.record(),v=r&&r.components.vehicle;return !!(!control.owner&&this.driving.id&&!this.driving.blocked()&&(control.kind==='button'||v&&v.enabled!==false&&v.powered!==false&&v.running!==false&&!v.paused&&!v.emergency));}
  pressButton(control){const r=this.driving.record(),v=r&&r.components.vehicle;if(!v)return;const action=control.descriptor.action;if(action==='ignition'){if(v.running)this.driving.command('powerOff');else{if(!v.powered)this.driving.command('powerOn');this.driving.command('start');}}else this.driving.command(action);control.repeatAt=(this.driving.simulation&&this.driving.simulation.time||0)+.28;}
  setValue(control,value){control.value=clamp(value);control.object.userData.cabControlValue=control.value;this.poseValue(control,control.value);}
  poseValue(control,value){
    const descriptor=control.descriptor;
    const rotationAxis = new THREE.Vector3().fromArray(control.kind === 'wheel' ? descriptor.axis || [0, 0, 1] : descriptor.rotationAxis || [1, 0, 0]).normalize();
    control.object.quaternion.copy(control.rest).multiply(new THREE.Quaternion().setFromAxisAngle(rotationAxis, value * (descriptor.maxAngle || (control.kind === 'wheel' ? 1.25 : .35))));
    if(control.kind==='pedal'){const hinge=new THREE.Vector3().fromArray(descriptor.pivotLocal||[0,0,0]);control.object.position.copy(control.restPosition).add(hinge.clone().applyQuaternion(control.rest)).sub(hinge.applyQuaternion(control.object.quaternion));}
  }
  showInput(input){
    const r=this.driving.record(),v=r&&r.components.vehicle;
    for(const c of this.controls){
      if(c.kind==='lever'||c.kind==='pedal'){
        const sign=c.descriptor.inputSign===undefined?(c.channel==='lift'?-1:1):c.descriptor.inputSign,value=c.kind==='pedal'?(v&&v.powered&&v.running&&!v.emergency?(c.channel==='throttle'?Math.abs(input.throttle||0):Math.max(0,input[c.channel]||0)):0):(input[c.channel]||0)*sign;
        c.object.userData.cabDisplayValue=value;
        if(!c.owner)this.poseValue(c,value);
      }
      if(c.kind==='button'){
        const active=!!(c.owner||v&&(c.channel==='ignition'?v.powered:c.channel==='emergency'?v.emergency:c.channel==='parkingBrake'?v.parkingBrake:c.channel==='lights'?v.lights:c.channel==='horn'?(this.hornUntil||0)>(this.driving.simulation&&this.driving.simulation.time||0):false));
        c.object.position.copy(c.restPosition).addScaledVector(new THREE.Vector3().fromArray(c.descriptor.pressAxis||[0,0,1]),active?(c.descriptor.pressTravel||.005):0);
        if(c.channel==='ignition'){const key=c.object.children.find(n=>n.name==='Llave de contacto');if(key)key.rotation.z=v&&v.powered?Math.PI/3:0;}
      }
    }
  }
  sample() {
    this.consumedSources.clear(); this.releasedSources.clear(); this.syncHands();
    const active = this.driving.id && !this.driving.blocked() && (!this.ctx.vrMode || !this.input || this.input.enabled !== false);
    if (!active) {this.reset(); return;}
    this.controls.forEach(control => this.frame(control));
    for(const c of this.controls)if(c.kind==='button'&&c.owner&&c.channel==='horn'&&(this.driving.simulation&&this.driving.simulation.time||0)>=c.repeatAt)this.pressButton(c);
    for (const hand of this.hands.values()) {
      if(!this.ctx.vrMode){this.release(hand);hand.hover=null;this.feedback(hand);continue;}
      const pose = this.pose(hand);
      if (!pose || hand.data.selectionCapture || hand.controller.userData.grabbing || hand.controller.userData.xrTouchActive) {this.release(hand); hand.hover = null; hand.previousGrip = pressed(hand); this.feedback(hand); if (hand.ghost) hand.ghost.visible = false; continue;}
      const point = pose.getWorldPosition(new THREE.Vector3());
      let nearest = hand.control, best = Infinity, second = null, secondDistance = Infinity, ambiguous = false;
      if(!nearest){
        this.controls.forEach(control=>{const distance=this.distance(control,point);if(distance>(control.descriptor.grabDistance||(control.kind==='wheel'?.13:.105)))return;
          if(distance<best){second=nearest;secondDistance=best;nearest=control;best=distance;}else if(distance<secondDistance){second=control;secondDistance=distance;}});
        // At the boundary between two knobs, ask for a closer approach instead
        // of letting tracking jitter choose a neighbouring hydraulic channel.
        ambiguous=!!(nearest&&second&&nearest.kind==='lever'&&second.kind==='lever'&&secondDistance-best<.012);
        if(ambiguous)nearest=null;
      }
      hand.hover = nearest;
      const grip=pressed(hand,hand.control||nearest);
      if (!grip) {this.release(hand, false); hand.grabBlocked = false; if (neutral(hand)) hand.armed = true;}
      // Holding the side grip while reaching a rim/knob is a natural grasp;
      // do not require the press and the contact to occur in the same frame.
      // An already owned control still needs a fresh squeeze from a second
      // hand after release, so one hand never steals from the other.
      if (grip && hand.armed && !hand.grabBlocked && !hand.control && nearest) {
        this.consumedSources.add(hand.source);
        if (!this.take(hand, nearest, point)) hand.grabBlocked = true;
      }
      if (hand.control && grip) {
        this.consumedSources.add(hand.source);
        // Physics may advance several times for one measured XR pose. Reusing
        // the held value prevents the moving cab from steering its own wheel.
        if(this.ctx.xrPoseSequence===undefined||hand.lastControlSample!==this.ctx.xrPoseSequence){this.updateControl(hand,point);hand.lastControlSample=this.ctx.xrPoseSequence;}
      }
      // A second hand cannot steal a control or turn its blocked grip into a
      // cargo action. A new release/press is required after the owner lets go.
      if (grip && (nearest||ambiguous) && !hand.control) this.consumedSources.add(hand.source);
      this.feedback(hand, ambiguous||grip&&!!nearest); this.ghost(hand, pose, !!hand.control); hand.previousGrip = grip;
    }
    this.neutralChannels.forEach(channel => {
      const handedness = channel === 'steer' ? 'left' : 'right', axis = ['steer', 'tilt', 'sideShift', 'turret'].includes(channel) ? 0 : 1;
      const isNeutral = Array.from(this.hands.values()).filter(hand => hand.source.handedness === handedness).every(hand => {
        const axes = hand.source.gamepad && hand.source.gamepad.axes || [], start = axes.length >= 4 ? 2 : 0;
        return !Number.isFinite(axes[start + axis]) || Math.abs(axes[start + axis]) <= .18;
      });
      if (isNeutral) this.neutralChannels.delete(channel);
    });
    this.syncLabels();
  }
  owns(source) {return this.consumedSources.has(source);}
  apply(input) {
    this.neutralChannels.forEach(channel => {input[channel] = 0;});
    this.controls.forEach(control => {if (control.owner&&control.kind!=='button') input[control.channel] = clamp(control.value * (control.descriptor.inputSign === undefined ? control.kind === 'lever' && control.channel === 'lift' ? -1 : 1 : control.descriptor.inputSign));});
  }
  reset() {
    for(const entry of this.touchStates||[])this.release(entry.owner);
    this.pointer.reset();for(const c of this.controls){delete c.object.userData.cabDisplayValue;if(c.kind==='lever'||c.kind==='pedal')c.object.quaternion.copy(c.rest);if(c.kind==='pedal')c.object.position.copy(c.restPosition);}
    this.hands.forEach(hand => {this.release(hand); hand.hover = null; hand.previousGrip = pressed(hand); hand.grabBlocked = true; this.feedback(hand); if (hand.ghost) hand.ghost.visible = false;}); this.consumedSources.clear();
    this.syncLabels();
  }
  removeHand(hand) {
    this.release(hand); hand.controller.removeEventListener('squeezestart', hand.start); hand.controller.removeEventListener('squeezeend', hand.end);
    delete hand.controller.userData.vehicleCabGrip; delete hand.controller.userData.xrRaySuppressed;
    if (hand.ghost) {if (hand.ghost.parent) hand.ghost.parent.remove(hand.ghost); hand.ghost.geometry.dispose(); hand.ghost.material.dispose();}
    this.hands.delete(hand.controller);
  }
  clear() {for(const entry of this.touchStates||[]){this.input.deactivateState(entry.name);if(this.input.states[entry.name]===entry.state)delete this.input.states[entry.name];this.release(entry.owner);}this.touchStates=[];this.pointer.reset();Array.from(this.hands.values()).forEach(hand => this.removeHand(hand));this.controls.forEach(c=>{delete c.object.userData.cabControlValue;delete c.object.userData.cabDisplayValue;}); this.controls = [];this.root=null; this.consumedSources.clear(); this.releasedSources.clear(); this.neutralChannels.clear(); this.labels.clear();}
  dispose() {this.clear();this.pointer.dispose(); if (this.input && this.input.removeEventListener) this.input.removeEventListener('controllerInputCancelled', this.cancelled);}
}
