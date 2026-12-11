import * as THREE from 'three';
import floorSchema from '../../../../modules/logistica-industrial/functions/presentacion/schema/industrialFloor.js';
import {drawFloorPlanMap} from './FloorPlanMap.js';

const TYPES = {
  walkways: {label: 'Pasillo peatonal', shape: 'rectangle', color: '#69bb92'},
  zones: {label: 'Perímetro de precaución', shape: 'rectangle', color: '#f4cb54'},
  bays: {label: 'Bahía', shape: 'rectangle', color: '#dfaa58'},
  crossings: {label: 'Paso peatonal', shape: 'rectangle', color: '#e3ebef'},
  arrows: {label: 'Flecha blanca', shape: 'arrow', color: '#e3ebef'},
  labels: {label: 'Texto en piso', shape: 'text', color: '#dae7ee'},
  signs: {label: 'Cartel', shape: 'text', color: '#a9c7ed'},
  vehicleLanes: {label: 'Carril de montacargas', shape: 'rectangle', color: '#f4cb54'},
  vehicleArrows: {label: 'Flecha amarilla', shape: 'arrow', color: '#f4cb54'},
  vehicleStops: {label: 'Línea de alto', shape: 'rectangle', color: '#e3ebef'}
};
const clone = value => JSON.parse(JSON.stringify(value));
const rectType = type => TYPES[type].shape === 'rectangle';
const textType = type => type === 'labels' || type === 'signs';
const degrees = angle => Math.round(angle * 180 / Math.PI * 1000) / 1000;
const round = value => Math.round(value * 100) / 100;

