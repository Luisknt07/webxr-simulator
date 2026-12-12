import * as THREE from 'three';
import industrialLighting from '../../packages/render-three/schema/industrial-lighting.js';
import industrialSurfaces from '../../packages/render-three/schema/industrial-surfaces.js';
import {facilityLayoutSession} from '../../modules/logistica-industrial/runtime/FacilityLayout.js';
import FacilityComponents from '../../modules/logistica-industrial/runtime/FacilityComponents.js';
import FacilitySlabJoints from '../../modules/logistica-industrial/runtime/FacilitySlabJoints.js';
import FacilitySurfaceFinishes from '../../modules/logistica-industrial/runtime/FacilitySurfaceFinishes.js';

const bound = (value, fallback, low, high) => Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;

/** Interior illumination for the bounded public lesson. The authoring adapter
 * is intentionally absent: use only the validated surface/light data already
 * in the selected snapshot, and restore all derived state during cleanup. */
export default function createIndustrialEnvironment(scene, documentModel, ctx = {}, finishes) {
  const authoredConfig = (documentModel.studio.environments || []).find(value => value.roomId === documentModel.roomId) || {};
  const config = industrialLighting.profile(authoredConfig, industrialLighting.isIndustrialInterior(documentModel, documentModel.roomId));
  const renderer = ctx.renderer, previous = {background: scene.background, fog: scene.fog,
    environment: scene.environment, exposure: renderer && renderer.toneMappingExposure, shadows: renderer && renderer.shadowMap && renderer.shadowMap.enabled};
  const background = new THREE.Color(config.skyColor || '#26363d');
  scene.background = background; scene.fog = new THREE.Fog(background, 40, 80);
  if (renderer) {
    renderer.toneMappingExposure = bound(config.exposure, .87, .4, 2);
    if (renderer.shadowMap) renderer.shadowMap.enabled = config.shadows !== false;
  }
  const fill = new THREE.HemisphereLight(config.horizonColor || '#c5ced2', config.groundColor || '#525c59', bound(config.ambientIntensity, .25, 0, 2));
  const sun = new THREE.DirectionalLight(config.sunColor || '#fff1df', bound(config.sunIntensity, .6, 0, 2));
  sun.position.set(7, 8, 5); sun.target.position.set(2, 0, 0); sun.castShadow = config.shadows !== false;
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.left = sun.shadow.camera.bottom = -13; sun.shadow.camera.right = sun.shadow.camera.top = 13;
  sun.shadow.camera.near = .5; sun.shadow.camera.far = 32; sun.shadow.bias = -.0002; sun.shadow.radius = 2;
  const lights = [fill, sun, sun.target], surfaces = [], shadows = [], markerMaterials = new Map(), points = [];
  const stats = {pointLights: 0, primaryLights: 2, shadowMaps: sun.castShadow ? 1 : 0, shadowMapSize: 1024,
    profile: config.indoorLightingProfile || 'authored', exposure: renderer && renderer.toneMappingExposure, ambientIntensity: fill.intensity,
    reflectionBuilds: 0, reflectionReady: !!previous.environment};
  let disposed = false, reflections = null, lost = false, reflectionAttempted = false, finishesActive = false;
  const surfaceDetail = new industrialSurfaces.Detail(THREE); stats.surfaceDetail = surfaceDetail.stats;
  const architecture = industrialSurfaces.architecture, mapPool = new architecture.MapPool(THREE, ctx);
  const mapped = [], textureRefs = new Set();
  const facilityComponents = new FacilityComponents();
  const slabJoints = new FacilitySlabJoints();
  const facilitySurfaceFinishes = new FacilitySurfaceFinishes();
  let mapEdge = 0;
  let design = null, designEdge = 0, designRefs = new Set(), replacements = [];
  function loadMaps(material, settings, refs, edge, current) {
    if (typeof Image !== 'function') return;
    for (const [field, slot] of Object.entries(architecture.fields)) {
      if (!settings[field] || (field === 'texture' && settings.colorMapMode === 'none')) continue;
      const entry = mapPool.acquire(settings[field], refs, edge);
      material[slot] = entry.texture;
      material.needsUpdate = true;
      entry.ready.then(texture => {
        if (!disposed && current() && texture) { material[slot] = texture; material.needsUpdate = true; }
      }).catch(() => {
        if (!disposed && current() && !entry.reported) { entry.reported = true; console.warn('No se pudo cargar el acabado ' + settings[field]); }
      });
    }
  }
  function syncArchitecture() {
    if (!mapped.length || typeof Image !== 'function') return;
    const edge = mapPool.edge();
    if (edge === mapEdge) return;
    mapPool.release(textureRefs);
    mapEdge = edge;
    for (const {material, settings} of mapped) loadMaps(material, settings, textureRefs, edge, () => edge === mapEdge);
  }
  function restoreDesign() {
    for (const {mesh, original, installed, owned} of replacements) {
      if (mesh.material === installed) mesh.material = original;
      owned.forEach(material => material.dispose());
    }
    replacements = [];
  }
  function syncFacilityDesign(next) {
    const edge = mapPool.edge();
    if (next === design && (!next || edge === designEdge)) return;
    facilitySurfaceFinishes.dispose();
    restoreDesign();
    const previousRefs = designRefs, refs = designRefs = new Set();
    design = next; designEdge = edge;
    next?.forEach((settings, object) => {
      const mesh = object.children[0];
      if (!mesh.isMesh || mesh.userData.editorRuntimeHelper || mesh.userData.editorGeometryReplaced) return;
      const original = mesh.material, owned = [];
      const paint = base => {
        if (!base?.isMeshStandardMaterial || base.transparent && base.opacity < 1) return base;
        const material = base.clone();
        material.color.set(settings.color).convertSRGBToLinear();
        material.roughness = settings.roughness; material.metalness = settings.metalness;
        if (material.isMeshPhysicalMaterial) {
          material.clearcoat = settings.clearcoat;
          material.clearcoatRoughness = settings.clearcoatRoughness;
        }
        for (const slot of Object.values(architecture.fields)) material[slot] = null;
        if (architecture.supports(settings)) {
          architecture.installShader(THREE, material, settings);
          material.normalScale.setScalar(settings.normalStrength ?? 1);
          loadMaps(material, settings, refs, edge, () => designRefs === refs);
        }
        owned.push(material);
        return material;
      };
      const installed = Array.isArray(original) ? original.map(paint) : paint(original);
      if (owned.length) { mesh.material = installed; replacements.push({mesh, original, installed, owned}); }
    });
    mapPool.release(previousRefs);
  }
  const ceiling = new industrialLighting.CeilingLighting(THREE);
  ceiling.update(documentModel, documentModel.roomId, 0, config.industrialInterior);
  stats.ceiling = ceiling.stats;
  const releaseReflections = () => {
    if (!reflections) return;
    if (ctx.performanceRenderTargets) ctx.performanceRenderTargets.delete(reflections.texture);
    if (scene.environment === reflections.texture) scene.environment = previous.environment;
    reflections.dispose(); reflections = null; stats.reflectionReady = !!previous.environment;
  };
  const syncReflections = () => {
    if (lost || previous.environment || reflections || reflectionAttempted) return;
    reflectionAttempted = true;
    reflections = industrialLighting.captureReflections(THREE, renderer, config, ceiling.reflectionLayout);
    if (!reflections) return;
    scene.environment = reflections.texture;
    if (ctx.performanceRenderTargets) ctx.performanceRenderTargets.add(reflections.texture);
    stats.reflectionBuilds++; stats.reflectionReady = true;
  };
  lights.forEach(object => {object.userData.editorRuntimeHelper = true; scene.add(object);});
  documentModel.additions.forEach(entry => {
    const descriptor = entry.descriptor || {}, primitive = ['box', 'plane', 'cylinder', 'sphere'].includes(descriptor.type) && !descriptor.prefab;
    const settings = primitive && documentModel.getBehaviors(entry.object).find(value => value.type === 'surfaceMaterial' && value.enabled !== false);
    entry.object.traverse(node => {
      if (!node.isMesh) return;
      shadows.push({node, cast: node.castShadow, receive: node.receiveShadow}); node.receiveShadow = true;
      // Roof/wall self-shadows made the previous compact room appear to have
      // overlapping triangular textures. The key represents light inside the
      // building; its shell receives shadows but must not block that key.
      node.castShadow = !!descriptor.prefab && !industrialLighting.isShell(node) && !node.userData.editorRuntimeHelper;
      if (!primitive) return;
      (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean).forEach(material => {
        if (!material.color || material.userData.studioColorSpace === 'linear') return;
        const saved = {material, color: material.color.clone(), roughness: material.roughness, metalness: material.metalness,
          emissive: material.emissive && material.emissive.clone(), emissiveIntensity: material.emissiveIntensity,
          opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite, colorSpace: material.userData.studioColorSpace};
        surfaces.push(saved);
        if (settings && settings.color) material.color.set(settings.color);
        material.color.convertSRGBToLinear(); material.userData.studioColorSpace = 'linear';
        material.roughness = settings ? settings.roughness : .94; material.metalness = settings ? settings.metalness : 0;
        if (settings && settings.opacity < 1) { material.opacity = settings.opacity; material.transparent = true; material.depthWrite = false; }
        if (settings && architecture.supports(settings)) {
          saved.maps = Object.fromEntries(Object.values(architecture.fields).map(slot => [slot, material[slot]]));
          saved.compile = material.onBeforeCompile; saved.normalScale = material.normalScale.clone();
          saved.metalOverride = material.architectureMetalOverride;
          architecture.installShader(THREE, material, settings);
          material.normalScale.setScalar(settings.normalStrength ?? 1);
          mapped.push({material, settings});
        }
        if (settings && settings.emissiveMode === 'custom' && material.emissive) {material.emissive.set(settings.emissive).convertSRGBToLinear(); material.emissiveIntensity = settings.emissiveIntensity;}
        material.needsUpdate = true;
      });
    });
  });
  const limits = ctx.graphics && ctx.graphics.getLimits ? ctx.graphics.getLimits() : null;
  const pointBudget = Math.min(4, limits && Number.isFinite(limits.pointLights) ? Math.max(0, limits.pointLights) : 4); let pointLights = 0;
  (documentModel.studio.entities || []).forEach(entity => {
    if (entity.roomId !== documentModel.roomId || entity.type !== 'pointLight' || pointLights >= pointBudget || !(entity.intensity > 0)) return;
    const owner = documentModel.getObject(entity.objectId); if (!owner) return;
    for (let node = owner; node; node = node.parent) if (!node.visible) return;
    const light = new THREE.PointLight(entity.color, bound(entity.intensity, 0, 0, 2), bound(entity.range, 12, .1, 70)); owner.updateWorldMatrix(true, false); owner.getWorldPosition(light.position);
    light.castShadow = false; light.userData.editorRuntimeHelper = true; lights.push(light); points.push(light); scene.add(light); pointLights++;
    owner.traverse(node => (Array.isArray(node.material) ? node.material : [node.material]).filter(Boolean).forEach(material => {if (!markerMaterials.has(material)) markerMaterials.set(material, material.visible); material.visible = false;}));
  });
  const releaseShadow = () => {if (sun.shadow.map) {sun.shadow.map.dispose(); sun.shadow.map = null;}};
  const sync = (delta = 0) => {
    if (disposed || lost) return;
    syncArchitecture();
    const simulation = ctx.demo?.simulation;
    const plan = simulation && (simulation.facilityLayout || (documentModel.studio.facilityAppearances?.length && facilityLayoutSession(simulation)));
    const appearance = plan ? plan.appearancePresentation(documentModel.roomId) : null;
    syncFacilityDesign(appearance?.materials || null);
    facilitySurfaceFinishes.sync(plan?.appearanceFinishes(documentModel.roomId));
    facilityComponents.sync(appearance?.components || null);
    slabJoints.sync(appearance?.slabJoints || null);
    const current = ctx.graphics && ctx.graphics.getLimits ? ctx.graphics.getLimits() : null, xr = !!(ctx.vrMode || renderer && renderer.xr && renderer.xr.isPresenting);
    const headset=!!(ctx.graphics&&ctx.graphics.hints&&ctx.graphics.hints.standaloneXR);
    const features = industrialLighting.budget(current, ctx.graphics?.hints, xr, config.renderQuality);
    // Keep one inexpensive room reflection prepared before entering XR; do
    // not launch its offscreen GPU passes in an immersive recovery frame.
    if(!xr)syncReflections();
    const areaLights = ceiling.sync(scene, renderer, features.areaLights);
    const lighting = plan?.lighting(documentModel.roomId);
    fill.color.set(lighting?.fill || config.horizonColor || '#c5ced2');
    sun.color.set(lighting?.key || config.sunColor || '#fff1df');
    fill.intensity = bound(industrialLighting.litIntensity(config, 'ambientIntensity', areaLights), .25, 0, 2) * (lighting?.ambient || 1);
    sun.intensity = bound(industrialLighting.litIntensity(config, 'sunIntensity', areaLights), .6, 0, 2) * (lighting?.direct || 1);
    if (renderer) renderer.toneMappingExposure = bound(config.exposure, .87, .4, 2) * (lighting?.exposure || 1);
    stats.ambientIntensity = fill.intensity;
    surfaceDetail.sync(documentModel, documentModel.roomId, !!config.industrialInterior && (!headset || features.concreteEdge > 0), 0,
      features.concreteEdge, Math.min(4, current?.maxAnisotropy || 2), design);
    const finishEnabled = !!(config.industrialInterior && features.equipmentEdge);
    if (finishEnabled) finishes?.sync(documentModel.roomId, delta);
    else if (finishesActive) finishes?.dispose();
    finishesActive = finishEnabled;
    const shadowEnabled=config.shadows!==false&&config.renderQuality!=='performance'&&!headset&&(!xr||current&&current.tier!=='economy');
    if(sun.castShadow!==shadowEnabled){sun.castShadow=shadowEnabled;if(!shadowEnabled)releaseShadow();}
    if(renderer&&renderer.shadowMap)renderer.shadowMap.enabled=shadowEnabled;
    const limit = current && current[xr ? 'xrShadowMapSize' : 'shadowMapSize'];
    const size = Math.min(xr ? 1024 : 2048, Number.isFinite(limit) && limit > 0 ? limit : 1024);
    if (sun.shadow.mapSize.x !== size) {releaseShadow(); sun.shadow.mapSize.set(size, size);}
    const lightLimit = current && Number.isFinite(current.pointLights) ? Math.max(0, current.pointLights) : 4;
    points.forEach((light, index) => {light.visible = index < (headset?Math.min(2,lightLimit):lightLimit);}); stats.pointLights = points.filter(light => light.visible).length; stats.shadowMapSize = sun.castShadow ? size : 0;stats.shadowMaps=sun.castShadow?1:0;
  };
  const canvas = renderer && renderer.domElement, loseContext = () => {lost = true; releaseShadow(); releaseReflections(); ceiling.releaseLookupTextures();},
    restoreContext = () => {lost = false; reflectionAttempted = false; if (renderer && renderer.shadowMap) renderer.shadowMap.needsUpdate = true;};
  if (canvas && canvas.addEventListener) {canvas.addEventListener('webglcontextlost', loseContext); canvas.addEventListener('webglcontextrestored', restoreContext);}
  sync();
  return {sun, stats, sync, dispose() {
    if (disposed) return; disposed = true;
    facilityComponents.dispose(); slabJoints.dispose(); facilitySurfaceFinishes.dispose(); restoreDesign(); mapPool.release(designRefs);
    ceiling.dispose(); surfaceDetail.dispose(); finishes?.dispose(); mapPool.release(textureRefs);
    if (canvas && canvas.removeEventListener) {canvas.removeEventListener('webglcontextlost', loseContext); canvas.removeEventListener('webglcontextrestored', restoreContext);}
    lights.forEach(light => scene.remove(light)); releaseShadow(); releaseReflections();
    shadows.forEach(saved => {saved.node.castShadow = saved.cast; saved.node.receiveShadow = saved.receive;});
    markerMaterials.forEach((visible, material) => {material.visible = visible;});
    surfaces.forEach(saved => {const material = saved.material; material.color.copy(saved.color); material.roughness = saved.roughness; material.metalness = saved.metalness;
      if (material.emissive && saved.emissive) material.emissive.copy(saved.emissive); material.emissiveIntensity = saved.emissiveIntensity;
      material.opacity = saved.opacity; material.transparent = saved.transparent; material.depthWrite = saved.depthWrite;
      if (saved.maps) {
        Object.assign(material, saved.maps); material.onBeforeCompile = saved.compile;
        material.normalScale.copy(saved.normalScale); material.architectureMetalOverride = saved.metalOverride;
      }
      if (saved.colorSpace === undefined) delete material.userData.studioColorSpace; else material.userData.studioColorSpace = saved.colorSpace; material.needsUpdate = true;});
    scene.background = previous.background; scene.fog = previous.fog; scene.environment = previous.environment;
    if (renderer) {renderer.toneMappingExposure = previous.exposure; if (renderer.shadowMap) renderer.shadowMap.enabled = previous.shadows;}
  }};
}
