'use strict';

const {randomUUID,createHash}=require('node:crypto');
const {ApiError}=require('./validation');
const {lobbies}=require('../../../modules/lobbies.js');
const {moduleLibrary}=require('../../public-viewer/ModuleLibrary.mjs');
const {upgradeCatalogue,inventory,definitions,validateProjects,projectView,taskKey,checkMission}=require('../../../packages/project-model/shared/library-rules.mjs');

const key=id=>'project-library:'+id;
const digest=value=>createHash('sha256').update(value).digest('hex');
const invalid=error=>new ApiError(400,error.message,'invalid_catalogue');

class LearningLibrary {
  constructor(service){
    this.service=service;
    this.db=service.db;
    this.db.exec(`CREATE TABLE IF NOT EXISTS studio_library_progress (
      user_id TEXT NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
      module TEXT NOT NULL, task TEXT NOT NULL, PRIMARY KEY(user_id,module,task)
    )`);
  }
  profile(id){
    const profile=lobbies.find(p=>p.id===id && this.service.modules.enabled(p.sector));
    if(!profile)throw new ApiError(404,'El módulo no está disponible.','module_not_found');
    return profile;
  }
  stored(id){
    const row=this.db.prepare('SELECT value FROM studio_settings WHERE key=?').get(key(id));
    return row && upgradeCatalogue(id,JSON.parse(row.value));
  }
  editor(id){
    const profile=this.profile(id);
    let studies=[];
    if(id==='industria'){
      const ids=require('../../../modules/logistica-industrial/projects/public-studies.cjs');
      studies=require('../../../projects/smarttwin/scenes/catalog.json').scenes.filter(s=>ids.includes(s.id));
    }
    const source=moduleLibrary(profile,{},studies),defaults=definitions(source);
    return {inventory:inventory(source),defaults,revision:'',projects:defaults,...this.stored(id)};
  }
  save(id,data){
    const current=this.editor(id);
    if(current.revision!==data.revision)throw new ApiError(409,'El catálogo cambió. Vuelve a abrir el módulo.','stale_library');
    let projects;
    try{projects=validateProjects(data.projects,current.inventory);}catch(e){throw invalid(e);}
    const result={projects,revision:randomUUID()};
    this.db.prepare('INSERT INTO studio_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(key(id),JSON.stringify(result));
    return result;
  }
  completed(id,user){
    const tasks=new Set(user?this.db.prepare('SELECT task FROM studio_library_progress WHERE user_id=? AND module=?').all(user.id,id).map(r=>r.task):[]);
    return (p,l)=>tasks.has(digest(taskKey(p,l)));
  }
  views(user){
    const views={};
    for(const {lobby} of this.service.modules.publicList()){
      const saved=this.stored(lobby);
      if(saved)views[lobby]=projectView(saved.projects,this.completed(lobby,user));
    }
    return views;
  }
  solve(user,data){
    const {id}=this.profile(data.module),rows=this.stored(id)?.projects || [];
    let task;
    try{task=checkMission(rows,this.completed(id,user),data);}catch(e){throw invalid(e);}
    this.db.prepare('INSERT OR IGNORE INTO studio_library_progress VALUES(?,?,?)').run(user.id,id,digest(task));
    return {projects:projectView(rows,this.completed(id,user))};
  }
}
module.exports=LearningLibrary;
