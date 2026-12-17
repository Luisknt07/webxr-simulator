import * as THREE from 'three';
import PackingWorkbenchView, {rollerTip} from './PackingWorkbenchView.js';

const EDGE = .13;
const up = new THREE.Vector3(0,1,0);
const unitScale = new THREE.Vector3(1,1,1);

// Both inputs drive the same contact stroke in the local frame of a real carton.
// A ray positions the roller on desktop. In XR the controller or palm positions it.
export default class PackingWorkbench {
  constructor(terminal,root,sheet) {
    this.terminal = terminal;
    this.challenge = terminal.runtime.packingChallenge;
    this.station = this.challenge.station;
    this.view = new PackingWorkbenchView(terminal,root,sheet);
    this.point = new THREE.Vector3();
    this.local = new THREE.Vector3();
    this.size = new THREE.Vector3();
    this.place = new THREE.Vector3();
    this.rotation = new THREE.Quaternion();
    this.matrix = new THREE.Matrix4();
    this.plane = new THREE.Plane();
    this.normal = new THREE.Matrix3();
    this.crossSeam = new THREE.Quaternion().setFromAxisAngle(up,Math.PI/2);
    this.nextGuide = 0;
    const stationObject = terminal.runtime.records.get(this.challenge.stationId).object;
    const first = this.challenge.product(this.challenge.boxes.values().next().value);
    const origin = stationObject.getWorldPosition(this.point);
    // Keep the equipment on the bench even if a saved attempt resumes with its first carton on a pallet.
    const home = first && terminal.runtime.manualProducts.origins.get(first.object);
    if (home?.parent) {
      home.parent.updateWorldMatrix(true,false);
      this.matrix.multiplyMatrices(home.parent.matrixWorld,home.matrix);
      const bounds = first.bounds.clone().applyMatrix4(this.matrix);
      bounds.getCenter(origin); origin.y = bounds.min.y;
    }
    const dock = terminal.docks.reduce((best,entry) => {
      const distance = entry.anchor.getWorldPosition(this.local).distanceToSquared(origin);
      return distance < best.distance ? {distance,anchor:entry.anchor,view:entry.view} : best;
    },{distance:3.5*3.5});
    const anchor = dock.anchor || stationObject;
    anchor.getWorldQuaternion(this.rotation);
    this.local.set(0,0,1).applyQuaternion(this.rotation);
    const yaw = Math.atan2(this.local.x,this.local.z);
    if (dock.anchor) anchor.getWorldPosition(origin);
    else origin.add(this.local.set(.48,0,.38).applyAxisAngle(up,yaw));
    this.view.readerOnBench = dock.view;
    this.view.anchor(origin,yaw);
    this.onUp = ev => {
      if (ev.button !== 0 || !this.dragging) return;
      if (!terminal.desktopBlocked() && ev.target === terminal.aimCanvas) this.desktopRoll(ev);
      this.cancelStroke();
    };
    this.onCancel = () => this.park();
    this.onLock = () => { if (!terminal.dom.pointerLockElement) this.cancelStroke(); };
    this.onHandRelease = () => this.park();
    terminal.dom.defaultView?.addEventListener('pointerup',this.onUp);
    terminal.dom.defaultView?.addEventListener('blur',this.onCancel);
    terminal.aimCanvas?.addEventListener('pointercancel',this.onCancel);
    terminal.dom.addEventListener?.('pointerlockchange',this.onLock);
  }
  ownsHand(hand) { return !!(hand && this.equipped && this.hand === hand); }
  cancelStroke() {
    this.dragging = false;
    this.clearProgress();
  }
  clearProgress() {
    this.stroke = null;
    this.view.preview.visible = false;
  }
  park() {
    if (this.hand) {
      this.hand.removeEventListener(this.releaseEvent,this.onHandRelease);
      if(this.hand.userData.xrHeldObject?.object===this.view.tool)delete this.hand.userData.xrHeldObject;
      this.terminal.runtime.manualProducts?.resetHandActivation?.(this.hand);
    }
    this.hand = null;
    this.equipped = false;
    this.cancelStroke();
    this.view.park();
    this.nextGuide = 0;
  }
  say(message) {
    this.feedback = message;
    this.feedbackUntil = Date.now()+2500;
    this.nextGuide = 0;
    this.terminal.runtime.notify?.(message);
  }
  available() {
    const t = this.terminal;
    return t.runtime.running && !t.ctx.drivingVehicle && t.canOperate() && t.controller.current();
  }
  equip(hand,input) {
    const t = this.terminal;
    if (!this.available() || this.equipped || t.runtime.held.has(hand || t.ctx.desktopController)) return false;
    if (hand && (t.usesScannerHand(hand)||hand.userData.xrHeldObject||hand.userData.grabbing||hand.userData.vehicleCabGrip)) return false;
    if (!hand && t.scannerEquipped) t.setScanner(false);
    this.hand = hand;
    this.input = input;
    this.equipped = true;
    if (hand) {
      hand.userData.xrHeldObject={object:this.view.tool,handle:this.view.tool.handle,shape:'cylinder',held:true,profile:'stick'};
      this.releaseEvent = input === 'squeeze' ? 'squeezeend' : 'selectend';
      if (input !== 'grasp') hand.addEventListener(this.releaseEvent,this.onHandRelease);
    }
    this.say(hand ? 'Apoya el rodillo en un extremo de la junta y deslízalo hasta el otro.' :
      'Mantén el clic y arrastra de un extremo de la junta al otro. Esc guarda la cinta.');
    return true;
  }
  blocked(origin,point,object,hand) {
    return this.terminal.ctx.collisionWorld?.rayBlocked?.(origin,point,{ignore:[object,hand].filter(Boolean)});
  }
  tryGrab(hand) {
    if (!this.available() || this.ownsHand(hand) || this.terminal.usesScannerHand(hand) || this.terminal.runtime.held.has(hand)) return false;
    const input = hand.userData.xrHandContact ? 'grasp' : 'squeeze';
    const pose = this.terminal.runtime.manualProducts.pose(hand,input);
    if (!pose) return false;
    const grip = this.point.setFromMatrixPosition(pose);
    const dock = this.view.dock.getWorldPosition(this.local);
    if (!this.equipped && grip.distanceToSquared(dock) <= .12*.12 && !this.blocked(grip,dock,this.view.tool,hand)) return this.equip(hand,input);
    let closest = .018*.018, touched;
    const touch = (mesh,owner,range,action,product) => {
      if (!mesh.visible) return;
      mesh.updateWorldMatrix(true,false);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      mesh.worldToLocal(this.local.copy(grip));
      mesh.geometry.boundingBox.clampPoint(this.local,this.local);
      const near = mesh.localToWorld(this.local), d = near.distanceToSquared(grip);
      if (d >= closest || this.blocked(grip,near,owner,hand)) return;
      closest = d;
      touched = {action,product};
    };
    if (this.challenge.attempt?.phase === 'ready') touch(this.view.board,this.view.board,0,'start');
    this.boxControls(touch);
    if (!touched) return false;
    this.command(touched.product,touched.action);
    return true;
  }
  boxControls(visit) {
    for (const id of this.challenge.boxes) {
      const p = this.challenge.product(id), lid = p && this.challenge.lids.get(p.object);
      if (!lid || !p.object.visible || !p.object.parent || p.heldBy || p.packedInto || p.palletAssemblyOwner) continue;
      if (p.packing.sealed) {
        for (const strip of [lid.strip,...lid.ends]) visit(strip,p.object,1.85,'untapePackingBox',p);
      } else {
        const action = p.packing.closed ? 'openPackingBox' : 'closePackingBox';
        for (const {cover,end} of lid.flaps) {
          visit(cover.children[0],p.object,1.85,action,p);
          visit(end.children[0],p.object,1.85,action,p);
        }
      }
    }
  }
  command(product,action) {
    try {
      const accepted = product ? this.challenge.requestBox(product,action) : this.challenge.start();
      if (accepted === false) this.say('La estación no pudo registrar esa operación.');
      else { this.feedback = ''; this.nextGuide = 0; }
      return accepted !== false;
    } catch (error) {
      this.say(error.message);
      return false;
    }
  }
  // Select the nearest visible, unobstructed physical control. The carton body
  // is still a regular grabbable and its open interior remains a drop target.
  select(hand,event) {
    const t = this.terminal;
    if (!this.available() || t.runtime.held.has(hand || t.ctx.desktopController)) return false;
    t.setRay(hand,event);
    if (this.equipped && !hand && !this.hand) {
      this.dragging = true;
      this.desktopRoll(event);
      return true;
    }
    if (this.ownsHand(hand) || hand && t.usesScannerHand(hand)) return false;
    const ray = t.ray;
    let best;
    const hitControl = (mesh,owner,range,action,product) => {
      if (!mesh.visible) return;
      mesh.updateWorldMatrix(true,true);
      const hit = ray.intersectObject(mesh,true)[0];
      if (!hit || hit.distance > range || best && best.distance <= hit.distance || this.blocked(ray.ray.origin,hit.point,owner,hand)) return;
      best = {action,product,distance:hit.distance};
    };
    if (this.challenge.attempt?.phase === 'ready') hitControl(this.view.board,this.view.board,2.8,'start');
    if (!this.equipped) hitControl(this.view.tool,this.view.tool,hand ? .4 : 2.1,'take');
    this.boxControls(hitControl);
    if (!best) return false;
    if (best.action === 'take') return this.equip(hand,'select');
    this.command(best.product,best.action);
    return true;
  }
  findContact(ray,tip) {
    let best = null, nearest = Infinity;
    for (const id of this.challenge.boxes) {
      const p = this.challenge.product(id), lid = p && this.challenge.lids.get(p.object);
      if (!lid || !p.packing.closed || p.packing.sealed || lid.fold < .98 || p.heldBy || !p.object.visible || !p.object.parent) continue;
      p.object.updateWorldMatrix(true,false);
      const world = p.object.matrixWorld, seamZ = lid.strip.position.z;
      const hit = this.place;
      if (ray) {
        this.plane.set(up,-lid.tapeY).applyMatrix4(world,this.normal.getNormalMatrix(world));
        if (this.plane.normal.dot(ray.direction) >= 0 || !ray.intersectPlane(this.plane,hit)) continue;
      } else hit.copy(tip);
      const v = p.object.worldToLocal(this.local.copy(hit)), scale = p.object.getWorldScale(this.size);
      const u = (v.x-lid.left)/lid.run;
      if (u < -.09 || u > 1.09 || Math.abs((v.z-seamZ)*scale.z) > Math.max(.025,lid.tapeWidth*scale.z*.72) ||
          Math.abs((v.y-lid.tapeY)*scale.y) > .028) continue;
      const distance = ray ? ray.origin.distanceTo(hit) : Math.abs((v.y-lid.tapeY)*scale.y);
      if (distance >= nearest || ray && (distance > 1.85 || this.blocked(ray.origin,hit,p.object))) continue;
      nearest = distance;
      best = {p,lid,u:THREE.Math.clamp(u,0,1)};
    }
    return best;
  }
  advance(hit) {
    if (!hit) { this.clearProgress(); return; }
    const {p,lid,u} = hit;
    let stroke = this.stroke;
    if (stroke && (stroke.product !== p || Math.abs(u-stroke.last) > .4)) { this.clearProgress(); stroke = null; }
    if (!stroke) {
      if (u > EDGE && u < 1-EDGE) return;
      stroke = this.stroke = {product:p,fromLeft:u <= EDGE,last:u};
    }
    stroke.last = u;
    this.view.showStrip(p,lid,stroke.fromLeft ? 0 : 1,u);
    if (stroke.fromLeft ? u >= 1-EDGE : u <= EDGE) {
      this.clearProgress();
      if (this.command(p,'tapePackingBox')) {
        if (p.packing.sealed) this.challenge.syncLid(p,true);
        if (!this.hand) this.park();
        this.nextGuide = 0;
      }
    }
  }
  desktopRoll(event) {
    const t = this.terminal;
    t.setRay(null,event);
    const contact = this.findContact(t.ray.ray);
    if (contact) {
      const {p,lid,u} = contact;
      const pos = p.object.localToWorld(this.point.set(lid.left+u*lid.run,lid.tapeY,lid.strip.position.z));
      p.object.getWorldQuaternion(this.rotation);
      // Roll across X, with the roller axis perpendicular to the seam.
      this.rotation.multiply(this.crossSeam);
      pos.sub(this.local.copy(rollerTip).applyQuaternion(this.rotation));
      this.view.hold(this.matrix.compose(pos,this.rotation,unitScale));
    } else {
      const cam = t.ctx.camera;
      const pos = cam.localToWorld(this.point.set(.19,-.14,-.39));
      this.view.hold(this.matrix.compose(pos,cam.getWorldQuaternion(this.rotation),unitScale));
    }
    if (this.dragging) this.advance(contact);
  }
  update(now) {
    const t = this.terminal, xr = t.ctx.vrMode;
    if (this.equipped) {
      if (!this.available() || !!this.hand !== !!xr || (xr ? !t.xrAvailable() : t.desktopBlocked())) this.park();
      else if (this.hand) {
        const hand = this.hand, contact = hand.userData.xrHandContact;
        const grip=hand.userData.gripObject,frame=grip?.xrToolFrame;
        const pose = (grip?.visible??hand.visible) && t.runtime.manualProducts.pose(hand,this.input);
        if (!pose || this.input === 'grasp' && !contact?.grasping) this.park();
        else {
          if(frame)frame.updateWorldMatrix(true,false);
          this.view.hold(frame?.matrixWorld||pose);
          this.advance(this.findContact(null,this.view.tip(this.point)));
        }
      } else this.desktopRoll(t.aimPointer);
    }
    if (now < this.nextGuide) return;
    const camera = xr && t.ctx.renderer.xr?.getCamera?.(t.ctx.camera) || t.ctx.camera;
    const near = camera.getWorldPosition(this.point).distanceToSquared(this.view.board.getWorldPosition(this.local)) < 6*6;
    this.nextGuide = now+(near ? 150 : 750);
    this.view.guide(this.challenge.status(),this.equipped,near,now < this.feedbackUntil && this.feedback);
  }
  dispose() {
    this.park();
    const t = this.terminal;
    t.dom.defaultView?.removeEventListener('pointerup',this.onUp);
    t.dom.defaultView?.removeEventListener('blur',this.onCancel);
    t.aimCanvas?.removeEventListener('pointercancel',this.onCancel);
    t.dom.removeEventListener?.('pointerlockchange',this.onLock);
  }
}
