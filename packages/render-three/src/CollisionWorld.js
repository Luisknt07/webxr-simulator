import * as THREE from 'three';
import {getGeometryTree} from './GeometryAcceleration.js';

const SKIN = 0.002;
const EPSILON = 1e-9;
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const OCCUPANCY_DIRECTIONS = [
  new THREE.Vector3(0.81231, 0.23457, 0.53129).normalize(),
  new THREE.Vector3(-0.41323, 0.85153, -0.32279).normalize(),
  new THREE.Vector3(0.21337, -0.51659, 0.82931).normalize()
];
const geometryTrees = new WeakMap();
const geometryBounds = new WeakMap();
const geometryStates = new WeakMap();
const BROADPHASE_CELL = 4;
const BROADPHASE_MAX_CELLS = 256;

function geometryState(geometry) {
  const position = geometry.attributes && geometry.attributes.position, index = geometry.index;
  const before = geometryStates.get(geometry);
  const dynamic = Boolean(geometry.verticesNeedUpdate || geometry.elementsNeedUpdate);
  if (before && !before.dynamic && !dynamic && before.position === position && before.index === index &&
      before.positionArray === (position && position.array) && before.indexArray === (index && index.array) &&
      before.positionVersion === (position && position.version) && before.indexVersion === (index && index.version) &&
      before.positionData === (position && position.data) && before.indexData === (index && index.data) &&
      before.positionDataArray === (position && position.data && position.data.array) &&
      before.indexDataArray === (index && index.data && index.data.array) &&
      before.positionDataVersion === (position && position.data && position.data.version) &&
      before.indexDataVersion === (index && index.data && index.data.version) &&
      before.positionCount === (position && position.count) && before.indexCount === (index && index.count) &&
      before.drawStart === (geometry.drawRange && geometry.drawRange.start) &&
      before.drawCount === (geometry.drawRange && geometry.drawRange.count) &&
      before.vertices === geometry.vertices && before.faces === geometry.faces &&
      before.verticesCount === (geometry.vertices && geometry.vertices.length) &&
      before.facesCount === (geometry.faces && geometry.faces.length)) return before;

  const state = {geometry, position, index, positionArray: position && position.array, indexArray: index && index.array,
    positionVersion: position && position.version, indexVersion: index && index.version,
    positionData: position && position.data, indexData: index && index.data,
    positionDataArray: position && position.data && position.data.array, indexDataArray: index && index.data && index.data.array,
    positionDataVersion: position && position.data && position.data.version, indexDataVersion: index && index.data && index.data.version,
    positionCount: position && position.count, indexCount: index && index.count,
    drawStart: geometry.drawRange && geometry.drawRange.start, drawCount: geometry.drawRange && geometry.drawRange.count,
    vertices: geometry.vertices, faces: geometry.faces, verticesCount: geometry.vertices && geometry.vertices.length,
    facesCount: geometry.faces && geometry.faces.length, dynamic};
  geometryStates.set(geometry, state);
  return state;
}

function sameGeometry(a, b) {
  return a === b && Boolean(a && !a.dynamic);
}

function sameValues(a, b) { return a.length === b.length && a.every((value, index) => value === b[index]); }

function ancestry(object) {
  const parents = [];
  for (let parent = object.parent; parent; parent = parent.parent) parents.push(parent);
  return parents;
}

function sameAncestry(object, parents) {
  let parent = object.parent;
  for (const expected of parents) {
    if (parent !== expected) return false;
    parent = parent.parent;
  }
  return !parent;
}

function queryOptions(options) {
  return {radius: options.radius, height: options.height, eyeHeight: options.eyeHeight,
    ignore: (options.ignore || []).slice(), hasExtraBoxes: Boolean(options.extraBoxes),
    extraBoxes: (options.extraBoxes || []).reduce((values, box) => values.concat(box.min.toArray(), box.max.toArray()), [])};
}

function sameOptions(a, b) {
  return a.radius === b.radius && a.height === b.height && a.eyeHeight === b.eyeHeight &&
    a.hasExtraBoxes === b.hasExtraBoxes && sameValues(a.ignore, b.ignore) && sameValues(a.extraBoxes, b.extraBoxes);
}

function within(object, ancestor) {
  for (let node = object; node; node = node.parent) if (node === ancestor) return true;
  return false;
}

function boundsOfTriangles(triangles) {
  const box = new THREE.Box3();
  triangles.forEach(item => box.union(item.box));
  return box;
}

function buildTree(triangles) {
  const box = boundsOfTriangles(triangles);
  if (triangles.length <= 16) return {box, triangles};
  const size = box.getSize(new THREE.Vector3());
  const axis = size.x >= size.y && size.x >= size.z ? 'x' : size.y >= size.z ? 'y' : 'z';
  triangles.sort((a, b) => a.center[axis] - b.center[axis]);
  const middle = Math.floor(triangles.length / 2);
  return {box, left: buildTree(triangles.slice(0, middle)), right: buildTree(triangles.slice(middle))};
}

