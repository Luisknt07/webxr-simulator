// Lightweight public projections. Never import a simulation or a private project here.
import agriculture from './agricultura/lobby.js';
import health from './salud/lobby.js';
import food from './alimentos/lobby.js';
import education from './educacion/lobby.js';
import arts from './artes/lobby.js';
import tourism from './turismo/lobby.js';
import industry from './logistica-industrial/lobby.js';

export const hallId = 'original-hall';
export const sharedStations = Object.freeze([
  Object.freeze({id:'web', title:'Monitor web', room:'hall', tool:'web'}),
  Object.freeze({id:'board', title:'Pizarra', room:'hall', tool:'board', feature:'sketch'})
]);
export const lobbies = Object.freeze([arts,tourism,industry,agriculture,food,education,health].map(profile=>Object.freeze({
  ...profile, scene:hallId, activities:Object.freeze(profile.activities.map(item=>Object.freeze({...item})))
})));

export function lobbyFor(id, features={}) {
  return lobbies.find(p=>p.id===id && (!features?.modules || features.modules.some(row=>row.id===p.sector)) && (!p.feature || features?.[p.feature]!==false));
}
// Keep a pedestal tied to its activity when a tool is disabled.
export function stationSlots(profile, features={}) {
  const allowed=destinations(profile,features);
  return profile?.stations.map(id=>allowed.find(row=>row.id===id)) || [];
}
export function destinations(profile, features={}) {
  if (!profile || !lobbyFor(profile.id,features)) return [];
  const rows=[...profile.activities,...sharedStations];
  return rows.filter((item,index)=>(!item.feature || features?.[item.feature]!==false)
    && rows.findIndex(other=>other.id===item.id)===index);
}

// Store references, never URLs or embedded copies of another project's data.
// Resolve names from projects still visible to this visitor in the same sector.
export function projectSlots(slots,links,projects,sector,self) {
  return slots.map((item,index)=>{
    const id=links?.[index];
    if(!id || id===self)return item;
    const target=projects.find(p=>p.id===id && p.moduleId===sector && !p.hidden && !p.catalogOriginal);
    return {id:'project-'+index,tool:'project',detail:'Proyecto',projectId:target?.id,
      title:target?.name || 'No disponible',
      guide:target?'Abre el proyecto «'+target.name+'». Usa Atrás para volver a este lobby.':'Este proyecto ya no está disponible para tu cuenta o dispositivo.'};
  });
}

// Physical doorways connect spaces. A sphere previews an image-based activity.
// Local instruments stay at their own station, even when another door is added.
export function portalLayout(slots, extra=[]) {
  const doors=slots.map(item=>item && (item.tool==='project' ? !!item.projectId :
    ['warehouse','surface','scene','museum'].includes(item.tool)) ? item : undefined);
  const bubbles=slots.map(item=>item && (item.panorama || ['gallery','photos','interior','canvas','study'].includes(item.tool)) ? item : undefined);
  for(const item of extra){
    const index=doors.indexOf(undefined);
    if(index<0)break;
    if(item.scene && !doors.some(row=>row?.scene===item.scene))doors[index]=item;
  }
  return {doors,bubbles};
}
