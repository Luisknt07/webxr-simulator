import * as THREE from 'three';
import spatialPanel from '../../../../../packages/render-three/src/SpatialPanel.cjs';
import bindDesktopPanelPointer from '../../../../../packages/render-three/src/DesktopPanelPointer.cjs';
import StationProgress from '../../../runtime/StationProgress.js';
import behaviorSchema from '../../../contracts/behaviors.js';
import DynamicDisplayResolution from '../../../../../packages/render-three/src/DynamicDisplayResolution.js';
import nativeIllustration from '../../presentacion/runtime/NativeTechnicalIllustration.js';

const WIDTH = 1024, HEIGHT = 576, PAGE_SIZE = 10, PREVIEW_LIMIT = 4;
const MAP = {x: 20, y: 116, width: 660, height: 364, right: 680, bottom: 480};
const MODEL = {x: 20, y: 156, width: 438, height: 326};
const MACHINE_TYPES = behaviorSchema.monitorEquipmentTypes;
const COLORS = {background: 'rgba(29,42,61,.83)', card: 'rgba(236,244,255,.065)', text: '#f3f7ff', dim: '#c5d2e4', cyan: '#9cebd9', green: '#8be5b7', amber: '#f5d58d', red: '#ffadb8'};
const COMMANDS = [['start', 'MARCHA', 'running'], ['stop', 'PARAR', 'running'], ['pause', 'PAUSA', 'paused'],
  ['powerOn', 'ENCENDER', 'powered'], ['powerOff', 'APAGAR', 'powered'], ['emergency', 'EMERGENCIA', 'emergency'],
  ['resetEmergency', 'REARMAR', 'emergency'], ['speedDown', '− VELOCIDAD', 'speed'], ['speedUp', '+ VELOCIDAD', 'speed']];
const AUTOMATIC_RACKS = ['lift', 'miniload', 'cube', 'carousel'];
const FLOW_LABELS = {start: 'LIBERAR FLUJO', stop: 'RETENER FLUJO', pause: 'PAUSAR FLUJO'};
const RACK_FIELD_LABELS = {rackBays: 'Módulos', rackLevels: 'Filas / niveles', rackColumns: 'Columnas por módulo',
  rackBayWidth: 'Ancho de módulo · m', rackSlotDepth: 'Paso de fondo · m', rackDepthSlots: 'Posiciones a fondo',
  rackLevelHeight: 'Separación entre niveles · m', rackBaseHeight: 'Altura del primer apoyo · m', rackMaxLoadKg: 'Carga por posición · kg',
  rackBanks: 'Filas móviles', rackAisleWidth: 'Ancho de pasillo · m', rackTransferHeight: 'Altura de transferencia · m'};
const QUICK_FIELD_LABELS = {initialCount: 'Cargas iniciales', interval: 'Intervalo de generación · s', outputInterval: 'Intervalo de despacho · s',
  maxLoad: 'Carga máxima · kg', clearance: 'Altura libre · m', parallelism: 'Puestos simultáneos', palletCapacity: 'Posiciones de pallet',
  maxStackHeight: 'Altura de apilado · m', releaseInterval: 'Tiempo de retiro · s', length: 'Longitud · m', width: 'Ancho · m'};
let nextMonitor = 0;
function visible(object) { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; }
function number(value) { return typeof value === 'number' && Number.isFinite(value) ? value : 0; }
function short(value, length = 46) { const text = String(value === undefined ? '—' : value); return text.length > length ? text.slice(0, length - 1) + '…' : text; }
function valueText(value) { return typeof value === 'boolean' ? value ? 'Sí' : 'No' : typeof value === 'number' ? Number.isInteger(value) ? String(value) : value.toFixed(2) : short(value && typeof value === 'object' ? JSON.stringify(value) : value, 66); }
function rawBehaviors(document, object) { return object.userData.editorBehaviors || object.userData.editorDefaultBehaviors || document.getBehaviors(object); }
function machineConfig(document, object) { return rawBehaviors(document, object).find(value => MACHINE_TYPES.includes(value.type)); }
function rackDefinition(config) { return config.type === 'palletQueue' && behaviorSchema.warehouseRacks.definition(config); }
function rackLayout(selected) { return selected.record?.components.palletQueue?.rack?.layout || behaviorSchema.warehouseRacks.layout(selected.config); }
function rackInformation(selected) {
  const {config, definition, height, length, width} = rackLayout(selected);
  const m = value => valueText(value) + ' m';
  const distribution = config.rackBays + ' módulos · ' + config.rackLevels + ' niveles · ' + config.rackColumns + ' columnas';
  return [
    ['Distribución', distribution], ['Posiciones a fondo', config.rackDepthSlots + ' por columna'],
    ...(definition.mechanism === 'mobile' ? [['Filas móviles', config.rackBanks]] : []),
    ['Frente × fondo × alto', [length, width, height].map(valueText).join(' × ') + ' m'],
    ['Primer apoyo', m(config.rackBaseHeight)], ['Entre niveles', m(config.rackLevelHeight)],
    ['Carga por posición', valueText(config.rackMaxLoadKg) + ' kg (simulados)'],
    ['Rotación', {direct: 'Acceso directo', fifo: 'FIFO · primera entrada, primera salida', lifo: 'LIFO · última entrada, primera salida'}[definition.policy]],
    ['Acceso', 'Carga ' + (definition.loadFace === 'rear' ? 'posterior' : 'frontal') + ' · retiro ' + (definition.pickFace === 'rear' ? 'posterior' : 'frontal')]];
}
function supportsCommand(selected, action, field) {
  const {config, record, variables} = selected;
  const rack = rackDefinition(config);
  if (rack && rack.mechanism !== 'mobile' && !AUTOMATIC_RACKS.includes(rack.mechanism)) return false;
  if (config.type === 'palletQueue' && !rack && !config.autoRelease && !(config.delivery === 'automatic' && config.outputId)) return false;
  if (config.type === 'conveyor' && config.drive && config.drive !== 'motor' && !['running', 'emergency'].includes(field)) return false;
  if (field === 'speed' && config.type !== 'conveyor') return false;
  if (config.type === 'vehicle') {
    if (behaviorSchema.vehicles.supports(config).manual && ['powered', 'emergency'].includes(field)) return false;
    if (action === 'pause' && config.mode === 'manual') return false;
  }
  return record ? record.writable.some(item => item.key === field) : Object.hasOwn(variables, field);
}
function controlLabel(targets, action, label) {
  if (targets.every(({config}) => config.type === 'conveyor' && config.drive && config.drive !== 'motor')) return FLOW_LABELS[action] || label;
  if (targets.length !== 1) return label;
  const config = targets[0].config;
  if (config.type === 'source') return {start: 'ACTIVAR ENTRADA', stop: 'DETENER ENTRADA', powerOn: 'HABILITAR FUENTE', powerOff: 'DESHABILITAR FUENTE'}[action] || label;
  if (config.type === 'palletQueue' && !rackDefinition(config)) return FLOW_LABELS[action] || {powerOn: 'HABILITAR SALIDA', powerOff: 'BLOQUEAR SALIDA'}[action] || label;
  if (config.type === 'vehicle') return {start: 'HABILITAR VEHÍCULO', stop: 'DETENER VEHÍCULO'}[action] || label;
  return label;
}
function controlTargets(entry, model) { return entry.moduleOnly ? model.records.filter(record => record.id === entry.selectedId) : model.records; }
function destinations(config) {
  const result = [config.outputId, config.branchId].filter(Boolean);
  if (config.type === 'robot' && behaviorSchema.robots && behaviorSchema.robots.parseDestinationRules) behaviorSchema.robots.parseDestinationRules(config).forEach(rule => result.push(rule.outputId));
  return Array.from(new Set(result));
}
function equipmentCommands(selected) {
  if (!selected) return [];
  const config = selected.config;
  if (config.type === 'source') return [['generate', 'GENERAR'], ['dispatch', 'DESPACHAR'], ['clearQueue', 'VACIAR COLA']];
  if (config.type === 'processor') return (config.requiresOperator ? [['operator', 'OPERARIO']] : []).concat(config.delivery === 'manual' ? [['dispatch', 'DESPACHAR']] : []);
  if (config.type === 'robot') return (config.mode === 'manual' ? [['cycle', 'SOLICITAR CICLO']] : []).concat([['home', 'VOLVER A ORIGEN']]);
  if (config.type === 'vehicle') {
    const capabilities = behaviorSchema.vehicles.supports(config);
    const handling = capabilities.hitch ? [['couple', 'ENGANCHAR'], ['uncouple', 'DESENGANCHAR']] : [['pickup', 'TOMAR CARGA'], ['release', 'DEPOSITAR']];
    return handling.concat([['parkingBrake', 'FRENO DE ESTACIONAMIENTO']], capabilities.manual ? [] : [['lights', 'LUCES'], ['horn', 'BOCINA']]);
  }
  if (config.type === 'conveyor' && config.mechanism === 'loading' && config.drive !== 'manual') return (
    (config.requiresOperator ? [['operator', 'OPERARIO']] : []).concat(config.loadingMode === 'manual' ? [['dispatch', 'SOLICITAR CICLO']] : []));
  if (config.type === 'palletQueue') {
    const rack = rackDefinition(config);
    if (rack) return (rack.mechanism === 'push-back' ? [['prepareRackInput', 'PREPARAR CARRIL DE CARGA']] : [])
      .concat(config.outputId ? [['dispatch', 'TRANSFERIR AL RECEPTOR']] : []);
    return (number(selected.variables.completePallets) > 0 ? [['dispatchPallet', 'RETIRAR ESTIBA COMPLETA']] : [])
      .concat(config.outputId ? [['dispatch', 'DESPACHAR']] : []);
  }
  return [];
}
function stateColor(variables, editing) { return editing ? COLORS.cyan : variables.emergency ? COLORS.red : variables.paused || variables.blocked || variables.transferBlocked || variables.full ? COLORS.amber : variables.powered === false || variables.running === false || variables.enabled === false ? COLORS.dim : COLORS.green; }
function helper(object) { Object.assign(object.userData, {editorRuntimeHelper: true, editorHelper: true, editorNonCollidable: true}); return object; }
function corners(bounds, matrix) {
  const points = [];
  for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) points.push(new THREE.Vector3(x, y, z).applyMatrix4(matrix));
  return points;
}
function hull(points) {
  const sorted = points.slice().sort((a, b) => a.x - b.x || a.z - b.z), cross = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  if (sorted.length < 3) return sorted;
  const half = values => { const result = []; values.forEach(point => { while (result.length > 1 && cross(result[result.length - 2], result[result.length - 1], point) <= 1e-9) result.pop(); result.push(point); }); return result; };
  return half(sorted).slice(0, -1).concat(half(sorted.slice().reverse()).slice(0, -1));
}
function footprint(object) {
  const points = []; let count = 0; object.updateWorldMatrix(true, true);
  object.traverse(node => {
    if (!node.geometry || !visible(node) || node.userData.editorHelper || node.userData.editorRuntimeHelper || count++ >= 160) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    if (node.geometry.boundingBox && !node.geometry.boundingBox.isEmpty()) points.push(...corners(node.geometry.boundingBox, node.matrixWorld));
  });
  return hull(points);
}
function productOutline(product, type) {
  if (!['drum', 'bottle'].includes(type)) return hull(corners(product.bounds, product.object.matrixWorld));
  const bounds = product.bounds, center = bounds.getCenter(new THREE.Vector3()), radius = bounds.getSize(new THREE.Vector3()).multiplyScalar(.5), points = [];
  for (const y of [bounds.min.y, bounds.max.y]) for (let index = 0; index < 32; index++) {
    const angle = index * Math.PI / 16; points.push(new THREE.Vector3(center.x + Math.cos(angle) * radius.x, y, center.z + Math.sin(angle) * radius.z).applyMatrix4(product.object.matrixWorld));
  }
  return hull(points);
}
function duration(value) { const seconds = Math.max(0, number(value)); return seconds >= 60 ? (seconds / 60).toFixed(1) + ' min' : seconds.toFixed(seconds > 0 && seconds < 1 ? 2 : 1) + ' s'; }
function stateName(value) {
  return {busy: 'Trabajo útil', idle: 'Ocio / espera', setup: 'Preparación', blocked: 'Bloqueada', down: 'Apagada / detenida', paused: 'Pausa',
    queued: 'En cola', processing: 'En proceso', available: 'Disponible', stored: 'Almacenada', held: 'En mano',
    input: 'Entrada', output: 'Salida', transport: 'En transporte', waiting: 'En espera', receive: 'Recepción', actuating: 'Actuación', transfer: 'En transferencia'}[String(value).toLowerCase()] || value;
}
function equipmentInformation(selected, measured) {
  const {config, variables: v} = selected, capacity = measured?.capacity;
  const rows = [['ID', selected.id], ['Tipo / modo', machineName(config)],
    ['Estado', stateName(measured?.state || v.state || (v.running ? 'En marcha' : 'Detenido'))]];
  const m = value => valueText(value) + ' m';
  const seconds = value => valueText(value) + ' s';
  const delivery = config.delivery === 'automatic' ? 'Automática' : 'Manual';
  const operator = config.requiresOperator ? v.operatorAvailable ? 'Disponible' : 'Requerido / no disponible' : 'No requerido';
  if (config.type === 'conveyor') {
    rows.push(['Accionamiento', {motor: 'Motorizado', gravity: 'Por gravedad', manual: 'Manual'}[config.drive]],
      ['Longitud × ancho', m(config.length) + ' × ' + m(config.width)], ['Velocidad medida', valueText(v.actualSpeed) + ' m/s'],
      ['Cargas en tránsito', number(v.inFlight)]);
    if (config.drive === 'motor') rows.push(['Consigna', valueText(v.speed ?? config.speed) + ' m/s']);
    if (config.mechanism === 'loading') rows.push(['Operario', operator]);
  } else if (config.type === 'source') {
    rows.push(['Cola de productos', valueText(v.queued) + ' / ' + valueText(config.capacity)], ['Siguiente producto', v.nextProduct || 'Cola vacía'],
      ['Generación', v.autoGenerate ? 'Cada ' + seconds(v.interval ?? config.interval) : 'Manual'], ['Entrega', delivery], ['Unidades generadas', number(v.generatedUnits)]);
  } else if (config.type === 'processor') {
    rows.push(['Ciclo / preparación', seconds(v.processTime ?? config.processTime) + ' / ' + seconds(v.setupTime ?? config.setupTime)], ['Operario', operator],
      ['Cargas simultáneas', config.parallelism], ['Colas de entrada / salida', number(v.queued) + ' / ' + number(v.outputQueued)],
      ['Unidades procesadas', number(v.completedUnits)], ['Entrega', delivery]);
  } else if (config.type === 'palletQueue') {
    rows.push(['Inventario actual', valueText(v.queuedUnits) + ' u · ' + valueText(v.queued) + ' cargas'],
      ['Estibas completas', valueText(v.completePallets) + ' / ' + valueText(config.palletCapacity)],
      ['Distribución', config.layoutMode === 'fit' ? 'Por dimensiones · hasta ' + config.layers + ' capas' : config.columns + ' × ' + config.rows + ' × ' + config.layers + ' por estiba'],
      ['Capacidad de almacenamiento', valueText(capacity?.configured ?? config.capacity) + ' cargas'],
      ['Estibas retiradas', number(v.dispatchedPallets)], ['Retiro automático', config.autoRelease ? config.releasePolicy === 'stockFull' ? 'Al completar todas las estibas' : 'Al completar una estiba' : 'Desactivado']);
  } else if (config.type === 'robot') {
    rows.push(['Secuencia', v.phaseText || 'Disponible al ejecutar'], ['Herramienta / operación', config.tool + ' / ' + config.operation],
      ['Carga / capacidad', valueText(v.loadKg) + ' / ' + valueText(config.payloadKg) + ' kg'], ['Alcance nominal', m(config.reach)],
      ['Ciclo / preparación', seconds(config.cycleTime) + ' / ' + seconds(config.setupTime)],
      ['Recogida / receptor', short(config.sourceId || 'Sin vincular', 25) + ' → ' + short(config.outputId || 'Sin vincular', 25)],
      ['TCP local (m)', [v.tcpX, v.tcpY, v.tcpZ].map(value => number(value).toFixed(2)).join(' / ')], ['Interbloqueo', v.faultLabel || v.fault || 'Sin alarma']);
  } else if (config.type === 'vehicle') {
    const capabilities = behaviorSchema.vehicles.supports(config);
    rows.push(['Modo de conducción', config.mode === 'automatic' ? 'Ruta automática' : 'Manual'],
      ['Velocidad medida', valueText(v.actualSpeed) + ' m/s'], ['Carga / capacidad efectiva', valueText(v.loadKg) + ' / ' + valueText(v.capacityKg ?? config.payloadKg) + ' kg'],
      ['Distancia recorrida', m(number(v.distance))], ['Freno de estacionamiento', v.parkingBrake ? 'Accionado' : 'Liberado']);
    if (capabilities.lift) rows.push(['Altura de elevación', m(number(v.lift)) + ' / ' + m(config.maxLift)]);
    if (capabilities.reach) rows.push(['Alcance de horquillas', m(number(v.reach))]);
    if (capabilities.hitch) rows.push(['Remolque', v.trailerId ? 'Enganchado' : 'Desenganchado']);
    if (config.mode === 'automatic' && v.missionStatus) rows.push(['Misión', v.missionStatus]);
    if (v.warning) rows.push(['Aviso', v.warning]);
  }
  return rows;
}
function machineName(config) {
  const definition = config.type === 'conveyor' ? behaviorSchema.conveyorEquipment.resolveVariant(config) :
    config.type === 'robot' ? behaviorSchema.robotEquipment && behaviorSchema.robotEquipment.resolveVariant(config) :
    config.type === 'vehicle' ? behaviorSchema.vehicleEquipment && behaviorSchema.vehicleEquipment.getDefinition(config.variant) : rackDefinition(config);
  return definition ? definition.name : config.type === 'source' ? 'Generador / cola FIFO' : config.type === 'processor' ?
    {combiner: 'Combinador', separator: 'Separador', processor: 'Procesador'}[config.mode] || 'Procesador' : config.type === 'palletQueue' ? 'Almacén temporal de estibas' : config.type;
}
function equipmentTitle(selected) {
  return rackDefinition(selected.config) ? machineName(selected.config) + ' · ' + behaviorSchema.warehouseRacks.addressPrefix(selected.config) : selected.object.name;
}
function inside(point, polygon) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.z > point.z) !== (b.z > point.z) && point.x < (b.x - a.x) * (point.z - a.z) / (b.z - a.z) + a.x) result = !result;
  }
  return result;
}
function operation(config) {
  if (config.type === 'vehicle') return 'Conducción manual o ruta configurada con aceleración, dirección, frenado y mecanismos de carga. La entrada de horquillas necesita alineación y una carga compatible. Capacidad nominal didáctica ' + config.payloadKg + ' kg; consulta la capacidad efectiva al elevar o extender. No sustituye una tabla de carga certificada.';
  if (config.type === 'robot') {
    const task = {'pick-place': 'Recoge una carga existente y la deposita en el receptor.', process: 'Aproxima la boquilla, opera sobre la carga en su estación y se retira sin transportarla.',
      palletize: 'Recoge cajas y entrega al almacén, que gobierna el patrón y las capas.', transport: 'Transporta una carga entre estaciones por la ruta configurada.'}[config.operation];
    return (task || 'Ejecuta su secuencia cinemática.') + ' Ciclo mínimo ' + config.cycleTime + ' s; preparación ' + config.setupTime + ' s. ' +
      (config.mode === 'manual' ? 'El panel solicita cada ciclo.' : 'Inicia ciclos automáticamente mientras haya carga.') +
      ' Comprueba alcance, masa declarada y disponibilidad del destino. Una parada conserva la carga. No simula fuerzas ni navegación SLAM.';
  }
  if (config.type === 'source') return (config.autoGenerate ? 'Genera cargas cada ' + config.interval + ' s. ' : 'Recibe y genera cargas a solicitud del operador. ') +
    'Conserva una cola limitada a ' + config.capacity + ' cargas. Salida ' + (config.delivery === 'automatic' ? 'automática hacia un receptor disponible.' : 'manual mediante recogida o despacho.');
  if (config.type === 'processor') return (config.mode === 'combiner' ? 'Combina entradas en una carga.' : config.mode === 'separator' ? 'Separa una carga en varias salidas.' : 'Procesa cada carga aceptada.') + ' Ciclo ' + config.processTime + ' s; setup ' + config.setupTime + ' s. ' + (config.requiresOperator ? 'Requiere un operario disponible.' : 'No requiere operario.') + ' Una salida ocupada conserva la carga.';
  if (config.type === 'palletQueue') {
    const rack = rackDefinition(config);
    if (rack) return rack.description + (rack.requiresReach ? ' Usa equipo de doble alcance para las posiciones traseras.' : '');
    return 'Almacena hasta ' + config.capacity + ' cargas en ' + config.palletCapacity + ' estibas. Conserva la identidad de cada carga. El retiro manual respeta las cajas superiores. La salida automática espera al receptor.';
  }
  const mechanism = {zones: 'Acumula por zonas y retiene cuando la siguiente está ocupada.', liftTransfer: 'Centra, eleva y transfiere sólo cuando el receptor está disponible.', turntable: 'Centra la carga, gira la mesa y confirma la salida.', pusher: 'El empujador desvía la carga y vuelve a su posición inicial.', steer: 'Orienta las ruedas hacia la salida seleccionada.', distributor: 'Clasifica mediante reglas y confirma el receptor antes de liberar.', merge: 'Reserva el cruce para unir entradas sin superponer cargas.', elevator: 'Recibe, eleva, entrega y regresa al nivel de entrada.', loading: 'Puesto de carga temporizado con liberación según su modo de operación.'}[config.mechanism];
  const drive = {gravity: ' Movimiento cinemático por pendiente e impulso de entrada.', manual: ' La carga avanza por intervención del operador.'}[config.drive] || ' Consigna ' + config.speed + ' m/s.';
  return (mechanism || 'Transporta sobre la trayectoria y superficie configuradas.') + drive + ' Los sensores de presencia detectan ocupación; no miden calidad real.';
}
function partDescription(name) {
  const descriptions = [
    [/bastidor|soporte|apoyo|pedestal/i, 'Estructura portante y apoyo nivelable del equipo.'],
    [/rodillo|cinta|banda/i, 'Superficie de apoyo y transporte de las cargas.'],
    [/motor|reductor|transmisión/i, 'Accionamiento que transmite el movimiento al transporte.'],
    [/sensor|célula|baliza/i, 'Detección de presencia o señalización del estado simulado.'],
    [/panel|armario/i, 'Protege los mandos y presenta los indicadores del equipo.'],
    [/cabezal|actuador|carro/i, 'Mecanismo móvil asociado al ciclo o a la transferencia.'],
    [/estiba|pallet|bahía/i, 'Posición física de almacenamiento; el retiro respeta el apoyo de las cargas.'],
    [/celda|proceso/i, 'Zona de trabajo que recibe, procesa y entrega las cargas.']
  ];
  const match = descriptions.find(([pattern]) => pattern.test(name)); return match ? match[1] : 'Componente presente en el modelo editable.';
}

