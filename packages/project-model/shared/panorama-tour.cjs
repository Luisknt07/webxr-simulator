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

// A project owns its itinerary, never a URL or a second copy of the bundled
// textures. Resolve native stereo pairs and packaged media from this list only.
const samples=require('./tour-samples.cjs');
const catalog=Object.freeze([
  ...gallery.map((item,i)=>({id:item.id,title:item.title,native:i,preview:'projects/smarttwin/previews/original-'+item.id+'.png'})),
  ...samples.tours.map(item=>({id:item.sphere,title:item.name,url:samples.url(samples.media.get(item.sphere).path)})),
  ...samples.route().map((item,i)=>({id:item.id,title:item.title,url:samples.url(samples.photos[i])}))
].map(item=>Object.freeze(item)));
const appearanceDefaults=Object.freeze({marker:'auto',captions:'auto',size:60,accent:'#8bf5d2',tray:'tiles'});
function appearance(value=appearanceDefaults){
  if(!value || typeof value!=='object'||Array.isArray(value))throw Error('Revisa el diseño del recorrido.');
  const {marker,captions,size,accent,tray}={...appearanceDefaults,...value};
  if(!['auto','photo','arrow'].includes(marker)||!['auto','always','focus'].includes(captions)||
    ![48,60,76].includes(size)||typeof accent!=='string'||!/^#[0-9a-f]{6}$/i.test(accent)||!['tiles','round'].includes(tray))
    throw Error('Revisa el diseño del recorrido.');
  if(value.rotation!==undefined&&![0,3,6,12,-3,-6,-12].includes(value.rotation))
    throw Error('Revisa la velocidad de autorrotación.');
  return {marker,captions,size,accent,tray,...(value.rotation?{rotation:value.rotation}:{})};
}
function source(row){
  if(row.gallery===undefined)return {asset:id(row.asset),...(row.movie?{movie:true}:{})};
  if(row.asset!==undefined||row.movie||!catalog.some(item=>item.id===row.gallery))
    throw Error('La panorámica de la galería no está disponible.');
  return {gallery:row.gallery};
}
function replaceSource(stop,value){
  const next=source(value);
  delete stop.asset;delete stop.movie;delete stop.gallery;
  Object.assign(stop,next);
}
function galleryRoute(museum,selected){
  const route=selected?museum.filter(stop=>stop.id===selected):museum;
  if(!route.length)throw Error('La parada original no está disponible.');
  return normalize(route.map(stop=>({
    id:stop.id,gallery:stop.id,title:stop.title,zone:stop.zone,heading:stop.heading,tilt:stop.tilt,
    ...(stop.geo?{geo:stop.geo}:{}),
    points:stop.points.filter(point=>point.kind!=='link'||route.some(s=>s.id===point.to))
  })));
}
function appendCopies(stops,rows){
  if(stops.length+rows.length>limit)throw Error('Se admiten hasta '+limit+' paradas por nivel.');
  const reserved=new Set(stops.map(s=>s.id)), remap=new Map();
  const copies=editable(rows);
  for(const stop of copies){
    let key=stop.id,n=1;
    while(reserved.has(key))key=stop.id.slice(0,190)+'-'+(++n);
    reserved.add(key);remap.set(stop.id,key);stop.id=key;
  }
  for(const stop of copies)for(const p of stop.points)if(p.kind==='link'&&remap.has(p.to))p.to=remap.get(p.to);
  const first=stops.length;
  stops.push(...copies);
  return first;
}

const limit=48, maxPoints=32;
const {validateMedia,types,media,id,angle,text,hotspot,website,ambience,audioTrack,backgrounds}=require('./tour-media.cjs');
function checkSize(width,height,maxTextureSize=Infinity) {
  if (!(width>0 && height>0) || Math.abs(width/height-2)>.02) {
    throw Error('Elige una panorámica 360° equirectangular de proporción 2:1.');
  }
  if(width>maxTextureSize)throw Error('El vídeo tiene '+width+' px de ancho y esta GPU admite hasta '+maxTextureSize+' px. Usa una versión 2:1 de menor resolución.');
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
    const stop={...source(row),title:text(row.title,60,true),heading:angle(row.heading,-180,180,0),
      yaw:angle(row.yaw,-180,180,12),pitch:angle(row.pitch,-75,75,-10)};
    if(row.id!==undefined)stop.id=row.id;
    if(row.cover!==undefined)stop.cover=id(row.cover);
    if(row.appearance!==undefined)stop.appearance=appearance(row.appearance);
    if(row.geo!==undefined)stop.geo=geo.location(row.geo);
    if(row.xr!==undefined)stop.xr=immersive(row.xr);
    if(row.ambience!==undefined)stop.ambience=ambience(row.ambience);
    if(row.movie!==undefined&&typeof row.movie!=='boolean')throw Error('Vídeo 360° no válido.');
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
    if(stop.gallery!==undefined)source(stop);
    else if(!accepts(files.get(stop.asset)))throw Error(stop.movie?'Falta un vídeo 360° del recorrido.':'Falta una imagen del recorrido 360°.');
    if(stop.cover&&!supported(files.get(stop.cover)))throw Error('Falta la portada de «'+stop.title+'».');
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
function arrival(stops,stopId){
  const rows=stops.some(stop=>!stop.id)?editable(stops):stops;
  const index=rows.findIndex(stop=>stop.id===stopId);
  return index<0?undefined:{index,id:rows[index].id,title:rows[index].title};
}
function defaults(stops,i){
  if(stops.length<2)return [];
  const s=stops[i];
  return [1,-1].map(d=>({
    kind:'link',title:'',to:stops[link(i,d,stops.length)].id,
    yaw:d===1?s.yaw??12:offset((s.heading||0)-15),pitch:d===1?s.pitch??-10:-10,turn:d===1?0:180
  }));
}
function remove(stops,index,views=[]){
  if(!Number.isInteger(index)||!stops[index])throw Error('La parada ya no existe.');
  const [stop]=stops.splice(index,1);
  if(!stop.id)return;
  for(const row of stops)if(row.points)row.points=row.points.filter(p=>p.kind!=='link'||p.to!==stop.id);
  for(const view of views)if(view.stop===stop.id)delete view.stop;
}
function resolve(stops,index){
  if(stops.some(stop=>!stop.id))stops=editable(stops);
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
  appearance,link,point,offset,editable,remove,resolve,arrival,catalog,replaceSource,galleryRoute,appendCopies};
