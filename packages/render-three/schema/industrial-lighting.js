'use strict';
const {budget} = require('./industrial-rendering.js');

// One interior presentation profile is shared by authoring and the public
// viewer. This is derived state; native galleries and authored records stay
// intact. Earlier industrial defaults used a low outdoor key and a fill from
// below, while the visible LED meshes did not illuminate anything themselves.
const SHELL = /\b(?:CEDI|RV)\b.*(?:cubierta|muro|pared|piso|suelo|ventana|franja|cerramiento|luminaria|techo)/i;
const FIXTURE_BANK = /^(?:CEDI compartido|Instalación)\s*·\s*(?:Luminarias|Difusores) LED\b/i;
const close = (a, b) => Math.abs(a - b) < .00001;
function isShell(object) {
  for (let node = object; node; node = node.parent) if ((node.userData || {}).editorIndustrialShell || SHELL.test(node.name || '') || FIXTURE_BANK.test(node.name || '')) return true;
  return false;
}
function isIndustrialInterior(document, roomId) {
  if (!document || !document.additions || !document.additions.forEach) return false;
  let found = false;
  document.additions.forEach(entry => {
    if (found || entry.roomId && entry.roomId !== roomId || !entry.object || !isShell(entry.object)) return;
    for (let node = entry.object; node; node = node.parent) if (!node.visible) return;
    found = true;
  });
  return found;
}
function profile(config, indoor) {
  if (!config || !indoor) return config;
  const legacy = close(config.sunIntensity, .6) && close(config.ambientIntensity, .25) && close(config.exposure, .87) ||
    close(config.sunIntensity, .85) && close(config.ambientIntensity, .15) && close(config.exposure, .9);
  return Object.assign({}, config, legacy ? {sunIntensity: 1.10, ambientIntensity: .55, exposure: 1,
    horizonColor: '#f2f3ef', groundColor: '#919c9f', sunColor: '#fff8ed'} : {},
  {industrialInterior: true, indoorLightingProfile: legacy ? 'industrial-neutral' : 'industrial-authored'});
}

const isVisible = object => {
  for (let node = object; node; node = node.parent) if (!node.visible) return false;
  return true;
};
const MAX_FIXTURES = 24, FIXTURE = /\bluminaria\s+LED\b/i;
const ENCLOSURE = /\b(?:cubierta|muro|pared|piso|suelo|techo)\b/i;

// A saved CAD bank contains unindexed triangles. Each rectangular diffuser has
// two downward triangles with the same bounds, even after moving its actor.
function readDiffusers(THREE, object, surface, facingDown, fixtures) {
  object.updateWorldMatrix(true, true);
  object.traverse(mesh => {
    if (!mesh.userData.cadVisual || !mesh.geometry || !isVisible(mesh)) return;
    const {position, normal} = mesh.geometry.attributes;
    if (!position || !normal) return;
    const orientation = mesh.getWorldQuaternion(new THREE.Quaternion());
    const scale = mesh.getWorldScale(new THREE.Vector3()), seen = new Set();
    for (let i = 0; i + 2 < position.count && fixtures.length < MAX_FIXTURES; i += 3) {
      if (normal.getY(i) > -.99 || normal.getY(i+1) > -.99 || normal.getY(i+2) > -.99) continue;
      const x0 = Math.min(position.getX(i), position.getX(i+1), position.getX(i+2));
      const x1 = Math.max(position.getX(i), position.getX(i+1), position.getX(i+2));
      const z0 = Math.min(position.getZ(i), position.getZ(i+1), position.getZ(i+2));
      const z1 = Math.max(position.getZ(i), position.getZ(i+1), position.getZ(i+2));
      const y = position.getY(i), key = [x0,x1,y,z0,z1].join(',');
      const width = (x1-x0)*Math.abs(scale.x), depth = (z1-z0)*Math.abs(scale.z);
      if (seen.has(key) || width < .12 || width > 12 || depth < .07 || depth > 6) continue;
      seen.add(key);
      fixtures.push({position:mesh.localToWorld(new THREE.Vector3((x0+x1)/2, y-.006, (z0+z1)/2)),
        orientation:orientation.clone().multiply(facingDown), width, depth,
        color:surface.emissive || '#f3f7fa', power:Math.min(2,surface.emissiveIntensity)});
    }
  });
}