function closedSurface(tree) {
  if (tree.closedSurface) return tree.closedSurface();
  if (tree.closed !== undefined) return tree.closed;
  const pointKey = point => [point.x, point.y, point.z].map(value => Math.round(value * 100000)).join(',');
  const count = node => node.triangles ? node.triangles.length : count(node.left) + count(node.right);
  const indices = new Uint32Array(count(tree) * 3), points = new Map();
  let offset = 0;
  const canonical = point => {
    const key = pointKey(point);
    let id = points.get(key);
    if (id === undefined) { id = points.size; points.set(key, id); }
    indices[offset++] = id;
  };
  const visit = node => {
    if (!node.triangles) { visit(node.left); visit(node.right); return; }
    node.triangles.forEach(({triangle}) => { canonical(triangle.a); canonical(triangle.b); canonical(triangle.c); });
  };
  visit(tree);
  // Pack canonical endpoint IDs into exact integer doubles. Sorted edge runs
  // retain the previous parity test and 1e-5 weld tolerance without millions of
  // allocated edge strings/Map entries for dense imported models.
  const base = Math.max(1, points.size);
  points.clear();
  // Extremely large meshes can exceed double precision's exact integer range.
  // Keep parity exact there as well instead of letting endpoint pairs collide.
  if (base * base > Number.MAX_SAFE_INTEGER) {
    const counts = new Map();
    for (let i = 0; i < indices.length; i += 3) for (let j = 0; j < 3; j++) {
      const a = indices[i + j], b = indices[i + (j + 1) % 3], key = Math.min(a, b) + ',' + Math.max(a, b);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    tree.closed = Array.from(counts.values()).every(count => count % 2 === 0);
    return tree.closed;
  }
  const edges = new Float64Array(indices.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    edges[i] = Math.min(a, b) * base + Math.max(a, b);
    edges[i + 1] = Math.min(b, c) * base + Math.max(b, c);
    edges[i + 2] = Math.min(c, a) * base + Math.max(c, a);
  }
  edges.sort();
  tree.closed = true;
  for (let start = 0; start < edges.length;) {
    let end = start + 1;
    while (end < edges.length && edges[end] === edges[start]) end++;
    if ((end - start) % 2) { tree.closed = false; break; }
    start = end;
  }
  return tree.closed;
}

function treeFor(geometry) {
  if (geometry.isBufferGeometry) return getGeometryTree(geometry);
  let buffer = geometry;
  if (!geometry.isBufferGeometry) buffer = new THREE.BufferGeometry().fromGeometry(geometry);
  const position = buffer.attributes.position, index = buffer.index;
  if (!position) return null;
  const version = geometryState(geometry);
  const cached = geometryTrees.get(geometry);
  if (cached && sameGeometry(cached.version, version)) return cached.tree;
  const triangles = [], count = index ? index.count : position.count;
  const first = Math.max(0, buffer.drawRange.start || 0);
  const end = Math.min(count, first + buffer.drawRange.count);
  for (let i = first; i + 2 < end; i += 3) {
    const vertex = offset => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + offset) : i + offset);
    const triangle = new THREE.Triangle(vertex(0), vertex(1), vertex(2));
    if (!Number.isFinite(triangle.a.lengthSq() + triangle.b.lengthSq() + triangle.c.lengthSq()) || triangle.getArea() < 1e-12) continue;
    const box = new THREE.Box3().setFromPoints([triangle.a, triangle.b, triangle.c]);
    triangles.push({triangle, box, center: box.getCenter(new THREE.Vector3())});
  }
  const tree = triangles.length ? buildTree(triangles) : null;
  geometryTrees.set(geometry, {version, tree});
  return tree;
}

// A CAD mesh can contain overlapping solids whose exit faces coincide. Count
// the orientation of each crossed face so both solids retain their interiors
// and a clear aisle outside them stays traversable.
function containsSolidPoint(tree, point) {
  const hit = new THREE.Vector3(), normal = new THREE.Vector3(), barycentric = new THREE.Vector3();
  for (const direction of OCCUPANCY_DIRECTIONS) {
    const ray = new THREE.Ray(point, direction);
    let winding = 0, onEdge = false;
    const intersect = triangle => {
      if (!ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, hit) || hit.distanceToSquared(point) <= SKIN * SKIN) return false;
      triangle.getBarycoord(hit, barycentric);
      if (Math.min(barycentric.x, barycentric.y, barycentric.z) < 1e-8) onEdge = true;
      winding += Math.sign(triangle.getNormal(normal).dot(direction));
      return false;
    };
    const visit = node => {
      if (!ray.intersectsBox(node.box)) return;
      if (node.triangles) node.triangles.forEach(({triangle}) => intersect(triangle));
      else { visit(node.left); visit(node.right); }
    };
    if (tree.queryRay) tree.queryRay(ray, intersect); else visit(tree);
    // Two triangles of the same face share their edge. A different ray avoids
    // counting that face twice without merging separate pieces of geometry.
    if (!onEdge || direction === OCCUPANCY_DIRECTIONS[OCCUPANCY_DIRECTIONS.length - 1]) return winding !== 0;
  }
}

function queryTree(node, box, callback) {
  if (node && node.query) return node.query(box, triangle => triangle.getArea() >= 1e-12 && callback(triangle));
  if (!node || !node.box.intersectsBox(box)) return false;
  if (node.triangles) {
    for (const item of node.triangles) if (item.box.intersectsBox(box) && callback(item.triangle)) return true;
    return false;
  }
  return queryTree(node.left, box, callback) || queryTree(node.right, box, callback);
}

// Closest points of two finite segments (including parallel/degenerate ones).
function closestSegments(p1, q1, p2, q2) {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.lengthSq(), e = d2.lengthSq(), f = d2.dot(r);
  let s = 0, t = 0;
  if (a <= EPSILON && e <= EPSILON) return [p1.clone(), p2.clone()];
  if (a <= EPSILON) t = THREE.Math.clamp(f / e, 0, 1);
  else {
    const c = d1.dot(r);
    if (e <= EPSILON) s = THREE.Math.clamp(-c / a, 0, 1);
    else {
      const b = d1.dot(d2), denominator = a * e - b * b;
      if (Math.abs(denominator) > EPSILON) s = THREE.Math.clamp((b * f - c * e) / denominator, 0, 1);
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = THREE.Math.clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = THREE.Math.clamp((b - c) / a, 0, 1); }
    }
  }
  return [p1.clone().addScaledVector(d1, s), p2.clone().addScaledVector(d2, t)];
}

