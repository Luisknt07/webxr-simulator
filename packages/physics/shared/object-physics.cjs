'use strict';

// Serializable, renderer-independent settings. Imported meshes use the same
// component and actor identity as native products; no model replacement occurs.
const PRESETS = {
 wood: {label:'Pallet de madera',shape:'box',friction:.45,restitution:.025,linearDamping:.04,angularDamping:.12,rollingResistance:.035,centerOfMassY:0},
 cardboard: {label:'Caja de cartón',shape:'box',friction:.65,restitution:.04,linearDamping:.06,angularDamping:.12,rollingResistance:.035,centerOfMassY:0},
 plastic: {label:'Plástico rígido',shape:'box',friction:.48,restitution:.12,linearDamping:.035,angularDamping:.06,rollingResistance:.018,centerOfMassY:0},
 bottle: {label:'Botella plástica / llena',shape:'bottle',friction:.42,restitution:.08,linearDamping:.025,angularDamping:.025,rollingResistance:.008,centerOfMassY:-.10},
 glass: {label:'Botella de vidrio',shape:'bottle',friction:.32,restitution:.14,linearDamping:.015,angularDamping:.02,rollingResistance:.005,centerOfMassY:-.08},
 metal: {label:'Metal / cilindro',shape:'cylinder',friction:.35,restitution:.16,linearDamping:.015,angularDamping:.02,rollingResistance:.004,centerOfMassY:0},
 rubber: {label:'Pelota de goma',shape:'sphere',friction:.65,restitution:.65,linearDamping:.025,angularDamping:.035,rollingResistance:.012,centerOfMassY:0},
 soft: {label:'Carga blanda (cuerpo rígido amortiguado)',shape:'box',friction:.85,restitution:.01,linearDamping:.25,angularDamping:.45,rollingResistance:.09,centerOfMassY:-.03}
};
const DEFAULTS={physicsProfile:'auto',physicsMode:'dynamic',physicsShape:'auto',physicsAxis:'auto',physicsStartAwake:false,grabbable:true,
 physicsFriction:.45,physicsRestitution:.1,physicsLinearDamping:.03,physicsAngularDamping:.05,physicsRollingResistance:.01,physicsCenterOfMassY:0,physicsThrowGain:1};
const PARAMETERS={physicsFriction:['friction',0,2,.01],physicsRestitution:['restitution',0,.9,.01],physicsLinearDamping:['linearDamping',0,.95,.01],physicsAngularDamping:['angularDamping',0,.95,.01],physicsRollingResistance:['rollingResistance',0,.25,.001],physicsCenterOfMassY:['centerOfMassY',-.4,.4,.01],physicsThrowGain:['throwGain',0,2,.05]};
function automatic(config={}){const type=config.productType||config.type;return type==='pallet'?'wood':type==='bottle'?'bottle':['drum','cylinder','reel'].includes(type)?'metal':type==='sack'?'soft':['crate','tote','jerrycan'].includes(type)?'plastic':'cardboard';}
function resolve(config={},metadata={}){
 const type=config.productType||metadata.productType||metadata.type,requested=config.physicsProfile||'auto',pallet=type==='pallet'||(config.loadMode||metadata.loadMode)==='pallet',id=PRESETS[requested]?requested:pallet?(config.palletMaterial==='plastic'?'plastic':'wood'):automatic({productType:type}),preset=PRESETS[id];
 const result=Object.assign({version:1,profile:id,mode:config.physicsMode||'dynamic',axis:config.physicsAxis&&config.physicsAxis!=='auto'?config.physicsAxis:type==='reel'?'z':'y',startAwake:config.physicsStartAwake===true,grabbable:config.grabbable!==false,throwGain:config.physicsThrowGain===undefined?1:config.physicsThrowGain},preset);
 if(requested==='custom')for(const key of Object.keys(PARAMETERS)){const value=config[key];if(typeof value==='number'&&Number.isFinite(value))result[PARAMETERS[key][0]]=value;}
 result.shape=config.physicsShape&&config.physicsShape!=='auto'?config.physicsShape:preset.shape;
 return result;
}
function values(config={},metadata={}){const resolved=resolve(config,metadata),out={};for(const key of Object.keys(PARAMETERS))out[key]=resolved[PARAMETERS[key][0]];return out;}
function fields(){
 const select=(key,label,options)=>({key,label,input:'select',default:DEFAULTS[key],options:options.map(([value,label])=>({value,label}))});
 const labels={physicsFriction:'Rozamiento',physicsRestitution:'Rebote',physicsLinearDamping:'Amortiguación lineal',physicsAngularDamping:'Amortiguación del giro',physicsRollingResistance:'Resistencia a rodar',physicsCenterOfMassY:'Centro de masa · fracción de altura',physicsThrowGain:'Intensidad al lanzar'};
 return [select('physicsProfile','Perfil físico',[['auto','Automático por tipo'],...Object.keys(PRESETS).map(id=>[id,PRESETS[id].label]),['custom','Personalizado']]),
  select('physicsMode','Movimiento físico',[['dynamic','Cuerpo libre al soltar'],['fixed','Fijo / anclado']]),
  select('physicsShape','Forma de colisión',[['auto','Automática por perfil'],['box','Caja'],['bottle','Botella (cuerpo y cuello)'],['cylinder','Cilindro'],['sphere','Esfera']]),
  select('physicsAxis','Eje largo del modelo',[['auto','Automático'],['y','Vertical Y'],['x','Horizontal X'],['z','Horizontal Z']]),
  {key:'physicsStartAwake',label:'Aplicar gravedad al iniciar',input:'checkbox',default:false},{key:'grabbable',label:'Permitir agarrar',input:'checkbox',default:true},
  ...Object.keys(PARAMETERS).map(key=>({key,label:labels[key],input:'number',default:DEFAULTS[key],min:PARAMETERS[key][1],max:PARAMETERS[key][2],step:PARAMETERS[key][3]}))];
}
const FIELDS=fields(),KEYS=FIELDS.map(field=>field.key);
function normalize(config={},includeDefaults=false){const out={};for(const field of FIELDS){const value=config[field.key]===undefined?(includeDefaults?field.default:undefined):config[field.key];if(value===undefined)continue;
 if(field.input==='number'&&(typeof value!=='number'||!Number.isFinite(value)||value<field.min||value>field.max)||field.input==='checkbox'&&typeof value!=='boolean'||field.input==='select'&&!field.options.some(option=>option.value===value))throw Error('Propiedad física inválida: '+field.label+'.');out[field.key]=value;}return out;}
module.exports={VERSION:1,PRESETS,DEFAULTS,PARAMETERS,KEYS,FIELDS,resolve,values,normalize};
