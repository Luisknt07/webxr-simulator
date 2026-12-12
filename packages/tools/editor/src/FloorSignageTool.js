import * as THREE from 'three';
import floorSchema from '../../../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor.js';
import FloorSignagePanel from './FloorSignagePanel.js';
import FloorSignageGuides from './FloorSignageGuides.js';
import {automaticDirection, closingDirection, floorAxis, inferFloorPoint} from './FloorSignageInference.js';
import {stamp, paintedMark, rectType, addPaintPoint, round} from './FloorMarkings.js';
import {strokeCoordinates} from './FloorPlanMap.js';
import {basis, bearing, closeTrace, connectTrace, cornerAngle, cross, distance, equalizeRectangle, guidePoint, isRectangularTrace, joinAtEnd, markAngle,
  minimumSegment, moveSquareCorner, resizeTraceSegment, samePaint, segmentAt, snapAngle, snapReach, snapTargets, snapTranslation,
  squareCorner, subtract, traceSegments, withMarkAngle} from './FloorSignagePrecision.js';

const paintLimits = floorSchema.paint.limits;
const isLayer = object => object?.userData.editorDescriptor?.type === 'industrialFloor';
const noRaycast = () => {};
const pointOf = event => [event.clientX, event.clientY];
const planPoint = point => [point.x, point.z];
const moved = ([x, y], event) => Math.hypot(event.clientX - x, event.clientY - y) > 4;

function disposeVisual(root) {
  if (!root) return;
  root.removeFromParent ? root.removeFromParent() : root.parent?.remove(root);
  const maps = new Set();
  root.traverse(node => {
    node.geometry?.dispose();
    if (node.material?.map) maps.add(node.material.map);
    node.material?.dispose();
  });
  maps.forEach(map => map.dispose());
}

// An authoring gesture uses the same layer and mesh generator as the plan.
// The transient preview is a sibling of the room and never enters its document.
export default class FloorSignageTool {
  constructor(editor) {
    this.editor = editor;
    this.mode = 'select';
    this.paint = {form: 'straight', style: 'solid', color: '#ffcc00', width: .12,
      join: 'miter', radius: floorSchema.paint.fillet.defaultRadius};
    this.placement = {type: 'signs', text: '', kind: 1, surface: 0, angle: 0};
    this.angleStep = 90;
    this.traceStep = automaticDirection;
    this.snapPoints = true;
    this.ray = new THREE.Raycaster();
    this.localRay = new THREE.Ray();
    this.inverse = new THREE.Matrix4();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
    this.localPoint = new THREE.Vector3();
  }

  get modelEditor() { return this.editor.shell.floorPlanEditor(); }
  get tracingPolyline() { return this.mode === 'brush' && this.paint.form === 'path'; }
  get drawingWithGuides() { return this.mode === 'brush' && this.paint.form !== 'freehand'; }

  mount(parent) {
    this.panel ||= new FloorSignagePanel(this);
    parent.appendChild(this.panel.node);
    this.syncActivation();
  }

  syncActivation() {
    const e = this.editor;
    const allowed = e.active && e.inspectorTab === 'signage' && !e.inspector.hidden && !e.ctx.vrMode && !e.ctx.roomTransition &&
      !e.loadingProject && !e.document.loading && !e.transform.dragging && e.canEditDocument();
    if (!allowed) { this.stop(); return; }
    if (!this.enabled) {
      e.cancelDecalPlacement(); e.clearAssembly(); e.clearNavigation();
      this.enabled = true;
      this.guides = new FloorSignageGuides(e);
      this.layer = this.validLayer(e.selected) ? e.selected : this.layer;
      e.transform.enabled = false; e.transform.detach(); e.transform.visible = false;
      e.box.visible = false;
      e.viewport.classList.add('ed-signage-active');
      e.viewport.dataset.signageMode = this.mode;
    }
    if (this.gesture && !this.isCurrent(this.gesture.model)) this.cancelGesture();
    if (this.pathDraft && !this.isCurrent(this.pathDraft.model)) this.cancelPath();
    if (this.selection && !this.isCurrent(this.selection.model)) this.clearSelection();
    this.panel?.refresh();
  }

  stop() {
    if (!this.enabled) return;
    const e = this.editor;
    this.enabled = false;
    this.cancelGesture(); this.cancelPath(); this.clearSelection(); this.clearGhost();
    this.clearInference();
    this.guides.dispose(); this.guides = null;
    disposeVisual(this.cursor); this.cursor = null;
    this.cache = null;
    e.viewport.classList.remove('ed-signage-active');
    delete e.viewport.dataset.signageMode;
    delete e.viewport.dataset.signageHandle;
    e.transform.visible = true;
    e.transform.enabled = e.active && !e.loadingProject && !e.wearBrush && !e.decalPlacement;
    if (e.transform.enabled && e.selected && e.toolMode !== 'select') e.transform.attach(e.selected);
    if (e.active) e.refreshAssembly();
  }

  validLayer(object) {
    const e = this.editor;
    if (!isLayer(object) || e.document.getObject(object.userData.editorId) !== object) return false;
    for (let node = object; node; node = node.parent) {
      if (!node.visible) return false;
      if (node === e.root) return true;
    }
    return false;
  }

  model(layer) {
    const e = this.editor;
    const target = this.validLayer(layer) ? layer : this.validLayer(this.layer) ? this.layer :
      e.document.getObjects(e.roomId).find(object => this.validLayer(object));
    const scope = this.modelEditor.scope(target), cached = this.cache;
    if (cached && cached.scope.object === target && this.isCurrent(cached) && (target || cached.version === e.changeVersion)) return cached;
    const base = scope.descriptor || this.modelEditor.defaultPlan();
    this.cache = {scope, base, frame: target || e.root, rows: this.modelEditor.rows(base), version: e.changeVersion};
    return this.cache;
  }

