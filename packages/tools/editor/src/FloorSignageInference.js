import {basis, bearing, cross, distance, dot, inside, minimumSegment, offset, snapAngle, subtract} from './FloorSignagePrecision.js';

export const automaticDirection = -1;
const epsilon = 1e-8;
const axes = [
  {angle: 0, kind: 'axis-x', label: 'Eje X'},
  {angle: 90, kind: 'axis-z', label: 'Eje Z'}
];
export const floorAxis = axis => axes[axis];

function along(point, start, axis) {
  return Math.abs(cross(subtract(point, start), axis)) < epsilon;
}

function crossLines(origin, direction, other, side) {
  const divisor = cross(direction, side);
  if (Math.abs(divisor) < epsilon) return null;
  const delta = subtract(other, origin);
  const t = cross(delta, side) / divisor, u = cross(delta, direction) / divisor;
  return {t, u, point: offset(origin, direction, t)};
}

function projectEdge(raw, [a, b]) {
  const delta = subtract(b, a);
  const t = Math.max(0, Math.min(1, dot(subtract(raw, a), delta) / dot(delta, delta)));
  return offset(a, delta, t);
}

function nearby(raw, reach, targets, draft) {
  const vertices = draft?.slice(0, -1).map(point => ({point, label: 'Vértice', kind: 'point'})) || [];
  const points = [...(targets?.corners || []), ...(targets?.midpoints || []), ...vertices]
    .filter(target => distance(raw, target.point) <= reach);
  const edges = [];
  for (const edge of targets?.segments || []) {
    const [a, b] = edge;
    if (raw[0] < Math.min(a[0], b[0]) - reach || raw[0] > Math.max(a[0], b[0]) + reach ||
      raw[1] < Math.min(a[1], b[1]) - reach || raw[1] > Math.max(a[1], b[1]) + reach) continue;
    const point = projectEdge(raw, edge), gap = distance(raw, point);
    if (gap <= reach) edges.push({edge, point, gap});
  }
  edges.sort((a, b) => a.gap - b.gap);
  // Only edges under the cursor participate in intersection tests.
  const local = edges.slice(0, 12);
  for (let i = 0; i < local.length; i++) {
    const [a, b] = local[i].edge;
    for (let j = i + 1; j < local.length; j++) {
      const [c, d] = local[j].edge;
      const hit = crossLines(a, subtract(b, a), c, subtract(d, c));
      if (hit && hit.t > 0 && hit.t < 1 && hit.u > 0 && hit.u < 1 && distance(raw, hit.point) <= reach) {
        points.push({point: hit.point, label: 'Intersección', kind: 'intersection'});
      }
    }
  }
  points.sort((a, b) => distance(raw, a.point) - distance(raw, b.point));
  return {points, edges};
}

function describe(angle, label = 'Dirección') {
  return axes.find(axis => Math.abs(cross(basis(angle), basis(axis.angle))) < epsilon) ||
    {angle, kind: 'angle', label};
}

function chooseDirection(raw, start, step, lock, edge, draft, reach) {
  if (!start || distance(start, raw) < minimumSegment) return null;
  if (lock) return lock;
  if (step > 0) return describe(snapAngle(bearing(start, raw), step), 'Ajuste angular');
  if (step !== automaticDirection) return null;

  const size = distance(start, raw), delta = subtract(raw, start);
  let difference = Math.min(size * .14, Math.max(reach * .85, Math.min(.55, size * .065)));
  const directions = [...axes];
  const previous = draft?.length >= 2 ? draft.slice(-2) : null;
  for (const reference of [edge, previous]) {
    if (!reference) continue;
    const angle = bearing(reference[0], reference[1]);
    directions.push({angle, kind: 'relation', label: 'Paralela', reference},
      {angle: angle + 90, kind: 'relation', label: 'Perpendicular', reference});
  }
  let match = null;
  for (const direction of directions) {
    const error = Math.abs(cross(delta, basis(direction.angle)));
    if (error + epsilon < difference) { difference = error; match = direction; }
  }
  return match;
}

