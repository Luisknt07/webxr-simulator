'use strict';
// Authored WGS84 locations are distinct from the visitor's transient GPS fix.
const R=6371008.8,rad=Math.PI/180;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const wrap=x=>x-Math.floor(x+.5);
function location(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Revisa la ubicación de la parada.');
  function number(key,a,b){
    const n=value[key];
    if(!Number.isFinite(n)||n<a||n>b)throw Error('Coordenadas no válidas. Usa latitud de −90 a 90 y longitud de −180 a 180.');
    return n;
  }
  const point={lat:number('lat',-90,90),lng:number('lng',-180,180)};
  if(value.bearing!==undefined)point.bearing=number('bearing',0,360)%360;
  if(value.accuracy!==undefined)point.accuracy=number('accuracy',0,40000000);
  return point;
}
function distance(a,b){
  const h=Math.sin((b.lat-a.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((b.lng-a.lng)*rad/2)**2;
  return 2*R*Math.asin(Math.sqrt(clamp(h,0,1)));
}
function meters(value){
  return value<1000?Math.round(value)+' m':(value/1000).toLocaleString('es-EC',{maximumFractionDigits:2})+' km';
}
function coords(point){return point.lat.toFixed(6)+', '+point.lng.toFixed(6);}
function project({lat,lng}){
  return {x:lng/360+.5,y:clamp(.5-Math.asinh(Math.tan(clamp(lat,-85.05112878,85.05112878)*rad))/(2*Math.PI),0,1)};
}
function unproject({x,y}){
  return {lat:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,1))))/rad,lng:wrap(x-.5)*360};
}
// Cut the ring at the largest gap to keep nearby stops together across 180°.
function bounds(points){
  if(!points.length)return {x:.5,y:.44,w:1,h:.8};
  const xs=points.map(v=>v.x).sort((a,b)=>a-b),ys=points.map(v=>v.y);
  let gap=xs[0]+1-xs.at(-1),start=xs[0];
  for(let i=1;i<xs.length;i++)if(xs[i]-xs[i-1]>gap){gap=xs[i]-xs[i-1];start=xs[i];}
  const min=Math.min(...ys),max=Math.max(...ys);
  return {x:(start+(1-gap)/2)%1,y:(min+max)/2,w:1-gap,h:max-min};
}
function nearest(stops,fix){
  let best;
  stops.forEach((stop,index)=>{
    if(!stop.geo)return;
    const d=distance(stop.geo,fix);
    if(!best||d<best.distance)best={index,distance:d};
  });
  return best;
}
function fix(position){
  const {latitude:lat,longitude:lng,accuracy}=position.coords;
  if(!Number.isFinite(accuracy)||accuracy<0)throw Error('Lectura de GPS no válida.');
  return location({lat,lng,accuracy:Math.ceil(accuracy)});
}
function failure(error){
  return ({1:'Permiso de ubicación denegado.',2:'El dispositivo no pudo determinar la ubicación.',3:'Se agotó el tiempo del GPS. Intenta de nuevo.'})[error?.code]||'No se pudo obtener la ubicación.';
}
const gpsOptions={enableHighAccuracy:true,timeout:15000,maximumAge:5000};
module.exports={location,distance,meters,coords,project,unproject,wrap,clamp,bounds,nearest,fix,failure,gpsOptions};