  isCurrent(model) {
    const e = this.editor, {scope} = model;
    return scope.document === e.document && scope.roomId === e.roomId && scope.generation === e.projectGeneration &&
      (scope.object ? this.validLayer(scope.object) && scope.object.userData.editorDescriptor === scope.descriptor : model.version === e.changeVersion);
  }

  ready() {
    const e = this.editor;
    return this.enabled && e.active && !e.loadingProject && !e.document.loading && !e.document.transaction &&
      !e.pendingEdits && !e.importingFiles && !e.busy && e.canEditDocument();
  }

  setMode(mode) {
    this.cancelGesture(); this.cancelPath(); this.clearGhost();
    this.clearInference();
    this.mode = mode;
    if (this.enabled) this.editor.viewport.dataset.signageMode = mode;
    this.message = '';
    if (this.cursor) this.cursor.visible = false;
    if (this.highlight) this.highlight.visible = mode === 'select';
    this.showSelectionMeasure();
    this.panel?.refresh();
  }

  setPaintForm(form) {
    this.cancelPath();
    this.clearInference();
    this.paint.form = form;
    this.panel?.refresh();
  }

  setAngleStep(step) {
    if (this.drawingWithGuides) this.traceStep = step;
    if (step !== automaticDirection) this.angleStep = step;
    this.clearInference();
    this.panel?.refresh();
  }

  setMagnet(enabled) {
    this.snapPoints = enabled;
    this.clearInference();
    this.panel?.refresh();
  }

  clearDirection() {
    this.axisLock = null;
    this.heldDirection = null;
    this.lastDirection = null;
  }

  clearInference() {
    this.clearDirection();
    this.inferenceModel = null;
    this.inferenceReference = null;
    this.guidePointer = null;
    this.guides?.predict(null);
  }

  directionLock(event) {
    if (event.shiftKey && this.traceStep === automaticDirection) this.heldDirection ||= this.lastDirection;
    else this.heldDirection = null;
    return this.axisLock?.direction || this.heldDirection;
  }

  updateGuides() {
    if (!this.guides) return;
    if (this.tracingPolyline) {
      const cached = this.cache && this.isCurrent(this.cache) ? this.cache : this.model();
      this.guides.setConnections(this.pathDraft?.model || cached, this.pathDraft?.source);
    } else this.guides.setConnections(null);
    this.guides.update(this.mode === 'select' && !this.gesture, Boolean(this.pathDraft), this.tracingPolyline);
  }

  notify(message) {
    this.message = message;
    this.panel?.refresh();
  }

  toLocal(model, ray) {
    model.frame.updateWorldMatrix(true, false);
    if (Math.abs(model.frame.matrixWorld.determinant()) < 1e-10) return null;
    this.inverse.getInverse(model.frame.matrixWorld);
    return this.localRay.copy(ray.ray).applyMatrix4(this.inverse);
  }

  floorPoint(model, ray, height = 0) {
    const localRay = this.toLocal(model, ray);
    if (!localRay) return null;
    this.plane.constant = -model.base.floorY - height;
    const point = localRay.intersectPlane(this.plane, this.localPoint);
    if (!point) return null;
    const [left, back, right, front] = model.base.bounds;
    if (point.x < left || point.x > right || point.z < back || point.z > front) return null;
    const world = model.frame.localToWorld(point.clone());
    if (this.editor.collisionWorld.rayBlocked(ray.ray.origin, world)) return null;
    return {x: point.x, z: point.z};
  }