function equipmentParts(selected) {
  if(selected.config.type==='palletQueue'){
    let structural=false;selected.object.traverse(node=>{if(node.userData.warehouseRackStructure)structural=true;});
    if(structural)return[
      {id:'rack-frame',name:'Bastidores y anclajes',roles:['frame'],match:['bastidores de estantería'],function:'Montantes, arriostramientos y apoyos estructurales.'},
      {id:'rack-beams',name:'Largueros y brazos',roles:['beam'],match:['largueros y brazos'],function:'Vigas que soportan cada posición de carga.'},
      {id:'rack-guides',name:'Guías y rodillos',roles:['steel'],match:['acero de guías'],function:'Guiado y apoyo de las cargas en el sistema.'},
      {id:'rack-decks',name:'Entrepaños y bandejas',roles:['deck'],match:['entrepaños y bandejas'],function:'Superficies y bandejas de almacenamiento.'},
      {id:'rack-guards',name:'Protecciones',roles:['guard'],match:['protecciones de seguridad'],function:'Protección de los apoyos de la estructura.'},
      {id:'rack-rails',name:'Carriles y mecanismos',roles:['dark'],match:['carriles y mecanismos'],function:'Elementos móviles y guías del sistema configurado.'},
      {id:'rack-addresses',name:'Ubicaciones y códigos',roles:['label','ink'],match:['placas de ubicación','códigos de ubicación'],function:'Identificadores de pasillo, módulo, nivel y posición.'}
    ].filter(part=>{let found=false;selected.object.traverse(node=>{if((part.roles||[]).includes(node.userData.industrialMaterialPart))found=true;});return found;});
  }
  if (selected.config.type === 'vehicle' && behaviorSchema.vehicleEquipment) {
    const definition = behaviorSchema.vehicleEquipment.getDefinition(selected.config.variant);
    if (definition) return definition.components.map((name, index) => ({id: 'vehicle-part-' + index, name, match: [name], function: partDescription(name)}));
  }
  const registry = selected.config.type === 'robot' ? behaviorSchema.robotEquipment : behaviorSchema.conveyorEquipment;
  const definition = ['conveyor', 'robot'].includes(selected.config.type) && registry && registry.resolveVariant(selected.config);
  if (definition) return definition.parts.filter(part => {
    let found = false; selected.object.traverse(node => { if (visible(node) && !node.userData.editorRuntimeHelper && (part.match || []).some(match => (node.name || '').toLowerCase().includes(match.toLowerCase()))) found = true; }); return found;
  });
  const names = new Set(); selected.object.traverse(node => { if (visible(node) && node.name && node.children.length && !node.userData.editorRuntimeHelper && node !== selected.object && !node.userData.editorPrefabKey) names.add(node.name); });
  return Array.from(names).slice(0, 100).map((name, index) => ({id: 'part-' + index, name, match: [name], function: partDescription(name)}));
}

// Shared read-only native illustration. Anatomy projection is a small common
// capability; the optional design workbench and its painter stay unloaded.
function previewMeshes(object, options) { return nativeIllustration.capture(object, options); }
function previewModel(meshes, parts, turn = 0, mode = 'isometric', options) { return nativeIllustration.build(meshes, parts, turn, mode, options); }

/** World-space, ray-operated HMI. Simulation remains the sole source of machine
 * state; canvases, hit regions and render resources never enter the document. */
export default class LineMonitorSystem {
  constructor(ctx, document, simulation, options = {}) {
    this.ctx = ctx; this.document = document; this.simulation = simulation;
    this.extension=options.extension||null;
    this.quickEditor = options.quickEditor;
    this.progress = new StationProgress(this);
    this.entries = new Map(); this.roomId = null;
    this.inventory = []; this.inventoryStamp = []; this.inventoryDirty = true; this.scanElapsed = 1;
    this.prefix = 'industrial-line-monitor-' + (++nextMonitor) + '-';
    this.previewCache = new Map(); this.previewClock = 0; this.stats = {draws: 0, previewBuilds: 0, previewBuildMilliseconds: 0, peakPreviewBuildMilliseconds: 0};
    if (ctx.renderer?.getContext && ctx.camera && ctx.scene) {
      this.hologram = nativeIllustration.createHologram(ctx.scene);
      this.hologramEye = new THREE.Vector3(); this.hologramLook = new THREE.Vector3(); this.hologramOffset = new THREE.Vector3();
    }
    this.displayResolution = new DynamicDisplayResolution(ctx, WIDTH, HEIGHT);
  }

  invalidate() { this.inventoryDirty = true; this.entries.forEach(entry => { entry.dirty = true; }); }

  targetId(entry) { return !entry.config.targetId || entry.config.targetId === 'self' ? entry.owner.userData.editorId : entry.config.targetId; }

  editorOwnerForScreen(screen) {
    const owner = screen?.parent?.parent, entry = this.entries.get(owner);
    return entry?.editing && (screen === entry.plane || screen === entry.backPlane) ? owner : null;
  }

  owners(roomId, delta) {
    this.scanElapsed += Math.max(0, number(delta));
    const history = this.document.undoStack || [], redo = this.document.redoStack || [];
    const stamp = [this.document.objects && this.document.objects.size, history[history.length - 1], redo[redo.length - 1], this.document.loadGeneration];
    if (this.inventoryDirty || stamp.some((value, index) => value !== this.inventoryStamp[index]) || !this.document.objects && this.scanElapsed >= .25) {
      this.inventory = this.document.getObjects(roomId).filter(owner => rawBehaviors(this.document, owner).some(value => value.type === 'lineMonitor'));
      this.inventoryStamp = stamp; this.inventoryDirty = false; this.scanElapsed = 0;
    }
    return this.inventory;
  }

