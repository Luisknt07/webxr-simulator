'use strict';

const clone = value => JSON.parse(JSON.stringify(value));
const range = (first, last) => Array.from({length: last - first + 1}, (_, index) => first + index);
const byNumber = numbers => numbers.map(number => 'custom-public-' + number);
const parts = {
  building: byNumber([1, 2, 10, ...range(13, 21), ...range(52, 62), 66, ...range(99, 102)]),
  production: byNumber([...range(3, 9), ...range(24, 28), ...range(34, 51), 63, 64, 65,
    ...range(90, 93), 95, 97, 98, ...range(110, 112), ...range(114, 116)]),
  storage: byNumber([...range(29, 33), 94, 113]),
  inbound: byNumber([...range(34, 42), 63, 64, 115]),
  outbound: byNumber([...range(43, 51), 116]),
  packing: byNumber([...range(67, 89), 96, ...range(103, 109)]),
  workshop: ['custom-demo-workshop-board', 'custom-demo-workshop-browser', 'custom-demo-facility-plan', 'custom-warehouse-library-presentation']
};

const sections = [
  {id: 'complete', name: 'Bodega completa · recepción, paletizado y despacho', description: 'Nave, línea de producción, muelles, inventario, empaque y taller. Inserta objetos editables con los vínculos internos y el inventario inicial.'},
  {id: 'building', name: 'Nave logística y señalización', description: 'Suelo, paredes, techo, luminarias, salida peatonal, demarcación, cámara y punto de inicio.'},
  {id: 'production', name: 'Línea conectada · recepción y despacho', description: 'Generador, transportadores, robot, paletizado, montacargas, muelles y monitores conectados.'},
  {id: 'storage', name: 'Almacén · rack con inventario inicial', description: 'Rack editable con cuatro pallets ubicados en sus celdas, guía y monitor de inventario.'},
  {id: 'inbound', name: 'Muelle de recepción con inventario', description: 'Camión, acceso, posiciones de descarga, dos pallets iniciales y monitor de recepción del muelle.'},
  {id: 'outbound', name: 'Muelle de despacho', description: 'Camión, acceso, posiciones para depositar pallets y monitor del puesto de expedición.'},
  {id: 'packing', name: 'Estación de empaque manual', description: 'Mesa, materiales manipulables, lector WMS, pallet, bandeja de reposición y monitor de abastecimiento.'},
  {id: 'workshop', name: 'Taller · pizarra, pantallas y plano', description: 'Pizarra colaborativa, monitor web, pantalla compartida y plano de la instalación.'}
];

// Roles describe the authored geometry so it stays editable after renaming.
const partRoles = new Map(Object.entries({
  slab: [10], side: [13, 14], roof: [15], beam: [16, 17], fixture: range(18, 21),
  end: [52, 54, 55, 57, 59], lintel: [53, 56, 58], glazing: range(99, 102),
  dock: [...range(34, 51), ...range(60, 64), 115, 116]
}).flatMap(([role, numbers]) => byNumber(numbers).map(id => [id, role])));
const stockSlots = new Map(Object.entries({30: 1, 31: 8, 32: 4, 33: 11, 63: 2, 64: 3}).map(([number, slot]) => [byNumber([number])[0], slot]));

function warehouseTemplate(project, sectionId) {
  const section = sections.find(item => item.id === sectionId);
  const level = project?.rooms?.hall;
  if (!section || !Array.isArray(level?.additions)) throw new Error('La plantilla de bodega no está disponible.');
  const complete = sectionId === 'complete';
  const sourceIds = new Set(parts[sectionId]);
  const records = clone(complete ? level.additions : level.additions.filter(row => sourceIds.has(row.id)));
  if (!records.length) throw new Error('La sección de la bodega no contiene objetos.');
  if (complete || sectionId === 'workshop') {
    const browser = records.find(row => row.id === 'custom-demo-workshop-browser');
    if (browser && !records.some(row => row.behaviors?.some(config => config.type === 'workshopBrowser' && config.startMode === 'presentation'))) {
      records.push({...browser, id: 'custom-warehouse-library-presentation', name: 'Pantalla compartida',
        position: [browser.position[0], browser.position[1], browser.position[2] - 2.72],
        behaviors: [{type: 'workshopBrowser', enabled: true, title: 'Pantalla compartida', startMode: 'presentation',
          showAddress: false, showGuide: false, showShare: true, backgroundColor: '#193f40', offsetZ: 0}]});
    }
  }

  const studio = project.studio || {};
  const packingId = 'custom-public-106';
  const packingParts = new Set(byNumber([...range(72, 88), ...range(103, 105)]));
  const objects = records.map(record => {
    const role = partRoles.get(record.id);
    if (role && !record.behaviors?.some(config => config.type === 'facilityPart')) {
      record.behaviors = [...(record.behaviors || []), {type: 'facilityPart', enabled: true, role}];
    }
    const monitor = record.behaviors?.find(config => config.type === 'lineMonitor' && config.stationView === 'receiving');
    if (monitor) {
      monitor.receivingDockId ||= 'custom-public-42';
      monitor.dispatchId ||= 'custom-public-51';
      if (complete) monitor.receivingRackId ||= 'custom-public-29';
    }
    const product = record.behaviors?.find(config => config.type === 'product');
    if (product && packingParts.has(record.id)) product.packingStationId = packingId;
    if (product && stockSlots.has(record.id)) product.initialStorageSlot = stockSlots.get(record.id);
    if (record.id === packingId) {
      const station = record.behaviors.find(config => config.type === 'palletQueue');
      Object.assign(station, {packingEnabled: true, packingBoxPrefix: '', packingUnitPrefix: ''});
    }
    const snapshot = {format: 'hello-webxr-object', version: 1, roomId: 'hall', record,
      sources: [['', record.id], ...Object.keys(record.nodes || {}).map(path => [path, record.id + '/' + path])]};
    const entity = studio.entities?.find(item => item.roomId === 'hall' && item.objectId === record.id);
    if (entity) snapshot.studioEntity = clone(entity);
    return snapshot;
  });
  const included = new Set(objects.flatMap(snapshot => snapshot.sources.map(([, id]) => id)));
  const linkedStudio = {
    version: 1,
    spawns: (studio.spawns || []).filter(item => item.roomId === 'hall' && included.has(item.objectId)),
    missions: (studio.missions || []).filter(item => item.roomId === 'hall' && item.steps.every(step => !step.objectId || included.has(step.objectId))),
    environments: (complete || sectionId === 'building') ? (studio.environments || []).filter(item => item.roomId === 'hall') : []
  };
  return {name: section.name, objects, linkedStudio};
}

module.exports = {sections, warehouseTemplate};
