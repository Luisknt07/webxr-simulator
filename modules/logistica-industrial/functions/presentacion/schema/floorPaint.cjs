'use strict';

const styles = {solid: 'Continua', dashed: 'Discontinua', hazard: 'Precaución'};
const joins = {miter: 'Inglete', round: 'Redondeado'};
const fillet = {defaultRadius: .25, minRadius: .03, maxRadius: 5};
const limits = {strokes: 96, points: 128, totalPoints: 4096, minWidth: .03, maxWidth: 2};
const darkPaint = '#24292d';
const distance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const closed = points => points.length > 3 && distance(points[0], points.at(-1)) < 1e-8;
const interpolate = ([a, b], [c, d], t) => [a + (c - a) * t, b + (d - b) * t];
const lengthOf = points => points.slice(1).reduce((length, point, index) => length + distance(points[index], point), 0);

function normalize(strokes) {
  if (!Array.isArray(strokes) || strokes.length > limits.strokes) throw new Error('La capa admite hasta 96 trazos de pintura.');
  let pointCount = 0;
  return Array.from(strokes, stroke => {
    if (!stroke || typeof stroke !== 'object' || Array.isArray(stroke) ||
        Object.keys(stroke).some(key => !['style', 'color', 'width', 'points', 'join', 'radius'].includes(key)) ||
        !Object.hasOwn(styles, stroke.style) || typeof stroke.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(stroke.color) ||
        !Number.isFinite(stroke.width) || stroke.width < limits.minWidth || stroke.width > limits.maxWidth) {
      throw new Error('El tipo, color o grosor del trazo no es válido.');
    }
    if (!Array.isArray(stroke.points) || stroke.points.length < 2 || stroke.points.length > limits.points) {
      throw new Error('Dibuja un trazo con dos puntos como mínimo y hasta 128 puntos.');
    }
    pointCount += stroke.points.length;
    if (pointCount > limits.totalPoints) throw new Error('La capa alcanzó el límite de detalle de pintura.');
    const points = Array.from(stroke.points, point => {
      if (!Array.isArray(point) || point.length !== 2 || !Array.from(point).every(value => Number.isFinite(value) && Math.abs(value) <= 10000)) {
        throw new Error('Coordenadas de pintura inválidas.');
      }
      return point.map(value => value || 0);
    });
    if (points.some((point, index) => index > 0 && distance(points[index - 1], point) < 1e-6)) {
      throw new Error('El trazo debe tener longitud en todos sus segmentos.');
    }
    const result = {style: stroke.style, color: stroke.color.toLowerCase(), width: stroke.width, points};
    const join = stroke.join ?? 'miter', radius = stroke.radius ?? fillet.defaultRadius;
    if (!Object.hasOwn(joins, join) || !Number.isFinite(radius) || radius < fillet.minRadius || radius > fillet.maxRadius) {
      throw new Error('El tipo o radio del empalme no es válido.');
    }
    if (join === 'round') Object.assign(result, {join, radius});
    return result;
  });
}

function filletAt(a, b, c, radius) {
  const before = distance(a, b), after = distance(b, c);
  const ux = (b[0] - a[0]) / before, uz = (b[1] - a[1]) / before;
  const vx = (c[0] - b[0]) / after, vz = (c[1] - b[1]) / after;
  const turn = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz);
  if (Math.abs(turn) < .01 || Math.abs(turn) > Math.PI - .01) return null;
  const tangent = Math.tan(Math.abs(turn) / 2);
  // Adjacent curves leave a straight section even on short segments.
  const setback = Math.min(radius * tangent, before * .45, after * .45);
  if (setback < 1e-5) return null;
  return {before, after, ux, uz, turn, setback, radius: setback / tangent};
}

