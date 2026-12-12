import * as THREE from 'three';

export default class FacilitySlabJoints {
  constructor() { this.entries = new Map(); }

  sync(surfaces) {
    if (surfaces === this.surfaces) return;
    this.surfaces = surfaces;
    for (const [owner, mesh] of this.entries) {
      if (surfaces?.get(owner)?.key === mesh.userData.slabKey) continue;
      owner.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.entries.delete(owner);
    }
    for (const [owner, {key, size}] of surfaces || []) {
      if (this.entries.has(owner) || Math.min(size.x, size.y, size.z) <= 0) continue;
      const vertices = [], indices = [], y = .5 + .003 / size.y;
      const strip = (left, back, right, front) => {
        const start = vertices.length / 3;
        vertices.push(left, y, back, left, y, front, right, y, front, right, y, back);
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      };
      for (let x = 4; x < size.x - .03; x += 4) strip(x / size.x - .5, -.5, (x + .018) / size.x - .5, .5);
      for (let z = 4; z < size.z - .03; z += 4) strip(-.5, z / size.z - .5, .5, (z + .018) / size.z - .5);
      if (!indices.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      const material = new THREE.MeshStandardMaterial({color: '#555953', roughness: .98});
      material.color.convertSRGBToLinear();
      material.userData.studioColorSpace = 'linear';
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'Juntas de hormigón · 4 m';
      mesh.receiveShadow = true;
      mesh.raycast = () => {};
      Object.assign(mesh.userData, {editorHelper: true, editorRuntimeHelper: true, editorNonCollidable: true, slabKey: key});
      owner.add(mesh);
      this.entries.set(owner, mesh);
    }
  }

  dispose() { this.sync(null); }
}
