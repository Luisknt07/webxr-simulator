import * as THREE from 'three';
import {productIdentity} from '../../../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';

const SEND_MS = 160;
const VISUAL_MS = 50;
const GRACE_MS = 1200;
const MAX_REACH = 6;
const MAX_HOLD_REACH = 3.5;

function visible(object) { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; }
function worldPose(object) {
  object.updateWorldMatrix(true, false);
  return {position: object.getWorldPosition(new THREE.Vector3()).toArray(), quaternion: object.getWorldQuaternion(new THREE.Quaternion()).toArray()};
}

/** Shared grabbing keeps physics on the host. A participant runs only a local
 * collision-aware held preview until its requested release is acknowledged.
 * The host validates reach/availability, reserves the same load and applies
 * movement through the simulator's existing sweep and release mechanisms.
 */
export default class SharedGrabs {
  constructor(experience) {
    this.experience = experience;
    this.runtime = experience.editor.simulation;
    this.local = new Map(); this.pending = new Map(); this.remote = new Map(); this.releasing = new Map(); this.visualSequence=0;
    this.rawPickup = this.runtime.pickupProduct.bind(this.runtime);
    this.rawRelease = this.runtime.releaseProduct.bind(this.runtime);
    this.rawReleaseHeld = this.runtime.releaseHeldProducts.bind(this.runtime);
    this.originalPickup = this.runtime.pickupProduct;
    this.originalRelease = this.runtime.releaseProduct;
    this.originalReleaseHeld = this.runtime.releaseHeldProducts;
    this.pickupWrapper = (...args) => this.pickup(...args);
    this.releaseWrapper = (...args) => this.release(...args);
    this.releaseHeldWrapper = (...args) => this.releaseHeld(...args);
    this.runtime.pickupProduct = this.pickupWrapper;
    this.runtime.releaseProduct = this.releaseWrapper;
    this.runtime.releaseHeldProducts = this.releaseHeldWrapper;
  }

  get holding() { return !!(this.local.size || this.pending.size || this.releasing.size); }
  stateFor(product) {
    if (!product) return null;
    const key = productIdentity(product);
    if (this.pending.has(key)) return 'pending';
    if (this.local.has(key)) return 'held';
    if (this.releasing.has(key)) return 'releasing';
    return null;
  }
  get room() { return this.experience.room; }
  get userId() { return this.experience.client.user && this.experience.client.user.id; }
  message(value) { this.experience.message(value); }
  find(key) {const products=Array.from(this.runtime.products.values()),found=products.find(product=>productIdentity(product)===key);if(found||!key.startsWith('source:'))return found;const id=key.slice(7),manual=this.runtime.manualProducts;if(!manual)return;
    for(const parent of products){const entry=parent.sourceEntry;if(parent.record&&id.startsWith('native:'+parent.record.id+':cargo')||entry&&(id.startsWith(entry.id+':cargo')||(entry.members||[]).some(member=>member.id===id)))manual.expose(parent);}
    for(const proxy of manual.proxies.values())if(productIdentity(proxy.product)===key)return proxy.product;
  }

  pickup(product, controller, inputMode = 'select', direct = false, secondGrip = null) {
    if (!this.room) return this.rawPickup(product, controller, inputMode, direct, secondGrip);
    if (this.room.role === 'observer') { this.message('El observador no puede manipular cargas.'); return false; }
    // Native hand contact/two-hand policy decides readiness first. Its direct
    // callback then acquires one lease, rather than recursively acquiring two.
    if(this.runtime.ctx.vrMode&&!direct)return this.rawPickup(product,controller,inputMode,false);
    if (!product || !controller || product.heldBy || this.runtime.held.has(controller)) return false;
    const key = productIdentity(product);
    if (this.local.has(key) || this.pending.has(key) || this.releasing.get(key)?.request) return false;
    const hands = secondGrip ? [controller, secondGrip.controller] : [controller];
    for (const pending of this.pending.values()) {
      if (hands.includes(pending.controller) || pending.secondGrip && hands.includes(pending.secondGrip.controller)) return false;
    }
    const generation = this.room.id, connection = this.experience.connection;
    const request = {product, controller, inputMode, direct, secondGrip, cancelled: false, sent: false};
    this.pending.set(key, request);
    const presence = this.experience.pose && this.experience.pose();
    const updatePresence = presence && this.experience.client.roomPose ? this.experience.client.roomPose(this.room.id, presence) : Promise.resolve();
    Promise.resolve(updatePresence).then(() => {
      if (!this.room || this.room.id !== generation || request.cancelled || this.pending.get(key) !== request) return null;
      request.sent = true;
      return connection.action({type: 'grab', objectId: key});
    }).then(async result => {
      if (!result) return;
      if (!this.room || this.room.id !== generation || request.cancelled) {
        await connection.action({type: 'release', objectId: key}).catch(() => {});
        if (this.releasing.get(key)?.request === request) this.releasing.delete(key);
        return;
      }
      const pending = this.pending.get(key);
      if (pending !== request) return;
      this.pending.delete(key);
      if (!this.local.has(key) && !this.beginLocal(key, pending, result.sequence)) {
        connection.action({type: 'release', objectId: key}).catch(() => {});
      }
    }).catch(error => {
      if (this.pending.get(key) === request) this.pending.delete(key);
      if (this.releasing.get(key)?.request === request) this.releasing.delete(key);
      if (!request.cancelled && this.room && this.room.id === generation) this.message('No se pudo agarrar: ' + error.message);
    });
    return true;
  }