function closestCapsuleTriangle(start, end, triangle) {
  const direction = end.clone().sub(start), length = direction.length();
  if (length > EPSILON) {
    const hit = new THREE.Ray(start, direction.clone().divideScalar(length)).intersectTriangle(triangle.a, triangle.b, triangle.c, false, new THREE.Vector3());
    if (hit && hit.distanceToSquared(start) <= length * length) return [hit.clone(), hit];
  }
  let result = [start.clone(), triangle.closestPointToPoint(start, new THREE.Vector3())];
  let distance = result[0].distanceToSquared(result[1]);
  const candidate = [end.clone(), triangle.closestPointToPoint(end, new THREE.Vector3())];
  if (candidate[0].distanceToSquared(candidate[1]) < distance) { result = candidate; distance = candidate[0].distanceToSquared(candidate[1]); }
  [[triangle.a, triangle.b], [triangle.b, triangle.c], [triangle.c, triangle.a]].forEach(edge => {
    const points = closestSegments(start, end, edge[0], edge[1]);
    const next = points[0].distanceToSquared(points[1]);
    if (next < distance) { result = points; distance = next; }
  });
  return result;
}

function capsuleSegment(eye, options) {
  const radius = options.radius === undefined ? 0.25 : options.radius;
  const height = Math.max(radius * 2, options.height === undefined ? 1.6 : options.height);
  const eyeHeight = options.eyeHeight === undefined ? height : options.eyeHeight;
  const bottom = eye.clone(); bottom.y += radius - eyeHeight;
  const top = eye.clone(); top.y += height - radius - eyeHeight;
  return {start: bottom, end: top, radius};
}

function capsuleBounds(capsule) {
  return new THREE.Box3().setFromPoints([capsule.start, capsule.end]).expandByScalar(capsule.radius + SKIN);
}

function shrinkBox(box) {
  const size = box.getSize(new THREE.Vector3());
  const result = box.clone();
  AXES.forEach((axis, index) => {
    const key = ['x', 'y', 'z'][index], inset = Math.min(SKIN, size[key] * 0.1);
    result.min[key] += inset; result.max[key] -= inset;
  });
  return result;
}

// Continuous separating-axis test for a translating AABB against one triangle.
// Surface geometry keeps hollow rooms hollow and handles thin walls at speed.
function sweepTriangle(box, movement, triangle, normal) {
  const center = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const edges = [triangle.b.clone().sub(triangle.a), triangle.c.clone().sub(triangle.b), triangle.a.clone().sub(triangle.c)];
  const face = triangle.getNormal(new THREE.Vector3());
  const axes = AXES.concat([face]);
  edges.forEach(edge => AXES.forEach(axis => axes.push(new THREE.Vector3().crossVectors(edge, axis))));
  let enter = -Infinity, exit = Infinity, contactAxis;
  for (const axis of axes) {
    if (axis.lengthSq() < 1e-14) continue;
    const a = triangle.a.dot(axis), b = triangle.b.dot(axis), c = triangle.c.dot(axis);
    const low = Math.min(a, b, c), high = Math.max(a, b, c);
    const origin = center.dot(axis), speed = movement.dot(axis);
    const radius = half.x * Math.abs(axis.x) + half.y * Math.abs(axis.y) + half.z * Math.abs(axis.z);
    if (Math.abs(speed) < EPSILON) {
      if (origin + radius < low || origin - radius > high) return null;
    } else {
      const first = (low - radius - origin) / speed, last = (high + radius - origin) / speed;
      const near = Math.min(first, last);
      if (near > enter) { enter = near; contactAxis = axis; }
      exit = Math.min(exit, Math.max(first, last));
      if (enter > exit) return null;
    }
  }
  if (exit < 0 || enter > 1) return null;
  if (enter < -1e-7) {
    if (!normal) return null;
    // With a grip already grazing this face, only resist motion farther into it.
    normal.copy(face);
    if (face.dot(center) < face.dot(triangle.a)) normal.negate();
    return movement.dot(normal) < -EPSILON ? 0 : null;
  }
  if (normal) {
    normal.copy(contactAxis).normalize();
    if (normal.dot(movement) > 0) normal.negate();
  }
  return Math.max(0, enter);
}

