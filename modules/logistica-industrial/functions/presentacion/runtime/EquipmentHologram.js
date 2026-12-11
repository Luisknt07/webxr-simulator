import * as THREE from 'three';

const FACE_LIMIT = 24000;
const MESH_LIMIT = 160;
const SLOT_LIMIT = 128;
const BOX_FACES = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1,
  2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
const SLOT_COLORS = {free: '#61dfca', reserved: '#c5a7fa', occupied: '#ffbd72'};

function appendEnvelope(points, box, matrix) {
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    corners.push(new THREE.Vector3(x, y, z).applyMatrix4(matrix));
  }
  for (const index of BOX_FACES) points.push(...corners[index].toArray());
}

/** A single, bounded miniature in the existing scene, shared by its monitors. */
export default class EquipmentHologram {
  constructor(scene, capture, partMatches) {
    this.scene = scene;
    this.capture = capture;
    this.partMatches = partMatches;
    this.root = new THREE.Group();
    this.root.name = 'Holograma del equipo';
    this.root.userData = {editorHelper: true, editorRuntimeHelper: true, editorNonCollidable: true};
    this.tilt = new THREE.Group();
    this.spin = new THREE.Group();
    this.content = new THREE.Group();
    this.root.add(this.tilt); this.tilt.add(this.spin); this.spin.add(this.content);
    this.tilt.rotation.x = .18;
    this.spin.rotation.y = -.44;
    this.size = new THREE.Vector3();
    this.center = new THREE.Vector3();
    this.position = new THREE.Vector3();
    this.horizontal = new THREE.Vector3();
    this.vertical = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.basis = new THREE.Matrix4();
    this.sceneRotation = new THREE.Quaternion();
    this.groups = [];
    this.locations = new Map();
    this.turn = 0;
  }

