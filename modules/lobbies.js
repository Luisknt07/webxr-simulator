// Lightweight public projections. Never import a simulation or a private project here.
import agriculture from './agricultura/lobby.js';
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
export const lobbies = Object.freeze([arts,tourism,industry,agriculture,food,education].map(profile=>Object.freeze({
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
