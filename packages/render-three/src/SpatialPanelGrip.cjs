'use strict';
const THREE = require('three');

// Canvas UV bounds shared by the painted rotation grip and the hit test.
const rotationGrip = {left:.53, right:.65};

// The grip lives on the display frame. The equipment transform and its collision
// shape stay in equipment coordinates while either face can be manipulated.
function handle(uv) {
  if (!uv) return null;
  const x = uv.x < .055 ? -1 : uv.x > .945 ? 1 : 0;
  const y = uv.y < .07 ? -1 : uv.y > .93 ? 1 : 0;
  if (x && y) return {kind:'resize', x, y};
  if (uv.y <= .9) return null;
  return {kind:uv.x >= rotationGrip.left && uv.x <= rotationGrip.right ? 'rotate' : 'move'};
}

// The mount's scale gives a unit panel its width, height and thickness.
// Rotate the already dimensioned display, including its two hit surfaces.
class SpatialPanelFrame extends THREE.Group {
  constructor() {
    super();
    this.mountSize = new THREE.Vector3();
    this.inverseSize = new THREE.Matrix4();
  }
  updateMatrix() {
    super.updateMatrix();
    if (!this.parent || !(this.quaternion.x || this.quaternion.y || this.quaternion.z)) return;
    const size = this.mountSize.setFromMatrixScale(this.parent.matrixWorld);
    if (Math.min(size.x, size.y, size.z) < 1e-8) return;
    this.matrix.scale(size);
    this.matrix.premultiply(this.inverseSize.makeScale(1/size.x, 1/size.y, 1/size.z));
    this.matrix.setPosition(this.position);
  }
}

