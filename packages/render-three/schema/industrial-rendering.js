'use strict';

const CONCRETE_DETAIL_FILES = [512, 1024].map(edge =>
  'modules/logistica-industrial/assets/materials/pbr/concrete-detail-' + edge + '.webp');
const EQUIPMENT_EDGES = Object.freeze({balanced: 256, high: 512, ultra: 512});

function budget(limits, hints = {}, xr, quality) {
  const tier = limits?.tier;
  if (!tier || quality === 'performance' || tier === 'economy') return {areaLights: 0, concreteEdge: 0, equipmentEdge: 0};
  const portable = xr || hints.mobile || hints.coarse || hints.standaloneXR || hints.deviceMemory && hints.deviceMemory <= 4;
  const high = tier === 'high' || tier === 'ultra';
  return {
    areaLights: portable ? 0 : high ? 4 : 2,
    concreteEdge: high && !portable ? 1024 : 512,
    equipmentEdge: portable ? 0 : EQUIPMENT_EDGES[tier]
  };
}

module.exports = {budget, CONCRETE_DETAIL_FILES, EQUIPMENT_EDGES};
