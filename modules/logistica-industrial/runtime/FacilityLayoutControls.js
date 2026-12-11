import {FACILITY_ROLE, facilitySurfaceSlots, previewFacility} from './FacilityLayout.js';
import facilityDesigns from '../functions/presentacion/schema/facility-designs.cjs';

export const FACILITY_DIMENSIONS = [['width', 'Ancho', 500], ['depth', 'Fondo', 500], ['height', 'Altura libre', 50]];
export const FACILITY_KEYPAD_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', '⌫'];
export const FACILITY_KEYPAD_LIMIT = 12;
export const FACILITY_DESIGNS = facilityDesigns.designs;
export const FACILITY_APPEARANCE_TABS = [['designs', 'Diseños'], ['components', 'Componentes 3D'], ['textures', 'Texturas'], ['finishes', 'Acabados']];
export const FACILITY_APPEARANCE_GROUPS = {components: facilityDesigns.components, textures: facilityDesigns.textures};
export const FACILITY_FINISH_FIELDS = facilityDesigns.finishFields;
export const FACILITY_LIGHTS = facilityDesigns.lights;
export const FACILITY_FINISH_GROUPS = [['slab', 'Piso'], ['walls', 'Paredes'], ['roof', 'Techo'], ['lighting', 'Luz']];
export const FACILITY_FINISH_COLORS = ['#f0ece0', '#a6c1c5', '#b7aaa1', '#678b9a', '#52796f', '#b48060', '#626c78', '#383e44'];
export const FACILITY_FLOOR_BLUE = {label: 'Azul petróleo', color: '#2487ad'};
export const FACILITY_FINISH_PRESETS = [
  {id: 'matte', label: 'Mate', values: {roughness: .9, clearcoat: 0, normalStrength: 1.15, reflections: .8}},
  {id: 'satin', label: 'Satinado', values: {roughness: .65, clearcoat: .15, normalStrength: 1, reflections: 1}},
  {id: 'polished', label: 'Pulido', values: {roughness: .4, clearcoat: .4, normalStrength: .85, reflections: 1.15}}
];
export const facilityFinishText = value => Math.round(value * 100) + ' %';
export const FACILITY_ANCHORS = [
  ['anchorX', 'Referencia del ancho', [['min', 'Oeste'], ['center', 'Centro'], ['max', 'Este']]],
  ['anchorZ', 'Referencia del fondo', [['min', 'Norte'], ['center', 'Centro'], ['max', 'Sur']]]
];

const PALETTE = {
  equipment: '#77c8e0', stock: '#e6bc75', dock: '#bc99e5', wall: '#b2bed0', other: '#8296a7',
  workshop: '#b2bed0', marker: '#b2bed0', side: '#879ca9', end: '#879ca9', lintel: '#879ca9',
  glazing: '#a6c9d8', beam: '#879ca9', fixture: '#fbe6b2'
};
export const FACILITY_LEGEND = [['Perímetro', '#9ed8cf'], ['Equipos', PALETTE.equipment],
  ['Muelles y accesos', PALETTE.dock], ['Cargas', PALETTE.stock], ['Pasillos', '#4ca879']];

const OUTLINE_ONLY = new Set(['slab', 'roof', 'floorPlan']);
const OVERHEAD = new Set(['roof', 'beam', 'fixture', 'glazing', 'lintel']);
const number = new Intl.NumberFormat('es', {maximumFractionDigits: 2});
export const formatFacilityMeasure = value => Number.isFinite(value) ? number.format(Math.abs(value) < .001 ? 0 : value) : '—';
export const facilityDimensions = bounds => [bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z, bounds.max.y - bounds.min.y];
export const facilityDimensionText = bounds => facilityDimensions(bounds).map(formatFacilityMeasure).join(' × ') + ' m';
const rectangle = bounds => [bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z];
const nearlyEqual = (a, b) => Math.abs(a - b) < .0001;
const sameBounds = (a, b) => a === b || Boolean(a && b && ['x', 'y', 'z'].every(axis =>
  nearlyEqual(a.min[axis], b.min[axis]) && nearlyEqual(a.max[axis], b.max[axis])));

