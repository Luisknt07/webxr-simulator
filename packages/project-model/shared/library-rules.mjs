// The editable catalogue only references levels from the module inventory.
// It never stores documents, asset URLs or JavaScript callbacks.
// Migrate the former standalone warehouse without republishing hidden levels
// or overriding levels assigned by an administrator to another project.
export function upgradeCatalogue(id,data){
  if(id!=='industria' || !data?.projects)return data;
  const warehouse='vr-robot-dispatch';
  const old=data.projects.find(row=>row.id===warehouse);
  const parent=data.projects.find(row=>row.id==='operations');
  if(!parent || old?.levels.length!==1 || old.levels[0].id!==warehouse)return data;
  if(!parent.levels.some(level=>level.id===warehouse)){
    const level=old.levels[0];
    parent.levels.push({...level,hidden:old.hidden || level.hidden});
  }
  data.projects=data.projects.filter(row=>row!==old);
  return data;
}

export function definitions(source){
  return source.map(({id,title,levels})=>({id,title,mode:'open',hidden:false,
    levels:levels.map(level=>({id:level.id,hidden:false,min:0,points:10,task:'',answer:''}))}));
}
export const inventory=source=>[...new Map(source.flatMap(row=>row.levels.map(({id,title})=>[id,{id,title}]))).values()];
const ensure=(ok,message)=>{if(!ok)throw Error(message);};
const clean=(s,n)=>{
  ensure(typeof s==='string' && s.length<=n && !/[\u0000-\u001f]/.test(s),'Revisa el texto introducido.');
  return s.trim();
};
const numeric=(n,min,max)=>{ensure(Number.isSafeInteger(n)&&n>=min&&n<=max,'Revisa los puntos y la experiencia.');return n;};

export function validateProjects(rows,levels){
  ensure(Array.isArray(rows),'Catálogo inválido.');
  const ids=new Set(),names=new Set(),pool=new Set(levels.map(level=>level.id));
  return rows.map(row=>{
    ensure(typeof row?.id==='string' && /^[a-z][a-z0-9-]{0,79}$/.test(row.id) && !ids.has(row.id),'Identificador de proyecto inválido.');
    ids.add(row.id);
    const title=clean(row.title,100);
    ensure(title && !names.has(title.toLowerCase()),'Escribe un nombre único para cada proyecto.');
    names.add(title.toLowerCase());
    ensure(['open','lobby','missions'].includes(row.mode) && typeof row.hidden==='boolean','Elige el tipo de acceso.');
    ensure(Array.isArray(row.levels),'Selecciona niveles del módulo.');
    const assigned=new Set();
    const items=row.levels.map(item=>{
      ensure(pool.has(item?.id) && !assigned.has(item.id) && typeof item.hidden==='boolean','Nivel repetido o ajeno al módulo.');
      assigned.add(item.id);
      const task=clean(item.task,250),answer=clean(item.answer,100);
      if(task || answer)ensure(task && answer,'Escribe la misión y su respuesta o código.');
      return {id:item.id,hidden:item.hidden,task,answer,min:numeric(item.min,0,1000000),points:numeric(item.points,1,10000)};
    });
    items.sort((a,b)=>Number(b.id==='lobby')-Number(a.id==='lobby'));
    const visible=items.filter(level=>!level.hidden);
    ensure(row.hidden || visible.length,'Deja al menos un nivel visible en '+title+'.');
    if(!row.hidden && row.mode!=='open')ensure(visible[0]?.id==='lobby','El acceso elegido requiere un lobby visible en '+title+'.');
    if(!row.hidden && row.mode==='missions'){
      const challenges=visible.filter(level=>level.id!=='lobby').sort((a,b)=>a.min-b.min);
      let xp=0;
      for(const level of challenges){
        ensure(level.min<=xp,'No se puede alcanzar el mínimo de XP en '+title+'. Revisa las misiones anteriores.');
        if(level.task)xp+=level.points;
      }
      ensure(xp>0,'Configura al menos una misión visible con su respuesta.');
    }
    return {id:row.id,title,hidden:row.hidden,mode:row.mode,levels:items};
  });
}

export const answerMatches=(level,answer)=>typeof answer==='string' && !!level.answer &&
  level.answer.toLocaleLowerCase()===answer.trim().toLocaleLowerCase();

// The server never sends answers or unpublished entries to a visitor.
export function projectView(rows,done){
  return rows.filter(row=>!row.hidden).map(row=>{
    const levels=row.levels.filter(level=>!level.hidden).map(level=>{
      const game=row.mode==='missions' && level.id!=='lobby';
      const task=game?level.task:'';
      return {id:level.id,min:game?level.min:0,points:task?level.points:0,task,done:!!task && !!done(row,level)};
    });
    const xp=levels.reduce((sum,item)=>sum+(item.done?item.points:0),0);
    return {id:row.id,title:row.title,mode:row.mode,xp,levels};
  });
}

export function lockReason(project,level,inside=false){
  if(level.id==='lobby')return '';
  if(project.mode==='lobby' && !inside)return 'Entra por el lobby';
  if(project.mode==='missions'){
    if(project.xp<level.min)return 'Requiere '+level.min+' XP';
    if(level.task && !level.done)return 'Resolver misión · +'+level.points+' XP';
  }
  return '';
}

export function materialize(source,view){
  if(!view)return source;
  const pool=new Map([...source].reverse().flatMap(row=>row.levels.map(level=>[level.id,level])));
  const results=[];
  for(const row of view){
    const base=source.find(item=>item.id===row.id);
    const levels=row.levels.filter(level=>pool.has(level.id)).map(level=>({...(base?.levels.find(l=>l.id===level.id)||pool.get(level.id)),...level}));
    if(!levels.length || (row.mode!=='open' && !levels.some(item=>item.id==='lobby')))continue;
    results.push({...base,...row,levels,src:levels[0].src,image:levels[0].image,
      template:levels[0].id==='lobby' && base?.template!==false && row.id!=='museo',detail:base?.detail || 'Proyecto del módulo'});
  }
  return results;
}

export const taskKey=(project,level)=>JSON.stringify([project.id,level.id,level.task,level.answer]);

export function checkMission(rows,done,data){
  const row=rows.find(p=>p.id===data.project && !p.hidden && p.mode==='missions');
  const level=row?.levels.find(l=>l.id===data.level && !l.hidden && l.id!=='lobby' && l.task);
  ensure(level,'Esta misión ya no está disponible.');
  const [view]=projectView([row],done);
  ensure(view.xp>=level.min,'Aún no tienes suficiente experiencia.');
  ensure(answerMatches(level,data.answer),'Respuesta incorrecta. Vuelve a intentarlo.');
  return taskKey(row,level);
}
