'use strict';

const descriptorType = 'workshopSurface';
const width = 2.4;
const maxBrowsers = 12;
const kinds = {
  board: {type: 'workshopBoard', label: 'Pizarra interactiva', width, height: 1.4},
  browser: {type: 'workshopBrowser', label: 'Monitor web y presentaciones', width, height: 1.35},
  facility: {type: 'facilityPlan', label: 'Plano de la instalación', width: 2.85, height: 2.85 * 9 / 16}
};

function number(key, label, value, min, max, step) {
  return {key, label, input: 'number', default: value, min, max, step};
}

function choice(key, label, value, entries) {
  return {key, label, input: 'select', default: value, options: entries.map(([value, label]) => ({value, label}))};
}

const welcome = {
  heading: 'Tu ventana al mundo', description: 'Web, videos y presentaciones en tu espacio',
  backgroundColor: '#222f43', accentColor: '#a7e9dc'
};
const boardBackground = '#f4f9fb';

const controls = {
  board: [
    choice('pattern', 'Superficie de escritura', 'plain', [['plain', 'Lisa'], ['grid', 'Cuadrícula'], ['ruled', 'Renglones']]),
    {key: 'backgroundColor', label: 'Color de la superficie', input: 'color', default: boardBackground},
    {key: 'color', label: 'Color inicial del marcador', input: 'color', default: '#1268b5'},
    number('penWidthMm', 'Grosor inicial del marcador (mm)', 8, 2, 40, 1),
    {key: 'allowDrawing', label: 'Permitir escribir y borrar', input: 'checkbox', default: true}
  ],
  browser: [
    choice('startMode', 'Tipo de pantalla', 'auto', [['home', 'Bienvenida personalizada'], ['website', 'Página web'],
      ['video', 'Video'], ['guide', 'Video guía del escenario'], ['presentation', 'Pantalla compartida'],
      ['auto', 'Según la dirección inicial'], ['url', 'Sitio web o video']]),
    {key: 'startUrl', label: 'Dirección HTTPS inicial', input: 'text', default: '', maxLength: 2048},
    {key: 'homeHeading', label: 'Encabezado de bienvenida', input: 'text', default: welcome.heading, maxLength: 90},
    {key: 'homeText', label: 'Mensaje de bienvenida', input: 'textarea', default: welcome.description, maxLength: 300},
    {key: 'backgroundColor', label: 'Color de fondo', input: 'color', default: welcome.backgroundColor},
    {key: 'accentColor', label: 'Color de acento', input: 'color', default: welcome.accentColor},
    {key: 'showAddress', label: 'Mostrar barra 3D de direcciones', input: 'checkbox', default: false},
    {key: 'showGuide', label: 'Mostrar botón de video guía', input: 'checkbox', default: false},
    {key: 'showShare', label: 'Mostrar el botón Compartir PC', input: 'checkbox', default: true}
  ],
  facility: [
    choice('startView', 'Vista inicial del plano', 'map', [['map', 'Planta y medidas'], ['designs', 'Diseños de instalación'], ['finishes', 'Acabados']]),
    {key: 'showGrid', label: 'Mostrar cuadrícula y escala', input: 'checkbox', default: false},
    {key: 'showEquipment', label: 'Mostrar equipos y cargas', input: 'checkbox', default: true},
    {key: 'showMarkings', label: 'Mostrar señalización y pasillos', input: 'checkbox', default: true},
    {key: 'allowEditing', label: 'Permitir editar la instalación desde el plano', input: 'checkbox', default: true}
  ],
};

const definitions = Object.entries(kinds).map(([kind, value]) => ({
  type: value.type,
  label: value.label,
  fields: [
    {key: 'title', label: kind === 'browser' ? 'Nombre del monitor' : 'Título visible', input: 'text', default: value.label, maxLength: 100},
    number('width', 'Ancho (m)', value.width, .6, 8, .05),
    number('offsetX', 'Desplazamiento lateral (m)', 0, -25, 25, .01),
    number('offsetY', 'Desplazamiento vertical (m)', 0, -25, 25, .01),
    number('offsetZ', 'Separación del objeto (m)', .04, -25, 25, .01),
    number('yaw', 'Giro horizontal (°)', 0, -180, 180, 1),
    number('pitch', 'Inclinación (°)', 0, -90, 90, 1),
    ...controls[kind]
  ]
}));

const kindFor = Object.fromEntries(Object.entries(kinds).map(([kind, config]) => [config.type, kind]));
function kindOf(type) { return Object.hasOwn(kindFor, type) ? kindFor[type] : undefined; }

function foregroundColor(background) {
  const [r, g, b] = [1, 3, 5].map(start => {
    const value = parseInt(background.slice(start, start + 2), 16) / 255;
    return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b > .179 ? '#111820' : '#ffffff';
}

function welcomeStyle(item) {
  const backgroundColor = item.backgroundColor || welcome.backgroundColor;
  return {heading: item.homeHeading?.trim() || welcome.heading, description: item.homeText ?? welcome.description,
    backgroundColor, accentColor: item.accentColor || welcome.accentColor, foreground: foregroundColor(backgroundColor)};
}

function parseId(id) {
  if (typeof id !== 'string' || id.length > 416) return null;
  const match = /^surface:(board|browser|facility):((?:native:[\w-]+:root(?:\.\d+)*)|(?:custom-[\w-]+(?:\/\d+(?:\.\d+)*)?))$/.exec(id);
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

const lobbyScreenId=itemId('browser','custom-museum-presentation');
module.exports = {lobbyScreenId, maxBrowsers, descriptorType, width, kinds, definitions, kindOf, parseId, itemId, savedSurfaces, welcomeStyle, boardBackground, foregroundColor};