function roundCorner(a, b, c, radius) {
  const arc = filletAt(a, b, c, radius);
  if (!arc) return [b];
  const {before, after, ux, uz, turn, setback} = arc;
  const lead = interpolate(b, a, setback / before), tail = interpolate(b, c, setback / after);
  const signedRadius = Math.sign(turn) * arc.radius;
  const x = lead[0] - uz * signedRadius, z = lead[1] + ux * signedRadius;
  const start = Math.atan2(lead[1] - z, lead[0] - x);
  const steps = Math.max(2, Math.ceil(Math.abs(turn) / (Math.PI / 12)));
  const vertices = [lead];
  for (let i = 1; i < steps; i++) {
    const angle = start + turn * i / steps;
    vertices.push([x + Math.cos(angle) * arc.radius, z + Math.sin(angle) * arc.radius]);
  }
  vertices.push(tail);
  return vertices;
}

function visitCorners(points, visit, openEnd) {
  const loop = closed(points), count = points.length - Number(loop);
  return points.slice(0, count).map((point, i) => !loop && (i === 0 || i === count - 1) ? openEnd(point) :
    visit(points[(i + count - 1) % count], point, points[(i + 1) % count]));
}

function centerline({points, join, radius}) {
  if (join !== 'round' || points.length < 3) return points;
  const line = visitCorners(points, (a, b, c) => roundCorner(a, b, c, radius ?? fillet.defaultRadius), point => [point]).flat();
  if (closed(points)) line.push(line[0]);
  return line;
}

function centerlineLength({points, join, radius}) {
  const length = lengthOf(points);
  if (join !== 'round' || points.length < 3) return length;
  const changes = visitCorners(points, (a, b, c) => {
    const arc = filletAt(a, b, c, radius ?? fillet.defaultRadius);
    return arc ? Math.abs(arc.turn) * arc.radius - 2 * arc.setback : 0;
  }, () => 0);
  return length + changes.reduce((sum, delta) => sum + delta, 0);
}

// Keep the same paint pattern across corners and bound subdivisions on long routes.
function paths(stroke) {
  const {style, color, width} = stroke;
  let points = centerline(stroke);
  if (style === 'solid') return [{points, color}];
  const loop = closed(points);
  // Start the seam on a straight segment so a band boundary cannot break an elbow.
  if (loop) {
    const seam = interpolate(points.at(-2), points[0], .5);
    points = [seam, ...points.slice(0, -1), seam];
  }
  const lengths = points.slice(1).map((point, index) => distance(points[index], point));
  const length = lengths.reduce((sum, value) => sum + value, 0);
  const nominal = Math.max(style === 'hazard' ? .14 : .25, width * (style === 'hazard' ? 1.25 : 3), length / 96);
  const band = loop ? length / (2 * Math.max(1, Math.round(length / (2 * nominal)))) : nominal;
  const result = [];
  let colored = true, remaining = band, path = [points[0]];
  function keep() {
    if (path.length > 1 && (colored || style === 'hazard')) result.push({points: path, color: colored ? color : darkPaint});
  }
  lengths.forEach((size, index) => {
    const a = points[index], b = points[index + 1];
    let offset = 0;
    while (size - offset > 1e-7) {
      const step = Math.min(remaining, size - offset);
      offset += step; remaining -= step;
      const ratio = offset / size;
      const point = size - offset < 1e-7 ? b : [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
      path.push(point);
      if (remaining > 1e-7) continue;
      keep();
      colored = !colored; remaining = band; path = [point];
    }
  });
  keep();
  return result;
}

function edges(points, width) {
  const normals = points.slice(1).map((point, index) => {
    const a = points[index], length = distance(a, point);
    return [(a[1] - point[1]) / length, (point[0] - a[0]) / length];
  });
  const half = width / 2;
  const loop = closed(points);
  return points.map(([x, z], index) => {
    const before = index === 0 && loop ? normals.at(-1) : normals[Math.max(0, index - 1)];
    const after = index === points.length - 1 && loop ? normals[0] : normals[Math.min(index, normals.length - 1)];
    const sumX = before[0] + after[0], sumZ = before[1] + after[1];
    const alignment = sumX * after[0] + sumZ * after[1];
    const dx = alignment < .125 ? after[0] * half : sumX * half / alignment;
    const dz = alignment < .125 ? after[1] * half : sumZ * half / alignment;
    return [[x - dx, z - dz], [x + dx, z + dz]];
  });
}

module.exports = {styles, limits, joins, fillet, closed, normalize, lengthOf, centerline, centerlineLength, paths, edges};
