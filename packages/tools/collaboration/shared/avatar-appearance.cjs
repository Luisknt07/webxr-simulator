'use strict';
const HAIR_STYLES=['original','compact','volume'],COLOR_FIELDS=['skinTone','hairColor','eyeColor','topColor','bottomColor'];
const HUMAN_DEFAULTS=Object.freeze({feminine:'human-f04',masculine:'human-m06'});
const defaultHumanBase=value=>typeof value==='string'&&Object.hasOwn(HUMAN_DEFAULTS,value)?HUMAN_DEFAULTS[value]:null;
const OUTFITS=['original','workwear','striped','hi-vis-yellow','hi-vis-orange','coveralls','lab-coat'];
const EYEWEAR=['none','glasses','safety'];
const HEADWEAR=['none','helmet','helmet-white','cap'];
function normalizeAppearance(input){
 const result={version:1,skinTone:'original',hairColor:'original',eyeColor:'original',topColor:'original',bottomColor:'original',hairStyle:'original',outfitStyle:'original',eyewear:'none',headwear:'none',face:{width:0,jaw:0,nose:0,height:0,cheeks:0,chin:0,ears:0}};
 if(input===undefined)return result;
 if(!input||typeof input!=='object'||Array.isArray(input)||input.version!==1||Object.keys(input).some(k=>!['version',...COLOR_FIELDS,'hairStyle','outfitStyle','eyewear','headwear','face'].includes(k)))throw Error('La personalización del avatar no es compatible.');
 for(const key of COLOR_FIELDS)if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key]!=='original'&&!/^#[a-f0-9]{6}$/i.test(input[key]))throw Error('Selecciona un color válido para el avatar.');result[key]=input[key].toLowerCase();}
 if(input.hairStyle!==undefined){if(!HAIR_STYLES.includes(input.hairStyle))throw Error('El estilo de cabello no es compatible.');result.hairStyle=input.hairStyle;}
 if(input.outfitStyle!==undefined){if(!OUTFITS.includes(input.outfitStyle))throw Error('La prenda no es compatible.');result.outfitStyle=input.outfitStyle;}
 for(const [key,values]of [['eyewear',EYEWEAR],['headwear',HEADWEAR]])if(input[key]!==undefined){if(!values.includes(input[key]))throw Error('El accesorio no es compatible.');result[key]=input[key];}
 if(input.face!==undefined){if(!input.face||typeof input.face!=='object'||Array.isArray(input.face)||Object.keys(input.face).some(k=>!['width','jaw','nose','height','cheeks','chin','ears'].includes(k)))throw Error('La forma del rostro no es compatible.');for(const key of ['width','jaw','nose','height','cheeks','chin','ears'])if(input.face[key]!==undefined){const n=input.face[key];if(typeof n!=='number'||!Number.isFinite(n)||n< -1||n>1)throw Error('El ajuste del rostro debe estar entre -1 y 1.');result.face[key]=Math.round(n*10000)/10000;}}
 return result;
}
module.exports={normalizeAppearance,defaultHumanBase,HAIR_STYLES,COLOR_FIELDS,OUTFITS};