  create(owner, config) {
    const dom = this.ctx.document || (typeof document !== 'undefined' ? document : null);
    if (!dom || !dom.createElement) return null;
    const canvas = dom.createElement('canvas'); canvas.width = 256; canvas.height = 128;
    const drawing = canvas.getContext && canvas.getContext('2d'); if (!drawing) return null;
    const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding;
    texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = true;
    const capabilities = this.ctx.renderer && this.ctx.renderer.capabilities;
    texture.anisotropy = Math.min(4, capabilities && capabilities.getMaxAnisotropy ? capabilities.getMaxAnisotropy() : 1);
    const material = spatialPanel.material(texture,{polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
    const geometry = spatialPanel.geometry(.98,.98,.028);
    const frame = helper(new spatialPanel.SpatialPanelFrame());
    owner.add(frame);
    const plane = helper(new THREE.Mesh(geometry, material));
    plane.name = 'Monitor de línea · pantalla privada'; plane.position.z = .516; frame.add(plane);
    const backPlane = helper(new THREE.Mesh(geometry, material));
    backPlane.name = 'Monitor de línea · pantalla posterior'; backPlane.position.z = -.516; backPlane.rotation.y = Math.PI; frame.add(backPlane);
    plane.userData.spatialPanelResizeArea = backPlane.userData.spatialPanelResizeArea = {width:.055,height:.07,anchorOpposite:true};
    // Each outward-facing plane uses the same unmodified UVs. Rotating the rear
    // geometry preserves readable text and identical button coordinates there.
    const shell=owner.isMesh&&owner.geometry&&/^Box/.test(owner.geometry.type)?owner:owner.userData.editorDescriptor&&owner.userData.editorDescriptor.type==='box'?owner.children.find(o=>o.isMesh&&o.geometry&&/^Box/.test(o.geometry.type)&&!o.userData.editorRuntimeHelper):null,originalMaterial=shell&&shell.material,hiddenMaterial=originalMaterial&&[].concat(originalMaterial).map(m=>{const clone=m.clone();clone.visible=false;return clone;});if(hiddenMaterial)shell.material=Array.isArray(originalMaterial)?hiddenMaterial:hiddenMaterial[0];
    const extension = this.extensionFor(config, owner);
    const entry = {owner, config, canvas, drawing, texture, frame, grip:new spatialPanel.SpatialPanelGrip(frame), plane, backPlane, planes: [plane, backPlane], selectedId: config.targetId, extension, page: extension?extension.pageId:config.stationView==='station'?'control':'diagram', detailPage: 0, eventPage: 0, analysisPage: 0, equipmentPage: 0, equipmentOffset: 0,
      moduleOnly: config.stationView==='station'||config.stationView==='packing', focused: false, selectedProductId: null, previewPart: '', preview: null, regions: [], presses: new Map(), dirty: true, elapsed: 0, editing: true, active: false, notice: '', signature: '', model: null};
    const state = {colliderMesh: entry.planes, handTouchable: true, controller: 'both', raycaster: true, consumeSelect: true, mergeSelection: true, captureSelect: true,
      isSelectable: (hit, controller) => this.valid(entry, hit, controller),
      onHover:(hit,pressed,controller)=>this.hover(entry,hit,controller),onHoverLeave:(hit,pressed,controller)=>this.hover(entry,null,controller),
      onSelectStart: (hit, controller) => this.press(entry, hit, controller),
      onSelectEnd: (hit, controller) => this.release(entry, controller),
      onSelectCancel: (hit, controller) => this.release(entry, controller, true)};
    entry.shell=shell;entry.originalMaterial=originalMaterial;entry.hiddenMaterial=hiddenMaterial;entry.retiredSupports=[];
    // Older snapshots may still carry generated hardware for this monitor.
    // Keep the current display attached without changing the saved room.
    if(/^Supervisión · dashboard/.test(owner.name)&&this.document.getObjects){
      for(const object of this.document.getObjects(owner.userData.editorRoom||this.roomId)){
        const oldCabinet=extension&&object.name==='Puesto de operación · carcasa del monitor';
        const ceilingHardware=/^Supervisión · (tirante de techo|anclaje superior) del monitor$|^Puesto de operación · brazo lateral [12]$/.test(object.name);
        if((!oldCabinet&&!ceilingHardware)||object.userData.editorDescriptor?.type!=='box')continue;
        const record={object,nonCollidable:object.userData.editorNonCollidable,materials:new Map()};object.userData.editorNonCollidable=true;
        object.traverse(mesh=>[].concat(mesh.material||[]).forEach(material=>{if(!record.materials.has(material))record.materials.set(material,material.visible);material.visible=false;}));entry.retiredSupports.push(record);
        if(oldCabinet&&Math.abs(owner.scale.z)>.02)plane.position.z=backPlane.position.z+.018/Math.abs(owner.scale.z);
      }
      if(entry.retiredSupports.length&&this.ctx.collisionWorld&&this.ctx.collisionWorld.invalidate)this.ctx.collisionWorld.invalidate();
    }
    const bar = entry.bar = new spatialPanel.SpatialPanelBar({document:dom,frame,faces:[plane,backPlane],
      title:config.title || 'Monitor de producción',width:.43,height:.102,y:-.59});
    entry.planes.push(...bar.planes);
    entry.name = this.prefix + owner.userData.editorId; entry.state = state;
    const input = this.ctx.raycontrol;
    if (input && input.addState) input.addState(entry.name, state);
    this.entries.set(owner, entry);
    if (!this.unbindPointer) this.unbindPointer = bindDesktopPanelPointer(this.ctx,this.entries,(item,hit,input)=>this.valid(item,hit,input), {
      at: (item,uv,hit) => spatialPanel.panelControl(hit)?.id || this.regionAt(item,uv)?.key,
      activate: (item,hit,input) => { this.press(item,hit,input); this.release(item,input); }
    });
    return entry;
  }

  valid(entry, hit, controller) {
    const face = hit && (hit.actualObject || hit.object);
    if (!this.simulation.running || entry.editing || !visible(entry.owner) || !hit || !hit.uv || hit.distance > 6 || !entry.planes.includes(face) || !face.visible) return false;
    const input = this.ctx.raycontrol;
    if (input && input.enabled === false) return false;
    const origin = hit.direct && hit.origin || (this.simulation.interactionOrigin ? this.simulation.interactionOrigin(controller) : controller && controller.getWorldPosition(new THREE.Vector3()));
    face.updateWorldMatrix(true, false);
    if (origin && face.worldToLocal(origin.clone()).z <= 0) return false;
    return !this.simulation.validInteraction || this.simulation.validInteraction(entry.owner, hit, controller, true);
  }

  release(entry, controller, cancelled = false) { entry.grip?.end(controller,cancelled); if (entry.presses.delete(controller)) entry.dirty = true; }
  confirmButton(entry, key) { entry.pressFeedback = {key, until: this.previewClock + .42}; }
  buttonConfirmed(entry, key) {
    return entry.pressFeedback?.key === key && entry.pressFeedback.until > this.previewClock || Array.from(entry.presses.values()).includes(key);
  }
  regionAt(entry,uv) {
    if (!uv) return null;
    const x = uv.x * WIDTH, y = (1 - uv.y) * HEIGHT;
    for (let index = entry.regions.length - 1; index >= 0; index--) {
      const item = entry.regions[index];
      if (x >= item.x && x <= item.x + item.width && y >= item.y && y <= item.y + item.height &&
          (!item.polygon || inside({x,z:y},item.polygon))) return item.disabled ? null : item;
    }
    return null;
  }

  hover(entry,hit,controller) {
    if (!entry.hovers) entry.hovers = new Map();
    const control = spatialPanel.panelControl(hit);
    entry.bar.hover(control,controller);
    const key = control ? null : this.regionAt(entry,hit?.uv)?.key;
    if (entry.hovers.get(controller) === key) return;
    if (key) entry.hovers.set(controller,key);
    else entry.hovers.delete(controller);
    entry.hoverDirty = true;
  }

  press(entry, hit, controller) {
    if (!this.valid(entry, hit, controller) || entry.presses.has(controller) || entry.grip?.gesture) return;
    const control = spatialPanel.panelControl(hit);
    if (control && entry.bar.activate(control,entry.grip)) {
      entry.dirty = true;
      this.simulation.pulse?.(controller,.13,18);
      return;
    }
    if (entry.grip && spatialPanel.hitHandle(hit,this.ctx.vrMode)) {
      if (entry.grip.begin(hit,controller,this.ctx.camera)) this.simulation.pulse?.(controller,.13,18);
      return;
    }
    const region = this.regionAt(entry,hit.uv);
    if (!region) return;
    const pressed = Array.from(entry.presses.values()).some(key => key === region.key);
    entry.presses.set(controller, region.key); entry.dirty = true;
    if (pressed) return; // One virtual button has one action until both hands release it.
    if (region.operation && entry.extension) {
      try {
        if (entry.extension.press(this, entry, region.operation) === false) return;
        this.confirmButton(entry, region.key);
        if (this.simulation.pulse) this.simulation.pulse(controller, .18, 25);
      } catch (error) { entry.notice = error.message; }
      return;
    }
    this.confirmButton(entry, region.key);
    if (this.simulation.pulse) this.simulation.pulse(controller, .18, 25);
    if (region.product) { entry.selectedProductId = region.product; return; }
    if (region.part !== undefined) { entry.previewPart = entry.previewPart === region.part ? '' : region.part; return; }
    if (region.key === 'preview-turn') { entry.previewTurn = (entry.previewTurn || 0) + 1; return; }
    if (region.node) { entry.selectedId = region.node; entry.selectedProductId = null; entry.previewPart = ''; entry.detailPage = 0; return; }
    if (region.key === 'view') { entry.focused = !entry.focused; return; }
    if (region.page) {
      entry.page = region.page;
      if (entry.quickDraft) entry.quickDraft.confirm = false;
      entry.notice = '';
      if (entry.page === 'progress') {
        entry.progressPage = 0;
        this.progress.run('status');
      }
      return;
    }
    if (region.key === 'quick-save') {
      entry.progressPage = 0;
      this.progress.run('save');
      return;
    }
    if (region.quickEdit) { this.editEquipment(entry, region); return; }
    if (region.rackAction) {
      const record = this.simulation.records.get(entry.selectedId), queue = record?.components.palletQueue, rack = queue?.rack;
      if (!rack) return;
      const {rackAction: action, value} = region;
      const allowed = action === 'openAisle' ? rack.definition.mechanism === 'mobile' && value < queue.config.rackBanks :
        AUTOMATIC_RACKS.includes(rack.definition.mechanism) && queue.items.some(item => item.palletIndex === value);
      if (allowed) this.equipmentCommand(entry, record.id, action, value);
      return;
    }
    if (region.saveId != null) { this.progress.run('resume',region.saveId); return; }
    if (region.analysis !== undefined) { entry.analysisPage = region.analysis; return; }
    if (region.equipment !== undefined) { entry.equipmentPage = region.equipment; entry.equipmentOffset = 0; entry.previewPart = ''; return; }
    if (region.key === 'machine-previous' || region.key === 'machine-next') {
      const ids = entry.model.records.map(record => record.id), current = ids.indexOf(entry.selectedId);
      entry.selectedId = ids[(current + (region.key === 'machine-next' ? 1 : -1) + ids.length) % ids.length]; entry.selectedProductId = null; entry.previewPart = ''; entry.equipmentOffset = 0; entry.detailPage = 0; return;
    }
    if (region.key === 'scope') { entry.moduleOnly = !entry.moduleOnly; return; }
    if (region.key === 'previous' || region.key === 'next') {
      const key = {events:'eventPage', analytics:'analysisPage', equipment:'equipmentOffset', stock:'stockPage', progress:'progressPage'}[entry.page] || 'detailPage';
      entry[key] = Math.max(0, (entry[key] || 0) + (region.key === 'next' ? 1 : -1)); return;
    }
    if (!region.action) return;
    if (region.targetId) {
      const selected = entry.model.records.find(record => record.id === region.targetId);
      if (equipmentCommands(selected).some(([action]) => action === region.action)) this.equipmentCommand(entry, selected.id, region.action);
      return;
    }
    const command = COMMANDS.find(([action]) => action === region.action);
    if (!command) return;
    const [action, , field] = command;
    const scope = entry.moduleOnly ? 'module' : entry.config.scope || 'line';
    const targetId = entry.moduleOnly ? entry.selectedId : this.targetId(entry);
    const targets = controlTargets(entry, entry.model);
    const supported = targets.filter(record => supportsCommand(record, action, field));
    if (!supported.length) return;
    const integrated = scope === 'line' && this.simulation.lineLookup?.has(targetId);
    const scoped = supported.length === targets.length && (scope === 'module' || integrated || targets.every(({config}) => !config.drive || config.drive === 'motor'));
    try {
      // A separate red emergency and yellow reset must not toggle each other.
      if (action === 'emergency') {
        supported.filter(record => !record.variables.emergency).forEach(record => this.simulation.command(record.id, action, undefined, 'module'));
      } else if (scoped || integrated && field === 'speed') {
        this.simulation.command(targetId, action, undefined, scope);
      } else {
        // Validate every startup before changing any equipment in a mixed group.
        if (action === 'start') supported.forEach(({id, config}) => {
          const passiveConveyor = config.type === 'conveyor' && config.drive && config.drive !== 'motor';
          this.simulation.validateVariable(this.simulation.records.get(id), passiveConveyor ? 'paused' : 'running', !passiveConveyor);
        });
        const pause = !supported.some(record => record.variables.paused);
        supported.filter(record => action !== 'pause' || Boolean(record.variables.paused) !== pause)
          .forEach(record => this.simulation.command(record.id, action, undefined, 'module'));
      }
      entry.notice = '';
    } catch (error) { entry.notice = short(error.message, 110); }
  }

  equipmentCommand(entry, id, action, value) {
    try {
      const result = this.simulation.command(id, action, value, 'module');
      entry.notice = result === false ? this.simulation.records.get(id)?.variables.rackStatus || 'Acción no disponible en este momento.' : '';
    } catch (error) { entry.notice = short(error.message, 110); }
  }

  editEquipment(entry, region) {
    const draft = entry.quickDraft, id = entry.selectedId;
    if (!draft || draft.record !== this.simulation.records.get(id) || entry.quickApplying || this.quickEditor.status(id)) return;
    const action = region.quickEdit;
    if (action === 'field') { entry.quickField = region.field; return; }
    entry.notice = ''; entry.quickSaved = null;
    if (action === 'discard') { entry.quickDraft = null; return; }
    if (action === 'review' || action === 'cancel') { draft.confirm = action === 'review'; return; }
    if (action === 'apply') {
      if (!draft.confirm || !draft.changed) return;
      draft.confirm = false; entry.quickApplying = true;
      Promise.resolve().then(() => this.quickEditor.apply(id, draft.model, draft.values)).then(() => {
        entry.quickDraft = null; entry.quickSaved = id;
        this.simulation.notify?.('Equipo actualizado en la partida.');
      }).catch(error => { entry.notice = short(error.message, 140); this.simulation.notify?.(error.message); }).finally(() => {
        entry.quickApplying = false; this.invalidate();
      });
      return;
    }
    let model = draft.model, values = {...draft.values};
    if (action === 'type') { model = region.value; values = {}; }
    if (action === 'adjust') {
      const field = draft.fields.find(field => field.key === region.field);
      if (!field) return;
      const step = field.key === 'rackMaxLoadKg' ? 50 : field.step;
      const next = Math.min(field.max, Math.max(field.min, draft.config[field.key] + step * region.direction));
      values[field.key] = Math.round(next * 1000) / 1000;
    }
    try {
      const preview = this.quickEditor.preview(id, model, values);
      const initial = draft.record.components[draft.kind].config;
      const changed = ['variant', 'rackSystem', 'rackBayWidths', ...Object.keys(values)].some(key => initial[key] !== preview.config[key]);
      entry.quickDraft = {...preview, values, changed, confirm: false};
    } catch (error) { entry.notice = short(error.message, 140); }
  }

  records(entry, roomId) {
    const live = this.simulation.running && !entry.editing;
    const targetId = this.targetId(entry);
    const snapshot = live && this.simulation.getPanelSnapshot(targetId, entry.config.scope || 'line');
    const all = new Map();
    const objects = snapshot && snapshot.memberIds && this.document.getObject ? snapshot.memberIds.map(id => this.document.getObject(id)).filter(Boolean) : this.document.getObjects(roomId);
    objects.forEach(object => {
      const config = machineConfig(this.document, object); if (!config) return;
      const id = object.userData.editorId;
      const record = live ? this.simulation.records.get(id) : undefined;
      all.set(id, {id, object, config, record, variables: record ? record.variables : Object.assign({}, config,
        {state: 'EDITAR / PROBAR', actualSpeed: 0, entryCount: 0, exitCount: 0, generated: 0, delivered: 0, queued: 0, utilization: 0, completed: 0})});
    });
    let ids = snapshot && snapshot.memberIds;
    if (!ids) {
      const selected = new Set(all.has(targetId) ? [targetId] : []), queue = Array.from(selected);
      if (entry.config.scope !== 'module') while (queue.length) {
        const id = queue.shift();
        all.forEach(item => {
          const current = all.get(id), outgoing = destinations(current.config).includes(item.id) || ['robot', 'vehicle'].includes(item.config.type) && item.config.sourceId === id;
          const incoming = destinations(item.config).includes(id) || ['robot', 'vehicle'].includes(current.config.type) && current.config.sourceId === item.id;
          if ((outgoing || incoming) && !selected.has(item.id)) { selected.add(item.id); queue.push(item.id); }
        });
      }
      ids = Array.from(selected);
    }
    const records = ids.map(id => all.get(id)).filter(Boolean);
    if (!records.some(record => record.id === entry.selectedId)) entry.selectedId = records[0] && records[0].id;
    return {records, snapshot, live};
  }

  layout(entry, roomId) {
    const data = this.records(entry, roomId), ids = new Set(data.records.map(record => record.id));
    const points = [], paths = [], links = [], products = [], pallets = [], mechanisms = [], decks = [], robots = [], vehicles = [];
    const linked = new Set();
    data.records.forEach(item => {
      item.object.updateWorldMatrix(true, false);
      item.position = item.object.getWorldPosition(new THREE.Vector3()); points.push(item.position);
      if (item.config.type === 'conveyor') behaviorSchema.conveyorLayout.pathBranches(item.config).forEach(route => {
        const length = behaviorSchema.conveyorLayout.pathLength(item.config, route), path = [], left = [], right = [], rollers = [];
        const steps = Math.max(24, Math.min(160, Math.ceil(length / .08))), width = item.config.width;
        const at = (distance, side = 0) => {
          const point = behaviorSchema.conveyorLayout.pathPoint(item.config, distance, route);
          return new THREE.Vector3(point.x - point.tz * side, point.y || 0, point.z + point.tx * side).applyMatrix4(item.object.matrixWorld);
        };
        for (let index = 0; index <= steps; index++) {
          const distance = length * index / steps;
          path.push(at(distance)); left.push(at(distance, width / 2)); right.push(at(distance, -width / 2));
        }
        if (item.config.surface === 'rollers' && item.config.mechanism !== 'loading') {
          const count = Math.max(2, Math.min(80, Math.floor(length / (item.config.rollerPitch || .12))));
          for (let index = 0; index < count; index++) { const distance = length * (index + .5) / count; rollers.push([at(distance, width * .47), at(distance, -width * .47)]); }
        }
        const contour = left.concat(right.slice().reverse()); points.push(...contour);
        paths.push({id: item.id, route, points: path, left, right, contour, rollers, width, surface: item.config.surface,
          mechanism: item.config.mechanism, color: stateColor(item.variables, !data.live), chains: item.config.surface === 'chains' ?
            [-.28, .28].map(side => path.map((point, index) => at(length * index / steps, width * side))) : []});
      });
      if (item.config.type === 'robot') {
        const config = item.config, component = item.record && item.record.components.robot;
        const pose = component && component.pose || behaviorSchema.robotKinematics && behaviorSchema.robotKinematics.homePose(config);
        const mobile = ['amr', 'agv', 'mobileManipulator', 'mobileSorter', 'shuttle', 'cartesian'].includes(config.family);
        const length = mobile ? config.length : Math.max(.35, Math.min(.8, config.reach * .3)), width = mobile ? config.width : length;
        const contour = hull(corners(new THREE.Box3(new THREE.Vector3(-length / 2, 0, -width / 2), new THREE.Vector3(length / 2, .05, width / 2)), item.object.matrixWorld));
        points.push(...contour); decks.push({id: item.id, contour, type: 'robot'});
        const matrix = component && component.visualRoot ? component.visualRoot.matrixWorld : item.object.matrixWorld;
        const world = value => (Array.isArray(value) ? new THREE.Vector3().fromArray(value) : new THREE.Vector3(value.x, value.y, value.z)).applyMatrix4(matrix);
        const tcp = pose && pose.tcp ? world(pose.tcp) : item.position.clone(), segments = [];
        if (pose && pose.deltaElbows) pose.deltaElbows.forEach(leg => segments.push([world(leg.base), world(leg.elbow), world(pose.deltaPlatform)]));
        else if (pose && pose.frames && pose.frames.length) segments.push(pose.frames.map(frame => world(frame.position)).concat([tcp]));
        let route = [];
        if (['amr', 'agv', 'mobileManipulator', 'mobileSorter'].includes(config.family) && behaviorSchema.robots) {
          const routeMatrix = component && component.homeMatrix || item.object.matrixWorld;
          route = component && component.route ? component.route.map(segment => (segment.position || segment).clone()) : behaviorSchema.robots.parseWaypoints(config).map(point => new THREE.Vector3(point.x, point.y, point.z).applyMatrix4(routeMatrix));
        }
        segments.forEach(segment => points.push(...segment)); points.push(...route, tcp);
        robots.push({id: item.id, contour, tcp, segments, route, color: stateColor(item.variables, !data.live)});
      }
      if (item.config.type === 'vehicle') {
        const config = item.config, component = item.record && item.record.components.vehicle;
        const contour = hull(corners(new THREE.Box3(new THREE.Vector3(-config.width / 2, 0, -config.length / 2), new THREE.Vector3(config.width / 2, .05, config.length / 2)), item.object.matrixWorld));
        decks.push({id: item.id, contour, type: 'vehicle'}); points.push(...contour);
        let rig; item.object.traverse(node => { if (node.userData.vehicleRig) rig = node.userData.vehicleRig; });
        const forkMatrix = rig && rig.forks ? rig.forks.matrixWorld : new THREE.Matrix4().multiplyMatrices(item.object.matrixWorld, new THREE.Matrix4().makeTranslation(0, config.forkBaseHeight + config.initialLift, config.length / 2));
        const tcp = new THREE.Vector3().setFromMatrixPosition(forkMatrix), segments = [];
        if (!['tow', 'cart'].includes(config.family)) for (const side of [-1, 1]) segments.push([new THREE.Vector3(side * config.forkSpread / 2, 0, 0).applyMatrix4(forkMatrix), new THREE.Vector3(side * config.forkSpread / 2, 0, config.forkLength).applyMatrix4(forkMatrix)]);
        const route = component && component.route ? component.route.map(segment => segment.position.clone()) : behaviorSchema.vehicles.parseWaypoints(config).map(point => new THREE.Vector3(point.x, 0, point.z).applyMatrix4(item.object.matrixWorld));
        segments.forEach(segment => points.push(...segment)); points.push(tcp, ...route);
        vehicles.push({id: item.id, contour, tcp, segments, route, color: stateColor(item.variables, !data.live)});
      }
      if (!['conveyor', 'palletQueue', 'robot', 'vehicle'].includes(item.config.type)) {
        const factory = item.config.type === 'source' ? behaviorSchema.conveyorLayout.sourceLayout : behaviorSchema.conveyorLayout.processorLayout;
        const dimensions = factory(item.config), bounds = new THREE.Box3(new THREE.Vector3(-dimensions.length / 2, 0, -dimensions.width / 2), new THREE.Vector3(dimensions.length / 2, .05, dimensions.width / 2));
        const contour = hull(corners(bounds, item.object.matrixWorld)); points.push(...contour); decks.push({id: item.id, contour, type: item.config.type});
      }
      item.object.traverse(node => {
        const motion = node.userData.industrialConveyorMechanism;
        if (!motion || ['cleat', 'steer'].includes(motion.kind) || !visible(node)) return;
        const contour = footprint(node); if (contour.length < 3) return;
        mechanisms.push({id: item.id, kind: motion.kind, contour, height: node.getWorldPosition(new THREE.Vector3()).y,
          phase: item.variables.mechanismPhase || '', progress: item.variables.actuatorProgress}); points.push(...contour);
      });
      if (item.config.type === 'palletQueue') {
        const layout = behaviorSchema.conveyorLayout.palletQueueLayout(item.config);
        (layout.pallets || []).forEach((bay, index) => {
          const point = new THREE.Vector3().fromArray(bay.position).applyMatrix4(item.object.matrixWorld);
          const contour = hull(corners(new THREE.Box3(new THREE.Vector3(-bay.width / 2, 0, -bay.depth / 2), new THREE.Vector3(bay.width / 2, .1, bay.depth / 2)),
            new THREE.Matrix4().multiplyMatrices(item.object.matrixWorld, new THREE.Matrix4().makeTranslation(...bay.position))));
          points.push(...contour); pallets.push({id: item.id, index: index + 1, point, contour, units: data.live ? number(item.variables['pallet' + (index + 1) + 'Units']) : 0,
            full: data.live && item.variables['pallet' + (index + 1) + 'Full']});
        });
      }
      const connections = destinations(item.config).filter(id => ids.has(id)).map(targetId => [item.id, targetId]);
      if (['robot', 'vehicle'].includes(item.config.type) && ids.has(item.config.sourceId)) connections.push([item.config.sourceId, item.id]);
      connections.forEach(([sourceId, targetId]) => {
        const key = sourceId + '>' + targetId; if (linked.has(key)) return; linked.add(key);
        const source = data.records.find(record => record.id === sourceId);
        const target = data.records.find(record => record.id === targetId);
        source.object.updateWorldMatrix(true, false);
        target.object.updateWorldMatrix(true, false);
        links.push({source: source.object.getWorldPosition(new THREE.Vector3()), target: target.object.getWorldPosition(new THREE.Vector3())});
      });
    });
    if (data.live) this.simulation.products.forEach(product => {
      // Current custody wins over provenance. A load manually moved to another
      // line must not remain painted on its original Source's monitor as well.
      const activeOwner = product.vehicleOwnerId || product.object.userData.vehicleOwnerId || product.robotOwnerId || product.object.userData.robotOwnerId || product.item && (product.item.beltId || product.item.palletOwnerId) || product.processorOwnerId || product.sourceEntry && product.sourceEntry.ownerId;
      const ownerId = activeOwner || product.sourceEntry && product.sourceEntry.originId || product.sourceId;
      if (!ids.has(ownerId) || !visible(product.object)) return;
      product.object.updateWorldMatrix(true, false);
      const metadata = this.simulation.productMetadata ? this.simulation.productMetadata(product) : product.classification || {};
      const size = product.bounds.getSize(new THREE.Vector3()).multiply(product.object.getWorldScale(new THREE.Vector3()));
      const type = product.sourceEntry && product.sourceEntry.load && product.sourceEntry.load.loadMode === 'pallet' ? 'pallet' : product.classification && product.classification.productType || 'box';
      products.push({point: product.bounds.clone().applyMatrix4(product.object.matrixWorld).getCenter(new THREE.Vector3()),
        contour: productOutline(product, type), id: product.sourceEntry && product.sourceEntry.id || product.record && product.record.id || product.object.uuid,
        type, name: product.object.name || 'Producto', ownerId, sku: metadata.sku, quality: metadata.quality, defect: metadata.defect,
        size: {width: Math.abs(size.x), height: Math.abs(size.y), depth: Math.abs(size.z)},
        color: product.sourceEntry && product.sourceEntry.spec && product.sourceEntry.spec.color || product.classification && product.classification.color || '#c7a368',
        units: product.sourceEntry && product.sourceEntry.units || 1,
        stage: product.heldBy ? 'held' : product.robotOwnerId || product.vehicleOwnerId ? 'transport' : product.item && product.item.mechanismStage || (product.processorLocked ? 'PROCESSING' : 'AVAILABLE')});
    });
    const focus = entry.focused && entry.selectedId;
    const focusedPoints = focus && paths.concat(decks, pallets).filter(item => item.id === focus).flatMap(item => item.contour);
    const bounds = new THREE.Box3().setFromPoints(focusedPoints && focusedPoints.length ? focusedPoints : points);
    if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 0, 1));
    const size = bounds.getSize(new THREE.Vector3()), scale = Math.min(600 / Math.max(2, size.x + 1), 312 / Math.max(2, size.z + 1));
    const center = bounds.getCenter(new THREE.Vector3());
    const project = point => ({x: 350 + (point.x - center.x) * scale, y: 298 + (point.z - center.z) * scale});
    if (entry.selectedProductId && !products.some(product => product.id === entry.selectedProductId)) entry.selectedProductId = null;
    const events = data.live ? this.simulation.events.filter(event => ids.has(event.objectId)).slice().reverse() : [];
    const analytics = data.live && ['diagram', 'analytics', 'equipment', 'control'].includes(entry.page) && this.simulation.getAnalyticsSnapshot ? this.simulation.getAnalyticsSnapshot(
      entry.moduleOnly ? entry.selectedId : this.targetId(entry), entry.moduleOnly ? 'module' : entry.config.scope || 'line') : null;
    return Object.assign(data, {paths, links, products, pallets, decks, mechanisms, robots, vehicles, project, scale, events, analytics});
  }

