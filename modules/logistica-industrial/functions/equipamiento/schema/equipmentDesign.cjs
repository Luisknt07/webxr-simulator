'use strict';

const catalog = require('./equipmentCatalog.cjs');
const robots = require('../../robots/schema/robots.js');
const vehicles = require('../../montacargas/schema/vehicles.js');
const racks = require('../../almacenamiento/schema/warehouseRacks.js');

const models = (group, names) => names.map(name => catalog.definition('equipment.' + group + '.' + name));
const field = (key, label, unit, min, max, step) => ({key, label, unit, min, max, step});
// Each specialist declares the native models and the properties it can author.
// The tablet and language interface use the same catalogue and limits.
const specialists = {
  robot: {
    title: 'Robot', models: models('robot', ['articulated','four-axis-palletizer','scara','delta','collaborative']),
    fields: [field('speed','Velocidad','m/s',0.05,3,0.05), field('reach','Alcance','m',0.3,6,0.1), field('cycleTime','Ciclo','s',0.2,120,0.2)],
    defaults: robots.defaults, variant: c => c.variant
  },
  palletQueue: {
    title: 'Estantería', models: models('storage', ['selective','double-deep','drive-in']),
    fields: [field('rackBays','Módulos','',1,6,1), field('rackLevels','Niveles','',1,6,1), field('rackMaxLoadKg','Carga por posición','kg',50,5000,50)],
    defaults: racks.defaults, variant: c => c.rackSystem
  },
  vehicle: {
    title: 'Manutención', models: models('vehicle', ['counterbalance','reach-truck','stacker','pallet-truck-manual','pallet-truck-electric']),
    fields: [field('speed','Avance','m/s',0.1,4,0.1), field('reverseSpeed','Retroceso','m/s',0.1,3,0.1)],
    defaults: vehicles.defaults, variant: c => c.variant
  }
};
const tools = models('tool', ['parallel-gripper','vacuum-single','vacuum-area','forks']);
const allModels = Object.values(specialists).flatMap(s => s.models);
const byId = new Map(allModels.map(model => [model.id, model]));
const plain = o => !!o && typeof o === 'object' && !Array.isArray(o);
const empty = () => ({version:1, name:'Diseño original', edits:[]});
const cleanId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,120}$/.test(id);
const normalizeText = text => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

