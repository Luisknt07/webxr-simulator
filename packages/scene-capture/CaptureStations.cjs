'use strict';
const room=require('./RoomCapture.cjs');

// Row i belongs to upload i, even for a partial route or a downsampled ZIP.
// A compass origin is meaningful only within one route and one zone.
function selectViews(routes,limit){
  const rows=[],aims=[];
  routes.forEach(({photos,aims:directions,spheres},route)=>{
    photos.forEach((photo,i)=>{
      const aim=directions?.[i],sphere=spheres?.[i];
      const known=room.validAim(aim);
      aims.push(known?[route,...aim]:null);
      rows.push({photo,key:known?route+'/'+aim[0]:null,sphere});
    });
  });
  const zones=new Map(),photos=[],orientations=[];
  for(const i of room.spread(rows.length,limit,aims)){
    const {photo,key,sphere}=rows[i];
    photos.push(photo);
    if(!key||!room.validSphere(sphere)){orientations.push(null);continue;}
    if(!zones.has(key))zones.set(key,zones.size+1);
    orientations.push([zones.get(key),...sphere.map(v=>Math.round(v*100)/100)]);
  }
  const guided=orientations.filter(Boolean).length;
  const stations=new Set(orientations.filter(Boolean).map(row=>row[0]+'/'+row[1])).size;
  return {photos,originals:rows.length,orientations:guided?orientations:undefined,guided,stations};
}

function validRows(rows,total){
  return Array.isArray(rows)&&rows.length===total&&rows.some(Boolean)&&
    rows.every(row=>row===null||Array.isArray(row)&&row.length===7&&
      Number.isInteger(row[0])&&row[0]>=1&&row[0]<=total&&room.validSphere(row.slice(1)));
}

module.exports={selectViews,validRows};
