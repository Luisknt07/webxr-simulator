import * as THREE from 'three';
import behaviors from '../contracts/behaviors.js';
import {disposeDetached} from '../functions/presentacion/runtime/IndustrialPrefabs.js';
import facilityDesigns from '../functions/presentacion/schema/facility-designs.cjs';
import materialSchema from '../../../packages/render-three/schema/materials.js';

const floorSchema = behaviors.industrialFloor;
const AXES = ['x', 'y', 'z'];
const EPSILON = .0001;
const CENTER = 'center';
const ANCHORS = ['min', CENTER, 'max'];
const MARKING_RECTANGLES = ['walkways', 'zones', 'bays', 'crossings', 'vehicleLanes', 'vehicleStops'];
const equipment = new Set(['source', 'conveyor', 'robot', 'vehicle', 'palletQueue', 'processor']);
const isIdentity = object => Math.abs(object.quaternion.w) > 1 - EPSILON && object.scale.toArray().every(value => value > 0);
const aligned = entry => entry.descriptor.type === 'box' && isIdentity(entry.object);
const sizeOf = bounds => bounds.max.clone().sub(bounds.min);
const middle = (min, max) => (min + max) / 2;
const same = (a, b) => Math.abs(a - b) < EPSILON;
const clamp = THREE.Math.clamp;
const floorName = 'CEDI · RV suelo continuo';
const roofName = 'CEDI · RV cubierta industrial cerrada';
const appearanceSurfaces = new Map([
  ['slab', 'slab'], ['side', 'walls'], ['end', 'walls'], ['lintel', 'walls'], ['roof', 'roof'], ['beam', 'beams']
]);

export const FACILITY_ROLE = {
  slab: 'Piso', roof: 'Cubierta', side: 'Muros laterales', end: 'Fachadas',
  lintel: 'Dinteles', glazing: 'Ventanales', beam: 'Vigas', fixture: 'Iluminación',
  dock: 'Muelles y accesos', wall: 'Elementos de pared', workshop: 'Paneles interactivos', marker: 'Cámaras y puntos de inicio',
  floorPlan: 'Señalización y recorridos',
  equipment: 'Equipos', stock: 'Cargas', other: 'Otros objetos'
};

export function facilityLayoutSession(runtime) {
  return runtime.facilityLayout || (runtime.facilityLayout = new FacilityLayoutSession(runtime));
}

export function facilitySurfaceSlots(site) {
  const slots = new Set();
  for (const row of site.items) {
    const slot = appearanceSurfaces.get(row.role);
    if (slot && row.entry?.object.children[0]?.isMesh && !row.entry.descriptor.prefab) slots.add(slot);
  }
  return slots;
}

export function facilityFinishSlot(entry) {
  if (entry.descriptor.prefab || !entry.object.children[0]?.isMesh) return undefined;
  const slot = appearanceSurfaces.get(roleOf(entry, entry.object.name));
  return Object.hasOwn(facilityDesigns.textures, slot) ? slot : undefined;
}

function storedLayout(value) {
  if (value == null) return null;
  const {version, width, depth, height, anchorX, anchorZ, minX, minZ} = value;
  if (version !== 1 || ![width, depth, height].every(Number.isFinite) ||
      width < 2 || width > 500 || depth < 2 || depth > 500 || height < 2 || height > 50 ||
      !ANCHORS.includes(anchorX) || !ANCHORS.includes(anchorZ)) {
    throw new Error('Indica medidas de 2 a 500 m y una altura de 2 a 50 m.');
  }
  const anchored = minX !== undefined || minZ !== undefined;
  if (anchored && ![minX, minZ].every(number => Number.isFinite(number) && Math.abs(number) <= 10000)) {
    throw new Error('La referencia del perímetro no es válida.');
  }
  return {version, width, depth, height, anchorX, anchorZ, ...(anchored ? {minX, minZ} : {})};
}

function roleOf(entry, name) {
  const {descriptor} = entry;
  if (descriptor.type === 'industrialFloor') return 'floorPlan';
  if (descriptor.type === behaviors.workshop.surfaces.descriptorType) return 'workshop';
  const role = (entry.object.userData.editorBehaviors || entry.object.userData.editorDefaultBehaviors || [])
    .find(config => config.type === 'facilityPart' && config.enabled !== false)?.role;
  if (role) return ['dock', 'glazing'].includes(role) || aligned(entry) ? role : 'other';
  if (name === floorName && aligned(entry)) return 'slab';
  if (name === roofName && aligned(entry)) return 'roof';
  if (aligned(entry)) {
    if (/^CEDI · RV pared lateral (izquierda|derecha)$/.test(name)) return 'side';
    if (/^CEDI · (pared de muelles|RV pared (frontal|posterior))$/.test(name)) return 'end';
    if (name === 'CEDI · dintel de acceso') return 'lintel';
    if (name.startsWith('CEDI · RV viga transversal')) return 'beam';
    if (name.startsWith('CEDI · RV luminaria LED')) return 'fixture';
  }
  if (/^CEDI · (perfiles|vidrio) del ventanal (oeste|este)$/.test(name)) return 'glazing';
  if (/^(REC-01|DES-01)( ·|-P\d+ ·)| camión (REC-01|DES-01)$|^Salida peatonal|^Panel de estación · MUELLE ·/.test(name)) return 'dock';
  if (equipment.has(descriptor.prefab)) return 'equipment';
  if (descriptor.prefab === 'product') return 'stock';
  return 'other';
}

