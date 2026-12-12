import * as THREE from 'three';
import floorPaint from '../../../../modules/logistica-industrial/functions/presentacion/schema/floorPaint.cjs';
import {strokeCoordinates} from './FloorPlanMap.js';
import {markAngle, openEnds, traceSegments, wrapAngle} from './FloorSignagePrecision.js';

const degrees = new Intl.NumberFormat('es', {maximumFractionDigits: 2});
const meters = new Intl.NumberFormat('es', {minimumFractionDigits: 2, maximumFractionDigits: 3});
export const angleLabel = angle => degrees.format(wrapAngle(Math.round(angle * 100) / 100)) + '°';
export const meterLabel = length => meters.format(length) + ' m';

export default class FloorSignageGuides {
  constructor(editor) {
    this.editor = editor;
    this.worldPoint = new THREE.Vector3();
    this.root = document.createElement('div');
    this.root.className = 'ed-signage-guides';
    this.root.setAttribute('aria-hidden', 'true');
    this.measurement = document.createElement('div');
    this.measurement.className = 'ed-signage-measurement';
    this.measurement.hidden = true;
    this.handles = document.createElement('div');
    this.handles.className = 'ed-signage-handles';
    this.dimensions = document.createElement('div');
    this.dimensions.className = 'ed-signage-dimensions';
    this.connections = document.createElement('div');
    this.connections.className = 'ed-signage-connections';
    this.inferenceLayer = document.createElement('div');
    this.inferenceLayer.className = 'ed-signage-inference';
    this.inferenceLayer.hidden = true;
    this.ray = this.inferenceElement('ed-signage-inference-ray');
    this.referenceRay = this.inferenceElement('ed-signage-inference-ray ed-signage-reference-ray');
    this.inferencePoint = this.inferenceElement('ed-signage-inference-point');
    this.inferenceText = this.inferenceElement('ed-signage-inference-text');
    this.root.append(this.measurement, this.inferenceLayer, this.dimensions, this.connections, this.handles);
    editor.viewport.appendChild(this.root);
    this.points = [];
    this.labels = [];
    this.ends = [];
  }

  measure(angle, length, label, corner) {
    const message = [
      Number.isFinite(angle) ? angleLabel(angle) : '',
      Number.isFinite(length) ? meterLabel(length) : '',
      Number.isFinite(corner) ? 'Esquina ' + angleLabel(corner) : '',
      label ? 'Encaje · ' + label.toLowerCase() : ''
    ].filter(Boolean).join(' · ');
    this.notice(message);
  }

  notice(message) {
    if (this.measurement.textContent !== message) this.measurement.textContent = message;
    this.measurement.hidden = !message;
  }

  inferenceElement(className) {
    const element = document.createElement('span');
    element.className = className;
    this.inferenceLayer.appendChild(element);
    return element;
  }

  predict(model, start, target) {
    const hint = target?.hint;
    this.inference = target?.point && hint && (hint.label || start) ? {model, start, point: target.point, hint} : null;
    this.inferenceLayer.hidden = !this.inference;
    if (!this.inference) return;
    this.inferenceLayer.dataset.kind = hint.kind;
    this.inferenceLayer.classList.toggle('locked', Boolean(hint.locked));
    const text = hint.label + (hint.locked ? ' · fijada' : '');
    if (this.inferenceText.textContent !== text) this.inferenceText.textContent = text;
  }

  measureTrace(model, points, selected, drawing) {
    const startMarker = drawing && this.trace === model && this.start;
    this.trace = model;
    this.labels = [];
    this.start = null;
    this.dimensions.replaceChildren();
    if (!points?.length) return;
    const label = (position, text, kind) => {
      const element = document.createElement('span');
      element.className = kind;
      element.textContent = text;
      element.hidden = true;
      this.dimensions.appendChild(element);
      const marker = {position, element, height: .06};
      this.labels.push(marker);
      return marker;
    };
    const segments = traceSegments(points);
    for (const {start, end, length, index} of segments) {
      if (segments.length > 8 && index !== selected) continue;
      label([(start[0] + end[0]) / 2, (start[1] + end[1]) / 2], meterLabel(length),
        index === selected ? 'ed-signage-dimension active' : 'ed-signage-dimension');
    }
    if (drawing) {
      points.forEach((point, index) => {
        if (index > 0 && (points.length <= 24 || index === points.length - 1)) {
          label(point, '', 'ed-signage-path-vertex' + (index === points.length - 1 ? ' active' : ''));
        }
      });
    }
    if (startMarker) {
      this.start = startMarker;
      this.labels.push(startMarker);
      this.dimensions.appendChild(startMarker.element);
    } else if (drawing) this.start = label(points[0], 'Inicio', 'ed-signage-start-point');
  }

  nearStart(event) {
    const start = this.start;
    return start && !start.element.hidden && Math.hypot(start.x - event.clientX, start.y - event.clientY) <= 20;
  }

  setConnections(model, source) {
    if (this.connectionModel === model && this.connectionSource === source) return;
    this.connectionModel = model;
    this.connectionSource = source;
    this.activeEnd = null;
    this.connections.replaceChildren();
    const rows = model?.rows.filter(row => row !== source) || [];
    this.ends = rows.flatMap(openEnds).map(end => {
      const element = document.createElement('span');
      element.className = 'ed-signage-connection';
      element.hidden = true;
      this.connections.appendChild(element);
      return {...end, element, height: .06};
    });
  }

