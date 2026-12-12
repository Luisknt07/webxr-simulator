import * as THREE from 'three';
import floorSchema from '../../../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor.js';
import {facilityLayoutSession} from '../../../../modules/logistica-industrial/runtime/FacilityLayout.js';
import {drawFloorPlanMap, strokeCoordinates} from './FloorPlanMap.js';
import {TYPES, STAMP_TYPES, TOOLS, rectType, textType, stamp, paintedMark, rotateMark, addPaintPoint, round} from './FloorMarkings.js';
import {automaticDirection, closingDirection, inferFloorPoint} from './FloorSignageInference.js';
import {angleStep, closeTrace, connectTrace, markAngle, moveSquareCorner, openEnds, resizeTraceSegment, snapTargets, squareCorner, traceSegments, withMarkAngle} from './FloorSignagePrecision.js';
import FloorSignLibrary, {addSignOptions, presetText} from './FloorSignLibrary.js';

const clone = value => JSON.parse(JSON.stringify(value));
const degrees = angle => Math.round(angle * 180 / Math.PI * 1000) / 1000;
const pointDistance = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const metreFormat = new Intl.NumberFormat('es', {maximumFractionDigits: 3});
const metres = value => metreFormat.format(value);

/** A bounded, serializable floor plan, with one shared text atlas. */
export default class FloorPlanEditor {
  constructor(editor) { this.editor = editor; }
  rows(plan) {
    const names = floorSchema.LABELS.concat(plan.texts || []), rows = [];
    for (const [type, {shape}] of Object.entries(TYPES)) {
      for (const entry of plan[type] || []) {
        if (shape === 'stroke') rows.push(paintedMark(entry));
        else if (shape === 'rectangle') {
          const [left, back, right, front, angle = 0] = entry;
          const [width, depth] = angle % 180 ? [front - back, right - left] : [right - left, front - back];
          rows.push({type, x: (left + right) / 2, z: (back + front) / 2, width, depth, angle, text: ''});
        } else {
          const [x, z, yaw, sizeOrKind, depthOrLabel, labelOrHeight, surface] = entry;
          const label = type === 'labels', sign = type === 'signs';
          rows.push({type, x, z, yaw, angle: degrees(yaw), width: label ? sizeOrKind : sign ? 1.3 : .68,
            depth: label ? depthOrLabel : sign ? .56 : 1.18, kind: sign ? sizeOrKind : 1,
            height: sign ? labelOrHeight ?? .026 : 0, surface: sign ? surface ?? 0 : 0,
            text: label ? names[labelOrHeight] : sign ? names[depthOrLabel] : ''});
        }
      }
    }
    return rows;
  }
  descriptor(base, rows) {
    const value = {type:'industrialFloor', version:1, bounds:base.bounds.map(Number), floorY:Number(base.floorY)}, texts = [];
    for (const type of Object.keys(TYPES)) value[type] = [];
    rows.forEach(row => {
      if (!Object.hasOwn(TYPES, row.type)) throw new Error('Tipo de señalización desconocido.');
      const x = Number(row.x), z = Number(row.z), width = Number(row.width), depth = Number(row.depth);
      const angle = Number(row.angle) === degrees(row.yaw) ? row.yaw : Number(row.angle) * Math.PI / 180;
      if (row.type === 'paintStrokes') value.paintStrokes.push({style: row.style, color: row.color, width, points: strokeCoordinates(row), join: row.join, radius: row.radius});
      else if (rectType(row.type)) {
        const rotation = ((Number(row.angle || 0) % 360) + 360) % 360;
        const [w, d] = rotation % 180 ? [depth, width] : [width, depth];
        const footprint = [x - w / 2, z - d / 2, x + w / 2, z + d / 2];
        value[row.type].push(rotation ? [...footprint, rotation] : footprint);
      }
      else if (TYPES[row.type].shape === 'arrow') value[row.type].push([x, z, angle]);
      else {
        const text=String(row.text).trim(); let label=floorSchema.LABELS.indexOf(text);
        if(label<0){if(!texts.includes(text))texts.push(text);label=floorSchema.LABELS.length+texts.indexOf(text);}
        value[row.type].push(row.type==='labels'?[x,z,angle,width,depth,label]:[x,z,angle,Number(row.kind),label,Number(row.height===undefined?.026:row.height),Number(row.surface||0)]);
      }
    });
    if(texts.length)value.texts=texts;
    return floorSchema.normalize(value);
  }
  scope(object) {
    const e = this.editor;
    return {document: e.document, roomId: e.roomId, generation: e.projectGeneration, object, descriptor: object?.userData.editorDescriptor};
  }
  apply(plan, scope) {
    const e=this.editor;
    if (!e.active || e.loadingProject || !e.canEditDocument()) throw new Error('Abre una variante editable y entra en el editor para diseñar el piso.');
    if(e.document!==scope.document||e.roomId!==scope.roomId||e.projectGeneration!==scope.generation)throw new Error('El escenario cambió. Abre de nuevo el diseño de piso.');
    if(scope.object && e.document.getObject(scope.object.userData.editorId)!==scope.object)throw new Error('La capa ya no existe. Abre de nuevo el diseño de piso.');
    if (scope.object && scope.object.userData.editorDescriptor !== scope.descriptor) throw new Error('La señalización cambió. Abre de nuevo su editor.');
    return scope.object?e.document.updateIndustrialFloorPresentation(scope.object,plan):e.document.addIndustrialFloorPresentation(e.roomId,plan);
  }
  defaultPlan() {
    const e=this.editor, root=e.document.getRoot(e.roomId); root.updateWorldMatrix(true,true);
    const floor=e.document.getObjects(e.roomId).find(o=>/suelo|piso|floor|ground/i.test(o.name||'')&&o.visible&&['box','plane'].includes((o.userData.editorDescriptor||{}).type));
    let bounds=[-10,-10,10,10],floorY=0;
    if(floor){const b=new THREE.Box3().setFromObject(floor).applyMatrix4(new THREE.Matrix4().getInverse(root.matrixWorld));if(!b.isEmpty()){bounds=[b.min.x,b.min.z,b.max.x,b.max.z];floorY=b.max.y;}}
    return floorSchema.normalize({type:'industrialFloor',version:1,bounds,floorY});
  }
  footprints(object) {
    const e = this.editor, runtime = e.simulation;
    if (!runtime?.records || !e.root) return [];
    const local = new THREE.Matrix4();
    if (object) {
      object.updateWorldMatrix(true, false);
      local.getInverse(object.matrixWorld).multiply(e.root.matrixWorld);
    }
    const roles = new Map([['side', 'walls'], ['end', 'walls'], ['equipment', 'equipment'], ['dock', 'dock'], ['stock', 'equipment'], ['workshop', 'equipment']]);
    return facilityLayoutSession(runtime).inspect().items.filter(({role}) => roles.has(role)).map(item => {
      const {min, max} = item.bounds.clone().applyMatrix4(local);
      return {role: roles.get(item.role), name: item.name.split(' · ').at(-1), bounds: [min.x, min.z, max.x, max.z]};
    }).filter(({bounds: [a,b,c,d]}) => c - a > .015 && d - b > .015);
  }
  open(selectedLayer) {
    const e = this.editor;
    if (!e.active || !e.canEditDocument()) return e.toast('Abre una variante editable y entra en el editor para diseñar el piso.');
    this.close();
    const isFloorLayer = object => object?.userData.editorDescriptor?.type === 'industrialFloor';
    const object = isFloorLayer(selectedLayer) ? selectedLayer : e.document.getObjects(e.roomId).find(item => item.visible && isFloorLayer(item));
    const scope = this.scope(object), base = clone(scope.descriptor || this.defaultPlan()), rows = this.rows(base);
    const footprints = this.footprints(object);
    this.previousFocus = document.activeElement;
    e.clearNavigation();

    const node = (tag, text, parent) => {
      const element = document.createElement(tag);
      if (text !== undefined) element.textContent = text;
      if (parent) parent.appendChild(element);
      return element;
    };
    const button = (parent, caption, action) => {
      const control = node('button', caption, parent);
      control.type = 'button';
      control.addEventListener('click', action);
      return control;
    };
    const choices = (parent, label, options) => {
      const control = node('select', undefined, node('label', label, parent));
      for (const [value, caption] of options) node('option', caption, control).value = value;
      return control;
    };

    const dialog = this.dialog = node('dialog');
    dialog.className = 'ed-scene-name-dialog ed-floor-plan-dialog';
    dialog.setAttribute('aria-label', 'Señalización del piso');
    const form = node('form', undefined, dialog);
    node('h2', 'Plano 2D · señalización del piso', form);
    const toolbar = node('div', undefined, form);
    toolbar.className = 'ed-floor-plan-toolbar';
    toolbar.setAttribute('role', 'group');
    toolbar.setAttribute('aria-label', 'Herramientas de señalización');
    const toolButtons = TOOLS.map(([key, title]) => {
      const control = button(toolbar, title, () => setTool(key));
      control.dataset.floorTool = key;
      return [key, control];
    });
    const viewControls = node('div', undefined, toolbar);
    viewControls.className = 'ed-floor-plan-view-controls';
    viewControls.setAttribute('role', 'group');
    viewControls.setAttribute('aria-label', 'Vista de planta');
    const undo = button(toolbar, 'Deshacer', () => undoDraft());
    const overview = node('div', undefined, form);
    overview.className = 'ed-floor-plan-overview';
    const viewport = node('div', undefined, overview);
    viewport.className = 'ed-floor-plan-viewport';
    const canvas = node('canvas', undefined, viewport);
    canvas.width = 1024; canvas.height = 600;
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Planta de la señalización');
    const zoomOut = button(viewControls, '−', () => zoom(.8));
    const zoomIn = button(viewControls, '+', () => zoom(1.25));
    zoomOut.setAttribute('aria-label', 'Alejar plano'); zoomIn.setAttribute('aria-label', 'Acercar plano');
    button(viewControls, 'Encuadrar', () => { viewFrame = null; draw(); });
    const pan = button(viewControls, 'Desplazar', () => { panning = !panning; refresh(); });
    const grid = button(viewControls, 'Cuadrícula', () => { gridVisible = !gridVisible; refresh(); });
    const equipment = button(viewControls, 'Instalación', () => { equipmentVisible = !equipmentVisible; refresh(); });
    equipment.hidden = !footprints.length;
    const coordinates = node('output', undefined, viewport);
    coordinates.className = 'ed-floor-plan-coordinates';
    coordinates.setAttribute('aria-live', 'off');
    const tools = node('section', undefined, overview);
    tools.className = 'ed-floor-plan-tools';
    const hint = node('p', undefined, tools);
    hint.className = 'ed-hint';
    const selection = node('div', undefined, tools);
    selection.className = 'ed-floor-plan-options';
    const status = node('p', undefined, selection);
    status.className = 'ed-floor-plan-status';
    status.setAttribute('role', 'status');
    const selectionActions = node('div', undefined, selection);
    selectionActions.className = 'ed-floor-plan-mark-actions';
    const locate = button(selectionActions, 'Ubicar en la planta', () => { locating = !locating; refresh(); });
    const rotateLeft = button(selectionActions, '↶ 15°', () => rotate(-1));
    const rotateRight = button(selectionActions, '↷ 15°', () => rotate(1));
    rotateLeft.setAttribute('aria-label', 'Girar a la izquierda');
    rotateRight.setAttribute('aria-label', 'Girar a la derecha');
    const remove = button(selectionActions, 'Quitar', () => removeMark(selected));
    const replacement = node('div', undefined, selection);
    replacement.className = 'ed-floor-plan-add';
    const replacementType = choices(replacement, 'Reemplazar por', [['', 'Elige un tipo'], ...STAMP_TYPES.map(([key, type]) => [key, type.label])]);
    const replace = button(replacement, 'Reemplazar', () => replaceMark());
    replacementType.addEventListener('change', () => refresh());
    const properties = node('div', undefined, selection);
    properties.className = 'ed-floor-plan-pair';
    const selectionFields = [['x', 'X · m'], ['z', 'Z · m'], ['width', 'Ancho · m'], ['depth', 'Largo · m'], ['angle', 'Giro · °']].map(([key, label]) => {
      const input = node('input', undefined, node('label', label, properties));
      input.type = 'number'; input.step = 'any'; input.dataset.floorProperty = key;
      input.addEventListener('change', () => {
        const value = input.valueAsNumber;
        if (!Number.isFinite(value) || !input.checkValidity()) return refresh();
        if (key === 'angle') replaceSelection(withMarkAngle(selected, value));
        else changeSelected(key, value);
      });
      return [key, input];
    });
    const measures = node('div', undefined, selection);
    measures.className = 'ed-floor-plan-options';
    const routeLength = node('strong', undefined, measures);
    const routeSegment = choices(measures, 'Tramo', []);
    const segmentLength = node('input', undefined, node('label', 'Longitud del tramo · m', measures));
    segmentLength.type = 'number'; segmentLength.min = '.02'; segmentLength.step = 'any';
    routeSegment.addEventListener('change', () => { activeSegment = Number(routeSegment.value); refresh(); });
    segmentLength.addEventListener('change', () => {
      if (!selected || !segmentLength.checkValidity() || !Number.isFinite(segmentLength.valueAsNumber)) return refresh();
      const points = resizeTraceSegment(strokeCoordinates(selected), activeSegment, segmentLength.valueAsNumber, planBounds());
      if (points) replaceSelection(paintedMark({...selected, points}));
      else error.textContent = 'El tramo quedaría fuera del perímetro o coincidiría con otro vértice.';
    });
    const closeSelected = button(measures, 'Cerrar trazado', () => {
      const points = strokeCoordinates(selected), closed = closeTrace(points, closingDirection(points, Number(brushStep.value)), planBounds(), paintPointLimit(points.length));
      if (closed) replaceSelection(paintedMark({...selected, points: closed}));
      else error.textContent = 'Traza tres vértices que delimiten un área antes de cerrar.';
    });

    const stampPanel = node('div', undefined, tools);
    stampPanel.className = 'ed-floor-plan-options';
    const stampType = choices(stampPanel, 'Tipo de señal', STAMP_TYPES.map(([key, type]) => [key, type.label]));
    stampType.setAttribute('aria-label', 'Tipo de señal para colocar');
    stampType.value = 'signs';
    const stampDetails = node('div', undefined, stampPanel);
    stampDetails.className = 'ed-floor-plan-stamp-details';
    const stampText = node('input', undefined, node('label', 'Texto al colocar', stampDetails));
    stampText.type = 'text'; stampText.maxLength = 64;
    const stampSurface = choices(stampDetails, 'Superficie al colocar', [[0, 'Piso'], [1, 'Pared']]);
    let stampKind = 1;
    const library = new FloorSignLibrary(stampDetails, kind => {
      stampText.value = presetText(stampText.value, stampKind, kind);
      stampKind = kind;
      refresh();
    });

    const brushPanel = node('div', undefined, tools);
    brushPanel.className = 'ed-floor-plan-options';
    const brushForm = choices(brushPanel, 'Trazo', [['straight', 'Recto'], ['path', 'Polilínea'], ['freehand', 'A mano alzada']]);
    const brushPrecision = node('div', undefined, brushPanel);
    brushPrecision.className = 'ed-floor-plan-pair';
    const brushStep = choices(brushPrecision, 'Ajuste angular', [[automaticDirection, 'Automático'], ...angleStep]);
    const brushLength = node('input', undefined, node('label', 'Longitud fija · m', brushPrecision));
    brushLength.type = 'number'; brushLength.min = '.02'; brushLength.step = 'any'; brushLength.placeholder = 'Libre';
    const pathActions = node('div', undefined, brushPanel);
    pathActions.className = 'ed-floor-plan-mark-actions';
    const finishPath = button(pathActions, 'Terminar trazo', () => applyDraft());
    const closePath = button(pathActions, 'Cerrar trazado', () => applyDraft(true));
    const undoPoint = button(pathActions, 'Quitar último punto', () => undoDraftPoint());
    const paintStyle = choices(brushPanel, 'Tipo de línea', Object.entries(floorSchema.paint.styles));
    const paintFields = node('div', undefined, brushPanel);
    paintFields.className = 'ed-floor-plan-add';
    const paintColor = node('input', undefined, node('label', 'Color', paintFields));
    paintColor.type = 'color';
    const paintWidth = node('input', undefined, node('label', 'Grosor · m', paintFields));
    const paintLimits = floorSchema.paint.limits;
    paintWidth.type = 'number'; paintWidth.step = 'any';
    paintWidth.min = paintLimits.minWidth; paintWidth.max = paintLimits.maxWidth;
    paintStyle.addEventListener('change', () => changePaint('style', paintStyle.value));
    paintColor.addEventListener('change', () => changePaint('color', paintColor.value));
    paintWidth.addEventListener('change', () => {
      const width = paintWidth.valueAsNumber;
      if (width >= paintLimits.minWidth && width <= paintLimits.maxWidth) changePaint('width', width);
      else refresh();
    });
    const paintJoin = choices(brushPanel, 'Empalme', Object.entries(floorSchema.paint.joins));
    paintJoin.addEventListener('change', () => changePaint('join', paintJoin.value));
    const paintRadius = node('input', undefined, node('label', 'Radio · m', brushPanel));
    paintRadius.type = 'number'; paintRadius.step = 'any';
    paintRadius.min = floorSchema.paint.fillet.minRadius; paintRadius.max = floorSchema.paint.fillet.maxRadius;
    paintRadius.addEventListener('change', () => {
      if (paintRadius.checkValidity() && Number.isFinite(paintRadius.valueAsNumber)) changePaint('radius', paintRadius.valueAsNumber);
      else refresh();
    });

    const signPanel = node('div', undefined, tools);
    signPanel.className = 'ed-floor-plan-options';
    const signText = node('input', undefined, node('label', 'Texto de la señal', signPanel));
    signText.type = 'text'; signText.maxLength = 64;
    signText.addEventListener('change', () => changeSelected('text', signText.value.trim()));
    const signKind = choices(signPanel, 'Diseño del cartel', []);
    addSignOptions(signKind);
    signKind.addEventListener('change', () => changeSignKind(selected, Number(signKind.value)));
    const signSurface = choices(signPanel, 'Superficie', [[0, 'Piso'], [1, 'Pared']]);
    signSurface.addEventListener('change', () => changeSurface(selected, Number(signSurface.value)));

    const details = node('details', undefined, form);
    details.className = 'ed-floor-plan-details';
    node('summary', 'Edición por coordenadas', details);
    details.addEventListener('invalid', () => { details.open = true; }, true);
    const limits = node('details', undefined, details);
    node('summary', 'Perímetro y altura de la capa', limits);
    limits.addEventListener('invalid', () => { limits.open = true; }, true);
    const limitsFields = node('div', undefined, limits);
    limitsFields.className = 'ed-floor-plan-bounds';
    const bounds = ['X mínima', 'Z mínima', 'X máxima', 'Z máxima', 'Altura del piso'].map((text, index) => {
      const input = node('input', undefined, node('label', text, limitsFields));
      input.type = 'number'; input.step = 'any'; input.required = true;
      input.value = index < 4 ? base.bounds[index] : base.floorY;
      input.addEventListener('input', () => { targets = null; draw(); });
      return input;
    });
    const wrapper = node('div', undefined, details);
    wrapper.className = 'ed-floor-plan-scroll';
    const table = node('table', undefined, wrapper);
    const head = node('tr', undefined, node('thead', undefined, table));
    const fields = [['text', 'Texto'], ['x', 'X · m'], ['z', 'Z · m'], ['width', 'Ancho · m'], ['depth', 'Largo · m'], ['angle', 'Giro · °']];
    for (const label of ['Elemento', ...fields.map(([, label]) => label), '']) node('th', label, head);
    const body = node('tbody', undefined, table);
    const error = node('p', '', form);
    error.className = 'ed-error'; error.setAttribute('role', 'status');

    const history = [];
    const rowNodes = new Map();
    const brush = {style: 'solid', color: '#ffcc00', width: .12, join: 'miter', radius: floorSchema.paint.fillet.defaultRadius};
    let tool = 'select', selected = null, locating = false, gesture = null, hover = null, map, activeSegment = 0;
    let panning = false, gridVisible = true, equipmentVisible = true, viewFrame = null, size = {width: canvas.width, height: canvas.height, ratio: 1};
    let draft = null, prediction = null, reference = null, targets = null;

    const planBounds = () => {
      const values = bounds.slice(0, 4).map(input => input.valueAsNumber);
      const [left, back, right, front] = values;
      return values.every(value => Number.isFinite(value) && Math.abs(value) <= 10000) &&
        right > left && front > back && right - left <= 500 && front - back <= 500 ? values : base.bounds;
    };
    const draw = () => {
      const painting = gesture?.stroke?.points.length > 1;
      const preview = painting ? paintedMark(gesture.stroke) : hover || (draft?.points.length > 1 && paintedMark({...brush, points: draft.points}));
      const vertices = draft?.points || (tool === 'select' && selected?.type === 'paintStrokes' ? strokeCoordinates(selected) : []);
      map = drawFloorPlanMap(canvas, planBounds(), rows, TYPES, tool === 'select' ? selected : null, {...size,
        frame: gesture?.kind === 'pan' ? viewFrame : gesture?.frame || viewFrame, footprints: equipmentVisible ? footprints : [],
        grid: gridVisible, preview, painting, prediction, vertices});
    };
    const paintTarget = () => tool === 'brush' ? brush : tool === 'select' && selected?.type === 'paintStrokes' ? selected : null;
    const refresh = (scroll = false) => {
      const choosing = tool === 'select';
      const active = choosing && selected;
      const editingText = active && textType(selected.type);
      const paint = paintTarget();
      selection.hidden = !choosing || !selected;
      stampPanel.hidden = tool !== 'stamp';
      stampDetails.hidden = !textType(stampType.value);
      stampSurface.parentElement.hidden = stampType.value !== 'signs';
      library.node.hidden = stampType.value !== 'signs';
      if (tool === 'stamp' && stampType.value === 'signs') library.select(stampKind);
      brushPanel.hidden = !paint;
      brushForm.parentElement.hidden = tool !== 'brush';
      brushPrecision.hidden = tool !== 'brush' || brushForm.value === 'freehand';
      pathActions.hidden = tool !== 'brush' || brushForm.value !== 'path';
      finishPath.disabled = !draft || draft.points.length < 2 || draft.points.length === draft.baseCount;
      closePath.disabled = !draft || draft.points.length < 3;
      undoPoint.disabled = !draft || draft.points.length <= draft.baseCount;
      signPanel.hidden = !editingText;
      signText.disabled = !editingText;
      signKind.parentElement.hidden = !active || selected.type !== 'signs';
      signSurface.parentElement.hidden = signKind.parentElement.hidden;
      paintWidth.disabled = !paint;
      if (paint) {
        paintStyle.value = paint.style; paintColor.value = paint.color; paintWidth.value = paint.width;
        paintJoin.value = paint.join; paintRadius.value = paint.radius;
        paintRadius.parentElement.hidden = paint.join !== 'round';
      }
      if (editingText) { signText.value = selected.text; signKind.value = selected.kind; signSurface.value = selected.surface || 0; }
      measures.hidden = !active || selected.type !== 'paintStrokes';
      if (active) {
        status.textContent = selected.text || TYPES[selected.type].label;
        const increment = rectType(selected.type) ? 90 : 15;
        rotateLeft.textContent = '↶ ' + increment + '°'; rotateRight.textContent = '↷ ' + increment + '°';
        for (const [key, input] of selectionFields) {
          const dimension = key === 'width' || key === 'depth';
          input.parentElement.hidden = dimension && !rectType(selected.type) && selected.type !== 'labels';
          input.min = dimension ? selected.type === 'labels' ? key === 'width' ? .25 : .12 : .02 : key === 'angle' ? -360 : -10000;
          input.max = dimension ? selected.type === 'labels' ? key === 'width' ? 8 : 3 : 500 : key === 'angle' ? 360 : 10000;
          input.value = Number((key === 'angle' ? markAngle(selected) : Number(selected[key])).toFixed(4));
        }
        if (selected.type === 'paintStrokes') {
          const vertices = strokeCoordinates(selected), segments = traceSegments(vertices), loop = floorSchema.paint.closed(vertices);
          routeLength.textContent = (loop ? 'Perímetro' : 'Longitud total') + ' · ' + metres(floorSchema.paint.lengthOf(vertices)) + ' m';
          routeSegment.replaceChildren(...segments.map(({index, length}) => {
            const option = document.createElement('option');
            option.value = index; option.textContent = 'Tramo ' + (index + 1) + ' · ' + metres(length) + ' m'; return option;
          }));
          activeSegment = Math.min(activeSegment, segments.length - 1);
          routeSegment.value = activeSegment;
          segmentLength.value = Number(segments[activeSegment].length.toFixed(5));
          closeSelected.hidden = loop || vertices.length < 3;
        }
      }
      hint.textContent = panning ? 'Arrastra el plano para desplazarte.' : tool === 'brush' ? brushForm.value === 'path' ?
        'Marca los vértices o continúa la polilínea desde un extremo. Pulsa Intro para terminar.' : draft?.single ?
          'Haz clic para confirmar el siguiente punto.' : 'Arrastra para pintar o marca los dos extremos.' : tool === 'stamp' ?
        'Haz clic en la planta para colocar la señal.' : locating ? 'Haz clic en el nuevo punto de la marca.' :
          'Selecciona una marca y arrástrala para moverla.';
      locate.setAttribute('aria-pressed', String(locating));
      replace.disabled = !active || !replacementType.value || replacementType.value === selected.type;
      for (const [id, control] of toolButtons) control.setAttribute('aria-pressed', String(id === tool));
      for (const [row, tr] of rowNodes) tr.toggleAttribute('data-selected', row === selected);
      canvas.classList.toggle('is-placing', tool !== 'select' || locating);
      canvas.classList.toggle('is-panning', panning);
      pan.setAttribute('aria-pressed', String(panning));
      grid.setAttribute('aria-pressed', String(gridVisible));
      equipment.setAttribute('aria-pressed', String(equipmentVisible));
      undo.disabled = draft ? draft.points.length <= draft.baseCount : !history.length;
      draw();
      const selectedNode = rowNodes.get(selected);
      if (scroll && selectedNode && details.open) {
        const tr = selectedNode.getBoundingClientRect(), list = wrapper.getBoundingClientRect();
        const top = list.top + head.getBoundingClientRect().height;
        if (tr.top < top || tr.bottom > list.bottom) wrapper.scrollTop += tr.top - top;
      }
    };
    const snapshot = () => ({rows: clone(rows), selected: rows.indexOf(selected)});
    const remember = (before = snapshot()) => {
      history.push(before);
      if (history.length > 32) history.shift();
    };
    const rebuild = (scroll = false) => { targets = null; render(); refresh(scroll); };
    function undoDraft() {
      if (draft) { undoDraftPoint(); return; }
      const prior = history.pop();
      if (!prior) return;
      cancelGesture();
      rows.splice(0, rows.length, ...prior.rows);
      selected = rows[prior.selected] || null;
      tool = 'select'; locating = false; hover = null; prediction = null; reference = null;
      error.textContent = ''; rebuild(true);
    }
    function setTool(next) {
      cancelGesture();
      tool = next; locating = false; panning = false; draft = null; hover = null; prediction = null; reference = null;
      error.textContent = ''; refresh();
    }
    function selectMark(row) {
      if (row !== selected) activeSegment = 0;
      selected = row || null;
      replacementType.value = '';
      tool = 'select'; locating = false; hover = null; draft = null; prediction = null; reference = null;
      refresh(true);
    }
    function removeMark(row) {
      const index = rows.indexOf(row);
      if (index < 0) return;
      remember(); rows.splice(index, 1);
      if (selected === row) selected = null;
      locating = false; error.textContent = '';
      rebuild();
    }
    function changeSelected(key, value) {
      if (!selected || selected[key] === value) return;
      remember(); selected[key] = value;
      rebuild(true);
    }
    function replaceSelection(next) {
      if (!selected) return;
      remember();
      rows[rows.indexOf(selected)] = next;
      selected = next;
      rebuild(true);
    }
    function changeSignKind(row, kind) {
      if (!row || row.kind === kind) return;
      remember();
      row.text = presetText(row.text, row.kind, kind);
      row.kind = kind;
      rebuild(true);
    }
    function changeSurface(row, surface) {
      if (!row || row.surface === surface) return;
      remember();
      row.surface = surface;
      row.height = surface ? 1.75 : .026;
      rebuild(true);
    }
    function changePaint(key, value) {
      if (tool === 'brush') { brush[key] = value; hover = null; refresh(); }
      else changeSelected(key, value);
    }
    function rotate(direction) {
      if (!selected) return;
      remember(); rotateMark(selected, direction); rebuild(true);
    }
    function canStamp(type) {
      if (rows.filter(row => row.type === type).length < floorSchema.LIMITS[type]) return true;
      error.textContent = 'Alcanzaste el límite de este tipo de señalización.';
      return false;
    }
    function makeStamp(point) {
      const row = stamp(stampType.value, ...point.map(round));
      if (textType(row.type) && stampText.value.trim()) row.text = stampText.value.trim();
      if (row.type === 'signs') {
        row.kind = stampKind;
        row.surface = Number(stampSurface.value);
        if (row.surface) row.height = 1.75;
      }
      return row;
    }
    function replaceMark() {
      if (!selected || !replacementType.value || selected.type === replacementType.value || !canStamp(replacementType.value)) return;
      remember();
      const index = rows.indexOf(selected);
      selected = stamp(replacementType.value, Number(selected.x), Number(selected.z), selected);
      rows[index] = selected;
      locating = false; replacementType.value = ''; error.textContent = '';
      rebuild(true);
    }

    const render = () => {
      body.replaceChildren();
      rowNodes.clear();
      rows.forEach((row, index) => {
        const {label} = TYPES[row.type];
        const tr = node('tr', undefined, body), typeCell = node('td', label, tr);
        tr.dataset.markingType = row.type;
        tr.addEventListener('focusin', () => selectMark(row));
        typeCell.addEventListener('click', () => selectMark(row));
        if (row.type === 'signs') {
          const kind = choices(typeCell, 'Tipo de cartel', []);
          addSignOptions(kind);
          kind.value = row.kind;
          kind.addEventListener('change', () => changeSignKind(row, Number(kind.value)));
          const surface = choices(typeCell, 'Superficie', [[0, 'Piso / horizontal'], [1, 'Pared / vertical']]);
          surface.value = row.surface || 0;
          const height = node('input', undefined, node('label', 'Altura · m', typeCell));
          height.type = 'number'; height.step = 'any'; height.min = '0'; height.max = '1000'; height.required = true;
          height.value = row.height ?? .026;
          height.addEventListener('input', () => { row.height = height.value; });
          surface.addEventListener('change', () => changeSurface(row, Number(surface.value)));
        }
        for (const [key, name] of fields) {
          const input = node('input', undefined, node('td', undefined, tr)), value = row[key];
          input.type = key === 'text' ? 'text' : 'number';
          input.value = typeof value === 'number' ? Number(value.toPrecision(12)) : value;
          input.dataset.field = key;
          input.setAttribute('aria-label', label + ' ' + (index + 1) + ' · ' + name);
          if (key === 'text') input.disabled = !textType(row.type);
          if (key === 'angle') input.disabled = rectType(row.type);
          if (key === 'width' || key === 'depth') input.disabled = TYPES[row.type].shape === 'arrow' || row.type === 'signs' || key === 'depth' && row.type === 'paintStrokes';
          input.required = true;
          if (key === 'text') input.maxLength = 64;
          else input.step = 'any';
          input.addEventListener('input', () => { row[key] = input.value; draw(); });
          input.addEventListener('change', () => refresh());
        }
        button(node('td', undefined, tr), 'Quitar', () => removeMark(row));
        rowNodes.set(row, tr);
      });
    };

    function canvasPoint(event) {
      const box = canvas.getBoundingClientRect();
      return [(event.clientX - box.left) * size.width / box.width, (event.clientY - box.top) * size.height / box.height];
    }
    function zoom(factor, pixel = [size.width / 2, size.height / 2]) {
      if (!map || gesture) return;
      const [x, z] = map.coordinates(...pixel);
      const scale = Math.max(map.fit.scale * .6, Math.min(map.fit.scale * 12, map.frame.scale * factor));
      viewFrame = {scale, originX: pixel[0] - x * scale, originZ: pixel[1] - z * scale};
      draw();
    }
    function resize() {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      if (viewFrame) {
        viewFrame.originX += (width - size.width) / 2;
        viewFrame.originZ += (height - size.height) / 2;
      }
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      size = {width, height, ratio};
      canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
      draw();
    }
    function cancelGesture() {
      if (!gesture) return;
      const {id, before, row} = gesture;
      gesture = null;
      if (before && row) Object.assign(row, before.rows[rows.indexOf(row)]);
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      canvas.classList.remove('is-dragging');
    }
    function paintPoint(point, width) {
      const [left, back, right, front] = planBounds();
      const mx = Math.min(width / 2, (right - left) / 2), mz = Math.min(width / 2, (front - back) / 2);
      return [round(Math.max(left + mx, Math.min(right - mx, point[0]))),
        round(Math.max(back + mz, Math.min(front - mz, point[1])))];
    }
    function paintPointLimit(reclaimed = 0) {
      const used = rows.filter(row => row.type === 'paintStrokes').reduce((count, row) => count + row.points.length, 0);
      return Math.min(paintLimits.points, paintLimits.totalPoints - used + reclaimed);
    }
    function measureDraft(point, event, start, vertices) {
      const reach = Math.min(.28, Math.max(.025, 11 / map.frame.scale));
      targets ||= {...snapTargets(rows, planBounds()), ends: rows.flatMap(openEnds)};
      const length = brushLength.valueAsNumber;
      const step = Number(brushStep.value);
      const target = inferFloorPoint(point, {start, step: event.shiftKey && step > 0 ? 0 : step, bounds: planBounds(),
        length: Number.isFinite(length) && length >= .02 ? length : undefined, draft: vertices, targets, reference, reach});
      reference = target.references;
      prediction = {...target, start};
      return target;
    }
    function commitPaint(stroke, source, target) {
      if (!source && !target && rows.filter(row => row.type === 'paintStrokes').length >= paintLimits.strokes) {
        error.textContent = 'Alcanzaste el límite de líneas pintadas.';
        return false;
      }
      remember();
      selected = paintedMark(stroke);
      const anchor = source || target;
      if (anchor) {
        rows[rows.indexOf(anchor)] = selected;
        if (source && target) rows.splice(rows.indexOf(target), 1);
      } else rows.push(selected);
      activeSegment = 0; draft = null; hover = null; prediction = null; reference = null;
      error.textContent = ''; rebuild();
      return true;
    }
    function applyDraft(close = false, extra, target) {
      if (!draft || (!extra && draft.points.length < 2)) return false;
      const size = draft.source?.points.length || 0;
      const points = extra || (close ? closeTrace(draft.points, closingDirection(draft.points, Number(brushStep.value)), planBounds(), paintPointLimit(size)) : draft.points);
      if (!points) { error.textContent = 'Traza tres vértices que delimiten un área antes de cerrar.'; return false; }
      if (draft.source && !extra && !close && points.length === draft.baseCount) return false;
      return commitPaint({...brush, points: draft.reverse ? points.slice().reverse() : points}, draft.source, target);
    }
    function undoDraftPoint() {
      if (!draft || draft.points.length <= draft.baseCount) return;
      draft.points.pop();
      if (!draft.points.length) draft = null;
      hover = null; prediction = null; refresh();
    }
    function traceAt(point, event, commit) {
      const scale = map.frame.scale, [left, back, right, front] = planBounds();
      if (point[0] < left || point[0] > right || point[1] < back || point[1] > front) {
        hover = null; prediction = null; draw(); return;
      }
      const points = draft?.points || [], start = points.at(-1);
      const limit = paintPointLimit(draft?.baseCount || 0);
      const step = closingDirection(points, Number(brushStep.value));
      const closing = points.length >= 3 && pointDistance(point, points[0]) < Math.min(.25, 14 / scale);
      targets ||= {...snapTargets(rows, planBounds()), ends: rows.flatMap(openEnds)};
      const endpoint = brushForm.value === 'path' && !closing && targets.ends.find(end =>
        end.row !== draft?.source && pointDistance(point, end.position) < Math.min(.25, 12 / scale));
      if (endpoint && !draft && commit) {
        const {style, color, width, join, radius} = endpoint.row, reverse = endpoint.index === 0;
        Object.assign(brush, {style, color, width, join, radius});
        draft = {source: endpoint.row, reverse, baseCount: endpoint.points.length,
          points: reverse ? endpoint.points.slice().reverse() : endpoint.points.slice()};
        hover = null; prediction = null; refresh(); return;
      }
      if (closing || endpoint && draft) {
        const joined = closing ? closeTrace(points, step, planBounds(), limit) :
          connectTrace(points, endpoint.index === 0 ? endpoint.points : endpoint.points.slice().reverse(), step,
            planBounds(), paintPointLimit((draft.baseCount || 0) + endpoint.points.length));
        if (joined && commit) applyDraft(closing, joined, endpoint?.row);
        else if (joined) {
          hover = paintedMark({...brush, points: joined});
          prediction = {start, point: closing ? points[0] : endpoint.position, hint: {kind: 'point', label: closing ? 'Cerrar trazado' : 'Unir extremo'}};
          draw();
        } else {
          hover = null; prediction = null;
          if (commit) error.textContent = 'La unión no cabe dentro del perímetro o del límite de puntos.';
          draw();
        }
        return;
      }
      const target = measureDraft(point, event, start, points);
      if (!target.point || start && pointDistance(start, target.point) < .02) {
        if (commit && target.outside) error.textContent = 'La longitud elegida sale del piso.';
        hover = null; draw(); return;
      }
      if (!commit) {
        hover = start ? paintedMark({...brush, points: points.concat([target.point])}) : null;
        draw();
        return;
      }
      if (points.length >= limit) { error.textContent = 'Se alcanzó el límite de vértices. Termina el trazado.'; return; }
      points.push(target.point);
      if (!draft) draft = {points, baseCount: 0};
      if (draft.single && points.length === 2) applyDraft();
      else { hover = null; prediction = null; refresh(); }
    }
    function moveVertex(gesture, point, event) {
      const {row, vertices, vertex, corner} = gesture;
      const target = inferFloorPoint(paintPoint(point, row.width), {
        bounds: planBounds(), targets: gesture.targets, reach: Math.min(.24, 10 / map.frame.scale)
      });
      let updated;
      if (corner && !event.shiftKey) updated = moveSquareCorner(vertices, vertex, corner, target.point, planBounds());
      else {
        updated = vertices.slice();
        updated[vertex] = target.point;
        if (vertex === 0 && floorSchema.paint.closed(vertices)) updated[updated.length - 1] = target.point;
        if (updated.some((p, i) => i > 0 && pointDistance(p, updated[i - 1]) < .02)) return;
      }
      if (updated) Object.assign(row, paintedMark({...row, points: updated}));
    }
    function updateGesture(pixel, event, final = false) {
      if (!gesture) return;
      const {kind, start, view, row, origin, stroke, straight, available, vertex} = gesture;
      if (pointDistance(start, pixel) > 4) gesture.moved = true;
      if (kind === 'pan') {
        viewFrame = {...view.frame, originX: view.frame.originX + pixel[0] - start[0], originZ: view.frame.originZ + pixel[1] - start[1]};
        draw();
        return;
      }
      const point = view.coordinates(...pixel);
      if (kind === 'node') { if (!final) traceAt(point, event, false); return; }
      if (!gesture.moved) return;
      if (vertex !== undefined) moveVertex(gesture, point, event);
      else if (row) {
        const from = view.coordinates(...start);
        row.x = round(Number(origin[0]) + point[0] - from[0]);
        row.z = round(Number(origin[1]) + point[1] - from[1]);
      } else {
        const clamped = paintPoint(point, stroke.width);
        const model = straight ? measureDraft(clamped, event, stroke.points[0], stroke.points.slice(0, 1)).point : clamped;
        if (straight) stroke.points.length = 1;
        if (model) addPaintPoint(stroke.points, model, {straight, limit: available, spacing: final ? .02 : Math.max(.04, 2.5 / view.frame.scale)});
      }
      draw();
    }
    canvas.addEventListener('pointerdown', event => {
      if (gesture) return;
      const start = canvasPoint(event), view = map, id = event.pointerId;
      const motion = {id, start, view, frame: view.frame};
      if (event.button === 1 || (event.button === 0 && panning)) {
        event.preventDefault();
        hover = null; prediction = null;
        gesture = {...motion, kind: 'pan'};
      } else if (event.button !== 0 || locating || tool === 'stamp') return;
      else if (tool === 'brush') {
        const point = view.coordinates(...start), [left, back, right, front] = planBounds();
        if (point[0] < left || point[0] > right || point[1] < back || point[1] > front) {
          error.textContent = 'Traza la línea dentro del perímetro del piso.';
          return;
        }
        if (brushForm.value === 'path' || draft?.single) gesture = {...motion, kind: 'node'};
        else {
          const available = paintPointLimit();
          if (available < 2) { error.textContent = 'La capa alcanzó su límite de puntos.'; return; }
          const straight = brushForm.value === 'straight', clamped = paintPoint(point, brush.width);
          const first = straight ? measureDraft(clamped, event, null, []).point : clamped;
          gesture = {...motion, kind: 'paint', straight, available, stroke: {...brush, points: [first]}};
        }
      } else {
        const vertices = selected?.type === 'paintStrokes' ? strokeCoordinates(selected) : [];
        const vertex = vertices.findIndex(point => pointDistance(view.project(...point), start) < 9);
        if (vertex < 0) selectMark(rows[view.pick(...start)]);
        if (!selected) return;
        gesture = {...motion, kind: 'move', row: selected, origin: [selected.x, selected.z], before: snapshot()};
        if (vertex >= 0) Object.assign(gesture, {vertices, vertex, corner: squareCorner(vertices, vertex), targets: snapTargets(rows, planBounds(), selected)});
      }
      canvas.focus({preventScroll: true});
      canvas.classList.add('is-dragging');
      canvas.setPointerCapture(id);
      error.textContent = '';
    });
    canvas.addEventListener('pointermove', event => {
      const pixel = canvasPoint(event);
      if (gesture?.id === event.pointerId) updateGesture(pixel, event);
      else if (panning) return;
      else if (tool === 'stamp' || locating && selected) {
        const [x, z] = map.coordinates(...pixel);
        hover = tool === 'stamp' ? makeStamp([x, z]) : {...selected, x, z};
        draw();
      } else if (tool === 'brush' && (brushForm.value === 'path' || draft?.single)) traceAt(map.coordinates(...pixel), event, false);
      const [x, z] = prediction?.point || map.coordinates(...pixel);
      const measurement = prediction?.start && prediction?.point ? traceSegments([prediction.start, prediction.point])[0] : null;
      const length = measurement ? ' · ' + metres(measurement.length) + ' m · ' + metres(measurement.angle) + '°' : '';
      coordinates.value = 'X ' + metres(x) + ' · Z ' + metres(z) + ' m' + length +
        (prediction?.hint?.label ? ' · ' + prediction.hint.label : '');
    });
    canvas.addEventListener('pointerleave', () => {
      coordinates.value = '';
      if (!gesture && (hover || prediction)) { hover = null; prediction = null; draw(); }
    });
    canvas.addEventListener('pointerup', event => {
      if (gesture?.id !== event.pointerId) return;
      const pixel = canvasPoint(event);
      updateGesture(pixel, event, true);
      const {kind, stroke, row, before, moved, id, view, straight} = gesture;
      gesture = null;
      canvas.classList.remove('is-dragging');
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      if (kind === 'pan') return;
      if (kind === 'node') {
        if (!moved) traceAt(view.coordinates(...pixel), event, true);
        else draw();
        return;
      }
      if (stroke?.points.length > 1) { commitPaint(stroke); return; }
      if (stroke && straight && !moved) draft = {points: stroke.points, single: true, baseCount: 0};
      else if (stroke && moved && straight) error.textContent = 'Ajusta la dirección o la longitud para trazar dentro del piso.';
      if (row && moved) { remember(before); rebuild(true); }
      else { prediction = null; refresh(); }
    });
    const stopPointer = event => {
      if (gesture?.id !== event.pointerId) return;
      cancelGesture(); refresh();
    };
    canvas.addEventListener('pointercancel', stopPointer);
    canvas.addEventListener('lostpointercapture', stopPointer);
    canvas.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      zoom(event.deltaY > 0 ? .85 : 1 / .85, canvasPoint(event));
    }, {passive: false});
    canvas.addEventListener('click', event => {
      if (panning) return;
      if ((!locating || !selected) && tool !== 'stamp') return;
      const [x, z] = map.coordinates(...canvasPoint(event)).map(round);
      if (tool === 'stamp') {
        if (!canStamp(stampType.value)) return;
        remember();
        selected = makeStamp([x, z]);
        rows.push(selected);
        tool = 'select'; replacementType.value = '';
      } else {
        remember(); selected.x = x; selected.z = z;
      }
      locating = false; hover = null; error.textContent = '';
      rebuild(true);
    });
    stampType.addEventListener('change', () => { hover = null; refresh(); });
    brushForm.addEventListener('change', () => setTool('brush'));
    brushStep.addEventListener('change', () => { prediction = null; reference = null; hover = null; refresh(); });

    const footer = node('div', undefined, form);
    footer.className = 'ed-actions';
    const cancel = button(footer, 'Cancelar', () => this.close());
    const save = node('button', 'Aplicar cambios', footer);
    save.type = 'submit'; save.className = 'ed-button primary';
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled || gesture) return;
      if (draft && draft.points.length > Math.max(1, draft.baseCount) && !applyDraft()) return;
      cancel.disabled = save.disabled = true;
      error.textContent = '';
      try {
        const plan = this.descriptor({...base, bounds: bounds.slice(0, 4).map(input => input.valueAsNumber), floorY: bounds[4].valueAsNumber}, rows);
        const result = await e.perform(() => this.apply(plan, scope));
        if (result && this.dialog === dialog) this.close();
        else if (!result) error.textContent = 'No se pudo aplicar. Revisa el aviso del editor.';
      } catch (failure) { error.textContent = failure.message; }
      finally { cancel.disabled = save.disabled = false; }
    });
    dialog.addEventListener('cancel', event => {
      event.preventDefault();
      if (gesture || locating || panning || tool !== 'select') setTool('select');
      else if (!save.disabled) this.close();
    });
    dialog.addEventListener('keydown', event => {
      event.stopPropagation();
      if (save.disabled || gesture) return;
      if (event.target.matches('input,select,textarea')) {
        if (event.key === 'Enter' && event.target.matches('input')) { event.preventDefault(); event.target.blur(); }
        return;
      }
      if (event.key === 'Enter' && draft && !event.target.matches('button')) {
        event.preventDefault(); applyDraft();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); undoDraft();
      } else if (event.key === 'Delete' && tool === 'select' && selected) {
        event.preventDefault(); removeMark(selected);
      }
    });
    e.ui.appendChild(dialog);
    rebuild();
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    this.resizeObserver = new ResizeObserver(resize);
    this.resizeObserver.observe(canvas);
    resize();
    toolButtons[0][1].focus();
    return dialog;
  }
  close() {
    if (!this.dialog) return;
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.dialog.open && this.dialog.close) this.dialog.close();
    this.dialog.remove();
    this.dialog = null;
    this.previousFocus?.focus();
  }
}