  beginLocal(key, request, lease) {
    const {product, controller, inputMode, direct, secondGrip} = request;
    const released = (hand, input) => input === 'squeeze' && !this.runtime.productGripInputs?.get(hand)?.down;
    if (!this.runtime.running || request.cancelled || released(controller, inputMode) ||
      secondGrip && released(secondGrip.controller, secondGrip.input)) return false;
    const manual = this.runtime.manualProducts;
    const proxy = manual.proxies.get(product.object);
    if (proxy ? !manual.accessible(proxy.parent, product) : this.runtime.products.get(product.object) !== product) return false;
    if (!this.rawPickup(product, controller, inputMode, direct, secondGrip)) return false;
    const held = this.runtime.held.get(controller);
    this.releasing.delete(key);this.local.set(key, {product:held, controller, lease, at: performance.now(), lastSent: 0, lastVisual:-Infinity, sending: false});
    return true;
  }

  releaseHeld(controller, inputMode, selectedProduct) {
    // A network lease can arrive after the physical hand has already let go.
    // Cancel the request now; its eventual acknowledgement releases the lease.
    this.pending.forEach((request, key) => {
      if (selectedProduct && selectedProduct !== request.product) return;
      const matches = (hand, input) => (!controller || controller === hand) && (!inputMode || inputMode === input);
      if (matches(request.controller, request.inputMode) || request.secondGrip && matches(request.secondGrip.controller, request.secondGrip.input)) {
        request.cancelled = true;
        this.pending.delete(key);
        if (request.sent) this.releasing.set(key, {request, at:performance.now()});
      }
    });
    return this.rawReleaseHeld(controller, inputMode, selectedProduct);
  }

  release(product, force = false, container = null) {
    if (!this.room) return this.rawRelease(product, force, container);
    const key = productIdentity(product), entry = this.local.get(key);
    if (!entry) return false; // Remote hands are released by authority events.
    const pose = worldPose(product.object);
    if (!this.rawRelease(product, force, container)) return false;
    this.local.delete(key);const release={at:performance.now(),lease:entry.lease,sequence:null};this.releasing.set(key,release);
    const generation = this.room.id;
    const payload = {type: 'release', objectId: key, pose};
    const packedInto = product.packedInto;
    if (packedInto?.packing.items.has(product)) payload.containerId = productIdentity(packedInto);
    this.experience.connection.action(payload).then(result=>{if(this.room&&this.room.id===generation&&this.releasing.get(key)===release)release.sequence=result.sequence;})
      .catch(error => {release.failed=true;this.message('La liberación se recuperará con el estado del anfitrión: ' + error.message);});
    return true;
  }

  participant(userId) { const room = this.latestRoom || this.room; return room && room.participants && room.participants.find(person => person.id === userId && person.online); }

  validGrab(product, person, controller) {
    if (!product || !person || !person.pose || !visible(product.object) || product.heldBy) return false;
    product.object.updateWorldMatrix(true, false);
    const center = product.bounds.clone().applyMatrix4(product.object.matrixWorld).getCenter(new THREE.Vector3());
    const origin = new THREE.Vector3().fromArray(person.pose.position);
    if (origin.distanceTo(center) > MAX_REACH) return false;
    const world = this.runtime.ctx.collisionWorld;
    return !(world && world.rayBlocked && world.rayBlocked(origin, center, {ignore: [product.object, controller]}));
  }

  cancelRemote(key, reason) {
    const entry = this.remote.get(key);
    if (entry) { this.rawRelease(entry.product, true); this.removeRemote(key); }
    if (this.room && this.room.role === 'host') this.experience.connection.action({type: 'release', objectId: key, reason}).catch(() => {});
  }

