'use strict';
const THREE = require('three');

// The grip lives on the display frame. The equipment transform and its collision
// shape stay in equipment coordinates while either face can be manipulated.
function handle(uv) {
  if (!uv) return null;
  const x = uv.x < .055 ? -1 : uv.x > .945 ? 1 : 0;
  const y = uv.y < .07 ? -1 : uv.y > .93 ? 1 : 0;
  if (x && y) return {kind:'resize', x, y};
  return uv.y > .9 ? {kind:'move'} : null;
}

class SpatialPanelGrip {
  constructor(frame) {
    this.frame = frame;
    this.ray = new THREE.Ray();
    this.point = new THREE.Vector3();
    this.local = new THREE.Vector3();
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
  begin(hit, input, backFace) {
    const grip = handle(hit?.uv);
    if (this.gesture || !grip || !input || !hit.point) return false;
    const frame = this.frame, face = hit.actualObject || hit.object;
    face.updateWorldMatrix(true,false);
    const normal = new THREE.Vector3(0,0,1).transformDirection(face.matrixWorld);
    const source = input.getObjectByName?.('raycasterContext') || input;
    const distance = source.getWorldPosition ? source.getWorldPosition(this.local).distanceTo(hit.point) : hit.distance;
    const g = {input, grip, distance, plane:new THREE.Plane().setFromNormalAndCoplanarPoint(normal,hit.point),
      start:new THREE.Vector3(), position:frame.position.clone(), scale:frame.scale.x};
    if (!this.sample(g,g.start)) return false;
    g.startLocal = frame.parent.worldToLocal(g.start.clone());
    if (grip.kind === 'resize') {
      const x = (face === backFace ? -grip.x : grip.x) * .49, y = grip.y * .49;
      const anchor = new THREE.Vector3(-x,-y,face.position.z);
      const corner = new THREE.Vector3(x,y,face.position.z);
      g.diagonal = frame.localToWorld(corner).sub(frame.localToWorld(anchor));
      g.anchor = frame.parent.worldToLocal(anchor);
      if (g.diagonal.lengthSq() < 1e-8) return false;
    }
    this.gesture = g;
    return true;
  }
  update() {
    const g = this.gesture;
    if (!g || !this.sample(g,this.point)) return;
    const frame = this.frame;
    frame.parent.updateWorldMatrix(true,false);
    if (g.grip.kind === 'move') {
      frame.parent.worldToLocal(this.local.copy(this.point));
      frame.position.copy(this.local).sub(g.startLocal).add(g.position);
    } else {
      const ratio = 1 + this.local.copy(this.point).sub(g.start).dot(g.diagonal) / g.diagonal.lengthSq();
      const scale = Math.min(2.5,Math.max(.55,g.scale * ratio));
      frame.scale.setScalar(scale);
      frame.position.copy(g.position).sub(g.anchor).multiplyScalar(scale/g.scale).add(g.anchor);
    }
    if (frame.position.distanceToSquared(g.position) > 1e-10 || frame.scale.x !== g.scale) this.moved = true;
  }
  end(input, cancelled = false) {
    if (!this.gesture || this.gesture.input !== input) return;
    if (!cancelled) this.update();
    this.gesture = null;
  }
}
module.exports = {SpatialPanelGrip, handle};
