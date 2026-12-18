'use strict';

const {KIND_LIMITS, STATION_POSE, stationItems, surfaces} = require('../../tools/collaboration/shared/workshop.cjs');
const roomId = 'hall';
// Public defaults only. Editing a template or opening a saved project must
// preserve the owner's monitor source and permissions.
const defaultMonitor = Object.freeze({
  title: 'Monitor web', startMode: 'video', startUrl: 'https://www.youtube.com/watch?v=0aEWOrRry9A',
  showAddress: false, showGuide: false, showShare: false,
  homeHeading: 'Monitor web', homeText: 'Selecciona este monitor en el editor para añadir un enlace de video.'
});
const objectIds = {board: 'custom-demo-workshop-board', browser: 'custom-demo-workshop-browser', facility: 'custom-demo-facility-plan'};
const surfaceIds = Object.fromEntries(Object.entries(objectIds).map(([kind, id]) => [kind, surfaces.itemId(kind, id)]));

function managed(studio, room) {
  return room === roomId && studio?.demoWorkshopPanels === 1;
}

function migrate(document) {
  const {studio, rooms} = document;
  const room = rooms?.[roomId];
  if (managed(studio, roomId) || !room || !studio?.groups?.some(group => group.id === 'public-demo-transfer-hall' && group.roomId === roomId)) return document;

  const slab = room.additions.find(row => row.name === 'CEDI · RV suelo continuo' &&
    Number.isFinite(row.position?.[0]) && Number.isFinite(row.scale?.[0]));
  const x = slab ? slab.position[0] - slab.scale[0] / 2 + .5 : STATION_POSE.position[0];
  const occupied = new Set(Object.values(rooms).flatMap(level => level.additions.map(row => row.id)));
  const counts = {};
  for (const config of surfaces.savedSurfaces(room, true).values()) {
    const kind = surfaces.kindOf(config.type);
    counts[kind] = (counts[kind] || 0) + 1;
  }
  const placements = stationItems().map(item => ({
    kind: item.kind, label: item.label, position: [x, ...item.position.slice(1)],
    options: item.kind === 'browser' ? {showGuide: true} : {}
  }));
  const plan = surfaces.kinds.facility;
  placements.push({kind: 'facility', label: plan.label,
    position: [x + .055, STATION_POSE.position[1], placements[0].position[2] + surfaces.width / 2 + plan.width / 2 + .27]});
  const additions = room.additions.slice();
  for (const {kind, label, position, options} of placements) {
    const id = objectIds[kind];
    if (occupied.has(id) || counts[kind] >= KIND_LIMITS[kind]) continue;
    additions.push({id, name: label, descriptor: {type: surfaces.descriptorType}, position, quaternion: [...STATION_POSE.quaternion],
      scale: [1, 1, 1], visible: true, color: null, behaviors: [{type: surfaces.kinds[kind].type, enabled: true, title: label, offsetZ: 0, ...options}],
      interaction: {type: 'none'}});
  }
  return {...document, rooms: {...rooms, [roomId]: {...room, additions}}, studio: {...studio, demoWorkshopPanels: 1}};
}

// Preserve drawings and navigation from sessions that used the old station.
function sessionItems(items) {
  const board = items.find(item => item.stationSlot === 'board');
  const hasBrowserState = items.some(item => item.id === surfaceIds.browser);
  return items.flatMap(item => {
    if (item.stationSlot === 'board') return [];
    if (item.stationSlot === 'browser') {
      const {stationSlot, ...previous} = item;
      if (item.id === surfaceIds.browser) return [previous];
      if (hasBrowserState || item.url === 'smarttwin://start') return [];
      return [{...previous, id: surfaceIds.browser, startUrl: 'smarttwin://start'}];
    }
    return [board && item.boardId === board.id ? {...item, boardId: surfaceIds.board} : item];
  });
}

module.exports = {managed, migrate, sessionItems, surfaceIds, defaultMonitor};