function alignedPoint(raw, start, axis, references, reach, acceptable) {
  let match, nearest = reach * .8;
  for (const point of references) {
    if (!point || start && distance(start, point) < minimumSegment) continue;
    for (const alignment of [[1, 0], [0, 1]]) {
      const candidate = axis ? crossLines(start, axis, point, alignment)?.point :
        offset(point, alignment, dot(subtract(raw, point), alignment));
      if (!candidate || !acceptable(candidate) || distance(candidate, point) < minimumSegment) continue;
      const gap = distance(raw, candidate);
      if (gap < nearest) {
        match = {point: candidate, label: 'Alineado con vértice', kind: 'relation', reference: [point, candidate]};
        nearest = gap;
      }
    }
  }
  return match;
}

function projectedPoint(raw, start, axis, bounds) {
  const alongAxis = dot(subtract(raw, start), axis);
  const direction = alongAxis >= 0 ? axis : axis.map(value => -value);
  const [left, back, right, front] = bounds, [x, z] = start, [dx, dz] = direction;
  const limitX = dx ? ((dx > 0 ? right : left) - x) / dx : Infinity;
  const limitZ = dz ? ((dz > 0 ? front : back) - z) / dz : Infinity;
  return offset(start, direction, Math.max(0, Math.min(Math.abs(alongAxis), limitX, limitZ)));
}

/** Resolve the position used by both the drawing preview and its next vertex. */
export function inferFloorPoint(raw, {start, step, bounds, targets, length, lock, reference, draft, reach = .22}) {
  const found = nearby(raw, targets ? reach : 0, targets, draft);
  const touched = found.points.find(target => !start || distance(start, target.point) >= minimumSegment);
  const edge = found.edges.find(({edge, gap}) => gap < reach * .65 && distance(...edge) >= .16)?.edge;
  const references = {point: touched?.point || reference?.point, edge: edge || reference?.edge};
  const direction = chooseDirection(raw, start, step, lock, references.edge, draft, reach);
  const axis = direction && basis(direction.angle);
  const acceptable = point => inside(point, bounds) && (!start || distance(start, point) >= minimumSegment) &&
    (!axis || !lock && !(step > 0) || along(point, start, axis));
  const resolved = (point, target) => {
    const heading = start && distance(start, point) >= minimumSegment ? bearing(start, point) : null;
    const aligned = heading !== null && axis && along(point, start, axis);
    const inferred = aligned ? direction : heading !== null ? describe(heading) : null;
    return {
      point, references, direction: inferred,
      hint: target || {kind: aligned ? inferred.kind : 'free', label: aligned ? inferred.label : start ? 'Dirección libre' : '',
        reference: aligned ? inferred.reference : undefined, locked: Boolean(lock)}
    };
  };

  if (start && Number.isFinite(length) && distance(start, raw) >= minimumSegment) {
    const unit = axis || basis(bearing(start, raw));
    const point = offset(start, unit, dot(subtract(raw, start), unit) < 0 ? -length : length);
    return inside(point, bounds) ? resolved(point) : {point: null, outside: true, references};
  }
  const point = found.points.find(target => acceptable(target.point));
  if (point) return resolved(point.point, {...point, kind: point.kind || 'point', locked: Boolean(lock)});

  let junction, nearest = reach * .72;
  for (const {edge: line, point: onEdge} of found.edges) {
    const [a, b] = line, crossed = axis && crossLines(start, axis, a, subtract(b, a));
    const candidate = axis ? crossed && crossed.u > 0 && crossed.u < 1 && crossed.point : onEdge;
    if (!candidate || !acceptable(candidate)) continue;
    const gap = distance(raw, candidate);
    if (gap < nearest) {
      junction = {point: candidate, label: axis ? 'Intersección' : 'Sobre borde',
        kind: axis ? 'intersection' : 'edge', reference: line, locked: Boolean(lock)};
      nearest = gap;
    }
  }
  if (junction) return resolved(junction.point, junction);
  if (step !== 0 || lock) {
    const alignment = alignedPoint(raw, start, axis, [references.point, ...(targets && draft?.slice(0, -1) || [])],
      reach, acceptable);
    if (alignment) return resolved(alignment.point, {...alignment, locked: Boolean(lock)});
  }
  return resolved(axis ? projectedPoint(raw, start, axis, bounds) : raw);
}

export function closingDirection(points, step) {
  if (step !== automaticDirection) return step;
  return points.slice(1).every((point, i) => {
    const delta = subtract(point, points[i]);
    return Math.min(Math.abs(delta[0]), Math.abs(delta[1])) < epsilon;
  }) ? 90 : 0;
}
