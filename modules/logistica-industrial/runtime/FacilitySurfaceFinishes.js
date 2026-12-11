import * as THREE from 'three';

const fields = ['metalness', 'roughness', 'clearcoat', 'envMapIntensity', 'opacity', 'transparent', 'depthWrite', 'side'];
const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'lightMap', 'envMap'];
const primary = material => Array.isArray(material) ? material[0] : material;

export function physicalSurfaceMaterial(source) {
  const material = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(material, source);
  material.defines = {...source.defines, STANDARD: '', PHYSICAL: ''};
  material.onBeforeCompile = source.onBeforeCompile;
  material.architectureMetalOverride = source.architectureMetalOverride;
  return material;
}

/** Adjust only the physical parameters of the current surface. Texture maps
 * and their loaders retain ownership across previews and scene changes. */
export default class FacilitySurfaceFinishes {
  constructor() { this.bindings = new Map(); }

  sync(finishes) {
    for (const [mesh, binding] of this.bindings) {
      if (!finishes?.has(mesh) || mesh.material !== binding.installed) this.remove(mesh, binding);
    }
    finishes?.forEach((values, mesh) => {
      const previous = this.bindings.get(mesh);
      const binding = previous || this.bind(mesh);
      if (!binding) return;
      if (binding.owned) {
        const source = primary(binding.original);
        for (const field of maps) {
          if (binding.material[field] === source[field]) continue;
          binding.material[field] = source[field]; binding.material.needsUpdate = true;
        }
      }
      if (binding.values !== values) this.paint(binding, values);
    });
  }

  bind(mesh) {
    const original = mesh.material, source = primary(original);
    if (!source?.isMeshStandardMaterial) return null;
    const owned = !source.isMeshPhysicalMaterial;
    const material = owned ? physicalSurfaceMaterial(source) : source;
    const installed = !owned ? original : Array.isArray(original) ? [material, ...original.slice(1)] : material;
    const baseline = Object.fromEntries(fields.map(key => [key, material[key]]));
    baseline.color = material.color.clone(); baseline.normal = material.normalScale.clone();
    baseline.metalOverride = material.architectureMetalOverride?.value;
    const binding = {original, installed, material, owned, baseline};
    mesh.material = installed;
    this.bindings.set(mesh, binding);
    return binding;
  }

  paint(binding, values) {
    const {material, baseline} = binding;
    material.color.copy(baseline.color);
    if (values.color) material.color.set(values.color).convertSRGBToLinear();
    material.metalness = values.metalness ?? baseline.metalness;
    material.roughness = values.roughness ?? baseline.roughness;
    material.clearcoat = values.clearcoat ?? baseline.clearcoat;
    material.envMapIntensity = values.reflections ?? baseline.envMapIntensity;
    material.normalScale.copy(baseline.normal);
    if (values.normalStrength !== undefined) material.normalScale.set(
      (Math.sign(baseline.normal.x) || 1) * values.normalStrength, (Math.sign(baseline.normal.y) || 1) * values.normalStrength);
    if (material.architectureMetalOverride) material.architectureMetalOverride.value = values.metalness === undefined ? baseline.metalOverride ?? 0 : 1;
    const translucent = values.translucency > 0;
    const side = translucent ? THREE.FrontSide : baseline.side;
    const transparent = baseline.transparent || translucent;
    if (material.side !== side || material.transparent !== transparent) material.needsUpdate = true;
    material.side = side; material.transparent = transparent;
    material.opacity = baseline.opacity * (1 - (values.translucency || 0));
    material.depthWrite = translucent ? false : baseline.depthWrite;
    binding.values = values;
  }

  remove(mesh, binding) {
    this.paint(binding, {});
    if (binding.owned) {
      if (mesh.material === binding.installed) mesh.material = binding.original;
      binding.material.dispose();
    }
    this.bindings.delete(mesh);
  }

  dispose() { this.sync(null); }
}