  text(entry, text, x, y, size = 16, color = COLORS.text, maxWidth = WIDTH - x - 18) {
    const context = entry.drawing; context.fillStyle = color; context.font = (size>=20?'600 ':'400 ')+size+'px Arial'; let value = short(text, 112);
    const width = value => context.measureText ? context.measureText(value).width : value.length * size * .56;
    if (width(value) > maxWidth) { while (value.length > 1 && width(value + '…') > maxWidth) value = value.slice(0, -1); value += '…'; }
    context.fillText(value, x, y);
  }

  button(entry, key, label, x, y, width, height, extra = {}) {
    const pressed = this.buttonConfirmed(entry,key),hovered=entry.hovers&&Array.from(entry.hovers.values()).includes(key), context = entry.drawing;
    const intent={start:'rgba(55,142,106,.65)',stop:'#723f51',pause:'#67552e',emergency:'#94384d',resetEmergency:'#67552e'}[key],selected=extra.active&&!extra.disabled;
    const fill=pressed?'#baf5e5':extra.disabled?'rgba(139,158,181,.12)':selected?'#9cebd9':hovered?'rgba(199,236,233,.22)':intent||'rgba(237,245,255,.09)';
    spatialPanel.round(context,x,y,width,height,Math.min(12,height*.3),fill,pressed||selected?'#b7ffe9':extra.disabled?'rgba(215,232,255,.12)':hovered?'rgba(243,252,255,.65)':'rgba(219,236,255,.2)');
    this.text(entry,label,x+10,y+height/2+6,extra.fontSize||16,pressed||selected?'#112c2c':extra.disabled?'#acbbce':COLORS.text,width-20);
    entry.regions.push(Object.assign({key, x, y, width, height}, extra));
  }

  poly(entry, points, project, fill, stroke, width = 1) {
    if (!points || points.length < 3) return;
    const context = entry.drawing; context.beginPath();
    points.forEach((point, index) => { const p = project(point); context[index ? 'lineTo' : 'moveTo'](p.x, p.y); }); context.closePath();
    if (fill) { context.fillStyle = fill; context.fill(); }
    if (stroke) { context.strokeStyle = stroke; context.lineWidth = width; context.stroke(); }
  }

  line(entry, points, project, color, width = 1) {
    if (!points.length) return; const context = entry.drawing; context.beginPath();
    points.forEach((point, index) => { const p = project(point); context[index ? 'lineTo' : 'moveTo'](p.x, p.y); });
    context.strokeStyle = color; context.lineWidth = width; context.stroke();
  }

