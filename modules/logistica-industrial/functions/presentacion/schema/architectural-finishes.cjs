'use strict';

const pbr = require('./industrial-pbr.js');

// The authored texture set uses the Unreal SRM convention. Colour is sRGB.
// Normals were converted from DirectX to OpenGL once when the maps were prepared.
const folder = 'modules/logistica-industrial/assets/materials/architecture/';
const FINISHES = [
  {id: 'tile-concrete', label: 'Loseta de hormigón', source: 'FloorTile01', normalStrength: .68},
  {id: 'wall-panel', label: 'Panel industrial acanalado', source: 'Wall01', normalStrength: .8}
];
const assets = new Map();
for (const {source} of FINISHES) for (const channel of ['D', 'N', 'SRM']) {
  const file = folder + source + '-' + channel + '-512.webp';
  assets.set(file, {channel, high: file.replace('512.webp', '1024.webp')});
}
function preset(finish) {
  const file = channel => folder + finish.source + '-' + channel + '-512.webp';
  return {id: finish.id, label: finish.label, description: 'Material arquitectónico con mapas D, normal y SRM.',
    values: {color: '#ffffff', metalness: 1, roughness: 1, normalStrength: finish.normalStrength,
      texture: file('D'), normalMap: file('N'), roughnessMap: file('SRM'), metalnessMap: file('SRM')}};
}
function photographic(id, label, source, albedo, values) {
  const maps = {};
  for (const [field, file, channel] of [['texture', albedo, 'D'], ['normalMap', 'normal', 'N'], ['roughnessMap', 'roughness', 'R']]) {
    const path = maps[field] = pbr.path(source, file);
    assets.set(path, {channel, high: pbr.path(source, file, 1024)});
  }
  return {id, label, description: 'Acabado arquitectónico CC0 con color, relieve y rugosidad.', values: {...maps, color: '#ffffff', ...values}};
}
const presets = FINISHES.map(preset).concat(
  photographic('poured-concrete', 'Hormigón visto', 'concrete', 'neutral', {metalness: 0, roughness: .92, normalStrength: .27}),
  photographic('brushed-cladding', 'Acero satinado', 'steel', 'color', {metalness: .84, roughness: .76, normalStrength: .26}),
  photographic('grip-floor', 'Caucho antideslizante', 'rubber', 'color', {metalness: 0, roughness: .95, normalStrength: .42}));
const files = [...assets].flatMap(([standard, asset]) => [standard, asset.high]);
module.exports = {presets, assets, files};
