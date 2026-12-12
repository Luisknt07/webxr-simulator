import floorPaint from '../../../../modules/logistica-industrial/functions/presentacion/schema/floorPaint.cjs';
import safetySigns from '../../../render-three/src/SafetySigns.cjs';

const PADDING = 36;
const DRAW_ORDER = {rectangle: 0, stroke: 1, arrow: 2, text: 3};
const signArtwork = new Map();

export function strokeCoordinates({points, x, z, angle}) {
  const yaw = angle * Math.PI / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  return points.map(([dx, dz]) => [Number(x) + dx * c + dz * s, Number(z) - dx * s + dz * c]);
}

function visibleMark(row, type, index) {
  const [x, z, width, depth, angle] = [row.x, row.z, row.width, row.depth, row.angle].map(Number);
  if (![x, z, width, depth, angle].every(Number.isFinite) || Math.abs(x) > 10000 || Math.abs(z) > 10000 || width <= 0 || width > 500) return null;
  const rotation = -angle * Math.PI / 180;
  if (type.shape === 'stroke') {
    const points = strokeCoordinates(row), centerline = floorPaint.centerline({...row, points}), half = width / 2;
    const xs = points.map(point => point[0]), zs = points.map(point => point[1]);
    return {row, type, index, width, depth: 0, points, centerline, extent: [Math.min(...xs) - half, Math.min(...zs) - half, Math.max(...xs) + half, Math.max(...zs) + half]};
  }
  if (depth <= 0 || depth > 500) return null;
  const c = Math.abs(Math.cos(rotation)), s = Math.abs(Math.sin(rotation));
  const halfX = (width * c + depth * s) / 2, halfZ = (width * s + depth * c) / 2;
  return {row, type, index, x, z, width, depth, rotation, extent: [x - halfX, z - halfZ, x + halfX, z + halfZ]};
}

function drawStroke(drawing, mark, project, scale, selected) {
  const line = (points, color, width) => {
    drawing.strokeStyle = color;
    drawing.lineWidth = width;
    drawing.beginPath();
    points.forEach(([x, z], index) => {
      const [left, top] = project(x, z);
      if (index) drawing.lineTo(left, top); else drawing.moveTo(left, top);
    });
    if (floorPaint.closed(points)) drawing.closePath();
    drawing.stroke();
  };
  const width = Math.max(1, mark.width * scale);
  drawing.save();
  drawing.lineCap = 'butt';
  drawing.lineJoin = 'miter';
  drawing.miterLimit = 4;
  const paths = floorPaint.paths({...mark.row, points: mark.points});
  if (selected) for (const path of paths) line(path.points, '#b4f4e5', width + 5);
  for (const path of paths) line(path.points, path.color, width);
  drawing.restore();
}

function drawMark(drawing, mark, project, scale, selected) {
  if (mark.points) { drawStroke(drawing, mark, project, scale, selected); return; }
  const {row, type, x, z, width, depth, rotation} = mark;
  const [left, top] = project(x, z);
  const w = width * scale, h = depth * scale;
  drawing.save();
  drawing.translate(left, top);
  drawing.rotate(rotation);
  drawing.fillStyle = type.color;
  drawing.strokeStyle = type.color;
  drawing.lineWidth = 1.5;
  if (type.shape === 'rectangle') {
    drawing.fillStyle = type.color + '28';
    drawing.fillRect(-w / 2, -h / 2, w, h);
    drawing.strokeRect(-w / 2, -h / 2, w, h);
    if (row.type === 'zones') {
      drawing.strokeStyle = '#1b2530';
      drawing.setLineDash([4, 4]);
      drawing.strokeRect(-w / 2, -h / 2, w, h);
      drawing.setLineDash([]);
    }
    if (row.type === 'vehicleStops') {
      drawing.fillStyle = type.color; drawing.fillRect(-w / 2, -h / 2, w, h);
    } else if (row.type === 'crossings') {
      drawing.fillStyle = type.color;
      const count = Math.max(3, Math.floor(width / .5));
      for (let i = 0; i < count; i++) {
        const stripe = Math.min(.28 * scale, w / count * .58);
        drawing.fillRect((i + .5) * w / count - w / 2 - stripe / 2, -h / 2, stripe, h);
      }
    } else if (row.type === 'bays' && h > 9) {
      drawing.beginPath();
      for (const side of [-1, 1]) { drawing.moveTo(side * w / 4, -h / 2 + 2); drawing.lineTo(side * w / 4, h / 2 - 2); }
      drawing.stroke();
    }
  } else if (type.shape === 'arrow') {
    drawing.fillRect(-w * .12, -h * .08, w * .24, h * .52);
    drawing.beginPath();
    drawing.moveTo(0, -h / 2);
    drawing.lineTo(w / 2, -h * .07);
    drawing.lineTo(-w / 2, -h * .07);
    drawing.fill();
  } else if (row.type === 'signs') {
    const boxWidth = Math.max(w, 25), boxHeight = Math.max(h, 12);
    const key = row.kind + '\u0000' + row.text;
    if (!signArtwork.has(key)) {
      if (signArtwork.size >= 160) signArtwork.clear();
      signArtwork.set(key, safetySigns.artwork(row.text, row.kind));
    }
    drawing.save();
    drawing.translate(-boxWidth / 2, -boxHeight / 2);
    safetySigns.paint(drawing, boxWidth, boxHeight, row.text, row.kind, {clear: false, design: signArtwork.get(key)});
    drawing.restore();
  } else {
    const boxWidth = Math.max(w, 11), boxHeight = Math.max(h, 8);
    drawing.fillStyle = '#172632';
    drawing.fillRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    drawing.strokeRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    drawing.fillStyle = type.color;
    drawing.font = '650 ' + Math.max(9, Math.min(17, h * .65)) + 'px system-ui';
    drawing.textAlign = 'center';
    drawing.textBaseline = 'middle';
    if (boxWidth >= 22) drawing.fillText(row.text, 0, 0, boxWidth - 4);
  }
  if (selected) {
    const outlineWidth = Math.max(w, 12) + 6, outlineDepth = Math.max(h, 10) + 6;
    drawing.strokeStyle = '#b4f4e5';
    drawing.lineWidth = 3;
    drawing.strokeRect(-outlineWidth / 2, -outlineDepth / 2, outlineWidth, outlineDepth);
  }
  drawing.restore();
}

