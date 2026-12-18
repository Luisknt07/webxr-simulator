'use strict';

const {defaultMonitor} = require('./demo-workshop-panels.cjs');
const hallSceneId = 'original-hall';
const surfaces = require('../../tools/collaboration/shared/workshop-surfaces.cjs');

// Metres in the native hall. Both displays fit the free walls around door C.
// Generate fresh objects for each visit or editable copy of the template.
function workshopStations(room) {
  return [
    {id:'board', label:'Pizarra', position:[-4.06,1.53,-5.64], yaw:Math.PI/2,
      behavior:{type:'workshopBoard',title:'Pizarra interactiva',pattern:'grid'}},
    {id:'web', label:'Monitor web', position:[.06,1.52,-7.14], yaw:0,
      behavior:{type:'workshopBrowser',...defaultMonitor,width:2.12}}
  ].map(station => {
    const fields = surfaces.definitions.find(def => def.type === station.behavior.type).fields;
    const defaults = Object.fromEntries(fields.map(field => [field.key,field.default]));
    const objectId = 'custom-museum-' + station.id;
    const saved = room?.additions?.find(item=>item.id===objectId);
    const behavior = saved?.behaviors?.find(item=>item.type===station.behavior.type);
    if (saved && (!behavior?.enabled || saved.visible===false)) return null;
    return {...station, objectId,
      behavior:{...defaults,...station.behavior,enabled:true,offsetZ:0,...behavior}};
  }).filter(Boolean);
}
const resources = [
  {id: 'portal', name: 'Portal de escenario', pieces: ['doorC'], description: 'Puerta interactiva con el efecto de la galería. Elige una experiencia original o un nivel del proyecto en el Inspector.'},
  {id: 'panorama', name: 'Esfera con portal panorámico', pieces: ['Portal panorámico 2'], description: 'Esfera flotante que muestra el panorama de la galería. Su enlace y el movimiento son editables.'},
  {id: 'painting', name: 'Cuadro con lupa', pieces: ['seurat'], description: 'Cuadro que permite acercarse a un detalle de la imagen al apuntar y mantener pulsado.'},
  {id: 'graffiti', name: 'Superficie de grafiti', pieces: ['graffiti'], description: 'Superficie sobre la que puedes pintar en el escenario. Permite ajustar la distancia, el pincel y la opacidad.'},
  {id: 'xylophone', name: 'Xilófono interactivo', pieces: ['xylophone', 'xylostick-left', 'xylostick-right'], description: 'Instrumento de trece notas con dos baquetas manipulables. Sus piezas y sonidos quedan editables.'},
  {id: 'news', name: 'Pantalla de avisos de la galería', pieces: ['screen'], behaviorSource: 'newsticker', description: 'Pantalla que recorre una colección de mensajes. Permite ajustar el archivo y el intervalo.'},
  {id: 'info', name: 'Panel informativo de la galería', pieces: ['infopanel004'], description: 'Tarjeta editable que presenta un mensaje cuando el visitante se acerca.'},
  {id: 'teleport', name: 'Superficie de teletransporte', pieces: ['teleport'], description: 'Zona transitable para señalar un destino con el mando en realidad virtual.'}
];

function originalPortal(config) {
  return config.type === 'portal' && config.destination === undefined ? {...config, destination: 'original'} : config;
}

function hallDocument(source, nativeEntries) {
  if (!source?.rooms?.hall) throw new Error('La Sala principal no está disponible como plantilla.');
  const document = JSON.parse(JSON.stringify(source));
  const room = document.rooms.hall;
  const overrides = new Map((room.overrides || []).map(row => [row.id, row]));
  for (const [id, entry] of nativeEntries) {
    if (entry.roomId !== 'hall' || !entry.behaviors.some(config => config.type === 'portal')) continue;
    const existing = overrides.get(id) || {id};
    const behaviors = (existing.behaviors || entry.behaviors).map(originalPortal);
    if (behaviors.some(config => config.type === 'portal')) overrides.set(id, {...existing, behaviors});
  }
  for (const record of room.additions) {
    for (const node of [record, ...Object.values(record.nodes || {})]) {
      if (node.behaviors) node.behaviors = node.behaviors.map(originalPortal);
    }
  }
  // Only creation from the library takes this path. Never restore a panel
  // someone removed from an existing project or mutate the public snapshot.
  const occupied = new Set(Object.values(document.rooms).flatMap(level => level.additions.map(row => row.id)));
  for (const {objectId,position,yaw,behavior} of workshopStations()) {
    if (occupied.has(objectId)) continue;
    room.additions.push({id:objectId, name:behavior.title, descriptor:{type:surfaces.descriptorType},
      position, quaternion:[0,Math.sin(yaw/2),0,Math.cos(yaw/2)], scale:[1,1,1],
      visible:true, color:null, behaviors:[behavior], interaction:{type:'none'}});
  }
  room.overrides = [...overrides.values()];
  return document;
}

module.exports = {hallSceneId, resources, hallDocument, originalPortal, workshopStations};
