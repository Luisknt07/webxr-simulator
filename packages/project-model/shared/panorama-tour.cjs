'use strict';
const cloud=require('./point-cloud.cjs');
const geo=require('./panorama-geo.cjs');
const {isPanorama:supported}=require('../../render-three/schema/asset-limits.js');

const gallery = [
  ['panoramastereo','Panorama estéreo'],
  ['panorama1','Tiger & Turtle'],
  ['panorama2','Lago Byllesby'],
  ['panorama3','Reserva Dellwiger Bach'],
  ['panorama4','Cumbre del Zapporthorn'],
  ['panorama5','Abadía de Paulinzella']
].map(([id,title],index)=>Object.freeze({id,title,room:index+4}));

const limit=48, maxPoints=32;
const {validateMedia,types,media,id,angle,text,hotspot,website,ambience,audioTrack,backgrounds}=require('./tour-media.cjs');
function checkSize(width,height) {
  if (!(width>0 && height>0) || Math.abs(width/height-2)>.02) {
    throw Error('Elige una panorámica 360° equirectangular de proporción 2:1.');
  }
}
function immersive(value={}){
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Ajustes de RV no válidos.');
  if(!['always','focus','hidden'].includes(value.labels??'always'))throw Error('Revisa las etiquetas de RV.');
  return {labels:value.labels??'always',size:angle(value.size,.75,1.5,1),distance:angle(value.distance,.45,1.5,.95),
    keepHeading:value.keepHeading===true,gaze:value.gaze?angle(value.gaze,1.5,4):0};
}
function normalize(value) {
  if (!Array.isArray(value) || value.length<1 || value.length>limit)throw Error('El recorrido debe tener entre 1 y '+limit+' panoramas.');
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
    if(row.movie!==undefined&&typeof row.movie!=='boolean')throw Error('Vídeo 360° no válido.');
    if(row.movie)stop.movie=true;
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
    const accepts=stop.movie?media.video:supported;
    if(!accepts(files.get(stop.asset)))throw Error(stop.movie?'Falta un vídeo 360° del recorrido.':'Falta una imagen del recorrido 360°.');
    validateMedia(stop,files);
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
  if(stops.length<2)return [];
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