function frameFor(width, height, bounds, marks) {
  let [minX, minZ, maxX, maxZ] = bounds;
  for (const {extent} of marks) {
    minX = Math.min(minX, extent[0]); minZ = Math.min(minZ, extent[1]);
    maxX = Math.max(maxX, extent[2]); maxZ = Math.max(maxZ, extent[3]);
  }
  const scale = Math.min(Math.max(1, width - 2 * PADDING) / (maxX - minX), Math.max(1, height - 2 * PADDING) / (maxZ - minZ));
  return {scale, originX: (width - (minX + maxX) * scale) / 2, originZ: (height - (minZ + maxZ) * scale) / 2};
}

function hits(mark, pointX, pointZ, scale) {
  const tolerance = 5 / scale;
  if (mark.points) {
    const limit = (mark.width / 2 + tolerance) ** 2;
    return mark.centerline.slice(1).some(([x, z], i) => {
      const [a, b] = mark.centerline[i], dx = x - a, dz = z - b;
      const t = Math.max(0, Math.min(1, ((pointX - a) * dx + (pointZ - b) * dz) / (dx * dx + dz * dz)));
      return (pointX - a - t * dx) ** 2 + (pointZ - b - t * dz) ** 2 <= limit;
    });
  }
  const dx = pointX - mark.x, dz = pointZ - mark.z;
  const c = Math.cos(mark.rotation), s = Math.sin(mark.rotation);
  const [minWidth, minDepth] = mark.row.type === 'signs' ? [25, 12] : mark.type.shape === 'text' ? [11, 8] : [0, 0];
  const halfWidth = Math.max(mark.width, minWidth / scale) / 2, halfDepth = Math.max(mark.depth, minDepth / scale) / 2;
  return Math.abs(dx * c + dz * s) <= halfWidth + tolerance && Math.abs(-dx * s + dz * c) <= halfDepth + tolerance;
}

function mapGrid(drawing, bounds, project, frame) {
  const step = [ .25, .5, 1, 2, 5, 10, 20, 50, 100].find(value => value * frame.scale >= 24) || 100;
  const [left, back, right, front] = bounds;
  drawing.strokeStyle = '#83abba26';
  drawing.lineWidth = 1;
  drawing.beginPath();
  for (let x = Math.ceil(left / step) * step; x < right; x += step) {
    drawing.moveTo(...project(x, back)); drawing.lineTo(...project(x, front));
  }
  for (let z = Math.ceil(back / step) * step; z < front; z += step) {
    drawing.moveTo(...project(left, z)); drawing.lineTo(...project(right, z));
  }
  drawing.stroke();
}

function drawReference(drawing, project, prediction) {
  if (!prediction?.point) return;
  const {start, point, hint} = prediction;
  const color = hint?.kind === 'axis-z' ? '#ffc975' : hint?.kind === 'relation' ? '#d1c2ff' : '#74e6ce';
  const [x, z] = project(...point);
  drawing.save();
  drawing.strokeStyle = color; drawing.fillStyle = color; drawing.lineWidth = 1.5;
  drawing.setLineDash([6, 4]);
  for (const line of [start && [start, point], hint?.reference]) {
    if (!line) continue;
    drawing.beginPath(); drawing.moveTo(...project(...line[0])); drawing.lineTo(...project(...line[1])); drawing.stroke();
  }
  drawing.setLineDash([]);
  drawing.beginPath(); drawing.arc(x, z, 4, 0, Math.PI * 2); drawing.fill();
  drawing.restore();
}