function designMaterial(object, role, surface, label) {
  if (!surface) return null;
  const {module, ...finish} = surface;
  const config = {...materialSchema.getPreset(finish.preset), ...finish, name: label};
  if (finish.preset === 'custom') config.colorMapMode = 'none';
  if (module) {
    const {x, y, z} = object.scale;
    config.repeatX = clamp((role === 'side' ? z : x) / module, .05, 100);
    config.repeatY = clamp((role === 'slab' || role === 'roof' ? z : y) / module, .05, 100);
  }
  return {...config, type: 'surfaceMaterial', enabled: true, slot: 'mesh:0:0'};
}

function retainMap(previous, next, matches) {
  if (!next.size) return null;
  return previous?.size === next.size && Array.from(next).every(([key, value]) => matches(previous.get(key), value)) ? previous : next;
}

function materialFor(appearance, object, role, slot) {
  if (appearance.textures?.[slot] === facilityDesigns.original) return null;
  const design = facilityDesigns.designs.find(value => value.id === appearance.id);
  const texture = facilityDesigns.textures[slot]?.options.find(option => option.id === appearance.textures?.[slot]);
  return designMaterial(object, role, texture?.finish || design.surfaces?.[slot], texture?.label || design.label);
}

// Measure the authored pose even when a forklift or pallet is in motion.
// Nested runtime bodies and interactive labels belong to other objects.
function footprint(entry, position, quaternion, scale) {
  const bounds = new THREE.Box3();
  const rootMatrix = new THREE.Matrix4().compose(position, quaternion, scale);
  const visit = (node, matrix) => {
    if (!node.visible || node.userData.editorHelper || node.userData.editorRuntimeHelper ||
        (node !== entry.object && node.userData.editorId && !node.userData.editorId.startsWith(entry.id + '/'))) return;
    if (node.isMesh && node.geometry && !node.userData.editorNonCollidable) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      if (node.geometry.boundingBox && !node.geometry.boundingBox.isEmpty()) bounds.union(node.geometry.boundingBox.clone().applyMatrix4(matrix));
    }
    for (const child of node.children) {
      if (child.matrixAutoUpdate) child.updateMatrix();
      visit(child, matrix.clone().multiply(child.matrix));
    }
  };
  visit(entry.object, rootMatrix);
  return bounds.isEmpty() ? new THREE.Box3(position.clone(), position.clone()) : bounds;
}

function snapshot(runtime, roomId, originals) {
  const {document} = runtime;
  const items = [];
  const markers = new Set([
    ...(document.studio?.entities || []).filter(entity => entity.type === 'camera'),
    ...(document.studio?.spawns || [])
  ].filter(value => value.roomId === roomId).map(value => value.objectId));
  for (const entry of document.additions.values()) {
    if (entry.roomId !== roomId || !entry.object.visible) continue;
    const object = entry.object, name = object.name || 'Objeto';
    const previous = originals.get(entry.id);
    const record = (roomId === runtime.roomId && runtime.records.get(entry.id)) || object;
    const position = (previous?.position || record.position).clone(), scale = (previous?.scale || record.scale).clone();
    const role = markers.has(entry.id) ? 'marker' : roleOf(entry, name);
    const descriptor = previous?.descriptor || entry.descriptor;
    const bounds = previous?.bounds.clone() || footprint(entry, position, record.quaternion, scale);
    items.push({id: entry.id, name, role, entry, position, scale, bounds, descriptor});
  }
  const slab = items.find(row => row.role === 'slab'), roof = items.find(row => row.role === 'roof');
  const markings = items.filter(row => row.role === 'floorPlan');
  const boundary = slab?.bounds.clone();
  if (boundary) {
    boundary.min.y = boundary.max.y;
    boundary.max.y = roof ? roof.bounds.min.y : Math.max(boundary.min.y, ...items.map(row => row.bounds.max.y));
  }
  const plan = markings[0]?.descriptor.bounds;
  const display = boundary || new THREE.Box3();
  if (!boundary) {
    items.forEach(row => { if (row.role !== 'workshop') display.union(row.bounds); });
    if (plan && !display.isEmpty()) {
      const {position} = markings[0];
      display.min.set(plan[0] + position.x, markings[0].descriptor.floorY + position.y, plan[1] + position.z);
      display.max.x = plan[2] + position.x; display.max.z = plan[3] + position.z;
    }
    if (display.isEmpty()) {
      const root = document.getRoot(roomId);
      if (root?.visible) {
        root.updateWorldMatrix(true, true);
        const inverse = new THREE.Matrix4().getInverse(root.matrixWorld);
        root.traverseVisible(node => {
          if (!node.isMesh || !node.userData.editorNative || node.userData.editorRuntimeHelper || node.userData.editorNonCollidable) return;
          if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
          display.union(node.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, node.matrixWorld)));
        });
      }
    }
  }
  const sides = items.filter(row => row.role === 'side');
  const faces = items.filter(row => row.role === 'end');
  const editable = Boolean(slab && roof && sides.length === 2 &&
    sides.some(row => same(row.position.x, boundary.min.x)) && sides.some(row => same(row.position.x, boundary.max.x)) &&
    faces.some(row => same(row.position.z, boundary.min.z)) && faces.some(row => same(row.position.z, boundary.max.z)) &&
    markings.every(row => isIdentity(row.entry.object) && row.scale.distanceToSquared(new THREE.Vector3(1, 1, 1)) < EPSILON));
  if (editable) {
    for (const row of items) {
      if (row.role === 'other' && row.name.startsWith('Guía ·') &&
          Math.min(Math.abs(row.position.x - boundary.min.x), Math.abs(row.position.x - boundary.max.x)) < .45) row.role = 'wall';
    }
  }
  return {roomId, items, bounds: display.isEmpty() ? null : display, editable, markings};
}