  screenBounds(points, project) {
    const values = points.map(project), xs = values.map(point => point.x), ys = values.map(point => point.y);
    return {x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys)};
  }

  preview(selected, entry) {
    const hints = this.ctx.graphics && this.ctx.graphics.hints || {}, limited = !!(this.ctx.vrMode || hints.mobile || hints.standaloneXR), budget = limited ? {faces:2000,sourceFaces:4000,maxMeshes:160} : undefined;
    const turn = (entry.previewTurn || 0) % 4, key = selected.id + ':' + turn + (limited ? ':light' : ':full');
    const previous = this.previewCache.get(key);
    if (previous && !entry.dirty && this.previewClock - previous.checkedAt < .5) return previous;
    const meshes = previewMeshes(selected.object, budget);
    const signature = JSON.stringify([selected.object.name, selected.config, meshes.sourceTriangles, meshes.truncatedMeshes, meshes.omittedInstances, meshes.map(value => [value.geometry.uuid, value.position.version, value.geometry.index && value.geometry.index.version, value.geometry.attributes.normal && value.geometry.attributes.normal.version, value.start, value.count, value.names, value.mesh.visible, value.matrix.elements,
      value.materials.map(material => material && [material.uuid, material.color && material.color.getHex(), material.opacity, material.visible, material.roughness, material.metalness])])]);
    const cached = this.previewCache.get(key);
    if (cached && cached.signature === signature) { this.previewCache.delete(key); cached.checkedAt = this.previewClock; this.previewCache.set(key, cached); return cached; }
    if (cached) { cached.canvas.width = cached.canvas.height = 0; this.previewCache.delete(key); }
    const dom = this.ctx.document || (typeof document !== 'undefined' ? document : null), canvas = dom.createElement('canvas'); canvas.width = 438; canvas.height = 326;
    const model = previewModel(meshes, equipmentParts(selected), turn, 'isometric', budget), context = canvas.getContext('2d');
    const bounds = model.bounds, scale = Math.min(372 / Math.max(.1, bounds.maxX - bounds.minX), 246 / Math.max(.1, bounds.maxY - bounds.minY));
    model.project = point => ({x: 219 + (point.x - (bounds.minX + bounds.maxX) / 2) * scale, y: 155 + (point.y - (bounds.minY + bounds.maxY) / 2) * scale});
    context.fillStyle = '#122432'; context.fillRect(0, 0, canvas.width, canvas.height);
    this.previewFaces(context, model);
    const value = {signature, canvas, model, checkedAt: this.previewClock}; this.previewCache.set(key, value); this.stats.previewBuilds++; this.stats.previewBuildMilliseconds += model.buildMilliseconds; this.stats.peakPreviewBuildMilliseconds = Math.max(this.stats.peakPreviewBuildMilliseconds, model.buildMilliseconds);
    while (this.previewCache.size > PREVIEW_LIMIT) { const first = this.previewCache.keys().next().value, obsolete = this.previewCache.get(first); obsolete.canvas.width = obsolete.canvas.height = 0; this.previewCache.delete(first); }
    return value;
  }

  previewFaces(context, model, offset = {x: 0, y: 0}, highlight) {
    nativeIllustration.paint(context, model, offset, highlight);
  }

  drawPreview(entry, selected) {
    const cached = this.preview(selected, entry), model = cached.model, context = entry.drawing;
    entry.preview = model;
    if (context.drawImage) context.drawImage(cached.canvas, MODEL.x, MODEL.y);
    else { context.fillStyle = '#122432'; context.fillRect(MODEL.x, MODEL.y, MODEL.width, MODEL.height); this.previewFaces(context, model, MODEL); }
    if (entry.previewPart) this.previewFaces(context, model, MODEL, entry.previewPart);
  }

  updateHologram(delta) {
    const hologram = this.hologram;
    if (!hologram) return;
    const camera = this.ctx.camera, eye = camera.getWorldPosition(this.hologramEye), look = camera.getWorldDirection(this.hologramLook);
    let target, best = Infinity;
    for (const entry of this.entries.values()) {
      if (!entry.panelOpen || entry.editing || entry.page !== 'equipment' || !entry.model?.live) continue;
      const item = entry.model.records.find(record => record.id === entry.selectedId);
      if (!item) continue;
      const offset = entry.plane.getWorldPosition(this.hologramOffset).sub(eye);
      const distance = offset.length(), facing = offset.dot(look) / Math.max(.01, distance);
      if (distance > 6 || facing < .35) continue;
      const score = distance / (facing * facing);
      if (score < best) { best = score; target = {entry, item}; }
    }
    const previous = this.hologramEntry;
    this.hologramEntry = target?.entry;
    if (previous !== this.hologramEntry) {
      if (previous) previous.dirty = true;
      if (this.hologramEntry) this.hologramEntry.dirty = true;
    }
    if (!target) { hologram.hide(); return; }
    const {entry, item} = target;
    const revision = item.hologramRevision ??= JSON.stringify(item.config);
    hologram.turn = entry.previewTurn || 0;
    if (hologram.object !== item.object || hologram.revision !== revision) {
      hologram.load(item.object, equipmentParts(item), revision);
      entry.hologramStock = null; entry.dirty = true;
    }
    hologram.highlight(entry.previewPart);
    const stock = item.record?.components.palletQueue, rack = stock?.rack;
    const stockSignature = rack && [item.variables.rackLocations, item.variables.rackOpenAisle,
      item.variables.rackBusy ? Math.floor(this.previewClock * 5) : 0].join('|');
    if (rack && entry.hologramStock !== stockSignature) {
      const runtime = this.simulation.palletQueueRuntime;
      const locations = runtime.locations(item.record);
      const occupied = new Map(stock.items.map(load => [load.palletIndex, load]));
      const slots = locations.map(row => {
        const cell = rack.layout.cells[row.index], load = occupied.get(row.index);
        const height = load ? Math.min(cell.clearHeight * .9, Math.abs(load.bounds.max.y - load.bounds.min.y) * Math.abs(load.scale.y)) : row.status === 'reserved' ? .11 : .026;
        return {status: row.status, position: runtime.rackPoint(stock, cell), width: row.width * .76, depth: row.depth * .74, height: Math.max(.015, height)};
      });
      hologram.setLocations(slots); entry.hologramStock = stockSignature;
    }
    const front = entry.plane, toEye = this.hologramOffset.copy(eye).sub(front.getWorldPosition(hologram.position));
    const normal = hologram.normal.set(0, 0, 1).transformDirection(front.matrixWorld);
    const face = toEye.dot(normal) >= 0 ? front : entry.backPlane;
    hologram.show(face, (MODEL.x + MODEL.width / 2) / WIDTH, 1 - (MODEL.y + MODEL.height / 2) / HEIGHT, delta);
  }

  drawDiagram(entry, model, selected) {
    const context = entry.drawing; spatialPanel.round(context,MAP.x,MAP.y,MAP.width,MAP.height,16,COLORS.card,'rgba(224,240,255,.12)');
    context.save(); context.beginPath(); context.rect(MAP.x, MAP.y, MAP.width, MAP.height); context.clip();
    model.links.forEach(link => this.line(entry, [link.source, link.target], model.project, '#3b5b70', 2));
    const region = (id, contour) => {
      const box = this.screenBounds(contour, model.project), x = Math.max(MAP.x, box.x), y = Math.max(MAP.y, box.y);
      const width = Math.min(MAP.right, box.x + box.width) - x, height = Math.min(MAP.bottom, box.y + box.height) - y;
      if (width <= 0 || height <= 0) return;
      entry.regions.push({key: 'shape:' + id, node: id, x, y, width, height,
        polygon: contour.map(point => { const value = model.project(point); return {x: value.x, z: value.y}; })});
    };
    model.decks.forEach(deck => { this.poly(entry, deck.contour, model.project, deck.type === 'robot' ? '#625739' : deck.type === 'processor' ? '#34576b' : '#4b6875', '#9fb4bd'); region(deck.id, deck.contour); });
    model.paths.forEach(path => { this.poly(entry, path.contour, model.project, path.surface === 'rollers' ? '#536976' : '#355966', null); region(path.id, path.contour); });
    model.paths.forEach(path => {
      // Only exterior ribbon edges are outlined at T junctions: a branch must
      // not draw a fictitious barrier across the shared transport surface.
      path.contour.forEach((point, index) => {
        const next = path.contour[(index + 1) % path.contour.length], middle = point.clone().add(next).multiplyScalar(.5);
        if (model.paths.some(other => other !== path && other.id === path.id && inside(middle, other.contour))) return;
        this.line(entry, [point, next], model.project, path.color, path.id === entry.selectedId ? 2 : 1);
      });
      path.rollers.forEach(roller => this.line(entry, roller, model.project, '#c6d1d6', Math.max(.8, Math.min(3, model.scale * .075))));
      if (!path.rollers.length && path.surface !== 'chains') for (let index = 2; index < path.left.length - 1; index += 3)
        this.line(entry, [path.left[index], path.right[index]], model.project, '#6e8e9b', .6);
      path.chains.forEach(chain => this.line(entry, chain, model.project, '#a6b7bd', Math.max(1.5, model.scale * .1)));
      const index = Math.max(1, Math.floor(path.points.length * .7)), end = model.project(path.points[index]), previous = model.project(path.points[index - 1]);
      const angle = Math.atan2(end.y - previous.y, end.x - previous.x);
      context.beginPath(); context.moveTo(end.x - Math.cos(angle - .5) * 7, end.y - Math.sin(angle - .5) * 7); context.lineTo(end.x, end.y);
      context.lineTo(end.x - Math.cos(angle + .5) * 7, end.y - Math.sin(angle + .5) * 7); context.strokeStyle = COLORS.text; context.lineWidth = 1.4; context.stroke();
    });
    model.mechanisms.forEach(mechanism => {
      context.globalAlpha = .40; this.poly(entry, mechanism.contour, model.project, '#d6ad41', '#ffe29b', 1.5); context.globalAlpha = 1;
    });
    (model.robots || []).concat(model.vehicles || []).forEach(robot => {
      if (context.setLineDash) context.setLineDash([4, 4]); this.line(entry, robot.route, model.project, '#7e9cba', 1); if (context.setLineDash) context.setLineDash([]);
      robot.segments.forEach(segment => {
        this.line(entry, segment, model.project, '#263844', Math.max(3, Math.min(12, model.scale * .16)));
        this.line(entry, segment, model.project, robot.color, Math.max(1.5, Math.min(7, model.scale * .1)));
        segment.forEach(point => { const p = model.project(point); context.fillStyle = '#d6e4eb'; context.fillRect(p.x - 2, p.y - 2, 4, 4); });
      });
      const tcp = model.project(robot.tcp); context.strokeStyle = '#fbe09b'; context.lineWidth = 1.5;
      context.beginPath(); context.moveTo(tcp.x - 4, tcp.y); context.lineTo(tcp.x + 4, tcp.y); context.moveTo(tcp.x, tcp.y - 4); context.lineTo(tcp.x, tcp.y + 4); context.stroke();
    });
    model.pallets.forEach(pallet => {
      this.poly(entry, pallet.contour, model.project, '#786649', pallet.full ? COLORS.amber : '#b39e72', 1);
      region(pallet.id, pallet.contour);
    });
    model.products.forEach(product => {
      this.poly(entry, product.contour, model.project, product.color, '#ead8ad', .8);
      if (product.type === 'pallet') {
        const box = this.screenBounds(product.contour, model.project); this.text(entry, product.units + ' u', box.x + 2, box.y + 11, 9, '#f6f2de');
      }
    });
    model.pallets.forEach(pallet => {
      const box = this.screenBounds(pallet.contour, model.project);
      if (box.width < 24 || box.height < 20) return;
      const label = 'E' + pallet.index + ':' + pallet.units, width = Math.min(box.width - 2, label.length * 5 + 4);
      context.fillStyle = '#182b35'; context.fillRect(box.x + 1, box.y + box.height - 12, width, 11);
      this.text(entry, label, box.x + 3, box.y + box.height - 3, 9, pallet.full ? COLORS.amber : COLORS.text);
    });
    const used = [], intersects = (a, b) => a.x < b.x + b.width + 6 && a.x + a.width + 6 > b.x && a.y < b.y + b.height + 4 && a.y + a.height + 4 > b.y;
    entry.captionRects = used; // Private render diagnostics; never document data or hit geometry.
    const bodyBounds = model.paths.concat(model.decks, model.pallets, model.products).map(item => this.screenBounds(item.contour, model.project));
    model.records.forEach((item, index) => {
      const position = model.project(item.position), paths = model.paths.filter(path => path.id === item.id), deck = model.decks.find(deck => deck.id === item.id);
      const contours = paths.flatMap(path => path.contour).concat(model.pallets.filter(pallet => pallet.id === item.id).flatMap(pallet => pallet.contour), deck ? deck.contour : []);
      const box = contours.length ? this.screenBounds(contours, model.project) : {x: position.x - 10, y: position.y - 10, width: 20, height: 20};
      const type = item.config.type === 'source' ? item.object.userData && item.object.userData.editorPrefabVariant === 'queue' || /\b(?:fifo|queue)\b/i.test(item.object.name) ? 'FIFO' : 'SOURCE' :
        item.config.type === 'robot' ? 'ROBOT' : item.config.type === 'vehicle' ? 'VEHÍCULO' : item.config.type === 'processor' ? 'PROCESO' : item.config.type === 'palletQueue' ? 'ESTIBAS' : item.config.layout === 'tee' ? 'DESVÍO' : 'BANDA';
      const caption = short(String(index + 1).padStart(2, '0') + ' · ' + type, 12);
      context.font = '12px sans-serif';
      const width = Math.ceil(context.measureText ? context.measureText(caption).width : caption.length * 7.2) + 2;
      const center = Math.max(24, Math.min(676 - width, position.x - width / 2)), above = box.y - 19, below = box.y + box.height + 7;
      const rows = index % 2 ? [above, below, above - 19, below + 19] : [below, above, below + 19, above - 19];
      const candidates = rows.map(y => ({x: center, y})).concat(
        {x: box.x + box.width + 7, y: position.y - 7}, {x: box.x - width - 7, y: position.y - 7}).map(point => Object.assign(point, {width, height: 14}));
      const label = candidates.find(candidate => candidate.x >= 24 && candidate.x + width <= 676 && candidate.y >= MAP.y + 3 && candidate.y + 14 <= MAP.bottom - 3 &&
        !used.some(previous => intersects(candidate, previous)) && !bodyBounds.some(body => intersects(candidate, body)));
      if (label) { used.push(Object.assign({id: item.id, text: caption}, label)); this.text(entry, caption, label.x, label.y + 11, 12, item.id === entry.selectedId ? COLORS.cyan : COLORS.text); }
      const x = Math.max(MAP.x, position.x - 12), y = Math.max(MAP.y, position.y - 12), hitWidth = Math.min(MAP.right, position.x + 12) - x, height = Math.min(MAP.bottom, position.y + 12) - y;
      if (hitWidth > 0 && height > 0) entry.regions.push({key: 'node:' + item.id, node: item.id, x, y, width: hitWidth, height});
    });
    model.products.forEach(product => {
      const box = this.screenBounds(product.contour, model.project), x = Math.max(MAP.x, box.x), y = Math.max(MAP.y, box.y);
      const width = Math.min(MAP.right, box.x + box.width) - x, height = Math.min(MAP.bottom, box.y + box.height) - y;
      if (width <= 0 || height <= 0) return;
      entry.regions.push({key: 'product:' + product.id, product: product.id, x, y, width, height,
        polygon: product.contour.map(point => { const p = model.project(point); return {x: p.x, z: p.y}; })});
      if (product.id === entry.selectedProductId) this.poly(entry, product.contour, model.project, null, COLORS.cyan, 2);
    });
    context.restore();
    const product = model.products.find(item => item.id === entry.selectedProductId);
    this.drawOverviewCharts(entry, model);
    spatialPanel.round(context,20,492,660,76,16,COLORS.card,'rgba(224,240,255,.12)');
    this.text(entry, product ? 'Producto · ' + product.name : selected ? 'Equipo · ' + selected.object.name : 'Selecciona un equipo en el plano', 32, 513, 17, COLORS.cyan, 636);
    const quality = product && ({good: 'Conforme', defective: 'Defectuosa', mixed: 'Mixta'}[product.quality] || product.quality || 'Sin atributo');
    const stock = selected && selected.config.type === 'palletQueue' && selected.variables;
    this.text(entry, product ? 'SKU ' + (product.sku || 'Mixto') + ' · ' + product.size.width.toFixed(2) + ' × ' + product.size.depth.toFixed(2) + ' × ' + product.size.height.toFixed(2) + ' m · ' + product.units + ' u · ' + quality :
      stock ? 'Inventario actual: ' + valueText(stock.queuedUnits) + ' u · recibidas: ' + valueText(stock.receivedUnits) + ' u · despachadas: ' + valueText(stock.deliveredUnits) + ' u' :
        selected ? machineName(selected.config) + ' · ' + stateName(selected.variables.state || (selected.variables.running ? 'En marcha' : 'Detenida')) + ' · consulta su ficha en EQUIPO' : 'Plano a escala · cargas, trayectorias y estados en tiempo real', 32, 536, 14, COLORS.dim, 636);
    if (product) this.text(entry, 'Estado: ' + stateName(product.stage) + ' · Defecto: ' + ({none: 'Ninguno', mixed: 'Mixto'}[product.defect] || product.defect || 'Sin atributo'), 32, 558, 13, COLORS.dim, 636);
    else if (stock) this.text(entry, 'Estibas completas retiradas: ' + valueText(stock.dispatchedPallets) + ' · ocupadas ahora: ' + valueText(stock.palletCount), 32, 558, 13, COLORS.dim, 636);
    this.button(entry, 'view', entry.focused ? 'VER LÍNEA COMPLETA' : 'ENFOCAR EQUIPO', 700, 510, 304, 38, {disabled: !selected});
    const target = 90 / Math.max(.01, model.scale), magnitude = Math.pow(10, Math.floor(Math.log10(target)));
    const ruler = magnitude * (target / magnitude >= 5 ? 5 : target / magnitude >= 2 ? 2 : 1), pixels = ruler * model.scale;
    this.line(entry, [{x: 30, y: 468}, {x: 30 + pixels, y: 468}], point => point, COLORS.dim, 1.5);
    this.text(entry, ruler + ' m', 33 + pixels, 471, 12, COLORS.dim);
  }

  drawOverviewCharts(entry, model) {
    const analytics = model.analytics, summary = analytics && analytics.summary || {}, observed = analytics && number(analytics.observedSeconds);
    const cards = [['INGRESOS', number(summary.entryUnits) + ' u', COLORS.cyan], ['SALIDAS (ACUM.)', number(summary.exitUnits) + ' u', COLORS.green],
      ['TRABAJO ÚTIL', observed ? number(summary.utilization).toFixed(1) + '%' : '—', COLORS.green], ['CARGA / LÍMITE', observed ? number(summary.loadPercent).toFixed(1) + '%' : '—', summary.atCapacity ? COLORS.amber : COLORS.cyan]];
    cards.forEach(([label, value, color], index) => {
      const x = 700 + index % 2 * 156, y = 116 + Math.floor(index / 2) * 76; spatialPanel.round(entry.drawing,x,y,148,66,13,COLORS.card,'rgba(224,240,255,.12)');
      this.text(entry, label, x + 10, y + 21, 12, COLORS.dim, 130); this.text(entry, value, x + 10, y + 51, 25, color, 130);
    });
    const stocks = model.records.filter(record => record.config.type === 'palletQueue');
    if (stocks.length && model.live) {
      const current = stocks.reduce((sum, record) => sum + number(record.variables.queuedUnits), 0), retired = stocks.reduce((sum, record) => sum + number(record.variables.dispatchedPallets), 0);
      this.text(entry, 'Stock actual ' + current + ' u · retiradas ' + retired + ' estibas', 702, 272, 12, COLORS.dim, 300);
    }
    this.plot(entry, 'Flujo (unidades / min)', analytics && analytics.history || [], [{key: 'inputRate', label: 'Ingresos', color: COLORS.cyan}, {key: 'outputRate', label: 'Entregas', color: COLORS.green}], {x: 700, y: 276, width: 304, height: 218});
  }

  plot(entry, title, samples, series, box, options = {}) {
    const context = entry.drawing, area = {x: box.x + 40, y: box.y + 34, width: box.width - 52, height: box.height - 78};
    spatialPanel.round(context,box.x,box.y,box.width,box.height,16,COLORS.card,'rgba(224,240,255,.12)');
    this.text(entry, title, box.x + 12, box.y + 21, 16, COLORS.text, box.width - 24);
    const levels = options.levels || [], values = samples.flatMap(sample => series.map(line => sample[line.key])).concat(levels.map(level => level.value)).filter(Number.isFinite);
    if (!samples.length || !values.length) { this.text(entry, 'Sin muestras todavía', box.x + 20, box.y + 75, 15, COLORS.dim); return; }
    const maximum = options.maximum || Math.max(1, ...values) * 1.08, minimum = 0;
    const start = number(samples[0].time), end = Math.max(start + 1, number(samples[samples.length - 1].time));
    const project = sample => ({x: area.x + (number(sample.time) - start) / (end - start) * area.width,
      y: area.y + area.height - (number(sample.value) - minimum) / (maximum - minimum) * area.height});
    for (let index = 0; index <= 4; index++) {
      const y = area.y + index * area.height / 4; this.line(entry, [{x: area.x, y}, {x: area.x + area.width, y}], point => point, '#304959', .6);
      this.text(entry, (maximum * (1 - index / 4)).toFixed(maximum < 10 ? 1 : 0), box.x + 3, y + 4, 12, COLORS.dim, 35);
    }
    context.save(); context.beginPath(); context.rect(area.x, area.y, area.width, area.height); context.clip();
    levels.forEach(level => {
      if (!Number.isFinite(level.value)) return; const y = project({time: start, value: level.value}).y;
      context.setLineDash([5, 4]); this.line(entry, [{x: area.x, y}, {x: area.x + area.width, y}], point => point, level.color || COLORS.amber, 1); context.setLineDash([]);
    });
    series.forEach(line => {
      const points = samples.filter(sample => Number.isFinite(sample[line.key])).map(sample => project({time: sample.time, value: sample[line.key]}));
      this.line(entry, points, point => point, line.color, 1.8);
      if (points.length === 1) { context.fillStyle = line.color; context.fillRect(points[0].x - 2, points[0].y - 2, 4, 4); }
      if (options.control && options.control.ready) samples.forEach(sample => {
        const value = sample[line.key]; if (value >= options.control.lcl && value <= options.control.ucl) return;
        const point = project({time: sample.time, value}); context.fillStyle = COLORS.red; context.fillRect(point.x - 2, point.y - 2, 4, 4);
      });
    });
    context.restore();
    this.text(entry, start.toFixed(0) + ' s', area.x, area.y + area.height + 14, 12, COLORS.dim);
    this.text(entry, end.toFixed(0) + ' s', area.x + area.width - 42, area.y + area.height + 14, 12, COLORS.dim);
    series.forEach((line, index) => this.text(entry, line.label, box.x + 12 + index * box.width / series.length, box.y + box.height - 9, 12, line.color, box.width / series.length - 20));
  }

  drawAnalytics(entry, model) {
    entry.analysisPage = Math.min(2, entry.analysisPage);
    ['INDICADORES', 'TENDENCIAS', 'CONTROL I‑MR'].forEach((label, index) => this.button(entry, 'analysis-' + index, label, 20 + index * 330, 112, 318, 36, {analysis: index, active: entry.analysisPage === index}));
    const analytics = model.analytics;
    if (!analytics) { this.text(entry, 'Pulsa Probar para observar métricas y construir el historial real.', 30, 190, 20, COLORS.dim); return; }
    const summary = analytics.summary || {}, history = analytics.history || [], observed = number(analytics.observedSeconds);
    if (entry.analysisPage === 0) {
      const percent = value => observed ? number(value).toFixed(1) + '%' : '—';
      const cards = [
        ['Utilización útil', percent(summary.utilization), COLORS.cyan], ['Disponibilidad', percent(summary.availability), COLORS.green],
        ['Carga / límite configurado', percent(summary.loadPercent), summary.atCapacity ? COLORS.amber : COLORS.cyan],
        ['Producción entregada', number(summary.exitUnits) + ' u · ' + number(summary.throughputPerMinute).toFixed(1) + ' u/min', COLORS.green],
        ['Ingresos de producto', number(summary.entryUnits) + ' unidades', COLORS.cyan],
        ['Capacidad de ciclos conocidos', Number.isFinite(summary.nominalCapacityPerMinute) ? summary.nominalCapacityPerMinute.toFixed(1) + ' u/min' : 'Sin referencia de ciclo', COLORS.dim]
      ];
      cards.forEach(([label, value, color], index) => {
        const x = 20 + index % 3 * 332, y = 158 + Math.floor(index / 3) * 98;
        spatialPanel.round(entry.drawing,x,y,320,88,16,COLORS.card,'rgba(224,240,255,.12)'); this.text(entry, label, x + 12, y + 24, 15, COLORS.dim, 296);
        this.text(entry, value, x + 12, y + 62, index === 3 ? 20 : 24, color, 296);
      });
      const states = [['Trabajo útil', 'busySeconds', COLORS.green], ['Ocio', 'idleSeconds', COLORS.dim], ['Preparación', 'setupSeconds', COLORS.cyan],
        ['Bloqueo', 'blockedSeconds', COLORS.red], ['Apagado / parada', 'downSeconds', '#66778d'], ['Pausa', 'pausedSeconds', COLORS.amber]];
      const total = states.reduce((sum, [, key]) => sum + number(summary[key]), 0); let x = 24;
      this.text(entry, 'Tiempo observado ' + duration(observed) + ' · En marcha ' + duration(summary.runningSeconds) + ' · tiempos medios por equipo', 24, 375, 15, COLORS.dim);
      states.forEach(([, key, color]) => {
        const width = total ? number(summary[key]) / total * 976 : 0; entry.drawing.fillStyle = color; entry.drawing.fillRect(x, 389, width, 18); x += width;
      });
      states.forEach(([label, key, color], index) => this.text(entry, label + ': ' + duration(summary[key]), 24 + index % 3 * 332, 434 + Math.floor(index / 3) * 30, 15, color, 316));
      this.text(entry, summary.jamSuspected ? 'POSIBLE ATASCO: ' + short(summary.blockReason || 'Obstrucción persistente.', 90) : summary.congestion ? 'CONGESTIÓN / ESPERA PROLONGADA: ' + short(summary.blockReason, 85) : summary.blocked ? 'BLOQUEO: ' + short(summary.blockReason || 'Receptor o capacidad no disponible.', 95) : summary.atCapacity ? 'Al menos un equipo está al límite de capacidad; consulta su ficha.' : 'Sin bloqueo ni saturación detectados.', 24, 494, 14,
        summary.jamSuspected ? COLORS.red : summary.blocked || summary.atCapacity ? COLORS.amber : COLORS.green);
      this.text(entry, 'Capacidad nominal de ciclos conocidos: excluye setup, paradas y transferencias. Utilización no es OEE.', 24, 514, 12, COLORS.dim);
    } else if (entry.analysisPage === 1) {
      this.plot(entry, 'Flujo de unidades / minuto', history, [{key: 'inputRate', label: 'Ingresos', color: COLORS.cyan}, {key: 'outputRate', label: 'Producción', color: COLORS.green}], {x: 20, y: 158, width: 482, height: 316});
      this.plot(entry, 'Carga y utilización (%)', history, [{key: 'loadPercent', label: 'Carga / límite', color: COLORS.amber}, {key: 'utilization', label: 'Utilización útil', color: COLORS.green}], {x: 520, y: 158, width: 484, height: 316}, {maximum: Math.max(100, ...history.map(sample => number(sample.loadPercent)))});
      this.text(entry, history.length + ' muestras reales · la carga usa el límite configurado; la huella física puede llenarse antes.', 24, 496, 13, COLORS.dim);
      this.text(entry, 'Las tasas describen unidades que cruzaron los límites del alcance, no movimiento entre módulos internos.', 24, 514, 12, COLORS.dim);
    } else {
      const control = analytics.control || {}, window = Math.max(1, number(control.window) || 120), samples = history.slice(-window);
      const levels = control.ready ? [{value: control.center, color: COLORS.green}, {value: control.lcl, color: COLORS.amber}, {value: control.ucl, color: COLORS.amber}] : [];
      this.plot(entry, 'Producción · individuos (u/min)', samples, [{key: 'outputRate', label: 'Producción observada', color: COLORS.cyan}], {x: 20, y: 158, width: 600, height: 316}, {levels, control});
      const moving = control.movingRanges || samples.slice(1).map((sample, index) => ({time: sample.time, value: Math.abs(number(sample.outputRate) - number(samples[index].outputRate))}));
      this.plot(entry, 'Rango móvil (u/min)', moving, [{key: 'value', label: 'Cambio entre muestras', color: COLORS.cyan}], {x: 638, y: 158, width: 366, height: 316},
        {levels: control.ready ? [{value: control.mrCenter, color: COLORS.green}, {value: control.mrUcl, color: COLORS.amber}] : []});
      this.text(entry, control.ready ? 'Centro ' + number(control.center).toFixed(2) + ' · LCI ' + number(control.lcl).toFixed(2) + ' · LCS ' + number(control.ucl).toFixed(2) + ' u/min · ventana ' + window + ' muestras' :
        'Calentando: ' + number(control.samples) + '/20 muestras. Sin diagnóstico de control todavía.', 24, 496, 14, control.ready ? COLORS.green : COLORS.amber);
      this.text(entry, 'I‑MR: límites estadísticos. Rojo = fuera de rango; arranques influyen. No son tolerancias ni seguridad.', 24, 514, 12, COLORS.dim);
    }
    this.text(entry, 'Analítica ' + (entry.analysisPage + 1) + '/3 · ' + (entry.moduleOnly ? 'equipo seleccionado' : 'alcance del monitor'), 240, 546, 15, COLORS.dim, 560);
  }

  drawEquipment(entry, model, selected) {
    if (!selected) { this.text(entry, 'No hay un equipo conectado al monitor.', 30, 190, 20, COLORS.dim); return; }
    const rack = rackDefinition(selected.config), multi = model.records.length > 1;
    const spatial = this.hologram && model.live;
    const shown = spatial && this.hologramEntry === entry && this.hologram.root.parent;
    if (model.records.length > 1) {
      this.button(entry, 'machine-previous', '◀', 20, 112, 38, 36);
      this.button(entry, 'machine-next', '▶', 420, 112, 38, 36);
    }
    const title = multi ? equipmentTitle(selected) : spatial ? 'Holograma' : 'Modelo del equipo';
    this.text(entry, title, multi ? 70 : 20, 136, 18, COLORS.cyan, multi ? 338 : 430);
    if (spatial) {
      spatialPanel.round(entry.drawing, MODEL.x, MODEL.y, MODEL.width, MODEL.height, 16, 'rgba(13,28,41,.64)', 'rgba(137,232,244,.20)');
      if (!shown) this.text(entry, 'Acércate para ver el modelo 3D', 56, 320, 18, COLORS.dim, 364);
      else if (this.hologram.simplified) this.text(entry, 'Vista simplificada', 30, 176, 12, COLORS.dim, 410);
      if (rack && shown) {
        [['free', 'Libre'], ['reserved', 'Reservada'], ['occupied', 'Ocupada']].forEach(([status, label], index) => {
          const x = 30 + index * 134;
          entry.drawing.fillStyle = nativeIllustration.SLOT_COLORS[status]; entry.drawing.fillRect(x, 497, 11, 11);
          this.text(entry, label, x + 18, 507, 14, COLORS.text, 110);
        });
      }
    } else this.drawPreview(entry, selected);
    if (!spatial || shown) this.button(entry, 'preview-turn', '↻ GIRAR', 20, 523, 124, 36, {fontSize: 14});

    if (rack && entry.equipmentPage === 1) { entry.equipmentPage = 0; entry.equipmentOffset = 0; }
    const page = entry.equipmentPage;
    this.text(entry, page === 2 ? 'Componentes' : page === 1 ? 'Cargas' : 'Ficha', 478, 136, 20, COLORS.cyan, 240);
    if (!rack && page === 0) this.button(entry, 'equipment-1', 'CARGAS', 738, 112, 116, 36, {equipment: 1, fontSize: 14});
    this.button(entry, page ? 'equipment-0' : 'equipment-2', page ? '← FICHA' : 'PARTES', 874, 112, 130, 36, {equipment: page ? 0 : 2, fontSize: 14});
    const measured = model.analytics?.machines?.find(machine => machine.id === selected.id);
    let rows = [], rowTop = 158;
    if (page === 0) {
      const description = operation(selected.config);
      const lines = this.equipmentLines(entry, description, 510, 14);
      lines.slice(0, 3).forEach((line, i) => this.text(entry, i === 2 && lines.length > 3 ? line + '…' : line, 484, 173 + i * 19, 14, COLORS.dim, 511));
      rowTop += Math.min(lines.length, 3) * 19 + 8;
      rows = rack ? rackInformation(selected) : equipmentInformation(selected, measured);
      if (rack && selected.variables.rackBlocked) rows.unshift(['Estado', selected.variables.rackStatus]);
      if (measured?.blockReason) rows.unshift(['Bloqueo', measured.blockReason]);
    } else if (page === 1) {
      const contents = measured && measured.contents || [];
      rows = contents.map((load, index) => [String(index + 1).padStart(2, '0') + ' · ' + short(load.name || load.sku || load.id, 35),
        (load.units || 1) + ' u · ' + short(stateName(load.stage), 20) + ' · ' + number(load.width).toFixed(2) + ' × ' + number(load.depth).toFixed(2) + ' × ' + number(load.height).toFixed(2) + ' m']);
      if (!rows.length) rows.push(['Sin cargas registradas', !model.live ? 'Pulsa Probar para ver las cargas reales.' : measured ? 'El equipo está vacío.' : 'Aún no hay telemetría de contenidos.']);
      if (selected.config.type === 'palletQueue') rows.unshift(['Inventario actual', valueText(selected.variables.queuedUnits) + ' unidades en ' + valueText(selected.variables.queued) + ' cargas'],
        ['Retiradas de stock', valueText(selected.variables.deliveredUnits) + ' u · ' + valueText(selected.variables.dispatchedPallets) + ' estibas completas']);
    } else {
      rows = equipmentParts(selected).map(part => [part.name, part.function]);
      if (!rows.length) rows.push(['Componentes', 'Consulta la geometría del equipo.']);
    }
    const rowHeight = page === 0 ? 34 : 46;
    const pageSize = Math.floor((517 - rowTop) / rowHeight);
    const pages = Math.max(1, Math.ceil(rows.length / pageSize)); entry.equipmentOffset = Math.min(entry.equipmentOffset, pages - 1);
    rows.slice(entry.equipmentOffset * pageSize, (entry.equipmentOffset + 1) * pageSize).forEach(([key, value], index) => {
      const y = rowTop + index * rowHeight;
      const interactive = page === 2 && (this.hologram?.object === selected.object ? this.hologram.groups.some(group => group.names.includes(key)) : entry.preview?.parts.some(part => part.point && part.name === key));
      const active = interactive && entry.previewPart === key, regionKey = 'part-row:' + selected.id + ':' + index;
      const hovered = interactive && Array.from(entry.hovers?.values() || []).includes(regionKey);
      entry.drawing.fillStyle = active ? '#214c59' : hovered ? '#293f55' : index % 2 ? COLORS.card : 'rgba(231,241,255,.025)';
      entry.drawing.fillRect(478, y, 526, rowHeight - 1);
      if (interactive) entry.regions.push({key: regionKey, part: key, x: 478, y, width: 526, height: rowHeight - 1});
      const lines = page ? this.equipmentLines(entry, value, 337, 14) : [value];
      this.text(entry, key, 488, y + (page ? 26 : 22), 14, active || hovered ? COLORS.cyan : COLORS.dim, 157);
      lines.slice(0, 2).forEach((line, i) => this.text(entry, line, 656, y + (lines.length > 1 ? 17 + i * 17 : page ? 26 : 22), 14, COLORS.text, 337));
    });
    if (pages > 1) {
      if (entry.equipmentOffset > 0) this.button(entry, 'previous', '◀', 478, 523, 56, 36);
      this.text(entry, (entry.equipmentOffset + 1) + ' / ' + pages, 548, 546, 14, COLORS.dim);
      if (entry.equipmentOffset < pages - 1) this.button(entry, 'next', '▶', 620, 523, 56, 36);
    }
  }

  equipmentLines(entry, value, width, size) {
    const context = entry.drawing; context.font = size + 'px Arial';
    const measure = text => context.measureText ? context.measureText(text).width : text.length * size * .56;
    const lines = []; let line = '';
    for (const word of String(value).split(' ')) {
      const next = line ? line + ' ' + word : word;
      if (line && measure(next) > width) { lines.push(line); line = word; }
      else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  drawControl(entry, model, selected) {
    const targets = controlTargets(entry, model);
    const rack = selected && rackDefinition(selected.config);
    entry.drawing.fillStyle = COLORS.card; entry.drawing.fillRect(20, 116, 660, 442); entry.drawing.fillRect(700, 116, 304, 442);
    this.text(entry, entry.moduleOnly ? machineName(selected?.config || {type: ''}).toUpperCase() : 'CONTROL · RED CONECTADA', 36, 148, 18, COLORS.cyan, 624);
    this.text(entry, entry.moduleOnly && selected ? equipmentTitle(selected) : model.records.length + ' equipos', 36, 175, 15, COLORS.dim, 624);
    let index = 0;
    COMMANDS.forEach(([action, label, field]) => {
      const supported = targets.filter(record => supportsCommand(record, action, field));
      if (!supported.length) return;
      this.button(entry, action, controlLabel(supported, action, label), 36 + index % 3 * 212, 194 + Math.floor(index / 3) * 72, 200, 54, {action, disabled: !model.live, fontSize: 14});
      index++;
    });
    if (!index && rack) {
      this.text(entry, selected.variables.rackStatus || 'Almacenamiento', 36, 228, 18, COLORS.dim, 624);
    }
    if (entry.regions.some(region => region.action === 'emergency')) {
      this.text(entry, 'EMERGENCIA detiene y queda enclavada.', 36, 446, 17, COLORS.red, 624);
      this.text(entry, 'Rearma la emergencia antes de reanudar la operación.', 36, 477, 15, COLORS.dim, 624);
    }
    if (entry.config.stationView !== 'station') this.text(entry, 'El alcance de la cabecera define qué equipos reciben cada orden.', 36, 516, 14, COLORS.dim, 624);
    this.text(entry, 'ACCIÓN MANUAL DEL EQUIPO', 716, 147, 15, COLORS.cyan, 272);
    this.text(entry, selected ? equipmentTitle(selected) : 'Sin equipo', 716, 176, 18, COLORS.text, 272);
    this.text(entry, 'Actúa sólo sobre esta selección.', 716, 201, 13, COLORS.dim, 272);
    const contextual = equipmentCommands(selected);
    contextual.forEach(([action, label], index) => {
      const text = action === 'operator' ? label + ': ' + (selected.variables.operatorAvailable ? 'DISPONIBLE' : 'NO DISPONIBLE') : label;
      this.button(entry, 'equipment-action-' + action, text, 716, 220 + index * 58, 272, 46, {action, targetId: selected.id, disabled: !model.live, fontSize: 14});
    });
    if (!contextual.length) {
      this.text(entry, rack ? 'Consulta el acceso en Ubicaciones.' : 'Sin acciones manuales disponibles.', 716, 253, 14, COLORS.dim, 272);
    }
    if (model.records.length > 1) {
      this.button(entry, 'machine-previous', '◀ EQUIPO', 716, 420, 132, 40);
      this.button(entry, 'machine-next', 'EQUIPO ▶', 856, 420, 132, 40);
    }
  }

  drawRackLocations(entry, selected, rack) {
    const layout = rackLayout(selected), config = layout.config;
    const rows = selected.record ? this.simulation.palletQueueRuntime.locations(selected.record) : layout.cells;
    const occupied = rows.filter(row => row.status === 'occupied').length, reserved = rows.filter(row => row.status === 'reserved').length;
    this.text(entry, behaviorSchema.warehouseRacks.addressPrefix(config) + ' · ' + rack.label, 24, 136, 20, COLORS.cyan, 976);
    this.text(entry, occupied + ' ocupadas · ' + reserved + ' reservadas · ' + (rows.length - occupied - reserved) + ' libres', 24, 165, 16, COLORS.dim);
    if (rack.mechanism === 'mobile') {
      const state = selected.record?.components.palletQueue.rack;
      for (let i = 0; i < config.rackBanks; i++) this.button(entry, 'aisle-' + i, 'ABRIR PASILLO ' + (i + 1), 24 + 188 * i, 181, 176, 38,
        {rackAction: 'openAisle', value: i, active: state?.openAisle === i, disabled: !state || selected.variables.rackBusy, fontSize: 13});
    }
    if (selected.variables.rackBusy || selected.variables.rackBlocked) this.text(entry, selected.variables.rackStatus, 24, 240, 15, COLORS.amber, 976);
    const size = 5, pages = Math.max(1, Math.ceil(rows.length / size));
    entry.detailPage = Math.min(entry.detailPage, pages - 1);
    rows.slice(entry.detailPage * size, (entry.detailPage + 1) * size).forEach((row, index) => {
      const y = 251 + index * 50;
      entry.drawing.fillStyle = COLORS.card;
      entry.drawing.fillRect(20, y, 984, 44);
      this.text(entry, row.code, 32, y + 28, 17, COLORS.text, 320);
      const status = row.status === 'occupied' ? row.palletId : row.status === 'reserved' ? 'Reserva · ' + row.assignedPalletId : 'Libre';
      this.text(entry, status, 365, y + 28, 17, row.status === 'reserved' ? COLORS.amber : COLORS.dim, 380);
      if (row.status === 'occupied' && AUTOMATIC_RACKS.includes(rack.mechanism)) {
        const presented = selected.variables.rackPresentedSlot === row.index;
        this.button(entry, 'retrieve-' + row.index, presented ? 'EN LA VENTANA' : 'SOLICITAR RETIRO', 782, y + 2, 210, 40,
          {rackAction: 'requestRetrieval', value: row.index, disabled: presented || Boolean(selected.variables.rackBusy), fontSize: 14});
      }
    });
    if (pages > 1) {
      if (entry.detailPage > 0) this.button(entry, 'previous', '◀', 20, 520, 56, 38);
      this.text(entry, (entry.detailPage + 1) + ' / ' + pages, 94, 546, 14, COLORS.dim);
      if (entry.detailPage < pages - 1) this.button(entry, 'next', '▶', 170, 520, 56, 38);
    }
  }

  drawQuickEdit(entry, model, selected) {
    this.text(entry, equipmentTitle(selected), 24, 136, 18, COLORS.cyan, model.records.length > 1 ? 810 : 976);
    if (model.records.length > 1) {
      this.button(entry, 'machine-previous', '◀', 864, 113, 60, 36);
      this.button(entry, 'machine-next', '▶', 940, 113, 60, 36);
    }
    const blocked = this.quickEditor.status(selected.id);
    if (blocked) { this.text(entry, blocked, 24, 182, 17, COLORS.dim, 976); return; }
    if (entry.quickDraft?.record !== selected.record) entry.quickDraft = {...this.quickEditor.settings(selected.id), values: {}};
    const draft = entry.quickDraft, {config, models} = draft;
    const locked = draft.confirm || entry.quickApplying;
    if (models.length > 1) {
      const current = models.findIndex(choice => choice.value === draft.model);
      this.button(entry, 'quick-type-previous', '◀', 24, 153, 62, 42, {quickEdit: 'type', value: models[(current + models.length - 1) % models.length].value, disabled: locked});
      this.text(entry, models[current]?.label || machineName(config), 106, 180, 22, COLORS.text, 790);
      this.button(entry, 'quick-type-next', '▶', 938, 153, 62, 42, {quickEdit: 'type', value: models[(current + 1) % models.length].value, disabled: locked});
    }
    if (draft.rack) {
      const layout = behaviorSchema.warehouseRacks.layout(config);
      this.text(entry, layout.cells.length + ' posiciones · ' + [layout.length, layout.width, layout.height].map(valueText).join(' × ') + ' m (frente × fondo × alto)',
        24, 218, 16, COLORS.dim, 976);
    }
    const top = draft.rack ? 229 : models.length > 1 ? 209 : 156;
    const activeField = draft.fields.find(field => field.key === entry.quickField) || draft.fields[0];
    draft.fields.forEach((field, index) => {
      const x = 24 + index % 2 * 496, y = top + Math.floor(index / 2) * 52;
      const value = config[field.key], uneven = field.key === 'rackBayWidth' && config.rackBayWidths;
      const active = field === activeField, key = 'quick-field-' + field.key;
      const hovered = Array.from(entry.hovers?.values() || []).includes(key);
      entry.drawing.fillStyle = active ? '#264658' : hovered ? '#30465a' : COLORS.card;
      entry.drawing.fillRect(x, y, 480, 48);
      const label = (draft.rack && RACK_FIELD_LABELS[field.key]) || QUICK_FIELD_LABELS[field.key] || (field.label + (field.unit ? ' · ' + field.unit : ''));
      this.text(entry, label, x + 10, y + 30, 15, COLORS.text, active ? 225 : 332);
      const displayValue = uneven ? 'Variable' : field.key === 'maxStackHeight' && value === 0 ? 'Libre' : valueText(value);
      this.text(entry, displayValue, x + (active ? 324 : 374), y + 30, 17, COLORS.cyan, 96);
      entry.regions.push({key, x, y, width: 480, height: 48, quickEdit: 'field', field: field.key, disabled: locked});
      if (active) {
        this.button(entry, 'quick-minus-' + field.key, '−', x + 246, y + 4, 60, 40,
          {quickEdit: 'adjust', field: field.key, direction: -1, disabled: locked || value <= field.min});
        this.button(entry, 'quick-plus-' + field.key, '+', x + 412, y + 4, 60, 40,
          {quickEdit: 'adjust', field: field.key, direction: 1, disabled: locked || value >= field.max});
      }
    });
    const notice = entry.quickApplying ? 'Aplicando los ajustes…' : draft.confirm ? 'Confirma el reinicio del turno con estos ajustes.' :
      entry.quickSaved === selected.id ? 'Cambios aplicados. Puedes guardarlos en Partidas.' : draft.changed ? 'Aplicar ajustes reinicia el turno.' : 'Selecciona el parámetro que quieras ajustar.';
    this.text(entry, notice, 24, 510, 16, draft.confirm ? COLORS.amber : COLORS.dim, 976);
    if (draft.changed && !entry.quickApplying) {
      this.button(entry, 'quick-discard', draft.confirm ? 'VOLVER' : 'DESCARTAR CAMBIOS', 24, 521, 250, 36,
        {quickEdit: draft.confirm ? 'cancel' : 'discard', fontSize: 14});
      this.button(entry, draft.confirm ? 'quick-confirm' : 'quick-apply', draft.confirm ? 'CONFIRMAR Y REINICIAR' : 'APLICAR AJUSTES',
        688, 521, 312, 36, {quickEdit: draft.confirm ? 'apply' : 'review', active: true, fontSize: 14});
    }
  }

  draw(entry, model) {
    const context = entry.drawing; entry.regions = [];
    if (context.setTransform) context.setTransform(entry.canvas.width / WIDTH, 0, 0, entry.canvas.height / HEIGHT, 0, 0);
    spatialPanel.paint(context,WIDTH,HEIGHT,{radius:30});
    this.text(entry, short(entry.config.title || 'SUPERVISIÓN DE LÍNEA', 36), 28, 30, 22, COLORS.text, 390);
    this.text(entry, model.live ? 'EN VIVO · ' + model.records.length + (model.records.length === 1 ? ' equipo' : ' equipos') : 'EDITAR · Pulsa Probar para operar', 20, 55, 15, model.live ? COLORS.green : COLORS.cyan, 330);
    const selected = model.records.find(record => record.id === entry.selectedId), aggregate = entry.moduleOnly && selected ? selected.variables : model.snapshot && model.snapshot.variables || {};
    const rack = selected && rackDefinition(selected.config);
    const measured = model.analytics && model.analytics.summary || {};
    const firstNumber = (...values) => number(values.find(value => typeof value === 'number' && Number.isFinite(value)));
    const status = aggregate.emergency ? 'EMERGENCIA' : aggregate.paused ? 'PAUSA' : aggregate.palletFull ? 'ESTIBAS LLENAS' :
      aggregate.transferBlocked ? 'ESPERANDO SALIDA' : aggregate.powered === false ? 'APAGADA' : aggregate.running === false ? 'DETENIDA' : 'OPERATIVA';
    const extension = entry.extension;
    const packing = entry.config.stationView === 'packing' && extension;
    const station = entry.config.stationView === 'station';
    const supply = packing && extension.operations?.packingChallenge?.supplyStatus();
    if (packing) {
      this.text(entry, 'Mesa de empaque', 756, 30, 16, COLORS.text, 238);
      if (supply) this.text(entry, 'Bandeja · ' + supply.queued + ' / ' + supply.capacity + '    Cinta · ' + supply.tapeRemaining + ' cierres', 680, 55, 15, COLORS.dim);
    } else if (station) {
      this.text(entry, selected ? equipmentTitle(selected) : entry.config.title, 680, 30, 16, COLORS.text, 320);
      const rackStatus = rack && (number(selected.variables.palletCount) + ' / ' + rackLayout(selected).cells.length + ' posiciones ocupadas');
      this.text(entry, rackStatus || status, 680, 55, 15, !rack && aggregate.emergency ? COLORS.red : COLORS.dim, 320);
    } else {
      this.text(entry, 'Entradas ' + firstNumber(measured.entryUnits, aggregate.entryUnits, aggregate.entryCount, aggregate.generated, aggregate.received) + ' u' +
        '   Salidas ' + firstNumber(measured.exitUnits, aggregate.exitUnits, aggregate.exitCount, aggregate.delivered) + ' u' +
        '   En línea ' + firstNumber(aggregate.inFlight, aggregate.queued), 756, 30, 14, COLORS.text, 238);
      this.text(entry, 'Utilización ' + firstNumber(measured.utilization, aggregate.utilization).toFixed(1) + '% · ' + status, 680, 55, 15, aggregate.emergency ? COLORS.red : COLORS.dim);
    }
    const pages = packing ? [[extension.pageId,'ABASTECER'],['stock','EXISTENCIAS']] : [['equipment','EQUIPO']];
    if (!packing) {
      const targets = controlTargets(entry, model);
      const hasControl = equipmentCommands(selected).length || targets.some(record => COMMANDS.some(([action, , field]) => supportsCommand(record, action, field)));
      if (hasControl || !station && model.records.length > 1) pages.push(['control','CONTROL']);
      pages.push(['details', rack ? 'UBICACIONES' : 'VARIABLES'], ['events','EVENTOS']);
    }
    if (selected && this.quickEditor) pages.splice(1, 0, ['quick-edit','EDICIÓN RÁPIDA']);
    if (!packing && !station) {
      pages.unshift(['diagram','RESUMEN'],['analytics','ANALÍTICA']);
      if (extension) pages.unshift([extension.pageId, extension.labelFor?.(entry.config) || extension.label]);
    }
    pages.push(['progress','PARTIDAS']);
    if (!pages.some(([page]) => page === entry.page)) entry.page = pages[0][0];
    const quickWidth = pages.some(([page]) => page === 'quick-edit') ? 164 : 0;
    const tabWidth = ((packing || station ? 988 : 804) - quickWidth) / (pages.length - Number(Boolean(quickWidth)));
    let tabX = 20;
    pages.forEach(([page,label]) => {
      const width = page === 'quick-edit' ? quickWidth : tabWidth;
      this.button(entry,page,label,tabX,70,width-6,36,{page,active:entry.page===page,fontSize: width < 100 ? 12 : 14});
      tabX += width;
    });
    if (!packing && !station) {
      const scopeLabel = {line:'LÍNEA', segment:'TRAMO', module:'MÓDULO'}[entry.config.scope || 'line'];
      this.button(entry, 'scope', 'ALCANCE: ' + (entry.moduleOnly ? 'MÓDULO' : scopeLabel), 828, 70, 176, 36);
    }
    if(extension&&entry.page===extension.pageId){extension.draw(this,entry);
    } else if (entry.page === 'progress') {
      const room = this.ctx.studio?.room;
      this.text(entry,'Escenas guardadas',32,148,24,COLORS.cyan);
      this.text(entry,room ? 'El anfitrión guarda el estado compartido de la sala.' : 'Partidas de este escenario en este navegador',32,181,17);
      this.button(entry,'quick-save','GUARDAR PROGRESO',748,141,228,44,{disabled:!model.live || this.progress.busy || (room && room.role !== 'host')});
      if (!room) {
        const saves = this.progress.saves;
        const pageCount = Math.max(1,Math.ceil(saves.length / 5));
        entry.progressPage = Math.min(entry.progressPage || 0,pageCount-1);
        const offset = entry.progressPage * 5;
        if (!saves.length && !this.progress.busy) this.text(entry,'Aún no hay partidas guardadas.',32,249,18);
        saves.slice(offset,offset+5).forEach((save,i) => {
          const y = 205+i*48;
          this.text(entry,save.name || 'Partida · '+new Date(save.savedAt).toLocaleString('es'),32,y+27,17,COLORS.text,750);
          this.button(entry,'resume-'+save.id,'Reanudar',802,y,174,40,{saveId:save.id,disabled:!model.live || this.progress.busy});
        });
        if (pageCount > 1) {
          this.button(entry,'previous','◀ Anterior',32,506,158,42,{disabled:entry.progressPage===0});
          this.text(entry,'Página '+(entry.progressPage+1)+' / '+pageCount,442,533,16,COLORS.dim);
          this.button(entry,'next','Siguiente ▶',818,506,158,42,{disabled:entry.progressPage===pageCount-1});
        }
      }
      this.text(entry,this.progress.message,32,473,17,COLORS.dim,940);
    } else if (entry.page === 'stock') {
      this.text(entry,'Existencias de empaque',28,144,21,COLORS.cyan);
      ['Referencia','Pedido acumulado','Disponible','Por colocar'].forEach((label,i)=>this.text(entry,label,[28,505,703,859][i],180,16,COLORS.dim));
      const catalog = supply?.catalog || [], pages = Math.max(1,Math.ceil(catalog.length / 10));
      entry.stockPage = Math.min(entry.stockPage || 0,pages-1);
      catalog.slice(entry.stockPage*10,(entry.stockPage+1)*10).forEach((spec,i)=>{
        const row = supply.stock[spec.id], y = 211 + i*30;
        this.text(entry,spec.name,28,y,16,COLORS.text,450);
        [row.ordered,row.available,row.pending].forEach((n,j)=>this.text(entry,String(n),[505,703,859][j],y,16));
      });
      if (pages > 1) {
        this.button(entry,'previous','◀ ANTERIOR',20,520,180,38,{disabled:entry.stockPage === 0});
        this.text(entry,'Página '+(entry.stockPage+1)+' / '+pages,445,546,15,COLORS.dim);
        this.button(entry,'next','SIGUIENTE ▶',824,520,180,38,{disabled:entry.stockPage === pages-1});
      }
    } else if (entry.page === 'diagram') {
      this.drawDiagram(entry, model, selected);
    } else if (entry.page === 'analytics') {
      this.drawAnalytics(entry, model);
    } else if (entry.page === 'equipment') {
      this.drawEquipment(entry, model, selected);
    } else if (entry.page === 'control') {
      this.drawControl(entry, model, selected);
    } else if (entry.page === 'quick-edit') {
      this.drawQuickEdit(entry, model, selected);
    } else if (entry.page === 'details' && rack) {
      this.drawRackLocations(entry, selected, rack);
    } else if (entry.page === 'details') {
      this.text(entry, selected ? selected.object.name : 'Sin equipo conectado', 20, 134, 20, COLORS.cyan);
      const keys = selected ? Object.keys(selected.variables).sort() : [], pages = Math.max(1, Math.ceil(keys.length / PAGE_SIZE));
      entry.detailPage = Math.min(entry.detailPage, pages - 1);
      keys.slice(entry.detailPage * PAGE_SIZE, (entry.detailPage + 1) * PAGE_SIZE).forEach((key, index) => {
        context.fillStyle = index % 2 ? COLORS.card : 'rgba(231,241,255,.025)'; context.fillRect(20, 149 + index * 33, 984, 32);
        this.text(entry, key, 32, 171 + index * 33); this.text(entry, valueText(selected.variables[key]), 425, 171 + index * 33);
      });
      this.text(entry, 'Página ' + (entry.detailPage + 1) + '/' + pages + ' · todas las variables del equipo', 240, 546, 15, COLORS.dim, 560);
    } else {
      const pages = Math.max(1, Math.ceil(model.events.length / PAGE_SIZE)); entry.eventPage = Math.min(entry.eventPage, pages - 1);
      model.events.slice(entry.eventPage * PAGE_SIZE, (entry.eventPage + 1) * PAGE_SIZE).forEach((event, index) => this.text(entry,
        number(event.time).toFixed(1) + ' s · ' + event.type + ' · ' + short(event.message, 83), 24, 142 + index * 33, 15));
      if (!model.events.length) this.text(entry, 'No hay eventos de esta línea.', 24, 160, 18, COLORS.dim);
      this.text(entry, 'Página ' + (entry.eventPage + 1) + '/' + pages + ' · eventos de la línea', 240, 546, 15, COLORS.dim, 560);
    }
    if (entry.page === 'analytics' || entry.page === 'events' || entry.page === 'details' && !rack) {
      this.button(entry, 'previous', '◀ ANTERIOR', 20, 520, 180, 38);
      this.button(entry, 'next', 'SIGUIENTE ▶', 824, 520, 180, 38);
    }
    if (entry.notice) this.text(entry, entry.notice, 20, 572, 13, COLORS.red);
    context.fillStyle=COLORS.cyan;
    for(const x of [9,WIDTH-9])for(const y of [9,HEIGHT-9]) {
      context.fillRect(x===9?x:x-16,y,16,2);
      context.fillRect(x,y===9?y:y-13,2,13);
    }
    entry.texture.needsUpdate = true; entry.dirty = false; this.stats.draws++;
  }

  remove(owner) {
    const entry = this.entries.get(owner); if (!entry) return;
    if (this.hologramEntry === entry) { this.hologram.clear(); this.hologramEntry = null; }
    const input = this.ctx.raycontrol;
    if (input && input.states && input.states[entry.name] === entry.state) {
      input.deactivateState(entry.name); delete input.states[entry.name];
    }
    entry.grip.gesture = null; entry.frame.parent?.remove(entry.frame);
    entry.bar.dispose();
    entry.presses.clear(); entry.preview = null; entry.planes.forEach(plane => { if (plane.parent) plane.parent.remove(plane); });
    if(entry.hiddenMaterial){if([].concat(entry.shell.material||[]).every(m=>entry.hiddenMaterial.includes(m)))entry.shell.material=entry.originalMaterial;entry.hiddenMaterial.forEach(m=>m.dispose());}
    for(const record of entry.retiredSupports||[]){record.materials.forEach((value,material)=>material.visible=value);if(record.nonCollidable===undefined)delete record.object.userData.editorNonCollidable;else record.object.userData.editorNonCollidable=record.nonCollidable;}
    if(entry.retiredSupports&&entry.retiredSupports.length&&this.ctx.collisionWorld&&this.ctx.collisionWorld.invalidate)this.ctx.collisionWorld.invalidate();
    entry.plane.geometry.dispose(); entry.plane.material.dispose(); entry.texture.dispose(); entry.canvas.width = entry.canvas.height = 0; this.entries.delete(owner);
  }

  sync(roomId, delta = 0, editing = false) {
    roomId = String(roomId);
    if (this.roomId !== roomId) { this.dispose(); this.roomId = roomId; }
    this.previewClock += Math.max(0, Math.min(1, number(delta)));
    const found = new Set();
    this.owners(roomId, delta).forEach(owner => {
      const config = rawBehaviors(this.document, owner).find(value => value.type === 'lineMonitor' && value.enabled !== false);
      if (!config) return; found.add(owner);
      const entry = this.entries.get(owner) || this.create(owner, config); if (!entry) return;
      if (JSON.stringify(entry.config) !== JSON.stringify(config) || entry.editing !== editing) { entry.dirty = true; entry.signature = ''; }
      const changedView = entry.config.stationView !== config.stationView;
      if (changedView || entry.config.targetId !== config.targetId) {
        const extension = this.extensionFor(config, owner);
        if (changedView || extension !== entry.extension) {
          entry.moduleOnly = config.stationView === 'station' || config.stationView === 'packing';
          entry.page = extension ? extension.pageId : config.stationView === 'station' ? 'control' : 'diagram';
        }
        entry.extension = extension;
        entry.selectedId = config.targetId;
        entry.selectedProductId = null;
        entry.quickDraft = null;
      }
      entry.config = config; entry.editing = editing;
      const performance = this.ctx.performanceVisibility;
      if(entry.active) entry.grip.update();
      const interactive = !editing && this.simulation.running;
      const expanded = !interactive || entry.bar.mode === 'open';
      const strip = entry.bar.planes[0];
      const inView = entry.grip.gesture || (entry.grip.moved && performance?.isGeometryInView
        ? (expanded && performance.isGeometryInView(entry.plane)) || (interactive && performance.isGeometryInView(strip))
        : !performance?.isVisible || performance.isVisible(owner));
      const shown = visible(owner) && Boolean(inView);
      entry.panelOpen = shown && expanded;
      entry.bar.setView(shown,interactive);
      this.displayResolution.update(entry, delta, editing, shown && expanded);
      const active = shown && interactive, input = this.ctx.raycontrol;
      if (entry.active !== active && input) {
        if (active) input.activateState(entry.name); else { input.deactivateState(entry.name); entry.grip.gesture=null; entry.presses.clear(); entry.pressFeedback = null; }
        entry.active = active; entry.dirty = true;
      }
      entry.elapsed += Math.max(0, Math.min(1, number(delta)));
      if (entry.pressFeedback && entry.pressFeedback.until <= this.previewClock) { entry.pressFeedback = null; entry.dirty = true; }
      if(entry.hoverDirty&&entry.elapsed>=.067){entry.hoverDirty=false;entry.dirty=true;}
      const interval = 1 / Math.max(1, Math.min(10, number(config.refreshHz) || 4));
      if (!shown || !expanded || !entry.dirty && entry.elapsed < interval) return;
      entry.elapsed = 0;
      const model = this.layout(entry, roomId); entry.model = model;
      const analytics = model.analytics, samples = analytics && analytics.history || [];
      const analyticsSignature = analytics && [analytics.observedSeconds, analytics.summary,
        analytics.machines.map(machine => [machine.id, machine.state, machine.metrics, machine.capacity, machine.contents]),
        samples.length, samples[0] && samples[0].time, samples[samples.length - 1], analytics.control];
      const signature = JSON.stringify([entry.extension?.signature(),editing, entry.page, entry.detailPage, entry.eventPage, entry.analysisPage, entry.equipmentPage, entry.equipmentOffset, entry.selectedId, entry.selectedProductId, entry.focused, entry.moduleOnly, entry.previewTurn, entry.page === 'equipment' && (!this.hologram || !model.live) ? Math.floor(this.previewClock*2) : 0, this.quickEditor?.status(entry.selectedId),
        model.records.map(item => [item.id, item.object.name, item.object.matrixWorld.elements, item.config, item.variables]),
        model.products.map(item => [item.contour.map(point => point.toArray()), item.stage, item.sku, item.quality, item.defect]), model.events.map(item => item.id), model.snapshot && model.snapshot.variables, analyticsSignature]);
      if (entry.dirty || signature !== entry.signature) { entry.signature = signature; this.draw(entry, model); }
    });
    Array.from(this.entries.keys()).forEach(owner => { if (!found.has(owner)) this.remove(owner); });
    this.updateHologram(Math.max(0, number(delta)));
    if (!editing && this.simulation.running && !this.ctx.studio?.room && !this.progress.original) this.progress.rememberOriginal();
  }

  extensionFor(config, owner) {
    const extension = this.extension;
    if (extension?.forMonitor) return extension.forMonitor(config, owner);
    return extension?.matches?.(config) !== false ? extension : null;
  }

  setExtension(extension, {keepPanels = false} = {}) {
    if (this.extension === extension) return;
    if (keepPanels) {
      this.extension?.dispose?.();
      this.extension = extension;
      this.entries.forEach(entry => {
        const next = this.extensionFor(entry.config, entry.owner);
        if (entry.page === entry.extension?.pageId && !next) entry.page = 'diagram';
        else if (!entry.extension && next) entry.page = next.pageId;
        entry.extension = next; entry.dirty = true; entry.signature = '';
      });
      this.invalidate();
    } else this.dispose();
    this.extension = extension;
  }

  dispose({releaseExtension=false} = {}) {
    this.progress.closePanel();
    this.progress = new StationProgress(this);
    this.unbindPointer?.(); this.unbindPointer = null;
    Array.from(this.entries.keys()).forEach(owner => this.remove(owner)); this.roomId = null;
    this.extension?.dispose?.();
    if (releaseExtension) this.extension = null;
    this.previewCache.forEach(value => { value.canvas.width = value.canvas.height = 0; }); this.previewCache.clear(); nativeIllustration.clearCache();
    this.hologram?.clear(); this.hologramEntry = null;
    this.inventory = []; this.inventoryStamp = []; this.inventoryDirty = true; this.scanElapsed = 1;
  }
}
