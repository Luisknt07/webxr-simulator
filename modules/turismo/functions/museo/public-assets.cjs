'use strict';

// BrowserInput supplies the controller and teleport models. Sound effects for
// the instruments are requested by the native stations, outside assets.js.
const excluded = new Set(['generic_controller_model','controller_tex','teleport_model','beam_tex','glow_tex',
  'birds_snd','chopin_snd','forest_snd','wind_snd','teleport_a_snd','teleport_b_snd']);
const resources = catalog => Object.fromEntries(Object.entries(catalog).filter(([key]) => !excluded.has(key)));
const effects = ['bells','horn','cowbell','guiro','mandolin','squeaker','train','whistle','motorhorn','surdo',
  'trumpet','spray', ...Array.from({length:13}, (_,i) => 'xylophone' + (i+1))];
function files(catalog) {
  const assets = [...Object.values(resources(catalog)).map(item => item.url),
    ...effects.map(id => 'ogg/' + id + '.ogg'), 'spray_brush.png', 'tweets.json'];
  if (assets.some(file => !/^(?:paintings\/|ogg\/)?[\w.-]+\.(?:glb|basis|jpg|png|ogg|json)$/.test(file))) throw Error('Invalid museum resource.');
  return assets.map(file => 'modules/turismo/assets/' + file);
}
module.exports = {resources, files};