  removeRemote(key) {
    const entry = this.remote.get(key);
    if (entry && entry.controller.parent) entry.controller.parent.remove(entry.controller);
    this.remote.delete(key);
  }

  clearContainerRim(entry, destination) {
    const carton = entry.pickedFrom, person = this.participant(entry.userId);
    if (!carton?.packing || !person?.pose || !Array.isArray(destination.position) ||
      destination.position.length !== 3 || !destination.position.every(Number.isFinite)) return;
    const goal = new THREE.Vector3().fromArray(destination.position);
    if (goal.distanceTo(new THREE.Vector3().fromArray(person.pose.position)) > MAX_HOLD_REACH) return;
    carton.object.updateWorldMatrix(true,false);
    const opening = carton.packing.inner.clone().applyMatrix4(carton.object.matrixWorld);
    const product = entry.product, position = product.object.getWorldPosition(new THREE.Vector3());
    const bounds = product.bounds.clone().applyMatrix4(product.object.matrixWorld);
    const center = bounds.getCenter(new THREE.Vector3());
    if (center.x < opening.min.x || center.x > opening.max.x || center.z < opening.min.z || center.z > opening.max.z) return;
    const finalCenter = center.clone().add(goal).sub(position);
    if (finalCenter.x >= opening.min.x && finalCenter.x <= opening.max.x && finalCenter.z >= opening.min.z && finalCenter.z <= opening.max.z) return;
    const rise = opening.max.y + .025 - bounds.min.y;
    if (rise <= 0) return;
    // A quick withdrawal can fit entirely between two network updates. Carry
    // above the rim before moving sideways, using the usual swept controller.
    const rotation = product.object.getWorldQuaternion(new THREE.Quaternion()).toArray();
    position.y += rise;
    if (this.moveRemote(entry,{position:position.toArray(),quaternion:rotation})) {
      const across = [goal.x,Math.max(goal.y, position.y),goal.z];
      this.moveRemote(entry,{position:across,quaternion:destination.quaternion});
    }
  }

  releaseRemote(entry, payload) {
    const target = payload.containerId && this.find(payload.containerId);
    const person = this.participant(entry.userId);
    let aligned = false;
    if (target?.packing && person?.pose && payload.pose?.position?.length === 3 && payload.pose.position.every(Number.isFinite)) {
      const finalPosition = new THREE.Vector3().fromArray(payload.pose.position);
      const eye = new THREE.Vector3().fromArray(person.pose.position);
      target.object.updateWorldMatrix(true, false);
      const opening = target.packing.inner.clone().applyMatrix4(target.object.matrixWorld);
      if (eye.distanceTo(finalPosition) <= MAX_HOLD_REACH && opening.distanceToPoint(finalPosition) < .45) {
        // The desktop operator can lift and align in one frame between two network poses.
        // Replay that same collision-checked approach on the authority.
        aligned = this.runtime.manualProducts.moveToContainerOpening(entry.product, target, entry.controller).ok;
      }
    }
    if (!aligned && payload.pose) {
      if (!target) this.clearContainerRim(entry, payload.pose);
      this.moveRemote(entry, payload.pose);
    }
    this.rawRelease(entry.product, true, aligned ? target : null);
  }

  moveRemote(entry, pose) {
    const person = this.participant(entry.userId);
    if (!person || !person.pose || !pose || !Array.isArray(pose.position) || pose.position.length !== 3 || pose.position.some(value => !Number.isFinite(value))) return false;
    const position = new THREE.Vector3().fromArray(pose.position), eye = new THREE.Vector3().fromArray(person.pose.position);
    if (position.distanceTo(eye) > MAX_HOLD_REACH) return false;
    // The box basis stays as grabbed. Only the controller position changes;
    // updateHeldProducts performs the same swept collision check as local XR.
    const controller = entry.controller;
    const world=this.runtime.ctx.collisionWorld,ownsFrame=world&&world.beginFrame&&world.endFrame&&!world.frameActive;
    if(ownsFrame)world.beginFrame();
    try{
    controller.quaternion.fromArray(person.pose.quaternion);
    if(Array.isArray(pose.quaternion)&&pose.quaternion.length===4&&pose.quaternion.every(Number.isFinite)){
      const rotation=new THREE.Quaternion().fromArray(pose.quaternion),length=rotation.lengthSq();
      if(length<.9||length>1.1)return false;rotation.normalize();
      if(entry.product.object.getWorldQuaternion(new THREE.Quaternion()).angleTo(rotation)>.001&&this.runtime.manualProducts.move){
        const product=entry.product,scale=product.object.getWorldScale(new THREE.Vector3()),wanted=new THREE.Matrix4().compose(position,rotation,scale),before=product.bounds.clone().applyMatrix4(product.object.matrixWorld);
        // A desktop reset lifts a fallen body before turning it. Its final
        // network pose cannot encode those intermediate steps. Reproduce the
        // same swept lift so simultaneous translation/rotation cannot trap the
        // remote bottle against the table. Walls and ceilings still obstruct it.
        const supported=world&&world.sweepBox(before,new THREE.Vector3(0,-.03,0),this.runtime.manualProducts.options(product,controller)).blocked;
        const resolved=supported?this.runtime.manualProducts.moveSupported(product,wanted,controller):this.runtime.manualProducts.move(product,wanted,controller);
        entry.product.holdMatrix=resolved.clone();position.setFromMatrixPosition(resolved);
      }
    }
    controller.position.copy(position).sub(new THREE.Vector3(0, -.025, -(entry.product.holdDistance || .35)).applyQuaternion(controller.quaternion));
    controller.updateWorldMatrix(true, false);
    this.runtime.updateHeldProducts(entry.product);
    entry.at = performance.now();
    return true;
    }finally{if(ownsFrame)world.endFrame();}
  }

