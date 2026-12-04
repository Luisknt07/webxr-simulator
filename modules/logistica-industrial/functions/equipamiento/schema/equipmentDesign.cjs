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

// Applications describe the mechanisms actually simulated by these library entries.
const applications = {
  'articulated-general':['Manipular y orientar cargas','Celdas de transferencia y paletizado',['pick-place','palletize']],
  palletizer:['Apilar cajas por capas','Salida de línea y formación de pallets',['palletize','pick-place']],
  scara:['Transferir piezas en un plano','Mesas de montaje y alimentación',['pick-place']],
  delta:['Clasificar piezas ligeras','Picking sobre transportadores',['pick-place']],
  collaborative:['Manipular piezas ligeras','Puestos de montaje y transferencia',['pick-place']],
  selective:['Acceder a cada pallet','Pasillos de almacenamiento selectivo'],
  'double-deep':['Almacenar dos pallets a fondo','Reservas con equipo de doble alcance'],
  'drive-in':['Agrupar pallets en calles','Almacén compacto por lote'],
  'forklift-electric-4w':['Elevar y trasladar pallets','Muelles y pasillos de almacenamiento'],
  'reach-truck':['Colocar pallets en altura','Pasillos de estanterías'],
  stacker:['Apilar cargas paletizadas','Recepción y estanterías bajas'],
  'pallet-truck-manual':['Trasladar pallets a nivel de piso','Muelles y preparación de pedidos'],
  'pallet-truck-electric':['Motorizar el traslado a nivel de piso','Muelles y recorridos de expedición'],
  'parallel-gripper':['Sujetar la pieza por sus lados','Muñeca del robot de manipulación'],
  'vacuum-single':['Tomar una superficie plana','Muñeca del robot de transferencia'],
  'vacuum-area':['Distribuir el agarre por vacío','Muñeca del robot de paletizado'],
  forks:['Sostener la carga por debajo','Muñeca del robot de manutención']
};
function application(model) {
  const [use,where] = applications[model?.nativeVariant || model?.mechanism] || [];
  return {use,where};
}
function hasCustomJointTravel(config) {
  if (!config.jointLimitsJson || config.jointLimitsJson === '[]') return false;
  // Authored installations can store the full native travel just to specify a
  // starting pose. Only narrowed travel is a constraint on the replacement.
  const standard = robots.getJointDefinitions({...config,jointLimitsJson:'[]'});
  return robots.getJointDefinitions(config).some((joint,i) =>
    joint.min !== standard[i].min || joint.max !== standard[i].max);
}
function replacementReason(kind, base, model) {
  const spec = specialists[kind];
  if (!spec?.models.includes(model)) return 'El modelo pertenece a otra tipología de equipo.';
  const current = spec.variant(base);
  if (current === model.nativeVariant) return '';
  const next = spec.defaults(model.nativeVariant);
  if (kind === 'robot') {
    const operation = base.operation || robots.defaults(current).operation;
    if (!applications[model.nativeVariant][2].includes(operation) ||
        ['mobileManipulator','mobileSorter','amr','agv','shuttle'].includes(base.family)) {
      return 'El modelo no realiza la operación de esta estación.';
    }
    if (next.reach < base.reach || next.payloadKg < base.payloadKg)
      return 'El alcance o la capacidad del modelo es inferior al requisito del puesto.';
    if (['maxProductWidth','maxProductHeight','maxProductDepth'].some(k => next[k] < base[k]))
      return 'El modelo admite productos más pequeños que los configurados.';
    if (next.family !== base.family && (base.taskEnabled || base.taskProgramJson || hasCustomJointTravel(base)))
      return 'El programa o los límites articulares del puesto requieren la cinemática instalada.';
  } else if (kind === 'vehicle') {
    const freeHandling = base.mode === 'manual' && vehicles.training.parse(base).length === 0;
    const requiredLift = freeHandling
      ? Math.max(base.initialLift || 0, ...vehicles.parseWaypoints(base).map(point => point.lift || 0))
      : base.maxLift;
    if (next.maxLift < requiredLift)
      return 'El puesto exige una elevación de '+requiredLift+' m y este modelo alcanza '+next.maxLift+' m.';
    if (next.payloadKg < base.payloadKg || (base.maxReach || 0) > (next.maxReach || 0))
      return 'El puesto requiere mayor capacidad de carga o alcance.';
    if (!spec.models.some(m => m.nativeVariant === current))
      return 'El vehículo instalado requiere una función específica sin equivalencia registrada.';
  } else {
    const installed = racks.definition(current), rack = racks.definition(model.nativeVariant);
    if (!installed || installed.acceptedLoad !== rack.acceptedLoad || installed.policy !== rack.policy ||
        installed.mechanism !== rack.mechanism || installed.pickFace !== rack.pickFace ||
        installed.requiresReach !== rack.requiresReach)
      return 'El acceso a las cargas, el equipo de manutención o la rotación de inventario cambiaría.';
  }
  return '';
}
function compatibleModels(kind, base) {
  return specialists[kind]?.models.filter(model => !replacementReason(kind,base,model)) || [];
}
function compatibleTools(config) {
  if(!['pick-place','palletize'].includes(config.operation)||config.tool==='platform') return [];
  return tools;
}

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
  if (edit.model && !edit.add) {
    const reason = replacementReason(edit.kind,base,model);
    if (reason) throw new Error('Reemplazo incompatible. '+reason);
  }
  if (model && specialist.variant(base) !== model.nativeVariant) {
    Object.assign(config,specialist.defaults(model.nativeVariant));
    // These describe this installation, independently of the replacement machine.
    for (const key of ['enabled','running','powered','withPanel','mode','sourceId','targetId','outputId','outputPort','delivery','waypointsJson','routeLoop','trainingTasksJson','taskProgramJson','taskEnabled','rackAisleCode','rackRowCode','rackAssignments']) {
      if (Object.hasOwn(base,key)) config[key] = base[key];
    }
    if (edit.kind === 'vehicle') {
      for (const key of ['naturalHandling','initialLift']) if (Object.hasOwn(base,key)) config[key] = base[key];
    }
    if (edit.kind === 'robot') {
      for (const key of ['operation','tool','catalogueToolId','toolMassKg','acceptedTypes','requireKnownMass','maxProductWidth','maxProductDepth','maxProductHeight','destinationRulesJson'])
        if (Object.hasOwn(base,key)) config[key] = base[key];
      if (base.family === config.family && base.jointLimitsJson) config.jointLimitsJson = base.jointLimitsJson;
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
    if(!compatibleTools(config).some(t=>t.id===edit.tool))throw new Error('La herramienta no sirve para la operación de este puesto.');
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
function recommend(kind, config, installed = config) {
  const options = compatibleModels(kind,config).filter(m => m.nativeVariant !== specialists[kind].variant(installed));
  if (!options.length) return 'La biblioteca no tiene otro modelo compatible con la tarea y la capacidad de este puesto.';
  return options.map(m => {const {use,where}=application(m);return m.title+' · '+use+'. Uso habitual en '+where.toLowerCase()+'.';}).join(' ');
}
module.exports = {specialists,tools,allModels,byId,empty,plan,amend,configure,application,replacementReason,compatibleModels,compatibleTools,recommend,normalizeText};