function anchoredStart(min, max, length, anchor) {
  if (anchor === 'min') return min;
  if (anchor === 'max') return max - length;
  return middle(min, max) - length / 2;
}

function shiftNearEnd(value, min, max, startDelta, endDelta) {
  // Preserve the operating cell. Stretch the approach in the last 3 metres
  // and move outdoor waypoints rigidly with their dock.
  const margin = Math.min(3, (max - min) / 2);
  const fraction = (distance, change) => clamp(1 - distance / Math.max(margin, Math.abs(change) + .05), 0, 1);
  return value + startDelta * fraction(value - min, Math.max(0, startDelta)) + endDelta * fraction(max - value, Math.min(0, endDelta));
}

function signsAndRoutes(row, mapX, mapZ, wallX, wallZ, roofDelta) {
  const old = row.descriptor, p = row.position;
  const [x1, z1, x2, z2] = old.bounds;
  const model = {...old, bounds: [mapX(x1 + p.x) - p.x, mapZ(z1 + p.z) - p.z, mapX(x2 + p.x) - p.x, mapZ(z2 + p.z) - p.z]};
  if (old.paintStrokes) model.paintStrokes = old.paintStrokes.map(stroke => ({...stroke,
    points: stroke.points.map(([x, z]) => [mapX(x + p.x) - p.x, mapZ(z + p.z) - p.z])}));
  for (const key of Object.keys(floorSchema.LIMITS)) {
    const vehicleMarking = key.startsWith('vehicle');
    model[key] = (old[key] || []).map(values => {
      const copy = values.slice(), rect = MARKING_RECTANGLES.includes(key);
      const onWall = key === 'signs' && values[6] === 1;
      if (onWall) copy[0] = wallX(values[0] + p.x) - p.x;
      else if (!vehicleMarking) copy[0] = mapX(values[0] + p.x) - p.x;
      copy[1] = (onWall ? wallZ : mapZ)(values[1] + p.z) - p.z;
      if (onWall && values[5] > 3.72) copy[5] = Math.max(0, values[5] + roofDelta);
      if (rect) {
        if (!vehicleMarking) copy[2] = mapX(values[2] + p.x) - p.x;
        copy[3] = mapZ(values[3] + p.z) - p.z;
      }
      return copy;
    });
  }
  return floorSchema.normalize(model);
}