  connectionAt(event) {
    if (this.connections.hidden) return null;
    let match, nearest = 16;
    for (const end of this.ends) {
      if (end.element.hidden) continue;
      const gap = Math.hypot(end.x - event.clientX, end.y - event.clientY);
      if (gap < nearest) { match = end; nearest = gap; }
    }
    return match;
  }

  highlightConnection(end) {
    if (this.activeEnd === end) return;
    this.activeEnd?.element.classList.remove('active');
    this.activeEnd = end;
    end?.element.classList.add('active');
  }

  select(selection) {
    this.selection = selection;
    this.handles.replaceChildren();
    this.points = [];
    if (!selection || selection.row.type === 'signs' && selection.row.surface === 1) return;
    const {row, model} = selection, height = row.type === 'signs' ? row.height + .015 : .045;
    const point = (position, kind, index, endpoint) => {
      const element = document.createElement('span');
      element.dataset.signageHandle = kind;
      element.hidden = true;
      if (kind === 'rotation') element.textContent = '⟳';
      else {
        element.dataset.signageVertex = index;
        element.classList.toggle('ed-signage-endpoint', endpoint);
      }
      this.handles.appendChild(element);
      this.points.push({position, kind, index, element, height});
    };
    if (row.type === 'paintStrokes') {
      const points = strokeCoordinates(row), end = points.length - 1, loop = floorPaint.closed(points);
      points.forEach((position, i) => {
        if (i === end && loop) return;
        point(position, 'vertex', i, !loop && (i === 0 || i === end));
      });
      this.selectEnd(selection.endpoint);
    }
    const angle = (markAngle(row) + 90) * Math.PI / 180;
    const size = .55 + Math.min(1.25, Number(row.width) / 2);
    const dx = Math.cos(angle) * size, dz = -Math.sin(angle) * size;
    const [left, back, right, front] = model.base.bounds;
    const position = [row.x + dx, row.z + dz];
    const fits = position[0] >= left && position[0] <= right && position[1] >= back && position[1] <= front;
    point(fits ? position : [row.x - dx, row.z - dz], 'rotation');
  }

  selectEnd(index) {
    for (const marker of this.points) {
      if (marker.kind === 'vertex') marker.element.classList.toggle('active', marker.index === index);
    }
  }

  update(visible, drawing, linking) {
    this.handles.hidden = !visible || !this.points.length;
    this.dimensions.hidden = (!visible && !drawing) || !this.labels.length;
    this.connections.hidden = !linking || !this.ends.length;
    if (this.handles.hidden && this.dimensions.hidden && this.connections.hidden && !this.inference) return;
    const {camera, viewport, ctx} = this.editor;
    const canvas = ctx.renderer.domElement.getBoundingClientRect(), frame = viewport.getBoundingClientRect();
    const left = frame.left + viewport.clientLeft, top = frame.top + viewport.clientTop;
    const project = (model, [x, z], height) => {
      const p = this.worldPoint.set(x, model.base.floorY + height, z).applyMatrix4(model.frame.matrixWorld).project(camera);
      return {x: canvas.left + (p.x + 1) * canvas.width / 2, y: canvas.top + (1 - p.y) * canvas.height / 2,
        depth: Math.abs(p.z) <= 1, visible: Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1 && Math.abs(p.z) <= 1};
    };
    const position = (model, markers) => {
      model.frame.updateWorldMatrix(true, false);
      for (const marker of markers) {
        const p = project(model, marker.position, marker.height);
        marker.element.hidden = !p.visible;
        if (marker.element.hidden) continue;
        marker.x = p.x;
        marker.y = p.y;
        this.place(marker.element, p.x - left, p.y - top);
      }
    };
    if (this.inference) this.drawInference(project, frame, left, top);
    if (!this.handles.hidden) position(this.selection.model, this.points);
    if (!this.dimensions.hidden) position(this.trace, this.labels);
    if (!this.connections.hidden) position(this.connectionModel, this.ends);
  }

  place(element, x, y) {
    element.style.left = x + 'px';
    element.style.top = y + 'px';
  }

  drawInference(project, frame, left, top) {
    const {model, start, point, hint} = this.inference;
    model.frame.updateWorldMatrix(true, false);
    const height = .022;
    const end = project(model, point, height);
    const line = (element, a, b) => {
      element.hidden = !a?.depth || !b?.depth;
      if (element.hidden) return;
      const dx = b.x - a.x, dy = b.y - a.y;
      this.place(element, a.x - left, a.y - top);
      element.style.width = Math.hypot(dx, dy) + 'px';
      element.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
    };
    line(this.ray, start && project(model, start, height), end);
    const ref = hint.reference;
    line(this.referenceRay, ref && project(model, ref[0], height), ref && project(model, ref[1], height));
    this.inferencePoint.hidden = !end.visible;
    this.inferenceText.hidden = !end.visible;
    if (!end.visible) return;
    const x = end.x - left, y = end.y - top;
    this.place(this.inferencePoint, x, y);
    const onLeft = x > frame.width - 175;
    this.inferenceText.classList.toggle('on-left', onLeft);
    this.place(this.inferenceText, x + (onLeft ? -12 : 12), Math.max(6, Math.min(y - 28, frame.height - 30)));
  }

  pick(event) {
    if (this.handles.hidden) return null;
    let hit, best = Infinity;
    for (const handle of this.points) {
      if (handle.element.hidden) continue;
      const gap = Math.hypot(handle.x - event.clientX, handle.y - event.clientY);
      if (gap < best && gap <= (handle.kind === 'rotation' ? 15 : 10)) { hit = handle; best = gap; }
    }
    return hit;
  }

  dispose() { this.root.remove(); }
}
