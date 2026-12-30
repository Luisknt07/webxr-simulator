import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import LearningLibrary from '../../apps/api/server/learning-library.cjs';
import {lobbyFor} from '../../modules/lobbies.js';
import {moduleLibrary} from '../../apps/public-viewer/ModuleLibrary.mjs';
import {canVisit} from '../../apps/public-viewer/ProjectPolicy.mjs';
import {materialize,lockReason} from '../../packages/project-model/shared/library-rules.mjs';

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE studio_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE studio_users(id TEXT PRIMARY KEY);
    INSERT INTO studio_users VALUES('one'),('two');`);
  const service={db,modules:{
    enabled:id=>id==='sector.arts',
    publicList:()=>[{lobby:'artes'}]
  }};
  const api=new LearningLibrary(service);
  const data=api.editor('artes');
  const [project]=data.projects;
  const one={id:'one'},two={id:'two'};
  const view=user=>api.views(user).artes;
  const save=()=>api.save('artes',data);
  return {api,data,project,one,two,view,save,service};
}

test('the editor keeps assignments unique, scoped and revision checked',t=>{
  const {api,project,data,save,view,service}=fixture(t);
  assert.throws(()=>api.editor('industria'),/disponible/);
  assert.equal(view(),undefined);
  const extra=structuredClone(project);
  data.projects.push(extra);
  assert.throws(save,/Identificador/);
  extra.id='p-prueba';
  assert.throws(save,/único/);
  extra.title='Otro taller';
  extra.levels.push({...extra.levels[0],id:'plaza'});
  assert.throws(save,/ajeno/);
  extra.levels.pop();
  extra.levels=[extra.levels[3],extra.levels[0]];
  project.hidden=true;
  save();
  assert.throws(save,/cambió/);
  const rows=new LearningLibrary(service).views().artes;
  assert.deepEqual(rows.map(r=>r.title),['Otro taller']);
  assert.deepEqual(rows[0].levels.map(l=>l.id),['lobby','paisaje']);
  api.save('artes',{revision:api.editor('artes').revision,projects:[]});
  assert.deepEqual(view(),[]);
  assert.equal(api.editor('artes').inventory.length,5);
});

test('lobby access differs from access inside the room and hidden levels never become portals',t=>{
  const {project,save,view}=fixture(t);
  project.mode='lobby';
  project.levels[0].hidden=true;
  assert.throws(save,/lobby visible/);
  project.levels[0].hidden=false;
  project.levels[2].hidden=true;
  save();
  const [row]=materialize(moduleLibrary(lobbyFor('artes'),{}),view());
  assert.equal(row.levels.length,4);
  assert.equal(lockReason(row,row.levels[0]),'');
  assert.match(lockReason(row,row.levels[1]),/lobby/);
  assert(canVisit(row,'retrato'));
  assert(!canVisit(row,'angel'));
  assert(canVisit(row,'web'));
});

test('mission awards persist once per account, project and challenge, and answers stay private',t=>{
  const {api,project,data,one,two,view,save}=fixture(t);
  project.mode='missions';
  const [,portrait,angel]=project.levels;
  Object.assign(portrait,{task:'Código de pintura',answer:'pincel',points:15});
  Object.assign(angel,{task:'Código de escultura',answer:'piedra',min:16,points:20});
  assert.throws(save,/alcanzar/);
  angel.min=15;
  data.projects.push({...structuredClone(project),id:'second',title:'Segunda clase'});
  save();
  const attempt=(level,answer)=>api.solve(one,{module:'artes',project:'atelier',level,answer,xp:5000});
  assert(!JSON.stringify(view(one)).includes('pincel'));
  assert.throws(()=>attempt('angel','piedra'),/experiencia/);
  assert.throws(()=>attempt('retrato','incorrecta'),/incorrecta/);
  assert.equal(attempt('retrato',' PINCEL ').projects[0].xp,15);
  assert.equal(attempt('retrato','pincel').projects[0].xp,15);
  assert.equal(attempt('angel','piedra').projects[0].xp,35);
  assert.equal(view(one)[1].xp,0);
  assert.equal(view(two)[0].xp,0);
  assert.equal(view(null)[0].xp,0);
  assert(!canVisit(view(two)[0],'angel'));
  assert(canVisit(view(one)[0],'angel'));
  data.revision=api.editor('artes').revision;
  angel.answer='mármol';
  save();
  assert.equal(view(one)[0].xp,15);
  assert(!canVisit(view(one)[0],'angel'));
});

test('a saved standalone warehouse moves into operations and honors the lobby and mission gates',t=>{
  const {api,service,one,two}=fixture(t);
  service.modules.enabled=id=>id==='sector.logistics-industrial';
  service.modules.publicList=()=>[{lobby:'industria'}];
  const data=api.editor('industria');
  const [operations]=data.projects;
  const warehouse=operations.levels.pop();
  assert.equal(warehouse.id,'vr-robot-dispatch');
  operations.mode='lobby';
  const old={id:warehouse.id,title:'Bodega',mode:'open',hidden:false,levels:[warehouse]};
  service.db.prepare('INSERT INTO studio_settings VALUES(?,?)').run('project-library:industria',
    JSON.stringify({revision:'previous',projects:[operations,old]}));
  const source=moduleLibrary(lobbyFor('industria'),{});
  const rows=user=>materialize(source,api.views(user).industria);
  const [entry]=rows(one);
  assert.equal(rows(one).length,1);
  assert.equal(entry.levels[1].title,'Bodega Industrial');
  assert.ok(lockReason(entry,entry.levels[1]));
  assert.equal(canVisit(entry,'bodega'),true);
  const upgraded=api.editor('industria');
  assert.equal(upgraded.revision,'previous');
  const [project]=upgraded.projects;
  project.mode='missions';
  Object.assign(project.levels[1],{task:'Verifica el código',answer:'42'});
  api.save('industria',upgraded);
  assert.equal(canVisit(rows(one)[0],'bodega'),false);
  api.solve(one,{module:'industria',project:project.id,level:warehouse.id,answer:'42'});
  assert.equal(canVisit(rows(one)[0],'bodega'),true);
  assert.equal(canVisit(rows(two)[0],'bodega'),false);
});