function describeRoom(THREE, document, roomId) {
  if (!document?.additions?.size) return null;
  const fixtures = [], bounds = new THREE.Box3(), box = new THREE.Box3();
  const facingDown = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  document?.additions?.forEach(entry => {
    const {object, descriptor} = entry;
    if (entry.roomId && entry.roomId !== roomId || !object || !isVisible(object)) return;
    const name = object.name || '';
    const bank = descriptor?.type === 'cad' && FIXTURE_BANK.test(name);
    if (!bank && descriptor?.type !== 'box') return;
    if (ENCLOSURE.test(name) && isShell(object) && !FIXTURE.test(name)) {
      object.updateWorldMatrix(true, true);
      bounds.union(box.setFromObject(object));
    }
    if (fixtures.length >= MAX_FIXTURES || !bank && !FIXTURE.test(name)) return;
    const surface = document.getBehaviors?.(object)?.find(behavior => behavior.type === 'surfaceMaterial' && behavior.enabled !== false);
    if (surface?.emissiveMode !== 'custom' || !(surface.emissiveIntensity > 0)) return;
    if (bank) {readDiffusers(THREE, object, surface, facingDown, fixtures); return;}
    object.updateWorldMatrix(true, false);
    const position = object.getWorldPosition(new THREE.Vector3());
    const {x, y, z} = object.getWorldScale(new THREE.Vector3());
    const width = Math.abs(x), depth = Math.abs(z), thickness = Math.abs(y);
    if (!Number.isFinite(width + depth + thickness) || width < .12 || width > 12 || depth < .07 || depth > 6 || thickness > .45) return;
    const orientation = object.getWorldQuaternion(new THREE.Quaternion());
    position.add(new THREE.Vector3(0, -thickness * .5 - .006, 0).applyQuaternion(orientation));
    orientation.multiply(facingDown);
    fixtures.push({position, orientation, width, depth, color: surface.emissive || '#f3f7fa', power: Math.min(2, surface.emissiveIntensity)});
  });
  if (!fixtures.length) return null;
  if (bounds.isEmpty()) {
    fixtures.forEach(fixture => bounds.expandByPoint(fixture.position));
    bounds.min.add(new THREE.Vector3(-5, -5.5, -5));
    bounds.max.add(new THREE.Vector3(5, .4, 5));
  } else {
    fixtures.forEach(fixture => bounds.expandByPoint(fixture.position));
  }
  const center = bounds.getCenter(new THREE.Vector3());
  // A stable spread of fixtures avoids moving lights as the operator turns.
  const selected = [], remaining = fixtures.slice();
  while (selected.length < 4 && remaining.length) {
    let furthest = 0;
    const distance = fixture => selected.length
      ? Math.min(...selected.map(other => other.position.distanceToSquared(fixture.position)))
      : -center.distanceToSquared(fixture.position);
    for (let index = 1; index < remaining.length; index++) if (distance(remaining[index]) > distance(remaining[furthest])) furthest = index;
    selected.push(remaining.splice(furthest, 1)[0]);
  }
  const anchor = center.clone().setY(Math.min(center.y, bounds.min.y + 1.35));
  return {fixtures, selected, bounds, anchor, signature: JSON.stringify([bounds, fixtures])};
}

let ltcLoading;
function prepareAreaLights() {
  if (!ltcLoading) ltcLoading = import(/* webpackChunkName: "industrial-area-light-data" */ 'three/examples/jsm/lights/RectAreaLightUniformsLib.js')
    .then(({RectAreaLightUniformsLib}) => {RectAreaLightUniformsLib.init();}).catch(() => {});
}