  load(object, parts, revision) {
    if (this.object === object && this.revision === revision) return;
    this.clear();
    this.object = object; this.revision = revision;
    const meshes = this.capture(object, {maxMeshes: MESH_LIMIT}), groups = new Map(), bounds = new THREE.Box3();
    const vertex = new THREE.Vector3();
    let triangles = 0;
    this.simplified = Boolean(meshes.omittedInstances);
    for (const [i, entry] of meshes.entries()) {
      if (!entry.count) continue;
      const matches = this.partMatches(entry, parts);
      const names = parts.filter((_, index) => matches[index]).map(part => part.name);
      const key = names.join('\n');
      if (!groups.has(key)) groups.set(key, {names, points: []});
      const {points} = groups.get(key), {geometry, position, start, count, matrix} = entry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      if (!geometry.boundingBox || geometry.boundingBox.isEmpty()) continue;
      bounds.union(geometry.boundingBox.clone().applyMatrix4(matrix));
      if (triangles + count > FACE_LIMIT - (meshes.length - i - 1) * 12) {
        appendEnvelope(points, geometry.boundingBox, matrix);
        triangles += 12;
        this.simplified = true;
      } else {
        const index = geometry.index;
        for (let j = start; j < start + count * 3; j++) {
          vertex.fromBufferAttribute(position, index ? index.getX(j) : j).applyMatrix4(matrix);
          points.push(vertex.x, vertex.y, vertex.z);
        }
        triangles += count;
      }
    }
    if (bounds.isEmpty()) return;
    bounds.getSize(this.size); bounds.getCenter(this.center);
    this.content.position.copy(this.center).negate();
    this.triangles = triangles;
    for (const {names, points} of groups.values()) {
      if (!points.length) continue;
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const surface = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color: '#30adc1', opacity: .32, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide}));
      const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 26), new THREE.LineBasicMaterial({color: '#a5f2ff', opacity: .77, transparent: true, depthWrite: false, toneMapped: false}));
      this.content.add(surface, outline);
      this.groups.push({names, surface, outline});
    }
  }

  highlight(name) {
    if (name === this.highlighted) return;
    this.highlighted = name;
    const hasPart = this.groups.some(group => group.names.includes(name));
    for (const {names, surface, outline} of this.groups) {
      const active = names.includes(name);
      surface.material.color.set(active ? '#a2f6e2' : '#30adc1');
      surface.material.opacity = active ? .57 : hasPart ? .10 : .32;
      outline.material.color.set(active ? '#e0ffec' : '#a5f2ff');
      outline.material.opacity = active ? 1 : hasPart ? .24 : .77;
    }
  }

  setLocations(slots) {
    if (slots === this.slots) return;
    this.slots = slots;
    const scale = this.object.scale;
    for (const [status, color] of Object.entries(SLOT_COLORS)) {
      const positions = slots.filter(slot => slot.status === status);
      let mesh = this.locations.get(status);
      if (positions.length && !mesh) {
        const attribute = new THREE.BufferAttribute(new Float32Array(SLOT_LIMIT * BOX_FACES.length * 3), 3);
        attribute.setUsage(THREE.DynamicDrawUsage);
        const geometry = new THREE.BufferGeometry().setAttribute('position', attribute);
        mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({color, opacity: status === 'occupied' ? .72 : .58,
          transparent: true, depthWrite: false, toneMapped: false}));
        mesh.name = 'Ubicaciones · ' + status;
        mesh.frustumCulled = false;
        this.locations.set(status, mesh); this.content.add(mesh);
      }
      if (!mesh) continue;
      mesh.visible = Boolean(positions.length);
      const attribute = mesh.geometry.attributes.position;
      let offset = 0;
      for (const {position, width, height, depth} of positions.slice(0, SLOT_LIMIT)) {
        for (const index of BOX_FACES) {
          attribute.array[offset++] = (position[0] + ((index & 4) ? width / 2 : -width / 2)) * scale.x;
          attribute.array[offset++] = (position[1] + ((index & 2) ? height : 0)) * scale.y;
          attribute.array[offset++] = (position[2] + ((index & 1) ? depth / 2 : -depth / 2)) * scale.z;
        }
      }
      mesh.geometry.setDrawRange(0, offset / 3);
      attribute.needsUpdate = true;
    }
  }

  show(face, u, v, delta) {
    if (!this.groups.length) { this.hide(); return false; }
    face.updateWorldMatrix(true, false);
    this.horizontal.setFromMatrixColumn(face.matrixWorld, 0);
    this.vertical.setFromMatrixColumn(face.matrixWorld, 1);
    const width = this.horizontal.length() * .98, height = this.vertical.length() * .98;
    this.horizontal.normalize(); this.vertical.normalize();
    this.normal.crossVectors(this.horizontal, this.vertical).normalize();
    this.vertical.crossVectors(this.normal, this.horizontal);
    const span = Math.max(.01, Math.hypot(this.size.x, this.size.z));
    const scale = Math.min(width * .34 / span, height * .43 / Math.max(.01, this.size.y + span * .18));
    this.position.set((u - .5) * .98, (v - .5) * .98, 0).applyMatrix4(face.matrixWorld);
    this.position.addScaledVector(this.normal, .025 + scale * (span / 2 + this.size.y * .10));
    this.root.position.copy(this.scene.worldToLocal(this.position));
    this.scene.getWorldQuaternion(this.sceneRotation).inverse();
    this.root.quaternion.setFromRotationMatrix(this.basis.makeBasis(this.horizontal, this.vertical, this.normal)).premultiply(this.sceneRotation);
    this.root.scale.setScalar(scale);
    this.spin.rotation.y += (this.turn * Math.PI / 4 - .44 - this.spin.rotation.y) * (1 - Math.exp(-Math.max(0, delta) * 13));
    if (!this.root.parent) this.scene.add(this.root);
    return true;
  }

  hide() { this.root.parent?.remove(this.root); }

  clear() {
    this.hide();
    for (const object of [...this.content.children]) {
      this.content.remove(object);
      object.geometry.dispose(); object.material.dispose();
    }
    this.groups.length = 0; this.locations.clear(); this.slots = null;
    this.object = null; this.highlighted = undefined; this.triangles = 0;
    this.spin.rotation.y = this.turn * Math.PI / 4 - .44;
  }
}

export {SLOT_COLORS};
