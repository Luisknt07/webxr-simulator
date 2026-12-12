import floorPaint from '../../../../modules/logistica-industrial/functions/presentacion/schema/floorPaint.cjs';
import {paintedMark, rectType} from './FloorMarkings.js';
import {strokeCoordinates} from './FloorPlanMap.js';

export const snapReach = .25;
export const minimumSegment = .02;
export const angleStep = new Map([[90, '90°'], [45, '45°'], [15, '15°'], [0, 'Libre']]);
export const distance = ([x, z], [a, b]) => Math.hypot(a - x, b - z);
export const wrapAngle = angle => ((angle % 360) + 360) % 360;
export const bearing = ([x, z], [a, b]) => wrapAngle(Math.atan2(z - b, a - x) * 180 / Math.PI);
export const snapAngle = (angle, step) => wrapAngle(step ? Math.round(angle / step) * step : angle);
export function cornerAngle(a, b, c) {
  const angle = wrapAngle(bearing(b, a) - bearing(b, c));
  return Math.min(angle, 360 - angle);
}

function basis(angle) {
  const radians = angle * Math.PI / 180;
  const exact = value => Math.abs(value) < 1e-12 ? 0 : value;
  return [exact(Math.cos(radians)), exact(-Math.sin(radians))];
}

export function markAngle(row) {
  if (row.type !== 'paintStrokes') return wrapAngle(Number(row.angle));
  return wrapAngle(bearing(...row.points.slice(0, 2)) + Number(row.angle));
}

export function withMarkAngle(row, angle) {
  if (row.type !== 'paintStrokes') return {...row, angle: snapAngle(angle, rectType(row.type) ? 90 : 0)};
  const target = wrapAngle(angle), points = strokeCoordinates({...row, angle: row.angle + target - markAngle(row)});
  // Store an exact shared coordinate for a cardinal first segment.
  if (target % 90 === 0) {
    const axis = target % 180 === 0 ? 1 : 0;
    points[1][axis] = points[0][axis];
  }
  return paintedMark({...row, points});
}

export function cornersOf(row) {
  const c = basis(Number(row.angle));
  const x = Number(row.x), z = Number(row.z), a = Number(row.width) / 2, b = Number(row.depth) / 2;
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([u, v]) => [x + u * c[0] - v * c[1], z + u * c[1] + v * c[0]]);
}

export function snapTargets(rows, bounds, exclude) {
  const corners = [], segments = [], midpoints = [];
  const midpoint = (a, b) => midpoints.push({point: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], label: 'Punto medio', kind: 'midpoint'});
  const rectangle = points => {
    points.forEach((point, i) => {
      const next = points[(i + 1) % points.length];
      corners.push({point, label: 'Esquina'});
      segments.push([point, next]);
      midpoint(point, next);
    });
  };
  const [left, back, right, front] = bounds;
  rectangle([[left, back], [right, back], [right, front], [left, front]]);
  for (const row of rows) {
    if (row === exclude) continue;
    if (rectType(row.type)) rectangle(cornersOf(row));
    if (row.type === 'paintStrokes') {
      const points = strokeCoordinates(row), closed = floorPaint.closed(points);
      points.forEach((point, i) => {
        const endpoint = !closed && (i === 0 || i === points.length - 1);
        if (endpoint || row.join !== 'round') corners.push({point, label: endpoint ? 'Extremo' : 'Esquina'});
        if (i > 0) midpoint(points[i - 1], point);
      });
      const line = floorPaint.centerline({...row, points});
      for (let i = 1; i < line.length; i++) segments.push([line[i - 1], line[i]]);
    }
  }
  return {corners, segments, midpoints};
}

const inside = ([x, z], [left, back, right, front]) => x >= left && x <= right && z >= back && z <= front;
const subtract = ([a, b], [x, z]) => [a - x, b - z];
const cross = ([a, b], [x, z]) => a * z - b * x;
const dot = ([a, b], [x, z]) => a * x + b * z;
const offset = ([x, z], [dx, dz], length) => [x + dx * length, z + dz * length];
export {basis, inside, subtract, cross, dot, offset};

function onSegment(point, [a, b], axis, start) {
  const side = subtract(b, a);
  let t = dot(subtract(point, a), side) / dot(side, side);
  if (axis) {
    const angle = cross(side, axis);
    if (Math.abs(angle) < 1e-9) return null;
    t = cross(subtract(start, a), axis) / angle;
  }
  if (t <= 0 || t >= 1) return null;
  const target = [a[0] + t * side[0], a[1] + t * side[1]];
  if (axis && dot(subtract(target, start), axis) < minimumSegment) return null;
  // Intersection coordinates use the constrained axis, including exact zeros.
  const length = axis && dot(subtract(target, start), axis);
  return axis ? [start[0] + length * axis[0], start[1] + length * axis[1]] : target;
}

