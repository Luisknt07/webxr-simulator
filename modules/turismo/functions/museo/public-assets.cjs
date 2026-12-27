'use strict';

// BrowserInput supplies the controller and teleport models. Sound effects for
// the instruments are requested by the native stations, outside assets.js.
const excluded = new Set(['generic_controller_model','controller_tex','teleport_model','beam_tex','glow_tex',
  'teleport_a_snd','teleport_b_snd']);
const resources = catalog => Object.fromEntries(Object.entries(catalog).filter(([key]) => !excluded.has(key)));
const effects = ['bells','horn','cowbell','guiro','mandolin','squeaker','train','whistle','motorhorn','surdo',
  'trumpet','spray', ...Array.from({length:13}, (_,i) => 'xylophone' + (i+1))];
// These recordings are streamed into the audio engine only for the active
// room. Keep the original angel score and the panoramic room assignments.
const themes = {
  hall: ['forest', .28], sound: ['birds', .14], photogrammetry: ['chopin', .62],
  vertigo: ['wind', .30], panoramastereo: ['forest', .32], panorama1: ['birds', .34],
  panorama2: ['birds', .34], panorama3: ['forest', .34], panorama4: ['wind', .30], panorama5: ['birds', .34]
};
// Match the four quiet recordings before applying room and user volume.
// Based on whole-track RMS, with peak headroom for the piano and birds.
const recordingGain = {forest:9, birds:16, chopin:14, wind:3};
function ambience(roomId, industrial = false) {
  if (industrial) return {ambientPreset:'warehouse',ambientVolume:.12};
  const [name,ambientVolume] = Object.hasOwn(themes,roomId) ? themes[roomId] : themes.hall;
  return {ambientSound:'ogg/'+name+'.ogg',ambientPreset:'ventilation',ambientVolume, recordingGain:recordingGain[name]};
}
// Only these named recordings may be loaded outside the project library.
const recordings = Object.fromEntries(Object.entries(recordingGain).map(([name,gain])=>['ogg/'+name+'.ogg',gain]));
ambience.recordingGain = path => Object.hasOwn(recordings,path) ? recordings[path] : 0;
function files(catalog) {
  const assets = [...Object.values(resources(catalog)).map(item => item.url),
    ...new Set(Object.keys(themes).map(id => ambience(id).ambientSound)),
    ...effects.map(id => 'ogg/' + id + '.ogg'), 'spray_brush.png', 'tweets.json'];
  if (assets.some(file => !/^(?:paintings\/|ogg\/)?[\w.-]+\.(?:glb|basis|jpg|png|ogg|json)$/.test(file))) throw Error('Invalid museum resource.');
  // The six stock previews are part of the hall's itinerary. Include only
  // the native covers, never any authored stop, project or uploaded image.
  const covers = require('../../../../packages/project-model/shared/panorama-tour.cjs').catalog
    .filter(item => item.native !== undefined).map(item => item.preview);
  return assets.map(file => 'modules/turismo/assets/' + file).concat(covers);
}
module.exports = {resources, files, ambience};
