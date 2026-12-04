'use strict';
const missions=require('./vehicle-missions.js');
const training=require('./vehicle-training.js');
// Educational parametric trucks, not branded machines or certified load charts.
const FAMILIES = [
  {id:'counterbalance',name:'Contrabalanceados'}, {id:'reach',name:'Retráctiles'}, {id:'stacker',name:'Apiladores'},
  {id:'order-picker',name:'Preparadores de pedidos'}, {id:'turret',name:'Trilaterales VNA'},
  {id:'rough-terrain',name:'Todoterreno'}, {id:'telehandler',name:'Manipuladores telescópicos'},
  {id:'pallet-truck',name:'Transpaletas'}, {id:'tow',name:'Tractores de arrastre'}, {id:'cart',name:'Carros de transporte'}
];
const DEFAULTS = {type:'vehicle',enabled:true,variant:'forklift-electric-4w',family:'counterbalance',powered:true,running:true,
  mode:'manual',naturalHandling:true,parkingBrake:true,paused:false,emergency:false,lights:false,speed:2.2,reverseSpeed:1.5,acceleration:1.2,brakeDeceleration:3,
  accelerationJerk:.9,coastDeceleration:.65,steerRate:.65,steerReturnRate:.85,maxLateralAcceleration:.75,maxYawRate:.65,
  steerLimit:.9,wheelbase:1.65,track:1.05,length:2.4,width:1.25,height:2.15,wheelRadius:.28,vehicleMassKg:3200,
  mastHeight:2.1,maxLift:4,liftSpeed:.35,initialLift:0,forkBaseHeight:.085,forkLength:1.05,forkWidth:.11,forkThickness:.045,forkSpread:.56,
  tiltLimit:.12,maxReach:0,reachSpeed:.25,maxSideShift:.15,turretLimit:0,payloadKg:1800,loadCenter:.5,capacityHeightLimit:2.5,
  maxTowKg:0,boomLength:2.1,maxBoomExtension:2.5,boomAngleLimit:1.15,boomPivotHeight:.95,
  frameColor:'#d9a92e',accentColor:'#26333b',forkColor:'#9eacb5',finish:'painted',wear:.22,detail:'balanced',visualModel:'auto',cabinStyle:'protected',cabInterior:true,decals:true,serial:'FLT-01',filletRadius:.025,
  waypointsJson:'[]',trainingTasksJson:'[]',routeLoop:true,sourceId:'',outputId:'',carryLift:.25,dockTolerance:.025,batteryPercent:100,batteryDrainPerMeter:.015};
