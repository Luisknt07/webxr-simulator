import floorSchema from '../../../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor.js';

const TYPES = {
  walkways: {label: 'Pasillo peatonal', shape: 'rectangle', color: '#69bb92'},
  zones: {label: 'Perímetro de precaución', shape: 'rectangle', color: '#f4cb54'},
  bays: {label: 'Bahía', shape: 'rectangle', color: '#dfaa58'},
  crossings: {label: 'Paso peatonal', shape: 'rectangle', color: '#e3ebef'},
  arrows: {label: 'Flecha blanca', shape: 'arrow', color: '#e3ebef'},
  labels: {label: 'Texto en piso', shape: 'text', color: '#dae7ee'},
  signs: {label: 'Cartel y pictograma', shape: 'text', color: '#a9c7ed'},
  vehicleLanes: {label: 'Carril de montacargas', shape: 'rectangle', color: '#f4cb54'},
  vehicleArrows: {label: 'Flecha amarilla', shape: 'arrow', color: '#f4cb54'},
  vehicleStops: {label: 'Línea de alto', shape: 'rectangle', color: '#e3ebef'},
  paintStrokes: {label: 'Línea pintada', shape: 'stroke', color: '#f4cb54'}
};
const STAMP_TYPES = Object.entries(TYPES).filter(([, {shape}]) => shape !== 'stroke');
const TOOLS = [['select', 'Seleccionar'], ['brush', 'Pintar línea'], ['stamp', 'Colocar señal']];
const rectType = type => TYPES[type].shape === 'rectangle';
const textType = type => type === 'labels' || type === 'signs';
const round = value => Math.round(value * 100) / 100;
const pointDistance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

function stamp(type, x, z, previous) {
  const {shape} = TYPES[type];
  const [width, depth] = type === 'vehicleStops' ? [2.6, .12] : type === 'labels' ? [2.6, .55] :
    shape === 'arrow' ? [.68, 1.18] : type === 'signs' ? [1.3, .56] : [1.6, 4];
  return {type, x, z, width, depth, angle: rectType(type) ? Math.round((previous?.angle || 0) / 90) * 90 : previous?.angle ?? 0,
    kind: 1, height: .026, surface: 0, text: textType(type) ? previous?.text || 'NUEVO TEXTO' : ''};
}

function paintedMark(stroke) {
  const xs = stroke.points.map(point => point[0]), zs = stroke.points.map(point => point[1]);
  const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
  return {type: 'paintStrokes', x, z, depth: 0, angle: 0, text: '', width: stroke.width, color: stroke.color, style: stroke.style,
    join: stroke.join || 'miter', radius: stroke.radius ?? floorSchema.paint.fillet.defaultRadius,
    points: stroke.points.map(([px, pz]) => [px - x, pz - z])};
}

function rotateMark(row, direction) {
  row.angle = (Number(row.angle) + direction * (rectType(row.type) ? 90 : 15) + 360) % 360;
}

function addPaintPoint(points, point, {straight, limit, spacing}) {
  if (straight) {
    points.length = 1;
    if (pointDistance(points[0], point) >= .02) points.push(point);
    return;
  }
  if (pointDistance(points.at(-1), point) < spacing) return;
  if (points.length === limit) points.pop();
  if (pointDistance(points.at(-1), point) >= .02) points.push(point);
}

export {TYPES, STAMP_TYPES, TOOLS, rectType, textType, stamp, paintedMark, rotateMark, addPaintPoint, round};