function validateField(spec, key, value) {
  const f = spec.fields.find(row => row.key === key);
  if (!f || !Number.isFinite(value) || value < f.min || value > f.max || (f.step >= 1 && !Number.isInteger(value))) {
    throw new Error(f ? f.label + ' debe estar entre ' + f.min + ' y ' + f.max + ' ' + f.unit + '.' : 'Propiedad ajena al equipo.');
  }
  return Math.round(value * 1000) / 1000;
}
function plan(value) {
  if (value == null) return empty();
  if (!plain(value) || value.version !== 1 || !Array.isArray(value.edits) || value.edits.length > 16 ||
      typeof value.name !== 'string' || !value.name.trim() || value.name.length > 64) throw new Error('Diseño de escenario inválido.');
  const ids = new Set();
  const edits = value.edits.map(edit => {
    const spec = plain(edit) && Object.hasOwn(specialists,edit.kind) && specialists[edit.kind];
    if (!spec || !cleanId(edit.id) || ids.has(edit.id)) throw new Error('Equipo de diseño inválido o repetido.');
    ids.add(edit.id);
    const row = {id:edit.id, kind:edit.kind};
    if (edit.add === true) {
      if (!/^layout-unit-[a-z0-9-]+$/.test(edit.id) || !edit.at || !edit.model) throw new Error('Alta de equipo incompleta.');
      row.add = true;
    }
    if (edit.model != null) {
      if (!spec.models.some(m => m.id === edit.model)) throw new Error('Modelo incompatible con el equipo.');
      row.model = edit.model;
    }
    if (edit.tool != null) {
      if (row.kind !== 'robot' || !tools.some(t => t.id === edit.tool)) throw new Error('Herramienta incompatible.');
      row.tool = edit.tool;
    }
    if (edit.at != null) {
      if (!Array.isArray(edit.at) || edit.at.length !== 2 || !edit.at.every(n => Number.isFinite(n) && Math.abs(n) <= 500)) throw new Error('Posición fuera del plano.');
      row.at = edit.at.map(n => Math.round(n * 100) / 100);
    }
    if (edit.values != null) {
      if (!plain(edit.values)) throw new Error('Propiedades inválidas.');
      row.values = {};
      for (const key of Object.keys(edit.values).sort()) row.values[key] = validateField(spec,key,edit.values[key]);
    }
    if(edit.links != null){
      if(row.kind !== 'robot' || !plain(edit.links)) throw new Error('Conexión incompatible.');
      row.links = {};
      for(const key of Object.keys(edit.links).sort()){
        if(!['sourceId','outputId'].includes(key) || !cleanId(edit.links[key]) || edit.links[key] === row.id) throw new Error('Conexión de flujo inválida.');
        row.links[key] = edit.links[key];
      }
    }
    return row;
  });
  return {version:1,name:value.name.trim(),edits};
}
function configure(edit, base = {}) {
  const specialist = specialists[edit.kind], model = byId.get(edit.model);
  const config = {...base};
  if (model && specialist.variant(base) !== model.nativeVariant) {
    Object.assign(config,specialist.defaults(model.nativeVariant));
    // These describe this installation, independently of the replacement machine.
    for (const key of ['enabled','running','powered','withPanel','mode','sourceId','targetId','outputId','outputPort','delivery','waypointsJson','trainingTasksJson','taskProgramJson','taskEnabled','rackAisleCode','rackRowCode','rackAssignments']) {
      if (Object.hasOwn(base,key)) config[key] = base[key];
    }
    if (edit.kind === 'palletQueue') {
      config.acceptsPallets = true;
      const dimensions = ['rackBays','rackLevels','rackLevelHeight','rackSlotDepth','rackBaseHeight','rackMaxLoadKg','rackLevelLoadKg'];
      if (base.rackSystem !== 'drive-in' && model.nativeVariant !== 'drive-in') dimensions.push('rackColumns','rackBayWidth','rackBayWidths');
      for (const key of dimensions) if (Object.hasOwn(base,key)) config[key] = base[key];
    }
  }
  if (model) config.catalogueEquipmentId = model.id;
  if (edit.tool) {
    config.catalogueToolId = edit.tool;
    config.tool = tools.find(t => t.id === edit.tool).toolType;
  }
  Object.assign(config,edit.values,edit.links,{type:edit.kind});
  return config;
}
function amend(value, change) {
  const edits = value.edits.slice(), i = edits.findIndex(e => e.id === change.id);
  if (i < 0) edits.push(change);
  else {
    const previous = edits[i], merged = {...previous,...change};
    // Model-specific values should only carry over when editing the same model.
    if (change.model && change.model !== previous.model) delete merged.values;
    if (change.values) merged.values = {...merged.values,...change.values};
    if (change.links) merged.links = {...previous.links,...change.links};
    edits[i] = merged;
  }
  return plan({...value,edits});
}
function recommend(kind, config) {
  if (kind === 'robot') return config?.operation === 'palletize' ? 'Para apilar cajas prueba el paletizador de cuatro ejes y compara los ciclos completados.' : 'Para transferencias planas cortas prueba el SCARA. Para alcanzar puntos a distintas alturas, elige el articulado.';
  if (kind === 'palletQueue') return 'El rack selectivo da acceso directo a cada pallet. La doble profundidad concentra más posiciones y requiere alcance para la segunda fila.';
  return 'Una transpaleta manual sirve para traslados a nivel de piso. Para almacenar en altura utiliza un apilador o un montacargas retráctil.';
}
module.exports = {specialists,tools,allModels,byId,empty,plan,amend,configure,recommend,normalizeText};
