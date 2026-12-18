'use strict';

// Preview applies only to bundled examples. User permissions and the saved
// selection of two public rooms remain independent and reversible.
const POLICY = Object.freeze({previewAllExamples: true});
// The warehouse recipe extends the native transfer cell
// without modifying private lessons or publishing user-authored projects.
const PUBLIC_DEMO = Object.freeze({id: 'vr-robot-dispatch', templateId: 'vr-robot-dispatch', baseTemplateId: 'vr-robot-transfer',
  name: 'SMART-TWIN · Demostración integrada',
  monitorUrl: 'https://www.youtube.com/watch?v=SsH_qA09K_I',
  description: 'Un robot, seis transportadores conectados, montacargas y almacén con puertas y guías interactivas.',
  objective: 'Gestionar recepción, cantidades, inspección y despacho con productos y equipos conectados.',
  tasks: Object.freeze(['Prepara productos y cantidades en RECEPCIÓN y autoriza su entrada.', 'Inspecciona las cargas, controla las máquinas y transporta los pallets al almacén o despacho.', 'Confirma Expedir tras la inspección final y termina por la puerta SALIDA.'])});
// The first curated example is the welcome action. Never derive this list
// from the private library, a saved account or a URL parameter.
const PUBLIC_DEMOS = Object.freeze([
  Object.freeze({id: 'original-hall', roomId: 'hall', original: true, name: 'Sala principal',
    description: 'Explora el museo en 3D, toca el xilófono y visita los panoramas a través de los portales.',
    objective: 'Descubre las obras, los instrumentos y los espacios interactivos de la sala.',
    tasks: Object.freeze(['Acércate a las pinturas para ver sus detalles.', 'Selecciona un portal o una esfera para cambiar de espacio.', 'Usa Volver a la sala para regresar al museo.'])}),
  PUBLIC_DEMO
]);
const PUBLIC_DEMO_IDS = Object.freeze(PUBLIC_DEMOS.map(scene => scene.id));
const SCENES = Object.freeze([
  Object.freeze({id: 'l-transfer', name: 'Transferencia rectangular a 90°', roomId: 'hall'}),
  Object.freeze({id: 'inspection-sorting', name: 'Inspección y clasificación', roomId: 'sound'})
]);

function project(document, scene) {
  if (!scene || !/^[a-z0-9-]{1,80}$/.test(scene.id) || !require('../../packages/project-model/shared/studio-document').ROOM_IDS.includes(scene.roomId) || !document.rooms || !document.rooms[scene.roomId]) throw new Error('El ejemplo público no existe.');
  const source = JSON.parse(JSON.stringify(document)), room = source.rooms[scene.roomId];
  const copy = {format: source.format, version: source.version, rooms: {[scene.roomId]: room}, imports: []};
  room.overrides = (room.overrides || []).filter(row => row.visible === false && new RegExp('^native:' + scene.roomId + ':root\\.\\d+$').test(row.id)).map(row => ({id: row.id, visible: false}));
  // Bundled examples use catalogue assets. Never export imported/server files.
  copy.imports = [];
  const studio = {version: 1};
  for (const key of ['scenes', 'environments', 'entities', 'spawns', 'widgets', 'missions', 'groups']) if (source.studio && source.studio[key]) studio[key] = source.studio[key].filter(item => (item.roomId || item.id) === scene.roomId);
  if (scene.id === PUBLIC_DEMO.id && source.studio?.demoWorkshopPanels === 1) studio.demoWorkshopPanels = 1;
  studio.startRoomId = scene.roomId;
  delete studio.resources; delete studio.folders;
  copy.studio = studio;
  return {id: 'public-' + scene.id, name: scene.name, revision: 1, document: copy,
    access: {role: 'public', canEdit: false, canShare: false}, allowedRoomIds: [scene.roomId], publicSceneId: scene.id};
}

module.exports = {POLICY, PUBLIC_DEMO, PUBLIC_DEMOS, PUBLIC_DEMO_IDS, SCENES, project};
