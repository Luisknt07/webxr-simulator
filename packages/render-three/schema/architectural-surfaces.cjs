'use strict';

const {assets} = require('../../../modules/logistica-industrial/functions/presentacion/schema/architectural-finishes.cjs');
const fields = {texture: 'map', normalMap: 'normalMap', roughnessMap: 'roughnessMap', metalnessMap: 'metalnessMap'};

function supports(config) {
  const maps = Object.keys(fields).map(key => config[key]).filter(Boolean);
  return maps.length > 0 && maps.every(path => assets.has(path));
}

function installShader(THREE, material, config) {
  const previous = material.onBeforeCompile;
  const srm = assets.get(config.roughnessMap)?.channel === 'SRM';
  const packedMetal = srm && config.roughnessMap === config.metalnessMap;
  const metalOverride = packedMetal ? {value: 0} : null;
  if (metalOverride) material.architectureMetalOverride = metalOverride;
  material.onBeforeCompile = function(shader, renderer) {
    previous.call(this, shader, renderer);
    shader.uniforms.architectureRepeat = {value: new THREE.Vector2(config.repeatX, config.repeatY)};
    shader.vertexShader = 'uniform vec2 architectureRepeat;\n' + shader.vertexShader.replace('#include <uv_vertex>',
      '#include <uv_vertex>\n#ifdef USE_UV\nvUv = uv * architectureRepeat;\n#endif');
    if (srm) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>',
      '#include <lights_physical_fragment>\n#ifdef USE_ROUGHNESSMAP\nmaterial.specularColor = mix(vec3(.08 * texelRoughness.r), diffuseColor.rgb, metalnessFactor);\n#endif');
    if (metalOverride) {
      shader.uniforms.architectureMetalOverride = metalOverride;
      shader.fragmentShader = 'uniform float architectureMetalOverride;\n' + shader.fragmentShader.replace('#include <metalnessmap_fragment>',
        '#if defined(USE_ROUGHNESSMAP) && defined(USE_METALNESSMAP)\nfloat metalnessFactor = metalness * mix(texelRoughness.b, 1.0, architectureMetalOverride);\n#else\n#include <metalnessmap_fragment>\n#endif');
    }
  };
}

class MapPool {
  constructor(THREE, context, onLoad) {
    this.THREE = THREE; this.ctx = context; this.onLoad = onLoad; this.entries = new Map();
  }
  edge() {
    const limits = this.ctx.graphics?.getLimits?.() || {};
    return !this.ctx.vrMode && !this.ctx.renderer?.xr?.isPresenting && !this.ctx.graphics?.hints?.standaloneXR &&
      ['high','ultra'].includes(limits.tier) && (limits.textureEdge || 1024) >= 1024 ? 1024 : 512;
  }
  acquire(asset, refs, edge) {
    const profile = assets.get(asset), url = edge === 1024 ? profile.high : asset;
    let entry = this.entries.get(url);
    if (!entry) {
      const T = this.THREE, limits = this.ctx.graphics?.getLimits?.() || {};
      entry = {refs: 0, texture: null};
      this.entries.set(url, entry);
      this.onLoad?.();
      entry.ready = new Promise((resolve, reject) => new T.TextureLoader().load(url, resolve, undefined, reject)).then(texture => {
        if (this.entries.get(url) !== entry) { texture.dispose(); return null; }
        texture.encoding = profile.channel === 'D' ? T.sRGBEncoding : T.LinearEncoding;
        texture.wrapS = texture.wrapT = T.RepeatWrapping;
        texture.anisotropy = Math.min(limits.maxAnisotropy || 4, this.ctx.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
        texture.name = url;
        entry.texture = texture;
        return texture;
      });
    }
    if (!refs.has(url)) { refs.add(url); entry.refs++; }
    return entry;
  }
  release(refs) {
    for (const url of refs || []) {
      const entry = this.entries.get(url);
      if (entry && --entry.refs === 0) { this.entries.delete(url); entry.texture?.dispose(); }
    }
    refs?.clear();
  }
}

module.exports = {fields, supports, installShader, MapPool};
