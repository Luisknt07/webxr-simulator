'use strict';
const cloud=require('./point-cloud.cjs');
const geo=require('./panorama-geo.cjs');
const {AUDIO}=require('../../render-three/schema/asset-limits.js');

const gallery = [
  ['panoramastereo','Panorama estéreo'],
  ['panorama1','Tiger & Turtle'],
  ['panorama2','Lago Byllesby'],
  ['panorama3','Reserva Dellwiger Bach'],
  ['panorama4','Cumbre del Zapporthorn'],
  ['panorama5','Abadía de Paulinzella']
].map(([id,title],index)=>Object.freeze({id,title,room:index+4}));

const limit=48, maxPoints=32;
const types=Object.freeze({link:'Ir a otra vista',info:'Ficha informativa',label:'Etiqueta',image:'Fotografía',audio:'Audioguía',web:'Sitio web',video:'Vídeo'});
const supported=name=>/\.(?:jpe?g|png|webp)$/i.test(name);
const isAudio=name=>AUDIO.extensions.includes(String(name).split('.').pop().toLowerCase());
const isVideo=name=>/\.(?:mp4|webm)$/i.test(name);
const media={image:supported,audio:isAudio,video:isVideo};
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/;
function id(value) {
  if(typeof value!=='string'||!idPattern.test(value))throw Error('Referencia del recorrido no válida.');
  return value;
}
function checkSize(width,height) {
  if (!(width>0 && height>0) || Math.abs(width/height-2)>.02) {
    throw Error('Elige una panorámica 360° equirectangular de proporción 2:1.');
  }
}
function text(value,max,required=false){
  if(!required && value===undefined)return '';
  if(typeof value!=='string'||value.length>max || required&&!value.trim())throw Error('Revisa el texto del recorrido (máximo '+max+' caracteres).');
  return value.trim();
}
function angle(value,min,max,fallback) {
  if (value===undefined && fallback!==undefined) return fallback;
  if (!Number.isFinite(value) || value<min || value>max) throw Error('Ángulo del recorrido fuera de rango.');
  return value;
}
function direction(point){
  return {yaw:angle(point?.yaw,-180,180),pitch:angle(point?.pitch,-85,85)};
}
function website(value){
  let url;
  try {url=new URL(text(value,2048,true));} catch (_) {throw Error('Escribe el enlace completo, con https://');}
  if(url.protocol!=='https:'||url.username||url.password)throw Error('Usa un enlace HTTPS sin credenciales.');
  return url.href;
}
function hotspot(p,own,ids){
  const pos=direction(p), kind=p.kind;
  if(!Object.hasOwn(types,kind))throw Error('Tipo de punto desconocido.');
  const result={kind,...pos,title:text(p.title,60,kind!=='link')};
  if(kind==='link'){
    if(!ids.has(p.to)||p.to===own)throw Error('Elige otra parada como destino del punto.');
    result.to=p.to;
    if(p.arrival!==undefined)result.arrival=direction(p.arrival);
    if(p.turn!==undefined)result.turn=angle(p.turn,-180,180);
    return result;
  }
  if(p.body)result.body=text(p.body,1400);
  if(p.url || kind==='web')result.url=website(p.url);
  for(const type of Object.keys(media))if(p[type])result[type]=id(p[type]);
  if((kind==='image'||kind==='video')&&!result[kind])throw Error('Selecciona un archivo para '+result.title+'.');
  if(kind==='audio'&&!result.audio&&!result.body)throw Error('Selecciona un audio o escribe el guion de la audioguía.');
  return result;
}
// A stop inherits the level mix until an explicit ambient source is chosen.
// Store project identifiers or built-in names only, never an arbitrary audio URL.
const backgrounds=Object.freeze({inherit:'Ambiente del nivel',off:'Silencio',forest:'Bosque',birds:'Aves',wind:'Viento',
  chopin:'Piano',ventilation:'Ventilación',warehouse:'Bodega',factory:'Fábrica',file:'Audio del proyecto'});
