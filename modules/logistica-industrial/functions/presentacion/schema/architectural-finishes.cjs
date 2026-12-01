'use strict';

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
const files = [...assets].flatMap(([standard, asset]) => [standard, asset.high]);
module.exports = {presets: FINISHES.map(preset), assets, files};