export function guidePoint(raw, {start, step, bounds, targets, length}) {
  if (start && Number.isFinite(length) && distance(start, raw) >= 1e-6) {
    const endpoint = offset(start, basis(snapAngle(bearing(start, raw), step)), length);
    return inside(endpoint, bounds) ? {point: endpoint} : {point: null, outside: true};
  }
  const axis = start && step ? basis(snapAngle(bearing(start, raw), step)) : null;
  const acceptable = point => inside(point, bounds) && (!start || distance(start, point) >= minimumSegment) &&
    (!axis || Math.abs(cross(subtract(point, start), basis(snapAngle(bearing(start, point), step)))) < 1e-8);
  let corner, nearest = snapReach;
  for (const target of targets?.corners || []) {
    const gap = distance(raw, target.point);
    if (gap < nearest && acceptable(target.point)) { corner = target; nearest = gap; }
  }
  if (corner) return corner;
  let edge;
  nearest = snapReach * .7;
  for (const segment of targets?.segments || []) {
    const [a, b] = segment;
    if (raw[0] < Math.min(a[0], b[0]) - nearest || raw[0] > Math.max(a[0], b[0]) + nearest ||
        raw[1] < Math.min(a[1], b[1]) - nearest || raw[1] > Math.max(a[1], b[1]) + nearest) continue;
    const candidate = onSegment(raw, segment, axis, start);
    if (!candidate) continue;
    const gap = distance(raw, candidate);
    if (gap < nearest && acceptable(candidate)) { edge = candidate; nearest = gap; }
  }
  if (edge) return {point: edge, label: 'Borde'};
  if (!axis) return {point: raw};
  const [left, back, right, front] = bounds;
  const [x, z] = start, [dx, dz] = axis;
  const maxX = dx ? ((dx > 0 ? right : left) - x) / dx : Infinity;
  const maxZ = dz ? ((dz > 0 ? front : back) - z) / dz : Infinity;
  const projected = Math.max(0, Math.min(dot(subtract(raw, start), axis), maxX, maxZ));
  return {point: [x + dx * projected, z + dz * projected]};
}

export function snapTranslation(row, targets) {
  const anchors = row.type === 'paintStrokes' ? strokeCoordinates(row).filter((_, i, points) => i === 0 || i === points.length - 1) :
    rectType(row.type) ? cornersOf(row) : [[Number(row.x), Number(row.z)]];
  let nearest = snapReach, result;
  for (const anchor of anchors) for (const {point, label} of targets.corners) {
    const gap = distance(anchor, point);
    if (gap < nearest) { nearest = gap; result = {dx: point[0] - anchor[0], dz: point[1] - anchor[1], point, label}; }
  }
  return result;
}

function cardinalAxis(a, b) {
  if (distance(a, b) < minimumSegment) return -1;
  if (Math.abs(a[1] - b[1]) < 1e-8) return 0;
  return Math.abs(a[0] - b[0]) < 1e-8 ? 1 : -1;
}

export function squareCorner(points, index) {
  const closed = floorPaint.closed(points), count = points.length - Number(closed);
  const neighbor = offset => {
    const i = index + offset;
    return closed ? (i + count) % count : i >= 0 && i < count ? i : null;
  };
  const previous = neighbor(-1), next = neighbor(1);
  if (previous === null || next === null) return null;
  const incoming = cardinalAxis(points[previous], points[index]), outgoing = cardinalAxis(points[index], points[next]);
  if (incoming < 0 || outgoing < 0 || incoming === outgoing) return null;
  const before = neighbor(-2), after = neighbor(2);
  if ((before !== null && cardinalAxis(points[before], points[previous]) !== outgoing) ||
    (after !== null && cardinalAxis(points[next], points[after]) !== incoming)) return null;
  return {previous, next, incoming, outgoing, closed};
}

export function moveSquareCorner(points, index, corner, point, bounds) {
  const {previous, next, incoming, outgoing, closed} = corner;
  // Slide the adjacent vertices along their other legs as the elbow moves.
  const updated = points.slice();
  updated[index] = point;
  for (const [neighbor, axis] of [[previous, incoming], [next, outgoing]]) {
    const p = updated[neighbor] = points[neighbor].slice();
    p[1 - axis] = point[1 - axis];
  }
  if (closed) updated[updated.length - 1] = updated[0];
  if ([index, previous, next].some(i => !inside(updated[i], bounds)) ||
    updated.some((p, i) => i > 0 && distance(p, updated[i - 1]) < minimumSegment)) return null;
  return updated;
}