function baseSpec(bounds, anchors) {
  const [width, depth, height] = facilityDimensions(bounds).map(value => Math.round(value * 1e6) / 1e6);
  return {version: 1, width, depth, height, anchorX: anchors?.anchorX || 'center', anchorZ: anchors?.anchorZ || 'center'};
}

export function facilityLayoutControls(session) {
  return session.controls || (session.controls = new FacilityLayoutControls(session));
}

class FacilityLayoutControls {
  constructor(session) {
    this.session = session;
    this.version = 0;
    this.selected = '';
  }

  sync() {
    if (this.busy) return;
    const {session} = this, {ctx} = session.runtime;
    const workshop = ctx.workshop || ctx.studio?.workshop;
    const scope = session.scope(session.roomId);
    const access = session.access();
    const appearance = session.appearance();
    if (this.appearanceSelection !== appearance) {
      this.appearanceSelection = appearance; this.appearance = appearance.id; this.appearanceError = ''; this.version++;
      this.finishBases = new Map();
    }
    const source = [scope, session.editing, session.mounted, ctx.editor?.changeVersion,
      workshop?.generation, workshop?.revision, workshop?.facilityOffset, access];
    if (this.source && source.every((value, index) => value === this.source[index])) return;
    const site = session.inspect(), current = session.mounted?.bounds || site.bounds;
    if (!this.source || scope !== this.source[0] || !sameBounds(this.current, current)) {
      this.draft = current && baseSpec(current, session.mounted?.spec);
      this.origin = false;
      this.keypad = null;
      if (!this.source || scope !== this.source[0]) this.selected = '';
    }
    if (!site.items.some(row => row.id === this.selected)) this.selected = '';
    this.source = source;
    this.site = site;
    this.current = current;
    this.blocked = access || (!site.editable ? 'Este escenario tiene un plano de consulta.' : '');
    this.appearanceBlocked = session.appearanceAccess(site);
    this.appearanceSlots = facilitySurfaceSlots(site);
    this.finishBases = new Map();
    this.appearanceError = '';
    if (this.blocked || source[1] !== this.keypad?.editing) this.keypad = null;
    this.revise();
  }

  revise() {
    this.confirming = false;
    this.message = '';
    this.proposal = null;
    this.version++;
    if (this.blocked || !this.draft || !this.current) return;
    try { this.proposal = previewFacility(this.site, this.origin ? null : this.draft, this.current); }
    catch (error) { this.message = error.message; }
  }

  get different() { return Boolean(this.proposal && !sameBounds(this.proposal.bounds, this.current)); }
  get canApply() { return !this.busy && !this.blocked && !this.keypad && this.different && !this.proposal.issues.length; }
  get canReset() {
    return !this.busy && !this.blocked && !this.keypad && Boolean(this.session.mounted || this.different || this.message && !this.proposal);
  }

  get status() {
    if (this.busy) return 'Aplicando medidas…';
    if (this.confirming) return 'El turno se reiniciará con sus cargas iniciales y las nuevas medidas.';
    if (this.message || this.blocked) return this.message || this.blocked;
    if (this.proposal?.issues.length) return 'Ajusta las medidas o la referencia para que todo quepa.';
    if (this.different) {
      const [x, z] = facilityDimensions(this.proposal.bounds);
      return 'Propuesta · ' + facilityDimensionText(this.proposal.bounds) + ' · ' + formatFacilityMeasure(x * z) + ' m²';
    }
    return 'Ajusta las medidas para ver el perímetro propuesto.';
  }

  edit(key, value) {
    if (this.busy || this.blocked || !this.draft) return;
    this.draft[key] = value;
    this.origin = false;
    this.revise();
  }