  receiveVisual(value,userId,stream='legacy'){
    if(!this.room||this.room.role!=='host'||!value||value.version!==1||!Number.isSafeInteger(value.sequence)||value.sequence<0||!Number.isSafeInteger(value.lease)||value.lease<1||typeof value.objectId!=='string'||value.objectId.length>200)return false;
    const entry=this.remote.get(value.objectId),room=this.latestRoom||this.room,lock=(room.locks||[]).find(row=>row.objectId===value.objectId);
    if(!entry||entry.userId!==userId||entry.lease!==value.lease||!lock||lock.userId!==userId||!value.pose||!Array.isArray(value.pose.quaternion)||value.pose.quaternion.length!==4||!value.pose.quaternion.every(Number.isFinite))return false;
    if(entry.fastStream===stream&&entry.fastSequence>=value.sequence)return false;
    if(!this.moveRemote(entry,value.pose))return false;entry.fastStream=stream;entry.fastSequence=value.sequence;entry.fastAt=performance.now();return true;
  }

  async applyEvent(event, roomUpdate) {
    if (roomUpdate) this.latestRoom = roomUpdate;
    const payload = event && event.type === 'action' && event.payload;
    if (payload && payload.type === 'simulation' && payload.action === 'reset') { this.detach(); return true; }
    if (!payload || !['grab', 'pose-object', 'release'].includes(payload.type) || !this.room) return false;
    const key = payload.objectId;
    if (payload.type === 'release') {
      const local = this.local.get(key);
      const acquired=local||this.remote.get(key)||this.releasing.get(key);
      if(acquired&&Number.isSafeInteger(acquired.lease)&&event.sequence<acquired.lease)return true;
      if (local && (payload.ownerId === this.userId || event.userId === this.userId || this.room.hostId === event.userId)) {
        this.rawRelease(local.product, true); this.local.delete(key);
      }
      if(payload.reason&&payload.ownerId===this.userId){const pending=this.pending.get(key);if(pending)pending.cancelled=true;this.pending.delete(key);}const release=this.releasing.get(key);
      if(release)release.sequence=event.sequence;
      if(!release||!roomUpdate||!Number.isSafeInteger(roomUpdate.stateSequence))this.releasing.delete(key);
      if (payload.reason && (payload.ownerId === this.userId || event.userId === this.userId)) this.message(payload.reason);
      if (this.room.role === 'host') {
        const remote = this.remote.get(key);
        if (remote) { this.releaseRemote(remote, payload); this.removeRemote(key); }
        const product=this.find(key);if(product)product.replicationReleaseSequence=event.sequence;
      }
      return true;
    }
    if (this.room.role !== 'host') return true;
    if (payload.type === 'grab') {
      if (event.userId === this.userId) {
        const pending = this.pending.get(key);
        if (pending && !pending.cancelled && !this.local.has(key)) { this.pending.delete(key); if (!this.beginLocal(key, pending, event.sequence)) this.cancelRemote(key, 'Esta carga ya no está disponible.'); }
        return true;
      }
      if (this.remote.has(key)) return true;
      const person = this.participant(event.userId), controller = new THREE.Group(), product = this.find(key);
      controller.name = 'Mando remoto'; controller.userData.editorRuntimeHelper = true;controller.userData.sharedRemoteGrab=true;
      if (person && person.pose) { controller.position.fromArray(person.pose.position); controller.quaternion.fromArray(person.pose.quaternion); }
      if(product){product.object.updateWorldMatrix(true,false);controller.position.copy(product.object.getWorldPosition(new THREE.Vector3())).sub(new THREE.Vector3(0,-.025,-.35).applyQuaternion(controller.quaternion));}
      this.runtime.ctx.scene.add(controller);
      const proxy = product && this.runtime.manualProducts.proxies.get(product.object);
      const pickedFrom = product?.packedInto;
      if (!this.validGrab(product, person, controller) || proxy && !this.runtime.manualProducts.accessible(proxy.parent, product) || !this.rawPickup(product, controller)) {
        controller.parent.remove(controller); this.cancelRemote(key, 'La carga está ocupada, fuera de alcance o detrás de un obstáculo.'); return true;
      }
      this.runtime.productFeedback.remove(product.object);
      this.remote.set(key, {product:this.runtime.held.get(controller), pickedFrom, controller, userId: event.userId, lease:event.sequence, at: performance.now()});
    } else {
      const entry = this.remote.get(key);
      if (entry && entry.userId === event.userId && !(entry.fastAt!==undefined&&performance.now()-entry.fastAt<200) && !this.moveRemote(entry, payload.pose)) this.cancelRemote(key, 'La carga debe permanecer cerca del usuario y en una posición válida.');
    }
    return true;
  }

