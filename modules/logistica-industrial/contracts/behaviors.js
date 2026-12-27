/* Shared by the browser editor and the SQLite HTTP validation boundary. */
'use strict';
const {normalizeRules, objectReference} = require('../functions/flujo-materiales/schema/automation.js');
const conveyorLayout = require('../functions/bandas/schema/conveyors.js');
const materialSchema = require('../../../packages/render-three/schema/materials.js');
const wearSchema = require('../../../packages/render-three/schema/wear.js');
const infoMessages = require('../../../packages/render-three/schema/info-messages.cjs');
const machineAudio = require('../functions/presentacion/schema/machineAudio.js');
const controlPanels = require('../functions/presentacion/schema/control-panels.js');
const productSources = require('../functions/flujo-materiales/schema/productSources.js');
const processors = require('../functions/procesamiento/schema/processors.js');
const palletQueues = require('../functions/almacenamiento/schema/palletQueues.js');
const warehouseRacks = require('../functions/almacenamiento/schema/warehouseRacks.js');
const conveyorRouting = require('../functions/bandas/schema/conveyorRouting.js');
const robots = require('../functions/robots/schema/robots.js');
const vehicles = require('../functions/montacargas/schema/vehicles.js');
const productEquipment = require('../functions/flujo-materiales/schema/product-equipment.js');
const workshop = require('../../../packages/tools/collaboration/shared/workshop.cjs');

function number(key, label, value, min, max, step) {
  return {key, label, input: 'number', default: value, min, max, step};
}
function text(key, label, value, maxLength, input) {
  return {key, label, input: input || 'text', default: value, maxLength};
}
function checkbox(key, label, value) {
  return {key, label, input: 'checkbox', default: value};
}