class SpatialPanelGrip {
  constructor(frame) {
    this.frame = frame;
    this.ray = new THREE.Ray();
    this.point = new THREE.Vector3();
    this.local = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.axisRotation = new THREE.Quaternion();
    this.gesture = null;
    this.moved = false;
  }
  sample(gesture, point) {
    const input = gesture.input;
    if (input.userData?.spatialPanelRay) return Boolean(input.userData.spatialPanelRay.intersectPlane(gesture.plane,point));
    if (input.userData?.xrDirectTouch) {
      const hand = input.controller;
      const contact = hand?.userData.xrHandContact;
      const parent = hand?.userData.gripObject?.parent || hand?.parent;
      if (!(contact?.pokeValid || contact?.valid) || !contact.indexTip || !parent) return false;
      parent.updateWorldMatrix(true,false);
      point.copy(contact.indexTip);
      parent.localToWorld(point);
      return true;
    }
    const source = input.getObjectByName?.('raycasterContext') || input;
    if (!source.matrixWorld) return false;
    source.updateWorldMatrix(true,false);
    this.ray.origin.setFromMatrixPosition(source.matrixWorld);
    this.ray.direction.set(0,0,-1).transformDirection(source.matrixWorld);
    if (input.userData?.isDesktop) return Boolean(this.ray.intersectPlane(gesture.plane,point));
    this.ray.at(gesture.distance,point);
    return true;
  }
  begin(hit, input, camera) {
    const grip = handle(hit?.uv);
    if (this.gesture || !grip || !input || !hit.point) return false;
    const frame = this.frame, face = hit.actualObject || hit.object;
    face.updateWorldMatrix(true,false);
    const normal = new THREE.Vector3(0,0,1).transformDirection(face.matrixWorld);
    const source = input.getObjectByName?.('raycasterContext') || input;
    const desktop = Boolean(input.userData?.isDesktop || input.userData?.spatialPanelRay);
    const pose = input.controller || input;
    const trackedGrip = pose.userData?.gripObject;
    const wrist = trackedGrip?.visible ? trackedGrip : pose;
    const view = camera || source;
    source.updateWorldMatrix?.(true,false);
    const origin = input.userData?.spatialPanelRay?.origin || source.getWorldPosition?.(this.local);
    const g = {input, grip, desktop, distance:origin ? origin.distanceTo(hit.point) : hit.distance,
      start:new THREE.Vector3(), position:frame.position.clone(), scale:frame.scale.x,
      orientation:frame.quaternion.clone()};
    if (desktop) {
      view.updateWorldMatrix?.(true,false);
      const viewRotation = view.getWorldQuaternion(new THREE.Quaternion());
      g.right = new THREE.Vector3(1,0,0).applyQuaternion(viewRotation);
      g.up = new THREE.Vector3(0,1,0).applyQuaternion(viewRotation);
      g.forward = new THREE.Vector3(0,0,-1).applyQuaternion(viewRotation);
      g.initialDepth = hit.point.clone().sub(origin).dot(g.forward);
      g.depth = g.initialDepth;
      g.maxDepth = Math.max(g.initialDepth, 5.8 * g.initialDepth / Math.max(.001,g.distance));
      g.roll = 0;
    }
    g.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(desktop && grip.kind !== 'resize' ? g.forward : normal,hit.point);
    g.initialConstant = g.plane.constant;
    if (!this.sample(g,g.start)) return false;
    g.startLocal = frame.parent.worldToLocal(g.start.clone());
    if (grip.kind === 'rotate') {
      g.mountRotation = frame.parent.getWorldQuaternion(new THREE.Quaternion());
      g.inverseMountRotation = g.mountRotation.clone().inverse();
      if (!desktop) {
        if (!wrist.getWorldQuaternion) return false;
        g.wrist = wrist;
        wrist.updateWorldMatrix(true,false);
        g.inverseWristStart = wrist.getWorldQuaternion(new THREE.Quaternion()).inverse();
        g.anchorOnFrame = frame.worldToLocal(g.start.clone());
      }
    } else if (grip.kind === 'resize') {
      const x = grip.x * .49, y = grip.y * .49;
      const anchor = face.localToWorld(new THREE.Vector3(-x,-y,0));
      g.diagonal = face.localToWorld(new THREE.Vector3(x,y,0)).sub(anchor);
      g.anchor = frame.parent.worldToLocal(anchor);
      if (g.diagonal.lengthSq() < 1e-8) return false;
    }
    this.gesture = g;
    return true;
  }
  wheel(pixels) {
    const g = this.gesture;
    if (!g?.desktop || !Number.isFinite(pixels) || g.grip.kind === 'resize') return false;
    if (g.grip.kind === 'move') {
      g.depth = Math.min(g.maxDepth, Math.max(Math.min(.3,g.initialDepth),g.depth + pixels * .002));
      g.plane.constant = g.initialConstant - (g.depth - g.initialDepth);
    } else {
      g.roll += pixels * .003;
    }
    this.update();
    return true;
  }
  rotate(g) {
    const delta = this.rotation;
    if (g.desktop) {
      const displacement = this.local.copy(this.point).sub(g.start);
      const gain = 2.6 / Math.max(.25,g.initialDepth);
      delta.setFromAxisAngle(g.up,displacement.dot(g.right) * gain);
      delta.multiply(this.axisRotation.setFromAxisAngle(g.right,-displacement.dot(g.up) * gain));
      delta.premultiply(this.axisRotation.setFromAxisAngle(g.forward,g.roll));
    } else {
      g.wrist.updateWorldMatrix(true,false);
      g.wrist.getWorldQuaternion(delta).multiply(g.inverseWristStart);
    }
    this.frame.quaternion.copy(g.inverseMountRotation).multiply(delta).multiply(g.mountRotation).multiply(g.orientation).normalize();
    if (!g.desktop) {
      this.frame.updateMatrix();
      const anchor = this.local.copy(g.anchorOnFrame).applyMatrix4(this.frame.matrix);
      this.frame.position.add(this.frame.parent.worldToLocal(this.point).sub(anchor));
    }
  }
  update() {
    const g = this.gesture;
    if (!g || !this.sample(g,this.point)) return;
    const frame = this.frame;
    frame.parent.updateWorldMatrix(true,false);
    if (g.grip.kind === 'move') {
      frame.parent.worldToLocal(this.local.copy(this.point));
      frame.position.copy(this.local).sub(g.startLocal).add(g.position);
    } else if (g.grip.kind === 'rotate') {
      this.rotate(g);
    } else {
      const ratio = 1 + this.local.copy(this.point).sub(g.start).dot(g.diagonal) / g.diagonal.lengthSq();
      const scale = Math.min(2.5,Math.max(.55,g.scale * ratio));
      frame.scale.setScalar(scale);
      frame.position.copy(g.position).sub(g.anchor).multiplyScalar(scale/g.scale).add(g.anchor);
    }
    if (frame.position.distanceToSquared(g.position) > 1e-10 || frame.scale.x !== g.scale ||
        1 - Math.abs(frame.quaternion.dot(g.orientation)) > 1e-10) this.moved = true;
  }
  end(input, cancelled = false) {
    if (!this.gesture || this.gesture.input !== input) return;
    if (!cancelled) this.update();
    this.gesture = null;
  }
}
module.exports = {SpatialPanelFrame, SpatialPanelGrip, rotationGrip, handle};
