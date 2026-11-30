import * as THREE from 'three';
import {buildGuidanceTargets, guidanceTargetReady, guidanceForkBox, guidanceApproach, guidanceVisible, guidanceTraining, guidanceRoute, GUIDANCE_LIMIT, GUIDANCE_ROUTE_ARROWS} from './VehicleGuidancePlanner.js';
import {buildDropPlacement,dropTargetGeometry} from './VehicleDropPlacement.js';

const UP = new THREE.Vector3(0, 1, 0);
const COLORS = {ready: 0x70e3b1, near: 0xefc563, blocked: 0xf17f87, target: 0x6bdbe8};
const ROUTE_COLORS = {pickup: 0x39d9ed, drop: 0xffc34d};
const ROUTE_SEGMENTS = 64, ROUTE_VERTICES = ROUTE_SEGMENTS * 6 + GUIDANCE_ROUTE_ARROWS * 12;
const EMPTY_PATH = Object.freeze({points: Object.freeze([]), blocked: false, stop: null});
const targetColor = model => model.severity === 'ready' ? COLORS.ready : model.severity === 'blocked' ? COLORS.blocked : model.phase === 'pickup' ? ROUTE_COLORS.pickup : ROUTE_COLORS.drop;
const now = () => typeof performance === 'undefined' ? Date.now() : performance.now();
const helper = object => {object.userData.editorRuntimeHelper = true; object.userData.editorHelper = true; object.raycast = () => {}; return object;};
const empty = () => ({phase: 'inactive', title: 'Guía holográfica', instruction: 'Sube a un montacargas para ver los puntos de carga y descarga.',
  targetId: '', targetName: '', targets: [], distanceM: null, bearingDeg: null, bearingText: '', severity: 'near', ready: false, routeVerified: false,
  routeNote: 'Referencia local de alineación; revisa el pasillo. No es una ruta automática.', routePath: EMPTY_PATH});
const point = object => object.getWorldPosition(new THREE.Vector3());
// Signed horizontal bearing from the vehicle's actual world +Z. This is an
// orientation hint, never a navigable path or an instruction to turn blindly.
const bearing = (record, matrix, bounds) => {
  if (!matrix || !bounds) return {bearingDeg: null, bearingText: ''};
  record.object.updateWorldMatrix(true, false);
  const offset = bounds.getCenter(new THREE.Vector3()).applyMatrix4(matrix).sub(point(record.object));
  if (Math.hypot(offset.x, offset.z) < .05) return {bearingDeg: 0, bearingText: 'Al frente'};
  const forward = new THREE.Vector3(0, 0, 1).transformDirection(record.object.matrixWorld);
  const angle = Math.atan2(offset.x, offset.z) - Math.atan2(forward.x, forward.z);
  const degrees = Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI, magnitude = Math.abs(degrees);
  return {bearingDeg: degrees, bearingText: magnitude <= 45 ? 'Al frente' : magnitude >= 135 ? 'Detrás del vehículo' : degrees > 0 ? 'A tu derecha' : 'A tu izquierda'};
};

/** Read-only world guidance: authored manual routes, checked physical
 * corridors and exact support ghosts. No motion, custody or headset edits. */