const definitions = [
  ...workshop.surfaces.definitions,
  {type: 'facilityPart', label: 'Componente de la instalación', fields: [
    {key: 'role', label: 'Función en el plano', input: 'select', default: 'slab', options: [
      ['slab', 'Piso principal'], ['roof', 'Cubierta'], ['side', 'Pared lateral'],
      ['end', 'Pared frontal o posterior'], ['lintel', 'Dintel'], ['beam', 'Viga'],
      ['fixture', 'Luminaria'], ['glazing', 'Ventanal'], ['dock', 'Muelle y accesorios']
    ].map(([value, label]) => ({value, label}))}
  ]},
  {type: 'warehouseScanner', label: 'Base del lector WMS', fields: []},
  {type: 'hingeDoor', label: 'Puerta abatible interactiva', fields: [
    text('label', 'Rótulo', 'ACCESO', 40), checkbox('open', 'Abierta al iniciar', false),
    number('openAngle', 'Ángulo de apertura (°)', -95, -170, 170, 5),
    number('duration', 'Tiempo de apertura (s)', .7, .2, 4, .1), number('distance', 'Distancia de uso (m)', 3.2, .5, 8, .1)
  ]},
  {type: 'portal', label: 'Portal / cambiar de sala', fields: [
    {key: 'destination', label: 'Buscar destino en', input: 'select', default: 'project', options: [
      {value: 'project', label: 'Niveles del proyecto'}, {value: 'original', label: 'Experiencias originales'}
    ]},
    {key: 'room', label: 'Sala de destino', input: 'room', default: 0, min: 0, max: 9, step: 1},
    text('stopId', 'Parada 360° de llegada', '', 200),
    {key: 'event', label: 'Activar al', input: 'select', default: 'press', options: [
      {value: 'press', label: 'Pulsar'}, {value: 'release', label: 'Soltar'}
    ]},
    // Native portals use absolute local scales, including Vertigo's 0.8.
    number('hoverScale', 'Escala al apuntar', 1.5, 0.01, 8, 0.1)
  ]},
  {type: 'float', label: 'Flotación', fields: [
    number('amplitude', 'Amplitud (m)', 0.02, 0, 2, 0.01), number('speed', 'Velocidad', 3, 0, 20, 0.1)
  ]},
  {type: 'painting', label: 'Cuadro / acercar imagen', fields: [
    number('distance', 'Distancia de activación (m)', 3, 0.1, 30, 0.1),
    number('zoom', 'Tamaño al acercar', 0.4, 0.01, 2, 0.01), number('ratio', 'Proporción de imagen', 1, 0.01, 10, 0.01)
  ]},
  {type: 'graffiti', label: 'Superficie de pintura', fields: [
    number('distance', 'Distancia para pintar (m)', 1, 0.1, 20, 0.1),
    number('brushSize', 'Tamaño del pincel', 0.2, 0.001, 2, 0.001), number('opacity', 'Opacidad', 1, 0, 1, 0.05)
  ]},
  {type: 'note', label: 'Nota de xilófono', fields: [
    text('asset', 'Archivo de audio', 'ogg/xylophone1.ogg', 1000, 'audio'), number('volume', 'Volumen', 1, 0, 2, 0.05)
  ]},
  {type: 'grab', label: 'Agarrar objeto', fields: [
    number('distance', 'Distancia máxima (m)', 6, 0.1, 30, 0.1), checkbox('returnOnRelease', 'Volver al soltar', true)
  ]},
  {type: 'billboard', label: 'Orientarse hacia el visitante', fields: [
    {key: 'axis', label: 'Orientación', input: 'select', default: 'full', options: [{value: 'full', label: 'Hacia la cámara'}, {value: 'yaw', label: 'Sólo giro horizontal'}]}
  ]},
  {type: 'info', label: 'Panel de información', fields: [
    {key: 'messageType', label: 'Tipo de mensaje', input: 'select', default: 'information', options: infoMessages.styles},
    text('title', 'Título', '', 160), text('text', 'Texto', '', 2000, 'textarea'),
    number('fontSize', 'Tamaño de letra', 0.05, 0.01, 1, 0.01),
    text('backgroundColor', 'Color de fondo', infoMessages.styles[0].backgroundColor, 7, 'color'),
    text('accentColor', 'Color de acento', infoMessages.styles[0].accentColor, 7, 'color'),
    text('color', 'Color de texto', '#ffffff', 7, 'color'),
    number('backgroundOpacity', 'Opacidad del fondo', .94, .5, 1, .01),
    {key: 'presentation', label: 'Presentación', input: 'select', default: 'always', options: [
      {value: 'always', label: 'Panel permanente'}, {value: 'nearby', label: 'Al acercarse'}, {value: 'contextual', label: 'Al mirar de cerca'}
    ]},
    number('revealDistance', 'Distancia de lectura (m)', 5, .5, 30, .5), number('fadeDistance', 'Desvanecimiento al alejarse (m)', .75, .1, 5, .1),
    number('fadeTime', 'Tiempo de transición (s)', .22, .05, 2, .05), number('gazeAngle', 'Ángulo de mirada (°)', 110, 20, 160, 5), number('width', 'Ancho de tarjeta (m)', 1, .6, 2, .1)
  ]},
  {type: 'decal', label: 'Decal / imagen sobre superficie', fields: [
    text('asset', 'Imagen', '', 1000, 'image'), text('targetId', 'Superficie de destino', '', 400, 'object'),
    number('width', 'Ancho (m)', 1, 0.01, 100, 0.01), number('height', 'Alto (m)', 1, 0.01, 100, 0.01),
    number('depth', 'Profundidad de proyección (m)', 0.3, 0.001, 100, 0.01),
    number('opacity', 'Opacidad', 1, 0, 1, 0.05), text('color', 'Color', '#ffffff', 7, 'color'),
    {key: 'pattern', label: 'Efecto', input: 'select', default: 'image', options: [
      ['image', 'Imagen'], ['rust', 'Óxido'], ['grime', 'Suciedad'], ['scratches', 'Rayas'], ['chipped', 'Pintura saltada']
    ].map(([value, label]) => ({value, label}))},
    number('seed', 'Variación', 1, 0, 2147483647, 1), number('wearDensity', 'Densidad del desgaste', 0.65, 0, 1, 0.05),
    number('roughness', 'Rugosidad del desgaste', 0.85, 0, 1, 0.05), number('metalness', 'Metal del desgaste', 0.08, 0, 1, 0.05),
    text('stamps', 'Huellas de brocha', '[]', wearSchema.MAX_STAMP_JSON, 'textarea')
  ]},
  {type: 'surfaceMaterial', label: 'Material de superficie', fields: materialSchema.fields},
  {type: 'surfaceWear', label: 'Desgaste con brocha', fields: [text('layers', 'Capas de desgaste', '[]', 512000, 'textarea')]},
  {type: 'machineAudio', label: 'Sonido funcional del equipo', fields: machineAudio.fields},
  {type: 'audioZone', label: 'Zona de sonido', fields: machineAudio.zoneFields},
  {type: 'sound', label: 'Sonido espacial', fields: [
    text('asset', 'Archivo de audio', '', 1000, 'audio'), number('volume', 'Volumen', 1, 0, 2, 0.05),
    checkbox('autoplay', 'Reproducir automáticamente', false), number('interval', 'Intervalo automático (s)', 2, 0.2, 120, 0.1)
  ]},
  {type: 'animation', label: 'Animación del modelo', fields: [
    text('clip', 'Nombre del clip (vacío = primero)', '', 160), number('speed', 'Velocidad', 1, 0, 5, 0.1),
    checkbox('loop', 'Repetir', false)
  ]},
  {type: 'news', label: 'Pantalla de noticias', fields: [
    text('url', 'Archivo JSON', 'tweets.json', 1000), text('hashtag', 'Etiqueta', '#helloWebXR', 160),
    number('interval', 'Cambiar noticia cada (s)', 3, 1, 120, 1)
  ]},
  {type: 'teleport', label: 'Superficie de teletransporte VR', fields: []},
  {type: 'collision', label: 'Colisiones', fields: [
    {key: 'mode', label: 'Respuesta', input: 'select', default: 'solid', options: [
      {value: 'solid', label: 'Sólido · bloquear movimiento'}, {value: 'trigger', label: 'Detección · permitir atravesar'}
    ]}
  ]},
  {type: 'motion', label: 'Movimiento configurable', fields: [
    {key: 'mode', label: 'Movimiento', input: 'select', default: 'linear', options: [
      {value: 'linear', label: 'Lineal'}, {value: 'rotation', label: 'Rotación'}, {value: 'oscillate', label: 'Oscilación'}
    ]},
    {key: 'axis', label: 'Eje local', input: 'select', default: 'x', options: ['x', 'y', 'z'].map(value => ({value, label: value.toUpperCase()}))},
    number('speed', 'Velocidad (m/s o rad/s)', 0.4, -20, 20, 0.05),
    number('amplitude', 'Amplitud de oscilación (m)', 0.5, 0, 20, 0.05)
  ]},
  {type: 'conveyor', label: 'Banda transportadora simulada', fields: [
    text('equipmentId', 'Identidad del equipo', '', 100), number('equipmentVersion', 'Versión del equipo', 1, 1, 1, 1),
    {key: 'drive', label: 'Accionamiento', input: 'select', default: 'motor', options: [['motor', 'Motorizado'], ['gravity', 'Gravedad · aproximación cinemática'], ['manual', 'Manual · sin accionamiento']].map(([value, label]) => ({value, label}))},
    {key: 'mechanism', label: 'Mecanismo', input: 'select', default: 'transport', options: [['transport', 'Transporte continuo'], ['liftTransfer', 'Transferencia elevable'], ['turntable', 'Mesa giratoria'], ['pusher', 'Empujador'], ['steer', 'Ruedas orientables'], ['merge', 'Unión coordinada'], ['distributor', 'Distribuidor'], ['zones', 'Acumulación por zonas'], ['elevator', 'Elevador vertical'], ['loading', 'Estación de carga']].map(([value, label]) => ({value, label}))},
    {key: 'layout', label: 'Tipología', input: 'select', default: 'straight', options: [['straight', 'Recta'], ['curveLeft', 'Curva izquierda'], ['curveRight', 'Curva derecha'], ['tee', 'Unión en T']].map(([value, label]) => ({value, label}))},
    {key: 'surface', label: 'Superficie', input: 'select', default: 'rollers', options: [{value: 'rollers', label: 'Rodillos'}, {value: 'belt', label: 'Cinta continua'}, {value: 'chains', label: 'Cadenas para pallets'}, {value: 'modular', label: 'Banda modular'}]},
    {key: 'role', label: 'Función en la línea', input: 'select', default: 'standalone', options: [['standalone', 'Equipo independiente'], ['start', 'Inicio / alimentación'], ['middle', 'Tramo intermedio'], ['end', 'Final']].map(([value, label]) => ({value, label}))},
    {key: 'axis', label: 'Eje de transporte', input: 'select', default: 'x', options: [{value: 'x', label: 'X'}, {value: 'z', label: 'Z'}]},
    number('length', 'Longitud de recorrido (m)', 4, 0.1, 100, 0.1),
    number('width', 'Ancho (m)', 1, 0.1, 20, 0.1),
    number('supportHeight', 'Altura de apoyos sobre el piso (m)', 1, .5, 5, .05),
    number('rise', 'Desnivel entrada → salida (m)', 0, -8, 8, .05), number('rollerPitch', 'Paso entre rodillos (m)', .15, .02, .5, .01),
    {key: 'gradeProfile', label: 'Transición de pendiente', input: 'select', default: 'linear', options: [{value: 'linear', label: 'Pendiente constante'}, {value: 'smooth', label: 'Transiciones suaves y extremos horizontales'}]},
    number('maxLoad', 'Masa máxima configurada (kg)', 50, .1, 3000, 1), number('clearance', 'Altura libre configurada (m)', 3, .1, 6, .05),
    checkbox('cleats', 'Incluir tacos de arrastre', false), number('zoneLength', 'Longitud de zona (m)', .6, .2, 5, .05),
    number('actuatorTime', 'Tiempo de elevación / empuje (s)', .5, .1, 30, .1), number('turnTime', 'Tiempo de giro a 90° (s)', 1.5, .1, 60, .1),
    number('verticalSpeed', 'Velocidad de elevación (m/s)', .4, .05, 2, .05), number('rollingResistance', 'Resistencia a rodadura didáctica', .02, 0, .2, .005),
    {key: 'loadingMode', label: 'Operación de la estación', input: 'select', default: 'automatic', options: [{value: 'manual', label: 'Acción del operador'}, {value: 'automatic', label: 'Alimentación automática'}]},
    checkbox('requiresOperator', 'Requiere operario disponible', false), checkbox('operatorAvailable', 'Operario disponible', false),
    number('operationTime', 'Tiempo de carga / descarga (s)', 2, .1, 120, .1),
    number('radius', 'Radio de curva (m)', 1.5, 0.2, 50, 0.1), number('curveAngle', 'Ángulo de curva (°)', 90, 15, 180, 15),
    {key: 'junctionMode', label: 'Función de la T', input: 'select', default: 'split', options: [{value: 'split', label: 'Distribuir hacia dos salidas'}, {value: 'merge', label: 'Unir dos entradas'}]},
    number('mergeAngle', 'Ángulo de la entrada de unión (°)', 45, 30, 90, 5),
    {key: 'branchSide', label: 'Lado del ramal', input: 'select', default: 'left', options: [{value: 'left', label: 'Izquierda'}, {value: 'right', label: 'Derecha'}]},
    {key: 'routing', label: 'Distribuir productos', input: 'select', default: 'primary', options: [{value: 'primary', label: 'Salida recta'}, {value: 'branch', label: 'Ramal lateral'}, {value: 'alternate', label: 'Alternar salidas'}, {value: 'rules', label: 'Clasificar por atributos'}, {value: 'percentage', label: 'Distribuir por porcentaje'}]},
    text('routingRules', 'Reglas de clasificación', '[]', conveyorRouting.MAX_RULES_JSON, 'textarea'),
    {key: 'routingDefault', label: 'Salida si ninguna regla coincide', input: 'select', default: 'main', options: [{value: 'main', label: 'Salida recta'}, {value: 'branch', label: 'Ramal lateral'}]},
    number('branchPercentage', 'Porcentaje hacia el ramal lateral', 50, 0, 100, 0.1),
    checkbox('withSensors', 'Incluir sensores', true), checkbox('withPanel', 'Incluir panel de mando', true), controlPanels.field(), checkbox('withPallet', 'Pallet incorporado antiguo', false),
    text('outputId', 'Salida recta → módulo', '', 400, 'object'),
    {key: 'outputPort', label: 'Entrada del siguiente módulo', input: 'select', default: 'input', options: [{value: 'input', label: 'Entrada principal'}, {value: 'branch', label: 'Entrada lateral de T (unión)'}]},
    text('branchId', 'Ramal → módulo', '', 400, 'object'),
    {key: 'branchPort', label: 'Entrada del ramal conectado', input: 'select', default: 'input', options: [{value: 'input', label: 'Entrada principal'}, {value: 'branch', label: 'Entrada lateral de T (unión)'}]},
    number('speed', 'Velocidad (m/s)', 0.4, -20, 20, 0.05), checkbox('running', 'Arranque inicial', true),
    checkbox('powered', 'Alimentación inicial', true), checkbox('paused', 'Pausa inicial', false),
    checkbox('autoSpawn', 'Generador de respaldo (sin alimentación externa)', true),
    number('spawnInterval', 'Intervalo del generador de respaldo (s)', 3, 0.1, 120, 0.1),
    number('maxPackages', 'Máximo de paquetes', 20, 1, 100, 1)
  ]},
  {type: 'source', label: 'Source / generador y cola FIFO', fields: [
    checkbox('withPanel', 'Panel de control local', true),
    checkbox('running', 'En marcha', true), checkbox('paused', 'Pausa inicial', false), checkbox('autoGenerate', 'Generar automáticamente', true),
    {key: 'generationMode', label: 'Selección de productos', input: 'select', default: 'single', options: [{value: 'single', label: 'Un solo tipo'}, {value: 'sequence', label: 'Catálogo en secuencia'}, {value: 'random', label: 'Catálogo aleatorio'}]},
    {key: 'productType', label: 'Tipo de producto', input: 'select', default: 'box', options: productEquipment.PRODUCT_TYPES},
    {key: 'productVariant', label: 'Modelo del producto', input: 'select', default: '', options: [{value: '', label: 'Automático por tipo'}].concat(productEquipment.VARIANTS.map(item => ({value: item.id, label: item.name})))},
    number('units', 'Unidades contenidas en cada producto', 1, 1, 64, 1),
    number('width', 'Ancho del producto (m)', 0.25, 0.05, 2, 0.05), number('height', 'Alto del producto (m)', 0.25, 0.05, 2, 0.05), number('depth', 'Fondo del producto (m)', 0.25, 0.05, 2, 0.05),
    number('mass', 'Masa por unidad (kg)', 1, .01, 3000, .1),
    {key: 'base', label: 'Base del producto', input: 'select', default: 'flat', options: [['flat', 'Plana'], ['rigid', 'Bandeja rígida'], ['runners', 'Patines de pallet'], ['unstable', 'Inestable']].map(([value, label]) => ({value, label}))},
    text('color', 'Color del producto', '#b78b53', 7, 'color'), text('catalog', 'Catálogo de productos', '[]', productSources.MAX_CATALOG_JSON, 'textarea'),
    {key: 'quality', label: 'Calidad del producto', input: 'select', default: 'good', options: [{value: 'good', label: 'Conforme'}, {value: 'defective', label: 'Defectuoso'}]},
    {key: 'defect', label: 'Tipo de defecto simulado', input: 'select', default: 'none', options: conveyorRouting.fields.find(field => field.value === 'defect').options},
    number('defectRate', 'Porcentaje de defectos simulados', 0, 0, 100, 0.1),
    number('seed', 'Semilla de mezcla', 1, 0, 2147483647, 1),
    {key: 'loadMode', label: 'Unidad de carga', input: 'select', default: 'individual', options: [{value: 'individual', label: 'Producto individual'}, {value: 'pallet', label: 'Pallet completo'}]},
    {key: 'palletType', label: 'Formato de pallet', input: 'select', default: 'custom', options: productSources.pallets.types.map(value => ({value: value.id, label: value.label}))},
    {key: 'palletMaterial', label: 'Material de pallet', input: 'select', default: 'wood', options: [{value: 'wood', label: 'Madera'}, {value: 'plastic', label: 'Plastico'}]},
    {key: 'palletPacking', label: 'Distribucion de carga', input: 'select', default: 'grid', options: [{value: 'grid', label: 'Cuadricula configurada'}, {value: 'fit', label: 'Ajustar a dimensiones reales'}]},
    number('palletWidth', 'Largo de pallet personalizado (m)', 1.2, .4, 4, .05), number('palletDepth', 'Ancho de pallet personalizado (m)', 1, .4, 4, .05),
    number('palletColumns', 'Columnas del pallet', 2, 1, 8, 1), number('palletRows', 'Filas del pallet', 2, 1, 8, 1), number('palletLayers', 'Capas del pallet', 1, 1, 5, 1),
    number('capacity', 'Capacidad de cola (cargas)', 8, 1, 64, 1), number('interval', 'Generar cada (s)', 3, 0.1, 120, 0.1),
    number('initialCount', 'Cargas iniciales', 0, 0, 64, 1), number('totalLimit', 'Límite total (0 = continuo)', 0, 0, 100000, 1),
    {key: 'delivery', label: 'Entrega de la cola', input: 'select', default: 'manual', options: [{value: 'manual', label: 'Retirar manualmente'}, {value: 'automatic', label: 'Conexión de flujo automática'}]},
    text('outputId', 'Flujo → siguiente equipo', '', 400, 'object'),
    {key: 'outputPort', label: 'Entrada del equipo siguiente', input: 'select', default: 'input', options: [{value: 'input', label: 'Entrada principal'}, {value: 'branch', label: 'Entrada lateral de T'}]},
    number('outputInterval', 'Despachar cada (s)', 1, 0.1, 120, 0.1)
  ]},
  {type: 'processor', label: 'Máquina de procesamiento / Combiner / Separator', fields: [
    text('catalogueEquipmentId', 'Equipo del catálogo industrial', '', 120),
    text('operationParametersJson', 'Parámetros de la operación (JSON)', '{}', 8000),
    checkbox('withPanel', 'Panel de control local', true),
    {key: 'mode', label: 'Tipo de procesamiento', input: 'select', default: 'process', options: [['process', 'Procesar una carga'], ['combiner', 'Combiner · agrupar cargas'], ['separator', 'Separator · dividir lotes / pallets']].map(([value, label]) => ({value, label}))},
    checkbox('powered', 'Alimentación inicial', false), checkbox('running', 'Arranque inicial', false), checkbox('paused', 'Pausa inicial', false), checkbox('emergency', 'Emergencia inicial', false),
    number('processTime', 'Tiempo de proceso por ciclo (s)', 5, 0.1, 3600, 0.1), number('setupTime', 'Tiempo de preparación / setup (s)', 2, 0, 3600, 0.1),
    {key: 'setupPolicy', label: 'Realizar preparación', input: 'select', default: 'productChange', options: [['startup', 'Al iniciar la máquina'], ['productChange', 'Al iniciar y cambiar de producto'], ['eachBatch', 'En cada ciclo']].map(([value, label]) => ({value, label}))},
    checkbox('requiresOperator', 'Requiere operario', false), checkbox('operatorAvailable', 'Operario disponible al iniciar', false),
    number('capacity', 'Capacidad de entrada (cargas)', 8, 1, 64, 1), number('parallelism', 'Puestos de proceso simultáneos', 1, 1, 8, 1), number('outputCapacity', 'Capacidad de salida (cargas)', 8, 1, 64, 1),
    number('combineCount', 'Cargas por combinación', 2, 2, 16, 1), number('splitCount', 'Máximo de grupos de salida', 2, 2, 16, 1),
    number('length', 'Largo de la máquina (m)', 3, 1.5, 8, 0.1), number('width', 'Ancho de la máquina (m)', 1.6, 0.6, 6, 0.1),
    {key: 'delivery', label: 'Entrega de productos procesados', input: 'select', default: 'automatic', options: [{value: 'manual', label: 'Retirar manualmente'}, {value: 'automatic', label: 'Conexión de flujo automática'}]},
    text('outputId', 'Flujo → siguiente equipo', '', 400, 'object'),
    {key: 'outputPort', label: 'Entrada del equipo siguiente', input: 'select', default: 'input', options: [{value: 'input', label: 'Entrada principal'}, {value: 'branch', label: 'Entrada lateral de T'}]},
    number('outputInterval', 'Despachar cada (s)', 0.5, 0.1, 120, 0.1)
  ]},
  {type: 'palletQueue', label: 'Pallet Queue / almacén temporal con estibas', fields: [
    checkbox('withPanel', 'Panel de control local', true),
    number('palletCapacity', 'Posiciones de pallets', 1, 1, 4, 1), number('palletBayColumns', 'Pallets por fila', 2, 1, 2, 1), checkbox('acceptsPallets', 'Recibir pallets completos', false),
    checkbox('palletize', 'Consolidar cajas reales sobre pallet para montacargas', false),
    number('palletizeLimit', 'Pallets vacíos disponibles por ejecución', 2, 1, 32, 1),
    text('packingBoxPrefix','Reto de empaque · prefijo SKU de cajas','',80),
    text('packingUnitPrefix','Reto de empaque · prefijo SKU de productos','',80),
    checkbox('packingEnabled', 'Habilitar reto de empaque', false),
    text('packingRackId','Reto de empaque · estantería de entrega opcional','',400,'object'),
    text('packingSupplySourceId','Mesa de empaque · fuente de reposición','',400,'object'),
    number('packingTapePerRoll','Mesa de empaque · precintos por rollo',6,1,100,1),
    number('packingUnitsPerBox','Reto de empaque · unidades por caja',3,1,32,1),
    number('packingTargetSeconds','Reto de empaque · tiempo objetivo (s)',300,10,7200,1),
    {key: 'palletType', label: 'Formato de pallet', input: 'select', default: 'custom', options: productSources.pallets.types.map(value => ({value: value.id, label: value.label}))},
    {key: 'palletMaterial', label: 'Material de pallet', input: 'select', default: 'wood', options: [{value: 'wood', label: 'Madera'}, {value: 'plastic', label: 'Plastico'}]},
    {key: 'layoutMode', label: 'Distribucion en estibas', input: 'select', default: 'grid', options: [{value: 'grid', label: 'Cuadricula configurada'}, {value: 'fit', label: 'Empaque por dimensiones reales (hasta 5 niveles)'}]},
    number('maxStackHeight', 'Altura maxima de mercancia sobre pallet (0 = libre)', 0, 0, 5, .05),
    checkbox('running', 'Aceptar y entregar productos', true), checkbox('paused', 'Pausa inicial', false),
    number('width', 'Ancho de la estiba (m)', 1.2, 0.4, 4, 0.05), number('depth', 'Fondo de la estiba (m)', 1.05, 0.4, 4, 0.05),
    number('columns', 'Columnas de productos', 4, 1, 8, 1), number('rows', 'Filas de productos', 3, 1, 8, 1), number('layers', 'Niveles de apilado', 4, 1, 8, 1),
    number('capacity', 'Capacidad del almacén (cargas)', 48, 1, 500, 1),
    checkbox('autoRelease', 'Despachar estibas llenas como salida del sistema', false),
    {key: 'releasePolicy', label: 'Disparador de despacho de estiba', input: 'select', default: 'stockFull', options: [{value: 'stockFull', label: 'Al llenar todas las posiciones'}, {value: 'palletFull', label: 'Al completar una estiba'}]},
    checkbox('autoReleasePressure', 'Permitir despacho de estiba llena ante limite global de cargas', false),
    number('releaseInterval', 'Tiempo de despacho de estiba (s)', 3, .1, 120, .1),
    {key: 'delivery', label: 'Retiro de productos almacenados', input: 'select', default: 'manual', options: [{value: 'manual', label: 'Retirar manualmente'}, {value: 'automatic', label: 'Conexión de flujo automática'}]},
    text('outputId', 'Flujo → siguiente equipo', '', 400, 'object'),
    {key: 'outputPort', label: 'Entrada del equipo siguiente', input: 'select', default: 'input', options: [{value: 'input', label: 'Entrada principal'}, {value: 'branch', label: 'Entrada lateral de T'}]},
    number('outputInterval', 'Despachar cada (s)', 1, 0.1, 120, 0.1)
  ]},
  {type: 'sensor', label: 'Sensor de presencia simulado', fields: [
    text('sourceId', 'Banda de origen', '', 400, 'object'), checkbox('normallyClosed', 'Contacto normalmente cerrado', false)
  ]},
  {type: 'product', label: 'Producto manipulable / caja', fields: [
    checkbox('packingEnabled', 'Recipiente abierto para colocación manual', false),
    checkbox('manualUnpacking', 'Cajas individuales extraíbles del pallet', false),
    number('mass', 'Masa del producto (kg)', 1, .01, 3000, .1), number('initialVelocity', 'Impulso inicial en gravedad (m/s)', 0, 0, 5, .05),
    {key: 'base', label: 'Base del producto', input: 'select', default: 'flat', options: [['flat', 'Plana'], ['rigid', 'Bandeja rígida'], ['runners', 'Patines de pallet'], ['unstable', 'Inestable']].map(([value, label]) => ({value, label}))},
    text('sourceId', 'Banda preferida (vacío = cercana)', '', 400, 'object'),
    text('sku', 'Código / SKU', 'product', 64),
    {key: 'productType', label: 'Tipo de producto', input: 'select', default: 'box', options: conveyorRouting.fields.find(field => field.value === 'productType').options},
    text('color', 'Color de clasificación', '#b78b53', 7, 'color'),
    {key: 'quality', label: 'Calidad', input: 'select', default: 'good', options: [{value: 'good', label: 'Conforme'}, {value: 'defective', label: 'Defectuoso'}]},
    {key: 'defect', label: 'Defecto', input: 'select', default: 'none', options: conveyorRouting.fields.find(field => field.value === 'defect').options}
  ]},
  {type: 'automation', label: 'Automatización por reglas', fields: [text('rules', 'Reglas JSON (sin ejecutar código)', '[]', 32000, 'textarea')]},
  {type: 'analytics', label: 'Registro de variables', fields: [number('interval', 'Muestrear cada (s)', 1, 0.1, 60, 0.1)]},
  {type: 'lineMonitor', label: 'Monitor interactivo de línea (ratón / VR)', fields: [
    text('targetId', 'Equipo vinculado', '', 400, 'object'),
    {key:'stationView',label:'Puesto del monitor',input:'select',default:'general',options:[
      {value:'general',label:'Supervisión general'},{value:'receiving',label:'Recepción'},
      {value:'packing',label:'Abastecimiento de empaque'},{value:'station',label:'Equipo de la estación'}
    ]},
    text('receivingRackId', 'Almacén de la línea · opcional', '', 400, 'object'),
    text('receivingDockId', 'Muelle de recepción · opcional', '', 400, 'object'),
    text('dispatchId', 'Puesto de expedición · opcional', '', 400, 'object'),
    {key: 'scope', label: 'Alcance', input: 'select', default: 'line', options: [{value: 'line', label: 'Toda la línea conectada'}, {value: 'segment', label: 'Tramo de transportadores'}, {value: 'module', label: 'Solo este equipo'}]},
    text('title', 'Título del monitor', 'Monitor de producción', 120),
    number('refreshHz', 'Actualizaciones por segundo', 4, 1, 10, 1)
  ]},
  {type: 'control', label: 'Control de simulación (ratón / VR)', fields: [
    text('targetId', 'Objeto controlado (vacío = este)', '', 400, 'object'),
    {key: 'scope', label: 'Alcance del panel', input: 'select', default: 'module', options: [{value: 'module', label: 'Solo este módulo'}, {value: 'segment', label: 'Hasta el siguiente panel'}, {value: 'line', label: 'Toda la línea conectada'}]},
    {key: 'variable', label: 'Variable', input: 'select', default: 'running', options: ['running', 'emergency', 'enabled', 'speed', 'powered', 'paused', 'autoSpawn', 'autoGenerate', 'interval', 'outputInterval', 'processTime', 'setupTime', 'operatorAvailable'].map(value => ({value, label: value}))},
    {key: 'mode', label: 'Acción', input: 'select', default: 'set', options: [{value: 'set', label: 'Asignar'}, {value: 'toggle', label: 'Alternar'}, {value: 'command', label: 'Mando de máquina'}]},
    {key: 'command', label: 'Mando', input: 'select', default: 'start', options: [
      ['start', 'Arrancar'], ['stop', 'Parar'], ['pause', 'Pausar / continuar'], ['powerOn', 'Encender'], ['powerOff', 'Apagar'],
      ['speedUp', 'Aumentar velocidad'], ['speedDown', 'Reducir velocidad'], ['insertBox', 'Insertar caja'], ['emergency', 'Enclavar emergencia'], ['resetEmergency', 'Rearmar emergencia'],
      ['generate', 'Generar una carga'], ['dispatch', 'Despachar primera carga'], ['dispatchPallet', 'Retirar estiba completa'], ['clearQueue', 'Vaciar cola'], ['operator', 'Alternar disponibilidad del operario'],
      ['pickup', 'Vehículo · tomar carga'], ['release', 'Vehículo · depositar carga'], ['parkingBrake', 'Vehículo · freno de estacionamiento'], ['lights', 'Vehículo · luces'], ['horn', 'Vehículo · bocina'], ['couple', 'Vehículo · enganchar'], ['uncouple', 'Vehículo · desenganchar']
    ].map(([value, label]) => ({value, label}))},
    number('value', 'Valor (0 = falso; 1 = verdadero)', 1, -20, 20, 0.05)
  ]}
];
definitions.push({type: 'robot', label: 'Robot · manipulación y logística', fields: robots.fields()});
definitions.find(value => value.type === 'palletQueue').fields.push(...warehouseRacks.FIELDS);
definitions.find(value => value.type === 'palletQueue').fields.find(field => field.key === 'palletCapacity').max = 128;
definitions.find(value => value.type === 'control').fields.find(field => field.key === 'variable').options.push(...['rackSelectedSlot', 'rackOpenAisle', 'rackMechanismSpeed'].map(value => ({value, label: value})));
definitions.find(value => value.type === 'control').fields.find(field => field.key === 'command').options.push(...[
  ['requestRetrieval', 'Estantería · solicitar posición'], ['openAisle', 'Estantería · abrir pasillo'], ['prepareRackInput', 'Estantería · preparar entrada Push-Back']
].map(([value, label]) => ({value, label})));
definitions.find(value => value.type === 'control').fields.find(field => field.key === 'value').max = 127;
definitions.push({type: 'vehicle', label: 'Vehículo industrial · conducción y carga', fields: vehicles.fields()});
const productDefinition = definitions.find(item => item.type === 'product');
const productOptionalFields = productEquipment.fields().filter(field => !productDefinition.fields.some(item => item.key === field.key));
productDefinition.fields.push(...productOptionalFields, text('packingStationId', 'Puesto de empaque', '', 400, 'object'),
  number('initialStorageSlot', 'Posición de inventario inicial', 0, 0, 500, 1));