  chooseAppearance(design) {
    if (this.busy) return;
    this.sync();
    try {
      const value = typeof design === 'string' ? facilityDesigns.preset(design) : design;
      if (this.session.changeAppearance(value, this.site)) this.sync();
    } catch (error) {
      this.appearanceError = error.message;
      this.version++;
    }
  }

  isDesignActive(id) {
    return this.appearance === id && facilityDesigns.signature(this.appearanceSelection) === facilityDesigns.signature(facilityDesigns.preset(id));
  }

  appearanceOption(section, slot) {
    return this.appearanceSelection[section]?.[slot] || (section === 'components' ? facilityDesigns.original : facilityDesigns.inherited);
  }

  chooseAppearanceOption(section, slot, option) {
    this.sync();
    if (!this.appearanceSlots?.has(slot)) return;
    const {roomId, ...appearance} = this.appearanceSelection;
    this.chooseAppearance({...appearance, [section]: {...appearance[section], [slot]: option}});
  }

  finishBase(slot) {
    if (!this.finishBases.has(slot)) this.finishBases.set(slot, this.session.finishBase(this.site, slot));
    return this.finishBases.get(slot);
  }

  finishTextureLabel(slot) {
    const texture = this.appearanceOption('textures', slot);
    if (texture === facilityDesigns.inherited) {
      const design = FACILITY_DESIGNS.find(item => item.id === this.appearance);
      return design.surfaces?.[slot] ? 'Según diseño · ' + design.label : 'Textura original';
    }
    return facilityDesigns.textures[slot].options.find(option => option.id === texture).label;
  }

  finishValues(slot) { return this.session.finishAppearance().finishes?.[slot] || {}; }

  finishValue(slot, field) {
    const initial = this.finishBase(slot);
    return this.finishValues(slot)[field.key] ?? initial?.[field.key] ?? field.base;
  }

  editFinish(slot, key, value, preview = false) {
    this.updateFinish(slot, {[key]: value}, preview);
  }

  updateFinish(slot, values, preview = false) {
    this.sync();
    if (this.busy || this.appearanceBlocked || !this.appearanceSlots?.has(slot)) return;
    const {roomId, ...appearance} = this.appearanceSelection;
    const finish = {...appearance.finishes?.[slot], ...values};
    for (const key of Object.keys(values)) if (values[key] === undefined) delete finish[key];
    const next = {...appearance, finishes: {...appearance.finishes, [slot]: finish}};
    if (preview) this.session.previewFinish(next, this.site);
    else this.chooseAppearance(next);
  }

  isFinishPresetActive(slot, preset) {
    const finish = this.finishValues(slot);
    return Object.entries(preset.values).every(([key, value]) => finish[key] === value);
  }

  resetFinish(slot) {
    this.sync();
    const {roomId, ...appearance} = this.appearanceSelection;
    const finishes = {...appearance.finishes};
    delete finishes[slot];
    this.chooseAppearance({...appearance, finishes});
  }

  chooseLighting(lighting) {
    this.sync();
    const {roomId, ...appearance} = this.appearanceSelection;
    this.chooseAppearance({...appearance, lighting});
  }

  openKeypad(key, source) {
    if (this.busy || this.blocked || !this.draft) return false;
    const field = FACILITY_DIMENSIONS.find(([name]) => name === key);
    if (!field) return false;
    const value = this.draft[key];
    this.keypad = {key, source, label: field[1], maximum: field[2], editing: this.session.editing,
      value: Number.isFinite(value) ? String(value).replace('.', ',') : '', replace: true, error: ''};
    this.confirming = false;
    this.version++;
    return true;
  }

  setKeypadValue(value) {
    const pad = this.keypad;
    if (!pad) return;
    const text = value.trim().replace('.', ',');
    if (text.length > FACILITY_KEYPAD_LIMIT || !/^\d*(?:,\d*)?$/.test(text)) pad.error = 'Usa dígitos y una sola coma decimal.';
    else { pad.value = text; pad.replace = false; pad.error = ''; }
    this.version++;
  }