export default class VehicleHolographicGuide {
  constructor(driving) {
    this.driving = driving; this.ctx = driving.ctx; this.simulation = driving.simulation; this.enabled = true;
    this.lastUpdate = -Infinity; this.selectedId = ''; this.state = empty(); this.targets = []; this.dropPlacement = null; this.dropSelection = null;
    this.stats = {updates: 0, allocations: 0, geometries: 0, materials: 0, targets: 0, visible: false, dropDrawCalls:0, maxTargets: GUIDANCE_LIMIT};
  }
  mount(record) {
    this.unmount(); record = record || this.driving.record(); if (!record) return;
    this.recordId = record.id; this.previousEntry = record.components.vehicle.entry;
    this.lastProduct = this.previousEntry && this.previousEntry.product; this.lastUpdate = -Infinity; this.update(true);
  }
  create() {
    if (this.root) return;
    const parent = this.ctx.editor && this.ctx.editor.hooks && this.ctx.editor.hooks.renderScene || this.ctx.renderScene || this.ctx.scene;
    if (!parent || !parent.add) return;
    this.root = helper(new THREE.Group()); this.root.name = 'Guía holográfica de carga y descarga'; this.root.matrixAutoUpdate = false; parent.add(this.root);
    // Floor navigation is independent of the near-pallet transparency mode.
    // Hiding the chassis hologram must not erase the route to its next task.
    this.routeRoot = helper(new THREE.Group()); this.routeRoot.name = 'Ruta manual · recogida y entrega'; this.routeRoot.matrixAutoUpdate = false; parent.add(this.routeRoot);
    this.geometries = new Set(); this.materials = new Set();
    const box = new THREE.BoxBufferGeometry(1, 1, 1), edges = new THREE.EdgesGeometry(box), plane = new THREE.PlaneBufferGeometry(1, 1);
    [box, edges, plane].forEach(value => this.geometries.add(value));
    this.palette = {};
    Object.keys(COLORS).forEach(key => {
      const line = new THREE.LineBasicMaterial({color: COLORS[key], transparent: true, opacity: key === 'target' ? .65 : .98, depthTest: true, depthWrite: false, toneMapped: false});
      const fill = new THREE.MeshBasicMaterial({color: COLORS[key], transparent: true, opacity: key === 'target' ? .025 : .045, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1});
      line.color.convertSRGBToLinear(); fill.color.convertSRGBToLinear();
      this.palette[key] = {line, fill}; this.materials.add(line); this.materials.add(fill);
    });
    this.markers = [];
    for (let index = 0; index < GUIDANCE_LIMIT; index++) {
      const node = helper(new THREE.LineSegments(edges, this.palette.target.line)); node.visible = false; this.root.add(node); this.markers.push(node);
    }
    this.selected = helper(new THREE.Group()); this.root.add(this.selected);
    this.outline = helper(new THREE.LineSegments(edges, this.palette.near.line)); this.selected.add(this.outline);
    this.fill = helper(new THREE.Mesh(plane, this.palette.near.fill)); this.fill.rotation.x = -Math.PI / 2; this.selected.add(this.fill);
    // Expected fork positions are wire outlines, leaving the actual opaque
    // steel/amber entry tines readable instead of tinting them with solid boxes.
    this.forks = [-1, 1].map(() => {const mesh = helper(new THREE.LineSegments(edges, this.palette.near.line)); this.root.add(mesh); return mesh;});
    // Two bounded layers draw a continuous, outlined corridor and directional
    // chevrons. Buffers are allocated once; updates only replace numeric data.
    this.routeMaterial = new THREE.MeshBasicMaterial({color: 0xffffff, vertexColors: THREE.VertexColors, transparent: true, opacity: .98, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide});
    this.routeBorderMaterial = new THREE.MeshBasicMaterial({color: 0x10252e, transparent: true, opacity: .94, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide});
    this.routeBorderMaterial.color.convertSRGBToLinear();
    this.materials.add(this.routeMaterial); this.materials.add(this.routeBorderMaterial);
    this.dropMaterial = new THREE.MeshBasicMaterial({color:ROUTE_COLORS.drop,transparent:false,depthTest:true,depthWrite:false,toneMapped:false});this.dropMaterial.color.convertSRGBToLinear();this.materials.add(this.dropMaterial);
    this.dropMarker = helper(new THREE.Group());this.selected.add(this.dropMarker);
    // Eight corner bars plus three arrow bars share two fixed instanced draws,
    // rather than introducing twenty-two draw calls into a compact XR scene.
    this.dropBorder = helper(new THREE.InstancedMesh(box,this.routeBorderMaterial,11));this.dropAccent = helper(new THREE.InstancedMesh(box,this.dropMaterial,11));
    // Three r112 has no InstancedMesh.dispose(). Register its two buffers on
    // the owned geometry so the normal geometry disposal releases them too.
    box.setAttribute('dropBorderInstanceMatrix',this.dropBorder.instanceMatrix);box.setAttribute('dropAccentInstanceMatrix',this.dropAccent.instanceMatrix);
    [this.dropBorder,this.dropAccent].forEach(mesh=>{mesh.frustumCulled=false;this.dropMarker.add(mesh);});
    this.dropCorners = [[-1,-1],[1,-1],[1,1],[-1,1]];this.dropArrow = ['stem','left','right'];
    this.dropTransform = new THREE.Matrix4();this.dropPosition = new THREE.Vector3();this.dropScale = new THREE.Vector3();this.dropRotation = new THREE.Quaternion();this.dropEuler = new THREE.Euler();
    const routeGeometry = colored => {const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(ROUTE_VERTICES * 3), 3)); if (colored) geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(ROUTE_VERTICES * 3), 3)); geometry.setDrawRange(0, 0); this.geometries.add(geometry); return geometry;};
    this.routeBorder = helper(new THREE.Mesh(routeGeometry(false), this.routeBorderMaterial)); this.routeRoot.add(this.routeBorder);
    this.arrows = helper(new THREE.Mesh(routeGeometry(true), this.routeMaterial)); this.routeArrows = this.arrows; this.routeRoot.add(this.arrows);
    const stopGeometry = new THREE.BufferGeometry(), stopVertices = [], stopColors = [], stopColor = new THREE.Color(COLORS.blocked).convertSRGBToLinear();
    for (const angle of [-Math.PI / 4, Math.PI / 4]) {
      const x = Math.cos(angle) * .42, z = Math.sin(angle) * .42, nx = -Math.sin(angle) * .065, nz = Math.cos(angle) * .065;
      for (const value of [[-x + nx, -z + nz], [x + nx, z + nz], [x - nx, z - nz], [-x + nx, -z + nz], [x - nx, z - nz], [-x - nx, -z - nz]]) {stopVertices.push(value[0], 0, value[1]); stopColors.push(stopColor.r, stopColor.g, stopColor.b);}
    }
    stopGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stopVertices, 3)); stopGeometry.setAttribute('color', new THREE.Float32BufferAttribute(stopColors, 3)); this.geometries.add(stopGeometry);
    this.stopMarker = helper(new THREE.Mesh(stopGeometry, this.routeMaterial)); this.stopMarker.visible = false; this.routeRoot.add(this.stopMarker);
    this.routeColors = {pickup: new THREE.Color(ROUTE_COLORS.pickup).convertSRGBToLinear(), drop: new THREE.Color(ROUTE_COLORS.drop).convertSRGBToLinear()};
    const dom = this.driving.document;
    if (dom && dom.createElement) {
      const canvas = dom.createElement('canvas'); canvas.width = 512; canvas.height = 160;
      const context = canvas.getContext && canvas.getContext('2d');
      if (context && context.fillText && context.fillRect && context.clearRect) {
        this.labelCanvas = canvas; this.labelContext = context; this.labelTexture = new THREE.CanvasTexture(canvas); this.labelTexture.encoding = THREE.sRGBEncoding;
        this.labelTexture.minFilter = THREE.LinearFilter; this.labelTexture.generateMipmaps = false;
        const material = new THREE.MeshBasicMaterial({map: this.labelTexture, transparent: true, depthTest: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide}); this.materials.add(material);
        this.label = helper(new THREE.Mesh(plane, material)); this.label.scale.set(1.45, .45, 1); this.root.add(this.label);
      }
    }
    this.stats.allocations++; this.stats.geometries = this.geometries.size; this.stats.materials = this.materials.size;
  }
  setEnabled(value) {this.enabled = !!value; if (!this.enabled) {if(this.root)this.root.visible = false;this.stats.dropDrawCalls=0;} this.update(true); return this.enabled;}
  setTarget(id) {
    if (typeof id === 'string' && id && !this.targets.some(target => target.id === id)) {const compatible = this.targets.find(target => target.kind === 'drop' && 'drop:'+target.targetId === id && target.allowed); if (compatible) id = compatible.id;}
    if (typeof id !== 'string' || id && !this.targets.some(target => target.id === id)) return false;
    if (id !== this.selectedId || !id) this.dropSelection = null;
    this.selectedId = id; this.update(true); return true;
  }
  selectTarget(id) {return this.setTarget(id);}
  nextTarget() {const targets = this.targets.filter(target => target.allowed); if (!targets.length) return false; const index = targets.findIndex(target => target.id === this.selectedId); return this.setTarget(targets[(index + 1) % targets.length].id);}
  getTargets() {return this.state.targets;}
  getState() {return this.state;}
  getDropPlacement() {
    const record = this.driving.record && this.driving.record(), product = record && record.components.vehicle.entry && record.components.vehicle.entry.product;
    if (!this.dropPlacement || !product || !this.currentTarget || this.currentTarget.product !== product) return null;
    product.object.updateWorldMatrix(true,false);
    const geometry = dropTargetGeometry(this.simulation,this.currentTarget,product), targetMoved = geometry && (!this.dropPlacement.matrix || typeof this.dropPlacement.matrix.equals !== 'function' || !this.dropPlacement.matrix.equals(geometry.matrix));
    const moved = !this.dropPlacement.actualMatrix || typeof this.dropPlacement.actualMatrix.equals !== 'function' || !this.dropPlacement.actualMatrix.equals(product.object.matrixWorld), blocked = this.driving.blocked && this.driving.blocked();
    if (moved || targetMoved || blocked || this.dropPlacement.speedMps !== record.components.vehicle.actualSpeed) {
      const snapshot = Object.assign({},this.dropSnapshot,{ready:false,reason:'La carga o el vehículo cambió: espera la comprobación física del apoyo.'});
      this.dropPlacement = buildDropPlacement(this.driving,record,this.currentTarget,snapshot);
      this.state = Object.freeze(Object.assign({},this.state,{dropPlacement:this.dropPlacement,ready:false,severity:'near'}));
    }
    return this.dropPlacement;
  }
  transition(record) {
    const v = record.components.vehicle, entry = v.entry, api = this.simulation.vehicleRuntime;
    if (this.previousEntry && !entry && this.lastProduct && this.lastProduct.object.parent) {
      this.dropSelection = this.dropPlacement = this.dropSnapshot = null;
      this.withdraw = {product: this.lastProduct, name: this.lastTargetName || 'Pallet depositado'}; this.depart = null; this.selectedId = '';
    } else if (!this.previousEntry && entry) {
      this.dropSelection = this.dropPlacement = this.dropSnapshot = null;
      const current = this.currentTarget;
      const source = current && this.simulation.records.get(current.targetId), component = source && source.components;
      const structure = component && (component.conveyor || component.source || component.processor || component.palletQueue || component.vehicle && component.vehicle.config.family === 'cart');
      // A free pallet already rests in open floor space: lifting it does not
      // require a forced reverse manoeuvre. A station/cart does need withdrawal
      // before lowering to transport height, otherwise it may trap the forks.
      this.depart = structure ? {origin: point(record.object), yaw: current && current.dock ? current.dock.yaw : Math.atan2(new THREE.Vector3(0, 0, 1).transformDirection(record.object.matrixWorld).x, new THREE.Vector3(0, 0, 1).transformDirection(record.object.matrixWorld).z), name: current && current.name || 'Origen', matrix: current && current.matrix && current.matrix.clone(), bounds: current && current.bounds && current.bounds.clone()} : null;
      this.selectedId = ''; this.withdraw = null;
    }
    if (entry) this.lastProduct = entry.product;
    if (this.withdraw) {
      const product = this.withdraw.product; product.object.updateWorldMatrix(true, false);
      const box = product.bounds.clone().applyMatrix4(product.object.matrixWorld).expandByScalar(.025), fork = guidanceForkBox(api, record);
      if (!guidanceVisible(product.object) || !fork || !box.intersectsBox(fork)) this.withdraw = null;
    }
    if (this.depart) {
      const reverse = new THREE.Vector3(-Math.sin(this.depart.yaw), 0, -Math.cos(this.depart.yaw));
      if (point(record.object).sub(this.depart.origin).dot(reverse) >= Math.min(.85, v.config.forkLength * .8)) this.depart = null;
    }
    this.previousEntry = entry;
  }
  update(force = false, snapshot = null) {
    const record = this.driving.record && this.driving.record(), blocked = this.driving.blocked && this.driving.blocked();
    if (!record || record.id !== this.recordId || blocked || this.ctx.editor && this.ctx.editor.active) {
      if (this.root) this.root.visible = false; if (this.routeRoot) this.routeRoot.visible = false; this.stats.visible = false; this.stats.dropDrawCalls=0; return this.state;
    }
    const runtimeAPI = this.simulation && this.simulation.vehicleRuntime;
    if (!runtimeAPI || !['rig','capacity','getDockingState','operational','pickupDock','missionDestination','dropDock'].every(name => typeof runtimeAPI[name] === 'function') || !runtimeAPI.rig(record) || !runtimeAPI.rig(record).forks || record.components.vehicle.config.family === 'cart') {
      if (this.root) this.root.visible = false; if (this.routeRoot) this.routeRoot.visible = false; this.stats.visible = false; this.stats.dropDrawCalls=0;
      this.state = Object.assign(empty(), {phase: 'unavailable', title: 'Guía de horquillas no disponible', instruction: 'Este equipo no dispone de un sistema de horquillas compatible.'}); return this.state;
    }
    // Hologram visibility is independent from the live navigation model used
    // by the installation map. Keep targets/custody/routes fresh when hidden.
    if (this.enabled && !this.root) this.create();
    if (this.root) this.root.visible = this.enabled; this.stats.visible = !!(this.enabled && this.root);
    const time = now(), api = this.simulation.vehicleRuntime, v = record.components.vehicle, entryChanged = v.entry !== this.previousEntry;
    if (!force && !entryChanged && time - this.lastUpdate < 200) {
      if (this.state.ready && Math.abs(record.components.vehicle.actualSpeed) > .06) {this.state = Object.assign({}, this.state, {ready: false, severity: 'near', instruction: 'Detén el vehículo antes de manipular la carga.'}); this.color('near');}
      return this.state;
    }
    this.lastUpdate = time; this.stats.updates++;
    const wantedPhase = v.entry ? 'drop' : 'pickup';
    // A monitor snapshot can be stale even within the same phase after moving
    // or changing fork height. Each 5Hz planning tick reads current geometry,
    // unless its caller explicitly supplies a compatible fresh snapshot.
    if (!snapshot || snapshot.phase !== wantedPhase) snapshot = api.getDockingState(record);
    this.transition(record); this.targets = buildGuidanceTargets(this.driving, record, GUIDANCE_LIMIT, this.dropSelection);
    const chosen = this.targets.find(target => target.id === this.selectedId) || this.dropSelection && this.targets.find(target => target.id === this.dropSelection.id) || this.targets.find(target => target.preferred && target.allowed) || this.targets.find(target => target.allowed) || this.targets[0];
    this.currentTarget = chosen || null;
    if (v.entry && chosen && chosen.kind === 'drop' && Number.isInteger(chosen.slotIndex)) this.dropSelection = {id:chosen.id,targetId:chosen.targetId,slotIndex:chosen.slotIndex,locationCode:chosen.locationCode,product:v.entry.product};
    this.dropSnapshot = snapshot; this.dropPlacement = v.entry && chosen ? buildDropPlacement(this.driving,record,chosen,snapshot) : null;
    const ready = this.dropPlacement ? this.dropPlacement.physicallyReady : !!(chosen && guidanceTargetReady(snapshot, chosen) && api.operational(v) && Math.abs(v.actualSpeed) <= .06);
    const phase = v.entry ? 'drop' : 'pickup', mission = guidanceTraining(this.driving, record);
    const targets = this.targets.map(target => Object.freeze({id: target.id, name: target.name, kind: target.kind, allowed: target.allowed, reason: target.reason, distanceM: target.distanceM}));
    const selection = this.targets[0], candidateCount = selection && selection.candidateCount || 0, selectionLimit = selection && selection.selectionLimit || GUIDANCE_LIMIT;
    let model = Object.assign(empty(), {phase, targets: Object.freeze(targets), candidateCount, selectionLimit, selectionLimited: candidateCount > selectionLimit, targetId: chosen && chosen.id || '', physicalTargetId: chosen && chosen.targetId || '', explicitTarget: !!this.selectedId, targetMatchesSnapshot: ready, targetName: chosen && chosen.name || '', distanceM: chosen ? chosen.distanceM : null,
      title: chosen ? (phase === 'drop' ? 'Descargar en ' : 'Recoger en ') + chosen.name : phase === 'drop' ? 'Sin destino compatible disponible' : 'Esperando un pallet accesible',
      instruction: chosen ? chosen.allowed ? ready ? phase === 'drop' ? 'Apoyo confirmado. Baja hasta que el pallet descanse y retira las horquillas lentamente.' : record.components.vehicle.config.naturalHandling!==false?'Ambas horquillas insertadas. Eleva suavemente para tomar el peso y retira la carga del origen.':'Ambas horquillas apoyadas. Confirma la toma; después retira la carga del origen.' : phase === 'drop' ? 'Conduce a baja altura hacia el destino marcado. Alinea y baja hasta confirmar el apoyo.' : 'Aproxímate al frente del pallet marcado. Alinea ambas entradas con la cámara y avanza lentamente.' : chosen.reason : phase === 'drop' ? 'Conserva la carga. Espera un receptor libre compatible; el suelo no se presenta como destino autorizado.' : 'Espera al robot o a que se detenga la banda. Sólo se indican pallets compatibles.',
      severity: ready ? 'ready' : this.dropPlacement && this.dropPlacement.canAlign ? 'near' : chosen && !chosen.allowed ? 'blocked' : 'near', ready,dropPlacement:this.dropPlacement});
    if (this.dropPlacement) model.instruction = this.dropPlacement.instruction;
    if (!this.dropPlacement && chosen && chosen.allowed && snapshot && ((phase === 'drop' && snapshot.destination && snapshot.destination.id === chosen.targetId) || phase === 'pickup' && snapshot.targetId === chosen.targetId) && !ready) model.instruction = snapshot.reason || model.instruction;
    if (this.withdraw) model = Object.assign(model, {phase: 'withdraw', title: 'Pallet depositado: retira las horquillas', instruction: 'Retrocede lentamente hasta sacar ambas horquillas; comprueba el pasillo antes de buscar otra carga.', targetName: this.withdraw.name, distanceM: null, targets: [], ready: false, severity: 'near'});
    else if (this.depart) model = Object.assign(model, {phase: 'withdraw-source', title: 'Pallet sujeto: retira del origen', instruction: 'Retrocede lentamente manteniendo la carga por encima del apoyo. Cuando esté libre, bájala a altura de transporte.', targetName: this.depart.name, distanceM: Math.max(0, Math.min(.85, v.config.forkLength * .8) - point(record.object).sub(this.depart.origin).dot(new THREE.Vector3(-Math.sin(this.depart.yaw),0,-Math.cos(this.depart.yaw)))), ready: false, severity: 'near'});
    const marked = this.withdraw ? {matrix: this.withdraw.product.object.matrixWorld, bounds: this.withdraw.product.bounds} : this.depart || chosen;
    Object.assign(model, bearing(record, marked && marked.matrix, marked && marked.bounds));
    // A physically safe pickup or delivery may use another driven approach.
    // Retain actual waypoint progress, but stop routing a docked learner back
    // through missed advisory arrows instead of showing the ready maneuver.
    const dockedAdvisory = !!(mission && (mission.pickupRouteAdvisory && mission.phase === 'pickup' || mission.dropRouteAdvisory && mission.phase === 'drop') && ready && !mission.routeFault);
    // The public free-play cab and standalone XR keep a 2D orientation map.
    // Sweeping a whole advisory itinerary while boarding blocks the controls;
    // actual pickup/drop collision checks and native mission progress stay live.
    const lightweightGuide=!!(this.driving.options&&this.driving.options.lightweightCab||this.ctx.vrMode&&this.ctx.graphics&&this.ctx.graphics.hints&&this.ctx.graphics.hints.standaloneXR);
    if(lightweightGuide&&model.phase==='pickup'&&chosen&&chosen.allowed&&!ready)model.instruction='Acerca las horquillas al frente del pallet y confirma la toma cuando esté detenido.';
    if (!lightweightGuide && chosen && chosen.allowed && !this.withdraw && !this.depart && !dockedAdvisory) {
      const origin=point(record.object), target=chosen.dock?.position;
      const stamp=[chosen.id,mission?.phase,mission?.waypointIndex,v.entry,v.blocked,this.ctx.editor?.changeVersion];
      const previous=this.routeCache, pose=record.object.quaternion;
      const reusable=!force&&this.driving.options?.schematicPlan&&previous&&time-previous.time<500
        && stamp.every((value,index)=>value===previous.stamp[index])
        && origin.distanceToSquared(previous.origin)<.16&&pose.angleTo(previous.pose)<.12
        && Math.abs(v.pose.lift-previous.lift)<.08&&(!target&&!previous.target||target&&previous.target&&target.distanceToSquared(previous.target)<.01);
      if(reusable)this.route=previous.route;
      else{
        this.route=guidanceRoute(this.driving,record,mission,chosen);
        this.routeCache={time,stamp,origin,pose:pose.clone(),lift:v.pose.lift,target:target?.clone(),route:this.route};
      }
    } else this.route=this.routeCache=null;
    if (mission && mission.routeFault) this.route = Object.assign({distanceM: 0, index: mission.waypointIndex || 0, total: Array.isArray(mission.route) ? mission.route.length : 0}, this.route || {}, {
      arrows: [], points: [], blockedAt: point(record.object).setY(v.originWorld.y + .035), blocked: true, clear: false, note: mission.status || 'Vuelve al último punto válido y recorre las flechas conduciendo.'});
    model.routePath = this.route ? Object.freeze({points: Object.freeze((this.route.points || []).map(value => Object.freeze(value.toArray()))), blocked: !!this.route.blocked, dockingLimit:!!this.route.dockingLimit, stop: this.route.blockedAt ? Object.freeze(this.route.blockedAt.toArray()) : null}) : EMPTY_PATH;
    if (!mission && this.route) Object.assign(model, {routeVerified: !!(this.route.clear && !this.route.blocked), routeNote: this.route.note, routeBlocked: !!this.route.blocked});
    if (mission) {
      const feedback = mission.feedback;
      if (feedback && feedback.id !== this.feedbackId) { this.feedbackId = feedback.id; this.feedbackUntil = time + 5000; }
      Object.assign(model, {taskId: mission.taskId, missionTitle: mission.title || '', completed: mission.completed, total: mission.total,
        stage: mission.stage, stageTitle: mission.stageTitle, score: mission.score, scoreMax: mission.scoreMax, feedback: mission.feedback,
        feedbackVisible: !!(feedback && this.feedbackUntil > time),
        locationCode: chosen && chosen.locationCode || mission.phase === 'pickup' && mission.sourceLocationCode || mission.locationCode || '',
        explicitTarget: true, routeProgress: Object.freeze({index: mission.waypointIndex || 0, total: Array.isArray(mission.route) ? mission.route.length : 0}),
        routeComplete: !!mission.routeComplete, routeDistanceM: this.route ? this.route.distanceM : 0, routeClear: !!(this.route && this.route.clear), routeBlocked: !!(this.route && this.route.blocked),
        routeVerified:!!(this.route&&this.route.points&&this.route.points.length>1),
        routeNote: this.route ? this.route.note : 'Ruta guiada manual · sigue la misión y comprueba el entorno.'});
      if (mission.phase === 'complete') Object.assign(model, {phase: 'complete', title: 'Misiones completadas', instruction: mission.status || 'Todas las entregas y retiradas han sido comprobadas.', ready: false, severity: 'ready', targets: []});
      else if (mission.phase === 'error') Object.assign(model, {phase: 'error', title: 'Revisar la misión', instruction: mission.status || 'La misión no tiene una configuración válida.', ready: false, severity: 'blocked', targets: []});
      else if (this.route && this.route.blocked) Object.assign(model, {ready: false, severity: 'blocked', instruction: this.route.note});
    }
    if (model.selectionLimited) model.routeNote = 'Selección local: hasta ' + selectionLimit + ' candidatos cercanos; acércate al equipo deseado. ' + model.routeNote;
    if ((!api.operational(v) || v.parkingBrake || v.emergency) && !['complete', 'error'].includes(model.phase) && !(mission && mission.routeFault)) {model.ready = false; model.severity = 'blocked'; model.instruction = v.emergency ? 'Rearma la emergencia y comprueba el entorno.' : !v.powered ? 'Enciende el vehículo para empezar.' : !v.running ? 'Habilita la marcha y revisa el pasillo.' : 'Libera el freno de estacionamiento cuando el pasillo esté libre.';}
    this.state = Object.freeze(model); this.lastTargetName = chosen && chosen.name || this.lastTargetName;
    // A cold, hidden hologram only allocates geometry when a real route needs
    // drawing. Both layers share their bounded buffers and disposal lifecycle.
    if (!this.root && this.route && (this.route.points && this.route.points.length > 1 || this.route.blockedAt)) this.create();
    if (this.root) { this.root.visible = this.enabled; this.stats.visible = this.enabled; this.paint(record, chosen, model); }
    // Timestamp completion: an expensive tick must not make follow()/HUD run
    // that same planner again immediately because its start is already old.
    this.lastUpdate=now();return this.state;
  }
  color(severity, phase) {if (!this.palette) return; const accent = ROUTE_COLORS[phase || this.state.phase] || ROUTE_COLORS.drop; this.palette.near.line.color.setHex(accent).convertSRGBToLinear(); this.palette.near.fill.color.setHex(accent).convertSRGBToLinear(); this.palette.target.line.color.setHex(accent).convertSRGBToLinear(); const palette = this.palette[severity] || this.palette.near; this.outline.material = palette.line; this.fill.material = palette.fill; this.forks.forEach(fork => {fork.material = palette.line;});}
  paintArrows(values, points = [], phase = 'pickup') {
    const arrows = values.slice(0, GUIDANCE_ROUTE_ARROWS), path = points.slice(0, ROUTE_SEGMENTS + 1), color = this.routeColors[phase] || this.routeColors.pickup;
    const paint = (mesh, halfWidth, headWidth, headLength, thickness, offset) => {
      const geometry = mesh.geometry, attribute = geometry.attributes.position, colors = geometry.attributes.color; let count = 0;
      const vertex = (x, y, z) => {const at = count++ * 3; attribute.array[at] = x; attribute.array[at + 1] = y + offset; attribute.array[at + 2] = z; if (colors) {colors.array[at] = color.r; colors.array[at + 1] = color.g; colors.array[at + 2] = color.b;}};
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz); if (length < .01) continue;
        const nx = -dz / length * halfWidth, nz = dx / length * halfWidth;
        vertex(a.x + nx, a.y, a.z + nz); vertex(b.x + nx, b.y, b.z + nz); vertex(b.x - nx, b.y, b.z - nz);
        vertex(a.x + nx, a.y, a.z + nz); vertex(b.x - nx, b.y, b.z - nz); vertex(a.x - nx, a.y, a.z - nz);
      }
      // Open double-arm chevrons reveal the concrete between direction marks,
      // unlike solid triangles or a broad ribbon masking floor signage.
      arrows.forEach(value => {
        const x = value.position.x, y = value.position.y, z = value.position.z, fx = Math.sin(value.yaw), fz = Math.cos(value.yaw), rx = Math.cos(value.yaw), rz = -Math.sin(value.yaw);
        for (const side of [-1, 1]) {
          const ax = x + rx * headWidth * side - fx * headLength / 2, az = z + rz * headWidth * side - fz * headLength / 2, bx = x + fx * headLength / 2, bz = z + fz * headLength / 2;
          const dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz), nx = -dz / length * thickness, nz = dx / length * thickness;
          vertex(ax + nx,y,az + nz); vertex(bx + nx,y,bz + nz); vertex(bx - nx,y,bz - nz);
          vertex(ax + nx,y,az + nz); vertex(bx - nx,y,bz - nz); vertex(ax - nx,y,az - nz);
        }
      });
      attribute.needsUpdate = true; if (colors) colors.needsUpdate = true; geometry.setDrawRange(0, count); if (count) geometry.computeBoundingSphere(); mesh.visible = count > 0;
    };
    paint(this.routeBorder, .07, .32, .43, .073, 0); paint(this.arrows, .027, .28, .38, .037, .006);
    this.stats.routeArrows = arrows.length; this.stats.routeSegments = Math.max(0, path.length - 1); this.stats.routeDrawCalls = this.arrows.visible ? 2 : 0;
  }
  paintStatusLabel(record, model) {
    if (!this.label || !this.ctx.vrMode || !['complete', 'error'].includes(model.phase) || !Number.isFinite(model.total)) return;
    // Reuse the existing information label, not an invented cargo target.
    // Its anchor follows the physical chassis; tracked headset pose stays read-only.
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(record.object.matrixWorld), right = new THREE.Vector3(1, 0, 0).transformDirection(record.object.matrixWorld);
    this.label.visible = true; this.label.position.copy(point(record.object)).addScaledVector(forward, 2.5).addScaledVector(right, 1);
    this.label.position.y = record.components.vehicle.originWorld.y + 1.7;
    if (this.ctx.camera) this.label.lookAt(point(this.ctx.camera));
    const signature = ['status', model.phase, model.completed, model.total, model.instruction, model.score].join('|');
    if (signature === this.labelText) return;
    this.labelText = signature; const c = this.labelContext;
    c.clearRect(0, 0, 512, 160); c.fillStyle = '#0c202bdd'; c.fillRect(0, 0, 512, 160);
    c.fillStyle = '#' + targetColor(model).toString(16).padStart(6, '0'); c.font = 'bold 25px sans-serif'; c.fillText(model.title.slice(0, 35), 18, 40);
    c.fillStyle = '#e7f3f3'; c.font = '23px sans-serif'; c.fillText(model.completed + ' / ' + model.total + ' misiones' + (model.scoreMax > 0 ? ' · ' + model.score + '/' + model.scoreMax + ' pt' : ' verificadas'), 18, 85);
    c.font = '18px sans-serif'; c.fillText((model.instruction || '').slice(0, 49), 18, 130); this.labelTexture.needsUpdate = true;
  }
  paintDropMarker(bounds,model) {
    if (!this.dropMarker) return;
    const placement=model.dropPlacement;this.dropMarker.visible=!!(model.phase==='drop'&&placement&&placement.valid&&!this.withdraw&&!this.depart);
    this.stats.dropDrawCalls=this.dropMarker.visible?2:0;if (!this.dropMarker.visible) return;
    this.dropMaterial.color.setHex(placement.physicallyReady?COLORS.ready:placement.canAlign||placement.admissible?ROUTE_COLORS.drop:COLORS.blocked).convertSRGBToLinear();
    const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),arm=Math.max(.12,Math.min(.32,Math.min(size.x,size.z)*.3));
    let index=0;const place=(mesh,x,y,z,sx,sy,sz,angle)=>{this.dropPosition.set(x,y,z);this.dropScale.set(sx,sy,sz);this.dropEuler.set(0,0,angle||0);this.dropRotation.setFromEuler(this.dropEuler);this.dropTransform.compose(this.dropPosition,this.dropRotation,this.dropScale);mesh.setMatrixAt(index,this.dropTransform);};
    this.dropCorners.forEach(signs=>{const sx=signs[0],sz=signs[1],x=sx<0?bounds.min.x:bounds.max.x,z=sz<0?bounds.min.z:bounds.max.z;
      for(const axis of ['x','z']){const px=x+(axis==='x'?-sx*arm/2:0),pz=z+(axis==='z'?-sz*arm/2:0);place(this.dropBorder,px,bounds.min.y+.024,pz,axis==='x'?arm:.075,.018,axis==='z'?arm:.075,0);place(this.dropAccent,px,bounds.min.y+.028,pz,axis==='x'?arm:.038,.024,axis==='z'?arm:.038,0);index++;}});
    this.dropArrow.forEach(part=>{const x=center.x+(part==='left'?-.064:part==='right' ? .064 : 0),y=bounds.min.y+.65+(part==='stem'?0:-.18),z=bounds.min.z-.18,angle=part==='left' ? .7 : part==='right'?-.7:0,height=part==='stem' ? .32 : .2;place(this.dropBorder,x,y,z,.085,height,.085,angle);place(this.dropAccent,x,y,z+.004,.04,height,.04,angle);index++;});
    this.dropBorder.instanceMatrix.needsUpdate=this.dropAccent.instanceMatrix.needsUpdate=true;
  }
  paint(record, target, model) {
    const parent = this.root.parent; parent.updateWorldMatrix(true, false); this.root.matrix.getInverse(parent.matrixWorld); this.root.matrixWorldNeedsUpdate = true;
    this.routeRoot.matrix.copy(this.root.matrix); this.routeRoot.matrixWorldNeedsUpdate = true; this.routeRoot.visible = true;
    this.markers.forEach((marker, index) => {
      const candidate = this.targets[index]; marker.visible = !!(candidate && candidate.allowed && candidate.matrix && candidate !== target && !this.withdraw && !this.depart);
      if (!marker.visible) return;
      const size = candidate.bounds.getSize(new THREE.Vector3()), center = candidate.bounds.getCenter(new THREE.Vector3());
      marker.matrixAutoUpdate = false; marker.matrix.copy(candidate.matrix).multiply(new THREE.Matrix4().compose(center, new THREE.Quaternion(), size)); marker.matrixWorldNeedsUpdate = true;
    });
    const released = this.withdraw && this.withdraw.product;
    const matrix = released ? released.object.matrixWorld : this.depart ? this.depart.matrix : target && target.matrix, bounds = released ? released.bounds : this.depart ? this.depart.bounds : target && target.bounds;
    this.selected.visible = !!(matrix && bounds); this.forks.forEach(fork => {fork.visible = !!(target && target.allowed && target.dock && !this.withdraw && !this.depart);});
    // Desktop objectives live in their own panel; keep the work area clear.
    // An immersive headset still needs the spatial label because DOM is hidden.
    this.arrows.visible = this.routeBorder.visible = this.stopMarker.visible = false; this.arrows.geometry.setDrawRange(0, 0); this.routeBorder.geometry.setDrawRange(0, 0); this.stats.routeArrows = this.stats.routeSegments = this.stats.routeDrawCalls = 0; if (this.label) this.label.visible = this.selected.visible && !!this.ctx.vrMode;
    // Route visibility never depends on the proximity/alignment ghost. It can
    // also keep showing the clear leg when a target has no visible dock mesh.
    if (this.route && (this.route.arrows.length || this.route.points && this.route.points.length > 1)) this.paintArrows(this.route.arrows, this.route.points || [], model.phase);
    if (this.route && this.route.blocked && this.route.blockedAt) {this.stopMarker.visible = true; this.stopMarker.position.copy(this.route.blockedAt); this.stopMarker.position.y += .008; this.stats.routeDrawCalls++;}
    if (!matrix || !bounds) {if(this.dropMarker)this.dropMarker.visible=false;this.stats.dropDrawCalls=0;this.paintStatusLabel(record, model); this.stats.targets = this.targets.length; this.root.updateWorldMatrix(true, true); this.routeRoot.updateWorldMatrix(true,true); return;}
    const center = bounds.getCenter(new THREE.Vector3()), size = bounds.getSize(new THREE.Vector3());
    this.selected.matrixAutoUpdate = false; this.selected.matrix.copy(matrix); this.selected.matrixWorldNeedsUpdate = true;
    this.outline.position.copy(center); this.outline.scale.copy(size).addScalar(.035); this.fill.visible = !this.depart; this.fill.position.set(center.x, bounds.min.y + .018, center.z); this.fill.scale.set(size.x + .05, size.z + .05, 1); this.color(model.severity, model.phase);
    this.paintDropMarker(bounds,model);
    if (target && target.allowed && target.dock && !this.withdraw && !this.depart) {
      const c = record.components.vehicle.config, rig = this.simulation.vehicleRuntime.rig(record), tool = record.object.worldToLocal(point(rig.forks)), scale = record.object.getWorldScale(new THREE.Vector3()), yaw = target.dock.yaw;
      const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), lateral = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const heel = target.dock.position.clone().addScaledVector(forward, tool.z * Math.abs(scale.z)).addScaledVector(lateral, tool.x * Math.abs(scale.x)); heel.y = target.dock.toolY;
      this.forks.forEach((fork, index) => {fork.position.copy(heel).addScaledVector(lateral, (index ? 1 : -1) * c.forkSpread * Math.abs(scale.x) / 2).addScaledVector(forward, c.forkLength * Math.abs(scale.z) / 2); fork.position.y -= c.forkThickness / 2; fork.rotation.y = yaw; fork.scale.set(c.forkWidth * Math.abs(scale.x), Math.max(.018, c.forkThickness), c.forkLength * Math.abs(scale.z));});
      if ((!this.route || model.routeComplete && !this.route.blocked) && !this.arrows.visible) {
        const approach = guidanceApproach(this.driving, record, target);
        if (approach) this.paintArrows([-1.75, -1.10, -.45].map(z => ({position: target.dock.position.clone().addScaledVector(forward, z).setY(approach.y), yaw: approach.yaw})), [approach.start.clone().setY(approach.y), approach.end.clone().setY(approach.y)], model.phase);
      }
    }
    if (this.label) {
      const labelPosition = center.clone(); labelPosition.y = bounds.max.y + .45; labelPosition.applyMatrix4(matrix); this.label.position.copy(labelPosition);
      if (this.ctx.camera) this.label.lookAt(point(this.ctx.camera));
      const text = [model.title, Number.isFinite(model.distanceM) ? model.distanceM.toFixed(1) : '', model.severity, model.taskId, model.phase, model.completed, model.locationCode, model.routeProgress && model.routeProgress.index, model.routeBlocked, model.score, model.stage, model.feedbackVisible && model.feedback.id].join('|');
      if (text !== this.labelText) {
        this.labelText = text; const c = this.labelContext; c.clearRect(0, 0, 512, 160); c.fillStyle = '#0c202bdd'; c.fillRect(0, 0, 512, 160); c.fillStyle = '#' + targetColor(model).toString(16).padStart(6, '0');
        c.font = 'bold 23px sans-serif'; c.fillText((model.taskId ? (model.completed + 1) + '/' + model.total + ' · ' + model.missionTitle : model.title).slice(0, 38), 18, 35);
        c.font = '20px sans-serif'; c.fillStyle = '#e7f3f3'; c.fillText(model.locationCode || (model.phase === 'drop' ? 'Depósito en la zona marcada' : 'Recogida del pallet indicado'), 18, 70);
        c.font = '19px sans-serif'; c.fillText(model.scoreMax > 0 ? model.stageTitle + ' · ' + model.score + '/' + model.scoreMax + ' pt' : model.taskId ? 'Ruta ' + model.routeProgress.index + '/' + model.routeProgress.total + ' · ' + model.routeDistanceM.toFixed(1) + ' m restantes' : Number.isFinite(model.distanceM) ? model.distanceM.toFixed(1) + ' m · orientación local' : 'Orientación local', 18, 105);
        const feedback = model.feedbackVisible && model.feedback;
        c.font = '18px sans-serif'; c.fillText((feedback ? (feedback.points > 0 ? '+' : '') + feedback.points + ' pt · ' + feedback.message : model.routeBlocked ? 'Ruta bloqueada: frena y revisa el pasillo' : model.ready ? 'Posición confirmada · usa los controles' : /^withdraw/.test(model.phase) ? 'Retrocede hasta liberar ambas horquillas' : 'Conducción manual · comprueba el entorno').slice(0, 49), 18, 141); this.labelTexture.needsUpdate = true;
      }
    }
    this.stats.targets = this.targets.length; this.root.updateWorldMatrix(true, true); this.routeRoot.updateWorldMatrix(true,true);
  }
  unmount() {
    this.routeCache=null;
    for(const mesh of [this.dropBorder,this.dropAccent])if(mesh&&typeof mesh.dispose==='function')mesh.dispose();
    if (this.root && this.root.parent) this.root.parent.remove(this.root); if (this.routeRoot && this.routeRoot.parent) this.routeRoot.parent.remove(this.routeRoot); if (this.geometries) this.geometries.forEach(value => value.dispose()); if (this.materials) this.materials.forEach(value => value.dispose()); if (this.labelTexture) this.labelTexture.dispose();
    this.root = this.routeRoot = null; this.label = null; this.labelTexture = null; this.labelText = ''; this.labelCanvas = this.labelContext = null; this.geometries = null; this.materials = null; this.markers = []; this.targets = []; this.state = empty(); this.dropSelection = this.dropPlacement = this.dropSnapshot = null;
    this.recordId = ''; this.previousEntry = null; this.lastProduct = null; this.currentTarget = null; this.withdraw = null; this.depart = null; this.route = null; this.routeArrows = this.routeBorder = this.stopMarker = null; this.routeMaterial = this.routeBorderMaterial = this.routeColors = null; this.lastUpdate = -Infinity; this.selectedId = ''; this.stats.visible = false; this.stats.targets = this.stats.geometries = this.stats.materials = this.stats.routeArrows = this.stats.routeSegments = this.stats.routeDrawCalls = 0;
    this.dropMarker = this.dropArrow = this.dropMaterial = this.dropBorder = this.dropAccent = this.dropTransform = this.dropPosition = this.dropScale = this.dropRotation = this.dropEuler = null;this.dropCorners=[];this.stats.dropDrawCalls=0;
    this.feedbackId = null; this.feedbackUntil = 0;
  }
  dispose() {this.unmount();}
}
