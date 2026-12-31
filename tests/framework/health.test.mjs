import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {composeSelection} from '../../packages/core/index.js';
import {discoverLocalModules} from '../../tooling/modules/discover.mjs';
import {runSectorExample} from '../../apps/sector-demo/index.mjs';
import {moduleLibrary} from '../../apps/public-viewer/ModuleLibrary.mjs';
import profile from '../../modules/salud/lobby.js';
import {organs,groupOf,practice} from '../../modules/salud/functions/anatomia/catalog.js';
import published from '../../modules/salud/public-assets.cjs';

const bytes=path=>readFileSync(new URL('../../'+path,import.meta.url));
const credits=JSON.parse(bytes('modules/salud/assets/credits.json'));

test('Salud expone un único proyecto, tres estaciones y la misma anatomía que la función portable',async()=>{
  const projects=moduleLibrary(profile,{});
  assert.deepEqual(projects.map(p=>p.id),['clinical']);
  assert.deepEqual(projects[0].levels.map(l=>l.id),['lobby',...profile.activities.map(a=>a.id)]);
  for(const l of projects[0].levels.slice(1))assert.ok(published.includes(l.src));
  const {result}=await runSectorExample('salud');
  assert.deepEqual(result.map(o=>o.id),organs.map(o=>o.id));
  assert.equal(result.flatMap(o=>o.structures).length,79);
  assert.equal(credits.length,11);
  assert.equal(organs.length,credits.length);
});

test('La función portable evalúa cada caso y rechaza respuestas fuera de rango o con el atlas desactivado',async()=>{
  const {catalog}=discoverLocalModules();
  const host=await composeSelection({catalog,worldId:'world.health-test',selections:[{moduleId:'sector.health',functions:['health.anatomy']}]});
  try{
    const check=(track,index,answer)=>host.dispatch('health.anatomy:assess',{track,index,answer});
    for(const [track,exercise] of Object.entries(practice)){
      for(const [i,step] of exercise.steps.entries()){
        assert.deepEqual(await check(track,i,step[3]),{correct:true,explanation:step[4]});
        assert.equal((await check(track,i,(step[3]+1)%3)).correct,false);
      }
    }
    await assert.rejects(async()=>check('cirugia',0,3));
    await assert.rejects(async()=>check('desconocido',0,1));
    await host.dispatch('health.anatomy:configure',{label:'Atlas',enabled:false});
    assert.deepEqual(await host.dispatch('health.anatomy:catalog'),[]);
    await assert.rejects(async()=>check('cirugia',0,0));
  }finally{await host.dispose();}
});

test('Cada ejercicio emplea un modelo disponible y respuestas con explicación',()=>{
  for(const [key,count] of [['cirugia',3],['enfermeria',4]]){
    const {organ,steps,source,target}=practice[key];
    assert.ok(source&&organs.find(o=>o.id===organ)?.parts.some(([s])=>s===target));
    assert.equal(steps.length,count);
    for(const [step,question,answers,index,why] of steps){
      assert.equal(new Set(answers).size,3);
      assert.ok(step&&question&&answers[index]&&why);
    }
  }
});

for(const organ of organs)test('GLB autónomo, con atribución, escala y grupos completos · '+organ.title,()=>{
  const path='modules/salud/assets/'+organ.id+'.glb';
  const data=bytes(path),meta=credits.find(c=>c.id===organ.id);
  assert.ok(published.includes(path));
  assert.equal(meta.license,'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(data.readUInt32LE(0),0x46546c67);
  assert.equal(data.readUInt32LE(4),2);
  assert.equal(data.readUInt32LE(8),data.length);
  assert.ok(data.length<=2_000_000);
  const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
  for(const text of [meta.license,meta.credit,meta.source.replace(/\/$/,'')])assert.ok(doc.asset.copyright.includes(text));
  assert.equal(doc.buffers.length,1);
  assert.ok(!doc.buffers[0].uri&&!doc.images);
  assert.equal(doc.meshes.length,meta.meshes);
  const seen=new Set();
  let triangles=0;
  for(const node of doc.nodes){
    // Batching uses the original shared coordinate frame.
    assert.ok(!node.matrix&&!node.translation&&!node.rotation&&!node.scale);
    if(node.mesh==null)continue;
    const group=groupOf(organ,node.name);
    assert.ok(group>=0,node.name);
    seen.add(group);
    for(const p of doc.meshes[node.mesh].primitives){
      const pos=doc.accessors[p.attributes.POSITION],idx=doc.accessors[p.indices];
      assert.ok(idx.count>=3&&idx.count%3===0&&pos.count>=3);
      assert.ok(pos.max.some((max,i)=>max>pos.min[i]));
      triangles+=idx.count/3;
    }
  }
  assert.equal(triangles,meta.triangles);
  assert.equal(seen.size,organ.parts.length);
});

test('El cuerpo conserva 132 estructuras registradas de cinco sistemas y licencia redistribuible',()=>{
  const path='modules/salud/assets/body.glb';
  const data=bytes(path);
  assert.equal(data.readUInt32LE(0),0x46546c67);
  assert.equal(data.readUInt32LE(8),data.length);
  const doc=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)));
  assert.ok(published.includes(path)&&published.includes('modules/salud/assets/body-source.md'));
  assert.match(doc.asset.copyright,/BodyParts3D.*HuBMAP.*CC BY 4.0/);
  assert.equal(doc.meshes.length,132);
  assert.equal(doc.buffers.length,1);
  assert.ok(!doc.buffers[0].uri&&!doc.extensionsRequired);
  const layers=doc.scenes[0].nodes.map(i=>doc.nodes[i]);
  assert.deepEqual(layers.map(l=>[l.name,l.children.length]),[
    ['skeleton',28],['muscles',41],['organs',39],['vessels',22],['nerves',2]
  ]);
  const ids=layers.flatMap(l=>l.children.map(i=>doc.nodes[i].mesh));
  assert.equal(new Set(ids).size,132);
  const positions=doc.meshes.map(m=>doc.accessors[m.primitives[0].attributes.POSITION]);
  const height=Math.max(...positions.map(p=>p.max[1]))-Math.min(...positions.map(p=>p.min[1]));
  assert.ok(height>1.5&&height<1.9);
  const triangles=doc.meshes.reduce((sum,m)=>sum+doc.accessors[m.primitives[0].indices].count/3,0);
  assert.ok(triangles>300000&&triangles<400000);
});