class CeilingLighting {
  constructor(THREE) {
    this.THREE = THREE; this.lights = []; this.layout = null; this.key = null;
    this.installed = null; this.reflectionLayout = null; this.reflectionReadyAt = 0;
    this.stats = {fixtures: 0, areaLights: 0};
  }
  update(document, roomId, version, enabled) {
    if (!enabled) {this.dispose(); return;}
    const root = document.getRoot?.(roomId);
    const key = [document, roomId, root, root?.visible, document.loadGeneration, version, document.additions?.size];
    if (this.key && key.every((value, index) => value === this.key[index])) {
      if (this.reflectionLayout !== this.layout && Date.now() >= this.reflectionReadyAt) this.reflectionLayout = this.layout;
      return;
    }
    const first = !this.key || this.key[0] !== document || this.key[1] !== roomId;
    this.key = key;
    const layout = describeRoom(this.THREE, document, roomId);
    if (layout?.signature !== this.layout?.signature) {
      this.layout = layout;
      this.reflectionReadyAt = Date.now() + 350;
    }
    if (first || Date.now() >= this.reflectionReadyAt) this.reflectionLayout = this.layout;
    this.stats.fixtures = this.layout?.fixtures.length || 0;
  }
  sync(scene, renderer, budget) {
    const T = this.THREE;
    let count = budget && this.layout && T.RectAreaLight && renderer?.capabilities?.maxTextures >= 16
      && renderer.extensions?.get('OES_texture_float_linear') && (renderer.capabilities.isWebGL2 || renderer.extensions.get('OES_texture_float'))
      ? Math.min(budget, this.layout.selected.length) : 0;
    if (count && !T.UniformsLib.LTC_1) {prepareAreaLights(); count = 0;}
    if (this.installed?.layout === this.layout && this.installed.scene === scene && this.stats.areaLights === count) return count;
    if (!count) this.releaseLookupTextures();
    this.installed = {layout: this.layout, scene};
    this.lights.forEach(light => light.parent?.remove(light));
    for (let index = 0; index < count; index++) {
      const fixture = this.layout.selected[index];
      const light = this.lights[index] || new T.RectAreaLight();
      light.name = 'Studio · luminaria de área';
      light.userData.editorRuntimeHelper = true;
      light.position.copy(fixture.position);
      light.quaternion.copy(fixture.orientation);
      light.width = fixture.width; light.height = fixture.depth;
      light.color.set(fixture.color).convertSRGBToLinear();
      light.intensity = (count <= 2 ? 8 : 6) * fixture.power;
      this.lights[index] = light;
      scene.add(light);
    }
    this.stats.areaLights = count;
    return count;
  }
  releaseLookupTextures() {
    if (!this.stats.areaLights) return;
    // Keep the CPU lookup tables. Dispose the old context's GPU handles before
    // Three replaces its property caches, or when an immersive tier takes over.
    this.THREE.UniformsLib.LTC_1?.dispose();
    this.THREE.UniformsLib.LTC_2?.dispose();
  }
  dispose() {
    this.releaseLookupTextures();
    this.lights.forEach(light => light.parent?.remove(light));
    this.lights.length = 0; this.layout = this.installed = this.key = this.reflectionLayout = null;
    this.stats.fixtures = this.stats.areaLights = 0;
  }
}

function litIntensity(config, key, count) {
  const intensity = config[key];
  return count && config.indoorLightingProfile === 'industrial-neutral'
    ? intensity * (key === 'ambientIntensity' ? .74 : .88) : intensity;
}