  pressKeypad(key) {
    const pad = this.keypad;
    if (!pad) return;
    const text = pad.replace ? '' : pad.value;
    if (key === 'select') { pad.replace = true; this.version++; }
    else if (key === 'clear') this.setKeypadValue('');
    else if (key === '⌫') this.setKeypadValue(text.slice(0, -1));
    else if (key === ',') {
      if (!text.includes(',')) this.setKeypadValue((text || '0') + ',');
    } else if (/^\d$/.test(key)) this.setKeypadValue(text + key);
  }

  acceptKeypad() {
    const pad = this.keypad;
    if (!pad || this.busy || this.blocked || pad.error) return false;
    const value = Number(pad.value.replace(',', '.'));
    if (!Number.isFinite(value) || value < 2 || value > pad.maximum) {
      pad.error = 'Indica un valor de 2 a ' + pad.maximum + ' m.';
      this.version++;
      return false;
    }
    this.keypad = null;
    this.edit(pad.key, value);
    return true;
  }

  cancelKeypad(source) {
    if (!this.keypad || source && this.keypad.source !== source) return;
    this.keypad = null;
    this.version++;
  }

  reset() {
    if (!this.canReset) return;
    this.origin = Boolean(this.session.mounted);
    this.draft = baseSpec(this.origin ? this.site.bounds : this.current);
    this.revise();
  }

  select(id) {
    if (this.selected === id) return;
    this.selected = id;
    this.version++;
  }

  cancelConfirmation() {
    if (!this.confirming) return;
    this.confirming = false;
    this.version++;
  }

  async apply() {
    this.sync();
    if (!this.canApply) return false;
    if (!this.session.editing && !this.confirming) {
      this.confirming = true;
      this.version++;
      return false;
    }
    const editing = this.session.editing;
    this.busy = true;
    this.version++;
    let applied, errorMessage;
    try { applied = await this.session.apply(this.proposal.spec); }
    catch (error) { errorMessage = error.message; }
    finally {
      this.busy = false;
      this.sync();
      this.confirming = false;
      this.message = errorMessage || (applied && this.current ? 'Instalación ajustada · ' + facilityDimensionText(this.current) +
        (editing ? ' · Guarda el proyecto para conservar el cambio.' : '') : '');
      this.version++;
    }
    return applied;
  }
}

export function describeFacilitySelection(controls) {
  const {site, session, selected, proposal, blocked} = controls;
  const row = site.items.find(item => item.id === selected);
  if (!row) return null;
  const current = session.mounted?.changes.get(row.id)?.bounds || row.bounds;
  const description = row.role === 'floorPlan' ? FACILITY_ROLE.floorPlan : FACILITY_ROLE[row.role] + ' · ' + facilityDimensionText(current);
  if (!proposal || blocked) return {row, description};
  const proposed = proposal.changes.get(row.id);
  const movement = (proposed?.position || row.position).clone().sub(session.mounted?.changes.get(row.id)?.position || row.position);
  const next = proposed?.bounds || row.bounds;
  if (movement.lengthSq() > .000001 || !sameBounds(next, current)) {
    const delta = ['x', 'z', 'y'].map(axis => (movement[axis] >= .001 ? '+' : '') + formatFacilityMeasure(movement[axis]));
    const displacement = movement.lengthSq() > .000001 ? ' · Desplazamiento ' + delta.join(' / ') + ' m (X / Z / Y)' : '';
    return {row, description, change: facilityDimensionText(next) + displacement};
  }
  const change = row.role === 'floorPlan' && proposal.spec ? 'Los recorridos se ajustan al perímetro.' : 'Conserva sus medidas y ubicación.';
  return {row, description, change};
}

export function facilityObjectAt(regions, x, y) {
  let best;
  for (const region of regions) {
    if (x >= region.left && x <= region.right && y >= region.top && y <= region.bottom && (!best || region.area < best.area)) best = region;
  }
  return best?.id || '';
}