export function traceSegments(points) {
  return points.slice(1).map((end, index) => {
    const start = points[index];
    return {index, start, end, length: distance(start, end), angle: bearing(start, end)};
  });
}

export function segmentAt(points, point) {
  let best = Infinity, index = 0;
  for (const segment of traceSegments(points)) {
    const hit = onSegment(point, [segment.start, segment.end], null, null);
    const gap = hit ? distance(point, hit) : Math.min(distance(point, segment.start), distance(point, segment.end));
    if (gap < best) { index = segment.index; best = gap; }
  }
  return index;
}

function enclosingRectangle(points, tolerance) {
  const [a, b, c, d] = points;
  const axis = basis(bearing(a, b)), depthAxis = [-axis[1], axis[0]];
  const second = subtract(c, b), depth = dot(second, depthAxis);
  if (Math.abs(depth) < minimumSegment || Math.abs(dot(second, axis)) > tolerance) return null;
  const fourth = offset(a, depthAxis, depth);
  if (d && (Math.abs(cross(subtract(c, d), axis)) > tolerance || dot(subtract(c, d), axis) < minimumSegment)) return null;
  return [a, b, offset(b, depthAxis, depth), fourth, a];
}

export function isRectangularTrace(points) {
  if (points.length !== 5 || !floorPaint.closed(points)) return false;
  const rectangle = enclosingRectangle(points, 1e-7);
  return !!rectangle && distance(rectangle[3], points[3]) < 1e-7;
}

function validTrace(points, bounds, limit = floorPaint.limits.points) {
  return points.length <= limit && points.every((p, i) => inside(p, bounds) && (!i || distance(p, points[i - 1]) >= 1e-6));
}

export function closeTrace(points, step, bounds, limit) {
  if (points.length < 3) return null;
  const joinReach = Math.min(snapReach, distance(points[0], points[1]) / 4, distance(points.at(-2), points.at(-1)) / 4);
  const route = floorPaint.closed(points) || points.length > 3 && distance(points[0], points.at(-1)) <= joinReach ?
    points.slice(0, -1) : points;
  const first = route[0], last = route.at(-1), before = route.at(-2);
  const delta = subtract(first, last);
  if (!route.slice(2).some(point => Math.abs(cross(subtract(point, first), subtract(route[1], first))) > 1e-8)) return null;
  if (step === 90 && (route.length === 3 || route.length === 4)) {
    const rect = enclosingRectangle(route, .02);
    if (rect && validTrace(rect, bounds, limit)) return rect;
  }
  const direct = [...route, first];
  const axis = basis(snapAngle(bearing(last, first), step));
  if (!step || Math.abs(cross(delta, axis)) < 1e-8) return validTrace(direct, bounds, limit) ? direct : null;

  // Continue the closing heading all the way to the original start. A small
  // correction slides the last vertex along its existing leg.
  const tail = basis(bearing(before, last)), crossing = cross(tail, axis);
  if (Math.abs(crossing) > 1e-8) {
    const shift = cross(delta, axis) / crossing;
    const adjusted = offset(last, tail, shift), closing = [...route.slice(0, -1), adjusted, first];
    if (Math.abs(shift) <= snapReach && dot(subtract(adjusted, before), tail) >= minimumSegment &&
      distance(adjusted, first) >= minimumSegment && validTrace(closing, bounds, limit)) return closing;
  }

  // On longer paths the missing part may need two legs. Keep the authored
  // points and turn toward the start at the first available right angle.
  const normal = [-axis[1], axis[0]];
  for (const direction of [axis, normal]) {
    const corner = offset(last, direction, dot(delta, direction));
    const closing = [...route, corner, first];
    const stepVector = subtract(corner, last);
    if (Math.abs(cross(stepVector, tail)) < 1e-8 && dot(stepVector, tail) < 0) continue;
    if (validTrace(closing, bounds, limit)) return closing;
  }
  return null;
}