const objectPhysics = require('../../../packages/physics/shared/object-physics.cjs');
productDefinition.fields.push(...objectPhysics.FIELDS);
definitions.find(item => item.type === 'source').fields.push(...objectPhysics.FIELDS);

function definitionFor(type) {
  return definitions.find(definition => definition.type === type) || null;
}

function plain(value) {
  return value && typeof value === 'object' && !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}

// References are resolved by AssetLibrary on this origin. Never accept a scheme,
// absolute path, traversal, query, fragment or an encoded alternate spelling.
function assetReference(value, allowEmpty) {
  if (typeof value !== 'string' || value.length > 1000 || (!allowEmpty && !value) ||
    /[\x00-\x1f\x7f:%?#\\]/.test(value) || value.startsWith('/') ||
    (value && value.split('/').some(segment => !segment || segment === '.' || segment === '..'))) {
    throw new Error('La referencia de archivo debe ser una ruta relativa o un archivo importado.');
  }
  return value;
}

function defaultBehavior(type) {
  const definition = definitionFor(type);
  if (!definition) throw new Error('Función de objeto no compatible: ' + String(type));
  if (type === 'surfaceMaterial') return materialSchema.normalizeMaterial({type});
  if (type === 'robot') return robots.normalize({type});
  if (type === 'vehicle') return vehicles.normalize({type});
  if (type === 'machineAudio' || type === 'audioZone') return machineAudio.normalize(type, {type});
  const result = {type, enabled: true};
  definition.fields.forEach(field => { result[field.key] = field.default; });
  if (type === 'portal') { delete result.destination; delete result.stopId; }
  if (type === 'info') ['messageType', 'backgroundColor', 'accentColor', 'backgroundOpacity'].forEach(key => delete result[key]);
  if (type === 'lineMonitor') ['stationView', 'receivingRackId', 'receivingDockId', 'dispatchId'].forEach(key => delete result[key]);
  if (type === 'palletQueue') warehouseRacks.FIELDS.forEach(field => delete result[field.key]);
  if (type === 'palletQueue') ['packingEnabled','packingBoxPrefix','packingUnitPrefix','packingRackId','packingSupplySourceId','packingTapePerRoll','packingUnitsPerBox','packingTargetSeconds'].forEach(key=>delete result[key]);
  if (type === 'product') {
    productOptionalFields.forEach(field => delete result[field.key]);
    delete result.packingStationId;
    delete result.initialStorageSlot;
  }
  return result;
}

function preserveCatalogueIdentity(result, value) {
  if (value.catalogueEquipmentId) {
    if (typeof value.catalogueEquipmentId !== 'string' || value.catalogueEquipmentId.length > 120) throw new Error('Identidad de catálogo inválida.');
    const definition = require('../functions/equipamiento/schema/equipmentCatalog.cjs').definition(value.catalogueEquipmentId);
    if (!definition) throw new Error('Equipo de catálogo no registrado.');
    if (definition.behaviorType && definition.behaviorType !== result.type) throw new Error('El equipo no corresponde a esta función.');
    result.catalogueEquipmentId = definition.id;
    const presentation=require('../functions/equipamiento/schema/equipmentCatalog.cjs').normalize(definition.id,value);
    for(const key of ['height','wear','detail','frameColor','accentColor'])result[key]=presentation[key];
    if(!['low','balanced','high'].includes(result.detail))throw new Error('Nivel de detalle de catálogo no compatible.');
  }
  if (value.catalogueToolId) {
    const tool = require('../functions/equipamiento/schema/equipmentCatalog.cjs').definition(value.catalogueToolId);
    if (result.type !== 'robot' || !tool || tool.role !== 'tool') throw new Error('Acople de herramienta incompatible.');
    result.catalogueToolId = tool.id;
  }
  return result;
}
function normalizeBehaviors(list) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list) || list.length > 16) throw new Error('El objeto admite hasta 16 funciones.');
  const types = new Set();
  return list.map(value => {
    if (!plain(value) || typeof value.type !== 'string') throw new Error('Función de objeto inválida.');
    const definition = definitionFor(value.type);
    if (!definition) throw new Error('Función de objeto no compatible: ' + value.type);
    if (types.has(value.type)) throw new Error('Una función no puede repetirse en el mismo objeto.');
    types.add(value.type);
    if (value.type === 'surfaceMaterial') return materialSchema.normalizeMaterial(value);
    if (value.type === 'robot') return preserveCatalogueIdentity(robots.normalize(value), value);
    if (value.type === 'vehicle') return preserveCatalogueIdentity(vehicles.normalize(value), value);
    if (value.type === 'machineAudio' || value.type === 'audioZone') return machineAudio.normalize(value.type, value);
    const result = preserveCatalogueIdentity(defaultBehavior(value.type), value);
    // Presentation is opt-in. Validating an old saved project must not add
    // authoring defaults to its existing info/billboard records.
    if (value.type === 'info') {
      const optional = ['presentation', 'revealDistance', 'fadeDistance', 'fadeTime', 'gazeAngle', 'width'];
      if (optional.every(key => value[key] === undefined)) optional.forEach(key => delete result[key]);
    }
    if (value.type === 'billboard' && value.axis === undefined) delete result.axis;
    if (value.enabled !== undefined) {
      if (typeof value.enabled !== 'boolean') throw new Error('La activación de una función debe ser verdadero o falso.');
      result.enabled = value.enabled;
    }
    definition.fields.forEach(field => {
      if (value[field.key] === undefined) return;
      const item = value[field.key];
      const label = definition.label + ': ' + field.label;
      if (field.input === 'number' || field.input === 'room') {
        const minimum = value.type === 'product' && field.key === 'height' && value.catalogueEquipmentId === 'equipment.product.slip-sheet' ? .001 : field.min;
        if (typeof item !== 'number' || !Number.isFinite(item) || item < minimum || item > field.max ||
          (field.input === 'room' && !Number.isInteger(item))) throw new Error('Valor fuera de rango en ' + label + '.');
      } else if (field.input === 'checkbox') {
        if (typeof item !== 'boolean') throw new Error('Valor inválido en ' + label + '.');
      } else if (field.input === 'select') {
        if (!field.options.some(option => option.value === item)) throw new Error('Opción inválida en ' + label + '.');
      } else if (field.input === 'color') {
        if (typeof item !== 'string' || !/^#[a-f0-9]{6}$/i.test(item)) throw new Error('El color debe tener formato #RRGGBB.');
      } else if (typeof item !== 'string' || item.length > field.maxLength) {
        throw new Error('Texto demasiado largo o inválido en ' + label + '.');
      }
      result[field.key] = field.input === 'color' ? item.toLowerCase() : item;
    });
    if (value.type === 'portal') {
      if (!result.stopId || result.destination !== 'project') delete result.stopId;
      else require('../../../packages/project-model/shared/tour-media.cjs').id(result.stopId);
    }
    if (value.type === 'workshopBrowser') {
      const address = result.startUrl.trim();
      if (address.startsWith('smarttwin:')) throw new Error('La dirección inicial debe usar HTTPS.');
      result.startUrl = address ? workshop.webSource(address).url : '';
    }
    if (value.type === 'product') {
      if(result.packingEnabled&&!['tote','crate'].includes(result.productType))throw new Error('El llenado manual necesita un contenedor abierto o una caja plástica abierta.');
      if (value.variant) Object.assign(result, productEquipment.normalize(Object.assign({}, result, value)));
      else productOptionalFields.forEach(field => delete result[field.key]);
    }
    if (value.type === 'sound' || value.type === 'note') assetReference(result.asset, value.type === 'sound');
    if (value.type === 'decal') {
      assetReference(result.asset, true); objectReference(result.targetId, true);
      if (!Number.isInteger(result.seed)) throw new Error('La variación del desgaste debe ser un entero.');
      result.stamps = wearSchema.normalizeStampJSON(result.stamps);
    }
    if (value.type === 'surfaceWear') result.layers = wearSchema.normalizeLayerJSON(result.layers);
    if (value.type === 'source') {
      // New cargo controls are opt-in for existing documents. Validating or
      // upgrading a legacy level must preserve its original Source record.
      if (value.units === undefined) delete result.units;
      if (value.productVariant === undefined) delete result.productVariant;
      result.catalog = productSources.normalizeCatalogJSON(result.catalog); objectReference(result.outputId, true);
      ['seed', 'units', 'palletColumns', 'palletRows', 'palletLayers', 'capacity', 'initialCount', 'totalLimit'].forEach(key => { if (key === 'units' && result[key] === undefined) return; if (!Number.isInteger(result[key])) throw new Error('El valor de ' + key + ' debe ser un entero.'); });
      if (result.initialCount > result.capacity || result.totalLimit && result.initialCount > result.totalLimit) throw new Error('Las cargas iniciales superan la capacidad o el límite total.');
      const catalog = productSources.normalizeCatalog(result.catalog);
      const products = result.generationMode === 'single' || !catalog.length ? [productSources.singleSpec(result)] : catalog;
      products.forEach(spec => productSources.assertLoadCompatible(spec, result));
      if (result.loadMode === 'pallet') {
        if (products.some(spec => productSources.palletPlan(spec, result).units > 64)) throw new Error('Un pallet admite hasta 64 productos.');
        if (products.some(spec => !productSources.unitsFor(result, spec))) throw new Error('Un producto no cabe dentro del formato de pallet elegido.');
      }
    }
    if (value.type === 'processor') {
      if (result.catalogueEquipmentId) result.operationParametersJson = require('../functions/equipamiento/schema/operationSpec.cjs').normalizeParameters(result.catalogueEquipmentId, result.operationParametersJson);
      objectReference(result.outputId, true);
      ['capacity', 'parallelism', 'outputCapacity', 'combineCount', 'splitCount'].forEach(key => { if (!Number.isInteger(result[key])) throw new Error('El valor de ' + key + ' debe ser un entero.'); });
      if (result.mode === 'combiner' && result.combineCount > result.capacity) throw new Error('La capacidad de entrada debe admitir todas las cargas de una combinación.');
      if (result.mode === 'separator' && result.splitCount > result.outputCapacity) throw new Error('La capacidad de salida debe admitir los grupos de una separación.');
    }
    if (value.type === 'palletQueue') {
      objectReference(result.outputId, true);
      if (result.packingRackId) objectReference(result.packingRackId, true);
      if (result.packingSupplySourceId) objectReference(result.packingSupplySourceId, true);
      if (result.packingUnitsPerBox !== undefined && !Number.isInteger(result.packingUnitsPerBox)) throw new Error('La cantidad de productos por caja debe ser entera.');
      if (warehouseRacks.isRack(result)) {
        if(result.palletize)throw new Error('El paletizado físico utiliza una estación de construcción, no una estantería.');
        Object.assign(result, warehouseRacks.normalize(result));
      } else {
      warehouseRacks.FIELDS.forEach(field => delete result[field.key]);
      if (result.palletCapacity > 4) throw new Error('El almacén a piso admite hasta cuatro posiciones de pallet.');
      ['capacity', 'columns', 'rows', 'layers', 'palletCapacity','palletBayColumns'].forEach(key => { if (!Number.isInteger(result[key])) throw new Error('El valor de ' + key + ' debe ser un entero.'); });
      if (result.layoutMode === 'fit' && result.layers > 5) throw new Error('El empaque por dimensiones admite hasta 5 niveles.');
      if (result.layoutMode !== 'fit' && result.capacity > 128) throw new Error('La capacidad de cuadricula admite hasta 128 cargas.');
      if (result.capacity > (result.acceptsPallets ? result.palletCapacity : result.layoutMode === 'fit' ? 500 : result.columns * result.rows * result.layers * result.palletCapacity)) throw new Error('La capacidad supera las posiciones disponibles en las estibas.');
      if (result.palletType !== 'custom') { const base = productSources.pallets.dimensions(result); result.width = base.width; result.depth = base.depth; }
      if (result.palletize && (result.acceptsPallets || result.palletCapacity !== 1 || result.layoutMode !== 'grid' || result.autoRelease || result.capacity > 32)) throw new Error('El paletizado físico requiere una posición, cuadrícula de hasta 32 cajas, sin recibir pallets completos ni retirar cargas automáticamente del sistema.');
      if(result.palletize&&result.capacity*result.palletizeLimit>128)throw new Error('La ejecución de paletizado físico admite hasta 128 cajas en total. Reduce cajas por pallet o pallets disponibles.');
      if (!Number.isInteger(result.palletizeLimit)) throw new Error('La disponibilidad de pallets vacíos debe ser entera.');
      }
    }
    if (value.type === 'news') assetReference(result.url, false);
    if (value.type === 'sensor' || value.type === 'product') objectReference(result.sourceId, true);
    if (value.type === 'product' && result.packingStationId) objectReference(result.packingStationId, true);
    if (value.type === 'product' && result.initialStorageSlot !== undefined && !Number.isInteger(result.initialStorageSlot)) throw new Error('Selecciona una posición de inventario válida.');
    if (value.type === 'product') {
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(result.sku)) throw new Error('El código / SKU admite hasta 64 letras, números, guiones o guiones bajos.');
      if (result.quality === 'good' && result.defect !== 'none') throw new Error('Un producto conforme no puede tener un defecto.');
      if (result.quality === 'defective' && result.defect === 'none') result.defect = 'damaged';
    }
    if (value.type === 'control' || value.type === 'lineMonitor') objectReference(result.targetId, true);
    if (value.type === 'lineMonitor') for (const key of ['receivingRackId', 'receivingDockId', 'dispatchId']) {
      if (result[key]) objectReference(result[key], true);
      else if (value[key] === undefined) delete result[key];
    }
    if (value.type === 'control' && result.variable === 'speed' && result.mode === 'toggle') throw new Error('La velocidad se controla con la acción Asignar.');
    if (value.type === 'control' && ['interval', 'outputInterval', 'processTime', 'setupTime'].includes(result.variable) && result.mode === 'toggle') throw new Error('Los tiempos se controlan con la acción Asignar.');
    if (value.type === 'conveyor' && !Number.isInteger(result.maxPackages)) throw new Error('El máximo de paquetes debe ser un entero.');
    if (value.type === 'conveyor') {
      result.withPallet = false;
      if (result.equipmentId) {
        const equipment = conveyorLayout.equipment.getDefinition(result.equipmentId);
        if (!equipment) throw new Error('La identidad del transportador no está registrada.');
        ['drive', 'mechanism', 'surface'].forEach(key => { if (result[key] !== equipment.preset[key]) throw new Error('La variante elegida no admite cambiar ' + key + '; selecciona otra variante del catálogo.'); });
        const layouts = equipment.family === 'curved' ? ['curveLeft', 'curveRight'] : [equipment.preset.layout];
        if (!layouts.includes(result.layout)) throw new Error('La tipología no corresponde a la variante de equipo.');
        if (!['inclined', 'elevator'].includes(equipment.family) && result.drive !== 'gravity' && result.rise !== 0) throw new Error('Para cambiar de nivel selecciona una variante inclinada o un elevador.');
        if (result.mechanism !== 'elevator' && result.supportHeight + Math.min(0, result.rise) < .3 - 1e-8) throw new Error('El extremo más bajo necesita al menos 0,3 m sobre el piso; aumenta la altura o reduce el desnivel.');
        equipment.parameters.forEach(parameter => {
          if (typeof result[parameter.key] !== 'number') return;
          if (parameter.min !== undefined && result[parameter.key] < parameter.min || parameter.max !== undefined && result[parameter.key] > parameter.max) throw new Error(parameter.label + ' está fuera del intervalo permitido para esta variante.');
        });
        if (equipment.preset.cleats && !result.cleats) throw new Error('Esta variante necesita tacos; selecciona una banda inclinada continua para retirarlos.');
      }
      if (result.drive !== 'motor') { result.powered = false; result.running = false; result.withPanel = false; result.autoSpawn = false; }
      if (result.mechanism === 'elevator' && result.rise <= 0) throw new Error('El elevador necesita un nivel de salida mayor que el de entrada.');
      if (result.mechanism === 'zones' && Math.ceil(result.length / result.zoneLength) > (result.equipmentId ? 32 : 100)) {
        throw new Error(result.equipmentId ? 'La acumulación de catálogo admite hasta 32 zonas por módulo. Aumenta la longitud de zona o divide el recorrido en varios módulos.' : 'La acumulación admite hasta 100 zonas por módulo.');
      }
      result.routingRules = conveyorRouting.normalizeRulesJSON(result.routingRules);
      objectReference(result.outputId, true); objectReference(result.branchId, true);
      if (['curveLeft', 'curveRight'].includes(result.layout) && result.radius < result.width / 2 + 0.1) throw new Error('El radio de curva debe ser al menos la mitad del ancho más 0.1 m.');
      if (result.layout === 'tee' && result.mechanism === 'liftTransfer' && result.length < result.width)
        throw new Error('La transferencia elevable necesita un largo al menos igual a su ancho.');
      if (result.layout === 'tee' && result.mechanism !== 'liftTransfer' && result.length < result.width * 2)
        throw new Error('La unión en T necesita un largo de al menos dos veces su ancho.');
    }
    if (value.type === 'automation') result.rules = JSON.stringify(normalizeRules(result.rules));
    return result;
  });
}

