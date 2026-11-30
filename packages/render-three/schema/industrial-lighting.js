'use strict';

// One interior presentation profile is shared by authoring and the public
// viewer. This is derived state; native galleries and authored records stay
// intact. Earlier industrial defaults used a low outdoor key and a fill from
// below, while the visible LED meshes did not illuminate anything themselves.
const SHELL = /\b(?:CEDI|RV)\b.*(?:cubierta|muro|pared|piso|suelo|ventana|franja|cerramiento|luminaria|techo)/i;
const close = (a, b) => Math.abs(a - b) < .00001;
function isShell(object) {
  for (let node = object; node; node = node.parent) if ((node.userData || {}).editorIndustrialShell || SHELL.test(node.name || '')) return true;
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

// A small room proxy supplies stable ceiling reflections to metal. Only this
// proxy is rendered once into PMREM; it never captures the simulation scene.
function reflectionRoom(THREE, config = {}) {
  const industrial = config === true || config.industrialInterior === true;
  const scene = new THREE.Scene(), geometry = new THREE.BoxBufferGeometry(), materials = [];
  const box = (color, position, scale, inside, power = 1) => {
    const material = new THREE.MeshBasicMaterial({color, side: inside ? THREE.BackSide : THREE.FrontSide});
    material.color.convertSRGBToLinear().multiplyScalar(power); materials.push(material);
    const mesh = new THREE.Mesh(geometry, material); mesh.position.fromArray(position); mesh.scale.fromArray(scale); scene.add(mesh);
  };
  const tint = (base, authored, mix) => new THREE.Color(base).lerp(new THREE.Color(authored || base), mix);
  box(tint(industrial ? '#596369' : '#414743', config.horizonColor, .08), [0, 2, 0], [20, 12, 24], true);
  box(tint(industrial ? '#3f4b52' : '#272d29', config.groundColor, .12), [0, -3.85, 0], [19.8, .1, 23.8]);
  const key = tint(industrial ? '#f3f7fa' : '#fff4e2', config.sunColor, .24);
  const power = Number.isFinite(config.sunIntensity) ? Math.max(.65, Math.min(2.4, 1.65 * config.sunIntensity)) : industrial ? 1.8 : 1.6;
  for (const x of [-5, 0, 5]) for (const z of [-7, 5]) box(key, [x, 7.6, z], [2.4, .12, 6], false, power);
  box(industrial ? '#a1aeb8' : '#9aa8b0', [-9.8, 3, 0], [.12, 3.2, 17], false, industrial ? 1 : .85);
  return {scene, dispose() {geometry.dispose(); materials.forEach(material => material.dispose());}};
}

function captureReflections(THREE, renderer, config) {
  if (!renderer?.capabilities || typeof renderer.getContext !== 'function' || !THREE.PMREMGenerator || renderer.xr?.isPresenting) return null;
  const target = renderer.getRenderTarget();
  const viewport = renderer.getViewport(new THREE.Vector4());
  const scissor = renderer.getScissor(new THREE.Vector4());
  const scissorTest = renderer.getScissorTest();
  const enabledXR = renderer.xr?.enabled;
  const proxy = reflectionRoom(THREE, config);
  let generator;
  try {
    if (renderer.xr) renderer.xr.enabled = false;
    generator = new THREE.PMREMGenerator(renderer);
    return generator.fromScene(proxy.scene, .035, .1, 60);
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

module.exports = {isShell, isIndustrialInterior, profile, reflectionRoom, captureReflections};