function ambience(value){
  const source=value?.source;
  if(!Object.hasOwn(backgrounds,source))throw Error('Elige un ambiente válido para la parada.');
  const mix={source};
  if(source==='inherit'||source==='off')return mix;
  if(source==='file')mix.asset=id(value.asset);
  mix.volume=angle(value.volume,0,1,.24);
  mix.rate=angle(value.rate,.5,2,1);
  mix.loop=value.loop!==false;
  if(value.origin!==undefined)mix.origin=direction(value.origin);
  return mix;
}
function audioTrack(settings){
  if(!settings || settings.source==='inherit')return null;
  const a=ambience(settings);
  if(a.source==='off')return {ambientPreset:'off'};
  const track={ambientVolume:a.volume,ambientLoop:a.loop,ambientRate:a.rate};
  if(a.source==='file')track.ambientSound=a.asset;
  else if(['forest','wind','birds','chopin'].includes(a.source))track.ambientSound='ogg/'+a.source+'.ogg';
  else track.ambientPreset=a.source;
  if(a.origin)track.origin=a.origin;
  return track;
}
function immersive(value={}){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Ajustes de RV no válidos.');
  if(!['always','focus','hidden'].includes(value.labels??'always'))throw Error('Revisa las etiquetas de RV.');
  return {labels:value.labels??'always',size:angle(value.size,.75,1.5,1),distance:angle(value.distance,.45,1.5,.95),
    keepHeading:value.keepHeading===true,gaze:value.gaze?angle(value.gaze,1.5,4):0};
}
function normalize(value) {
  if (!Array.isArray(value) || value.length<2 || value.length>limit)throw Error('El recorrido debe tener entre 2 y '+limit+' panoramas.');
  const ids=new Set();
  for(const row of value)if(row?.id!==undefined){
    if(ids.has(id(row.id)))throw Error('Hay dos paradas con el mismo identificador.');
    ids.add(row.id);
  }
  return value.map(row=>{
    if(!row)throw Error('Falta una parada del recorrido.');
    const stop={asset:id(row.asset),title:text(row.title,60,true),heading:angle(row.heading,-180,180,0),
      yaw:angle(row.yaw,-180,180,12),pitch:angle(row.pitch,-75,75,-10)};
    if(row.id!==undefined)stop.id=row.id;
    if(row.geo!==undefined)stop.geo=geo.location(row.geo);
    if(row.xr!==undefined)stop.xr=immersive(row.xr);
    if(row.ambience!==undefined)stop.ambience=ambience(row.ambience);
    if(row.zone)stop.zone=text(row.zone,48);
    if(row.tilt!==undefined)stop.tilt=angle(row.tilt,-85,85);
    if(row.points!==undefined){
      if(!stop.id||!Array.isArray(row.points)||row.points.length>maxPoints)throw Error('Admite hasta '+maxPoints+' puntos por foto identificada.');
      stop.points=row.points.map(p=>hotspot(p,stop.id,ids));
    }
    return stop;
  });
}
function validateFiles(stops,files){
  for(const stop of stops||[]){
    if(!supported(files.get(stop.asset)))throw Error('Falta una imagen del recorrido 360°.');
    if(stop.ambience?.source==='file'&&!isAudio(files.get(stop.ambience.asset)))throw Error('Falta el audio ambiental de «'+stop.title+'».');
    for(const p of stop.points||[])for(const [type,test] of Object.entries(media)){
      if(p[type]&&!test(files.get(p[type])))throw Error('Revisa el archivo de «'+p.title+'».');
    }
  }
}
function link(index,delta,count) {return (index+delta+count)%count;}
function offset(angle) {return ((angle+180)%360+360)%360-180;}
function point(x,y) {
  return {yaw:Math.round(360*(x-.5)),pitch:Math.max(-75,Math.min(75,Math.round(180*(.5-y))))};
}
// Old projects stored one implicit forward point. Freeze that route on first
// edit so later moves or a second use of the same photo never retarget links.
function editable(stops){
  const rows=JSON.parse(JSON.stringify(stops));
  const used=new Set(rows.map(s=>s.id));
  let n=0;
  for(const s of rows)if(!s.id){
    do{s.id='view-'+(++n);}while(used.has(s.id));
    used.add(s.id);
  }
  for(const [i,s] of rows.entries())if(!s.points)s.points=defaults(rows,i);
  return rows;
}
function defaults(stops,i){
  const s=stops[i];
  return [1,-1].map(d=>({
    kind:'link',title:'',to:stops[link(i,d,stops.length)].id,
    yaw:d===1?s.yaw??12:offset((s.heading||0)-15),pitch:d===1?s.pitch??-10:-10,turn:d===1?0:180
  }));
}
function remove(stops,index){
  const [stop]=stops.splice(index,1);
  for(const row of stops)row.points=row.points.filter(p=>p.kind!=='link'||p.to!==stop.id);
}
function resolve(stops,index){
  const points=stops[index].points??defaults(stops,index);
  return points.map(p=>{
    if(p.kind!=='link')return p;
    const target=stops.findIndex(s=>s.id===p.to);
    return {...p,target,title:p.title||stops[target]?.title};
  }).filter(p=>p.kind!=='link'||p.target>=0);
}
// The server already scopes presence to one room, level and project revision.
// Accept a virtual stop or a normalized cloud camera. Never serialize device fixes.
function presence(value,host=false){
  if(value?.route==='cloud')return cloud.presence(value,host);
  if(!value||!Number.isInteger(value.index)||value.index<0||value.index>=limit||
    !['gallery','project'].includes(value.route))throw Error('Parada compartida no válida.');
  const result={route:value.route,index:value.index,guide:host&&value.guide===true};
  if(value.id!==undefined)result.id=id(value.id);
  if(value.point!==undefined){
    if(!Number.isInteger(value.point)||value.point<0||value.point>=maxPoints)throw Error('Ficha compartida no válida.');
    result.point=value.point;
  }
  return result;
}
function group(room,stops,route,userId){
  const peers=[];
  for(const person of room.participants||[]){
    const p=person.pose?.panorama;
    if(!person.online||person.id===userId||!p||p.route!==route)continue;
    const stop=stops[p.index];
    if(!stop||stop.id!==p.id)continue;
    peers.push({name:person.displayName||person.username,index:p.index,
      guide:!!(person.id===room.hostId&&room.authorityOnline!==false&&p.guide),point:p.point});
  }
  return peers;
}
module.exports={presence,group,backgrounds,audioTrack,immersive,gallery:Object.freeze(gallery),limit,maxPoints,types,media,normalize,validateFiles,supported,checkSize,website,
  link,point,offset,editable,remove,resolve};
