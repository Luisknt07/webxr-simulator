'use strict';

const SIZE = 128;
const MAX_FOOTPRINTS = 128;
const FOOTPRINT_TYPES = new Set(['conveyor', 'source', 'processor', 'palletQueue', 'robot']);

function visible(object) {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

/** A world-space texture of soft contacts, rebuilt on layout changes. */
class FloorContactOcclusion {
  constructor(THREE) {
    this.THREE = THREE;
    this.area = {value: new THREE.Vector4()};
    this.sampler = {value: null};
    this.footprints = 0;
  }

  update(entries, ground) {
    this.area.value.set(0, 0, 0, 0);
    this.footprints = 0;
    if (!ground || ground.isEmpty()) return;
    const {THREE} = this;
    const {min, max} = ground;
    const width = max.x - min.x, depth = max.z - min.z;
    if (width <= .01 || depth <= .01 || Math.max(width, depth) > 64) return;
    const boxes = [], bounds = new THREE.Box3();
    for (const {descriptor, object} of entries) {
      if (!FOOTPRINT_TYPES.has(descriptor?.prefab) || !visible(object)) continue;
      object.updateWorldMatrix(true, true);
      object.traverse(mesh => {
        if (boxes.length >= MAX_FOOTPRINTS || !mesh.isMesh || !mesh.geometry || !visible(mesh) || mesh.userData.editorRuntimeHelper || mesh.userData.editorGeometryReplaced) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        const sizeX = bounds.max.x - bounds.min.x, sizeZ = bounds.max.z - bounds.min.z;
        if (bounds.min.y < max.y - .12 || bounds.min.y > max.y + .08 || Math.min(sizeX, sizeZ) < .035) return;
        boxes.push(bounds.clone());
      });
    }
    if (!boxes.length) return;
    const bytes = this.texture ? this.texture.image.data : new Uint8Array(SIZE * SIZE * 4);
    bytes.fill(0);
    // Use a finite penumbra in metres. Each footprint only touches its local
    // texels, so the CPU cost scales with the contact area, not room volume.
    for (const box of boxes) {
      const radius = .36;
      const x0 = Math.max(0, Math.floor((box.min.x - min.x - radius) / width * SIZE));
      const x1 = Math.min(SIZE - 1, Math.ceil((box.max.x - min.x + radius) / width * SIZE));
      const z0 = Math.max(0, Math.floor((box.min.z - min.z - radius) / depth * SIZE));
      const z1 = Math.min(SIZE - 1, Math.ceil((box.max.z - min.z + radius) / depth * SIZE));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const worldX = min.x + width * (x + .5) / SIZE;
        const worldZ = min.z + depth * (z + .5) / SIZE;
        const dx = Math.max(0, box.min.x - worldX, worldX - box.max.x);
        const dz = Math.max(0, box.min.z - worldZ, worldZ - box.max.z);
        const t = Math.max(0, 1 - Math.hypot(dx, dz) / radius);
        const offset = 4 * (z * SIZE + x);
        bytes[offset] = Math.max(bytes[offset], Math.round(148 * t * t * (3 - 2 * t)));
      }
    }
    if (!this.texture) {
      this.texture = new THREE.DataTexture(bytes, SIZE, SIZE, THREE.RGBAFormat);
      this.texture.name = 'Oclusión de contacto del piso';
      this.texture.magFilter = THREE.LinearFilter;
      this.texture.minFilter = THREE.LinearMipmapLinearFilter;
      this.texture.generateMipmaps = true;
    }
    this.texture.needsUpdate = true;
    this.sampler.value = this.texture;
    this.area.value.set(min.x, min.z, 1 / width, 1 / depth);
    this.footprints = boxes.length;
  }

  dispose() {
    if (this.texture) this.texture.dispose();
    this.texture = this.sampler.value = null;
    this.area.value.set(0, 0, 0, 0);
    this.footprints = 0;
  }
}

module.exports = {FloorContactOcclusion, byteBudget: Math.ceil(SIZE * SIZE * 4 * 4 / 3)};
