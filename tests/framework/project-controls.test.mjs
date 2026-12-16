import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import * as THREE from 'three';
import SceneDocument from '../../packages/project-model/src/SceneDocument.js';
import apiModule from '../../apps/api/server/api.js';
import validation from '../../apps/api/server/validation.js';

const makeScene = () => {
  const doc=new SceneDocument({scene:new THREE.Scene()});
  const root=new THREE.Group();root.add(new THREE.Group());
  doc.registerRoom('hall',root);
  return {doc,native:root.children[0]};
};

test('editor locks survive validation, save, load and history and reject changes from a group transform',async()=>{
  const {doc,native}=makeScene();
  const item=doc.addPrimitive('hall','box'),id=item.userData.editorId;
  doc.setProperty(item,'visible',false);
  doc.setLocked(item,true);
  assert.throws(()=>doc.remove(item),/Desbloquea/);
  assert.throws(()=>doc.setTransform(item,{position:[1,2,3]}),/Desbloquea/);
  assert.throws(()=>doc.setProperty(item,'visible',true),/Desbloquea/);
  doc.begin();item.position.x+=10;
  assert.throws(()=>doc.commit(),/bloqueado/);
  assert.equal(item.position.x,0);
  doc.undo();assert(!doc.isLocked(item));
  doc.redo();assert(doc.isLocked(item));
  doc.setLocked(native,true);
  const serialized=await doc.serialize();
  const checked=validation.validateDocument(serialized,record=>record);
  assert.throws(()=>validation.validateDocument({...serialized,rooms:{hall:{overrides:[],additions:[{...serialized.rooms.hall.additions[0],locked:'false'}]}}}),/bloqueo/);
  const reopened=makeScene();await reopened.doc.load(checked);
  const saved=reopened.doc.getObject(id);
  assert(reopened.doc.isLocked(saved));assert.equal(saved.visible,false);
  assert(reopened.doc.isLocked(reopened.native));
  reopened.doc.setLocked(saved,false);reopened.doc.setProperty(saved,'visible',true);
  reopened.doc.remove(saved);assert(!reopened.doc.getObject(id));
  reopened.doc.undo();assert(reopened.doc.getObject(id).visible);
});

test('five module projects and an editor project support owner-only hide, recovery, locking and deletion across restarts', {timeout:120000}, async t=>{
  const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'smarttwin-control-test-'));
  let api,server,origin,session;
  async function open(){
    api=apiModule.createApiHandler({dataDir,requireSecureCookies:false,maintenanceIntervalMs:0});
    server=http.createServer(api);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    origin='http://127.0.0.1:'+server.address().port;
  }
  async function close(){
    if(server?.listening)await new Promise(resolve=>server.close(resolve));
    api?.close();api=null;
  }
  t.after(async()=>{
    await close();
    assert.equal(path.dirname(fs.realpathSync(dataDir)),fs.realpathSync(os.tmpdir()));
    assert.match(path.basename(dataDir),/^smarttwin-control-test-/);
    fs.rmSync(dataDir,{recursive:true,force:true,maxRetries:3});
  });
  async function call(route,method='GET',value,cookie=session,status=200){
    const res=await fetch(origin+'/api/'+route,{method,headers:{...(cookie?{cookie}:{}),...(value?{'content-type':'application/json'}:{})},body:value?JSON.stringify(value):undefined});
    const data=await res.json();
    assert.equal(res.status,status,method+' '+route+' '+JSON.stringify(data).slice(0,300));
    return {...data,cookie:res.headers.get('set-cookie')?.split(';')[0]};
  }
  await open();
  const credentials={username:'controls_owner',password:'Temporary-warehouse-test-456'};
  await api.studio.bootstrapOwner({...credentials,invitationOnly:false});
  session=(await call('studio/login','POST',credentials)).cookie;
  const other=(await call('studio/register','POST',{...credentials,username:'other_123'},null,201)).cookie;
  const {templates}=await call('framework/templates');assert.equal(templates.length,5);
  const entries=templates.map(value=>({...value,collection:'framework/projects'}));
  entries.push({name:'Escena de prueba',collection:'projects',document:await makeScene().doc.serialize()});
  for(const entry of entries){
    const {project}=await call(entry.collection,'POST',{document:entry.document,name:entry.name},session,201);
    assert.equal(project.canManage,true);
    entry.url=entry.collection+'/'+project.id;entry.id=project.id;
    const lock={expectedRevision:1,expectedControlVersion:0,hidden:true,locked:true};
    await call(entry.url,'PATCH',lock,other,entry.collection==='projects'?403:404);
    await call(entry.url,'PATCH',{...lock,locked:'false'},session,400);
    const {controls}=await call(entry.url,'PATCH',lock);
    assert.deepEqual(controls,{locked:true,hidden:true,controlVersion:1});
    await call(entry.url,'PATCH',lock,session,409);
    await call(entry.url,'PUT',{expectedRevision:1,name:'Modified',document:entry.document},session,423);
    if(entry.document.entities?.length)await call(entry.url+'/entities','PATCH',{entityId:entry.document.entities[0].id,action:'remove',expectedRevision:1,expectedControlVersion:1},session,423);
    await call(entry.url,'DELETE',{expectedRevision:1},session,423);
    if(entry.document.worldId==='world.agricultura'||entry.document.modules?.some(row=>row.id==='sector.agriculture')){
      await call(entry.url+'/commands','POST',{command:'logistics.storage:transaction',payload:{},expectedRevision:1},session,423);
      await call(entry.url+'/commands','POST',{command:'logistics.storage:snapshot',payload:null});
    }
  }
  await close();await open();
  for(const entry of entries){
    assert(!(await call(entry.collection)).projects.some(p=>p.id===entry.id));
    const row=(await call(entry.collection+'?includeHidden=1')).projects.find(p=>p.id===entry.id);
    assert(row?.hidden&&row.locked&&!row.access.canEdit);
    await call(entry.url,'PATCH',{expectedRevision:1,expectedControlVersion:1,hidden:false,locked:false});
    assert((await call(entry.collection)).projects.some(p=>p.id===entry.id&&p.access.canEdit));
    await call(entry.url,'DELETE',{expectedRevision:1,expectedControlVersion:1},session,409);
    let revision=1;
    if(entry.document.entities?.length){
      const entityId=entry.document.entities[0].id;
      const change=async(action,status=200,as=session)=>{
        const result=await call(entry.url+'/entities','PATCH',{entityId,action,expectedRevision:revision,expectedControlVersion:2},as,status);
        if(status===200)assert.equal(result.project.revision,++revision);
        return result.project?.document.entities[0];
      };
      await change('remove',404,other);
      assert.equal((await change('hide')).visible,false);
      assert.equal((await change('lock')).locked,true);
      await change('remove',423);await change('show',423);
      await call(entry.url,'PUT',{expectedRevision:revision,name:'Modified',document:entry.document},session,423);
      assert.equal((await change('unlock')).visible,false);
      assert.deepEqual((await change('show')).components,entry.document.entities[0].components);
      await change('remove');
      assert.equal((await call(entry.url)).project.document.entities.length,entry.document.entities.length-1);
    }
    await call(entry.url,'DELETE',{expectedRevision:revision,expectedControlVersion:2});
    await call(entry.url,'GET',null,session,404);
  }
  assert.equal((await call('framework/templates')).templates.length,5);
});
