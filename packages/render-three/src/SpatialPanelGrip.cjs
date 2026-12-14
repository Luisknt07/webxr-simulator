'use strict';
const THREE = require('three');

// Canvas UV bounds shared by the painted rotation grip and the hit test.
const rotationGrip = {left:.53, right:.65};
const maxTilt = Math.PI / 3;
const turnDeadZone = .018;

// The grip lives on the display frame. The equipment transform and its collision
// shape stay in equipment coordinates while either face can be manipulated.
function cornerHandle(uv, width, height) {
  if (!uv) return null;
  const x = uv.x < width ? -1 : uv.x > 1 - width ? 1 : 0;
  const y = uv.y < height ? -1 : uv.y > 1 - height ? 1 : 0;
  return x && y ? {kind:'resize', x, y} : null;
}

function handle(uv) {
  if (!uv) return null;
  const corner = cornerHandle(uv,.055,.07);
  if (corner) return corner;
  if (uv.y <= .9 || uv.x > rotationGrip.right) return null;
  return {kind:uv.x >= rotationGrip.left ? 'rotate' : 'move'};
}

function panelControl(hit) {
  const target = hit?.actualObject || hit?.object;
  const controls = target?.userData?.spatialPanelControls;
  const x = hit?.uv?.x;
  if (!controls || !Number.isFinite(x) || x < 0 || x > 1) return null;
  return controls[Math.min(controls.length - 1, Math.floor(x * controls.length))];
}

function hitHandle(hit, immersive = false) {
  const target = hit?.actualObject || hit?.object;
  if (target?.userData?.spatialPanelControls) return panelControl(hit)?.handle || null;
  const explicit = target?.userData?.spatialPanelHandle;
  if (explicit !== undefined) return explicit;
  const bounds = target?.userData?.spatialPanelResizeArea;
  const area = (immersive && bounds?.immersive) || bounds;
  return area ? cornerHandle(hit.uv,area.width,area.height) : handle(hit?.uv);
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
    this.angles = new THREE.Euler(0,0,0,'YXZ');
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
  begin(hit, input, camera, immersive = false) {
    const grip = hitHandle(hit,immersive);
    if (this.gesture || !grip || !input || !hit.point) return false;
    const frame = this.frame, face = hit.actualObject || hit.object;
    face.updateWorldMatrix(true,false);
    const normal = new THREE.Vector3(0,0,1).transformDirection(face.matrixWorld);
    const source = input.getObjectByName?.('raycasterContext') || input;
    const desktop = Boolean(input.userData?.isDesktop || input.userData?.spatialPanelRay);
    const view = camera || input.controller || source;
    source.updateWorldMatrix?.(true,false);
    const origin = input.userData?.spatialPanelRay?.origin || source.getWorldPosition?.(this.local);
    const g = {input, grip, desktop, distance:origin ? origin.distanceTo(hit.point) : hit.distance,
      start:new THREE.Vector3(), position:frame.position.clone(), scale:frame.scale.x,
      orientation:frame.quaternion.clone()};
    if (desktop || grip.kind === 'rotate') {
      view.updateWorldMatrix?.(true,false);
      const viewRotation = view.getWorldQuaternion?.(new THREE.Quaternion()) || new THREE.Quaternion();
      g.right = new THREE.Vector3(1,0,0).applyQuaternion(viewRotation);
      g.up = new THREE.Vector3(0,1,0).applyQuaternion(viewRotation);
      g.forward = new THREE.Vector3(0,0,-1).applyQuaternion(viewRotation);
    }
    if (desktop) {
      g.initialDepth = hit.point.clone().sub(origin).dot(g.forward);
      g.depth = g.initialDepth;
      g.maxDepth = Math.max(g.initialDepth, 5.8 * g.initialDepth / Math.max(.001,g.distance));
    }
    g.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(desktop && grip.kind !== 'resize' ? g.forward : normal,hit.point);
    g.initialConstant = g.plane.constant;
    if (!this.sample(g,g.start)) return false;
    g.startLocal = frame.parent.worldToLocal(g.start.clone());
    if (grip.kind === 'rotate') {
      this.angles.setFromQuaternion(frame.quaternion,'YXZ');
      g.yaw = this.angles.y;
      g.pitch = this.angles.x;
      const mount = frame.parent.getWorldQuaternion(new THREE.Quaternion());
      const panelRight = new THREE.Vector3(Math.cos(g.yaw),0,-Math.sin(g.yaw)).applyQuaternion(mount);
      g.pitchSign = g.right.dot(panelRight) < 0 ? 1 : -1;
      g.gain = desktop ? 1.15 / Math.max(.4, g.initialDepth) : 1.15 / Math.max(.65, g.distance || 0);
    } else if (grip.kind === 'resize') {
      const area = face.userData.spatialPanelResizeArea;
      if (face.userData.spatialPanelControls || face.userData.spatialPanelHandle || (area && !area.anchorOpposite)) {
        const center = frame.getWorldPosition(new THREE.Vector3());
        center.addScaledVector(g.plane.normal, -g.plane.distanceToPoint(center));
        g.diagonal = g.start.clone().sub(center);
      } else {
        const x = grip.x * .49, y = grip.y * .49;
        const anchor = face.localToWorld(new THREE.Vector3(-x,-y,0));
        g.diagonal = face.localToWorld(new THREE.Vector3(x,y,0)).sub(anchor);
        g.anchor = frame.parent.worldToLocal(anchor);
      }
      if (g.diagonal.lengthSq() < 1e-8) return false;
    }
    this.gesture = g;
    return true;
  }
  wheel(pixels) {
    const g = this.gesture;
    if (!g?.desktop || !Number.isFinite(pixels) || g.grip.kind === 'resize') return false;
    if (g.grip.kind !== 'move') return true;
    g.depth = Math.min(g.maxDepth, Math.max(Math.min(.3,g.initialDepth),g.depth + pixels * .002));
    g.plane.constant = g.initialConstant - (g.depth - g.initialDepth);
    this.update();
    return true;
  }
  setAngles(pitch,yaw) {
    this.frame.quaternion.setFromEuler(this.angles.set(Math.max(-maxTilt,Math.min(maxTilt,pitch)),yaw,0,'YXZ'));
  }
  levelOrientation() {
    this.angles.setFromQuaternion(this.frame.quaternion,'YXZ');
    this.setAngles(this.angles.x,this.angles.y);
  }
  align() {
    this.setAngles(0,0);
    this.moved = true;
  }
  rotate(g) {
    const displacement = this.local.copy(this.point).sub(g.start);
    const yaw = displacement.dot(g.right) * g.gain;
    const pitch = displacement.dot(g.up) * g.gain * g.pitchSign;
    if (!g.axis) {
      if (Math.max(Math.abs(yaw),Math.abs(pitch)) <= turnDeadZone) return;
      g.axis = Math.abs(yaw) >= Math.abs(pitch) ? 'yaw' : 'pitch';
    }
    const angle = g.axis === 'yaw' ? yaw : pitch;
    const turn = Math.sign(angle) * Math.max(0,Math.abs(angle) - turnDeadZone);
    this.setAngles(g.pitch + (g.axis === 'pitch' ? turn : 0),g.yaw + (g.axis === 'yaw' ? turn : 0));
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
      if (g.anchor) {
        frame.scale.setScalar(scale);
        frame.position.copy(g.position).sub(g.anchor).multiplyScalar(scale/g.scale).add(g.anchor);
      } else frame.scale.set(scale, scale, frame.scale.z);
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
module.exports = {SpatialPanelFrame, SpatialPanelGrip, rotationGrip, handle, hitHandle, panelControl};
