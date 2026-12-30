import * as THREE from 'three';
import RayControl from './src/RayControl.js';
import XRLocomotion from './src/XRLocomotion.js';
import Teleport from './src/Teleport.js';
import {TouchSticks, touchRadians} from './src/TouchSticks.mjs';
import {createXRGrip, updateXRGrip, disposeXRGrip} from './src/XRGripTracking.js';
import originalNavigation from './src/OriginalNavigationAssets.cjs';

const UP = new THREE.Vector3(0, 1, 0), WALK_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const FLIGHT_KEYS = new Set(['KeyQ', 'KeyE', 'ControlLeft', 'ControlRight']);
const RUN_KEYS = new Set(['ShiftLeft', 'ShiftRight']);
const clamp = value => Math.max(-1, Math.min(1, value));

export default class BrowserInput {
  constructor(ctx, canvas, options = {}) {
    this.ctx = ctx; this.canvas = canvas; this.options = options; this.listeners = []; this.keys = new Set(); this.axes = {x: 0, y: 0, z: 0}; this.pointers = new Map(); this.flightPointers = new Map(); this.flightBoost = false; this.controllers = [];
    this.euler = new THREE.Euler(0, 0, 0, 'YXZ'); this.forward = new THREE.Vector3(); this.right = new THREE.Vector3(); this.from = new THREE.Vector3(); this.to = new THREE.Vector3(); this.flightDirection = new THREE.Vector3();
    this.navigationAssets=originalNavigation.create(THREE);this.texture=this.navigationAssets.texture;
    ctx.assets = {teleport_model: {scene: this.navigationAssets.model}, beam_tex: this.texture};
    ctx.shaders = {basic_vert: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}', beam_frag: originalNavigation.fragmentShader};
    this.ray = ctx.raycontrol = new RayControl(ctx, 'right'); this.ray.setLineStyle('advanced');
    this.teleport = ctx.teleport = new Teleport(ctx); this.teleport.installRayState();
    this.desktop = new THREE.Group(); this.desktop.userData.isDesktop = true; this.desktop.userData.grabbing = null;
    this.desktop.position.set(.2, -.2, -.45); this.desktop.boundingBox = new THREE.Box3();
    const aim = new THREE.Group(); aim.name = 'raycasterContext'; aim.position.copy(this.desktop.position).negate(); aim.visible = false;
    this.desktop.add(aim); ctx.camera.add(this.desktop); ctx.desktopController = this.desktop;
    ctx.desktopControllerData = this.ray.addController(this.desktop, {handedness: 'right'}, aim);
    this.document = canvas.ownerDocument || document;
    const input = this;
    ctx.desktopLook = {get isLocked() {return input.document.pointerLockElement === canvas;}, lock: () => this.lockLook(), unlock: () => this.unlockLook(), reset: () => this.clearPointerPress()};
    this.locomotion = new XRLocomotion(ctx); ctx.xrLocomotion = this.locomotion;
    for (let index = 0; index < 2; index++) {
      const controller = ctx.renderer.xr.getController(index), grip = createXRGrip(ctx.renderer, controller, index);
      controller.boundingBox = new THREE.Box3(); controller.userData.grabbing = null;
      ctx.cameraRig.add(controller); ctx.cameraRig.add(grip); this.controllers.push(controller);
      this.listen(controller, 'connected', event => {const data = this.ray.addController(controller, event.data); data.grip = grip;});
      this.listen(controller, 'disconnected', () => {this.ray.removeController(controller); updateXRGrip(ctx.renderer, controller, null, null);});
      let toolPress=false;
      this.listen(controller, 'selectstart', () => {toolPress=!!this.options.consumeSelect?.(controller);if(!toolPress)this.ray.onSelectStart({target:controller});});
      this.listen(controller, 'selectend', () => {if(!toolPress)this.ray.onSelectEnd({target:controller});toolPress=false;});
    }
    ctx.controllers = this.controllers;
    this.listen(window, 'keydown', event => {
      const flight = this.syncFlightMode(), target = event.target;
      // Sketch opts its non-text controls into walking. Native slider arrows
      // and all keystrokes in notes or other form fields remain local.
      const walkFromControl = target?.dataset?.walkKeys === 'true' && !event.code?.startsWith('Arrow');
      if (this.ctx.vrMode || this.ctx.drivingVehicle || !this.walkAllowed() || event.metaKey || event.altKey ||
          target && ((!walkFromControl && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) || target.isContentEditable) ||
          event.ctrlKey && !flight) return;
      if (this.isMovementKey(event.code, flight)) {event.preventDefault(); this.keys.add(event.code); this.flightBoost = flight && !!event.ctrlKey;}
    });
    this.listen(window, 'keyup', event => {this.keys.delete(event.code); if (!event.ctrlKey || event.code === 'ControlLeft' || event.code === 'ControlRight') this.flightBoost = false;}); this.listen(window, 'blur', () => this.reset());
    this.listen(document, 'visibilitychange', () => {if (document.hidden) this.reset();});
    this.listen(canvas, 'contextmenu', event => event.preventDefault());
    this.listen(canvas, 'pointerdown', event => {
      const mouse = !event.pointerType || event.pointerType === 'mouse';
      // A menu or iframe can swallow the release. A new mouse press supersedes it.
      if (mouse && event.button === 0 && this.lockPress?.id === event.pointerId) this.clearPointerPress();
      // The lens needs the real press duration, including while the ray moves.
      const continuous = !ctx.desktopControllerData.active && this.usePointer == null && this.holdTarget();
      if (!ctx.workshopToolActive && !ctx.drivingVehicle && this.sticks.canvasDown(canvas, event, continuous)) return;
      if(event.button===0&&this.options.consumeSelect?.(null,event)){event.preventDefault();return;}
      if (!this.lookAllowed() || event.button !== 0 || this.lockPress || this.drag || this.usePointer != null) return;
      const hold = !!ctx.workshopToolActive || continuous;
      const locked = ctx.desktopLook.isLocked;
      // A deliberate click on the reticle works before capture and after Esc.
      // Clicking elsewhere still takes control without operating equipment.
      const target = mouse && !locked && this.reticleTarget(event);
      if (mouse && this.options.desktopPointerLock && !this.pointerLockUnavailable && !target) {
        this.lockPress = {id: event.pointerId, select: locked, hold: locked && hold};
        if (locked && hold) this.beginSelect(continuous);
        if (!locked) this.lockLook();
        return;
      }
      this.drag = {id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, touch: event.pointerType === 'touch', hold, target}; canvas.setPointerCapture(event.pointerId);
      if (hold) this.beginSelect(continuous, target);
    });
    this.listen(canvas, 'pointermove', event => {
      if (ctx.desktopLook.isLocked) return;
      if (!this.drag || this.drag.id !== event.pointerId) return;
      if (!(event.buttons & 1)) {this.clearDrag(); return;}
      const x = event.clientX - this.drag.x, y = event.clientY - this.drag.y; this.drag.distance += Math.hypot(x, y); this.drag.x = event.clientX; this.drag.y = event.clientY;
      this.look(x, y, this.drag.touch ? touchRadians(window) : undefined);
    });
    this.listen(this.document, 'pointermove', event => {if (ctx.desktopLook.isLocked && this.lookAllowed()) this.look(event.movementX, event.movementY);});
    this.listen(canvas, 'pointerup', event => {
      const press = this.lockPress || this.drag;
      if (!press || press.id !== event.pointerId || event.button !== 0) return;
      this.lockPress = null; this.drag = null;
      if (press.hold) this.ray.onSelectEnd({target: this.desktop});
      else if (this.lookAllowed() && (press.select && ctx.desktopLook.isLocked || press.distance < 8)) this.select(true, press.target);
    });
    this.listen(canvas, 'pointercancel', event => {
      if (this.drag?.id === event.pointerId || this.lockPress?.id === event.pointerId) this.clearPointerPress();
    });
    this.listen(canvas, 'lostpointercapture', event => {if (this.drag && this.drag.id === event.pointerId) this.clearDrag();});
    this.listen(window, 'pointerup', event => {
      if (this.drag?.id === event.pointerId || this.lockPress?.id === event.pointerId) this.clearPointerPress();
    });
    this.listen(window, 'pointerup', event => this.releaseFlightPointer(event.pointerId));
    this.listen(window, 'pointercancel', event => this.releaseFlightPointer(event.pointerId));
    this.listen(this.document, 'pointerlockchange', () => {if (!ctx.desktopLook.isLocked) this.clearPointerPress();});
    this.listen(this.document, 'pointerlockerror', () => this.disablePointerLock());
    this.buildTouch();
  }
  listen(target, name, handler, options) {target.addEventListener(name, handler, options); this.listeners.push(() => target.removeEventListener(name, handler, options));}
  clearDrag() {
    const drag = this.drag; this.drag = null;
    if (drag && drag.hold) this.ray.cancelSelect(this.ctx.desktopControllerData);
    if (drag && this.canvas.hasPointerCapture && this.canvas.hasPointerCapture(drag.id)) this.canvas.releasePointerCapture(drag.id);
  }
  clearPointerPress() {
    this.clearDrag();
    const press = this.lockPress; this.lockPress = null;
    if (press && press.hold) this.ray.cancelSelect(this.ctx.desktopControllerData);
  }
  lookAllowed() {return !this.disposed && !this.ctx.vrMode && !this.ctx.vehicleCabPointerActive && !this.ctx.publicDialogOpen && !this.ctx.studioMenuOpen && !(this.ctx.voicePanelOpen || this.ctx.assistantPanelOpen || this.ctx.externalDevicePanelOpen);}
  disablePointerLock() {
    // A late rejection must not cancel a new, independent reticle drag.
    if (this.ctx.desktopLook.isLocked) return;
    this.pointerLockUnavailable = true;
    if (this.lockPress) this.clearPointerPress();
  }
  lockLook() {
    if (!this.lookAllowed() || this.pointerLockUnavailable || this.canvas.isConnected === false) return;
    if (typeof this.canvas.requestPointerLock !== 'function') {this.disablePointerLock(); return;}
    this.clearDrag();
    try {const request = this.canvas.requestPointerLock(); if (request && request.catch) request.catch(() => this.disablePointerLock());}
    catch (_) {this.disablePointerLock();}
  }
  unlockLook() {
    this.clearPointerPress();
    if (this.document.pointerLockElement === this.canvas && this.document.exitPointerLock) this.document.exitPointerLock();
  }
  look(x, y, sensitivity = .003) {
    if (this.ctx.vrMode || !Number.isFinite(x) || !Number.isFinite(y)) return;
    this.euler.setFromQuaternion(this.ctx.camera.quaternion, 'YXZ'); this.euler.y -= x * sensitivity; this.euler.x = Math.max(-1.45, Math.min(1.45, this.euler.x - y * sensitivity));
    this.ctx.camera.quaternion.setFromEuler(this.euler);
  }
  reticleTarget(event) {
    const hit = this.ctx.desktopControllerData.currentIntersection;
    if (!this.options.centerClick || !hit || this.ctx.workshopToolActive || this.ctx.drivingVehicle) return null;
    const rect = this.canvas.getBoundingClientRect();
    const dx = event.clientX - (rect.left ?? rect.x) - rect.width / 2;
    const dy = event.clientY - (rect.top ?? rect.y) - rect.height / 2;
    return rect.width && rect.height && Math.hypot(dx, dy) <= 16 ? hit : null;
  }
  holdTarget() {
    const data = this.ctx.desktopControllerData;
    return !!data.currentIntersection?.state.holdSelect || !!data.hoverEntries?.some(entry => entry.state.holdSelect);
  }
  beginSelect(requireHoldTarget = false, target = null) {
    if (this.ctx.vrMode || (this.ctx.voicePanelOpen || this.ctx.assistantPanelOpen || this.ctx.externalDevicePanelOpen) || this.options.canInteract && !this.options.canInteract()) return false;
    this.ctx.scene.updateMatrixWorld(true); this.ray.execute(this.ctx, 0, 0);
    // Recheck after the ray update so a stale hover cannot press a different control.
    const current = this.ctx.desktopControllerData.currentIntersection;
    if (target && (!current || target.state !== current.state || target.intersection.object !== current.intersection.object)) return false;
    if (requireHoldTarget && !this.holdTarget()) return false;
    this.ray.onSelectStart({target: this.desktop}); return true;
  }
  select(toolCheckedOnPress = false, target = null) {
    if (!toolCheckedOnPress && this.options.consumeSelect?.(null)) return;
    if (this.beginSelect(false, target)) this.ray.onSelectEnd({target:this.desktop});
  }
  buildTouch() {
    const root = document.createElement('nav'); root.className = 'xr-browser-touch'; root.setAttribute('aria-label', 'Controles táctiles'); this.touch = root;
    const pad = (type, title) => {
      const stick = this.document.createElement('div');
      stick.className = 'touch-pad touch-' + type;
      stick.setAttribute('role', 'group');
      stick.setAttribute('aria-label', title);
      const knob = this.document.createElement('span');
      knob.className = 'touch-knob';
      knob.setAttribute('aria-hidden', 'true');
      stick.appendChild(knob);
      const label = this.document.createElement('span');
      label.className = 'touch-pad-label';
      label.textContent = title;
      stick.appendChild(label);
      root.appendChild(stick);
      return {stick, label};
    };
    const move = pad('move', 'Caminar'), look = pad('look', 'Mirar');
    this.movePad = move.stick;
    this.moveLabel = move.label;
    this.sticks = new TouchSticks({
      view: window, canvas: this.canvas, move: move.stick, look: look.stick,
      listen: this.listen.bind(this), pointers: this.pointers,
      allowed: () => this.walkAllowed() && this.lookAllowed() && !this.ctx.drivingVehicle && !this.document.hidden,
      canRun: () => !this.ctx.desktopFlight,
      onMove: (x, y, run) => {
        this.axes.x = x; this.axes.y = y;
        if (this.running !== run) { this.running = run; this.updateMoveLabel(); }
      },
      onLook: (x, y) => this.look(x, y, touchRadians(window)),
      onTap: event => { if (!this.ctx.desktopControllerData.active && this.usePointer == null && !this.options.consumeSelect?.(null, event)) this.select(true); }
    });
    for (const type of ['resize', 'orientationchange', 'pagehide']) this.listen(window, type, () => {
      if (this.flightPointers.size || this.usePointer != null || this.drag?.touch) this.reset();
    });
    const vertical = this.document.createElement('div'); vertical.className = 'touch-flight'; vertical.setAttribute('role', 'group'); vertical.setAttribute('aria-label', 'Altura del dron'); vertical.hidden = !this.flightAllowed(); this.flightTouch = vertical;
    for (const axis of ['up', 'down']) {
      const button = this.document.createElement('button'); button.type = 'button'; button.className = 'touch-flight-' + axis; button.setAttribute('data-flight-axis', axis); button.textContent = axis === 'up' ? '↑ Subir' : '↓ Bajar'; button.setAttribute('aria-label', axis === 'up' ? 'Subir dron, mantener pulsado' : 'Bajar dron, mantener pulsado'); button.title = axis === 'up' ? 'Mantener pulsado · Q' : 'Mantener pulsado · E'; vertical.appendChild(button);
      const direction = axis === 'up' ? 1 : -1;
      this.listen(button, 'pointerdown', event => {
        if (!this.syncFlightMode() || event.button !== undefined && event.button !== 0) return;
        event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); this.flightPointers.set(event.pointerId, {direction, button}); this.updateFlightAxis();
        if (button.setPointerCapture) {try {button.setPointerCapture(event.pointerId);} catch (_) {}}
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.listen(button, type, event => this.releaseFlightPointer(event.pointerId));
      this.listen(button, 'keydown', event => {if ((event.key === ' ' || event.key === 'Enter') && this.syncFlightMode()) {event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); this.flightPointers.set('key-' + axis, {direction, button}); this.updateFlightAxis();}});
      this.listen(button, 'keyup', event => {if (event.key === ' ' || event.key === 'Enter') {event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); this.releaseFlightPointer('key-' + axis);}});
      this.listen(button, 'blur', () => this.releaseFlightPointer('key-' + axis));
    }
    root.appendChild(vertical); this.flightActive = this.flightAllowed();
    const use = this.useButton = this.document.createElement('button');
    use.textContent = 'Usar'; use.type = 'button'; use.className = 'touch-use';
    use.setAttribute('aria-label', 'Usar el objeto al que apuntas');
    this.listen(use, 'pointerdown', event => {
      if (event.button !== 0 || this.usePointer != null || this.drag?.hold || !this.walkAllowed() || !this.lookAllowed()) return;
      event.preventDefault();
      if (this.options.consumeSelect?.(null, event)) return;
      this.usePointer = event.pointerId;
      if (!this.beginSelect() || this.usePointer !== event.pointerId) {this.usePointer = null;return;}
      use.setAttribute('data-active', 'true');
      try { use.setPointerCapture?.(event.pointerId); } catch (_) { /* Global release below. */ }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      const end = event => {
        if (this.usePointer === event.pointerId) this.endUse(type !== 'pointerup' || !this.lookAllowed() || !this.walkAllowed());
      };
      this.listen(use, type, end);
      if (type !== 'lostpointercapture') this.listen(window, type, end);
    }
    this.listen(use, 'click', event => {
      if (!event.detail && this.lookAllowed() && this.walkAllowed()) this.select();
    });
    root.appendChild(use);
    this.document.body.appendChild(root);
  }
  endUse(cancelled) {
    const id = this.usePointer;
    if (id == null) return;
    this.usePointer = null;
    this.useButton.setAttribute('data-active', 'false');
    try { this.useButton.releasePointerCapture?.(id); } catch (_) { /* Already released. */ }
    if (cancelled) this.ray.cancelSelect(this.ctx.desktopControllerData);
    else this.ray.onSelectEnd({target:this.desktop});
  }
  updateMoveLabel() {
    const label = this.flightActive ? 'Volar' : this.running ? 'Correr' : 'Caminar';
    this.moveLabel.textContent = label;
    this.movePad.setAttribute('aria-label', label);
  }
  isMovementKey(code, flight = this.flightAllowed()) {return WALK_KEYS.has(code) || (flight ? FLIGHT_KEYS : RUN_KEYS).has(code);}
  flightAllowed() {return !this.disposed && !!this.ctx.desktopFlight && !this.ctx.vrMode && !this.ctx.drivingVehicle && this.walkAllowed();}
  syncFlightMode() {
    const active = this.flightAllowed(); if (active !== this.flightActive) {this.flightActive = active; this.reset();}
    if (this.flightTouch) this.flightTouch.hidden = !active;
    if (this.labelFlight !== active) { this.labelFlight = active; this.updateMoveLabel(); }
    return active;
  }
  updateFlightAxis() {this.axes.z = this.flightAllowed() ? clamp(Array.from(this.flightPointers.values()).reduce((total, point) => total + point.direction, 0)) : 0;}
  releaseFlightPointer(id) {
    const point = this.flightPointers.get(id); if (!point) return; this.flightPointers.delete(id); this.updateFlightAxis();
    if (Number.isFinite(id) && point.button.hasPointerCapture && point.button.hasPointerCapture(id)) {try {point.button.releasePointerCapture(id);} catch (_) {}}
  }
  reset() {
    this.sticks.reset(); this.endUse(true);
    this.keys.clear(); this.axes.x = this.axes.y = this.axes.z = 0; this.flightBoost = false; for (const id of Array.from(this.flightPointers.keys())) this.releaseFlightPointer(id); this.pointers.clear(); this.clearPointerPress(); this.locomotion.reset();
    this.ray.controllers.forEach(data => this.ray.cancelSelect(data));
    if (this.options.onReset) this.options.onReset();
  }
  xrChanged(active) {
    this.reset(); this.ctx.desktopControllerData.enabled = !active;
    if (active) this.ctx.desktopLook.unlock();
    else this.controllers.forEach(controller => {updateXRGrip(this.ctx.renderer, controller, null, null); controller.visible = false;});
  }
  walkAllowed() {return !this.disposed && !this.ctx.publicDialogOpen && !this.ctx.studioMenuOpen && !(this.ctx.voicePanelOpen || this.ctx.assistantPanelOpen || this.ctx.externalDevicePanelOpen) && (!this.options.canWalk || this.options.canWalk());}
  step(delta, frame) {
    if (this.disposed) return;
    const ctx = this.ctx, session = ctx.renderer.xr.getSession();
    const flight = this.syncFlightMode();
    if ((!this.walkAllowed() || ctx.drivingVehicle || ctx.vrMode) && (this.keys.size || this.usePointer != null || this.pointers.size || this.flightPointers.size || this.axes.x || this.axes.y || this.axes.z)) this.reset();
    if (ctx.vrMode && session) {
      ctx.xrPoseSequence=this.xrPoseSequence=(this.xrPoseSequence||0)+1;
      this.controllers.forEach((controller, index) => {
        const source = session.inputSources[index], previous = this.ray.controllers.find(data => data.controller === controller);
        updateXRGrip(ctx.renderer, controller, source, frame, delta);
        if (previous && previous.inputSource === source) return;
        if (previous) controller.dispatchEvent({type: 'disconnected', data: previous.inputSource});
        if (source) controller.dispatchEvent({type: 'connected', data: source});
      });
      if(ctx.beforeXRInput)ctx.beforeXRInput(delta);
      this.locomotion.tick(delta);
    } else if (!ctx.vrMode && !ctx.drivingVehicle && this.walkAllowed()) {
      const key = code => Number(this.keys.has(code)), x = key('KeyD') + key('ArrowRight') - key('KeyA') - key('ArrowLeft') + this.axes.x,
        y = key('KeyW') + key('ArrowUp') - key('KeyS') - key('ArrowDown') + this.axes.y;
      const z = flight ? key('KeyQ') - key('KeyE') + this.axes.z : 0;
      if (flight && (x || y || z)) {
        ctx.camera.getWorldDirection(this.forward); this.forward.normalize(); this.right.crossVectors(this.forward, UP).normalize();
        this.flightDirection.copy(this.forward).multiplyScalar(clamp(y)).addScaledVector(this.right, clamp(x)); this.flightDirection.y += clamp(z); if (this.flightDirection.lengthSq() > 1) this.flightDirection.normalize();
        const seconds = Number.isFinite(delta) ? Math.min(.1, Math.max(0, delta)) : 0, speed = this.flightBoost || key('ControlLeft') || key('ControlRight') ? 9 : 3;
        ctx.camera.getWorldPosition(this.from); this.to.copy(this.from).addScaledVector(this.flightDirection, seconds * speed); this.to.y = Math.max(1.65, Math.min(30, this.to.y));
        const target = this.options.flightCollisions && ctx.collisionWorld
          ? ctx.collisionWorld.moveSphere(this.from, this.to, .18) : this.to;
        ctx.cameraRig.position.add(target.sub(this.from));
      } else if (x || y) {
        ctx.lobbyMeeting?.leave();
        ctx.camera.getWorldDirection(this.forward); this.forward.y = 0; this.forward.normalize(); this.right.crossVectors(this.forward, UP).normalize();
        const seconds = Number.isFinite(delta) ? Math.min(.1, Math.max(0, delta)) : 0, speed = this.running || key('ShiftLeft') || key('ShiftRight') ? 4 : 2;
        const stride = seconds * speed / Math.max(1, Math.hypot(clamp(x), clamp(y)));
        ctx.camera.getWorldPosition(this.from); this.to.copy(this.from).addScaledVector(this.forward, clamp(y) * stride).addScaledVector(this.right, clamp(x) * stride);
        const world = ctx.collisionWorld;
        const resolved = seconds > 0 && world ? (world.moveWalkingCapsule || world.moveCapsule).call(world, this.from, this.to, {radius: .25, height: 1.65, eyeHeight: 1.65}) : this.to;
        ctx.cameraRig.position.add(resolved.clone().sub(this.from));
      }
    }
    ctx.scene.updateMatrixWorld(true);
    this.controllers.forEach(controller => {const grip = controller.userData.gripObject, point = (grip && grip.visible ? grip : controller).getWorldPosition(new THREE.Vector3()); controller.boundingBox.setFromCenterAndSize(point, new THREE.Vector3(.10, .10, .10));});
    this.desktop.boundingBox.setFromCenterAndSize(this.desktop.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(.10, .10, .10));
    this.ray.execute(ctx, delta, this.options.time ? this.options.time() : 0);
  }
  dispose() {
    this.unlockLook(); this.disposed = true; this.reset(); this.listeners.splice(0).forEach(off => off()); this.locomotion.dispose();
    this.teleport.dispose();
    this.ray.controllers.slice().forEach(data => this.ray.removeController(data.controller));
    const geometry = new Set(), materials = new Set(); [this.desktop].forEach(root => root.traverse(node => {if (node.geometry) geometry.add(node.geometry); if (node.material) materials.add(node.material);}));
    geometry.forEach(value => value.dispose()); materials.forEach(value => value.dispose()); this.navigationAssets.dispose();
    if (typeof this.ray.dispose === 'function') this.ray.dispose();
    this.controllers.forEach(controller => {disposeXRGrip(controller); ctxRemove(controller); ctxRemove(controller.userData.gripObject);}); ctxRemove(this.desktop); this.touch.remove();
  }
}
function ctxRemove(object) {if (object && object.parent) object.parent.remove(object);}