// A small room proxy supplies stable ceiling reflections to metal. Only this
// proxy is rendered once into PMREM; it never captures the simulation scene.
function reflectionRoom(THREE, config = {}, layout) {
  const industrial = config === true || config.industrialInterior === true;
  const scene = new THREE.Scene(), geometry = new THREE.BoxBufferGeometry(), materials = [];
  const box = (color, position, scale, inside, power = 1, orientation) => {
    const material = new THREE.MeshBasicMaterial({color, side: inside ? THREE.BackSide : THREE.FrontSide});
    material.color.convertSRGBToLinear().multiplyScalar(power); materials.push(material);
    const mesh = new THREE.Mesh(geometry, material); mesh.position.fromArray(position); mesh.scale.fromArray(scale);
    if (orientation) mesh.quaternion.copy(orientation);
    scene.add(mesh);
  };
  const tint = (base, authored, mix) => new THREE.Color(base).lerp(new THREE.Color(authored || base), mix);
  if (industrial && layout?.fixtures.length) {
    const {bounds, anchor} = layout;
    const center = bounds.getCenter(new THREE.Vector3()).sub(anchor), size = bounds.getSize(new THREE.Vector3());
    box(tint('#616970', config.horizonColor, .10), center.toArray(), size.toArray(), true);
    box(tint('#4e5455', config.groundColor, .12), [0, bounds.min.y - anchor.y + .035, 0], [size.x - .02, .05, size.z - .02]);
    layout.fixtures.forEach(fixture => {
      const position = fixture.position.clone().sub(anchor);
      box(fixture.color, position.toArray(), [fixture.width, fixture.depth, .02], false, 12 * fixture.power, fixture.orientation);
    });
    return {scene, dispose() {geometry.dispose(); materials.forEach(material => material.dispose());}};
  }
  box(tint(industrial ? '#596369' : '#414743', config.horizonColor, .08), [0, 2, 0], [20, 12, 24], true);
  box(tint(industrial ? '#3f4b52' : '#272d29', config.groundColor, .12), [0, -3.85, 0], [19.8, .1, 23.8]);
  const key = tint(industrial ? '#f3f7fa' : '#fff4e2', config.sunColor, .24);
  const power = Number.isFinite(config.sunIntensity) ? Math.max(.65, Math.min(2.4, 1.65 * config.sunIntensity)) : industrial ? 1.8 : 1.6;
  for (const x of [-5, 0, 5]) for (const z of [-7, 5]) box(key, [x, 7.6, z], [2.4, .12, 6], false, power);
  box(industrial ? '#a1aeb8' : '#9aa8b0', [-9.8, 3, 0], [.12, 3.2, 17], false, industrial ? 1 : .85);
  return {scene, dispose() {geometry.dispose(); materials.forEach(material => material.dispose());}};
}

function captureReflections(THREE, renderer, config, layout) {
  if (!renderer?.capabilities || typeof renderer.getContext !== 'function' || !THREE.PMREMGenerator || renderer.xr?.isPresenting) return null;
  const target = renderer.getRenderTarget();
  const viewport = renderer.getViewport(new THREE.Vector4());
  const scissor = renderer.getScissor(new THREE.Vector4());
  const scissorTest = renderer.getScissorTest();
  const enabledXR = renderer.xr?.enabled;
  const proxy = reflectionRoom(THREE, config, layout);
  let generator;
  try {
    if (renderer.xr) renderer.xr.enabled = false;
    generator = new THREE.PMREMGenerator(renderer);
    // The cube camera is at the room anchor. Clipping the end walls of a
    // 120 m hall leaves holes in the RGBE map and can black out PBR materials.
    // The enclosure diagonal covers every corner from any interior anchor.
    const far = layout?.bounds ? Math.max(60, layout.bounds.getSize(new THREE.Vector3()).length() + 1) : 60;
    return generator.fromScene(proxy.scene, .035, .1, far);
  } finally {
    renderer.setRenderTarget(target);
    renderer.setViewport(viewport);
    renderer.setScissor(scissor);
    renderer.setScissorTest(scissorTest);
    if (renderer.xr) renderer.xr.enabled = enabledXR;
    if (generator) generator.dispose();
    proxy.dispose();
  }
}

module.exports = {isShell, isIndustrialInterior, profile, budget, describeRoom, CeilingLighting, litIntensity, reflectionRoom, captureReflections};
