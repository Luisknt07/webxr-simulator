import * as THREE from 'three';
import {captureOperatorPose} from './VehicleOperatorPose.js';
import VehicleCabInteraction from './VehicleCabInteraction.js';
import VehicleDockingMonitor from './VehicleDockingMonitor.js';
import VehicleControlGuide from './VehicleControlGuide.js';
import VehicleHolographicGuide from './VehicleHolographicGuide.js';
import VehicleFrontVisibility from './VehicleFrontVisibility.js';
import VehicleLoadAssist from './VehicleLoadAssist.js';
import vehicles from '../schema/vehicles.js';
import GamepadInput from '../../../../../packages/input-devices/GamepadInput.js';
import InputDevicePanel from '../../../../../packages/input-devices/InputDevicePanel.js';

const UP = new THREE.Vector3(0, 1, 0);
const ZERO = () => ({throttle: 0, steer: 0, brake: 1, lift: 0, tilt: 0, reach: 0, sideShift: 0, turret: 0});
const DRIVE_KEYS = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyZ', 'KeyX', 'KeyJ', 'KeyL', 'KeyU', 'KeyO', 'KeyF', 'KeyG', 'KeyK', 'KeyH', 'KeyP', 'KeyV', 'KeyB', 'KeyN', 'KeyC', 'Tab']);
const MODES = ['Mástil', 'Alcance / lateral', 'Torreta'];
const VIEWS = ['Cabina', 'Seguimiento'];
const SEAT_ADJUSTMENT_WINDOW = 20;
const SEATED_HEIGHT_DROP = .30;
const SEATED_SETTLING_TIME = .5;
VehicleControlGuide.actions.forEach(action => DRIVE_KEYS.add(action.code));
const dead = value => Number.isFinite(value) && Math.abs(value) > .18 ? Math.sign(value) * Math.min(1, (Math.abs(value) - .18) / .82) : 0;
const progressive = (value, exponent) => Math.sign(value) * Math.pow(Math.abs(value), exponent);
const shown = object => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; };
const trackedPad = data => {
  const source = data.inputSource;
  return !data.desktop && data.enabled !== false && source && !source.hand &&
    (!source.targetRayMode || source.targetRayMode === 'tracked-pointer') &&
    ['left', 'right'].includes(source.handedness) && source.gamepad?.mapping === 'xr-standard';
};
const trackedPose = data => shown(data.controller) && !(data.inputSource.gripSpace && data.grip && !shown(data.grip));

/** Input/camera adapter only: load custody and vehicle motion belong to the
 * deterministic runtime. Headset tracking is never overwritten. */