// Generic educational operating masses, editable independently of capacity.
function variant(id,family,name,preset={}) { const masses={'forklift-electric-3w':2800,'forklift-ic':3900,'reach-truck':3200,stacker:850,'order-picker':1800,'vna-turret':4200,'rough-terrain':4500,telehandler:6500,'pallet-truck-manual':80,'pallet-truck-electric':650,'tow-tractor':1500,'transport-cart':150};return {id,family,name,preset:Object.assign({},DEFAULTS,{vehicleMassKg:masses[id]||DEFAULTS.vehicleMassKg},preset,{variant:id,family})}; }
const VARIANTS = [
  variant('forklift-electric-3w','counterbalance','Contrabalanceado eléctrico · 3 ruedas',{length:2.05,width:1.12,wheelbase:1.42,track:.93,payloadKg:1400,steerLimit:1.05}),
  variant('forklift-electric-4w','counterbalance','Contrabalanceado eléctrico · 4 ruedas'),
  variant('forklift-ic','counterbalance','Contrabalanceado térmico',{length:2.7,width:1.38,wheelbase:1.85,wheelRadius:.34,payloadKg:2500,frameColor:'#cf7935'}),
  // The straddle arms are 0.13 m wide and inset 0.08 m from each side.
  // 1.65 m overall leaves a real 1.36 m opening around a 1.20 m pallet,
  // including a few centimetres of ordinary approach displacement.
  variant('reach-truck','reach','Retráctil de mástil móvil',{length:1.9,width:1.65,wheelbase:1.35,wheelRadius:.19,mastHeight:2.5,maxLift:6,maxReach:.65,maxSideShift:.18,payloadKg:1600,frameColor:'#c89f2c'}),
  variant('stacker','stacker','Apilador eléctrico acompañante · patas abiertas',{length:1.35,width:1.55,height:1.85,wheelbase:1.0,track:1.05,wheelRadius:.13,mastHeight:1.85,maxLift:3,speed:1.2,reverseSpeed:.9,payloadKg:1000,tiltLimit:0,frameColor:'#bd413d'}),
  variant('order-picker','order-picker','Preparador de pedidos · cabina elevable',{length:1.7,width:1.05,height:2.1,wheelbase:1.15,wheelRadius:.2,maxLift:4.5,payloadKg:800,tiltLimit:0,maxSideShift:0,frameColor:'#5c92b4'}),
  variant('vna-turret','turret','Trilateral VNA · horquilla giratoria',{length:2.6,width:1.4,wheelbase:1.65,mastHeight:2.75,maxLift:7,maxReach:.4,turretLimit:Math.PI/2,payloadKg:1200,tiltLimit:0,frameColor:'#d8ad36'}),
  variant('rough-terrain','rough-terrain','Todoterreno de mástil vertical',{length:3.1,width:1.75,height:2.6,wheelbase:2.1,track:1.45,wheelRadius:.45,mastHeight:2.55,maxLift:4,payloadKg:2500,speed:2.4,frameColor:'#b44936'}),
  variant('telehandler','telehandler','Manipulador de brazo telescópico',{length:3.4,width:1.8,height:2.15,wheelbase:2.25,track:1.45,wheelRadius:.4,maxLift:5,maxReach:2.5,tiltLimit:.15,payloadKg:2500,frameColor:'#b94235'}),
  variant('pallet-truck-manual','pallet-truck','Transpaleta manual',{length:.65,width:.72,height:1.15,wheelbase:.42,track:.5,wheelRadius:.10,mastHeight:0,maxLift:.12,carryLift:.08,liftSpeed:.07,speed:.8,reverseSpeed:.6,acceleration:.6,payloadKg:2000,tiltLimit:0,maxSideShift:0,frameColor:'#cf9f2e'}),
  variant('pallet-truck-electric','pallet-truck','Transpaleta eléctrica con plataforma',{length:1.1,width:.8,height:1.2,wheelbase:.7,track:.6,wheelRadius:.13,mastHeight:0,maxLift:.14,carryLift:.1,liftSpeed:.1,speed:1.6,reverseSpeed:1.2,payloadKg:2000,tiltLimit:0,maxSideShift:0,frameColor:'#5088ad'}),
  variant('tow-tractor','tow','Tractor eléctrico de arrastre',{length:1.7,width:1.0,height:1.7,wheelbase:1.15,track:.75,wheelRadius:.25,mastHeight:0,maxLift:0,payloadKg:100,maxTowKg:5000,tiltLimit:0,maxSideShift:0,frameColor:'#c7a431'}),
  variant('transport-cart','cart','Carro de plataforma remolcable',{length:1.6,width:1.0,height:.7,wheelbase:1.15,track:.8,wheelRadius:.17,mastHeight:0,maxLift:0,payloadKg:800,tiltLimit:0,maxSideShift:0,speed:.7,reverseSpeed:.5,frameColor:'#4f7c8e'})
];
function getDefinition(id) { const key=typeof id==='string'?id.replace(/^vehicle\./,''):''; return VARIANTS.find(value=>value.id===key)||VARIANTS.find(value=>value.family===key)||null; }
function defaults(id) { return Object.assign({},(getDefinition(id)||VARIANTS[1]).preset); }
const number=(key,label,min,max,step=.05)=>({key,label,input:'number',default:DEFAULTS[key],min,max,step});
const check=(key,label)=>({key,label,input:'checkbox',default:DEFAULTS[key]});
const select=(key,label,values)=>({key,label,input:'select',default:DEFAULTS[key],options:values.map(value=>typeof value==='string'?{value,label:value}:{value:value.id,label:value.name})});
function fields() { return [select('variant','Tipología de vehículo',VARIANTS),select('family','Arquitectura',FAMILIES),select('mode','Operación',[{id:'manual',name:'Conducir'},{id:'automatic',name:'Ruta y misiones automáticas'}]),check('naturalHandling','Carga por apoyo, fricción e inercia'),
  check('powered','Alimentación'),check('running','Habilitado para operar'),check('parkingBrake','Freno de estacionamiento'),check('paused','Pausado'),check('emergency','Emergencia enclavada'),check('lights','Luces de trabajo'),
  number('speed','Velocidad máxima · m/s',.1,5),number('reverseSpeed','Velocidad en reversa · m/s',.1,3),number('acceleration','Aceleración · m/s²',.1,3),number('brakeDeceleration','Frenado · m/s²',.2,8),number('steerLimit','Giro máximo de ruedas · rad',.1,1.3),
  number('accelerationJerk','Cambio máximo de aceleración · m/s³',.2,5,.1),number('coastDeceleration','Retención al soltar acelerador · m/s²',.1,2,.1),
  number('steerRate','Velocidad de dirección manual · rad/s',.1,2.5,.05),number('steerReturnRate','Retorno progresivo de dirección · rad/s',.1,3,.05),
  number('maxLateralAcceleration','Límite lateral manual · m/s²',.2,2,.05),number('maxYawRate','Velocidad angular máxima manual · rad/s',.15,1.5,.05),
  number('length','Largo de chasis · m',.45,6),number('width','Ancho · m',.45,3),number('height','Altura de cabina · m',.4,4),number('wheelbase','Distancia entre ejes · m',.3,4),number('track','Ancho entre ruedas · m',.3,2.8),number('wheelRadius','Radio de rueda · m',.06,.75),
  number('vehicleMassKg','Masa operativa del vehículo · kg',50,20000,50),
  number('mastHeight','Mástil retraído · m',0,4),number('maxLift','Elevación máxima · m',0,12),number('liftSpeed','Velocidad de elevación · m/s',.02,1),number('initialLift','Elevación inicial · m',0,12),
  number('forkBaseHeight','Cara superior de horquilla baja · m',.04,.2,.005),number('forkLength','Largo de horquilla · m',.6,2.4),number('forkWidth','Ancho de cada uña · m',.05,.22,.005),number('forkThickness','Espesor de uña · m',.025,.09,.005),number('forkSpread','Separación entre uñas · m',.25,1.2),
  number('tiltLimit','Inclinación máxima de mástil · rad',0,.3,.01),number('maxReach','Retracción / extensión máxima · m',0,3),number('reachSpeed','Velocidad de extensión · m/s',.02,.6),number('maxSideShift','Desplazamiento lateral máximo · m',0,.4,.01),number('turretLimit','Giro de cabezal máximo · rad',0,Math.PI,.05),
  number('payloadKg','Capacidad nominal simulada · kg',50,10000,50),number('loadCenter','Centro de carga nominal · m',.3,1.2),number('capacityHeightLimit','Altura sin reducción didáctica · m',.1,8),number('maxTowKg','Carga de remolque simulada · kg',0,20000,100),
  number('boomLength','Longitud inicial de brazo telescópico · m',1,4),number('maxBoomExtension','Extensión del brazo · m',0,5),number('boomAngleLimit','Ángulo máximo de brazo · rad',.2,1.4,.05),number('boomPivotHeight','Altura de pivote · m',.5,1.8),
  ...['frameColor','accentColor','forkColor'].map(key=>({key,label:{frameColor:'Color de carrocería',accentColor:'Color de protecciones',forkColor:'Color de horquillas'}[key],input:'color',default:DEFAULTS[key],maxLength:7})),
  select('finish','Acabado',['painted','steel','polymer']),number('wear','Desgaste superficial',0,1),select('detail','Detalle geométrico',['low','balanced','high']),select('visualModel','Diseño de carrocería',[{id:'auto',name:'Automático · piloto eléctrico 4 ruedas'},{id:'legacy',name:'Modelo anterior'},{id:'reference-pilot',name:'Piloto industrial · eléctrico 4 ruedas'}]),select('cabinStyle','Cabina',['open','protected','enclosed']),check('cabInterior','Interior y mandos de cabina'),check('decals','Señalización y etiquetas'),{key:'serial',label:'Identificación del vehículo',input:'text',default:DEFAULTS.serial,maxLength:40},number('filletRadius','Radio de redondeo de piezas · m',.002,.08,.002),
  {key:'trainingTasksJson',label:'Misiones de almacén · pallets, ubicaciones y rutas en coordenadas de sala',input:'textarea',default:'[]',maxLength:training.MAX_LENGTH},
  {key:'waypointsJson',label:'Ruta local [{x,z,action?,yaw?,lift?,hold?,reverse?,targetId?}] · 48 puntos',input:'textarea',default:'[]',maxLength:12000},check('routeLoop','Repetir recorrido'),number('carryLift','Elevación mínima de transporte · m',.05,2),number('dockTolerance','Tolerancia de atraque · m',.005,.15,.005),
  ...['sourceId','outputId'].map(key=>({key,label:key==='sourceId'?'Estación de recogida':'Estación de entrega',input:'object',default:'',maxLength:128})),number('batteryPercent','Energía inicial · %',0,100,1),number('batteryDrainPerMeter','Consumo didáctico · %/m',0,2,.005)]; }