export function drawFloorPlanMap(canvas, bounds, rows, types, selected, options = {}) {
  const drawing = canvas.getContext('2d');
  const width = options.width || canvas.width, height = options.height || canvas.height, ratio = options.ratio || 1;
  const marks = rows.map((row, index) => visibleMark(row, types[row.type], index)).filter(Boolean);
  marks.sort((a, b) => DRAW_ORDER[a.type.shape] - DRAW_ORDER[b.type.shape] || b.width * b.depth - a.width * a.depth);
  const active = marks.find(mark => mark.row === selected);
  const fit = frameFor(width, height, bounds, marks);
  const frame = options.frame || fit;
  const {scale, originX, originZ} = frame;
  const project = (x, z) => [originX + x * scale, originZ + z * scale];
  const coordinates = (x, y) => [(x - originX) / scale, (y - originZ) / scale];
  if (drawing) {
    drawing.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawing.fillStyle = '#101d25';
    drawing.fillRect(0, 0, width, height);
    const [x, z] = project(bounds[0], bounds[1]);
    drawing.fillStyle = '#192f3c';
    drawing.strokeStyle = '#668290';
    drawing.lineWidth = 1;
    drawing.fillRect(x, z, (bounds[2] - bounds[0]) * scale, (bounds[3] - bounds[1]) * scale);
    if (options.grid) mapGrid(drawing, bounds, project, frame);
    const footprintNames = [];
    for (const {bounds: [a,b,c,d], role, name} of options.footprints || []) {
      const [left, top] = project(a, b), [right, bottom] = project(c, d);
      const wall = role === 'walls';
      drawing.fillStyle = wall ? '#45616c' : role === 'dock' ? '#5b506b' : '#314959';
      drawing.strokeStyle = wall ? '#77909b' : '#6b8998';
      drawing.fillRect(left, top, right - left, bottom - top);
      drawing.strokeRect(left, top, right - left, bottom - top);
      if (!wall && right - left > 64 && bottom - top > 20 && right > 0 && bottom > 0 && left < width && top < height) {
        footprintNames.push({x: (left + right) / 2, y: (top + bottom) / 2, width: right - left - 8, name});
      }
    }
    const named = [];
    drawing.font = '550 11px system-ui';
    drawing.textAlign = 'center'; drawing.textBaseline = 'middle'; drawing.fillStyle = '#b5ccd7';
    for (const {x, y, width, name} of footprintNames) {
      let label = name;
      if (drawing.measureText(label).width > width) {
        while (label && drawing.measureText(label + '…').width > width) label = label.slice(0, -1);
        label = label.trimEnd() + '…';
      }
      const radius = drawing.measureText(label).width / 2 + 3;
      if (named.some(other => Math.abs(other.y - y) < 14 && Math.abs(other.x - x) < other.radius + radius)) continue;
      drawing.fillText(label, x, y);
      named.push({x, y, radius});
    }
    drawing.strokeStyle = '#8da8b4';
    drawing.strokeRect(x, z, (bounds[2] - bounds[0]) * scale, (bounds[3] - bounds[1]) * scale);
    for (const mark of marks) if (mark.row !== selected) drawMark(drawing, mark, project, scale, false);
    if (active) drawMark(drawing, active, project, scale, true);
    const preview = options.preview && visibleMark(options.preview, types[options.preview.type], -1);
    if (preview) {
      drawing.save();
      drawing.globalAlpha = options.painting ? 1 : .65;
      drawMark(drawing, preview, project, scale, false);
      drawing.restore();
    }
    drawReference(drawing, project, options.prediction);
    const vertices = options.vertices || [];
    for (let i = 0; i < vertices.length; i++) {
      const [a,b] = project(...vertices[i]);
      drawing.fillStyle = i ? '#4bc1ad' : '#ebcb84';
      drawing.strokeStyle = '#ecf8f5';
      drawing.lineWidth = 1.5;
      drawing.beginPath(); drawing.arc(a, b, 4.5, 0, Math.PI * 2); drawing.fill(); drawing.stroke();
    }
    const rulerPower = 10 ** Math.floor(Math.log10(45 / scale));
    const unit = [1, 2, 5, 10].map(value => value * rulerPower).find(value => value * scale >= 45) || 10 * rulerPower;
    const ruler = unit * scale;
    drawing.fillStyle = '#bbd4dc'; drawing.strokeStyle = '#bbd4dc';
    drawing.font = '600 11px system-ui'; drawing.textAlign = 'left'; drawing.textBaseline = 'alphabetic';
    drawing.fillText('N ↑', 13, 22); drawing.fillText(Number(unit.toPrecision(2)).toLocaleString('es') + ' m', 13, height - 21);
    drawing.beginPath(); drawing.moveTo(13, height - 9); drawing.lineTo(13, height - 14);
    drawing.lineTo(13 + ruler, height - 14); drawing.lineTo(13 + ruler, height - 9); drawing.stroke();
  }
  return {
    frame, fit, project, coordinates,
    pick(x, y) {
      const [pointX, pointZ] = coordinates(x, y);
      if (active && active.type.shape !== 'rectangle' && hits(active, pointX, pointZ, scale)) return active.index;
      for (let i = marks.length - 1; i >= 0; i--) {
        if (hits(marks[i], pointX, pointZ, scale)) return marks[i].index;
      }
      return -1;
    }
  };
}