/** A bounded, serializable floor plan, with one shared text atlas. */
export default class FloorPlanEditor {
  constructor(editor) { this.editor = editor; }
  rows(plan) {
    const names = floorSchema.LABELS.concat(plan.texts || []), rows = [];
    for (const [type, {shape}] of Object.entries(TYPES)) {
      for (const entry of plan[type] || []) {
        if (shape === 'rectangle') {
          const [left, back, right, front] = entry;
          rows.push({type, x: (left + right) / 2, z: (back + front) / 2, width: right - left, depth: front - back, angle: 0, text: ''});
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
      if (rectType(row.type)) value[row.type].push([x-width/2,z-depth/2,x+width/2,z+depth/2]);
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
  open(selectedLayer) {
    const e = this.editor;
    if (!e.active || !e.canEditDocument()) return e.toast('Abre una variante editable y entra en el editor para diseñar el piso.');
    this.close();
    const isFloorLayer = object => object?.userData.editorDescriptor?.type === 'industrialFloor';
    const object = isFloorLayer(selectedLayer) ? selectedLayer : e.document.getObjects(e.roomId).find(item => item.visible && isFloorLayer(item));
    const scope = this.scope(object), base = clone(scope.descriptor || this.defaultPlan()), rows = this.rows(base);
    this.previousFocus = document.activeElement;
    e.clearNavigation();

    const node = (tag, text, parent) => {
      const element = document.createElement(tag);
      if (text !== undefined) element.textContent = text;
      if (parent) parent.appendChild(element);
      return element;
    };
    const dialog = this.dialog = node('dialog');
    dialog.className = 'ed-scene-name-dialog ed-floor-plan-dialog';
    dialog.setAttribute('aria-label', 'Señalización del piso');
    const form = node('form', undefined, dialog);
    node('h2', 'Señalización del piso', form);
    const overview = node('div', undefined, form);
    overview.className = 'ed-floor-plan-overview';
    const canvas = node('canvas', undefined, overview);
    canvas.width = 750; canvas.height = 355;
    canvas.setAttribute('aria-label', 'Planta de la señalización');
    const tools = node('section', undefined, overview);
    tools.className = 'ed-floor-plan-tools';
    node('p', 'Selecciona una marca en la planta para encontrar su fila.', tools).className = 'ed-hint';
    const status = node('p', undefined, tools);
    status.className = 'ed-floor-plan-status';
    status.setAttribute('role', 'status');
    const locate = node('button', 'Ubicar en la planta', tools);
    locate.type = 'button';
    const actions = node('div', undefined, tools);
    actions.className = 'ed-floor-plan-add';
    const select = node('select', undefined, node('label', 'Nueva marca', actions));
    select.setAttribute('aria-label', 'Añadir señalización');
    for (const [type, {label}] of Object.entries(TYPES)) node('option', label, select).value = type;
    const add = node('button', 'Añadir', actions);
    add.type = 'button';
    const limits = node('details', undefined, tools);
    node('summary', 'Perímetro y altura de la capa', limits);
    limits.addEventListener('invalid', () => { limits.open = true; }, true);
    const limitsFields = node('div', undefined, limits);
    limitsFields.className = 'ed-floor-plan-bounds';
    const bounds = ['X mínima', 'Z mínima', 'X máxima', 'Z máxima', 'Altura del piso'].map((text, index) => {
      const input = node('input', undefined, node('label', text, limitsFields));
      input.type = 'number'; input.step = 'any'; input.required = true;
      input.value = index < 4 ? base.bounds[index] : base.floorY;
      return input;
    });
    const wrapper = node('div', undefined, form);
    wrapper.className = 'ed-floor-plan-scroll';
    const table = node('table', undefined, wrapper);
    const head = node('tr', undefined, node('thead', undefined, table));
    const fields = [['text', 'Texto'], ['x', 'X · m'], ['z', 'Z · m'], ['width', 'Ancho · m'], ['depth', 'Largo · m'], ['angle', 'Giro · °']];
    for (const label of ['Elemento', ...fields.map(([, label]) => label), '']) node('th', label, head);
    const body = node('tbody', undefined, table);
    const error = node('p', '', form);
    error.className = 'ed-error'; error.setAttribute('role', 'status');

    const rowNodes = new Map();
    let selected = null, placing = false, map;
    const planBounds = () => {
      const values = bounds.slice(0, 4).map(input => input.valueAsNumber);
      const [left, back, right, front] = values;
      return values.every(value => Number.isFinite(value) && Math.abs(value) <= 10000) &&
        right > left && front > back && right - left <= 500 && front - back <= 500 ? values : base.bounds;
    };
    const refresh = (scroll = false) => {
      map = drawFloorPlanMap(canvas, planBounds(), rows, TYPES, selected);
      for (const [row, mark] of rowNodes) mark.tr.toggleAttribute('data-selected', row === selected);
      locate.disabled = !selected;
      locate.setAttribute('aria-pressed', String(placing));
      canvas.classList.toggle('is-placing', placing);
      status.textContent = placing ? 'Haz clic en la nueva ubicación de la marca.' : selected ?
        selected.text || TYPES[selected.type].label : 'Elige una marca o añade una nueva.';
      if (scroll && selected) {
        const tr = rowNodes.get(selected).tr.getBoundingClientRect(), list = wrapper.getBoundingClientRect();
        const top = list.top + head.getBoundingClientRect().height;
        if (tr.top < top || tr.bottom > list.bottom) wrapper.scrollTop += tr.top - top;
      }
    };
    const render = () => {
      body.replaceChildren();
      rowNodes.clear();
      rows.forEach((row, index) => {
        const {label} = TYPES[row.type];
        const tr = node('tr', undefined, body), typeCell = node('td', label, tr), inputs = {};
        tr.dataset.markingType = row.type;
        tr.addEventListener('focusin', () => { selected = row; placing = false; refresh(); });
        typeCell.addEventListener('click', () => { selected = row; placing = false; refresh(); });
        if (row.type === 'signs') {
          const kind = node('select', undefined, typeCell);
          kind.setAttribute('aria-label', 'Tipo de cartel ' + (index + 1));
          floorSchema.SIGN_TYPES.forEach((text, value) => { node('option', text, kind).value = value; });
          kind.value = row.kind;
          kind.addEventListener('change', () => { row.kind = Number(kind.value); });
          const surface = node('select', undefined, typeCell);
          surface.setAttribute('aria-label', 'Superficie del cartel ' + (index + 1));
          ['Piso / superficie horizontal', 'Pared / superficie vertical'].forEach((text, value) => { node('option', text, surface).value = value; });
          surface.value = row.surface || 0;
          const height = node('input', undefined, node('label', 'Altura desde el piso · m', typeCell));
          height.type = 'number'; height.step = 'any'; height.min = '0'; height.max = '1000'; height.required = true;
          height.value = row.height ?? .026;
          height.setAttribute('aria-label', 'Altura del cartel ' + (index + 1));
          height.addEventListener('input', () => { row.height = height.value; });
          surface.addEventListener('change', () => {
            row.surface = Number(surface.value);
            row.height = row.surface ? 1.75 : .026;
            height.value = row.height;
          });
        }
        for (const [key, name] of fields) {
          const input = inputs[key] = node('input', undefined, node('td', undefined, tr));
          const value = row[key];
          input.type = key === 'text' ? 'text' : 'number';
          input.value = typeof value === 'number' ? Number(value.toPrecision(12)) : value;
          input.dataset.field = key;
          input.setAttribute('aria-label', label + ' ' + (index + 1) + ' · ' + name);
          const size = key === 'width' || key === 'depth';
          input.disabled = key === 'text' ? !textType(row.type) : key === 'angle' ? rectType(row.type) : size && !rectType(row.type) && row.type !== 'labels';
          input.required = true;
          if (key === 'text') input.maxLength = 64;
          else input.step = 'any';
          input.addEventListener('input', () => { row[key] = input.value; refresh(); });
        }
        const remove = node('button', 'Quitar', node('td', undefined, tr));
        remove.type = 'button';
        remove.addEventListener('click', () => {
          rows.splice(index, 1);
          if (selected === row) selected = null;
          placing = false;
          render(); refresh();
        });
        rowNodes.set(row, {tr, inputs});
      });
    };
    locate.addEventListener('click', () => { placing = !placing; refresh(); });
    canvas.addEventListener('click', event => {
      const rect = canvas.getBoundingClientRect();
      const x = (event.clientX - rect.left) * canvas.width / rect.width;
      const y = (event.clientY - rect.top) * canvas.height / rect.height;
      if (placing && selected) {
        const [markX, markZ] = map.coordinates(x, y).map(round);
        const {inputs} = rowNodes.get(selected);
        selected.x = markX; selected.z = markZ;
        inputs.x.value = markX; inputs.z.value = markZ;
        placing = false;
      } else selected = rows[map.pick(x, y)] || null;
      refresh(true);
    });
    for (const input of bounds) input.addEventListener('input', () => refresh());
    add.addEventListener('click', () => {
      const type = select.value;
      if (rows.filter(row => row.type === type).length >= floorSchema.LIMITS[type]) {
        error.textContent = 'Alcanzaste el límite de este tipo de señalización.';
        return;
      }
      const [minX, minZ, maxX, maxZ] = planBounds();
      const {shape} = TYPES[type];
      const [width, depth] = type === 'vehicleStops' ? [2.6, .12] : type === 'labels' ? [2.6, .55] :
        shape === 'arrow' ? [.68, 1.18] : type === 'signs' ? [1.3, .56] : [1.6, 4];
      selected = {type, x: round((minX + maxX) / 2), z: round((minZ + maxZ) / 2), width, depth, angle: 0, kind: 1,
        height: .026, surface: 0, text: textType(type) ? 'NUEVO TEXTO' : ''};
      rows.push(selected);
      placing = true;
      error.textContent = '';
      render(); refresh(true);
    });
    const footer = node('div', undefined, form);
    footer.className = 'ed-actions';
    const cancel = node('button', 'Cancelar', footer), save = node('button', 'Aplicar cambios', footer);
    cancel.type = 'button'; save.type = 'submit'; save.className = 'ed-button primary';
    cancel.addEventListener('click', () => this.close());
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled) return;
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
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!save.disabled) this.close(); });
    dialog.addEventListener('keydown', event => event.stopPropagation());
    e.ui.appendChild(dialog);
    render(); refresh();
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    select.focus();
    return dialog;
  }
  close() {if(this.dialog){if(this.dialog.open&&this.dialog.close)this.dialog.close();this.dialog.remove();this.dialog=null;if(this.previousFocus&&this.previousFocus.focus)this.previousFocus.focus();}}
}