export function previewFacility(site, input, reference = site.bounds) {
  if (!site.editable) throw new Error('Este escenario tiene un plano de consulta. La edición de medidas requiere una nave rectangular compatible.');
  const spec = storedLayout(input), base = site.bounds, bounds = base.clone();
  const changes = new Map();
  if (!spec) return {spec: null, bounds, changes, issues: [], site};
  const west = spec.minX ?? anchoredStart(reference.min.x, reference.max.x, spec.width, spec.anchorX);
  const north = spec.minZ ?? anchoredStart(reference.min.z, reference.max.z, spec.depth, spec.anchorZ);
  const east = west + spec.width, south = north + spec.depth;
  bounds.min.set(west, base.min.y, north); bounds.max.set(east, base.min.y + spec.height, south);
  const shiftMin = bounds.min.clone().sub(base.min), shiftMax = bounds.max.clone().sub(base.max);
  const room = sizeOf(base), issues = new Set();
  const changed = shiftMin.lengthSq() + shiftMax.lengthSq() > EPSILON ** 2;
  if (!changed) return {spec: null, bounds, changes, issues: [], site};
  const edge = (axis, value) => value <= middle(base.min[axis], base.max[axis]) ? shiftMin[axis] : shiftMax[axis];
  const nearestWall = (axis, value) => Math.min(Math.abs(value - base.min[axis]), Math.abs(value - base.max[axis]));
  const wallX = x => x + (nearestWall('x', x) < .25 ? edge('x', x) : 0);
  const wallZ = z => z + (nearestWall('z', z) < .25 ? edge('z', z) : 0);
  const mapX = x => shiftNearEnd(x, base.min.x, base.max.x, shiftMin.x, shiftMax.x);
  const mapZ = z => shiftNearEnd(z, base.min.z, base.max.z, shiftMin.z, shiftMax.z);
  for (const row of site.items) {
    const {role, name} = row, from = row.bounds, projected = from.clone();
    const position = row.position.clone(), scale = row.scale.clone();
    const setSpan = (axis, min, max) => {
      const extent = from.max[axis] - from.min[axis];
      if (max - min < .015 || extent < EPSILON) { issues.add('Falta espacio para «' + name + '».'); return; }
      const ratio = (max - min) / extent;
      position[axis] = min + (row.position[axis] - from.min[axis]) * ratio;
      scale[axis] *= ratio;
      projected.min[axis] = min; projected.max[axis] = max;
    };
    const move = (axis, delta) => {
      position[axis] += delta; projected.min[axis] += delta; projected.max[axis] += delta;
    };
    const expand = axis => setSpan(axis, from.min[axis] + shiftMin[axis], from.max[axis] + shiftMax[axis]);
    if (role === 'slab' || role === 'roof') {
      expand('x'); expand('z');
      if (role === 'roof') move('y', shiftMax.y);
    } else if (role === 'side') {
      move('x', edge('x', position.x)); expand('z');
      setSpan('y', from.min.y, from.max.y + shiftMax.y);
    } else if (role === 'end' || role === 'lintel') {
      move('z', edge('z', position.z));
      setSpan('y', from.min.y, from.max.y + shiftMax.y);
      if (role === 'end') setSpan('x', wallX(from.min.x), wallX(from.max.x));
      if (role === 'lintel' && (from.min.x < west + .15 || from.max.x > east - .15)) {
        const face = position.z < middle(north, south) ? 'norte' : 'sur';
        issues.add('Mantén la abertura del acceso ' + face + ' de ' + (from.max.x - from.min.x).toFixed(2) + ' m dentro del piso.');
      }
    } else if (role === 'glazing') {
      const factor = (spec.depth + .16) / (room.z + .16);
      const newCenter = middle(north, south), oldCenter = middle(base.min.z, base.max.z);
      setSpan('z', newCenter + (from.min.z - oldCenter) * factor, newCenter + (from.max.z - oldCenter) * factor);
      move('x', edge('x', middle(from.min.x, from.max.x))); move('y', shiftMax.y);
    } else if (role === 'beam' || role === 'fixture') {
      if (role === 'beam') expand('x');
      else move('x', west + (row.position.x - base.min.x) * spec.width / room.x - row.position.x);
      move('z', north + (row.position.z - base.min.z) * spec.depth / room.z - row.position.z);
      move('y', shiftMax.y);
    } else if (role === 'dock') {
      const side = middle(from.min.z, from.max.z);
      move('z', edge('z', side));
    } else if (role === 'wall') {
      move('x', edge('x', position.x)); move('z', mapZ(position.z) - position.z);
    } else if (role === 'workshop') {
      if (!row.entry) move('x', shiftMin.x);
      else {
        if (nearestWall('x', position.x) <= .65) move('x', edge('x', position.x));
        if (nearestWall('z', position.z) <= .65) move('z', edge('z', position.z));
      }
    } else if (role === 'marker') {
      for (const axis of AXES) {
        const margin = axis === 'y' && position.y < base.min.y + .2 ? 0 : .25;
        move(axis, clamp(position[axis], bounds.min[axis] + margin, bounds.max[axis] - margin) - position[axis]);
      }
    }
    if (role === 'floorPlan') {
      try {
        const descriptor = signsAndRoutes(row, mapX, mapZ, wallX, wallZ, shiftMax.y);
        changes.set(row.id, {position, scale, descriptor, bounds: from});
      } catch (_) { issues.add('La reducción deja sin espacio a un recorrido o una zona señalizada.'); }
      continue;
    }
    if (['equipment', 'stock', 'other', 'dock', 'wall'].includes(role)) {
      // Existing tolerances are retained, for example a sign embedded in a
      // wall or a door that sits across the edge of the slab.
      const outer = role === 'dock' ? ['x', 'y'] : AXES;
      if (outer.some(axis => projected.min[axis] < bounds.min[axis] - Math.max(.04, base.min[axis] - from.min[axis]) - EPSILON ||
          projected.max[axis] > bounds.max[axis] + Math.max(.04, from.max[axis] - base.max[axis]) + EPSILON)) {
        issues.add('Falta espacio para «' + name + '».');
      }
    }
    if (!position.equals(row.position) || !scale.equals(row.scale)) changes.set(row.id, {position, scale, bounds: projected});
  }
  if (shiftMax.y < 0) {
    for (const upper of site.items.filter(row => row.role === 'beam' || row.role === 'fixture')) {
      const projected = changes.get(upper.id)?.bounds;
      if (!projected) continue;
      for (const station of site.items.filter(row => row.role === 'equipment' || row.role === 'stock')) {
        if (projected.intersectsBox(station.bounds) && !upper.bounds.intersectsBox(station.bounds)) {
          issues.add('Una viga o luminaria quedaría sobre «' + station.name + '» sin espacio libre.');
        }
      }
    }
  }
  return {spec: {...spec, minX: west, minZ: north}, bounds, changes, issues: Array.from(issues), site, mapZ};
}