  receiveRoom(room) {
    this.latestRoom = room;
    const locks = new Map((room.locks || []).map(lock => [lock.objectId, lock]));
    const now = performance.now();
    this.releasing.forEach((entry,key)=>{if(Number.isSafeInteger(entry.sequence)&&Number.isSafeInteger(room.stateSequence)&&room.stateSequence>=entry.sequence||now-entry.at>5000){this.releasing.delete(key);}});
    this.local.forEach((entry, key) => {
      const lock = locks.get(key);
      if (now - entry.at > GRACE_MS && (!lock || lock.userId !== this.userId)) {
        this.rawRelease(entry.product, true); this.local.delete(key); this.message('Se liberó una reserva vencida; recuperando el estado de la sala.');
      }
    });
    this.remote.forEach((entry, key) => {
      const lock = locks.get(key), person = this.participant(entry.userId);
      if (now - entry.at > GRACE_MS && (!lock || lock.userId !== entry.userId || !person)) {
        this.rawRelease(entry.product, true); this.removeRemote(key);
      }
    });
  }

  tick() {
    if (!this.room) return;
    if ((this.room.role !== 'host' || this.experience.editor.simulationPaused) && (this.local.size || this.remote.size)) this.runtime.updateHeldProducts();
    const now = performance.now();
    this.local.forEach((entry, key) => {
      const media=this.experience.roomMedia;
      const realtime=media&&media.status==='connected'&&(this.room.role==='host'||this.experience.roomVisuals&&this.experience.roomVisuals.supportsGrabs);
      if(realtime&&this.room.role!=='host'&&Number.isSafeInteger(entry.lease)&&entry.lease>0&&now-entry.lastVisual>=VISUAL_MS){entry.lastVisual=now;const sent=media.publish({version:1,sequence:++this.visualSequence,lease:entry.lease,objectId:key,pose:worldPose(entry.product.object)},'st.grab.v1');if(sent)sent.catch(()=>{});}
      if (entry.sending || now - entry.lastSent < (realtime?500:SEND_MS)) return;
      entry.sending = true; entry.lastSent = now;
      this.experience.connection.action({type: 'pose-object', objectId: key, pose: worldPose(entry.product.object)})
        .catch(error => { if (this.local.get(key) === entry) { this.rawRelease(entry.product, true); this.local.delete(key); this.message('Se perdió la reserva: ' + error.message); } })
        .finally(() => { entry.sending = false; });
    });
  }

  detach() {
    this.pending.forEach(request => { request.cancelled = true; });
    this.local.forEach(entry => this.rawRelease(entry.product, true));
    this.remote.forEach(entry => { this.rawRelease(entry.product, true); if (entry.controller.parent) entry.controller.parent.remove(entry.controller); });
    this.local.clear(); this.remote.clear(); this.pending.clear(); this.releasing.clear();
    this.latestRoom = null;
  }

  dispose() {
    this.detach();
    if (this.runtime.pickupProduct === this.pickupWrapper) this.runtime.pickupProduct = this.originalPickup;
    if (this.runtime.releaseProduct === this.releaseWrapper) this.runtime.releaseProduct = this.originalRelease;
    if (this.runtime.releaseHeldProducts === this.releaseHeldWrapper) this.runtime.releaseHeldProducts = this.originalReleaseHeld;
  }
}
