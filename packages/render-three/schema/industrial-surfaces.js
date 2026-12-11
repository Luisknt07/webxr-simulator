'use strict';
const {FloorContactOcclusion, byteBudget} = require('../src/FloorContactOcclusion.cjs');
const {CONCRETE_DETAIL_FILES} = require('./industrial-rendering.js');

// Derived architecture detail, shared by the public viewer and Workspace.
// As in SurfaceMaterialSystem, immutable seeded pixels are pooled; this smaller
// presentation uses two packed maps and metre coordinates instead of per-mesh
// repeats, so long walls and a grazing floor do not stretch or glitter in XR.
const SIZE = 512, PERIOD_M = 4;
const STANDARD = {floor: new Set(['#657071', '#777c76']), wall: new Set(['#777e80', '#858981'])};
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
function hash(x, y, seed) {let h = Math.imul(x + 1709, 374761393) ^ Math.imul(y + 741, 668265263) ^ Math.imul(seed + 19, 1274126177); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967295;}
function noise(x, y, seed, period) {
  const ix = Math.floor(x), iy = Math.floor(y), u = x - ix, v = y - iy, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const wrap = n => (n % period + period) % period, h = (xx, yy) => hash(wrap(xx), wrap(yy), seed);
  return (h(ix, iy) * (1 - a) + h(ix + 1, iy) * a) * (1 - b) + (h(ix, iy + 1) * (1 - a) + h(ix + 1, iy + 1) * a) * b;
}
function pixels(kind, size = SIZE) {
  const data = new Uint8Array(size * size * 4), wall = kind === 'wall', seed = wall ? 71 : 29;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, broad = noise(u * 4, v * 4, seed, 4), medium = noise(u * 16, v * 16, seed + 7, 16), fine = hash(x, y, seed + 17);
    const pores = noise(u * 128, v * 128, seed + 29, 128);
    const streak = wall ? noise(u * 32, v * 4, seed + 43, 32) : noise(u * 4, v * 32, seed + 43, 32);
    // Low-frequency staining and broad broken abrasions, not sharp white noise.
    const marks = clamp((medium * .54 + streak * .46 - .58) * 3.2);
    const pigment = .38 + broad * .40 + medium * .18 + (fine - .5) * .02 - marks * (wall ? .14 : .22);
    const offset = (y * size + x) * 4;
    data[offset] = Math.round(clamp(pigment) * 255);
    data[offset + 1] = Math.round(clamp(.75 + medium * .19 - marks * .10) * 255);
    data[offset + 2] = Math.round(clamp(.40 + pores * .16 + (fine - .5) * .04) * 255);
    data[offset + 3] = Math.round(clamp(marks * .85 + Math.max(0, .40 - broad) * .65) * 255);
  }
  return data;
}
function visible(object) {for (let n = object; n; n = n.parent) if (!n.visible) return false; return true;}
function kindOf(entry, document) {
  const object = entry.object, descriptor = entry.descriptor || object.userData.editorDescriptor || {};
  if (!['box', 'plane'].includes(descriptor.type) || descriptor.prefab || object.userData.editorColor || object.userData.editorGeometryReplaced || !visible(object)) return null;
  const name = object.name || '', kind = /\b(?:piso|suelo)\b/i.test(name) ? 'floor' : /\b(?:pared|muro)\b/i.test(name) ? 'wall' : null;
  if (!kind) return null;
  const behaviors = document.getBehaviors ? document.getBehaviors(object) : object.userData.editorBehaviors || [];
  const config = behaviors.find(value => value.type === 'surfaceMaterial' && value.enabled !== false);
  const color = String(config && config.color || descriptor.color || '').toLowerCase();
  if (!STANDARD[kind].has(color)) return null;
  if (config && (['texture', 'normalMap', 'roughnessMap', 'metalnessMap'].some(key => config[key]) || (config.overrides || []).length || config.wear > 0)) return null;
  if (behaviors.some(value => value.type === 'surfaceWear' && value.enabled !== false)) return null;
  return kind;
}
function uvAt(kind, world, normal) {
  return kind === 'floor' ? [world[0] / PERIOD_M, world[2] / PERIOD_M] : Math.abs(normal[0]) > Math.abs(normal[2]) ? [world[2] / PERIOD_M, world[1] / PERIOD_M] : [world[0] / PERIOD_M, world[1] / PERIOD_M];
}
class Detail {
  constructor(THREE) {
    this.THREE = THREE; this.bindings = new Map(); this.maps = new Map(); this.contact = new FloorContactOcclusion(THREE);
    this.lastScan = -Infinity; this.key = null;
    this.photo = null; this.request = null; this.photoEdge = 0;
    this.stats = {textures: 0, materials: 0, scans: 0, allocations: 0, bytes: 0, photoEdge: 0, contactBytes: 0, contactFootprints: 0};
  }
  loadPhoto(edge, anisotropy) {
    if (edge === this.photoEdge) return;
    this.releasePhoto();
    this.photoEdge = edge;
    if (!edge || typeof Image !== 'function') return;
    const image = this.request = new Image(), T = this.THREE;
    image.onload = () => {
      if (image !== this.request) return;
      image.onload = image.onerror = null;
      this.request = null;
      if (image.naturalWidth !== edge || image.naturalHeight !== edge) return;
      const texture = new T.Texture(image);
      texture.name = 'Industrial · hormigón fotográfico PBR · ' + edge;
      texture.encoding = T.LinearEncoding; texture.wrapS = texture.wrapT = T.RepeatWrapping;
      texture.minFilter = T.LinearMipmapLinearFilter; texture.magFilter = T.LinearFilter;
      texture.anisotropy = anisotropy; texture.needsUpdate = true;
      texture.userData = {industrialSurfaceDetail: true};
      this.photo = texture; this.stats.allocations++;
    };
    image.onerror = () => {if (image === this.request) this.request = null;};
    image.src = CONCRETE_DETAIL_FILES[edge === 1024 ? 1 : 0];
  }
  releasePhoto() {
    if (this.request) {
      this.request.onload = this.request.onerror = null;
      this.request.removeAttribute('src');
      this.request = null;
    }
    if (this.photo) {this.restoreBindings(); this.photo.dispose(); this.photo = null;}
    this.photoEdge = 0;
  }
  texture(kind) {
    if (this.photo) return this.photo;
    if (this.maps.has(kind)) return this.maps.get(kind);
    const T = this.THREE, texture = new T.DataTexture(pixels(kind), SIZE, SIZE, T.RGBAFormat);
    texture.name = 'Industrial · ' + kind + ' · pigmento, rugosidad y relieve'; texture.encoding = T.LinearEncoding;
    texture.wrapS = texture.wrapT = T.RepeatWrapping; texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true; texture.anisotropy = 2; texture.needsUpdate = true;
    texture.userData = {industrialSurfaceDetail: true}; this.maps.set(kind, texture); this.stats.allocations++;
    return texture;
  }
  install(material, kind, floorY) {
    if (!material || !material.isMeshStandardMaterial || material.transparent && material.opacity < .95) return;
    const existing = this.bindings.get(material), texture = this.texture(kind);
    if (existing && existing.texture === texture && existing.kind === kind && material.onBeforeCompile === existing.wrapper) {existing.floor.value = floorY; if (kind === 'floor') material.industrialContactMap = this.contact.texture; return;}
    if (existing) {this.remove(material, existing); this.bindings.delete(material);}
    const previous = {compile: material.onBeforeCompile, defines: material.defines, extensions: material.extensions, detailMap: material.industrialDetailMap, contactMap: material.industrialContactMap, batchShader: material.staticArchitectureBatchShader};
    const floor = {value: floorY}, isFloor = kind === 'floor', contact = this.contact;
    const wrapper = function(shader, renderer) {
      if (previous.compile) previous.compile.call(this, shader, renderer);
      shader.uniforms.industrialDetailMap = {value: texture}; shader.uniforms.industrialFloorY = floor;
      if (isFloor) {
        shader.uniforms.industrialContactMap = contact.sampler;
        shader.uniforms.industrialContactArea = contact.area;
      }
      // Editor material copies can retain an earlier detail hook inside their
      // own hook. Preserve that composition while injecting these GLSL names
      // only once; the newest live adapter still supplies the uniforms above.
      if (shader.vertexShader.includes('varying vec3 industrialPosition;')) return;
      shader.vertexShader = 'varying vec3 industrialPosition;\nvarying vec3 industrialNormal;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 industrialLocal = vec4(transformed, 1.0);\nvec3 industrialLocalNormal = normal;\n#ifdef USE_INSTANCING\nindustrialLocal = instanceMatrix * industrialLocal;\nindustrialLocalNormal = mat3(instanceMatrix) * industrialLocalNormal;\n#endif\nindustrialPosition = (modelMatrix * industrialLocal).xyz;\nindustrialNormal = normalize(mat3(modelMatrix) * industrialLocalNormal);');
      shader.fragmentShader = 'uniform sampler2D industrialDetailMap;\nuniform float industrialFloorY;\nvarying vec3 industrialPosition;\nvarying vec3 industrialNormal;\n' + shader.fragmentShader;
      if (isFloor) shader.fragmentShader = 'uniform sampler2D industrialContactMap;\nuniform vec4 industrialContactArea;\n' + shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        if (industrialContactArea.z > 0.0 && abs(industrialPosition.y - industrialFloorY) < 0.025) {
          vec2 contactUv = (industrialPosition.xz - industrialContactArea.xy) * industrialContactArea.zw;
          float visibility = 1.0 - texture2D(industrialContactMap, contactUv).r;
          reflectedLight.indirectDiffuse *= visibility;
          reflectedLight.indirectSpecular *= visibility;
        }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' +
        'vec2 industrialUv = ' + (isFloor ? 'industrialPosition.xz' : '(abs(industrialNormal.x) > abs(industrialNormal.z) ? industrialPosition.zy : industrialPosition.xy)') + ';\n' +
        '#ifdef INDUSTRIAL_SURFACE_PHOTO\nindustrialUv *= 1.0 / 2.1;\n#else\nindustrialUv *= 0.25;\n#endif\n' +
        'vec4 industrialSample = texture2D(industrialDetailMap, industrialUv);\n' +
        'float industrialMacro = sin(industrialPosition.x * 0.17 + industrialPosition.z * 0.13) * sin(industrialPosition.z * 0.21 - industrialPosition.x * 0.11);\n' +
        '#ifdef INDUSTRIAL_SURFACE_PHOTO\n' +
        'float industrialPigment = 0.91 + (industrialSample.a - 0.91) * 2.6 + industrialMacro * 0.035;\n' +
        'diffuseColor.rgb *= clamp(industrialPigment, 0.56, 1.14);\n#else\n' +
        'float industrialPigment = 0.58 + industrialSample.r * 0.63 + industrialMacro * 0.025;\n' +
        'float industrialAge = industrialSample.a * ' + (isFloor ? '0.22' : '(0.12 + 0.18 * (1.0 - smoothstep(0.04, 0.8, industrialPosition.y - industrialFloorY)))') + ';\n' +
        'diffuseColor.rgb *= mix(vec3(industrialPigment), vec3(0.61, 0.56, 0.49), industrialAge);\n#endif');
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef INDUSTRIAL_SURFACE_PHOTO
          roughnessFactor = clamp(roughnessFactor * (${isFloor ? '0.72' : '0.87'} + (industrialSample.b - 0.83) * 0.55), 0.48, 1.0);
        #else
          roughnessFactor = clamp(roughnessFactor * (0.86 + industrialSample.g * 0.18), 0.68, 1.0);
        #endif`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 industrialDx = dFdx(industrialUv), industrialDy = dFdy(industrialUv);
        vec3 industrialSx = dFdx(-vViewPosition), industrialSy = dFdy(-vViewPosition);
        vec3 industrialR1 = cross(industrialSy, normal), industrialR2 = cross(normal, industrialSx);
        #ifdef INDUSTRIAL_SURFACE_PHOTO
          vec3 industrialTangent = industrialR1 * industrialDx.x + industrialR2 * industrialDy.x;
          vec3 industrialBitangent = industrialR1 * industrialDx.y + industrialR2 * industrialDy.y;
          float industrialScale = inversesqrt(max(max(dot(industrialTangent, industrialTangent), dot(industrialBitangent, industrialBitangent)), 1e-12));
          vec2 industrialSlope = (industrialSample.rg * 2.0 - 1.0) * ${isFloor ? '0.24' : '0.36'};
          normal = normalize(normal + industrialScale * (industrialSlope.x * industrialTangent + industrialSlope.y * industrialBitangent));
        #else
          float industrialHx = (texture2D(industrialDetailMap, industrialUv + industrialDx).b - industrialSample.b) * 0.012;
          float industrialHy = (texture2D(industrialDetailMap, industrialUv + industrialDy).b - industrialSample.b) * 0.012;
          float industrialDet = dot(industrialSx, industrialR1);
          normal = normalize(max(abs(industrialDet), 0.00000001) * normal - sign(industrialDet) * (industrialHx * industrialR1 + industrialHy * industrialR2));
        #endif`);
    };
    material.defines = Object.assign({}, material.defines, {INDUSTRIAL_SURFACE_DETAIL: isFloor ? 1 : 2});
    if (texture === this.photo) material.defines.INDUSTRIAL_SURFACE_PHOTO = 1;
    else delete material.defines.INDUSTRIAL_SURFACE_PHOTO;
    material.extensions = Object.assign({}, material.extensions, {derivatives: true}); material.onBeforeCompile = wrapper;
    if (material.userData && material.userData.staticArchitectureBatchKey) material.staticArchitectureBatchShader = wrapper;
    // Discoverable by the existing GPU texture accounting, outside serialized data.
    material.industrialDetailMap = texture; material.needsUpdate = true;
    if (isFloor) material.industrialContactMap = contact.texture;
    this.bindings.set(material, {previous, wrapper, kind, floor, texture}); this.stats.materials = this.bindings.size;
  }
  remove(material, state) {
    // Another editor/module may replace its shader while retaining the same
    // material. Never overwrite that newer hook, but retire our own samplers.
    if (material.onBeforeCompile === state.wrapper) {material.onBeforeCompile = state.previous.compile; material.defines = state.previous.defines; material.extensions = state.previous.extensions;}
    if (material.industrialDetailMap === state.texture) {if (state.previous.detailMap === undefined) delete material.industrialDetailMap; else material.industrialDetailMap = state.previous.detailMap;}
    if (state.kind === 'floor' && material.industrialContactMap === this.contact.texture) {if (state.previous.contactMap === undefined) delete material.industrialContactMap; else material.industrialContactMap = state.previous.contactMap;}
    if (material.staticArchitectureBatchShader === state.wrapper) {if (state.previous.batchShader === undefined) delete material.staticArchitectureBatchShader; else material.staticArchitectureBatchShader = state.previous.batchShader;}
    material.needsUpdate = true;
  }
  sync(document, roomId, enabled, version, edge = 0, anisotropy = 2, overrides = null) {
    if (!enabled || !document || !document.additions) {this.dispose(); return;}
    const root = document.getRoot && document.getRoot(roomId), key = [document, roomId, root, root && root.visible, document.loadGeneration, version, document.additions.size, overrides];
    const now = Date.now(), changed = !this.key || key.some((value, index) => value !== this.key[index]);
    if (!changed && this.lastPhoto === this.photo && (!this.bindings.size || edge === this.photoEdge) && now - this.lastScan < 350) return;
    this.key = key; this.lastScan = now; this.stats.scans++;
    const candidates = [], live = new Set(), entries = [], ground = new this.THREE.Box3(); let floorY = root ? root.getWorldPosition(new this.THREE.Vector3()).y : 0;
    document.additions.forEach(entry => {
      if (entry.roomId && entry.roomId !== roomId || !entry.object) return;
      if (changed) entries.push(entry);
      if (overrides?.has(entry.object)) return;
      const kind = kindOf(entry, document); if (!kind) return;
      if (kind === 'floor') {entry.object.updateWorldMatrix(true, true);const bounds = new this.THREE.Box3().setFromObject(entry.object);ground.union(bounds);floorY = ground.max.y;}
      entry.object.traverse(node => {
        if (!node.isMesh || !node.geometry || node.userData.editorHelper || node.userData.editorRuntimeHelper || node.userData.industrialFloorMarking || node.userData.editorGeometryReplaced) return;
        (Array.isArray(node.material) ? node.material : [node.material]).forEach(material => {
          if (material?.isMeshStandardMaterial && (!material.transparent || material.opacity >= .95)) {
            live.add(material); candidates.push({material, kind});
          }
        });
      });
    });
    this.bindings.forEach((state, material) => {if (!live.has(material)) {this.remove(material, state); this.bindings.delete(material);}});
    if (changed) this.contact.update(entries, ground);
    if (candidates.length) this.loadPhoto(edge, anisotropy);
    this.lastPhoto = this.photo;
    this.stats.contactBytes = this.contact.texture ? byteBudget : 0;
    this.stats.contactFootprints = this.contact.footprints;
    candidates.forEach(({material, kind}) => this.install(material, kind, floorY)); this.stats.materials = this.bindings.size;
    if (!this.bindings.size) this.releaseMaps();
    else {
      if (this.photo) {this.maps.forEach(texture => texture.dispose()); this.maps.clear();}
      this.stats.photoEdge = this.photo ? this.photoEdge : 0;
      this.stats.textures = this.maps.size + (this.photo ? 1 : 0);
      this.stats.bytes = Math.round((this.maps.size * SIZE * SIZE + this.stats.photoEdge ** 2) * 16 / 3);
    }
  }
  restoreBindings() {this.bindings.forEach((state, material) => this.remove(material, state)); this.bindings.clear(); this.key = null; this.stats.materials = 0;}
  releaseMaps() {
    this.maps.forEach(texture => texture.dispose()); this.maps.clear(); this.contact.dispose(); this.releasePhoto(); this.lastPhoto = null;
    this.stats.textures = this.stats.bytes = this.stats.photoEdge = this.stats.contactBytes = this.stats.contactFootprints = 0;
  }
  dispose() {this.restoreBindings(); this.releaseMaps();}
}
module.exports = {Detail, architecture: require('./architectural-surfaces.cjs'), pixels, kindOf, uvAt, SIZE, PERIOD_M};