class FacilityLayoutSession {
  constructor(runtime) {
    this.runtime = runtime;
    this.originals = new Map();
    this.active = null;
  }

  get editing() {
    const {editor} = this.runtime.ctx;
    return editor?.simulation === this.runtime && editor.active;
  }

  get roomId() { return this.editing ? this.runtime.ctx.editor.roomId : this.runtime.roomId; }

  scope(roomId) {
    const {editor, studio} = this.runtime.ctx;
    return JSON.stringify([editor?.currentProject?.id, editor?.projectGeneration, studio?.client?.user?.id, studio?.room?.id, roomId]);
  }

  select(value, roomId) {
    const next = storedLayout(value), identity = this.scope(roomId);
    const changed = identity !== this.identity || JSON.stringify(next) !== JSON.stringify(this.active);
    this.identity = identity;
    this.active = next;
    if (changed) this.pendingAuthoring = null;
    return changed;
  }

  inspect() {
    const {runtime, roomId} = this, site = snapshot(runtime, roomId, this.originals);
    const workshop = runtime.ctx.workshop || runtime.ctx.studio?.workshop;
    const root = runtime.document.getRoot(roomId);
    if (root && workshop?.view) {
      root.updateWorldMatrix(true, false);
      const inverse = new THREE.Matrix4().getInverse(root.matrixWorld);
      const offset = workshop.facilityOffset?.clone().applyMatrix4(inverse).sub(new THREE.Vector3().applyMatrix4(inverse)) || new THREE.Vector3();
      for (const {item, node} of workshop.view.nodes.values()) {
        if (!item.stationSlot || workshop.projectSurfaces?.has(item.id) || !node.visible) continue;
        const bounds = new THREE.Box3().setFromObject(node).applyMatrix4(inverse);
        if (bounds.isEmpty()) continue;
        bounds.translate(offset.clone().negate());
        const position = node.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse).sub(offset);
        site.items.push({id: item.id, name: node.name, role: 'workshop', position, bounds, scale: node.scale});
      }
    }
    return site;
  }

  workshopOffset(referenceX = this.mounted?.site.bounds.min.x) {
    if (referenceX === undefined) return null;
    const {document} = this.runtime, root = document.getRoot(this.roomId);
    if (!root) return null;
    let west = this.mounted?.bounds.min.x;
    if (west === undefined) {
      const floor = Array.from(document.additions.values()).find(entry => entry.roomId === this.roomId && roleOf(entry, entry.object.name) === 'slab');
      if (!floor) return null;
      const {position, quaternion, scale} = floor.object;
      west = footprint(floor, position, quaternion, scale).min.x;
    }
    const offset = west - referenceX;
    if (same(offset, 0)) return null;
    root.updateWorldMatrix(true, false);
    return root.localToWorld(new THREE.Vector3(offset, 0, 0)).sub(root.localToWorld(new THREE.Vector3()));
  }

  access(appearance = false) {
    const {ctx, running} = this.runtime, {editor, studio} = ctx;
    if (ctx.roomTransition || editor?.loadingProject || this.runtime.document.loading) return 'Espera a que termine de cargar el escenario.';
    if (studio?.room && studio.room.role !== 'host') return appearance ? 'El anfitrión puede cambiar el diseño de la instalación.' : 'El anfitrión puede ajustar las medidas de la sala.';
    if (!appearance && (editor?.practiceController || editor?.transientPractice)) return 'Esta práctica usa las medidas asignadas.';
    if (this.editing) return editor.canEditDocument() ? '' : 'Tu acceso a este proyecto permite consultar el plano.';
    if (!running) return 'Inicia la simulación para ajustar la instalación.';
    if (ctx.demo?.simulation === this.runtime) return '';
    const project = editor?.currentProject;
    const example = project?.access?.role === 'public' && project.publicSceneId || project?.access?.role === 'library' && project.librarySceneId;
    if (editor?.simulation === this.runtime && !editor.accessLoadFailed && (example || editor.canEditDocument())) return '';
    return 'Tu acceso a este proyecto permite consultar el plano.';
  }

  async apply(value) {
    const {runtime, roomId} = this, {ctx} = runtime;
    const blocked = this.access();
    if (blocked) throw new Error(blocked);
    if (this.applying || runtime.equipmentDesign?.applying) throw new Error('Hay un ajuste en curso.');
    if (this.editing) {
      const changed = this.commitToDocument(previewFacility(this.inspect(), value));
      if (changed) this.select(null, roomId);
      return changed;
    }
    const operations = ctx.demo?.operations || ctx.editor?.lineMonitors?.extension?.operations;
    if (ctx.drivingVehicle || runtime.held.size || ctx.studio?.sharedGrabs?.size || operations?.missions?.active ||
        runtime.packingChallenge?.status()?.phase === 'running') {
      throw new Error('Baja del vehículo, libera las cargas y termina la misión antes de cambiar las medidas.');
    }
    const site = this.inspect(), next = previewFacility(site, value, this.mounted?.bounds || site.bounds);
    if (next.issues.length) throw new Error(next.issues[0]);
    const prior = this.active, priorPending = this.pendingAuthoring, identity = this.scope(roomId);
    if (!this.select(next.spec, roomId)) return;
    const options = {initialStock: 'strict', keepView: true};
    const restart = () => ctx.demo?.simulation === runtime ? ctx.demo.restart() :
      ctx.studio ? ctx.studio.restartSimulationTurn(options) : ctx.editor.startRuntime(options);
    this.applying = true;
    try {
      await restart();
      if (!runtime.running || identity !== this.scope(roomId)) throw new Error('La instalación cambió durante el ajuste.');
      this.keepCameraInside(next.bounds);
      if (!ctx.studio?.room && ctx.editor?.editorEnabled && ctx.editor.canEditDocument() && next.spec) {
        this.pendingAuthoring = identity;
      }
    } catch (error) {
      if (identity === this.scope(roomId)) {
        this.select(prior, roomId);
        this.pendingAuthoring = priorPending;
        await restart();
      }
      throw error;
    } finally { this.applying = false; }
    if (ctx.studio?.room?.role === 'host') await ctx.studio.publishRoom();
    return true;
  }

  adoptTurn() {
    const {roomId} = this;
    if (!this.editing) return;
    if (this.active && this.pendingAuthoring === this.scope(roomId) && !this.access()) {
      this.commitToDocument(previewFacility(this.inspect(), this.active));
      this.select(null, roomId);
    }
    const appearance = this.turnAppearance(roomId);
    if (appearance?.pending && !this.access(true)) {
      this.commitAppearance(roomId, appearance.value);
      this.appearanceOverride = null;
    }
  }

  turnAppearance(roomId = this.roomId) {
    if (this.appearanceOverride && this.appearanceOverride.scope !== this.scope(roomId)) this.appearanceOverride = null;
    return this.appearanceOverride;
  }

  savedAppearance(roomId) {
    return this.runtime.document.studio?.facilityAppearances?.find(row => row.roomId === roomId) || facilityDesigns.defaults;
  }

  appearance(roomId = this.roomId) {
    return (!this.editing && this.turnAppearance(roomId)?.value) || this.savedAppearance(roomId);
  }

  finishAppearance(roomId = this.roomId) {
    const preview = this.finishPreview;
    return preview && preview.scope === this.scope(roomId) && preview.editing === this.editing ? preview.value : this.appearance(roomId);
  }

  previewFinish(value, site) {
    const roomId = this.roomId;
    if (site?.roomId !== roomId || this.applying || this.appearanceAccess(site)) return;
    this.finishPreview = {scope: this.scope(roomId), editing: this.editing, value: facilityDesigns.normalize(value)};
  }

  cancelFinishPreview() { this.finishPreview = null; }

  lighting(roomId = this.roomId) {
    const id = this.appearance(roomId).lighting;
    return id && facilityDesigns.lights.find(row => row.id === id);
  }

  appearanceId(roomId = this.roomId) { return this.appearance(roomId).id; }

  restoreAppearance(roomId, value) {
    if (value === undefined) { this.appearanceOverride = null; return; }
    const prior = this.turnAppearance(roomId);
    if (!prior || facilityDesigns.signature(prior.value) !== facilityDesigns.signature(value)) {
      this.appearanceOverride = {scope: this.scope(roomId), value, pending: false};
    }
  }

  commitAppearance(roomId, value) {
    const {document, ctx} = this.runtime;
    if (facilityDesigns.signature(this.savedAppearance(roomId)) === facilityDesigns.signature(value)) return;
    if (document.transaction || ctx.editor?.pendingEdits || ctx.editor?.busy) throw new Error('Termina la edición actual para cambiar la instalación.');
    const appearances = (document.studio?.facilityAppearances || []).filter(row => row.roomId !== roomId);
    if (!facilityDesigns.isOriginal(value)) appearances.push({roomId, ...value});
    document.setStudio({facilityAppearances: appearances});
  }

  appearanceAccess(site) {
    return this.access(true) || (facilitySurfaceSlots(site).size ? '' : 'Este plano no tiene superficies de instalación compatibles.');
  }

  changeAppearance(selection, site) {
    this.cancelFinishPreview();
    const {roomId, runtime} = this;
    const value = facilityDesigns.normalize(selection);
    if (site?.roomId !== roomId) throw new Error('El escenario cambió. Abre su plano para elegir un diseño.');
    const blocked = this.appearanceAccess(site);
    if (blocked) throw new Error(blocked);
    if (this.applying) throw new Error('Espera a que se apliquen las medidas.');
    if (facilityDesigns.signature(this.appearance(roomId)) === facilityDesigns.signature(value)) return false;
    if (this.editing) this.commitAppearance(roomId, value);
    else {
      const {editor, studio} = runtime.ctx;
      const pending = !studio?.room && editor?.editorEnabled && editor.canEditDocument();
      this.appearanceOverride = {scope: this.scope(roomId), value, pending};
    }
    return true;
  }

  appearanceMaterials(roomId) {
    return this.appearancePresentation(roomId)?.materials || null;
  }

  appearancePresentation(roomId) {
    const appearance = this.appearance(roomId);
    if (appearance.id === facilityDesigns.original && !appearance.components && !appearance.textures) { this.appearanceCache = null; return null; }
    const {document, ctx} = this.runtime;
    const key = [roomId, JSON.stringify([appearance.id, appearance.components, appearance.textures]), document.loadGeneration,
      document.additions.size, ctx.editor?.changeVersion, this.mounted];
    if (this.appearanceCache && key.every((value, index) => value === this.appearanceCache.key[index])) return this.appearanceCache;
    const materials = new Map(), components = new Map(), slabJoints = new Map();
    document.additions.forEach(entry => {
      const {object} = entry, source = object.children[0];
      if (entry.roomId !== roomId || entry.descriptor.prefab || !source?.isMesh) return;
      const role = roleOf(entry, object.name), slot = appearanceSurfaces.get(role);
      const config = materialFor(appearance, object, role, slot);
      if (config) materials.set(entry.object, config);
      if (role === 'slab' && appearance.textures?.slab === 'jointed-concrete') {
        slabJoints.set(object, {key: object.scale.toArray().join(':'), size: object.scale.clone()});
      }
      const component = facilityDesigns.components[slot]?.options.find(option => option.id === appearance.components?.[slot]);
      if (component) {
        const size = object.scale.clone();
        components.set(source, {key: [component.id, role, ...size.toArray()].join(':'), type: component.id, label: component.label, role, size});
      }
    });
    this.appearanceCache = {key,
      materials: retainMap(this.appearanceCache?.materials, materials, (a, b) => a && JSON.stringify(a) === JSON.stringify(b)),
      components: retainMap(this.appearanceCache?.components, components, (a, b) => a?.key === b.key),
      slabJoints: retainMap(this.appearanceCache?.slabJoints, slabJoints, (a, b) => a?.key === b.key)};
    return this.appearanceCache;
  }

  appearanceFinishes(roomId) {
    const values = this.finishAppearance(roomId).finishes;
    if (!values) { this.finishCache = null; return null; }
    const {document, ctx} = this.runtime;
    const key = [roomId, values, document.loadGeneration, document.additions.size, ctx.editor?.changeVersion];
    if (this.finishCache && key.every((value, index) => value === this.finishCache.key[index])) return this.finishCache.meshes;
    const meshes = new Map();
    for (const entry of document.additions.values()) {
      if (entry.roomId !== roomId) continue;
      const finish = values[facilityFinishSlot(entry)];
      if (finish) meshes.set(entry.object.children[0], finish);
    }
    this.finishCache = {key, meshes};
    return meshes;
  }

  finishBase(site, slot, appearance = this.appearance()) {
    const row = site?.items.find(item => item.entry && facilityFinishSlot(item.entry) === slot);
    if (!row) return null;
    const {object, descriptor} = row.entry;
    const config = materialFor(appearance, object, row.role, slot) ||
      this.runtime.document.getBehaviors(object).find(value => value.type === 'surfaceMaterial' && value.enabled !== false);
    const packed = materialSchema.architecture.assets.get(config?.metalnessMap)?.channel === 'SRM';
    return {...config, color: config?.color || descriptor.color || '#a0aaa9', metalness: packed ? 0 : config?.metalness};
  }

  commitToDocument(plan) {
    if (plan.issues.length) throw new Error(plan.issues[0]);
    if (!plan.spec) return false;
    const {runtime} = this, {ctx, document} = runtime;
    if (document.transaction || ctx.editor?.pendingEdits || ctx.editor?.busy) throw new Error('Termina la edición actual antes de ajustar la instalación.');
    document.begin();
    try {
      for (const row of plan.site.items) {
        if (!row.entry) continue;
        const change = plan.changes.get(row.id), {object} = row.entry;
        if (change?.descriptor) document.updateIndustrialFloorPresentation(object, change.descriptor);
        if (change && (!row.position.equals(change.position) || !row.scale.equals(change.scale))) {
          document.setTransform(object, {position: change.position.toArray(), scale: change.scale.toArray()});
        }
        const behaviors = this.adaptedBehaviors(row, change, plan);
        if (behaviors) document.setBehaviors(object, behaviors);
        if (change || behaviors) runtime.invalidateCollision?.(object);
      }
      return document.commit();
    } catch (error) { document.cancel(); throw error; }
    finally { document.getRoot(plan.site.roomId).updateMatrixWorld(true); }
  }

  keepCameraInside(bounds) {
    const {ctx, document, roomId} = this.runtime, camera = ctx.camera, root = document.getRoot(roomId);
    if (!camera?.parent || !root || ctx.vrMode) return;
    const point = root.worldToLocal(camera.getWorldPosition(new THREE.Vector3()));
    const margin = .45;
    const x = clamp(point.x, bounds.min.x + margin, bounds.max.x - margin);
    const z = clamp(point.z, bounds.min.z + margin, bounds.max.z - margin);
    const y = clamp(point.y, bounds.min.y + margin, bounds.max.y - margin);
    if (x === point.x && y === point.y && z === point.z) return;
    camera.position.copy(camera.parent.worldToLocal(root.localToWorld(point.set(x, y, z))));
    camera.updateWorldMatrix(true, false);
  }

  mount(roomId) {
    if (this.identity !== this.scope(roomId)) this.select(null, roomId);
    if (!this.active) return;
    const {runtime} = this, {document} = runtime;
    const site = snapshot(runtime, roomId, this.originals), plan = previewFacility(site, this.active);
    if (plan.issues.length) throw new Error(plan.issues[0]);
    this.mounted = plan;
    const root = document.getRoot(roomId);
    this.root = root;
    const saved = document.facilityOriginals = new Map();
    try {
      for (const row of site.items) {
        const change = plan.changes.get(row.id);
        if (!change && row.entry.descriptor.prefab !== 'vehicle') continue;
        const {object} = row.entry;
        const original = {...row, behaviors: object.userData.editorBehaviors, matrix: object.matrix.clone()};
        this.originals.set(row.id, original);
        if (document._additionRecord && !document.trialOriginals?.has(row.id)) saved.set(row.id, document._additionRecord(row.entry));
        if (change?.descriptor) {
          const replacement = floorSchema.createVisual(THREE, change.descriptor);
          original.content = object.children[0]; original.replacement = replacement;
          if (original.content) object.remove(original.content);
          object.add(replacement);
          row.entry.descriptor = object.userData.editorDescriptor = change.descriptor;
        }
        if (change) {
          object.position.copy(change.position);
          object.scale.copy(change.scale);
          object.updateMatrix();
          runtime.invalidateCollision?.(object);
        }
        const behaviors = this.adaptedBehaviors(row, change, plan);
        if (behaviors) object.userData.editorBehaviors = behaviors;
      }
      root.updateMatrixWorld(true);
    } catch (error) { this.unmount(); throw error; }
  }

  adaptedBehaviors(row, change, plan) {
    const {object} = row.entry, {runtime} = this;
    const config = runtime.document.getBehaviors(object);
    const ratios = change?.scale.clone().divide(row.scale);
    const next = config.map(value => {
      if (value.type === 'vehicle' && value.waypointsJson && plan.mapZ) {
        const points = JSON.parse(value.waypointsJson);
        const home = new THREE.Matrix4().compose(change?.position || row.position, object.quaternion, change?.scale || row.scale);
        const inverse = new THREE.Matrix4().getInverse(home), mapped = new THREE.Vector3();
        return {...value, waypointsJson: JSON.stringify(points.map(point => {
          mapped.set(point.x, 0, point.z).applyMatrix4(home);
          const z = plan.mapZ(mapped.z);
          if (same(z, mapped.z)) return point;
          mapped.z = z;
          mapped.applyMatrix4(inverse);
          return {...point, x: Math.round(mapped.x * 1e6) / 1e6, z: Math.round(mapped.z * 1e6) / 1e6};
        }))};
      }
      if (value.type === 'surfaceMaterial' && ratios && ['slab', 'side', 'end', 'lintel'].includes(row.role)) {
        const {role} = row, x = role === 'side' ? ratios.z : ratios.x, y = role === 'slab' ? ratios.z : ratios.y;
        return {...value, repeatX: clamp(value.repeatX * x, .1, 128), repeatY: clamp(value.repeatY * y, .1, 128)};
      }
      return value;
    });
    return next.some((value, index) => value !== config[index]) ? next : null;
  }

  unmount() {
    if (!this.mounted) return;
    const {runtime, root} = this, detached = [];
    for (const original of this.originals.values()) {
      const {entry, descriptor, content, replacement, position, scale, behaviors, matrix} = original;
      entry.object.position.copy(position);
      entry.object.scale.copy(scale);
      entry.object.matrix.copy(matrix);
      entry.object.userData.editorBehaviors = behaviors;
      if (replacement) {
        entry.object.remove(replacement);
        if (content) entry.object.add(content);
        entry.descriptor = entry.object.userData.editorDescriptor = descriptor;
        detached.push(replacement);
      }
      runtime.invalidateCollision?.(entry.object);
    }
    if (detached.length) disposeDetached(detached, root);
    this.originals.clear();
    delete runtime.document.facilityOriginals;
    this.mounted = null;
    this.root = null;
  }
}