  wallPoint(model, ray) {
    const e = this.editor, localRay = this.toLocal(model, ray);
    if (!localRay) return null;
    const surface = e.viewportHits(ray).find(hit => !hit.object.userData.industrialFloorMarking && e.decals.isSurface(hit.object));
    if (!surface?.face) return null;
    const matrix = new THREE.Matrix4().multiplyMatrices(this.inverse, surface.object.matrixWorld);
    const normal = surface.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(matrix)).normalize();
    if (Math.abs(normal.y) > .22) return null;
    if (normal.dot(localRay.direction) > 0) normal.negate();
    const point = surface.point.clone().applyMatrix4(this.inverse), height = point.y - model.base.floorY;
    if (height < 0 || height > 1000) return null;
    return {x: round(point.x), z: round(point.z), height: round(height), surface: 1, angle: round(Math.atan2(normal.x, normal.z) * 180 / Math.PI)};
  }

  stampAt(model, ray) {
    const {type, kind, text, surface, angle} = this.placement;
    const point = type === 'signs' && surface ? this.wallPoint(model, ray) : this.floorPoint(model, ray);
    if (!point) return null;
    const row = stamp(type, round(point.x), round(point.z), {angle});
    if (type === 'signs') row.kind = kind;
    if (text.trim()) row.text = text.trim();
    if (type === 'signs' && surface) return {row: {...row, ...point}};
    const target = this.snapPoints && snapTranslation(row, this.targets(model));
    if (target) { row.x += target.dx; row.z += target.dz; }
    return {row, target};
  }

  pickMark(ray) {
    const e = this.editor;
    for (const hit of e.viewportHits(ray)) {
      if (!hit.object.userData.industrialFloorMarking) {
        if (e.decals.isSurface(hit.object)) break;
        continue;
      }
      const range = hit.object.userData.industrialFloorMarks?.find(({first, end}) => first <= hit.faceIndex && hit.faceIndex < end);
      const layer = e.document.getEditableObject(hit.object);
      if (!range || !this.validLayer(layer)) continue;
      const model = this.model(layer), {type, index} = range.mark;
      const row = model.rows.filter(value => value.type === type)[index];
      if (row) {
        const segment = type === 'paintStrokes' ?
          segmentAt(strokeCoordinates(row), planPoint(model.frame.worldToLocal(hit.point.clone()))) : 0;
        return {model, row, type, index, segment};
      }
    }
    return null;
  }

  anchor(node, model) {
    const parent = this.editor.hooks.renderScene;
    if (node.parent !== parent) parent.add(node);
    parent.updateWorldMatrix(true, false);
    model.frame.updateWorldMatrix(true, false);
    node.matrix.getInverse(parent.matrixWorld).multiply(model.frame.matrixWorld);
    node.matrixWorldNeedsUpdate = true;
  }

  helper(name) {
    const root = new THREE.Group();
    root.name = name; root.matrixAutoUpdate = false;
    Object.assign(root.userData, {editorHelper: true, editorRuntimeHelper: true, editorNonCollidable: true});
    return root;
  }

  showCursor(model, target) {
    if (!this.cursor) {
      this.cursor = this.helper('Cursor de pintura del piso');
      const geometry = new THREE.RingBufferGeometry(.44, .5, 24).rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color: '#89ebd0', side: THREE.DoubleSide, depthWrite: false}));
      ring.raycast = noRaycast;
      this.cursor.add(ring);
    }
    this.cursor.visible = Boolean(target?.point);
    if (!target?.point) return;
    this.anchor(this.cursor, model);
    const ring = this.cursor.children[0];
    ring.position.set(target.point[0], model.base.floorY + .04, target.point[1]);
    ring.scale.setScalar(target.label ? Math.max(.24, this.paint.width) : this.paint.width);
    ring.material.color.set(target.label ? '#a1fff0' : '#89ebd0');
  }

  showGhost(model, row) {
    if (!row) { this.clearGhost(); return; }
    const template = {...row, x: 0, z: 0, height: 0, angle: 0, yaw: 0};
    const key = JSON.stringify(template);
    if (key !== this.ghostKey) {
      this.clearGhost();
      const plan = this.modelEditor.descriptor({...model.base, floorY: 0}, [template]);
      const visual = floorSchema.createVisual(THREE, plan);
      for (const mesh of visual.children) {
        mesh.raycast = noRaycast; mesh.castShadow = false;
        mesh.material.transparent = true;
        mesh.material.opacity = .72;
        mesh.material.depthWrite = false;
      }
      this.ghost = this.helper('Vista previa de señalización');
      this.ghost.add(visual);
      this.ghostKey = key;
    }
    this.anchor(this.ghost, model);
    const visual = this.ghost.children[0];
    visual.position.set(row.x, model.base.floorY + (row.type === 'signs' ? Number(row.height) : 0) + .004, row.z);
    visual.rotation.y = Number(row.angle) * Math.PI / 180;
  }

  clearGhost() { disposeVisual(this.ghost); this.ghost = null; this.ghostKey = null; }

  clearSelection() {
    this.selection = null;
    this.guides?.select(null);
    this.guides?.measureTrace(null);
    this.guides?.measure();
    disposeVisual(this.highlight); this.highlight = null;
  }

  strokeOutline(model, row) {
    const points = floorSchema.paint.centerline({...row, points: strokeCoordinates(row)});
    const sides = floorSchema.paint.edges(points, row.width + .03);
    const vertices = [];
    const edge = (a, b) => {
      for (const [x, z] of [a, b]) vertices.push(new THREE.Vector3(x, model.base.floorY + .035, z));
    };
    for (let i = 1; i < sides.length; i++) {
      edge(sides[i - 1][0], sides[i][0]);
      edge(sides[i - 1][1], sides[i][1]);
    }
    if (!floorSchema.paint.closed(points)) { edge(...sides[0]); edge(...sides.at(-1)); }
    return new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(vertices),
      new THREE.LineBasicMaterial({color: 0xb4fbec, depthWrite: false}));
  }

  markBox(model, type, index) {
    const bounds = new THREE.Box3(), vertex = new THREE.Vector3();
    model.scope.object?.children[0]?.traverse(mesh => {
      if (!mesh.userData.industrialFloorMarks) return;
      const {index: indices, attributes: {position}} = mesh.geometry;
      for (const range of mesh.userData.industrialFloorMarks) {
        if (range.mark.type !== type || range.mark.index !== index) continue;
        for (let i = range.first * 3; i < range.end * 3; i++) bounds.expandByPoint(vertex.fromBufferAttribute(position, indices.getX(i)));
      }
    });
    return !bounds.isEmpty() && new THREE.Box3Helper(bounds.expandByScalar(.018), 0x73e3cf);
  }

  selectMark(selection) {
    this.clearSelection();
    if (!selection) { this.panel?.refresh(); return; }
    const {model, type, index} = selection;
    this.layer = model.scope.object;
    this.selection = selection;
    if (type === 'paintStrokes') {
      const points = strokeCoordinates(selection.row), segments = traceSegments(points);
      selection.segment = Math.min(selection.segment || 0, segments.length - 1);
      selection.trace = {points, segments, closed: floorSchema.paint.closed(points), rectangle: isRectangularTrace(points),
        total: floorSchema.paint.lengthOf(points), curved: floorSchema.paint.centerlineLength({...selection.row, points})};
      if (!selection.trace.closed) selection.endpoint = segments.length;
      selection.join = joinAtEnd(selection.row, model.rows, snapReach);
    }
    this.guides.select(selection);
    this.showSelectionMeasure();
    const outline = type === 'paintStrokes' ? this.strokeOutline(model, selection.row) : this.markBox(model, type, index);
    if (outline) {
      this.highlight = this.helper('Contorno de señal seleccionada');
      outline.raycast = noRaycast;
      this.highlight.add(outline); this.highlight.visible = this.mode === 'select';
      this.anchor(this.highlight, model);
    }
    this.panel?.refresh();
  }

  showSelectionMeasure() {
    if (!this.guides) return;
    const selection = this.mode === 'select' && this.selection;
    const segment = selection?.trace?.segments[selection.segment];
    this.guides.measureTrace(selection?.model, selection?.trace?.points, selection?.segment);
    this.guides.measure(segment?.angle ?? (selection ? markAngle(selection.row) : undefined), segment?.length);
  }

  setSegment(index) {
    if (!this.selection?.trace?.segments[index]) return;
    this.selection.segment = index;
    this.showSelectionMeasure();
    this.panel?.refresh();
  }

  setEndpoint(index) {
    const selection = this.selection, trace = selection?.trace;
    if (!trace || trace.closed || index !== 0 && index !== trace.points.length - 1) return;
    selection.endpoint = index;
    this.guides.selectEnd(index);
    this.panel?.refresh();
  }

  continueSelection() {
    const selection = this.selection, trace = selection?.trace;
    if (!trace || trace.closed) return;
    this.startAtEndpoint(selection.model, {row: selection.row, points: trace.points, index: selection.endpoint});
  }

  startAtEndpoint(model, {row, points, index}) {
    if (!this.ready() || !this.isCurrent(model)) return;
    const reverse = index === 0, baseCount = points.length;
    const {color, style, width, join, radius} = row;
    Object.assign(this.paint, {form: 'path', color, style, width, join, radius});
    this.setMode('brush');
    this.pathDraft = {model, source: row, reverse, baseCount, points: reverse ? points.slice().reverse() : points.slice(),
      limit: this.paintPointLimit(model, baseCount)};
    this.guides.setConnections(model, row);
    this.showDraftMeasures();
    this.previewPaint(model, {...this.paint, points: this.pathDraft.points});
    this.panel?.refresh();
  }

  begin(event, gesture) {
    const e = this.editor, canvas = e.ctx.renderer.domElement;
    this.gesture = {...gesture, id: event.pointerId, origin: pointOf(event), orbit: e.orbit.enabled};
    this.message = '';
    e.clearNavigation(); e.stopOrbitMotion(); e.orbit.enabled = false;
    canvas.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  }

  targets(model) {
    return model.targets ||= snapTargets(model.rows, model.base.bounds);
  }

  guidedPoint(model, point, event, {start, targets = this.targets(model), length} = {}) {
    return guidePoint(planPoint(point), {start, step: event.shiftKey ? 0 : this.angleStep,
      bounds: model.base.bounds, targets: this.snapPoints ? targets : null, length});
  }

  drawPoint(model, point, event, {start, length, draft} = {}) {
    if (this.inferenceModel !== model) {
      this.inferenceReference = null;
      this.inferenceModel = model;
    }
    const e = this.editor, canvas = e.ctx.renderer.domElement;
    const world = model.frame.localToWorld(this.localPoint.clone());
    const depth = this.ray.ray.origin.distanceTo(world);
    const pixels = e.camera.projectionMatrix.elements[5] * (canvas.clientHeight || 600);
    const reach = Math.min(.42, Math.max(.07, 28 * depth / pixels));
    const step = event.shiftKey && this.traceStep > 0 ? 0 : this.traceStep;
    const target = inferFloorPoint(planPoint(point), {start, step, bounds: model.base.bounds,
      targets: this.snapPoints ? this.targets(model) : null, length, lock: this.directionLock(event),
      reference: this.inferenceReference, draft, reach});
    this.inferenceReference = target.references;
    this.lastDirection = target.direction;
    return target;
  }

  beginHandle(event, ray, handle, selection) {
    const {model, row} = selection;
    const floor = this.floorPoint(model, ray, row.type === 'signs' ? row.height : 0);
    if (!floor) return false;
    const start = planPoint(floor), center = [row.x, row.z];
    if (handle.kind === 'rotation' && distance(center, start) < .08) return false;
    this.begin(event, {kind: handle.kind, model, start, selection, index: handle.index,
      targets: snapTargets(model.rows, model.base.bounds, row)});
    return true;
  }

  paintPointLimit(model, reclaimed = 0) {
    const strokes = model.base.paintStrokes || [];
    return Math.min(paintLimits.points, paintLimits.totalPoints + reclaimed - strokes.reduce((sum, stroke) => sum + stroke.points.length, 0));
  }

  down(event) {
    if (!this.enabled || event.button !== 0) return false;
    if (!this.ready() || this.gesture) return true;
    const ray = this.editor.viewportRay(event, this.ray);
    if (!ray) return true;
    if (this.mode === 'select') {
      const handle = this.guides.pick(event);
      if (handle && this.selection && this.beginHandle(event, ray, handle, this.selection)) return true;
      const selection = this.pickMark(ray);
      this.selectMark(selection);
      if (selection) {
        const {model, row} = selection;
        const wall = row.type === 'signs' && row.surface === 1;
        const start = wall ? this.wallPoint(model, ray) : this.floorPoint(model, ray, row.type === 'signs' ? row.height : 0);
        if (start) this.begin(event, {kind: 'move', model, start, selection, wall,
          targets: snapTargets(model.rows, model.base.bounds, row)});
      }
      return true;
    }
    const model = this.pathDraft?.model || this.model();
    if (this.mode === 'stamp') {
      const placement = this.stampAt(model, ray);
      if (placement) this.begin(event, {kind: 'place', model, row: placement.row});
      else this.notify(this.placement.type === 'signs' && this.placement.surface ? 'Apunta a una pared visible.' : 'Apunta al piso de la instalación.');
      return true;
    }
    const point = this.floorPoint(model, ray);
    if (!point && !(this.pathDraft && this.guides.nearStart(event))) { this.notify('Apunta al piso de la instalación.'); return true; }
    const limit = this.pathDraft?.limit ?? this.paintPointLimit(model), {form} = this.paint;
    if (limit < 2 && form !== 'path') { this.notify('La capa alcanzó su límite de pintura.'); return true; }
    if (form === 'path' || this.pathDraft?.single) this.begin(event, {kind: 'pathNode', model, limit});
    else {
      const straight = form === 'straight';
      const start = straight ? this.drawPoint(model, point, event).point : this.guidedPoint(model, point, event).point;
      this.clearDirection();
      this.guides.predict(null);
      this.begin(event, {kind: 'paint', model, straight, limit, stroke: {...this.paint, points: [start]}});
    }
    return true;
  }

  previewPaint(model, stroke, target) {
    this.showCursor(model, target?.hint ? null : target);
    const last = stroke.points.at(-1), before = stroke.points.at(-2), segment = before && distance(before, last);
    const corner = stroke.form === 'path' && segment && stroke.points.length > 2 ? cornerAngle(...stroke.points.slice(-3)) : undefined;
    if (target?.outside) this.guides.notice('Esa longitud sale del piso.');
    else this.guides.measure(segment ? bearing(before, last) : undefined, segment || undefined, target?.label, corner);
    const row = before ? paintedMark(stroke) : null;
    const joined = row && !this.pathDraft?.source && !target?.connected && this.snapPoints && joinAtEnd(row, model.rows, 1e-6, true);
    this.showGhost(model, joined ? joined.row : row);
  }

  updatePath(model, ray, event, add = false, limit = this.pathDraft?.limit) {
    const floor = ray && this.floorPoint(model, ray);
    const points = this.pathDraft?.points || [];
    const start = points.at(-1), lock = this.directionLock(event);
    const candidate = floor && this.guides.connectionAt(event);
    const endpoint = candidate && (!start || !lock || Math.abs(cross(subtract(candidate.position, start), basis(lock.angle))) < 1e-8) ?
      candidate : null;
    this.guides.highlightConnection(endpoint);
    const closeReach = points.length >= 3 && Math.min(snapReach, distance(points[0], points[1]) / 4,
      distance(points.at(-2), start) / 4);
    if (closeReach && (this.guides.nearStart(event) || !lock && floor && distance(planPoint(floor), points[0]) <= closeReach)) {
      this.guides.highlightConnection(null);
      this.guides.predict(null);
      const step = closingDirection(points, event.shiftKey && this.traceStep > 0 ? 0 : this.traceStep);
      const closed = closeTrace(points, step, model.base.bounds, limit);
      if (closed) {
        if (add) this.finishPath(closed);
        else {
          if (this.pathDraft.previewStep !== step) this.showDraftMeasures(closed, step);
          this.previewPaint(model, {...this.paint, points: closed}, {point: points[0], label: 'Cierre exacto'});
        }
      } else if (add) this.notify('El trazado necesita tres vértices que delimiten un área dentro del piso.');
      return;
    }
    if (this.pathDraft?.previewStep !== undefined) this.showDraftMeasures();
    if (endpoint) {
      if (this.snapPoints) {
        this.inferenceModel = model;
        const adjacent = endpoint.points[endpoint.index === 0 ? 1 : endpoint.index - 1];
        this.inferenceReference = {point: endpoint.position, edge: [endpoint.position, adjacent]};
      }
      this.guides.predict(null);
      const step = closingDirection(points, event.shiftKey && this.traceStep > 0 ? 0 : this.traceStep);
      this.connectEndpoint(model, endpoint, step, add);
      return;
    }
    const target = floor && this.drawPoint(model, floor, event, {start, length: this.paint.length, draft: points});
    this.guides.predict(model, start, add ? null : target);
    if (add && target?.outside) { this.notify('Esa longitud sale del piso. Acórtala o apunta hacia otro lado.'); return; }
    const valid = target?.point && (!points.length || distance(points.at(-1), target.point) >= minimumSegment);
    if (add && points.length >= limit) { this.notify('Se alcanzó el límite de puntos. Termina o cierra el trazado.'); return; }
    if (add && valid) {
      if (!this.pathDraft) {
        if (limit < 2) { this.notify('La capa alcanzó su límite de pintura.'); return; }
        this.pathDraft = {model, points, limit, baseCount: 0};
      }
      points.push(target.point);
      this.clearDirection();
      if (this.pathDraft.single) { this.finishPath(); return; }
      this.showDraftMeasures();
      this.panel?.refresh();
    }
    const preview = !add && valid && (!limit || points.length < limit) ? points.concat([target.point]) : points;
    this.previewPaint(model, {...this.paint, points: preview}, target);
  }

  connectEndpoint(model, endpoint, step, add) {
    const draft = this.pathDraft;
    if (!draft) {
      if (add) this.startAtEndpoint(model, endpoint);
      else {
        this.clearGhost();
        this.showCursor(model, {point: endpoint.position, label: 'Extremo'});
        this.guides.notice('Continuar desde este extremo');
      }
      return;
    }
    const remaining = this.paintPointLimit(model, draft.baseCount + endpoint.points.length);
    const target = endpoint.index === 0 ? endpoint.points : endpoint.points.slice().reverse();
    const points = connectTrace(draft.points, target, step, model.base.bounds, remaining);
    if (!points) {
      const message = 'La unión supera el límite de puntos o necesita otro vértice.';
      if (add) this.notify(message);
      else {
        this.previewPaint(model, {...this.paint, points: draft.points});
        this.guides.notice(message);
      }
      return;
    }
    if (add) this.finishPath(points, endpoint.row);
    else {
      this.previewPaint(model, {...this.paint, points}, {point: endpoint.position, label: 'Extremo', connected: true});
      this.guides.notice(samePaint(this.paint, endpoint.row) ? 'Unir en este extremo' : 'Unir extremos con el acabado activo');
    }
  }

  showDraftMeasures(points = this.pathDraft.points, previewStep) {
    this.pathDraft.previewStep = previewStep;
    this.guides.measureTrace(this.pathDraft.model, points, points.length - 2, true);
  }

  finishPath(points = this.pathDraft?.points, target) {
    const draft = this.pathDraft;
    if (!draft || points.length < 2 || !this.ready() || !this.isCurrent(draft.model)) return;
    if (draft.source && !target && points.length === draft.baseCount && !floorSchema.paint.closed(points)) return;
    const {model, source} = draft;
    const result = draft.reverse ? points.slice().reverse() : points;
    const stroke = {...this.paint, points: result};
    this.cancelPath();
    if (source || target || floorSchema.paint.closed(points)) this.setMode('select');
    if (source || target) {
      const row = paintedMark(stroke);
      const anchor = source || target;
      const rows = model.rows.flatMap(item => item === anchor ? [row] : item === target ? [] : [item]);
      this.commit(model, rows, row);
    } else this.appendPaint(model, stroke);
  }

  closePath() {
    const draft = this.pathDraft;
    if (!draft) return;
    const closed = closeTrace(draft.points, closingDirection(draft.points, this.traceStep), draft.model.base.bounds, draft.limit);
    if (closed) this.finishPath(closed);
    else this.notify('Revisa que el trazado tenga al menos tres vértices y espacio para cerrarse dentro del piso.');
  }

  undoPathPoint() {
    if (!this.pathDraft) return;
    const {model, points, baseCount} = this.pathDraft;
    this.clearDirection();
    this.guides.predict(null);
    if (points.length > baseCount) points.pop();
    if (!points.length) this.cancelPath();
    else {
      this.showDraftMeasures();
      this.previewPaint(model, {...this.paint, points});
    }
    this.panel?.refresh();
  }

  cancelPath() {
    if (!this.pathDraft) return;
    this.pathDraft = null;
    this.clearInference();
    this.guides?.highlightConnection(null);
    this.clearGhost();
    this.guides?.measure();
    this.guides?.measureTrace(null);
    if (this.cursor) this.cursor.visible = false;
    this.panel?.refresh();
  }

  movePaint(event, ray, gesture, final) {
    const {model, stroke, straight, limit} = gesture;
    const floor = ray && this.floorPoint(model, ray);
    if (!floor) { this.showCursor(model, null); this.guides.predict(null); return; }
    const start = stroke.points[0];
    const target = straight ? this.drawPoint(model, floor, event, {start, length: stroke.length}) :
      final ? this.guidedPoint(model, floor, event) : {point: planPoint(floor)};
    if (straight) this.guides.predict(model, start, target);
    if (target.outside) stroke.points.length = 1;
    if (target.point && moved(gesture.origin, event)) addPaintPoint(stroke.points, target.point, {straight, limit,
      spacing: final ? minimumSegment : Math.max(.04, stroke.width * .35)});
    this.previewPaint(model, stroke, target);
  }

  moveVertex(event, gesture, floor) {
    const {model, selection: {row}, targets, index} = gesture;
    let points = strokeCoordinates(row);
    const loop = floorSchema.paint.closed(points), last = points.length - 1;
    const before = index > 0 ? index - 1 : loop ? last - 1 : null;
    const after = index < last ? index + 1 : null;
    const anchor = points[before ?? after];
    const square = !event.shiftKey && this.angleStep === 90 && squareCorner(points, index);
    const target = this.guidedPoint(model, floor, event, {start: square ? undefined : anchor, targets});
    if (square) {
      points = moveSquareCorner(points, index, square, target.point, model.base.bounds);
      if (!points) return null;
    } else {
      if ([before, after].some(i => i !== null && distance(points[i], target.point) < minimumSegment)) return null;
      points[index] = target.point;
      if (loop && index === 0) points[last] = target.point;
    }
    const point = points[index], start = points[before ?? after];
    const heading = before === null ? bearing(point, start) : bearing(start, point);
    const turn = before !== null && after !== null ? cornerAngle(points[before], point, points[after]) : undefined;
    this.showCursor(model, target);
    this.guides.measure(heading, distance(point, start), target.label, turn);
    return paintedMark({...row, points});
  }

  moveSelection(event, gesture, floor) {
    const {model, wall, start, kind, selection: {row}, targets} = gesture;
    if (wall) {
      gesture.row = {...row, ...floor, height: Math.max(0, round(floor.height + row.height - start.height))};
    } else if (kind === 'rotation') {
      const center = [row.x, row.z], current = planPoint(floor);
      if (distance(center, current) < .08) return;
      const target = markAngle(row) + bearing(center, current) - bearing(center, start);
      gesture.row = withMarkAngle(row, snapAngle(target, this.rotationStep(row, event.shiftKey)));
    } else if (kind === 'vertex') {
      const next = this.moveVertex(event, gesture, floor);
      if (!next) return;
      gesture.row = next;
    } else {
      gesture.row = {...row, x: round(Number(row.x) + floor.x - start.x), z: round(Number(row.z) + floor.z - start.z)};
      const snapped = this.snapPoints && snapTranslation(gesture.row, targets);
      if (snapped) { gesture.row.x += snapped.dx; gesture.row.z += snapped.dz; }
      this.showCursor(model, snapped);
      this.guides.measure(markAngle(gesture.row), undefined, snapped?.label);
    }
    if (wall || kind === 'rotation') this.guides.measure(markAngle(gesture.row));
    if (this.highlight) this.highlight.visible = false;
    this.showGhost(model, gesture.row);
  }

  move(event, final = false) {
    if (!this.enabled || !this.ready()) return;
    if (this.drawingWithGuides) this.guidePointer = {clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId,
      buttons: event.buttons, shiftKey: event.shiftKey};
    const ray = this.editor.viewportRay(event, this.ray), gesture = this.gesture;
    if (gesture && (gesture.id !== event.pointerId || !this.isCurrent(gesture.model))) return;
    if (gesture?.kind === 'paint') this.movePaint(event, ray, gesture, final);
    else if (gesture?.selection && ray && moved(gesture.origin, event)) {
      const {model, wall, selection: {row}} = gesture;
      const point = wall ? this.wallPoint(model, ray) : this.floorPoint(model, ray, row.type === 'signs' ? row.height : 0);
      if (point) this.moveSelection(event, gesture, point);
    } else if (!gesture && !event.buttons) {
      if (this.mode === 'select') {
        this.editor.viewport.dataset.signageHandle = this.guides.pick(event)?.kind || '';
        return;
      }
      const model = this.pathDraft?.model || this.model();
      if (this.mode === 'stamp') {
        const placement = ray && this.stampAt(model, ray);
        this.showGhost(model, placement?.row);
        this.showCursor(model, placement?.target);
        this.guides.measure(placement ? markAngle(placement.row) : undefined, undefined, placement?.target?.label);
      } else if (this.tracingPolyline || this.pathDraft?.single) this.updatePath(model, ray, event);
      else {
        const floor = ray && this.floorPoint(model, ray);
        const target = floor && (this.drawingWithGuides ? this.drawPoint(model, floor, event) : this.guidedPoint(model, floor, event));
        this.guides.predict(model, null, target);
        this.showCursor(model, target?.hint ? null : target);
        this.guides.measure(undefined, undefined, target?.label);
      }
    }
  }

  release(gesture) {
    this.gesture = null;
    const e = this.editor, canvas = e.ctx.renderer.domElement;
    if (e.active) e.orbit.enabled = gesture.orbit;
    if (canvas.hasPointerCapture?.(gesture.id)) canvas.releasePointerCapture(gesture.id);
    this.clearGhost();
    if (gesture.kind === 'paint') { this.clearDirection(); this.guides.predict(null); }
    if (this.cursor) this.cursor.visible = false;
    if (this.highlight) this.highlight.visible = this.mode === 'select';
    if (this.mode === 'select' && this.selection) this.showSelectionMeasure();
  }

  up(event) {
    if (!this.enabled || event.button !== 0) return false;
    const gesture = this.gesture;
    if (!gesture || gesture.id !== event.pointerId) return true;
    this.move(event, true);
    this.release(gesture);
    const {model, kind, row, stroke, limit, straight} = gesture;
    if (kind === 'paint' && this.isCurrent(model)) {
      if (stroke.points.length > 1) this.appendPaint(model, stroke);
      else if (straight && !moved(gesture.origin, event)) {
        this.pathDraft = {model, points: stroke.points, limit: 2, baseCount: 0, single: true};
        this.showDraftMeasures();
        this.panel?.refresh();
      }
    }
    if (kind === 'pathNode' && !moved(gesture.origin, event) && this.isCurrent(model)) {
      this.updatePath(model, this.editor.viewportRay(event, this.ray), event, true, limit);
    }
    if (kind === 'place' && !moved(gesture.origin, event)) { this.setMode('select'); this.append(model, row); }
    if (gesture.selection && row) this.updateSelection(() => row, gesture.selection);
    else if (kind === 'vertex' && !moved(gesture.origin, event)) this.setEndpoint(gesture.index);
    return true;
  }

  cancelGesture(event) {
    if (this.gesture && (!event || this.gesture.id === event.pointerId)) this.release(this.gesture);
  }

  leaveViewport() {
    if (!this.enabled) return;
    this.guidePointer = null;
    this.guides.predict(null);
    this.guides.highlightConnection(null);
    if (!this.gesture) {
      if (this.pathDraft) {
        if (this.pathDraft.previewStep !== undefined) this.showDraftMeasures();
        this.previewPaint(this.pathDraft.model, {...this.paint, points: this.pathDraft.points});
      }
      else {
        this.clearGhost();
        this.showSelectionMeasure();
      }
      this.editor.viewport.dataset.signageHandle = '';
    }
    if (this.cursor) this.cursor.visible = false;
  }

  canAdd(model, type) {
    const limit = type === 'paintStrokes' ? paintLimits.strokes : floorSchema.LIMITS[type];
    if (model.rows.filter(row => row.type === type).length < limit) return true;
    this.notify('La capa alcanzó el límite de este tipo de señalización.');
    return false;
  }

  append(model, row) {
    if (this.canAdd(model, row.type)) this.commit(model, model.rows.concat(row), row);
  }

  appendPaint(model, stroke) {
    const row = paintedMark(stroke);
    const joined = this.snapPoints && joinAtEnd(row, model.rows, 1e-6, true);
    if (joined) this.commit(model, model.rows.map(item => item === joined.other ? joined.row : item), joined.row);
    else this.append(model, row);
  }

  joinSelection() {
    const selection = this.selection, join = selection?.join;
    if (!join) return;
    const {model, row} = selection;
    const rows = model.rows.filter(item => item !== join.other).map(item => item === row ? join.row : item);
    this.commit(model, rows, join.row);
  }

  closeSelection() {
    const selection = this.selection;
    if (!selection?.trace || selection.trace.closed) return;
    const {model, trace, row} = selection;
    const limit = Math.min(paintLimits.points, trace.points.length + this.paintPointLimit(model));
    const points = closeTrace(trace.points, this.angleStep, model.base.bounds, limit);
    if (points) this.updateSelection(() => paintedMark({...row, points}));
    else this.notify('Revisa que el trazado tenga al menos tres vértices y espacio para cerrarse dentro del piso.');
  }

  resizeSegment(length) {
    const selection = this.selection;
    if (!selection?.trace) return;
    const {model, row, trace, segment} = selection;
    if (Math.abs(trace.segments[segment].length - length) < 1e-8) return;
    const points = resizeTraceSegment(trace.points, segment, length, model.base.bounds);
    if (points) this.updateSelection(() => paintedMark({...row, points}));
    else this.notify('Esa longitud sale del piso o haría coincidir dos vértices.');
  }

  squareTrace() {
    const selection = this.selection;
    if (!selection?.trace?.rectangle) return;
    const {model, row, trace, segment} = selection;
    const points = equalizeRectangle(trace.points, segment, model.base.bounds);
    if (points) this.updateSelection(() => paintedMark({...row, points}));
    else this.notify('Con esa medida, el cuadrado saldría del piso.');
  }

  updateSelection(change, selection = this.selection) {
    if (!selection) return;
    const {model, row} = selection;
    const next = change({...row});
    if (next && JSON.stringify(row) === JSON.stringify(next)) return;
    if (next && next.type !== row.type && !this.canAdd(model, next.type)) return;
    const rows = model.rows.flatMap(value => value === row ? next ? [next] : [] : [value]);
    this.commit(model, rows, next);
  }

  commit(model, rows, next) {
    if (!this.ready() || !this.isCurrent(model)) { this.notify('La capa cambió. Vuelve a seleccionar la marca.'); return; }
    this.clearGhost();
    try {
      const plan = this.modelEditor.descriptor(model.base, rows);
      const index = next ? rows.slice(0, rows.indexOf(next)).filter(row => row.type === next.type).length : -1;
      const segment = this.mode === 'select' ? this.selection?.segment : 0;
      this.clearSelection();
      this.layer = this.modelEditor.apply(plan, model.scope);
      this.cache = null;
      if (index >= 0) {
        const current = this.model(this.layer), type = next.type;
        this.selectMark({model: current, row: current.rows.filter(row => row.type === type)[index], type, index, segment});
        if (this.mode === 'brush') this.guides.measure(markAngle(next));
      }
      this.notify('Cambio aplicado. Guarda el proyecto para conservarlo.');
    } catch (error) { this.notify(error.message); }
  }

  edit(field, value) { this.updateSelection(row => ({...row, [field]: value})); }

  rotationStep(row, free = false) {
    return rectType(row.type) ? 90 : free ? 0 : this.angleStep;
  }

  setAngle(angle) {
    if (!Number.isFinite(angle)) return this.panel?.refresh();
    if (this.mode === 'stamp') this.placement.angle = snapAngle(angle, this.rotationStep(this.placement, true));
    else this.updateSelection(row => withMarkAngle(row, angle));
    this.panel?.refresh();
  }

  rotate(direction) {
    const target = this.mode === 'stamp' ? this.placement : this.selection?.row;
    if (!target) return;
    const increment = this.rotationStep(target) || 15;
    const angle = markAngle(target) / increment;
    const next = direction > 0 ? Math.floor(angle + 1e-8) + 1 : Math.ceil(angle - 1e-8) - 1;
    this.setAngle(next * increment);
  }

  remove() { this.updateSelection(() => null); }
  replace(type) {
    if (this.selection && type && type !== this.selection.type) {
      this.updateSelection(row => stamp(type, row.x, row.z, {...row, angle: markAngle(row)}));
    }
  }

  previewDirection(shiftKey) {
    if (this.guidePointer) this.move({...this.guidePointer, shiftKey});
  }

  inferenceShortcut(event) {
    if (!this.drawingWithGuides || (!this.pathDraft && !this.gesture?.straight) ||
      event.target !== this.editor.ctx.renderer.domElement || event.ctrlKey || event.metaKey || event.altKey) return false;
    const key = event.code;
    if (key === 'ShiftLeft' || key === 'ShiftRight') {
      this.previewDirection(true);
      return true;
    }
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown'].includes(key)) return false;
    event.preventDefault();
    if (event.repeat) return true;
    if (this.axisLock?.key === key) this.axisLock = null;
    else {
      const direction = key === 'ArrowRight' ? floorAxis(0) : key === 'ArrowLeft' ? floorAxis(1) : this.lastDirection;
      if (direction) this.axisLock = {key, direction};
    }
    this.previewDirection(event.shiftKey);
    return true;
  }

  onKeyUp(event) {
    if (this.enabled && this.drawingWithGuides && !event.shiftKey &&
      (event.code === 'ShiftLeft' || event.code === 'ShiftRight')) this.previewDirection(false);
  }

  onKey(event) {
    if (!this.enabled) return false;
    if (this.inferenceShortcut(event)) return true;
    if (event.code === 'Escape' || this.gesture && (event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault();
      if (this.gesture) this.cancelGesture();
      else if (this.pathDraft) this.cancelPath();
      else if (this.mode !== 'select') this.setMode('select');
      else this.selectMark(null);
      return true;
    }
    if (this.pathDraft && !this.gesture) {
      if (event.code === 'Enter' && event.target?.tagName !== 'BUTTON') {
        event.preventDefault(); this.finishPath(); return true;
      }
      if (event.code === 'Backspace' || (event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
        event.preventDefault(); this.undoPathPoint(); return true;
      }
    }
    if (event.code === 'Delete' || event.code === 'Backspace') {
      event.preventDefault();
      if (!this.gesture && this.mode === 'select') this.remove();
      return true;
    }
    if (this.gesture) { event.preventDefault(); return true; }
    return false;
  }
}
