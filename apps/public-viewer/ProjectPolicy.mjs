import {moduleLibrary} from './ModuleLibrary.mjs';
import {upgradeCatalogue,definitions,inventory,validateProjects,projectView,materialize,taskKey,checkMission,lockReason} from '../../packages/project-model/shared/library-rules.mjs';

const key=id=>'smarttwin:library:'+id;
function get(id){
  try{return upgradeCatalogue(id,JSON.parse(localStorage.getItem(key(id))) || {});}catch{return {};}
}
const completed=data=>(p,l)=>data.done?.includes(taskKey(p,l));
export function localCatalogue(profile,state,studies){
  const source=moduleLibrary(profile,state,studies),defaults=definitions(source),data=get(profile.id);
  return {local:true,defaults,inventory:inventory(source),revision:data.revision || '',projects:data.projects || defaults};
}
export function saveLocal(profile,state,studies,{revision,projects}){
  const info=localCatalogue(profile,state,studies);
  if(revision!==info.revision)throw Error('La biblioteca cambió. Vuelve a abrir el administrador.');
  const data=get(profile.id);
  data.projects=validateProjects(projects,info.inventory);
  data.revision=crypto.randomUUID();
  localStorage.setItem(key(profile.id),JSON.stringify(data));
  return data;
}
export function publicProjects(profile,state,studies){
  const source=moduleLibrary(profile,state,studies);
  if(state.backend)return materialize(source,state.projectLibraries?.[profile.id]);
  const data=get(profile.id);
  if(!data.projects)return source;
  try{
    const rows=validateProjects(data.projects,inventory(source));
    return materialize(source,projectView(rows,completed(data)));
  }catch{return [];}
}

export async function solveMission(profile,state,project,level,answer){
  const attempt={module:profile.id,project:project.id,level:level.id,answer};
  if(state.backend){
    if(!state.user)throw Error('Inicia sesión en Studio para resolver misiones.');
    const response=await fetch('/api/studio/library-mission',{
      method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Studio-User':state.user.id},
      body:JSON.stringify(attempt)
    });
    const result=await response.json();
    if(!response.ok)throw Error(result.error?.message || result.message || 'Revisa la respuesta e inténtalo de nuevo.');
    state.projectLibraries[profile.id]=result.projects;
  }else{
    const data=get(profile.id);
    const task=checkMission(data.projects || [],completed(data),attempt);
    data.done=[...new Set([...(data.done||[]),task])];
    localStorage.setItem(key(profile.id),JSON.stringify(data));
  }
}

// Only levels from the active project can become stations. Shared tools remain available.
export function canVisit(project,id){
  if(!project || ['web','board','medicion'].includes(id))return true;
  const level=project.levels.find(l=>l.id===(id==='bodega'?'vr-robot-dispatch':id));
  return !!level && !lockReason(project,level,true);
}
