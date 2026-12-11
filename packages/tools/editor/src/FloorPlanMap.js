const PADDING = 25;

function visibleMark(row, type, index) {
  const [x, z, width, depth, angle] = [row.x, row.z, row.width, row.depth, row.angle].map(Number);
  if (![x, z, width, depth, angle].every(Number.isFinite) || Math.abs(x) > 10000 || Math.abs(z) > 10000 ||
      width <= 0 || depth <= 0 || width > 500 || depth > 500) return null;
  return {row, type, index, x, z, width, depth, rotation: -angle * Math.PI / 180};
}

function drawMark(drawing, mark, project, scale, selected) {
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
  } else if (type.shape === 'arrow') {
    drawing.fillRect(-w * .12, -h * .08, w * .24, h * .52);
    drawing.beginPath();
    drawing.moveTo(0, -h / 2);
    drawing.lineTo(w / 2, -h * .07);
    drawing.lineTo(-w / 2, -h * .07);
    drawing.fill();
  } else {
    const boxWidth = Math.max(w, 11), boxHeight = Math.max(h, 8);
    drawing.fillStyle = '#172632';
    drawing.fillRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    drawing.strokeRect(-boxWidth / 2, -boxHeight / 2, boxWidth, boxHeight);
    drawing.fillStyle = type.color;
    drawing.font = '600 11px system-ui';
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

export function drawFloorPlanMap(canvas, bounds, rows, types, selected) {
  const drawing = canvas.getContext('2d');
  const marks = rows.map((row, index) => visibleMark(row, types[row.type], index)).filter(Boolean);
  // Paint large areas underneath point markings. Pick in the reverse order.
  marks.sort((a, b) => b.width * b.depth - a.width * a.depth);
  let [minX, minZ, maxX, maxZ] = bounds;
  for (const {x, z, width, depth, rotation} of marks) {
    const c = Math.abs(Math.cos(rotation)), s = Math.abs(Math.sin(rotation));
    const halfX = (width * c + depth * s) / 2, halfZ = (width * s + depth * c) / 2;
    minX = Math.min(minX, x - halfX); minZ = Math.min(minZ, z - halfZ);
    maxX = Math.max(maxX, x + halfX); maxZ = Math.max(maxZ, z + halfZ);
  }
  const scale = Math.min((canvas.width - 2 * PADDING) / (maxX - minX), (canvas.height - 2 * PADDING) / (maxZ - minZ));
  const originX = (canvas.width - (minX + maxX) * scale) / 2;
  const originZ = (canvas.height - (minZ + maxZ) * scale) / 2;
  const project = (x, z) => [originX + x * scale, originZ + z * scale];
  if (drawing) {
    drawing.fillStyle = '#101f27';
    drawing.fillRect(0, 0, canvas.width, canvas.height);
    const [x, z] = project(bounds[0], bounds[1]);
    drawing.fillStyle = '#192f3c';
    drawing.strokeStyle = '#668290';
    drawing.lineWidth = 1;
    drawing.fillRect(x, z, (bounds[2] - bounds[0]) * scale, (bounds[3] - bounds[1]) * scale);
    drawing.strokeRect(x, z, (bounds[2] - bounds[0]) * scale, (bounds[3] - bounds[1]) * scale);
    for (const mark of marks) if (mark.row !== selected) drawMark(drawing, mark, project, scale, false);
    const active = marks.find(mark => mark.row === selected);
    if (active) drawMark(drawing, active, project, scale, true);
  }
  return {
    coordinates: (x, y) => [(x - originX) / scale, (y - originZ) / scale],
    pick(x, y) {
      const pointX = (x - originX) / scale, pointZ = (y - originZ) / scale;
      for (let i = marks.length - 1; i >= 0; i--) {
        const mark = marks[i], dx = pointX - mark.x, dz = pointZ - mark.z;
        const c = Math.cos(mark.rotation), s = Math.sin(mark.rotation), tolerance = 5 / scale;
        if (Math.abs(dx * c + dz * s) <= mark.width / 2 + tolerance &&
            Math.abs(-dx * s + dz * c) <= mark.depth / 2 + tolerance) return mark.index;
      }
      return -1;
    }
  };
}
