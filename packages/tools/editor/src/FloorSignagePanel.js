import floorSchema from '../../../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor.js';
import {TYPES, STAMP_TYPES, TOOLS, rectType, textType} from './FloorMarkings.js';
import {angleStep, markAngle, minimumSegment, wrapAngle} from './FloorSignagePrecision.js';
import {meterLabel} from './FloorSignageGuides.js';
import {automaticDirection} from './FloorSignageInference.js';
import FloorSignLibrary, {addSignOptions, presetText} from './FloorSignLibrary.js';

const types = STAMP_TYPES.map(([id, {label}]) => [id, label]);
const colors = [['#ffcc00', 'Amarillo'], ['#ffffff', 'Blanco'], ['#e44e48', 'Rojo'], ['#2487ad', 'Azul'], ['#269567', 'Verde']];

function node(parent, tag, text, className = '') {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  parent?.appendChild(element);
  return element;
}

function button(parent, label, action, className = '') {
  const element = node(parent, 'button', label, 'ed-button ' + className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}

function field(parent, label, tag, change) {
  const element = node(node(parent, 'label', label), tag);
  element.addEventListener('change', change);
  return element;
}

function select(parent, label, options, change) {
  const element = field(parent, label, 'select', event => change(event.target.value));
  for (const [key, name] of options) node(element, 'option', name).value = key;
  return element;
}

export default class FloorSignagePanel {
  constructor(tool) {
    this.tool = tool;
    const root = this.node = node(null, 'div', undefined, 'ed-signage-panel');
    const toolbar = node(root, 'div', undefined, 'ed-signage-toolbar');
    toolbar.setAttribute('role', 'group'); toolbar.setAttribute('aria-label', 'Herramientas de señalización 3D');
    this.modes = TOOLS.map(([id, label]) => {
      const control = button(toolbar, label, () => tool.setMode(id));
      control.dataset.signage3dTool = id;
      return [id, control];
    });
    this.hint = node(root, 'p', undefined, 'ed-hint');

    this.precision = node(root, 'section', undefined, 'ed-signage-fields');
    this.step = select(this.precision, 'Ajuste angular', [[automaticDirection, 'Automático'], ...angleStep],
      value => tool.setAngleStep(Number(value)));
    this.autoDirection = this.step.firstElementChild;
    const magnet = node(this.precision, 'label', undefined, 'ed-signage-magnet');
    this.magnet = node(magnet, 'input');
    this.magnet.type = 'checkbox';
    this.magnet.addEventListener('change', () => tool.setMagnet(this.magnet.checked));
    node(magnet, 'span', 'Encajar con puntos y bordes');
    this.guideKeys = node(this.precision, 'p', undefined, 'ed-hint');

    this.stampPanel = node(root, 'section', undefined, 'ed-signage-fields');
    this.type = select(this.stampPanel, 'Tipo de señal', types, value => { tool.placement.type = value; tool.setAngle(tool.placement.angle); });
    this.surface = select(this.stampPanel, 'Superficie', [[0, 'Piso'], [1, 'Pared']], value => { tool.placement.surface = Number(value); this.refresh(); });

    this.measures = node(root, 'section', undefined, 'ed-signage-fields');
    node(this.measures, 'strong', 'Medidas del trazado');
    this.endTools = node(this.measures, 'div', undefined, 'ed-signage-end-tools');
    const ends = node(this.endTools, 'div', undefined, 'ed-signage-pair');
    ends.setAttribute('role', 'group');
    ends.setAttribute('aria-label', 'Extremo desde el que continuar');
    this.firstEnd = button(ends, 'Desde el inicio', () => tool.setEndpoint(0));
    this.lastEnd = button(ends, 'Desde el final', () => tool.setEndpoint(tool.selection.trace.points.length - 1));
    button(this.endTools, 'Continuar polilínea', () => tool.continueSelection(), 'primary');
    this.total = node(this.measures, 'p', undefined, 'ed-signage-total');
    this.curved = node(this.measures, 'p', undefined, 'ed-hint');
    this.sides = node(this.measures, 'div', undefined, 'ed-signage-sides');
    this.sides.setAttribute('role', 'group');
    this.sides.setAttribute('aria-label', 'Tramos del trazado');
    this.sideLength = field(this.measures, 'Longitud del tramo · m', 'input', event => {
      if (Number.isFinite(event.target.valueAsNumber) && event.target.checkValidity()) tool.resizeSegment(event.target.valueAsNumber);
      this.refresh();
    });
    this.sideLength.type = 'number';
    this.sideLength.min = minimumSegment;
    this.sideLength.step = 'any';
    this.sideLength.addEventListener('keydown', event => { if (event.key === 'Enter') this.sideLength.blur(); });
    this.square = button(this.measures, 'Igualar los cuatro lados', () => tool.squareTrace());
    this.square.title = 'Usa la longitud del tramo seleccionado como medida de los cuatro lados.';
    this.closeSelected = button(this.measures, 'Cerrar trazado', () => tool.closeSelection(), 'primary');

    this.orientation = node(root, 'section', undefined, 'ed-signage-fields');
    const angleRow = node(this.orientation, 'div', undefined, 'ed-signage-angle-row');
    this.angleName = node(angleRow, 'label', 'Ángulo · °');
    this.angle = node(this.angleName, 'input');
    this.angle.type = 'number';
    this.angle.step = 'any';
    this.angle.addEventListener('change', () => tool.setAngle(this.angle.valueAsNumber));
    this.angle.addEventListener('keydown', event => { if (event.key === 'Enter') this.angle.blur(); });
    this.left = button(angleRow, '↶', () => tool.rotate(1));
    this.left.setAttribute('aria-label', 'Girar a la izquierda');
    this.right = button(angleRow, '↷', () => tool.rotate(-1));
    this.right.setAttribute('aria-label', 'Girar a la derecha');
    const presets = node(this.orientation, 'div', undefined, 'ed-signage-cardinals');
    this.cardinals = [0, 90, 180, 270].map(value => [value, button(presets, value + '°', () => tool.setAngle(value))]);

    this.paintPanel = node(root, 'section', undefined, 'ed-signage-fields');
    this.form = select(this.paintPanel, 'Trazo', [['straight', 'Recto'], ['path', 'Polilínea'], ['freehand', 'A mano alzada']], value => tool.setPaintForm(value));
    this.nextLength = field(this.paintPanel, 'Longitud fija del tramo · m', 'input', event => {
      const input = event.target;
      if (!input.value && !input.validity.badInput) tool.paint.length = undefined;
      else if (input.checkValidity()) tool.paint.length = input.valueAsNumber;
      this.refresh();
    });
    this.nextLength.type = 'number';
    this.nextLength.min = minimumSegment;
    this.nextLength.step = 'any';
    this.nextLength.placeholder = 'Libre';
    this.nextLength.addEventListener('keydown', event => { if (event.key === 'Enter') this.nextLength.blur(); });
    this.pathActions = node(this.paintPanel, 'div', undefined, 'ed-signage-pair ed-signage-path-actions');
    this.closeDraft = button(this.pathActions, 'Cerrar trazado', () => tool.closePath(), 'primary');
    this.finishPath = button(this.pathActions, 'Terminar abierto', () => tool.finishPath());
    this.undoPoint = button(this.pathActions, 'Quitar último punto', () => tool.undoPathPoint());
    this.cancelExtend = button(this.pathActions, 'Cancelar', () => tool.setMode('select'));
    this.draftLength = node(this.paintPanel, 'p', undefined, 'ed-hint');
    const cornerFields = node(this.paintPanel, 'div', undefined, 'ed-signage-pair');
    this.join = select(cornerFields, 'Empalme', Object.entries(floorSchema.paint.joins), value => this.editPaint('join', value));
    this.radius = field(cornerFields, 'Radio · m', 'input', event => {
      if (this.radius.checkValidity() && Number.isFinite(event.target.valueAsNumber)) this.editPaint('radius', event.target.valueAsNumber);
      else this.refresh();
    });
    this.radius.type = 'number';
    this.radius.min = floorSchema.paint.fillet.minRadius;
    this.radius.max = floorSchema.paint.fillet.maxRadius;
    this.radius.step = 'any';
    this.style = select(this.paintPanel, 'Tipo de línea', Object.entries(floorSchema.paint.styles), value => this.editPaint('style', value));
    const paintDims = node(this.paintPanel, 'div', undefined, 'ed-signage-pair');
    this.color = field(paintDims, 'Color de la línea', 'input', event => this.editPaint('color', event.target.value));
    this.color.type = 'color';
    this.width = field(paintDims, 'Grosor · m', 'input', event => {
      const value = event.target.valueAsNumber, {minWidth, maxWidth} = floorSchema.paint.limits;
      if (value >= minWidth && value <= maxWidth) this.editPaint('width', value);
      else this.refresh();
    });
    this.width.type = 'number'; this.width.min = floorSchema.paint.limits.minWidth; this.width.max = floorSchema.paint.limits.maxWidth; this.width.step = '.01';
    const swatches = node(this.paintPanel, 'div', undefined, 'ed-signage-swatches');
    this.swatches = colors.map(([color, label]) => {
      const control = button(swatches, '', () => this.editPaint('color', color));
      control.style.setProperty('--signage-swatch', color);
      control.setAttribute('aria-label', label); control.title = label;
      return [color, control];
    });

    this.signPanel = node(root, 'section', undefined, 'ed-signage-fields');
    this.text = field(this.signPanel, 'Texto', 'input', event => this.editSign('text', event.target.value.trim()));
    this.text.type = 'text'; this.text.maxLength = 64; this.text.placeholder = 'NUEVO TEXTO';
    this.kind = select(this.signPanel, 'Diseño del cartel', [], value => this.chooseSign(Number(value)));
    addSignOptions(this.kind);
    this.library = new FloorSignLibrary(this.signPanel, kind => this.chooseSign(kind));

    this.selection = node(root, 'section', undefined, 'ed-signage-fields');
    this.selectedLabel = node(this.selection, 'strong');
    this.dimensions = node(this.selection, 'div', undefined, 'ed-signage-pair');
    this.size = [['width', 'Ancho · m'], ['depth', 'Largo · m']].map(([key, name]) => {
      const input = field(this.dimensions, name, 'input', event => {
        const value = event.target.valueAsNumber;
        if (input.checkValidity() && value > 0) tool.edit(key, value);
        else this.refresh();
      });
      input.type = 'number'; input.step = 'any';
      return [key, input];
    });
    const actions = node(this.selection, 'div', undefined, 'ed-signage-footer');
    this.weld = button(actions, 'Unir extremos cercanos', () => tool.joinSelection());
    this.weld.title = 'Une dos trazos cercanos del mismo tipo, color y grosor.';
    button(actions, 'Quitar', () => tool.remove(), 'danger');
    const replacement = node(this.selection, 'div', undefined, 'ed-signage-pair ed-signage-replacement');
    this.replacementType = select(replacement, 'Reemplazar por', [['', 'Elige un tipo'], ...types], () => this.syncReplace());
    this.replace = button(replacement, 'Reemplazar', () => {
      const type = this.replacementType.value;
      this.replacementType.value = ''; tool.replace(type);
    });

    const footer = node(root, 'div', undefined, 'ed-signage-footer');
    this.undo = button(footer, 'Deshacer', () => {
      if (tool.pathDraft) tool.undoPathPoint();
      else tool.editor.historyStep('undo').catch(error => tool.notify(error.message));
    });
    button(footer, 'Plano 2D', () => {
      tool.cancelGesture(); tool.cancelPath(); tool.leaveViewport(); tool.editor.shell.openFloorPlan(tool.model().scope.object);
    });
    this.message = node(root, 'p', undefined, 'ed-hint ed-signage-message');
    this.message.setAttribute('role', 'status');
  }

  editPaint(key, value) {
    if (this.tool.mode === 'brush') { this.tool.paint[key] = value; this.refresh(); }
    else this.tool.edit(key, value);
  }

  editSign(key, value) {
    if (this.tool.mode === 'stamp') this.tool.placement[key] = value;
    else this.tool.edit(key, key === 'text' && !value ? 'NUEVO TEXTO' : value);
  }

  chooseSign(kind) {
    if (this.tool.mode === 'stamp') {
      const placement = this.tool.placement;
      placement.text = presetText(placement.text, placement.kind, kind);
      placement.kind = kind;
      this.refresh();
    } else this.tool.updateSelection(row => ({...row, text: presetText(row.text, row.kind, kind), kind}));
  }

  syncReplace() {
    this.replace.disabled = !this.replacementType.value || this.replacementType.value === this.tool.selection?.type;
  }

  refreshMeasures(selection) {
    const trace = selection?.trace;
    this.measures.hidden = !this.tool.enabled || !trace;
    if (!trace) return;
    const {segments, closed, total, curved, rectangle} = trace;
    if (this.renderedSegments !== segments) {
      this.sides.replaceChildren();
      this.sideButtons = segments.map(segment => {
        const control = button(this.sides, 'Tramo ' + (segment.index + 1), () => this.tool.setSegment(segment.index));
        control.dataset.signageSide = segment.index;
        node(control, 'strong', meterLabel(segment.length));
        return control;
      });
      this.renderedSegments = segments;
    }
    this.sideButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(index === selection.segment)));
    this.total.textContent = (closed ? 'Perímetro por vértices' : 'Longitud por vértices') + ' · ' + meterLabel(total);
    this.curved.textContent = 'Longitud con curvas · ' + meterLabel(curved);
    this.curved.hidden = Math.abs(curved - total) < 1e-6;
    this.sideLength.value = Number(segments[selection.segment].length.toFixed(8));
    this.square.hidden = !rectangle;
    this.closeSelected.hidden = closed || segments.length < 2;
    this.endTools.hidden = closed;
    this.firstEnd.setAttribute('aria-pressed', String(selection.endpoint === 0));
    this.lastEnd.setAttribute('aria-pressed', String(selection.endpoint === segments.length));
  }

  refresh() {
    const t = this.tool, row = t.mode === 'select' ? t.selection?.row : null;
    const stamping = t.mode === 'stamp', brushing = t.mode === 'brush', style = brushing ? t.paint : row?.type === 'paintStrokes' ? row : null;
    const sign = stamping ? t.placement : row;
    const visible = t.enabled;
    const path = brushing && t.paint.form === 'path', draft = t.pathDraft?.points || [], points = draft.length;
    const extending = Boolean(t.pathDraft?.source);
    const addedPoints = points - (t.pathDraft?.baseCount || 0);
    const wallStamp = stamping && t.placement.type === 'signs' && t.placement.surface;
    const rotation = stamping && !wallStamp ? t.placement : row;
    this.hint.textContent = !visible ? 'Abre un proyecto editable para trabajar sobre el escenario.' : brushing ?
      path ? extending ? 'Añade vértices o pulsa el extremo de otra línea para unirla con el acabado activo.' :
        'Marca cada vértice o continúa desde un extremo visible. Haz clic en Inicio para cerrar.' :
        t.pathDraft?.single ? 'Haz clic en el punto previsto para terminar la línea.' :
          t.paint.form === 'straight' ? 'Haz clic en dos puntos o arrastra sobre el piso.' : 'Arrastra sobre el piso para pintar.' : stamping ?
        wallStamp ? 'Haz clic en una pared visible para colocar el cartel.' : 'Haz clic en el piso para colocar la señal.' :
        row?.surface === 1 ? 'Arrastra el cartel sobre una pared o ajusta su giro desde el inspector.' :
        row?.type === 'paintStrokes' ? 'Haz clic en un tramo para medirlo. Arrastra la marca, sus vértices o el tirador de giro.' :
        row ? 'Arrastra la marca para moverla o el tirador ⟳ para girarla.' :
          'Haz clic en una marca del escenario para seleccionarla.';
    for (const [id, control] of this.modes) {
      control.disabled = !visible;
      control.classList.toggle('active', id === t.mode);
      control.setAttribute('aria-pressed', String(id === t.mode));
    }
    this.precision.hidden = !visible;
    this.autoDirection.hidden = !t.drawingWithGuides;
    this.autoDirection.disabled = !t.drawingWithGuides;
    this.step.value = t.drawingWithGuides ? t.traceStep : t.angleStep;
    this.magnet.checked = t.snapPoints;
    this.guideKeys.hidden = !visible || !t.drawingWithGuides;
    this.guideKeys.textContent = '→ fija X · ← fija Z · ↓ fija la dirección.' + (t.traceStep === automaticDirection ?
      ' Mantén Mayús para conservar la guía.' : t.traceStep > 0 ? ' Mayús libera el ajuste angular.' : '');
    this.stampPanel.hidden = !visible || !stamping;
    this.type.value = t.placement.type;
    this.surface.value = t.placement.surface;
    this.surface.parentElement.hidden = t.placement.type !== 'signs';
    this.refreshMeasures(t.mode === 'select' ? t.selection : null);
    this.paintPanel.hidden = !visible || !style;
    this.form.parentElement.hidden = !brushing;
    this.nextLength.parentElement.hidden = !brushing || t.paint.form === 'freehand';
    this.nextLength.value = t.paint.length ?? '';
    this.pathActions.hidden = !path;
    this.pathActions.classList.toggle('ed-signage-extending', extending);
    this.closeDraft.disabled = points < 3;
    this.finishPath.disabled = points < 2 || extending && !addedPoints;
    this.undoPoint.disabled = !addedPoints;
    this.cancelExtend.hidden = !extending;
    this.draftLength.hidden = !path || points < 2;
    this.draftLength.textContent = points >= 2 ? 'Longitud hasta ahora · ' + meterLabel(floorSchema.paint.lengthOf(draft)) : '';
    if (style) {
      this.form.value = t.paint.form;
      this.style.value = style.style; this.color.value = style.color; this.width.value = style.width;
      for (const [color, control] of this.swatches) control.setAttribute('aria-pressed', String(color === style.color));
      this.join.value = style.join;
      this.radius.value = style.radius;
      this.radius.parentElement.hidden = style.join !== 'round';
    }
    this.signPanel.hidden = !visible || !sign || !textType(sign.type);
    if (sign && textType(sign.type)) { this.text.value = sign.text; this.kind.value = sign.kind; }
    this.kind.parentElement.hidden = stamping || sign?.type !== 'signs';
    this.library.node.hidden = !stamping || sign?.type !== 'signs';
    if (stamping && sign.type === 'signs') this.library.select(sign.kind);
    this.orientation.hidden = !visible || !rotation;
    if (rotation) {
      const angle = markAngle(rotation);
      this.angleName.firstChild.textContent = rotation.type === 'paintStrokes' ? 'Ángulo del primer tramo · °' : 'Giro de la marca · °';
      this.angle.value = wrapAngle(Math.round(angle * 100) / 100);
      const increment = t.rotationStep(rotation) || 15;
      this.left.textContent = '↶ ' + increment + '°';
      this.right.textContent = '↷ ' + increment + '°';
      for (const [value, control] of this.cardinals) control.setAttribute('aria-pressed', String(Math.abs(value - angle) < 1e-8));
    }
    this.selection.hidden = !visible || !row;
    if (row) {
      this.selectedLabel.textContent = row.text || TYPES[row.type].label;
      const label = row.type === 'labels';
      this.dimensions.hidden = !rectType(row.type) && !label;
      for (const [key, input] of this.size) {
        input.min = label ? key === 'width' ? .25 : .12 : 0;
        input.max = label ? key === 'width' ? 8 : 3 : 500;
        input.value = Number(Number(row[key]).toPrecision(8));
      }
      this.weld.hidden = row.type !== 'paintStrokes';
      this.weld.disabled = !t.selection.join;
    } else this.replacementType.value = '';
    this.syncReplace();
    this.undo.disabled = !visible || (t.pathDraft ? !addedPoints : !t.editor.document.canUndo);
    this.message.textContent = t.message || '';
  }
}
