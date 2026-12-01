'use strict';

// Catalog-room executions pin their original machines, messages, checkpoints
// and document revision. Project only the fixed building finish for old rooms.
// Personal copies have no immutable catalog source and never enter this path.
function roomArchitecture(project, sourceId, readCatalog) {
  if (!['public-vr-robot-dispatch','library-vr-robot-dispatch'].includes(sourceId)) return project;
  const document = project.document, room = document?.rooms?.hall, rows = room?.additions;
  if (!rows) return project;
  const walls = rows.filter(row => /^CEDI · RV pared lateral (izquierda|derecha)$/.test(row.name));
  if (walls.length !== 2 || !walls.every(row => row.descriptor.type === 'box' && row.scale[1] === 5.6 && row.position[1] === 2.8)) return project;
  const current = readCatalog().document, authored = current.rooms.hall.additions;
  const windows = authored.filter(row => /^CEDI · (?:perfiles|vidrio) del ventanal /.test(row.name));
  if (windows.length !== 4) return project;
  const newRows = windows.map(row => ({...row, id:'custom-architecture-'+row.id}));
  if (newRows.some(row => rows.some(existing => existing.id === row.id))) return project;
  const facing = authored.find(row => row.name === 'CEDI · pared de muelles');
  const coating = row => row.behaviors.find(behavior => behavior.type === 'surfaceMaterial');
  const additions = rows.map(row => {
    const side = walls.includes(row), floor = row.name === 'CEDI · RV suelo continuo' && row.descriptor.type === 'box';
    const facade = /^CEDI · (?:pared|dintel) de /.test(row.name) && row.descriptor.type === 'box' && Math.abs(row.position[2]) === 10;
    if (!side && !floor && !facade) return row;
    const reference = facade ? facing : authored.find(value => value.id === row.id && value.name === row.name);
    if (!reference) return row;
    const finish = facade ? {...coating(reference), repeatX:row.scale[0]/4, repeatY:row.scale[1]/4} : coating(reference);
    return {...row, ...(side ? {position:reference.position,scale:reference.scale} : {}),
      behaviors:[...row.behaviors.filter(behavior => behavior.type !== 'surfaceMaterial'), finish]};
  }).concat(newRows);
  const daylight = current.studio.environments.find(env => env.roomId === 'hall');
  const light = {};
  for (const key of ['sky','skyColor','horizonColor','groundColor','sunColor','sunIntensity','ambientIntensity','exposure']) light[key] = daylight[key];
  const studio = {...document.studio,environments:document.studio.environments.map(env => env.roomId === 'hall' ? {...env,...light} : env)};
  return {...project,document:{...document,studio,rooms:{...document.rooms,hall:{...room,additions}}}};
}

module.exports = {roomArchitecture};
