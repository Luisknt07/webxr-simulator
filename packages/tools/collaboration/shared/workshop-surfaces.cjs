'use strict';

const descriptorType = 'workshopSurface';
const width = 2.4;
const kinds = {
  board: {type: 'workshopBoard', label: 'Pizarra interactiva', height: 1.4},
  browser: {type: 'workshopBrowser', label: 'Monitor web y presentaciones', height: 1.35}
};

function number(key, label, value, min, max, step) {
  return {key, label, input: 'number', default: value, min, max, step};
}

const definitions = Object.entries(kinds).map(([kind, value]) => ({
  type: value.type,
  label: value.label,
  fields: [
    {key: 'title', label: 'Título visible', input: 'text', default: value.label, maxLength: 100},
    number('width', 'Ancho (m)', width, .6, 8, .05),
    number('offsetX', 'Desplazamiento lateral (m)', 0, -25, 25, .01),
    number('offsetY', 'Desplazamiento vertical (m)', 0, -25, 25, .01),
    number('offsetZ', 'Separación del objeto (m)', .04, -25, 25, .01),
    number('yaw', 'Giro horizontal (°)', 0, -180, 180, 1),
    number('pitch', 'Inclinación (°)', 0, -90, 90, 1),
    ...(kind === 'browser'
      ? [{key: 'startUrl', label: 'Dirección HTTPS inicial (opcional)', input: 'text', default: '', maxLength: 2048}]
      : [{key: 'color', label: 'Color inicial del marcador', input: 'color', default: '#1268b5'}])
  ]
}));

const kindFor = Object.fromEntries(Object.entries(kinds).map(([kind, config]) => [config.type, kind]));
function kindOf(type) { return Object.hasOwn(kindFor, type) ? kindFor[type] : undefined; }

function parseId(id) {
  if (typeof id !== 'string' || id.length > 416) return null;
  const match = /^surface:(board|browser):((?:native:[\w-]+:root(?:\.\d+)*)|(?:custom-[\w-]+(?:\/\d+(?:\.\d+)*)?))$/.exec(id);
  return match ? {kind: match[1], objectId: match[2]} : null;
}

function itemId(kind, objectId) {
  const id = 'surface:' + kind + ':' + objectId;
  return parseId(id) ? id : null;
}

function savedSurfaces(room, includeHidden = false) {
  const result = new Map();
  if (!room) return result;
  const add = (objectId, record) => {
    if (!includeHidden && record.visible === false) return;
    for (const config of record.behaviors || []) {
      const kind = kindOf(config.type), id = config.enabled && kind && itemId(kind, objectId);
      if (id) result.set(id, config);
    }
  };
  room.overrides.forEach(record => add(record.id, record));
  for (const record of room.additions) {
    if (!includeHidden && record.visible === false) continue;
    add(record.id, record);
    for (const [path, node] of Object.entries(record.nodes || {})) add(record.id + '/' + path, node);
  }
  return result;
}

module.exports = {descriptorType, width, kinds, definitions, kindOf, parseId, itemId, savedSurfaces};
