'use strict';
const HAIR_STYLES=['original','compact','volume'],COLOR_FIELDS=['skinTone','hairColor','eyeColor','topColor','bottomColor'];
const HUMAN_DEFAULTS=Object.freeze({feminine:'human-f04',masculine:'human-m06'});
const defaultHumanBase=value=>typeof value==='string'&&Object.hasOwn(HUMAN_DEFAULTS,value)?HUMAN_DEFAULTS[value]:null;
const PRESENTATIONS=[['','Elegir después'],['feminine','Mujer'],['masculine','Hombre']];
const CLOTHING=[['original','Ropa original'],['workwear','Ropa con bandas'],['striped','Ropa a rayas'],['coveralls','Uniforme de mantenimiento'],['lab-coat','Bata de laboratorio'],['dress','Vestido de manga larga']];
const EQUIPMENT={
 headwear:[['none','Sin casco ni gorra'],['helmet','Casco industrial amarillo'],['helmet-white','Casco industrial blanco'],['helmet-blue','Casco industrial azul'],['cap','Gorra de trabajo']],
 eyewear:[['none','Sin gafas'],['glasses','Gafas de montura'],['safety','Gafas de seguridad transparentes'],['safety-tinted','Gafas de seguridad ahumadas']],
 facewear:[['none','Sin mascarilla'],['surgical','Mascarilla plisada'],['respirator','Mascarilla moldeada']],
 gloves:[['none','Sin guantes'],['work','Guantes de trabajo'],['leather','Guantes de cuero'],['nitrile','Guantes de nitrilo']],
 vest:[['none','Sin chaleco'],['hi-vis-yellow','Chaleco reflectante amarillo'],['hi-vis-orange','Chaleco reflectante naranja']]
};
// The material style indices are kept stable for existing profiles.
const OUTFITS=['original','workwear','striped','hi-vis-yellow','hi-vis-orange','coveralls','lab-coat','dress'];
const FACE_FIELDS=['width','jaw','nose','height','cheeks','chin','ears'],BODY_FIELDS=['build','shoulders'];
const GLOVE_SURFACES={work:{color:'#283638',roughness:.86},leather:{color:'#856544',roughness:.79},nitrile:{color:'#347eb5',roughness:.48}};
const PRESETS=[
 ['Almacén',{headwear:'helmet',eyewear:'safety',gloves:'work',vest:'hi-vis-yellow',outfitStyle:'coveralls',topColor:'#263c56',bottomColor:'#263c56'}],
 ['Supervisión de planta',{headwear:'helmet-white',eyewear:'safety',gloves:'leather',vest:'hi-vis-orange'}],
 ['Mantenimiento',{headwear:'cap',eyewear:'safety-tinted',gloves:'work',outfitStyle:'coveralls',topColor:'#263c56',bottomColor:'#263c56'}],
 ['Laboratorio',{eyewear:'safety',facewear:'surgical',gloves:'nitrile',outfitStyle:'lab-coat',bottomColor:'#3c3c40'}],
 ['Atención clínica',{facewear:'surgical',gloves:'nitrile',outfitStyle:'lab-coat',topColor:'#d8ece8',bottomColor:'#2f6556'}],
 ['Oficina',{outfitStyle:'dress',eyewear:'glasses',topColor:'#263c56'}]
];
function applyPreset(appearance,index){
 const preset=PRESETS[index];if(!preset)return normalizeAppearance(appearance);
 return normalizeAppearance({...appearance,outfitStyle:'original',topColor:'original',bottomColor:'original',headwear:'none',eyewear:'none',facewear:'none',gloves:'none',vest:'none',...preset[1]});
}
function normalizeAppearance(input){
 const result={version:1,skinTone:'original',hairColor:'original',eyeColor:'original',topColor:'original',bottomColor:'original',hairStyle:'original',outfitStyle:'original',eyewear:'none',headwear:'none',facewear:'none',gloves:'none',vest:'none',face:{width:0,jaw:0,nose:0,height:0,cheeks:0,chin:0,ears:0},body:{build:0,shoulders:0}};
 if(input===undefined)return result;
 if(!input||typeof input!=='object'||Array.isArray(input)||input.version!==1||Object.keys(input).some(k=>!Object.hasOwn(result,k)))throw Error('La personalización del avatar no es compatible.');
 for(const key of COLOR_FIELDS)if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key]!=='original'&&!/^#[a-f0-9]{6}$/i.test(input[key]))throw Error('Selecciona un color válido para el avatar.');result[key]=input[key].toLowerCase();}
 if(input.hairStyle!==undefined){if(!HAIR_STYLES.includes(input.hairStyle))throw Error('El estilo de cabello no es compatible.');result.hairStyle=input.hairStyle;}
 if(input.outfitStyle!==undefined){if(!OUTFITS.includes(input.outfitStyle))throw Error('La prenda no es compatible.');result.outfitStyle=input.outfitStyle;}
 for(const [key,options]of Object.entries(EQUIPMENT))if(input[key]!==undefined){if(!options.some(([value])=>value===input[key]))throw Error('El accesorio no es compatible.');result[key]=input[key];}
 if(result.outfitStyle.startsWith('hi-vis-')){
  if(input.vest===undefined)result.vest=result.outfitStyle;
  result.outfitStyle='original';
 }
 for(const [section,keys]of [['face',FACE_FIELDS],['body',BODY_FIELDS]]){
  const values=input[section];if(values===undefined)continue;
  if(!values||typeof values!=='object'||Array.isArray(values)||Object.keys(values).some(k=>!keys.includes(k)))throw Error('La forma del avatar no es compatible.');
  for(const key of keys)if(values[key]!==undefined){
   const n=values[key];if(typeof n!=='number'||!Number.isFinite(n)||n< -1||n>1)throw Error('Ajusta la forma entre -1 y 1.');
   result[section][key]=Math.round(n*10000)/10000;
  }
 }
 return result;
}
module.exports={normalizeAppearance,defaultHumanBase,HAIR_STYLES,COLOR_FIELDS,OUTFITS,PRESENTATIONS,CLOTHING,EQUIPMENT,GLOVE_SURFACES,PRESETS,applyPreset};