function sweepOtherBox(box, movement, other, normal) {
  const center = box.getCenter(new THREE.Vector3()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const expanded = other.clone().expandByVector(half);
  if (expanded.containsPoint(center)) {
    if (!normal) return null;
    let nearest = Infinity;
    for (const key of ['x', 'y', 'z']) {
      const low = center[key] - expanded.min[key], high = expanded.max[key] - center[key];
      if (Math.min(low, high) < nearest) {
        nearest = Math.min(low, high);
        normal.set(0, 0, 0);
        normal[key] = low < high ? -1 : 1;
      }
    }
    return movement.dot(normal) < -EPSILON ? 0 : null;
  }
  let enter = -Infinity, exit = Infinity, contactAxis;
  for (const key of ['x', 'y', 'z']) {
    if (Math.abs(movement[key]) < EPSILON) {
      if (center[key] < expanded.min[key] || center[key] > expanded.max[key]) return null;
    } else {
      const first = (expanded.min[key] - center[key]) / movement[key], last = (expanded.max[key] - center[key]) / movement[key];
      const near = Math.min(first, last);
      if (near > enter) { enter = near; contactAxis = key; }
      exit = Math.min(exit, Math.max(first, last));
      if (enter > exit) return null;
    }
  }
  if (exit < 0 || enter > 1) return null;
  if (normal) {
    normal.set(0, 0, 0);
    normal[contactAxis] = -Math.sign(movement[contactAxis]);
  }
  return Math.max(0, enter);
}

/** Kinematic surface collisions shared by authoring, desktop, WebXR and equipment. */
export default class CollisionWorld {
  constructor(ctx, document) {
    this.ctx = ctx;
    this.document = document;
    this.roomId = null;
    this.root = null;
    this.entries = [];
    this.entryByObject = new WeakMap();
    this.spatialCells = new Map();
    this.spatialGlobal = new Set();
    this.entryOrder = 0;
    this.frameActive = false;
    this.dirty = true;
    this.snapshotRoot = null;
    this.snapshotVersion = 0;
    this.restingQuery = null;
    this.stats = {refreshes: 0, subtreeRefreshes: 0, matrixInversions: 0, queries: 0, restingCacheHits: 0, broadphaseQueries: 0, broadphaseCandidates: 0, broadphasePossible: 0};
  }

  // Input, teleports and all conveyor packages share one room snapshot per
  // frame. Standalone callers retain the original always-fresh query API.
  beginFrame() { this.frameActive = true; this.dirty = true; }

  endFrame() { this.frameActive = false; }

  invalidate(object, {worldMatricesCurrent = false} = {}) {
    if (!object || !this.frameActive || this.dirty) { this.dirty = true; return; }
    // Simulation knows which actor changed. Update only that actor, including
    // newly spawned packages and detached helpers, instead of traversing a
    // potentially very large room for every package's collision query.
    // One actor update must not rescan every machine in a warehouse. Each
    // physical mesh has exactly one indexed entry, removed through its subtree.
    object.traverse(node => {
      const entry = this.entryByObject.get(node);
      if (entry) this._removeEntry(entry);
    });
    if (within(object, this.root)) {
      if (!worldMatricesCurrent) object.updateWorldMatrix(true, true);
      object.traverse(node => this._addEntry(node));
    }
    this.snapshotVersion++;
    this.restingQuery = null;
    this.stats.subtreeRefreshes++;
  }

  _ensureFresh() {
    this.stats.queries++;
    if (!this.frameActive || this.dirty) this.refresh();
  }

  _addEntry(object) {
    if (!this.physicalMesh(object)) return false;
    const matrix = object.matrixWorld, bounds = object.geometry.boundingBox;
    const geometry = geometryBounds.get(object.geometry), collisionBody = object.userData.editorCollisionBody;
    let entry = this.entryByObject.get(object), changed = true;
    if (!entry) {
      if (Math.abs(matrix.determinant()) < 1e-12) return false;
      entry = {object, matrix: matrix.clone(), bounds: bounds.clone(), geometry, collisionBody,
        parents: ancestry(object), box: bounds.clone().applyMatrix4(matrix), inverse: null, cells: []};
      this.entryByObject.set(object, entry);
      this._indexEntry(entry);
    } else {
      const moved = !entry.matrix.equals(matrix), resized = !entry.bounds.equals(bounds);
      if (moved && Math.abs(matrix.determinant()) < 1e-12) return false;
      const reparented = !sameAncestry(object, entry.parents);
      changed = moved || resized || reparented || collisionBody !== entry.collisionBody ||
        !sameGeometry(entry.geometry, geometry) || entry.order !== this.entryOrder;
      if (moved || resized) {
        this._unindexEntry(entry);
        entry.box.copy(bounds).applyMatrix4(matrix);
        this._indexEntry(entry);
      }
      if (moved) { entry.matrix.copy(matrix); entry.inverse = null; }
      if (resized) entry.bounds.copy(bounds);
      if (reparented) entry.parents = ancestry(object);
      entry.geometry = geometry;
      entry.collisionBody = collisionBody;
    }
    entry.index = this.entries.length;
    entry.order = this.entryOrder++;
    this.entries.push(entry);
    return changed;
  }

  _indexEntry(entry) {
    const range = this._cellRange(entry.box);
    if (!range) this.spatialGlobal.add(entry);
    else for (let x = range.x0; x <= range.x1; x++) for (let z = range.z0; z <= range.z1; z++) {
      const key = x + ':' + z;
      let cell = this.spatialCells.get(key); if (!cell) this.spatialCells.set(key, cell = new Set());
      cell.add(entry); entry.cells.push(key);
    }
  }

  _unindexEntry(entry) {
    this.spatialGlobal.delete(entry);
    entry.cells.forEach(key => { const cell = this.spatialCells.get(key); if (cell) {cell.delete(entry); if (!cell.size) this.spatialCells.delete(key);} });
    entry.cells.length = 0;
  }

  _removeEntry(entry) {
    this.entryByObject.delete(entry.object);
    this._unindexEntry(entry);
    const last = this.entries.pop();
    if (last && last !== entry) {this.entries[entry.index] = last; last.index = entry.index;}
  }

  _cellRange(box) {
    const x0 = Math.floor(box.min.x / BROADPHASE_CELL), x1 = Math.floor(box.max.x / BROADPHASE_CELL);
    const z0 = Math.floor(box.min.z / BROADPHASE_CELL), z1 = Math.floor(box.max.z / BROADPHASE_CELL);
    return [x0, x1, z0, z1].every(Number.isSafeInteger) && (x1 - x0 + 1) * (z1 - z0 + 1) <= BROADPHASE_MAX_CELLS ? {x0,x1,z0,z1} : null;
  }

  _candidates(box) {
    this.stats.broadphaseQueries++; this.stats.broadphasePossible += this.entries.length;
    const range = this._cellRange(box), candidates = new Set(this.spatialGlobal);
    if (!range) this.entries.forEach(entry => candidates.add(entry));
    else for (let x = range.x0; x <= range.x1; x++) for (let z = range.z0; z <= range.z1; z++) {
      const cell = this.spatialCells.get(x + ':' + z); if (cell) cell.forEach(entry => candidates.add(entry));
    }
    // Preserve the existing collision traversal/contact priority even though
    // indexed removals use a constant-time swap in the backing entry array.
    const result = Array.from(candidates).filter(entry => entry.box.intersectsBox(box)).sort((a,b) => a.order-b.order);
    this.stats.broadphaseCandidates += result.length; return result;
  }

  _inverse(entry) {
    if (!entry.inverse) {
      entry.inverse = new THREE.Matrix4().getInverse(entry.object.matrixWorld);
      this.stats.matrixInversions++;
    }
    return entry.inverse;
  }

  setRoom(roomId) {
    this.roomId = String(roomId);
    this.root = this.document.getRoot(this.roomId);
    this.refresh();
  }

  configuration(object, stopBefore) {
    let sensor = false;
    for (let node = object; node && node !== stopBefore; node = node.parent) {
      const data = node.userData || {};
      const list = Array.isArray(data.editorBehaviors) ? data.editorBehaviors :
        Array.isArray(data.editorDefaultBehaviors) ? data.editorDefaultBehaviors : [];
      const config = list.find(item => item && item.type === 'collision');
      if (config) return config;
      if (list.some(item => item && item.type === 'sensor')) sensor = true;
      if (node === this.root) break;
    }
    return {enabled: true, mode: sensor ? 'trigger' : 'solid'};
  }

  isSolid(object, stopBefore) {
    const config = this.configuration(object, stopBefore);
    return config.enabled !== false && config.mode !== 'trigger';
  }

  physicalMesh(object) {
    if (!object.isMesh || !object.geometry || !this.isSolid(object)) return false;
    if (object.userData.editorGeometryReplaced) return false;
    const body = object.userData.editorCollisionBody === true;
    for (let node = object; node; node = node.parent) {
      if (node.industrialHeld === true) return false;
      if (!node.visible) return false;
      if (!body && (node.userData.editorHelper || node.userData.editorRuntimeHelper)) return false;
      if (node === this.root) break;
    }
    if (/^(sky|clouds|textMesh|foxr|mozillamr)$/i.test(object.name)) return false;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.every(material => !material || material.visible === false || material.opacity === 0)) return false;
    const state = geometryState(object.geometry), previous = geometryBounds.get(object.geometry);
    const changed = previous && !sameGeometry(previous, state);
    if (!object.geometry.boundingBox || changed) object.geometry.computeBoundingBox();
    if (!object.geometry.boundingSphere || changed) object.geometry.computeBoundingSphere();
    geometryBounds.set(object.geometry, state);
    // Original immersive panorama spheres are backgrounds, rather than walls.
    if (object.geometry.boundingSphere && object.geometry.boundingSphere.radius >= 100 && materials.some(material => material && material.side === THREE.BackSide)) return false;
    return true;
  }

  refresh() {
    this.stats.refreshes++;
    this.dirty = false;
    const previous = this.entries;
    this.entries = [];
    this.entryOrder = 0;
    this.root = this.document.getRoot(this.roomId);
    let changed = this.root !== this.snapshotRoot;
    if (this.root) {
      this.root.updateWorldMatrix(true, true);
      // Check all current colliders, while keeping the bounds, inverse and
      // grid cells of meshes whose transform and geometry did not change.
      this.root.traverse(object => { if (this._addEntry(object)) changed = true; });
    }
    for (const entry of previous) {
      if (this.entries[entry.index] === entry) continue;
      this._unindexEntry(entry);
      this.entryByObject.delete(entry.object);
      changed = true;
    }
    if (changed) { this.snapshotVersion++; this.restingQuery = null; }
    this.snapshotRoot = this.root;
  }

  collisionEntries(box, options = {}) {
    this._ensureFresh();
    return this._candidates(box).filter(entry => !(options.ignore || []).some(object => within(entry.object, object)) &&
      !(options.extraBoxes && entry.object.userData.editorCollisionBody));
  }

  triangles(box, options, callback) {
    const ignored = options.ignore || [];
    const triangle = new THREE.Triangle();
    for (const entry of this._candidates(box)) {
      if (!entry.box.intersectsBox(box) || ignored.some(object => within(entry.object, object))) continue;
      if (options.extraBoxes && entry.object.userData.editorCollisionBody) continue;
      const inverse = this._inverse(entry);
      const localBox = box.clone().applyMatrix4(inverse);
      const tree = treeFor(entry.object.geometry);
      if (queryTree(tree, localBox, local => {
        triangle.a.copy(local.a).applyMatrix4(entry.object.matrixWorld);
        triangle.b.copy(local.b).applyMatrix4(entry.object.matrixWorld);
        triangle.c.copy(local.c).applyMatrix4(entry.object.matrixWorld);
        return callback(triangle, entry.object);
      })) return true;
    }
    return false;
  }

  rayBlocked(start, end, options = {}) {
    const direction = end.clone().sub(start), length = direction.length();
    // The endpoint is contact with the selected object. Test the preceding
    // segment directly in each mesh's triangle hierarchy.
    const reach = length - 0.005;
    if (reach <= 0) return false;
    const ray = new THREE.Ray(start, direction.divideScalar(length));
    const bounds = new THREE.Box3().setFromPoints([start, end]).expandByScalar(0.0001);
    const localRay = new THREE.Ray(), localEnd = new THREE.Vector3(), point = new THREE.Vector3();
    const localBounds = new THREE.Box3();
    for (const entry of this.collisionEntries(bounds, options)) {
      if (!ray.intersectsBox(entry.box)) continue;
      const tree = treeFor(entry.object.geometry);
      if (!tree) continue;
      const inverse = this._inverse(entry);
      localRay.copy(ray).applyMatrix4(inverse);
      localEnd.copy(end).applyMatrix4(inverse);
      const localReach = localRay.origin.distanceTo(localEnd) * (reach / length);
      const blocks = triangle => triangle.getArea() >= 1e-12 &&
        localRay.intersectTriangle(triangle.a, triangle.b, triangle.c, false, point) &&
        point.distanceToSquared(localRay.origin) < localReach * localReach;
      const blocked = tree.queryRay ? tree.queryRay(localRay, blocks, localReach) :
        queryTree(tree, localBounds.copy(bounds).applyMatrix4(inverse), blocks);
      if (blocked) return true;
    }
    return false;
  }

  placeUprightPanel(anchor, facing, width, height, options = {}) {
    // Visibility probes and physics keep the room index up to date. Reuse
    // that index for the card's changing yaw between probes.
    if (!this.snapshotRoot || this.snapshotRoot !== this.root) this._ensureFresh();
    else this.stats.queries++;
    const margin = .035;
    const right = new THREE.Vector3().crossVectors(AXES[1], facing);
    const extents = new THREE.Vector3(width / 2 + margin, height / 2 + margin, margin);
    const panelBox = new THREE.Box3(extents.clone().negate(), extents);
    const frame = new THREE.Matrix4().makeBasis(right, AXES[1], facing);
    const inverse = new THREE.Matrix4(), bounds = new THREE.Box3(), local = new THREE.Triangle();
    const normal = new THREE.Vector3(), delta = new THREE.Vector3(), push = new THREE.Vector3();
    const center = anchor.clone();

    // Test the full upright rectangle against actual collider faces. A second
    // pass also resolves another face at a corner without changing the yaw.
    for (let pass = 0; pass < 5; pass++) {
      frame.setPosition(center);
      inverse.getInverse(frame);
      bounds.copy(panelBox).applyMatrix4(frame);
      let correction = 0;
      this.triangles(bounds, options, triangle => {
        triangle.getNormal(normal);
        const horizontal = Math.hypot(normal.x, normal.z);
        if (horizontal < .75) return false;
        local.copy(triangle);
        local.a.applyMatrix4(inverse); local.b.applyMatrix4(inverse); local.c.applyMatrix4(inverse);
        if (!panelBox.intersectsTriangle(local)) return false;

        // Stay on the original side even while a card is fading from view.
        const originalSide = normal.dot(delta.copy(anchor).sub(triangle.a));
        if ((Math.abs(originalSide) > SKIN ? originalSide : normal.dot(facing)) < 0) normal.negate();
        const reach = extents.x * Math.abs(normal.dot(right)) + extents.y * Math.abs(normal.y) +
          extents.z * Math.abs(normal.dot(facing));
        const distance = normal.dot(delta.copy(center).sub(triangle.a));
        const amount = (reach + SKIN - distance) / horizontal;
        if (amount > correction) {
          correction = amount;
          push.set(normal.x / horizontal, 0, normal.z / horizontal);
        }
        return false;
      });
      if (!correction) return center;
      center.addScaledVector(push, correction);
      if (center.distanceToSquared(anchor) > width * width) break;
    }
    return null;
  }

  moveSphere(start, desired, radius = 0.18, options = {}) {
    return this.moveCapsule(start, desired, Object.assign({}, options, {radius, height: radius * 2, eyeHeight: radius}));
  }

  // Only pedestrian locomotion follows nearby load-bearing surfaces. Raw
  // capsule/sphere sweeps retain their original semantics for flying cameras,
  // tracked head correction, equipment and authoring tools.
  walkingSupport(eye, options = {}) {
    this._ensureFresh();
    const eyeHeight = options.eyeHeight === undefined ? Math.max((options.radius === undefined ? .25 : options.radius) * 2,
      options.height === undefined ? 1.6 : options.height) : options.eyeHeight;
    const up = options.maxStepUp === undefined ? .24 : Math.max(0, Math.min(.4, options.maxStepUp));
    const down = options.maxStepDown === undefined ? .32 : Math.max(0, Math.min(.5, options.maxStepDown));
    const foot = eye.y - eyeHeight, origin = new THREE.Vector3(eye.x, foot + up + SKIN, eye.z);
    const ray = new THREE.Ray(origin, new THREE.Vector3(0, -1, 0));
    const bounds = new THREE.Box3(new THREE.Vector3(eye.x - SKIN, foot - down - SKIN, eye.z - SKIN),
      new THREE.Vector3(eye.x + SKIN, origin.y, eye.z + SKIN));
    const point = new THREE.Vector3(), normal = new THREE.Vector3();
    let highest = null;
    this.triangles(bounds, options, triangle => {
      // Upper faces of floors, treads and ramps qualify; walls, risers and the
      // underside of a mezzanine cannot pull a visitor through the ceiling.
      if (triangle.getNormal(normal).y < .65) return false;
      const hit = ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, point);
      if (hit && hit.y >= foot - down - SKIN && hit.y <= foot + up + SKIN && (highest === null || hit.y > highest)) highest = hit.y;
      return false;
    });
    return highest;
  }

  moveWalkingCapsule(start, desired, options = {}) {
    if (![start.x, start.y, start.z, desired.x, desired.y, desired.z].every(Number.isFinite)) return start.clone();
    const eyeHeight = options.eyeHeight === undefined ? Math.max((options.radius === undefined ? .25 : options.radius) * 2,
      options.height === undefined ? 1.6 : options.height) : options.eyeHeight;
    const distance = Math.hypot(desired.x - start.x, desired.z - start.z);
    if (!Number.isFinite(distance) || distance > 64) return start.clone();
    // Small surface queries along the actual horizontal sweep cannot jump a
    // narrow gap between two supported endpoints during a delayed frame.
    const steps = Math.max(1, Math.ceil(distance / .08)), movement = desired.clone().sub(start).divideScalar(steps);
    let position = start.clone();
    for (let index = 0; index < steps; index++) {
      const support = this.walkingSupport(position, options), wanted = position.clone().add(movement);
      let resolved = this.moveCapsule(position, wanted, options);
      const floor = this.walkingSupport(resolved, options);
      if (support !== null && floor === null) break; // physical ledge, not an invisible horizontal floor.
      if (floor !== null) {
        const grounded = resolved.clone(); grounded.y = floor + eyeHeight + SKIN;
        // Full-height collision remains authoritative, including the adjacent
        // stair riser and office ceiling. Do not snap through either surface.
        // The rounded capsule starts lifting on a riser before its centre
        // reaches the tread. Snapping to the old lower floor on each input
        // frame would cancel that genuine collision response and trap it.
        const risingOnRiser = resolved.y > position.y + 1e-6 && grounded.y < resolved.y - SKIN;
        if (!risingOnRiser) {
          const settled = this.moveCapsule(resolved, grounded, options);
          if (Math.hypot(settled.x - resolved.x, settled.z - resolved.z) < .025 &&
              Math.abs(settled.y - grounded.y) < SKIN * 2 && this.canOccupyCapsule(settled, options)) resolved = settled;
        }
      }
      position = resolved;
    }
    return position;
  }

  moveCapsule(start, desired, options = {}) {
    this._ensureFresh();
    const position = start.clone(), total = desired.clone().sub(start);
    const resting = total.lengthSq() === 0, signature = resting ? queryOptions(options) : null;
    const cached = this.restingQuery;
    if (resting && cached && cached.version === this.snapshotVersion && cached.start.equals(start) && sameOptions(cached.options, signature)) {
      this.stats.restingCacheHits++;
      return cached.result.clone();
    }
    const finish = result => {
      if (resting) this.restingQuery = {version: this.snapshotVersion, start: start.clone(), options: signature, result: result.clone()};
      return result;
    };
    if (!this.entries.length) return finish(desired.clone());
    const radius = options.radius === undefined ? 0.25 : options.radius;
    // An authored object can be placed over a spawn point before Play. Recover
    // from a closed solid instead of trapping the visitor inside its surfaces.
    for (let attempt = 0; attempt < 3; attempt++) {
      const capsule = capsuleSegment(position, options);
      const samples = capsule.start.equals(capsule.end) ? [capsule.start] :
        [capsule.start.clone().lerp(capsule.end, 0.5), capsule.start, capsule.end];
      let occupied = null, sample = null;
      for (const point of samples) {
        occupied = this.insideEntry(point, options);
        if (occupied) { sample = point; break; }
      }
      if (!occupied) break;
      const surface = this.nearestSurface(occupied, sample);
      if (!surface) break;
      const normal = surface.clone().sub(sample).normalize();
      if (normal.lengthSq() < EPSILON) break;
      const depth = radius + SKIN - Math.min(capsule.start.clone().sub(surface).dot(normal), capsule.end.clone().sub(surface).dot(normal));
      position.addScaledVector(normal, Math.max(0, depth));
    }
    const steps = Math.max(1, Math.ceil(total.length() / Math.max(0.02, radius * 0.45)));
    const movement = total.clone().divideScalar(steps);
    for (let step = 0; step < steps; step++) {
      const previous = position.clone(); position.add(movement);
      for (let iteration = 0; iteration < 5; iteration++) {
        const capsule = capsuleSegment(position, options), bounds = capsuleBounds(capsule);
        let deepest = 0, correction = null;
        this.triangles(bounds, options, triangle => {
          const points = closestCapsuleTriangle(capsule.start, capsule.end, triangle);
          const distance = points[0].distanceTo(points[1]), depth = radius + SKIN - distance;
          if (depth <= deepest + 1e-8) return false;
          let normal = points[0].clone().sub(points[1]);
          if (distance > 1e-8) normal.divideScalar(distance);
          else {
            normal = triangle.getNormal(new THREE.Vector3());
            const oldSegment = capsuleSegment(previous, options);
            const side = oldSegment.start.clone().add(oldSegment.end).multiplyScalar(0.5).sub(triangle.a).dot(normal);
            if (side < 0 || Math.abs(side) < 1e-8 && normal.dot(movement) > 0) normal.negate();
          }
          deepest = depth; correction = normal.multiplyScalar(depth);
          return false;
        });
        if (!correction) break;
        position.add(correction);
      }
      if (position.distanceToSquared(previous) < 1e-14 && movement.lengthSq() > 0) break;
    }
    return finish(position);
  }

  canOccupyCapsule(eye, options = {}) {
    this._ensureFresh();
    const capsule = capsuleSegment(eye, options);
    const touching = this.triangles(capsuleBounds(capsule), options, triangle => {
      const points = closestCapsuleTriangle(capsule.start, capsule.end, triangle);
      return points[0].distanceToSquared(points[1]) < Math.pow(Math.max(0, capsule.radius - SKIN), 2);
    });
    return !touching && ![capsule.start, capsule.end, capsule.start.clone().lerp(capsule.end, 0.5)].some(point => this.insideSolid(point, options));
  }

  insideSolid(point, options = {}) { return Boolean(this.insideEntry(point, options)); }

  insideEntry(point, options = {}) {
    const ignored = options.ignore || [];
    const pointBox = new THREE.Box3(point, point);
    for (const entry of this._candidates(pointBox)) {
      if (!entry.box.containsPoint(point) || ignored.some(object => within(entry.object, object)) ||
        options.extraBoxes && entry.object.userData.editorCollisionBody) continue;
      const tree = treeFor(entry.object.geometry);
      if (!tree || !closedSurface(tree)) continue;
      const inverse = this._inverse(entry);
      const localPoint = point.clone().applyMatrix4(inverse);
      if (containsSolidPoint(tree, localPoint)) return entry;
    }
    return null;
  }

  nearestSurface(entry, point) {
    const tree = treeFor(entry.object.geometry);
    if (!tree) return null;
    if (tree.closestPoint) return tree.closestPoint(point, entry.object.matrixWorld, 1e-12);
    const inverse = this._inverse(entry);
    const localPoint = point.clone().applyMatrix4(inverse);
    const elements = entry.object.matrixWorld.elements;
    const minimumScale = Math.min(Math.hypot(elements[0], elements[1], elements[2]),
      Math.hypot(elements[4], elements[5], elements[6]), Math.hypot(elements[8], elements[9], elements[10]));
    let nearest = null, distance = Infinity;
    const visit = node => {
      if (node.box.distanceToPoint(localPoint) * minimumScale > distance) return;
      if (!node.triangles) {
        const children = [node.left, node.right].sort((a, b) => a.box.distanceToPoint(localPoint) - b.box.distanceToPoint(localPoint));
        children.forEach(visit); return;
      }
      node.triangles.forEach(({triangle}) => {
        const world = new THREE.Triangle(triangle.a.clone().applyMatrix4(entry.object.matrixWorld),
          triangle.b.clone().applyMatrix4(entry.object.matrixWorld), triangle.c.clone().applyMatrix4(entry.object.matrixWorld));
        const closest = world.closestPointToPoint(point, new THREE.Vector3());
        const next = closest.distanceTo(point);
        if (next < distance) { nearest = closest; distance = next; }
      });
    };
    visit(tree); return nearest;
  }

  objectBounds(object) {
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3();
    object.traverse(mesh => {
      if (this.physicalMesh(mesh)) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
    });
    return box;
  }

  testBox(box, options = {}) {
    this._ensureFresh();
    const inner = shrinkBox(box);
    if (inner.isEmpty()) return false;
    if ((options.extraBoxes || []).some(other => inner.intersectsBox(other) && inner.intersectsBox(shrinkBox(other)))) return true;
    return this.triangles(inner, options, triangle => inner.intersectsTriangle(triangle)) || this.insideSolid(inner.getCenter(new THREE.Vector3()), options);
  }

  sweepBox(box, movement, options = {}, normal = null) {
    this._ensureFresh();
    const inner = shrinkBox(box), broad = box.clone().union(box.clone().translate(movement));
    let fraction = 1;
    const candidate = normal && new THREE.Vector3();
    const record = hit => {
      if (hit === null || hit >= fraction) return;
      fraction = hit;
      if (normal) normal.copy(candidate);
    };
    this.triangles(broad, options, triangle => {
      record(sweepTriangle(inner, movement, triangle, candidate));
      return false;
    });
    (options.extraBoxes || []).forEach(other => {
      if (broad.intersectsBox(other)) record(sweepOtherBox(inner, movement, shrinkBox(other), candidate));
    });
    if (fraction < 1 && movement.length() > EPSILON) fraction = Math.max(0, fraction - SKIN / movement.length());
    return {fraction, blocked: fraction < 1, movement: movement.clone().multiplyScalar(fraction)};
  }

  // A held object can slide along a face and then along a second face at a corner.
  slideBox(box, movement, options = {}) {
    const bounds = box.clone(), remaining = movement.clone();
    const travelled = new THREE.Vector3(), normal = new THREE.Vector3();
    for (let i = 0; i < 3 && remaining.lengthSq() > 1e-12; i++) {
      const hit = this.sweepBox(bounds, remaining, options, normal);
      travelled.add(hit.movement);
      if (!hit.blocked) break;
      bounds.translate(hit.movement);
      remaining.sub(hit.movement);
      const inward = remaining.dot(normal);
      if (inward >= -EPSILON) break;
      remaining.addScaledVector(normal, -inward);
    }
    return travelled;
  }

  moveObject(object, desiredLocalPosition, options = {}) {
    object.updateWorldMatrix(true, true);
    const from = object.getWorldPosition(new THREE.Vector3());
    const desired = object.parent ? object.parent.localToWorld(desiredLocalPosition.clone()) : desiredLocalPosition.clone();
    const movement = desired.sub(from);
    if (!this.isSolid(object)) return {position: desiredLocalPosition.clone(), movement, fraction: 1, blocked: false};
    const box = this.objectBounds(object);
    const result = box.isEmpty() ? {movement, fraction: 1, blocked: false} : this.sweepBox(box, movement,
      Object.assign({}, options, {ignore: (options.ignore || []).concat(object)}));
    const position = from.add(result.movement);
    if (object.parent) object.parent.worldToLocal(position);
    return Object.assign({}, result, {position});
  }

  canPlaceObject(object, options = {}) {
    if (!this.isSolid(object)) return true;
    const box = this.objectBounds(object);
    return box.isEmpty() || !this.testBox(box, Object.assign({}, options, {ignore: (options.ignore || []).concat(object)}));
  }
}