export function resizeTraceSegment(points, index, length, bounds) {
  const segment = traceSegments(points)[index];
  if (!segment || !Number.isFinite(length) || length < minimumSegment) return null;
  const heading = basis(segment.angle), move = length - segment.length;
  const loop = floorPaint.closed(points);
  if (!loop) {
    const next = points.map((point, i) => i > index ? offset(point, heading, move) : point);
    return validTrace(next, bounds) ? next : null;
  }
  const count = points.length - 1, end = (index + 1) % count;
  const next = points.slice();
  next[end] = offset(segment.start, heading, length);
  if (isRectangularTrace(points)) {
    const after = (end + 1) % count;
    next[after] = offset(points[after], heading, move);
  } else {
    const elbow = squareCorner(points, end);
    if (elbow) return moveSquareCorner(points, end, elbow, next[end], bounds);
  }
  next[count] = next[0];
  return validTrace(next, bounds) ? next : null;
}

export function equalizeRectangle(points, index, bounds) {
  return isRectangularTrace(points) ? resizeTraceSegment(points, (index + 1) % 4, distance(points[index], points[index + 1]), bounds) : null;
}

export function openEnds(row) {
  if (row.type !== 'paintStrokes') return [];
  const points = strokeCoordinates(row);
  if (floorPaint.closed(points)) return [];
  return [0, points.length - 1].map(index => ({row, points, index, position: points[index]}));
}

export function samePaint(a, b) {
  return a.color === b.color && a.style === b.style && Math.abs(a.width - b.width) < 1e-8 &&
    a.join === b.join && (a.join !== 'round' || a.radius === b.radius);
}

export function connectTrace(from, to, step, bounds, limit) {
  const end = from.at(-1), start = to[0], delta = subtract(start, end);
  const gap = distance(end, start);
  const before = from.at(-2), after = to[1];
  if (gap < 1e-8) {
    const joined = from.concat(to.slice(1));
    return validTrace(joined, bounds, limit) ? joined : null;
  }
  const left = before && basis(bearing(before, end));
  const right = basis(bearing(start, after));
  if (gap <= snapReach && left) {
    const crossing = cross(left, right);
    // Nearby ends share one vertex when their existing headings intersect.
    const joint = Math.abs(crossing) > 1e-8 ? offset(end, left, cross(delta, right) / crossing) :
      Math.abs(cross(delta, left)) < 1e-8 ? end : null;
    if (joint && distance(joint, end) <= snapReach && distance(joint, start) <= snapReach &&
      dot(subtract(joint, before), left) >= minimumSegment && dot(subtract(after, joint), right) >= minimumSegment) {
      const joined = [...from.slice(0, -1), joint, ...to.slice(1)];
      if (validTrace(joined, bounds, limit)) return joined;
    }
  }
  const axis = basis(snapAngle(bearing(end, start), step));
  if (!step || Math.abs(cross(delta, axis)) < 1e-8) {
    const joined = from.concat(to);
    return validTrace(joined, bounds, limit) ? joined : null;
  }
  const perpendicular = [-axis[1], axis[0]];
  for (const direction of [axis, perpendicular]) {
    const corner = offset(end, direction, dot(delta, direction));
    const first = subtract(corner, end), last = subtract(start, corner);
    if (left && Math.abs(cross(first, left)) < 1e-8 && dot(first, left) < 0 ||
      Math.abs(cross(last, right)) < 1e-8 && dot(last, right) < 0) continue;
    const joined = [...from, corner, ...to];
    if (validTrace(joined, bounds, limit)) return joined;
  }
  return null;
}

export function joinAtEnd(row, others, reach, matchFinish = false) {
  const points = strokeCoordinates(row);
  if (floorPaint.closed(points)) return null;
  let join, nearest = reach;
  for (const other of others) {
    if (other === row || other.type !== 'paintStrokes' || (matchFinish ? !samePaint(row, other) :
      row.color !== other.color || row.style !== other.style || Math.abs(row.width - other.width) > 1e-8)) continue;
    const ends = strokeCoordinates(other);
    if (floorPaint.closed(ends) || points.length + ends.length - 1 > floorPaint.limits.points) continue;
    for (const prepend of [false, true]) for (const reverse of [false, true]) {
      const path = reverse ? ends.slice().reverse() : ends;
      const fixed = prepend ? points[0] : points.at(-1);
      const gap = distance(fixed, prepend ? path.at(-1) : path[0]);
      if (gap >= nearest || distance(fixed, prepend ? path.at(-2) : path[1]) < minimumSegment) continue;
      nearest = gap;
      const merged = prepend ? path.slice(0, -1).concat(points) : points.concat(path.slice(1));
      join = {other, row: paintedMark({...row, points: merged})};
    }
  }
  return join;
}
