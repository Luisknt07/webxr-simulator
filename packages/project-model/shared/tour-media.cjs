'use strict';
const {AUDIO,isPanorama:supported}=require('../../render-three/schema/asset-limits.js');
const types=Object.freeze({link:'Ir a otra vista',info:'Ficha informativa',label:'Etiqueta',image:'Fotografía',audio:'Audioguía',web:'Sitio web',video:'Vídeo'});
const isAudio=name=>AUDIO.extensions.includes(String(name).split('.').pop().toLowerCase());
const isVideo=name=>/\.(?:mp4|webm)$/i.test(name);
const media={image:supported,audio:isAudio,video:isVideo};
const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/;
function id(value) {
  if(typeof value!=='string'||!idPattern.test(value))throw Error('Referencia del recorrido no válida.');
  return value;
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
    if(p.marker!==undefined){
      if(!['photo','arrow'].includes(p.marker))throw Error('Elige una foto o una flecha para el destino.');
      result.marker=p.marker;
    }
    if(p.arrival!==undefined)result.arrival=direction(p.arrival);
    if(p.turn!==undefined)result.turn=angle(p.turn,-180,180);
    return result;
  }
  if(p.body)result.body=text(p.body,1400);
  if(p.url || kind==='web')result.url=website(p.url);
  for(const type of Object.keys(media))if(p[type])result[type]=id(p[type]);
  // The native museum card can retain its packaged photo. A project must
  // never supply a URL here or use this exception outside panorama stops.
  if(p.poster!==undefined){
    if(!ids || kind!=='image' || result.image || p.poster!=='projects/smarttwin/previews/original-hall.png')
      throw Error('La imagen de la galería no está disponible.');
    result.poster=p.poster;
  }
  if((kind==='image'||kind==='video')&&!result[kind]&&!result.poster)throw Error('Selecciona un archivo para '+result.title+'.');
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

function validateMedia(stop,files,examples){
  if(stop.ambience?.source==='file'&&!isAudio(files.get(stop.ambience.asset)))throw Error('Falta el audio ambiental de «'+(stop.title||stop.name)+'».');
  for(const p of stop.points||stop.cards||[])for(const [type,test] of Object.entries(media)){
    if(p[type]&&!test(examples?.get(p[type])?.path||files.get(p[type])))throw Error('Revisa el archivo de «'+p.title+'».');
  }
}
function content(view){
  const result={};
  if(view.ambience!==undefined)result.ambience=ambience(view.ambience);
  if(view.cards!==undefined){
    if(!Array.isArray(view.cards)||view.cards.length>12)throw Error('Se admiten hasta 12 fichas por vista.');
    result.cards=view.cards.map(card=>{
      if(!card||!['image','info','audio','video','web'].includes(card.kind))throw Error('Ficha 3D no válida.');
      const {yaw,pitch,...data}=hotspot({...card,yaw:0,pitch:0});
      if(card.pin!==undefined){
        if(!Array.isArray(card.pin)||card.pin.length!==3)throw Error('La ficha necesita una posición 3D.');
        data.pin=Array.from(card.pin,n=>{
          if(!Number.isFinite(n)||Math.abs(n)>16)throw Error('Posición multimedia fuera de la escena.');
          return n;
        });
      }
      if(card.panorama!==undefined){
        if(typeof card.panorama!=='boolean'||card.panorama&&!data.image)throw Error('Añade una imagen para el panorama 360°.');
        if(card.panorama)data.panorama=true;
      }
      return data;
    });
  }
  return result;
}
module.exports={validateMedia,content,types,media,id,angle,text,hotspot,website,ambience,audioTrack,backgrounds};