function fieldsFor(config){const definition=definitionFor(config.type),fields=definition?definition.fields.slice():[];if(!config.catalogueEquipmentId)return fields;for(const item of [number('height','Altura del modelo · m',1.5,.001,20,.01),number('wear','Desgaste del equipo',.12,0,1,.01),text('frameColor','Color de estructura','#466574',7,'color'),text('accentColor','Color de componentes','#e9b849',7,'color'),{key:'detail',label:'Detalle geométrico',input:'select',default:'balanced',options:[{value:'low',label:'Ligero'},{value:'balanced',label:'Equilibrado'},{value:'high',label:'Alto'}]}]){if(!fields.some(row=>row.key===item.key))fields.push(item);}return fields;}
const simulationTypes = ['motion', 'conveyor', 'source', 'processor', 'palletQueue', 'robot', 'vehicle', 'sensor', 'product', 'automation', 'analytics', 'control', 'warehouseScanner'];
const monitorEquipmentTypes = ['conveyor', 'source', 'processor', 'palletQueue', 'robot', 'vehicle'];

function isStandaloneMonitor(behaviors) {
  return behaviors.some(config => config.type === 'lineMonitor') &&
    !behaviors.some(config => monitorEquipmentTypes.includes(config.type));
}

function remapBehaviorReferences(behaviors, references, {clearExternal = false, mapped = new Set()} = {}) {
  const internal = id => !id || id === 'self' || references.has(id) || mapped.has(id);
  const remap = id => references.get(id) || id;
  const list = (config, key, fields) => {
    if (!config[key]) return;
    const retained = JSON.parse(config[key]).filter(row => !clearExternal || fields.every(field => internal(row[field])));
    config[key] = JSON.stringify(retained.map(row => {
      for (const field of fields) if (row[field]) row[field] = remap(row[field]);
      return row;
    }));
  };
  return behaviors.map(behavior => {
    const config = {...behavior};
    for (const key of ['sourceId', 'targetId', 'outputId', 'branchId', 'packingRackId',
      'packingSupplySourceId', 'packingStationId', 'receivingRackId', 'receivingDockId', 'dispatchId']) {
      if (config[key]) config[key] = clearExternal && !internal(config[key]) ? '' : remap(config[key]);
    }
    if (config.type === 'robot') list(config, 'destinationRulesJson', ['outputId']);
    if (config.type === 'automation') list(config, 'rules', ['sourceId', 'targetId']);
    if (config.type === 'vehicle') {
      list(config, 'waypointsJson', ['targetId']);
      list(config, 'trainingTasksJson', ['productId', 'sourceId', 'destinationId']);
    }
    return config;
  });
}

module.exports = {workshop, objectPhysics,manualProductHandling:require('../functions/flujo-materiales/runtime/ManualProductHandling.cjs'),catalogueCapabilities:()=>require('../functions/equipamiento/schema/equipmentCapabilities.cjs'),controlPanels, definitions, definitionFor, fieldsFor, defaultBehavior, normalizeBehaviors, remapBehaviorReferences, assetReference, simulationTypes, monitorEquipmentTypes, isStandaloneMonitor, infoMessages, conveyorLayout, conveyorEquipment: conveyorLayout.equipment, productSources, processors, palletQueues, warehouseRacks, warehouseRackVisual: require('../functions/almacenamiento/schema/warehouseRackVisual.js'), conveyorRouting, robots, vehicles, productEquipment, vehicleEquipment: require('../functions/montacargas/schema/vehicle-equipment.js'), robotEquipment: require('../functions/robots/schema/robot-equipment.js'), robotKinematics: require('../functions/robots/schema/robot-kinematics.js'), machineAudio, industrialFloor: require('../functions/presentacion/schema/industrialFloor.js'), productionAnalytics: require('../functions/flujo-materiales/schema/productionAnalytics.js'), studio: require('../../../packages/project-model/shared/studio-document.js')};