function plain(value) { return value&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null); }
function parseWaypoints(value={}) { return missions.parse(value); }
function normalize(value={}) { if(!plain(value))throw new Error('Configuración de vehículo inválida.');const config=Object.assign({},defaults(value.variant||value.family));
  if(value.enabled!==undefined){if(typeof value.enabled!=='boolean')throw new Error('Activación de vehículo inválida.');config.enabled=value.enabled;}
  fields().forEach(field=>{if(value[field.key]===undefined)return;const item=value[field.key];if(field.input==='number'){if(!Number.isFinite(item)||item<field.min||item>field.max)throw new Error('Valor fuera de rango: '+field.label);}else if(field.input==='checkbox'){if(typeof item!=='boolean')throw new Error('Valor booleano inválido.');}else if(field.input==='select'){if(!field.options.some(option=>option.value===item))throw new Error('Opción de vehículo inválida: '+field.label);}else if(field.input==='color'){if(typeof item!=='string'||!/^#[0-9a-f]{6}$/i.test(item))throw new Error('Color de vehículo inválido.');}else if(typeof item!=='string'||item.length>field.maxLength||/[\x00-\x1f<>]/.test(item))throw new Error('Texto de vehículo inválido.');config[field.key]=item;});
  config.type='vehicle';if(getDefinition(config.variant).family!==config.family)config.variant=getDefinition(config.family).id;
  if(config.initialLift>config.maxLift)throw new Error('Elevación inicial supera el recorrido.');if(config.family==='telehandler'&&config.initialLift>(config.boomLength+Math.min(config.maxReach,config.maxBoomExtension))*Math.sin(config.boomAngleLimit)+1e-6)throw new Error('Elevación inicial fuera del alcance del brazo telescópico.');if(config.track>config.width+.1||config.wheelbase>config.length)throw new Error('Los ejes deben permanecer dentro del chasis.');if(config.forkSpread+config.forkWidth>Math.max(config.width,1.6))throw new Error('Separación de horquillas fuera del portahorquillas.');
  ['sourceId','outputId'].forEach(key=>{if(/[\x00-\x20\x7f<>"'\\]/.test(config[key]))throw new Error('Referencia de estación inválida.');});config.waypointsJson=JSON.stringify(parseWaypoints(config));config.trainingTasksJson=JSON.stringify(training.parse(config));return config; }
function supports(value={}) { const family=value.family||(getDefinition(value.variant)||{}).family;return {forks:!['tow','cart'].includes(family),lift:!['tow','cart'].includes(family),tilt:['counterbalance','reach','rough-terrain','telehandler'].includes(family),reach:['reach','turret','telehandler'].includes(family),sideShift:['counterbalance','reach','turret','rough-terrain','telehandler'].includes(family),turret:family==='turret',boom:family==='telehandler',risingCab:['order-picker','turret'].includes(family),hitch:['tow','cart'].includes(family),platform:family==='cart',manual:value.variant==='pallet-truck-manual'||family==='cart'}; }
function getDimensions(value={}) { const c=Object.assign(defaults(value.variant||value.family),value);return Object.assign({},c,{forkHeelZ:c.family==='telehandler'?c.boomLength-c.length*.24:c.length/2,bodyTop:['pallet-truck','stacker'].includes(c.family)?c.wheelRadius*2+.2:Math.min(.85,c.height*.4),wheelZ:c.wheelbase/2,hasThreeWheels:c.variant==='forklift-electric-3w',features:supports(c)}); }
function effectiveCapacity(value={},state={}) { const c=Object.assign(defaults(value.variant||value.family),value),center=Math.max(c.loadCenter,state.loadCenter||c.loadCenter),extension=Math.max(0,state.reach||0);const moment=c.loadCenter/(center+(c.family==='telehandler'?extension:extension*.45));const height=Math.max(.35,1-Math.max(0,(state.lift||0)-c.capacityHeightLimit)*.045);return Math.max(0,c.payloadKg*Math.min(1,moment)*height); }
function initialPose(value={}) { const c=Object.assign(defaults(value.variant||value.family),value),pose={lift:c.family==='telehandler'?0:c.initialLift,tilt:0,reach:0,sideShift:0,turret:0,steer:0,wheelRoll:0,boomAngle:0,lights:c.lights};if(c.family==='telehandler'&&c.initialLift>0){pose.reach=Math.min(c.maxReach,c.maxBoomExtension,Math.max(0,c.initialLift/Math.sin(c.boomAngleLimit)-c.boomLength));pose.boomAngle=Math.asin(Math.min(1,c.initialLift/(c.boomLength+pose.reach)));}return pose; }
module.exports={
  get loadPhysics(){return require('../runtime/VehicleLoadPhysics.cjs');},
  VERSION:1,FAMILIES,VARIANTS,DEFAULTS,variants:VARIANTS.map(value=>value.id),defaults,getDefinition,fields,parseWaypoints,normalize,validate:normalize,supports,getDimensions,effectiveCapacity,initialPose,missions,training
};
