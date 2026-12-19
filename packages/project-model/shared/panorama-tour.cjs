'use strict';

// Public stops reuse the six existing room assets and the native portal IDs.
const gallery = [
  ['panoramastereo','Panorama estéreo'],
  ['panorama1','Tiger & Turtle'],
  ['panorama2','Lago Byllesby'],
  ['panorama3','Reserva Dellwiger Bach'],
  ['panorama4','Cumbre del Zapporthorn'],
  ['panorama5','Abadía de Paulinzella']
].map(([id,title],index)=>Object.freeze({id,title,room:index+4}));
const limit = 24;
const supported = name => /\.(?:jpe?g|png|webp)$/i.test(name);
function checkSize(width,height) {
  if (!(width>0 && height>0) || Math.abs(width/height-2)>.02) {
    throw Error('Elige una panorámica 360° equirectangular de proporción 2:1.');
  }
}
function angle(value,min,max,fallback) {
  if (value===undefined) return fallback;
  if (!Number.isFinite(value) || value<min || value>max) throw Error('Ángulo del recorrido fuera de rango.');
  return value;
}
function normalize(value) {
  if (!Array.isArray(value) || value.length<2 || value.length>limit) {
    throw Error('El recorrido debe tener entre 2 y '+limit+' panoramas.');
  }
  return value.map(row=>{
    if (!row || typeof row.asset!=='string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(row.asset)) {
      throw Error('Selecciona una imagen del proyecto para cada parada.');
    }
    if (typeof row.title!=='string' || !row.title.trim() || row.title.length>60) throw Error('Escribe un nombre para cada parada de hasta 60 caracteres.');
    return {asset:row.asset,title:row.title.trim(),heading:angle(row.heading,-180,180,0),
      yaw:angle(row.yaw,-180,180,12),pitch:angle(row.pitch,-75,75,-10)};
  });
}
function link(index,offset,count) {
  return (index+offset+count)%count;
}
function offset(angle) {return ((angle+180)%360+360)%360-180;}
function point(x,y) {
  return {yaw:Math.round(360*(x-.5)),pitch:Math.max(-75,Math.min(75,Math.round(180*(.5-y))))};
}
module.exports = {gallery:Object.freeze(gallery),limit,normalize,supported,checkSize,link,point,offset};