export function drawFacilityMap(context, width, height, controls) {
  const {site, current, proposal, session, selected} = controls;
  const regions = [];
  context.save();
  context.fillStyle = '#10212b'; context.fillRect(0, 0, width, height);
  if (!current) { context.restore(); return {regions, perimeterChanged: false}; }
  const target = proposal || session.mounted, bounds = target?.bounds || current;
  const viewport = bounds.clone().union(current);
  const items = site.items.filter(row => !OUTLINE_ONLY.has(row.role) && (!OVERHEAD.has(row.role) || row.id === selected));
  items.forEach(row => viewport.union(target?.changes.get(row.id)?.bounds || row.bounds));
  const [spanX, spanZ] = facilityDimensions(viewport);
  const zoom = Math.max(.001, Math.min((width - 58) / Math.max(1, spanX), (height - 56) / Math.max(1, spanZ)));
  const x = value => width / 2 + (value - (viewport.min.x + viewport.max.x) / 2) * zoom;
  const y = value => height / 2 + (value - (viewport.min.z + viewport.max.z) / 2) * zoom;
  const drawRect = (values, fill, stroke, dashed = false) => {
    const [x1, z1, x2, z2] = values, left = x(x1), top = y(z1);
    const w = Math.max(1, x(x2) - left), h = Math.max(1, y(z2) - top);
    if (fill) { context.fillStyle = fill; context.fillRect(left, top, w, h); }
    if (stroke) {
      context.strokeStyle = stroke; context.setLineDash(dashed ? [5, 4] : []); context.strokeRect(left, top, w, h);
    }
  };
  drawRect(rectangle(bounds), '#182e3a');
  for (const marking of site.markings) {
    const p = marking.position, descriptor = target?.changes.get(marking.id)?.descriptor || marking.descriptor;
    for (const [kind, color] of [['walkways', '#27634f'], ['vehicleLanes', '#505348'], ['zones', '#314859'], ['bays', '#596273']]) {
      for (const [x1, z1, x2, z2] of descriptor[kind] || []) drawRect([x1 + p.x, z1 + p.z, x2 + p.x, z2 + p.z], color);
    }
  }
  context.lineWidth = 1;
  const original = rectangle(current);
  const perimeterChanged = rectangle(bounds).some((value, index) => !nearlyEqual(value, original[index]));
  if (perimeterChanged) drawRect(original, null, '#8195a5', true);
  context.lineWidth = 2;
  drawRect(rectangle(bounds), null, proposal?.issues.length ? '#e79f89' : '#9ed8cf');
  context.lineWidth = 1;
  for (const row of items) {
    const box = target?.changes.get(row.id)?.bounds || row.bounds, color = PALETTE[row.role];
    const left = x(box.min.x), top = y(box.min.z), right = x(box.max.x), bottom = y(box.max.z);
    drawRect(rectangle(box), color + '5c', color);
    regions.push({id: row.id, left: left - 4, top: top - 4, right: right + 4, bottom: bottom + 4, area: (right - left) * (bottom - top)});
  }
  const row = site.items.find(item => item.id === selected);
  if (row) {
    context.lineWidth = 2.5;
    const box = row.role === 'floorPlan' ? bounds : target?.changes.get(row.id)?.bounds || row.bounds;
    drawRect(rectangle(box), null, '#fff2b0');
  }
  const [spanWidth, spanDepth] = facilityDimensions(bounds);
  context.fillStyle = '#dbe8ef'; context.font = '600 13px system-ui'; context.textAlign = 'center';
  context.fillText('N  ·  ' + formatFacilityMeasure(spanWidth) + ' m', x((bounds.min.x + bounds.max.x) / 2), y(bounds.min.z) - 9);
  context.translate(x(bounds.min.x) - 10, y((bounds.min.z + bounds.max.z) / 2));
  context.rotate(-Math.PI / 2); context.fillText(formatFacilityMeasure(spanDepth) + ' m', 0, 0);
  context.restore();
  return {regions, perimeterChanged};
}