export default class VehicleDriving {
  constructor(ctx, simulation, options = {}) {
    this.ctx = ctx; this.simulation = simulation; this.options = options; this.keys = new Set(); this.blockedKeys = new Set(); this.touches = new Map(); this.padState = new WeakMap();
    this.document = options.document || ctx.document || (typeof document === 'undefined' ? null : document);
    this.window = options.window || this.document && this.document.defaultView || (typeof window === 'undefined' ? null : window);
    this.externalCommands = []; this.externalWasReady = false; this.externalStopLatch = false; this.externalPollActive = false; this.externalFocused = true;
    let inputStorage = options.inputStorage; if (inputStorage === undefined) try { inputStorage = this.window && this.window.localStorage; } catch (_) {}
    const InputClass = options.inputDeviceClass === false ? null : options.inputDeviceClass || GamepadInput;
    this.externalInput = InputClass ? new InputClass({navigator: options.navigator || this.window && this.window.navigator || {}, storage: inputStorage, onCommand: action => {if(this.externalPollActive && this.externalCommands.length < 8)this.externalCommands.push(action);}}) : null;
    this.mode = 0; this.viewIndex = 0; this.chase = false; this.listeners = []; this.position = new THREE.Vector3(); this.rotation = new THREE.Quaternion();
    this.finePosition = new THREE.Vector3(); this.fineTarget = new THREE.Vector3(); this.fineControlActive = false;
    this.heldButtons = new Map();
    this.controlGuide = new VehicleControlGuide(); this.operatorIntent = 'auto'; this.xrControlMode = 'cab'; this.xrDriveDirection=1;this.worldPage = 'cab';
    if (this.window) {
      this.listen(this.window, 'keydown', event => this.key(event, true), true); this.listen(this.window, 'keyup', event => this.key(event, false), true);
      this.listen(this.window, 'blur', () => {this.externalFocused = false; this.resetInput();});
      this.listen(this.window, 'focus', () => {this.externalFocused = true; this.resetInput();});
      this.listen(this.window, 'resize', () => {
        if (this.heldButtons.size) this.resetInput();
        if (this.hud) { this.applyControlSections(); this.hudUpdated = -Infinity; }
      });
      for (const type of ['pointerup','pointercancel']) this.listen(this.window, type, event => this.releaseButton(event.pointerId), true);
      this.listen(this.window, 'pagehide', () => this.resetInput());
    }
    if (this.document) {
      this.listen(this.document, 'visibilitychange', () => this.resetInput());
      this.listen(this.document, 'pointerlockchange', () => { if (this.id && !this.ctx.vrMode) { this.resetInput(); this.updateHUD(); } });
    }
    this.cab = new VehicleCabInteraction(this);
    this.docking = new VehicleDockingMonitor(this);
    this.holographicGuide = new VehicleHolographicGuide(this);
    this.frontVisibility = new VehicleFrontVisibility(this);
    this.loadAssist=new VehicleLoadAssist(this);
    ctx.vehicleDriving = this;
  }
  listen(target, type, callback, options) { if (!target || !target.addEventListener) return; target.addEventListener(type, callback, options); this.listeners.push(() => target.removeEventListener(type, callback, options)); }
  notify(message) { if (this.options.notify) this.options.notify(message); else if (this.ctx.editor && this.ctx.editor.toast) this.ctx.editor.toast(message); }
  authority() { const room = this.ctx.studio && this.ctx.studio.room; return !room || room.role === 'host'; }
  record() { return this.id && this.simulation.records.get(this.id); }
  warehouseTerminal() {
    return this.ctx.editor?.practiceController?.warehouse || this.ctx.editor?.demoWarehouse || this.ctx.demo?.warehouse;
  }
  blocked() {
    const ctx = this.ctx, editor = ctx.editor, studio = ctx.studio;
    const xr = ctx.renderer && ctx.renderer.xr, session = xr && xr.getSession && xr.getSession();
    return !this.authority() || !this.simulation.running || this.warehouseTerminal()?.blocksVehicleInput() || editor && (editor.active || editor.loadingProject || editor.busy || editor.simulationPaused) ||
      ctx.studioMenuOpen || (ctx.voicePanelOpen || ctx.assistantPanelOpen || ctx.externalDevicePanelOpen || ctx.vehiclePreparationOpen || ctx.practiceReadingPanelOpen) || ctx.publicDialogOpen || ctx.roomTransition || ctx.xrEntryPending || ctx.xrExitPending || this.document && this.document.hidden ||
      studio && studio.drawer && !studio.drawer.hidden || ctx.vrMode && (!session || session.visibilityState && session.visibilityState !== 'visible' || ctx.raycontrol && ctx.raycontrol.enabled === false);
  }
  panelSelectable(controller) {
    const pointer = controller?.userData?.xrDirectTouch ? controller.controller : controller;
    const hand = this.cab.hands.get(pointer);
    if (pointer?.userData?.xrRaySuppressed || hand?.control || hand && this.cab.owns(hand.source)) return false;
    if (hand) return !!this.cab.pose(hand);
    // Before the first cab sample, protect a hand that is already at a control.
    const data = this.ctx.raycontrol?.controllers?.find(value => value.controller === pointer);
    if (!data) return true;
    const pose = data.grip && shown(data.grip) ? data.grip : data.controller;
    if (!pose || !shown(pose)) return false;
    const point = pose.getWorldPosition(new THREE.Vector3());
    return !this.cab.controls.some(control => {
      this.cab.frame(control);
      return this.cab.distance(control, point) <= Math.max(.16, control.descriptor.grabDistance || .105);
    });
  }
  placeCabPanel(plane, position) {
    plane.position.fromArray(position);
    plane.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), plane.position, UP));
  }
  cabPanelLayout() {
    const rig = this.visualRoot && this.visualRoot.userData.vehicleRig, cab = rig && rig.cabDimensions;
    if(rig&&this.cabLayoutRig===rig)return this.cabLayout;
    // Look past the side of the actual front pillar, with room for half the
    // widest menu. This keeps the forward road and the physical controls free
    // instead of putting a taller floating dashboard through the roof bars.
    let pillarAngle = cab ? Math.atan2(cab.x, cab.z - rig.driverSeat.position.z) : Math.atan2(.5, .78);
    // The reference cab has raked posts: its nominal floor dimensions do not
    // describe their angle at eye height. Measure the real structural meshes
    // once per mounted rig so opaque posts cannot hide either screen's edge.
    if(rig&&rig.driverSeat){
      rig.driverSeat.updateWorldMatrix(true,false);const inverse=new THREE.Matrix4().getInverse(rig.driverSeat.matrixWorld);
      for(const post of rig.cabPosts||[]){
        if(post.end<=0||!post.object||!post.object.geometry)continue;
        const object=post.object,geometry=object.geometry;object.updateWorldMatrix(true,false);if(!geometry.boundingBox)geometry.computeBoundingBox();const box=geometry.boundingBox;if(!box)continue;
        for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
          const point=new THREE.Vector3(x,y,z).applyMatrix4(object.matrixWorld).applyMatrix4(inverse);
          if(point.z>.01)pillarAngle=Math.max(pillarAngle,Math.atan2(Math.abs(point.x),point.z));
        }
      }
    }
    const angle = Math.min(70 * Math.PI / 180, pillarAngle + 24 * Math.PI / 180), radius = 1.25;
    const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
    this.cabLayoutRig=rig;this.cabLayout={controls: [-x, .20, z], alignment: [-x, -.34, z], front: {position: [x, .08, z], width: .68, height: .3825}, mirror: {position: [x, .405, z], width: .36, height: .2025}};return this.cabLayout;
  }
  nearest() {
    if (!this.ctx.camera || !this.simulation.running) return null;
    const point = this.ctx.camera.getWorldPosition(new THREE.Vector3()); let best = null, distance = 5;
    this.simulation.records.forEach(record => { if (!record.components.vehicle || !shown(record.object)) return; const next = record.object.getWorldPosition(new THREE.Vector3()).distanceTo(point); if (next < distance) { best = record; distance = next; } }); return best;
  }
  visual(record) { let found; record.object.traverse(node => { if (node.userData.vehicleRig) found = node; }); return found; }
  prepareCab(record){
    if(!this.options.keepCabWarm||this.id||!record)return false;
    const visual=this.visual(record);if(!visual||this.cab.root===visual)return false;
    this.docking.unmount();this.removeWorldPanel();this.cab.mount(visual);this.cab.reset();this.buildHUD();
    const seat=this.seat,root=this.visualRoot;this.seat=visual.userData.vehicleRig.driverSeat;this.visualRoot=visual;
    try{this.buildWorldPanel(record);this.docking.mount();const model=this.docking.facilityLayout.update(record);this.docking.paintLayout(model);this.docking.texture.needsUpdate=true;this.docking.suspend();}
    finally{this.seat=seat;this.visualRoot=root;if(this.worldPanel)this.worldPanel.plane.visible=false;}
    // Compile camera/material variants during the loading screen, before an
    // immersive frame can be held up by the first new direction or monitor.
    if(!this.ctx.vrMode&&this.ctx.renderer&&this.ctx.renderer.compile){this.ctx.renderer.compile(this.ctx.scene,this.ctx.camera);if(this.options.facilityView){this.options.facilityView.sync(this.ctx.scene,true);this.ctx.renderer.compile(this.options.facilityView.scene,this.docking.forkCamera.camera);this.docking.forkCamera.warmFacility();}}
    return true;
  }
  mount(id) {
    if (this.id) return this.id === id;
    if (!this.authority()) { this.notify('En una sala compartida, la conducción la controla el anfitrión.'); return false; }
    const record = this.simulation.records.get(id); if (!record || !record.components.vehicle || !shown(record.object) || this.blocked()) return false;
    if (record.components.vehicle.towedBy) { this.notify('Desengancha el remolque antes de operarlo de forma independiente.'); return false; }
    if (this.simulation.held.size) { this.notify('Deposita la carga de tus manos antes de conducir.'); return false; }
    if (Math.abs(record.components.vehicle.actualSpeed || 0) > .15) { this.notify('Detén el vehículo antes de subir.'); return false; }
    const visual = this.visual(record), rig = visual && visual.userData.vehicleRig, seat = rig && rig.driverSeat;
    if (!seat || !this.ctx.cameraRig) { this.notify('Este vehículo no dispone de puesto de conducción.'); return false; }
    const cameraRig = this.ctx.cameraRig, camera = this.ctx.camera;
    cameraRig.updateWorldMatrix(true, true); seat.updateWorldMatrix(true, false);
    this.saved = {rigPosition: cameraRig.position.clone(), rigQuaternion: cameraRig.quaternion.clone(), cameraPosition: camera.position.clone(), cameraQuaternion: camera.quaternion.clone(), flight: this.ctx.desktopFlight};
    this.id = id; this.seat = seat; this.visualRoot = visual; this.cabLayoutRig = this.cabLayout = null; this.roomId = this.simulation.roomId; this.ctx.drivingVehicle = id; this.ctx.operatorVehicle=this; this.ctx.desktopFlight = false; this.mode = 0;
    record.components.vehicle.driving = true; this.viewIndex = 0; this.chase = false; this.docking.visible = true; this.docking.page = 'alignment';
    this.operatorIntent = 'auto'; this.guidedEntry = null; this.guideUpdated = -Infinity; this.hudUpdated = -Infinity; this.xrControlMode = 'cab'; this.xrDriveDirection=1;this.worldPage = 'cab';
    this.gearNotice = null;
    if (this.worldPanel) { this.worldPanel.hovers.clear(); this.worldPanel.pressFeedback = null; }
    const vehicleRotation = record.object.getWorldQuaternion(new THREE.Quaternion());
    this.mountHead = new THREE.Vector3(); this.yawOffset = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI);
    this.seatAdjustment = null;
    if (this.ctx.vrMode) {
      const tracked = this.ctx.renderer.xr.getCamera(camera), head = new THREE.Vector3().setFromMatrixPosition(tracked.matrixWorld);
      this.mountHead.copy(head).applyMatrix4(new THREE.Matrix4().getInverse(cameraRig.matrixWorld));
      const forward = new THREE.Vector3(0, 0, -1).transformDirection(tracked.matrixWorld), target = new THREE.Vector3(0, 0, 1).applyQuaternion(vehicleRotation);
      const deltaYaw = Math.atan2(target.x, target.z) - Math.atan2(forward.x, forward.z), initial = cameraRig.getWorldQuaternion(new THREE.Quaternion()).premultiply(new THREE.Quaternion().setFromAxisAngle(UP, deltaYaw));
      this.yawOffset.copy(vehicleRotation).inverse().multiply(initial);
      if (rig.seatCushion) this.seatAdjustment = {remaining: SEAT_ADJUSTMENT_WINDOW, sample: new THREE.Vector3(), steadyFor: 0, requested: false};
    } else { camera.position.set(0, 0, 0); camera.quaternion.set(0, 0, 0, 1); }
    this.resetInput(); this.releaseCursor(); this.cab.mount(visual); if(this.docking.resetAssistance)this.docking.resetAssistance(); this.holographicGuide.mount(record); this.frontVisibility.mount(visual); this.buildHUD(); this.buildWorldPanel(record); this.docking.mount(); this.follow(); this.updateHUD();
    // Desktop instructions are already in the compact guide and controls;
    // a second entry toast would cover those controls on a narrow screen.
    if(this.ctx.vrMode)this.notify(this.naturalLoads()?'Gatillo derecho para acelerar e izquierdo para frenar. Detente para cambiar con A del mando derecho o con D/R en el panel.':'Cabina RV activa: agarre lateral en volante o palancas; stick izquierdo avanza, gatillo izquierdo frena. Click del stick derecho abre los mandos; B derecho permite bajar detenido.'); return true;
  }
  releaseButton(id) {
    const button = this.heldButtons.get(id);
    if (!button) return;
    this.heldButtons.delete(id);
    this.touches.delete(id);
    if (![...this.heldButtons.values()].includes(button)) delete button.dataset.pressed;
    try {button.releasePointerCapture?.(id);} catch (_) { /* Already released. */ }
  }
  resetInput(preservePads = false) {
    for (const id of this.heldButtons.keys()) this.releaseButton(id);
    if (this.loadAssist?.pending) this.loadAssist.cancel();
    if (this.fineControlActive) this.hudUpdated = -Infinity;
    this.fineControlActive = false;
    this.keys.forEach(key => this.blockedKeys.add(key));
    this.keys.clear(); this.touches.clear();
    if (!preservePads) {
      this.padState = new WeakMap();
      if (this.externalInput && (this.externalWasReady || this.externalInput.getState().armed)) this.externalInput.reset();
      this.externalWasReady = false;
    }
    if (this.cab) this.cab.reset();
    const record = this.record();
    if (record && this.simulation.vehicleRuntime) this.simulation.vehicleRuntime.setInput(record, ZERO());
  }
  releaseCursor() {
    if (this.ctx.vrMode) return false;
    const look = this.ctx.desktopLook;
    if (look && look.unlock) look.unlock(); else if (this.document && this.document.pointerLockElement && this.document.exitPointerLock) this.document.exitPointerLock();
    return true;
  }
  toggleCursor() {
    if (this.ctx.vrMode) return false;
    this.resetInput(); const look = this.ctx.desktopLook;
    if (this.document && this.document.pointerLockElement || look && look.isLocked) this.releaseCursor(); else if (look && look.lock) look.lock();
    this.updateHUD(); return true;
  }
  state(record = this.record()) {
    if (!record) return null; const vehicle = record.components.vehicle;
    return Object.assign({}, record.variables || {}, {enabled: vehicle.enabled, operatorInterlock: vehicle.operatorInterlock, powered: vehicle.powered, running: vehicle.running, paused: vehicle.paused, emergency: vehicle.emergency,
      parkingBrake: vehicle.parkingBrake, lights: vehicle.lights, batteryPercent: vehicle.batteryPercent, actualSpeed: vehicle.actualSpeed, warning: vehicle.warning});
  }
  guidance(state) {
    if(state.enabled===false&&state.operatorInterlock)return state.operatorInterlock.instruction+' Usa «'+state.operatorInterlock.label+'».'+(this.ctx.vrMode?' Después libera el freno y utiliza los mandos de la cabina.':' P sólo alterna el freno; W avanza y S retrocede cuando el muelle esté preparado.');
    if (state.emergency) return this.ctx.vrMode ? 'Emergencia activa: pulsa Rearmar en el tablero y después Marcha.' : 'Emergencia activa: pulsa Rearmar (Shift+Y) y después Marcha (V).';
    if (state.batteryPercent <= 0) return 'Batería agotada: configura la carga antes de operar.';
    if (!state.powered) return '1. Pulsa Encender' + (this.ctx.vrMode ? '' : ' (B)') + '. Después Marcha y desactiva Freno P.';
    if (!state.running || state.paused) return '2. Pulsa Marcha' + (this.ctx.vrMode ? '' : ' (V)') + '. Después desactiva Freno P.';
    if (state.parkingBrake) return '3. Desactiva Freno P' + (this.ctx.vrMode ? '' : ' (P)') + ' para desplazarte.';
    return state.warning || (this.ctx.vrMode?'Listo para conducir. Utiliza el acelerador, el volante y las palancas de la cabina.':'Listo para conducir. Usa W/S y A/D o las flechas para avanzar, retroceder y girar. Espacio frena; Q/E elevan y bajan las horquillas. P alterna el freno de estacionamiento.');
  }
  openPracticePreparation() {
    const record=this.record(),interlock=record&&record.components.vehicle.operatorInterlock,editor=this.ctx.editor,controller=editor&&editor.practiceController;
    if(!interlock||!controller||controller.current&& !controller.current())return false;
    this.resetInput();this.releaseCursor();
    const menu=this.ctx.studio&&this.ctx.studio.immersiveMenu;
    if(this.ctx.vrMode&&menu){menu.practiceWorkflowActionId=interlock.actionId;menu.open('practice');return true;}
    if(controller.panel&&controller.panel.openWorkflowAction)return controller.panel.openWorkflowAction(interlock.actionId);
    this.notify(interlock.instruction);return false;
  }
  boardAndStart(id){if(!this.mount(id))return false;this.command('quickStart');return true;}
  triggerDrive(){return this.naturalLoads()&&this.xrControlMode==='cab';}
  changeDriveDirection(direction = -this.xrDriveDirection, controller) {
    const record = this.record(), vehicle = record?.components.vehicle;
    if (!vehicle || !this.triggerDrive()) return false;
    if (direction === this.xrDriveDirection) { this.gearNotice = null; return true; }
    const rightPads = this.ctx.vrMode ? (this.ctx.raycontrol?.controllers || []).filter(data =>
      trackedPad(data) && data.inputSource.handedness === 'right' && trackedPose(data)) : [];
    const squeezing = rightPads.some(data => {
      const trigger = data.inputSource.gamepad.buttons?.[0];
      const selecting = controller === data.controller && data.selectionCapture?.some(entry => entry.state === this.worldState?.state);
      return !selecting && trigger && (trigger.pressed || trigger.value > .06);
    });
    const physicalPedal = this.cab.controls.some(control => control.kind === 'pedal' && control.channel === 'throttle' && control.owner && Math.abs(control.value) > .05);
    if (Math.abs(vehicle.actualSpeed || 0) > .06 || squeezing || physicalPedal || !rightPads.length && Math.abs(vehicle.input.throttle || 0) > .05) {
      const message = 'Detente y suelta el acelerador para cambiar de marcha.';
      this.gearNotice = {message, until: (this.simulation.time || 0) + 3};
      this.hudUpdated = -Infinity;
      this.paintWorldPanel();
      this.notify(message);
      return false;
    }
    this.xrDriveDirection = direction;
    this.gearNotice = null;
    this.simulation.vehicleRuntime.setInput(record, ZERO());
    this.hudUpdated = -Infinity;
    this.updateHUD();
    return true;
  }
  quickStart(){
    const record=this.record(),v=record&&record.components.vehicle;if(!v||this.blocked())return false;
    if(v.emergency){this.notify('Rearma primero el pulsador de emergencia; después pulsa Arrancar y conducir.');return false;}
    if(v.enabled===false||v.config.enabled===false){this.notify(v.operatorInterlock&&v.operatorInterlock.instruction||'Este vehículo no está habilitado para conducir.');return false;}
    if(Number.isFinite(v.batteryPercent)&&v.batteryPercent<=0){this.notify('La batería está agotada.');return false;}
    if(v.powered&&v.running&&!v.paused&&!v.parkingBrake)return true;
    if(Math.abs(v.actualSpeed||0)>.06){this.notify('Detén el vehículo para prepararlo.');return false;}
    this.loadAssist.cancel();this.resetInput();
    try{
      const send=(action,value)=>{if(this.simulation.command(record.id,action,value)===false)throw Error('No se pudo preparar el vehículo.');};
      if(!v.powered)send('powerOn');if(!v.running||v.paused)send('start');
      if(!v.powered||!v.running||v.paused||v.emergency)throw Error('Revisa el estado del vehículo antes de arrancar.');
      if(v.parkingBrake)send('parkingBrake',false);
      this.machineInputBlocked=false;this.externalStopLatch=false;this.guideUpdated=this.hudUpdated=-Infinity;this.updateHUD();
      this.notify(this.ctx.vrMode&&this.naturalLoads()?'Gatillo derecho para acelerar e izquierdo para frenar. Detente para cambiar con A del mando derecho o con D/R en el panel.':this.naturalLoads()?'Listo para conducir. Introduce ambas horquillas y eleva para tomar el peso; baja hasta apoyar y retrocede para descargar.':this.ctx.vrMode?'Listo. Suelta los controles y centra el stick izquierdo para conducir.':'Listo para conducir. Usa W/S y el volante o A/D.');return true;
    }catch(error){this.resetInput();this.notify(error.message);return false;}
  }
  command(action, controller) {
    const record = this.record(); if (!record) return false;
    if(this.naturalLoads()&&['pickup','release','depositIntent'].includes(action)){this.notify('Introduce ambas horquillas y eleva para tomar; baja hasta el apoyo y retíralas para depositar.');return false;}
    if (this.blocked()) { this.notify('Cierra el menú o reanuda la simulación para usar la cabina.'); return false; }
    try {
      if (action === 'adjustSeat') return this.requestSeatAdjustment(record.components.vehicle);
      if (action === 'driveDirection') return this.changeDriveDirection();
      if (action === 'gearForward' || action === 'gearReverse') return this.changeDriveDirection(action === 'gearForward' ? 1 : -1, controller);
      if(action==='quickStart')return this.quickStart();if(action==='practicePreparation')return this.openPracticePreparation(); if (action === 'mode') { this.mode = (this.mode + 1) % MODES.length; this.updateHUD(); return true; } if (action === 'exit') return this.unmount();
      if (action === 'cursor') return this.toggleCursor();
      if (action === 'controls') { this.worldPage = this.worldPage === 'cab' ? 'controls' : 'cab'; this.resetInput(); this.paintWorldPanel(); return true; }
      if (action === 'xrControls') { this.resetInput(); this.xrControlMode = this.xrControlMode === 'cab' ? 'controllers' : 'cab'; this.hudUpdated = -Infinity; this.updateHUD(); return true; }
      if (action === 'depositIntent') { this.operatorIntent = 'deposit'; this.guideUpdated = -Infinity; this.hudUpdated = -Infinity; this.updateHUD(); return true; }
      if (action === 'forkCameraMode') { this.docking.forkCamera.toggleMode(); this.docking.update(true); return true; }
      if (action === 'forkCameraSide') { this.docking.forkCamera.switchSide(); return true; }
      if (action === 'rearView') { const result = this.docking.toggleRearView && this.docking.toggleRearView(); this.updateHUD(); return result !== false && result !== undefined; }
      if (action === 'holographicGuide') { if(this.docking.toggleHologramPreference)this.docking.toggleHologramPreference();else this.holographicGuide.setEnabled(!this.holographicGuide.enabled); this.hudUpdated = -Infinity; this.updateHUD(); return true; }
      if (action === 'guidanceNext') { const result = this.holographicGuide.nextTarget(); this.hudUpdated = -Infinity; this.updateHUD(); return result; }
      if (action === 'view') return this.cycleView();
      if (action === 'dockingHelp') { this.docking.toggle(); this.updateHUD(); return true; }
      if (action === 'forkCamera') { this.docking.toggleCamera(); this.updateHUD(); return true; }
      if (['stop', 'powerOff', 'emergency', 'parkingBrake'].includes(action)) {this.loadAssist.cancel();this.resetInput();}
      const result = this.loadAssist.enabled()&&['pickup','release'].includes(action)?this.loadAssist[action]():this.simulation.command(record.id, action);
      if(action==='horn'&&result!==false)this.cab.hornUntil=(this.simulation.time||0)+.28;
      if (result !== false && action === 'pickup' && record.components.vehicle.entry) this.operatorIntent = 'transport';
      if (result !== false && action === 'release' && !record.components.vehicle.entry) this.operatorIntent = 'auto';
      if (['pickup', 'release', 'powerOn', 'start', 'stop', 'powerOff', 'emergency', 'resetEmergency', 'parkingBrake'].includes(action)) this.holographicGuide.update(true);
      this.guideUpdated = this.hudUpdated = -Infinity; this.updateHUD();
      if (['powerOn', 'start', 'stop', 'powerOff', 'emergency', 'resetEmergency', 'parkingBrake'].includes(action)) this.notify(this.guidance(this.state(record)));
      else if (result === false && record.components.vehicle.warning) this.notify(record.components.vehicle.warning);
      return result; }
    catch (error) { this.notify(error.message); return false; }
  }
  key(event, down) {
    const target = event.target || {}, typing = target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '');
    if (!down) { this.blockedKeys.delete(event.code); this.keys.delete(event.code); }
    // A modal takes precedence even when the tablet is visible behind it.
    if (this.ctx.externalDevicePanelOpen || this.ctx.publicDialogOpen || this.ctx.vehiclePreparationOpen || this.ctx.practiceReadingPanelOpen) { this.resetInput(); return; }
    const warehouse=this.warehouseTerminal();
    // The cab listens on window capture, before the controls of the tablet.
    // Leave native button, list and select keys intact while it owns focus.
    if(warehouse?.opened&&(warehouse.ownsDesktopFocus(target)||event.code==='Tab'&&warehouse.sceneHasDesktopFocus(target)))return;
    if (!this.id) { if (down && event.code === 'KeyF' && !event.repeat && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && !typing && !(this.ctx.editor && this.ctx.editor.active)) { const record = this.nearest(); if (record) { event.preventDefault(); if(this.options.quickStartOnEntry)this.boardAndStart(record.id);else this.mount(record.id); } } return; }
    const tabNavigation = /^Arrow/.test(event.code) && target.getAttribute && target.getAttribute('role') === 'tab';
    if (!DRIVE_KEYS.has(event.code) || typing || tabNavigation || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault(); if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (!down) { this.keys.delete(event.code); return; }
    if (this.blocked()) { this.resetInput(); return; }
    if (this.blockedKeys.has(event.code)) return;
    const action = VehicleControlGuide.shortcut(event);
    if (event.isComposing || event.shiftKey && !action && !event.repeat) { this.keys.delete(event.code); return; }
    if (event.shiftKey && event.repeat) { this.keys.delete(event.code); return; }
    // A shifted command must never also drive its unshifted hydraulic axis.
    // For example Shift+R changes the mirror, while R alone tilts the forks.
    if (action) {this.keys.delete(event.code); this.command(action); return;}
    this.keys.add(event.code); if (event.repeat) return;
  }
  xrInput(input) {
    const ctx = this.ctx,triggerDrive=this.triggerDrive();let acceleration=0;
    for (const data of ctx.raycontrol && ctx.raycontrol.controllers || []) {
      if (!trackedPad(data)) continue;
      const source = data.inputSource, pad = source.gamepad, right = source.handedness === 'right';
      const axes = pad.axes || [], index = axes.length >= 4 ? 2 : 0, x = dead(axes[index]), y = dead(axes[index + 1]), buttons = pad.buttons || [];
      const pressed = index => !!(buttons[index] && (buttons[index].pressed || buttons[index].value > .6));
      const analog=index=>{const b=buttons[index],value=b?(Number.isFinite(b.value)?Math.max(0,Math.min(1,b.value)):b.pressed?1:0):0;return value>.06?(value-.06)/.94:0;};
      let state = this.padState.get(source);
      if (!state) { state = {armed: false, grip: pressed(1), click: pressed(3), primary: pressed(4), secondary: pressed(5)}; this.padState.set(source, state); }
      const grip = pressed(1), click = pressed(3), primary = pressed(4), secondary = pressed(5), trigger = analog(0);
      // A hand selecting a panel is not also a vehicle joystick. After a
      // capture or lost pose, it must return to neutral before driving again.
      if (!trackedPose(data) || data.selectionCapture || data.captureConsumed) {
        Object.assign(state, {armed: false, grip, click, primary, secondary});
        continue;
      }
      if (this.cab.releasedSources.has(source)) state.armed = false;
      const physical = this.cab.owns(source);
      if (!x && !y && (!grip || triggerDrive && right && physical) && !trigger && !click && !primary && !secondary) state.armed = true;
      if (triggerDrive && right && primary && !state.primary) {
        state.primary = true;
        if (this.command('driveDirection')) { Object.assign(input, ZERO()); return; }
      }
      if (state.armed) {
        // Fine stick movement meters traction/direction gently; full travel
        // retains full authority. The runtime owns actual acceleration/rates.
        if (!right) {
          if (!triggerDrive && y) input.throttle = progressive(-y, 1.35);
          // Physical controls take priority below, but a free stick remains a
          // usable fallback without first finding a hidden mode switch.
          input.steer = progressive(x, 1.5);
          if (this.xrControlMode === 'controllers' && grip && !physical) input.brake = 1;
          if (this.xrControlMode === 'cab') input.brake = Math.max(input.brake,trigger);
          if (click && !state.click) this.command('horn');
          if (primary && !state.primary && !physical) {
            state.primary = true; this.command('parkingBrake'); Object.assign(input, ZERO()); return;
          }
        }
        else {
          if (triggerDrive) acceleration = progressive(trigger, 1.5);
          if (!physical) {
            if (this.mode === 0) { input.lift = -y; input.tilt = x; } else if (this.mode === 1) { input.reach = -y; input.sideShift = x; } else { input.lift = -y; input.turret = x; }
            if (!this.naturalLoads()&&this.xrControlMode === 'controllers' && grip && !state.grip) this.command(this.record().components.vehicle.entry ? 'release' : 'pickup');
            if (primary && !state.primary&&!this.naturalLoads()) {
              state.primary = true;
              const vehicle = this.record().components.vehicle, features = this.features();
              const action = features.hitch && !features.forks && !features.platform ? (vehicle.trailerId ? 'uncouple' : 'couple') : (vehicle.entry ? 'release' : 'pickup');
              this.command(action); Object.assign(input, ZERO()); return;
            }
          }
          if (click && !state.click) this.command(this.xrControlMode === 'cab' ? 'controls' : 'mode');
          if (secondary && !state.secondary) { this.unmount(); return; }
        }
      }
      state.grip = grip; state.click = click; state.primary = primary; state.secondary = secondary;
    }
    if(triggerDrive)input.throttle=input.brake>.02?0:acceleration*this.xrDriveDirection;
  }
  beforeStep() {
    const external = this.sampleExternalInput();
    const record = this.record(); if (!this.id) { this.updateHUD(); return; }
    if (!record || this.simulation.roomId !== this.roomId || !shown(record.object)) { this.unmount(true); return; }
    const vehicle = record.components.vehicle;
    if (this.blocked()) {this.loadAssist.cancel(); this.externalStopLatch=true;this.resetInput(); this.machineInputBlocked = true; this.updateHUD(); return; }
    if (external && (external.stopped || external.suspended)) {this.externalStopLatch=true;this.resetInput(); this.updateHUD(); return;}
    if (!vehicle.enabled || !vehicle.powered || !vehicle.running || vehicle.paused || vehicle.emergency) {
      this.loadAssist.cancel();
      if (!this.machineInputBlocked) this.resetInput(); this.machineInputBlocked = true;
      // A stopped cockpit retains command buttons (including B to exit), but
      // cannot forward hydraulic/drive axes or stale held controls.
      this.cab.sample();if (this.ctx.vrMode) this.xrInput(ZERO());this.simulation.vehicleRuntime.setInput(record,ZERO());this.cab.showInput(ZERO()); this.updateHUD(); return;
    }
    if (this.machineInputBlocked) { this.resetInput(); this.machineInputBlocked = false; }
    if(this.loadAssist.update()){this.simulation.vehicleRuntime.setInput(record,ZERO());this.cab.showInput(ZERO());this.updateHUD();return;}
    const key = code => this.keys.has(code) || [...this.touches.values()].includes(code), axis = (a, b) => Number(key(a)) - Number(key(b));
    const input = {throttle: Number(key('KeyW') || key('ArrowUp')) - Number(key('KeyS') || key('ArrowDown')), steer: Number(key('KeyD') || key('ArrowRight')) - Number(key('KeyA') || key('ArrowLeft')), brake: key('Space') ? 1 : 0,
      lift: axis('KeyQ', 'KeyE'), tilt: axis('KeyT', 'KeyR'), reach: axis('KeyX', 'KeyZ'), sideShift: axis('KeyL', 'KeyJ'), turret: axis('KeyO', 'KeyU')};
    if(external && external.ready && this.externalInput && this.externalInput.getState().armed){
      for(const channel of ['throttle','steer','lift','tilt','reach','sideShift','turret'])if(!input[channel]&&Number.isFinite(external.input[channel]))input[channel]=external.input[channel];
      if(Number.isFinite(external.input.brake))input.brake=Math.max(input.brake,external.input.brake);
    }
    this.cab.sample();
    if (this.ctx.vrMode) this.xrInput(input);
    this.cab.apply(input);
    if(this.ctx.vrMode&&this.triggerDrive()){
      if(this.cab.controls.some(c=>c.kind==='pedal'&&c.channel==='throttle'&&c.owner))input.throttle=Math.abs(input.throttle)*this.xrDriveDirection;
      if(input.brake>.02)input.throttle=0;
    }
    if(this.externalStopLatch){if(Math.abs(input.throttle)>.01||external&&external.ready&&Math.abs(vehicle.actualSpeed||0)<.01)this.externalStopLatch=false;else input.brake=1;}
    if(external&&external.waiting&&Math.abs(input.throttle)<.01)input.brake=1;
    if (vehicle.entry && input.lift < -.05) this.operatorIntent = 'deposit';
    Object.keys(input).forEach(key => { input[key] = Math.max(-1, Math.min(1, input[key])); });
    this.applyFineControl(record,input);
    if (this.id){this.simulation.vehicleRuntime.setInput(record, input);this.cab.showInput(input);} this.updateHUD();
  }
  sampleExternalInput() {
    if(!this.externalInput)return null;
    const record=this.record(),active=!!(this.id&&record&&this.simulation.roomId===this.roomId&&shown(record.object));
    const excludedIds=(this.ctx.raycontrol&&this.ctx.raycontrol.controllers||[]).map(row=>row.inputSource&&row.inputSource.gamepad&&row.inputSource.gamepad.id).filter(Boolean);
    const focused=this.externalFocused!==false&&(!this.document||typeof this.document.hasFocus!=='function'||this.document.hasFocus());
    this.externalCommands.length=0; this.externalPollActive=true;let input;
    try{input=this.externalInput.poll({active,blocked:this.blocked()||!focused,xr:!!this.ctx.vrMode,selectedVehicleId:this.id||'',excludedIds});}finally{this.externalPollActive=false;}
    let state=this.externalInput.getState(),ready=!!(state.armed&&state.status==='ready'),stopped=this.externalWasReady&&!ready;this.externalWasReady=ready;
    const commands=this.externalCommands.splice(0),safety=commands.find(action=>['emergency','stop','powerOff'].includes(action));
    for(const action of safety?[safety]:commands){if(!this.id||this.blocked()||!focused||this.ctx.vrMode)break;if(this.definitions().some(row=>row.action===action))this.command(action);}
    state=this.externalInput.getState();ready=ready&&state.armed&&state.status==='ready';
    // Immersive browsers may blur the 2D document while XR stays visible.
    // Desktop gamepad focus must not suspend native hands/Quest controls;
    // blocked() already checks the XR session's own visibility and menus.
    return {input:input||ZERO(),ready,stopped,suspended:!this.ctx.vrMode&&!focused,waiting:active&&!this.ctx.vrMode&&state.status==='rearm'&&(state.selectedKeys||[]).length>0};
  }
  buildExternalPanel(parent) {
    const options=this.options||{},dom=this.document;
    if(this.externalPanel||!this.externalInput||!dom||!dom.documentElement||options.inputPanelClass===false)return;
    const Panel=options.inputPanelClass||InputDevicePanel;
    this.externalPanel=new Panel({document:dom,window:this.window,input:this.externalInput,onOpen:()=>{if(this.ctx.voicePanel)this.ctx.voicePanel.close();if(this.ctx.assistantWorkspace)this.ctx.assistantWorkspace.close();this.ctx.externalDevicePanelOpen=true;this.resetInput();this.releaseCursor();},onClose:()=>{this.ctx.externalDevicePanelOpen=false;this.resetInput();}});
    this.externalPanel.mount(parent);
  }
  updateDeviceBindings(state) {
    if(!this.hud||!this.controlButtons)return;
    const bindings=state&&state.enabled&&state.selectedKeys&&state.selectedKeys.length?state.bindings||{}:{};
    let type=Object.keys(bindings).length?'gamepad':'keyboard';
    if(type==='gamepad'&&(state.devices||[]).some(device=>state.selectedKeys.includes(device.key)&&device.profile&&device.profile.kind==='wheel'))type='wheel';
    if(type==='keyboard'&&this.window&&this.window.matchMedia&&this.window.matchMedia('(pointer:coarse)').matches)type='touch';
    this.hud.dataset.inputType=type;
    this.controlButtons.forEach((button,action)=>{const binding=bindings[action],label=typeof binding==='string'?binding:binding&&binding.label;
      if(button.controlKey)button.controlKey.textContent=typeof label==='string'?label.slice(0,28):button.defaultControlKey;
    });
  }
  /** Meter the existing manual input near a real docking target. This reads
   * the monitor's cached plan only; pickup/drop still check live geometry. */
  applyFineControl(record,input) {
    const snapshot=this.docking&&this.docking.snapshot,vehicle=record&&record.components.vehicle;
    let proximity=0;
    if(vehicle&&snapshot&&snapshot.phase===(vehicle.entry?'drop':'pickup')){
      if(vehicle.entry){
        // Own carried-pallet geometry is always close. It is not a destination.
        if(snapshot.destination&&snapshot.destination.id&&snapshot.errors&&Number.isFinite(snapshot.errors.lateralM))proximity=THREE.Math.clamp((.6-Math.abs(snapshot.errors.lateralM))/.3,0,1);
      }else{
        const geometry=snapshot.geometry,target=geometry&&geometry.target,pockets=geometry&&geometry.pockets;
        const polygon=value=>Array.isArray(value)&&value.length===4&&value.every(point=>Array.isArray(point)&&point.length>=3&&Number.isFinite(point[0])&&Number.isFinite(point[2]));
        if(polygon(target)&&Array.isArray(pockets)&&pockets.some(polygon)){
          const rig=this.simulation.vehicleRuntime.rig(record),forks=rig&&rig.forks;
          if(forks){
            this.fineTarget.set(0,0,0);target.forEach(point=>{this.fineTarget.x+=point[0]/4;this.fineTarget.z+=point[2]/4;});
            forks.getWorldPosition(this.finePosition);
            const distance=Math.hypot(this.finePosition.x-this.fineTarget.x,this.finePosition.z-this.fineTarget.z);
            // Blend across 80 cm rather than switching between full speed and
            // 35% at one cached proximity boundary. Withdrawing is progressive.
            proximity=THREE.Math.clamp((vehicle.config.forkLength+1-distance)/.8,0,1);
            if(snapshot.insertion&&Number.isFinite(snapshot.insertion.actualM)&&snapshot.insertion.actualM>0)proximity=1;
          }
        }
      }
    }
    const active=proximity>0;
    if(active!==this.fineControlActive)this.hudUpdated=-Infinity;this.fineControlActive=active;
    if(active){
      if(Number.isFinite(input.throttle))input.throttle*=1-.65*proximity;
      ['tilt','reach','sideShift','turret'].forEach(key=>{if(Number.isFinite(input[key]))input[key]*=1-.7*proximity;});
      const vertical=snapshot.errors&&snapshot.errors.verticalM;
      // Meter only the final 6 cm towards actual contact. Raising to a shelf
      // or withdrawing from a pocket retains the configured hydraulic speed.
      const towardsContact=vehicle.entry?input.lift<0:input.lift*vertical<0||Math.abs(vertical)<.005;
      if(Number.isFinite(vertical)&&Math.abs(vertical)<=.06&&towardsContact&&Number.isFinite(input.lift))input.lift*=1-.7*proximity;
    }
    return input;
  }
  canAdjustSeat(vehicle) {
    return Math.abs(vehicle.actualSpeed || 0) <= .025 && Math.abs(vehicle.input?.throttle || 0) <= .02;
  }
  requestSeatAdjustment(vehicle) {
    const adjustment = this.seatAdjustment;
    if (!this.ctx.vrMode || !adjustment) return false;
    if (!this.canAdjustSeat(vehicle)) {
      this.notify('Detén el montacargas y suelta el acelerador para ajustar el asiento.');
      return false;
    }
    adjustment.requested = true;
    adjustment.remaining = 0;
    this.resetInput();
    return true;
  }
  updateSeatAdjustment(delta, frame, vehicle) {
    const adjustment = this.seatAdjustment;
    if (!adjustment || !frame || !this.ctx.vrMode || (!adjustment.requested && !adjustment.remaining)) return;
    if (!this.canAdjustSeat(vehicle)) {
      adjustment.remaining = 0;
      adjustment.requested = false;
      return;
    }
    adjustment.remaining = Math.max(0, adjustment.remaining - delta);
    if (this.blocked()) {
      adjustment.steadyFor = 0;
      return;
    }
    const reference = this.ctx.renderer.xr.getReferenceSpace?.();
    const pose = reference && frame.getViewerPose?.(reference), point = pose?.transform?.position;
    if (!point || pose.emulatedPosition || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.z)) {
      if (adjustment.requested) this.notify('Espera a que el visor recupere el seguimiento y pulsa Ajustar asiento.');
      adjustment.requested = false;
      adjustment.steadyFor = 0;
      return;
    }
    // The first sustained drop after boarding can be a person sitting down.
    // Use relative tracking so this also works with a seated or local XR origin.
    if (!adjustment.requested) {
      if (this.mountHead.y - point.y < SEATED_HEIGHT_DROP) {
        adjustment.steadyFor = 0;
        return;
      }
      const sample = adjustment.sample;
      if (!adjustment.steadyFor || Math.hypot(point.x - sample.x, point.y - sample.y, point.z - sample.z) > .025) {
        sample.set(point.x, point.y, point.z);
        adjustment.steadyFor = 0;
      }
      adjustment.steadyFor += delta;
      if (adjustment.steadyFor < SEATED_SETTLING_TIME) return;
    }
    // Move the shared rig origin once, keeping all native head and hand poses.
    this.mountHead.set(point.x, point.y, point.z);
    adjustment.remaining = 0;
    adjustment.requested = false;
    this.resetInput();
    this.notify('Asiento ajustado a tu posición.');
  }
  follow(delta = 0, frame) {
    const record = this.record(); if (!record || !this.seat) return;
    this.updateSeatAdjustment(delta, frame, record.components.vehicle);
    const rig = this.ctx.cameraRig; record.object.updateWorldMatrix(true, true); this.seat.getWorldPosition(this.position);
    const worldRotation = record.object.getWorldQuaternion(new THREE.Quaternion()).multiply(this.yawOffset);
    if (this.chase && !this.ctx.vrMode) this.position.add(new THREE.Vector3(0, 1.5, -4).applyQuaternion(record.object.getWorldQuaternion(new THREE.Quaternion())));
    this.position.sub(this.mountHead.clone().applyQuaternion(worldRotation));
    rig.position.copy(rig.parent ? rig.parent.worldToLocal(this.position.clone()) : this.position);
    rig.quaternion.copy(rig.parent ? rig.parent.getWorldQuaternion(new THREE.Quaternion()).inverse().multiply(worldRotation) : worldRotation); rig.updateWorldMatrix(true, true);
    this.holographicGuide.update(); this.frontVisibility.update();
  }
  operatorPose(options) {
    if(!this.id||!this.seat)return null;
    const visual=this.visualRoot;
    return captureOperatorPose(visual&&visual.userData.vehicleRig,this.cab.controls,options);
  }
  cycleView() {
    if (this.ctx.vrMode) { this.docking.toggle(); this.updateHUD(); return true; }
    this.cab.pointer.reset();
    this.viewIndex = (this.viewIndex + 1) % VIEWS.length; this.chase = this.viewIndex === 1;
    if (this.ctx.desktopLook && this.ctx.desktopLook.reset) this.ctx.desktopLook.reset();
    this.ctx.camera.position.set(0, 0, 0); this.ctx.camera.quaternion.set(0, 0, 0, 1);
    this.follow(); this.updateHUD(); return true;
  }
  unmount(force = false) {
    this.loadAssist.cancel();
    if(this.externalPanel)this.externalPanel.close();
    if (!this.id) return true; const record = this.record(), ctx = this.ctx, rig = ctx.cameraRig, camera = ctx.camera;
    let destination;
    if (!force && record) {
      if (Math.abs(record.components.vehicle.actualSpeed || 0) > .1) { this.notify('Frena el vehículo antes de bajar.'); return false; }
      const config = record.components.vehicle.config, center = record.object.getWorldPosition(new THREE.Vector3());
      for (const side of [-1, 1]) {
        const point = record.object.localToWorld(new THREE.Vector3(side * (config.width / 2 + .65), 1.6, 0));
        point.y = center.y + 1.6;
        if (!ctx.collisionWorld || ctx.collisionWorld.canOccupyCapsule(point, {radius: .25, height: 1.6, eyeHeight: 1.6})) { destination = point; break; }
      }
      if (!destination) { this.notify('No hay espacio junto al vehículo para bajar.'); return false; }
    }
    this.resetInput(); if (record && this.simulation.vehicleRuntime) { this.simulation.vehicleRuntime.setInput(record, ZERO()); record.components.vehicle.parkingBrake = true; record.components.vehicle.driving = false; }
    const saved = this.saved;
    let localHead;
    if (ctx.vrMode && destination) {
      rig.updateWorldMatrix(true, true);
      localHead = new THREE.Vector3().setFromMatrixPosition(ctx.renderer.xr.getCamera(camera).matrixWorld).applyMatrix4(new THREE.Matrix4().getInverse(rig.matrixWorld));
    }
    if (saved) {
      rig.position.copy(saved.rigPosition); rig.quaternion.copy(saved.rigQuaternion);
      if (!ctx.vrMode) { camera.position.copy(saved.cameraPosition); camera.quaternion.copy(saved.cameraQuaternion); }
      ctx.desktopFlight = saved.flight;
      rig.updateWorldMatrix(true, true);
      if (destination) {
        const head = ctx.vrMode ? localHead.applyMatrix4(rig.matrixWorld) : camera.getWorldPosition(new THREE.Vector3());
        const nextRig = rig.getWorldPosition(new THREE.Vector3()).add(destination.sub(head));
        rig.position.copy(rig.parent ? rig.parent.worldToLocal(nextRig) : nextRig);
      }
    }
    // Walking starts with a free cursor. Do not restore a previous lock or a
    // pending drag from the occupied cab after returning beside the vehicle.
    if (!ctx.vrMode) {this.releaseCursor(); if (ctx.desktopLook && ctx.desktopLook.reset) ctx.desktopLook.reset();}
    if(this.options.keepCabWarm){this.cab.reset();this.docking.suspend();if(this.worldPanel)this.worldPanel.plane.visible=false;}else{this.cab.clear();this.docking.unmount();this.removeWorldPanel();}
    if(!this.options.keepCabWarm)this.options.facilityView?.dispose?.();
    this.frontVisibility.unmount(); this.holographicGuide.unmount(); this.id = null; this.seat = null; this.seatAdjustment = null; this.saved = null; this.visualRoot = null; this.cabLayoutRig = this.cabLayout = null; ctx.drivingVehicle = null; if(ctx.operatorVehicle===this)delete ctx.operatorVehicle; if (ctx.resetCollisionPose) ctx.resetCollisionPose(); this.updateHUD(); return true;
  }
  features() { const record = this.record(); return record ? vehicles.supports(record.components.vehicle.config) : {}; }
  naturalLoads(){const record=this.record();return !!(record&&record.components.vehicle.config.naturalHandling!==false&&this.features().forks);}
  definitions() { const record = this.record(),values=record ? VehicleControlGuide.definitions(this.features(), record.components.vehicle.config) : [],local=this.options.facilityView&&this.options.facilityView.inspection;return this.ctx.vrMode&&this.ctx.graphics&&this.ctx.graphics.hints&&this.ctx.graphics.hints.standaloneXR?values.filter(value=>!(local?['rearView']:['forkCamera','forkCameraMode','forkCameraSide','rearView']).includes(value.action)):values; }
  updateGuide(force = false) {
    const record = this.record(); if (!record) return;
    const vehicle = record.components.vehicle, entry = vehicle.entry, now = this.simulation.time || 0;
    if (entry !== this.guidedEntry) { this.operatorIntent = entry ? 'transport' : 'auto'; this.guidedEntry = entry; force = true; }
    const signature = [vehicle.enabled, vehicle.operatorInterlock&&vehicle.operatorInterlock.actionId, vehicle.powered, vehicle.running, vehicle.paused, vehicle.emergency, vehicle.parkingBrake, this.blocked(), this.ctx.vrMode, this.operatorIntent].join('|');
    if (!force && signature === this.guideSignature && now >= this.guideUpdated && now - this.guideUpdated < .2) return;
    this.guideUpdated = now; this.guideSignature = signature;
    this.nextStep = this.controlGuide.evaluate({vehicle, features: this.features(), docking: this.docking.snapshot, blocked: this.blocked(), xr: !!this.ctx.vrMode, intent: this.operatorIntent});
    const hologram = this.holographicGuide.getState();
    const operating = this.simulation.vehicleRuntime.operational(vehicle) && !vehicle.parkingBrake && !this.blocked();
    // The hologram advises the chosen task while all physical commands retain
    // their existing runtime validation. Power/brake/hydraulic coaching wins.
    if (this.holographicGuide.enabled && operating && /^withdraw/.test(hologram.phase) && [null, 'driveForward', 'driveReverse', 'pickup', 'release', 'depositIntent'].includes(this.nextStep.action)) {
      this.nextStep = Object.assign({}, this.nextStep, {stage: 'hologram-' + hologram.phase, title: hologram.title, instruction: hologram.instruction,
        action: 'driveReverse', canAct: true, reason: '', control: this.ctx.vrMode ? 'Stick izquierdo hacia atrás' : 'S'});
    } else if (this.holographicGuide.enabled && operating && hologram.explicitTarget && !hologram.ready && ['pickup', 'release'].includes(this.nextStep.action)) {
      this.nextStep = Object.assign({}, this.nextStep, {stage: 'selected-target', title: 'Alinear con el objetivo seleccionado', instruction: hologram.instruction,
        action: null, canAct: false, control: '', reason: 'Objetivo: ' + hologram.targetName});
    }
    const action = this.nextStep.action;
    const channel = /^(lift|alignHeight)/.test(action) ? 'lift' : /^(tilt|alignTilt)/.test(action) ? 'tilt' : /^(retract|extend)/.test(action) ? 'reach' : /^(side|alignLateral)/.test(action) && this.features().sideShift ? 'sideShift' : /^turret/.test(action) ? 'turret' : /^(steer|alignYaw|alignLateral)/.test(action) ? 'steer' : null;
    this.cab.setGuidance(this.ctx.vrMode ? channel : null);
  }
  controlButton(action, parent) {
    if(this.naturalLoads()&&['pickup','release','depositIntent'].includes(action))return null;
    const dom = this.document, definition = VehicleControlGuide.actions.find(value => value.action === action);
    if (!definition) return null;
    const button = dom.createElement('button'); button.type = 'button';
    const presentation = VehicleControlGuide.presentation(action), icon = dom.createElement('span'), label = dom.createElement('span'), key = dom.createElement('kbd');
    icon.className = 'vehicle-control-icon'; icon.textContent = presentation.icon; icon.setAttribute('aria-hidden', 'true'); label.className = 'vehicle-control-label'; label.textContent = presentation.label;
    key.className = 'vehicle-control-key'; key.textContent = definition.key; button.controlKey = key; button.defaultControlKey = definition.key;
    button.appendChild(icon); button.appendChild(label); button.appendChild(key); button.controlLabel = label; button.dataset.vehicleAction = action;
    button.setAttribute('aria-label', definition.label + ' (' + definition.key + ')'); button.title = definition.label + ' · ' + definition.key + (definition.continuous ? ' · mantener pulsado' : '');
    if (definition.continuous) {
      button.dataset.vehicleHold = definition.code;
      this.listen(button, 'pointerdown', event => {
        if (!this.id || this.blocked() || event.button > 0 || this.heldButtons.has(event.pointerId)) return;
        event.preventDefault();
        this.touches.set(event.pointerId, definition.code);
        this.heldButtons.set(event.pointerId, button);
        button.dataset.pressed = 'true';
        try {button.setPointerCapture?.(event.pointerId);} catch (_) { /* Window still handles release. */ }
      });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.listen(button, type, event => this.releaseButton(event.pointerId));
      this.listen(button, 'contextmenu', event => event.preventDefault());
    } else { button.dataset.vehicleCommand = action; this.listen(button, 'click', () => this.command(action)); this.actionButtons.set(action, button); }
    this.controlButtons.set(action, button); if (parent.controls) parent.controls.push(button); parent.appendChild(button); return button;
  }
  buildHUD() {
    const dom = this.document; if (this.hud || !dom || !dom.body || !dom.createElement) return;
    const element = (tag, name, parent, text) => { const node = dom.createElement(tag); node.className = name; if (text) node.textContent = text; parent.appendChild(node); return node; };
    const hud = dom.createElement('section'); hud.className = 'vehicle-driving-hud'; hud.setAttribute('aria-label', 'Puesto de conducción'); this.hud = hud;
    hud.dataset.layout = 'compact';
    const header = element('div', 'vehicle-driving-header', hud);
    this.status = element('strong', 'vehicle-driving-name', header);
    const summary = element('div', 'vehicle-driving-summary', header); this.telemetry = element('span', '', summary); this.phase = element('span', 'vehicle-control-status', summary);
    const panelActions = element('div', 'vehicle-hud-actions', header);
    this.expandControls = element('button', 'vehicle-hud-expand', panelActions, 'Todos'); this.expandControls.type = 'button'; this.expandControls.setAttribute('aria-label', 'Mostrar todos los controles');
    this.minimizeControls = element('button', 'vehicle-hud-minimize', panelActions, '−'); this.minimizeControls.type = 'button'; this.minimizeControls.setAttribute('aria-label', 'Minimizar controles');
    this.quickEmergency = element('button', 'vehicle-hud-emergency', panelActions, '!'); this.quickEmergency.type = 'button'; this.quickEmergency.setAttribute('aria-label', 'Parada de emergencia (Y)'); this.quickEmergency.title = 'Parada de emergencia · Y';
    this.listen(this.expandControls, 'click', () => this.setControlSection(this.controlSection, !this.controlsExpanded));
    this.listen(this.minimizeControls, 'click', () => { this.controlsMinimized = !this.controlsMinimized; this.applyControlSections(); this.resetInput(); });
    this.listen(this.quickEmergency, 'click', () => this.command('emergency'));
    const guide = element('div', 'vehicle-next-step', hud); this.guideTitle = element('span', 'vehicle-next-step-title', guide, 'Siguiente paso');
    this.guideText = element('span', 'vehicle-next-step-text', guide); this.guideText.setAttribute('aria-live', 'polite'); this.guideText.setAttribute('aria-atomic', 'true'); this.guideElement = guide;
    this.preparationButton=element('button','vehicle-preparation-action',hud);this.preparationButton.type='button';this.preparationButton.hidden=true;this.preparationButton.setAttribute('data-vehicle-preparation','');this.listen(this.preparationButton,'click',()=>this.command('practicePreparation'));
    this.actionButtons = new Map(); this.controlButtons = new Map(); this.controlGroups = [];
    const tabs = element('div', 'vehicle-control-tabs', hud); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Categoría de controles'); this.controlTabs = new Map();
    [['drive', 'Conducir'], ['cargo', 'Carga'], ['view', 'Visión'], ['safety', 'Seguridad']].forEach(([name, title], index) => {
      const tab = element('button', 'vehicle-control-tab', tabs, title); tab.type = 'button'; tab.dataset.controlSection = name; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-label', title); this.controlTabs.set(name, tab);
      this.listen(tab, 'click', () => this.setControlSection(name, false));
      this.listen(tab, 'keydown', event => { const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End']; if (!keys.includes(event.key)) return; event.preventDefault(); if (event.stopPropagation) event.stopPropagation(); const entries = Array.from(this.controlTabs.entries()).filter(([, button]) => !button.hidden), current = entries.findIndex(([key]) => key === name), next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + entries.length) % entries.length; if (entries[next]) {this.setControlSection(entries[next][0], false); if (entries[next][1].focus) entries[next][1].focus();} });
    });
    const groups = element('div', 'vehicle-control-groups vehicle-driving-actions', hud);
    const group = (parent, title, name) => { const node = element('div', 'vehicle-control-group', parent); node.dataset.group = name; node.controls = []; node.heading = element('h3', 'vehicle-control-group-title', node, title); this.controlGroups.push(node); return node; };
    const drive = group(groups, 'Conducir', 'drive');
    ['quickStart', 'powerOn', 'start', 'driveForward', 'driveReverse', 'steerLeft', 'steerRight', 'brake', 'parkingBrake'].forEach(action => this.controlButton(action, drive));
    const cargo = group(groups, 'Carga y horquillas', 'cargo'); this.cargoGroup = cargo;
    ['pickup', 'release', 'depositIntent', 'liftUp', 'liftDown', 'tiltBack', 'tiltForward', 'retract', 'extend', 'sideLeft', 'sideRight', 'turretLeft', 'turretRight', 'couple', 'uncouple'].forEach(action => this.controlButton(action, cargo));
    const view = group(groups, 'Visión y ayuda', 'view'); ['forkCamera', 'rearView', 'forkCameraMode', 'forkCameraSide', 'view', 'holographicGuide', 'guidanceNext', 'dockingHelp', 'cursor', 'mode'].forEach(action => this.controlButton(action, view));
    const safety = group(groups, 'Seguridad', 'safety'); ['stop', 'pause', 'powerOff', 'emergency', 'resetEmergency', 'lights', 'horn', 'exit'].forEach(action => this.controlButton(action, safety));
    this.controlSection = 'drive'; this.controlLayoutPreferences = {}; this.controlsViewport = undefined; this.controlsExpanded = this.controlsMinimized = false; this.applyControlSections();
    this.hint = element('p', 'vehicle-driving-hint', hud);
    this.viewButton = this.actionButtons.get('view'); this.viewButton.dataset.vehicleView = '';
    this.dockingButton = this.actionButtons.get('dockingHelp'); this.dockingButton.dataset.vehicleDockingHelp = '';
    this.forkCameraButton = this.actionButtons.get('forkCamera'); this.forkCameraButton.dataset.vehicleForkCamera = '';
    ['pointerdown', 'mousedown', 'mouseup', 'click'].forEach(type => this.listen(hud, type, event => { if (event.stopPropagation) event.stopPropagation(); }));
    dom.body.appendChild(hud);
    this.buildExternalPanel(panelActions);
  }
  setControlSection(section = 'drive', expanded = false) {
    if (!this.controlTabs || !this.controlTabs.has(section)) return false;
    const viewport = this.prefersWideControls() ? 'wide' : 'compact';
    if (!this.controlLayoutPreferences) this.controlLayoutPreferences = {};
    this.controlLayoutPreferences[viewport] = !!expanded;
    this.controlSection = section; this.controlsExpanded = !!expanded; this.controlsMinimized = false; this.resetInput(); this.applyControlSections(); return true;
  }
  prefersWideControls() {
    const win=this.window,immersive=!!(this.ctx.vrMode||this.ctx.renderer&&this.ctx.renderer.xr&&this.ctx.renderer.xr.isPresenting);
    const touch=!!(win&&typeof win.matchMedia==='function'&&win.matchMedia('(pointer: coarse)').matches);
    // Practice sidebars do not remove controls. Their measured scene layout
    // positions the console; only the display's available size/input chooses
    // the initial full or compact presentation, preserving explicit choices.
    return !!(win&&win.innerWidth>=1440&&win.innerHeight>=800&&!immersive&&!touch);
  }
  applyControlSections() {
    if (!this.hud || !this.controlTabs) return;
    const viewport = this.prefersWideControls() ? 'wide' : 'compact';
    if (this.controlsViewport !== viewport) {
      const preference = this.controlLayoutPreferences && this.controlLayoutPreferences[viewport];
      this.controlsViewport = viewport; this.controlsExpanded = typeof preference === 'boolean' ? preference : viewport === 'wide';
      this.controlsMinimized = false; this.resetInput();
    }
    this.hud.dataset.viewport = viewport;
    this.hud.dataset.controls = this.controlSection || 'drive'; this.hud.dataset.expanded = String(!!this.controlsExpanded); this.hud.dataset.minimized = String(!!this.controlsMinimized);
    const available = this.controlGroups.filter(group => group.controls.some(button => !button.hidden));
    if (!available.some(group => group.dataset.group === this.controlSection) && available.length) this.controlSection = available[0].dataset.group;
    this.controlGroups.forEach(group => { const enabled = group.controls.some(button => !button.hidden); group.hidden = !enabled || !this.controlsExpanded && group.dataset.group !== this.controlSection; const tab = this.controlTabs.get(group.dataset.group); if (tab) { tab.hidden = !enabled; tab.setAttribute('aria-selected', String(group.dataset.group === this.controlSection)); tab.tabIndex = group.dataset.group === this.controlSection ? 0 : -1; } });
    this.expandControls.textContent = this.controlsExpanded ? 'Compactar' : 'Todos'; this.expandControls.setAttribute('aria-expanded', String(!!this.controlsExpanded)); this.expandControls.setAttribute('aria-label', this.controlsExpanded ? 'Volver a controles compactos' : 'Mostrar todos los controles');
    this.minimizeControls.textContent = this.controlsMinimized ? '+' : '−'; this.minimizeControls.setAttribute('aria-expanded', String(!this.controlsMinimized)); this.minimizeControls.setAttribute('aria-label', this.controlsMinimized ? 'Mostrar controles' : 'Minimizar controles');
  }
  updateHUD() {
    if(this.ctx.vrMode&&this.externalPanel&&this.externalPanel.opened)this.externalPanel.close();
    if(this.externalPanel&&this.externalPanel.step)this.externalPanel.step();
    this.holographicGuide.update(); this.docking.update(); this.frontVisibility.update(); this.updateGuide();
    if (this.worldPanel) this.worldPanel.plane.visible = !!this.ctx.vrMode && !!this.id;
    if (!this.hud) { if (this.id) this.buildHUD(); else return; }
    const record = this.record(); this.hud.hidden = !record || this.ctx.vrMode || this.ctx.editor && this.ctx.editor.active;
    if (!record) return;
    const v = this.state(record), vehicle = record.components.vehicle, next = this.nextStep || {}, now = this.simulation.time || 0;
    const guideState = this.holographicGuide.getState();
    const deviceState=this.externalInput&&this.externalInput.getState(),deviceSignature=deviceState?[deviceState.status,(deviceState.selectedKeys||[]).join(','),JSON.stringify(deviceState.bindings||{})].join(':'):'';
    const signature = [record.id, v.enabled, v.operatorInterlock&&v.operatorInterlock.actionId, v.powered, v.running, v.paused, v.emergency, v.parkingBrake, this.viewIndex, this.docking.visible, this.docking.cameraEnabled, this.docking.forkCamera.selectedFeed, this.holographicGuide.enabled, guideState.targetId, guideState.phase, this.mode, next.stage, next.action, this.operatorIntent, this.xrControlMode, this.xrDriveDirection, this.worldPage,deviceSignature].join('|');
    if (signature === this.hudSignature && now >= this.hudUpdated && now - this.hudUpdated < .2) return;
    this.hudUpdated = now; this.hudSignature = signature;
    const phase = v.emergency ? 'Emergencia' : v.enabled===false ? 'Pendiente de preparación' : !v.powered ? 'Apagado' : v.paused ? 'En pausa' : v.running ? 'En marcha' : 'Detenido';
    this.status.textContent = record.object.name;
    this.telemetry.textContent = Number(v.actualSpeed || 0).toFixed(2) + ' m/s · Altura ' + Number(v.lift || v.liftHeight || vehicle.pose && vehicle.pose.lift || 0).toFixed(2) + ' m · Carga ' + Number(v.loadKg || 0).toFixed(0) + ' kg';
    this.phase.textContent = phase + ' · Freno P ' + (v.parkingBrake ? 'activo' : 'libre')+(this.ctx.vrMode&&this.triggerDrive()?' · '+(this.xrDriveDirection<0?'REVERSA R':'AVANCE D'):''); this.phase.dataset.tone = v.emergency ? 'danger' : v.enabled===false || v.parkingBrake || !v.powered ? 'warning' : 'ready';
    this.guideTitle.textContent = next.title || 'Siguiente paso';
    this.guideText.textContent = [next.instruction, next.control && 'Mando: ' + next.control, next.reason].filter(Boolean).join(' · ');
    this.guideElement.dataset.tone = v.emergency ? 'danger' : next.canAct ? 'ready' : 'warning';
    this.hud.dataset.interlocked=String(v.enabled===false);this.preparationButton.hidden=!v.operatorInterlock;this.preparationButton.textContent=v.operatorInterlock&&v.operatorInterlock.label||'Revisar preparación';this.preparationButton.disabled=this.blocked();
    this.hud.dataset.fineControl=this.fineControlActive?'active':'off';
    this.hint.textContent = (this.fineControlActive?'Maniobra fina · velocidad reducida · ':'')+'Mantén pulsadas las flechas y la hidráulica · Holograma: Shift+G · Tab: cursor / mirada · Esc: liberar mouse';
    this.viewButton.controlLabel.textContent = this.viewIndex ? 'Seguir' : 'Cabina';
    this.actionButtons.get('mode').controlLabel.textContent = 'Sticks ' + (this.mode + 1);
    const direction=this.actionButtons.get('driveDirection');if(direction)direction.controlLabel.textContent='RV '+(this.xrDriveDirection<0?'Reversa R':'Avance D');
    this.actionButtons.get('holographicGuide').controlLabel.textContent = 'Holo ' + (this.holographicGuide.enabled ? 'ON' : 'OFF');
    this.dockingButton.setAttribute('aria-pressed', String(this.docking.visible)); this.forkCameraButton.setAttribute('aria-pressed', String(this.docking.cameraEnabled));
    const supported = new Set(this.definitions().map(value => value.action));
    const active = {powerOn: v.powered, powerOff: !v.powered, start: v.running && !v.paused && !v.emergency, pause: v.paused, parkingBrake: v.parkingBrake, lights: v.lights, emergency: v.emergency, holographicGuide: this.holographicGuide.enabled, rearView: this.docking.forkCamera.selectedFeed === 'mirror'};
    const related = {alignHeight: ['liftUp', 'liftDown'], alignYaw: ['steerLeft', 'steerRight'], alignLateral: this.features().sideShift ? ['sideLeft', 'sideRight'] : ['steerLeft', 'steerRight']};
    this.controlButtons.forEach((button, action) => {
      button.hidden = !supported.has(action);
      button.disabled = this.blocked() || ['depositIntent', 'release'].includes(action) && !vehicle.entry;
      button.dataset.recommended = String(!!next.canAct && (next.action === action || (related[next.action] || []).includes(action)));
      if (action in active) button.setAttribute('aria-pressed', String(!!active[action]));
    });
    this.cargoGroup.heading.textContent = this.features().hitch && !this.features().forks && !this.features().platform ? 'Remolque' : 'Carga y horquillas';
    this.quickEmergency.disabled = this.blocked(); this.quickEmergency.setAttribute('aria-pressed', String(!!v.emergency)); this.applyControlSections();
    this.updateDeviceBindings(deviceState);
    if (this.worldPanel) this.paintWorldPanel();
  }
  buildWorldPanel(record=this.record()) {
    if(this.worldPanel){this.paintWorldPanel(record);return;}
    if (!this.document || !this.document.createElement) return;
    const canvas = this.document.createElement('canvas'); canvas.width = 1024; canvas.height = 640; const context = canvas.getContext && canvas.getContext('2d'); if (!context) return;
    const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding; texture.generateMipmaps = false; texture.minFilter = THREE.LinearFilter;
    const plane = new THREE.Mesh(new THREE.PlaneBufferGeometry(.82, .512), new THREE.MeshBasicMaterial({map: texture}));
    plane.name = 'Consola de conducción'; plane.userData.editorRuntimeHelper = true;
    plane.visible = !!this.ctx.vrMode; this.seat.add(plane);
    const panel = this.worldPanel = {plane, context, texture, actions: [], regions: [], hovers: new Map(), signature: ''};
    const regionAt = hit => {
      if (!hit?.uv) return null;
      const x = hit.uv.x * canvas.width, y = (1 - hit.uv.y) * canvas.height;
      return panel.regions.find(region => x >= region.x && x < region.x + region.w && y >= region.y && y < region.y + region.h);
    };
    const hover = (hit, controller) => {
      const action = regionAt(hit)?.action;
      if (panel.hovers.get(controller) === action) return;
      if (action) panel.hovers.set(controller, action); else panel.hovers.delete(controller);
      this.hudUpdated = -Infinity;
    };
    const name = this.simulation.statePrefix + 'vehicle-driving-panel', state = {colliderMesh: plane, handTouchable: true, controller: 'both', raycaster: true, consumeSelect: true, mergeSelection: true, captureSelect: true,
      isSelectable: (hit, controller) => !!this.id && !!this.ctx.vrMode && plane.visible && !this.blocked() && this.panelSelectable(controller) && (!hit || !!regionAt(hit)),
      onHover: (hit, pressed, controller) => hover(hit, controller),
      onHoverLeave: (hit, pressed, controller) => hover(null, controller),
      onSelectStart: (hit, controller) => {
        const region = regionAt(hit);
        if (!region || !state.isSelectable(hit, controller)) return;
        const data = this.ctx.raycontrol?.controllers?.find(value => value.controller === controller);
        const pad = data && this.padState.get(data.inputSource);
        if (pad) pad.armed = false;
        const definition = VehicleControlGuide.actions.find(value => value.action === region.action);
        if (definition?.continuous) this.touches.set(controller, definition.code);
        else if (this.command(region.action, controller) === false) return;
        if (this.id && this.worldPanel === panel) {
          panel.pressFeedback = {action: region.action, until: (this.simulation.time || 0) + .42};
          this.hudUpdated = -Infinity;
          this.paintWorldPanel();
        }
      },
      onSelectEnd: (hit,controller)=>this.touches.delete(controller),
      onSelectCancel: (hit,controller)=>this.touches.delete(controller)};
    const input = this.ctx.raycontrol; if (input) { input.addState(name, state); input.activateState(name); this.worldState = {name, state}; }
    this.paintWorldPanel(record);
  }
  paintWorldPanel(record=this.record()) {
    const panel = this.worldPanel; if (!panel || !record) return;
    const v = this.state(record), next = this.nextStep || {}, full = this.worldPage === 'controls';
    const adjustableSeat = this.ctx.vrMode && !!this.seatAdjustment;
    const now = this.simulation.time || 0, triggerDrive = this.triggerDrive(), reverse = this.xrDriveDirection < 0;
    const gearMessage = this.gearNotice?.until > now ? this.gearNotice.message : '';
    const pressed = panel.pressFeedback?.until > now ? panel.pressFeedback.action : '';
    const hovered = new Set(panel.hovers.values());
    const signature = [v.actualSpeed, v.lift, v.loadKg, v.parkingBrake, v.powered, v.running, v.paused, v.emergency, v.operatorInterlock&&v.operatorInterlock.actionId, v.operatorInterlock&&v.operatorInterlock.label, next.stage, next.instruction, next.reason, next.action, this.mode, this.xrControlMode, this.xrDriveDirection, this.worldPage, this.operatorIntent, this.docking.visible, this.docking.cameraEnabled, this.docking.forkCamera.selectedFeed, this.holographicGuide.enabled, this.holographicGuide.getState().targetId, adjustableSeat, gearMessage, pressed, ...hovered].map(value => typeof value === 'number' ? value.toFixed(1) : value).join('|');
    if (panel.signature === signature) return; panel.signature = signature;
    const needsStart=!v.powered||!v.running||v.paused||v.parkingBrake;
    panel.plane.scale.setScalar(full ? 1 : .68); this.placeCabPanel(panel.plane,this.ctx.vrMode&&!full&&needsStart&&!v.operatorInterlock?[0,-.30,.9]:this.cabPanelLayout().controls);
    const c = panel.context, text = (value, x, y, width, size = 25, lines = 2) => {
      c.font = size + 'px sans-serif'; const words = String(value || '').split(/\s+/); let line = '', row = 0;
      words.forEach(word => { const candidate = line ? line + ' ' + word : word; if (line && (c.measureText ? c.measureText(candidate).width : candidate.length * size * .54) > width) { if (row < lines) c.fillText(line, x, y + row * (size + 6)); row++; line = word; } else line = candidate; });
      if (row < lines) c.fillText(line, x, y + row * (size + 6));
    };
    c.fillStyle = '#0b1d28'; c.fillRect(0, 0, 1024, 640); c.fillStyle = '#8ce4d3'; text(full ? 'MANDOS DEL VEHÍCULO' : 'CABINA · ' + (this.xrControlMode === 'cab' ? 'MANDOS FÍSICOS' : 'STICKS ALTERNATIVOS'), 28, 43, triggerDrive ? 660 : 950, 29, 1);
    const gearColor = reverse ? '#ffe0a0' : '#9cebd9';
    if (triggerDrive) {
      c.fillStyle = gearColor; c.fillRect(710, 11, 286, 53);
      c.fillStyle = '#0b2531'; text(reverse ? 'R · REVERSA' : 'D · AVANCE', 730, 50, 244, 34, 1);
    }
    c.fillStyle = '#eff6fb'; text(Number(v.actualSpeed || 0).toFixed(2) + ' m/s · ' + Number(v.loadKg || 0).toFixed(0) + ' kg · ' + (v.enabled===false ? 'PREPARACIÓN PENDIENTE' : !v.powered ? 'APAGADO' : v.emergency ? 'EMERGENCIA' : v.running ? 'MARCHA' : 'PARADO') + ' · Freno ' + (v.parkingBrake ? 'P' : 'libre'), 28, 81, 965, 25, 1);
    c.fillStyle = '#f1d286'; text(next.title || 'Siguiente paso', 28, 120, 960, 26, 1);
    c.fillStyle = '#edf5f8'; text(next.instruction, 28, 154, 955, 24, full ? 1 : 2);
    if (!full&&!needsStart) { c.fillStyle = '#a9c5cf'; text(triggerDrive?'Gatillo derecho para acelerar. Izquierdo para frenar. Apunta y pulsa para usar los botones.':this.naturalLoads()?'Sticks: conducir e hidráulica. Horquillas: insertar y elevar; bajar hasta apoyar y retroceder.':this.xrControlMode === 'cab' ? 'Stick izquierdo: conducir. Gatillo izquierdo: frenar. A: tomar / colocar pallet.' : 'Sticks: conducir/hidráulica · GRIP der.: carga · GRIP izq.: frenar.', 28, 215, 960, 23, 3); }
    const definitions = this.definitions().filter(value => !value.continuous && !['view', 'cursor', 'driveDirection'].includes(value.action) && (value.action !== 'depositIntent' || record.components.vehicle.entry));
    const supported = new Set(definitions.map(value => value.action));
    const startAction=v.operatorInterlock?(!v.powered?'powerOn':!v.running||v.paused?'start':'parkingBrake'):'quickStart';
    let actions = full ? definitions.map(value => [value.action, value.label]) : [v.emergency?'resetEmergency':needsStart?startAction:'parkingBrake', record.components.vehicle.entry ? this.options.assistedLoads?'release':this.operatorIntent === 'deposit' ? 'release' : 'depositIntent' : 'pickup', 'emergency', 'exit'].filter(action => supported.has(action)).map(action => [action, VehicleControlGuide.actions.find(value => value.action === action).label]);
    if(this.options.assistedLoads)actions=actions.map(([action,label])=>[action,action==='pickup'?'Tomar pallet cercano':action==='release'?'Colocar en estantería':label]);
    if(v.operatorInterlock)actions=v.enabled===false&&!full?[['practicePreparation',v.operatorInterlock.label],['emergency','Emergencia'],['exit','Bajar del vehículo']]:[['practicePreparation',v.operatorInterlock.label]].concat(actions);
    const gears = [['gearForward','D · Avance'],['gearReverse','R · Reversa']];
    if (triggerDrive) actions.splice(full ? 0 : 1, 0, ...gears);
    else actions.push(['driveForward','Avanzar · mantener'],['driveReverse','Retroceder · mantener']);
    actions.push(['brake','Frenar · mantener']);
    if (adjustableSeat) actions.push(['adjustSeat', 'Ajustar asiento']);
    if (full || !adjustableSeat) actions.push(['xrControls', this.xrControlMode === 'cab' ? 'RV: Cabina → Sticks' : 'RV: Sticks → Cabina']);
    actions.push(['controls', full ? 'Volver a la cabina' : 'Todos los mandos']);
    panel.actions = actions; panel.regions = [];
    const launch=!full&&actions[0]&&actions[0][0]==='quickStart';
    if(launch){c.fillStyle='#19816c';c.fillRect(28,190,968,114);c.fillStyle='#ffffff';text('▶  ARRANCAR Y CONDUCIR',56,239,900,40,1);text('Enciende, habilita la marcha y libera el freno P',56,280,900,25,1);panel.regions.push({action:'quickStart',x:28,y:190,w:968,h:114});}
    const grid=launch?actions.slice(1):actions;
    const columns = 3, rows = Math.ceil(grid.length / columns), top = full ? 190 : 310, bottom = 590, height = (bottom - top) / rows, width = 1024 / columns;
    const active = {powerOn: v.powered, start: v.running && !v.paused && !v.emergency, parkingBrake: v.parkingBrake, lights: v.lights, emergency: v.emergency, holographicGuide: this.holographicGuide.enabled, rearView: this.docking.forkCamera.selectedFeed === 'mirror'};
    grid.forEach(([action, label], index) => {
      const x = index % columns * width + 12, y = top + Math.floor(index / columns) * height + 4, w = width - 24, h = height - 8;
      const selectedGear = action === (reverse ? 'gearReverse' : 'gearForward');
      panel.regions.push({action, x, y, w, h});
      c.fillStyle = selectedGear ? gearColor : action === pressed ? '#baf5e5' : action === 'emergency' ? '#763b41' : next.action === action && next.canAct ? '#655326' : active[action] ? '#226856' : hovered.has(action) ? '#3d6172' : '#254450'; c.fillRect(x, y, w, h);
      c.fillStyle = selectedGear || action === pressed ? '#0b2531' : '#edf7fa';
      text(action === 'mode' ? 'Hidráulica: ' + MODES[this.mode] : action === 'holographicGuide' ? 'Holograma ' + (active.holographicGuide ? 'ON' : 'OFF') : action === 'rearView' ? 'Retrovisor ' + (active.rearView ? 'ON' : 'OFF') : label, x + 14, y + Math.min(32, h * .56), w - 28, full ? 21 : 27, full ? 1 : 2);
    });
    c.fillStyle = gearMessage ? '#ffe0a0' : '#a9c5cf';
    text(gearMessage || (triggerDrive ? 'Detente, suelta el gatillo derecho y pulsa A o elige D/R en el panel.' : 'Apunta y pulsa el gatillo · Click del stick derecho: abrir mandos · B derecho: bajar detenido'), 28, 625, 970, 20, 1);
    panel.texture.needsUpdate = true;
  }
  removeWorldPanel() { const panel = this.worldPanel, input = this.ctx.raycontrol; if (this.worldState && input) { const {name,state}=this.worldState; if (input.deactivateState) input.deactivateState(name); if (input.removeState) input.removeState(name); else if (input.states&&input.states[name]===state) delete input.states[name]; } this.worldState=null; if (panel) { if (panel.plane.parent) panel.plane.parent.remove(panel.plane); panel.plane.geometry.dispose(); panel.plane.material.dispose(); panel.texture.dispose(); } this.worldPanel=null; }
  dispose() { this.unmount(true);this.removeWorldPanel(); if(this.externalPanel)this.externalPanel.dispose();this.externalPanel=null;if(this.externalInput)this.externalInput.dispose();this.externalInput=null;this.externalCommands.length=0;this.ctx.externalDevicePanelOpen=false; this.cab.dispose(); this.docking.dispose(); this.options.facilityView?.dispose?.(); this.holographicGuide.dispose(); this.frontVisibility.dispose(); this.listeners.forEach(off=>off()); this.listeners=[]; if (this.hud && this.hud.remove) this.hud.remove(); this.hud=null; if (this.ctx.vehicleDriving===this) delete this.ctx.vehicleDriving; }
}
