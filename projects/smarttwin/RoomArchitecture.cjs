'use strict';

function withClerestories(project, walls, current) {
  const document = project.document, room = document.rooms.hall, rows = room.additions, authored = current.rooms.hall.additions;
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

// Catalog-room executions pin their own actors, revisions and operation state.
// Upgrade only the recognized old building geometry. Personal copies never enter.
function roomArchitecture(project, sourceId, readCatalog) {
  if (!['public-vr-robot-dispatch','library-vr-robot-dispatch'].includes(sourceId)) return project;
  const rows = project.document?.rooms?.hall?.additions;
  if (!rows) return project;
  const walls = rows.filter(row => /^CEDI · RV pared lateral (izquierda|derecha)$/.test(row.name));
  const oldWalls = walls.length === 2 && walls.every(row => row.descriptor.type === 'box' && row.scale[1] === 5.6 && row.position[1] === 2.8);
  // Old seccional panels occupy their lintels and are baked in world coordinates.
  // The corrected panels are centred in their local frame.
  const legacyDocks = rows.filter(row => /^(REC-01|DES-01) · puerta seccional elevada$/.test(row.name) &&
    row.descriptor.type === 'cad' && row.position.every(value => value === 0)).map(row => row.name.slice(0,6));
  // The old assembly bed faced the side panel instead of the R1 outlet.
  const oldBed = rows.find(row => row.name === '03 · formación de pallets de cuatro cajas' &&
    row.behaviors.some(b => b.type === 'palletQueue' && b.palletize) &&
    row.quaternion?.every((value,i) => value === (i === 3 ? 1 : 0)));
  if (!oldWalls && !legacyDocks.length && !oldBed) return project;
  const current = readCatalog().document;
  if (oldWalls) project = withClerestories(project,walls,current);
  if (!legacyDocks.length && !oldBed) return project;
  const authored = current.rooms.hall.additions, document = project.document, room = document.rooms.hall;
  const replacements = new Set(legacyDocks.flatMap(id => [
    id+' · puerta seccional elevada', id+' · abrigo y topes de muelle', id+' · guías y perfiles interiores',
    id==='REC-01' ? 'Recepción · pallets del camión REC-01' : '06 · despacho al camión DES-01'
  ]));
  const additions = room.additions.map(row => {
    if (oldBed && row.id === oldBed.id) {
      const reference = authored.find(other => other.id === row.id && other.name === row.name);
      if (reference) return {...row,quaternion:reference.quaternion};
    }
    if (!legacyDocks.length) return row;
    if (row.name === 'Salida peatonal · marco') {
      const frame = authored.find(other => other.name === row.name && Math.abs(row.position[0]-other.position[0]) < .01);
      if (frame) return {...row,position:frame.position};
    }
    if (/^CEDI · vidrio del ventanal /.test(row.name) && [-9,15].includes(row.position[0])) {
      const glass = authored.find(other => other.name === row.name);
      if (glass) return {...row,position:glass.position};
    }
    if (!replacements.has(row.name) || row.descriptor.type !== 'cad') return row;
    const reference = authored.find(other => other.name === row.name);
    return reference ? {...row,descriptor:reference.descriptor,position:reference.position} : row;
  });
  return {...project,document:{...document,rooms:{...document.rooms,hall:{...room,additions}}}};
}

module.exports = {roomArchitecture};
