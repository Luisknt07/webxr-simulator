'use strict';

// A scan is a revisioned resource of the level. Only the non-destructive
// edits and camera poses are stored here, never vertices or arbitrary URLs.
const sample='demo-drone-building';
const samplePath='modules/turismo/assets/clouds/edificio.copc.laz';
const {CLOUD_EXTENSIONS:extensions}=require('../../render-three/schema/asset-limits.js');
const supported=path=>typeof path==='string'&&extensions.includes(path.split('.').pop().toLowerCase());
const full=[0,0,0,1,1,1];

function check(ok,message='Revisa los parámetros de la nube de puntos.'){
  if(!ok)throw Error(message);
}
function number(v,min,max){
  check(Number.isFinite(v)&&v>=min&&v<=max);
  return v;
}
function vector(v,n,lo,hi){
  check(Array.isArray(v)&&v.length===n);
  return Array.from(v,x=>number(x,lo,hi));
}
function box(v){
  const a=vector(v,6,0,1);
  check(a.slice(0,3).every((x,i)=>x<a[i+3]),'El recorte debe tener un volumen positivo.');
  return a;
}
function validId(v){
  check(typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(v),'Referencia de captura no válida.');
  return v;
}
function normalize(input){
  check(input&&typeof input==='object');
  const {asset,show=true,up='z',style='rgb',size=1,detail='auto',clip=full,cuts=[],views=[]}=input;
  check(typeof show==='boolean'&&['y','z'].includes(up)&&['rgb','height','gray'].includes(style));
  check(['auto','light','high'].includes(detail));
  check(Array.isArray(cuts)&&cuts.length<=8&&Array.isArray(views)&&views.length<=48);
  return {asset:validId(asset),show,up,style,size:number(size,.35,3),detail,clip:box(clip),cuts:cuts.map(box),
    views:views.map(v=>{
      check(v&&typeof v.name==='string'&&v.name.trim()&&v.name.length<=60,'Pon un nombre corto a cada vista.');
      const pos=vector(v.pos,3,-16,16),target=vector(v.target,3,-16,16);
      check(Math.hypot(...pos.map((x,i)=>x-target[i]))>.00001,'La cámara necesita una dirección.');
      return {name:v.name.trim(),pos,target,...(v.stop?{stop:validId(v.stop)}:{})};
    })};
}
function validate(level,files){
  const cloud=level.pointCloud;
  if(!cloud)return;
  check(cloud.asset===sample||supported(files.get(cloud.asset)),'La nube de puntos debe ser un archivo PLY, LAS, LAZ o COPC del proyecto.');
  for(const view of cloud.views)if(view.stop){
    check(level.tour360?.some(s=>s.id===view.stop),'La vista «'+view.name+'» enlaza a una foto eliminada. Actualiza su vínculo.');
  }
}
function preset(){
  return normalize({asset:sample,views:[
    {name:'Vista aérea',pos:[.72,.63,.90],target:[0,-.052,0]},
    {name:'Acceso',pos:[.08,.035,.81],target:[-.025,-.015,.34]},
    {name:'Fachada lateral',pos:[.804,.135,.018],target:[.16,-.014,0]},
    {name:'Cubierta',pos:[.24,.94,-.58],target:[0,0,0]}
  ]});
}
function budget(detail,mobile){
  return {light:140000,auto:mobile?280000:800000,high:mobile?520000:1600000}[detail];
}
module.exports={sample,samplePath,extensions,full,normalize,validate,supported,preset,budget};
