import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {lobbies,lobbyFor,stationSlots,projectSlots,portalLayout} from '../../modules/lobbies.js';
import {moduleLibrary} from '../../apps/public-viewer/ModuleLibrary.mjs';
const require=createRequire(import.meta.url);
const schema=require('../../packages/project-model/shared/studio-document.js');
const catalog=require('../../modules/logistica-industrial/projects/catalog.json');
const studies=require('../../modules/logistica-industrial/projects/public-studies.cjs').map(id=>({id,name:id}));

test('every module starts with its lobby, and workshop tools are never projects',()=>{
  for(const profile of lobbies){
    const rows=moduleLibrary(profile,{},studies);
    assert.equal(rows[0].levels[0].id,'lobby');
    for(const row of rows)assert(row.levels.filter(l=>l.id==='lobby').length<=1);
    assert(!rows.some(p=>['board','web','medicion','scanner','angel','galeria'].includes(p.id)));
    if(!['artes','industria','turismo'].includes(profile.id))assert.equal(rows.length,1);
  }
});

test('the public edition keeps every industrial destination exactly once and groups the three authoring archives',()=>{
  const rows=moduleLibrary(lobbyFor('industria'),{},studies);
  assert.deepEqual(rows.slice(0,2).map(item=>item.id),['operations','game']);
  assert.deepEqual(rows.flatMap(row=>row.levels.map(level=>level.id)).filter(id=>!['game','lobby'].includes(id)).sort(),catalog.scenes.slice().sort());
  assert.deepEqual(catalog.examples.map(id=>rows.find(row=>row.id===id).levels.length),[9,4,2]);
  const reduced=moduleLibrary(lobbyFor('industria'),{user:{},scenes:[{...studies[0],moduleId:catalog.sector}]},studies);
  assert.deepEqual(reduced.slice(2).flatMap(row=>row.levels||[]).map(row=>row.id),[studies[0].id]);
});

test('El Ángel is a single playable level inside Taller, including in Studio',()=>{
  const art=lobbyFor('artes');
  const scenes=['original-photogrammetry','original-sound'].map(id=>({id,title:id,moduleId:art.sector}));
  const items=moduleLibrary(art,{user:{},scenes:[...scenes,{id:'lab-merge',moduleId:catalog.sector}]});
  assert.deepEqual(items.flatMap(item=>item.levels||[]).map(l=>l.id),['lobby','retrato','angel','paisaje','mural']);
  assert.equal(items.length,1);
  assert.equal(items.find(row=>row.id==='atelier').levels[2].activity.room,'photogrammetry');
});

test('portal destinations are references to other visible projects in the same module, never arbitrary URLs',()=>{
  const art=lobbyFor('artes'),slots=stationSlots(art),target={id:'target',moduleId:art.sector,name:'Pintura'};
  const data={version:1,lobby:'artes',lobbyLinks:['target',null,null]};
  const links=schema.normalize(data).lobbyLinks;
  assert.deepEqual(links,data.lobbyLinks);
  const assigned=projectSlots(slots,links,[target],art.sector,'origin');
  assert.equal(assigned[0].title,target.name);
  assert.equal(assigned[0].projectId,'target');
  assert.equal(assigned[1],slots[1]);
  assert.equal(slots[0].id,'retrato');
  for(const patch of [{hidden:true},{moduleId:catalog.sector},{catalogOriginal:true}]){
    assert.equal(projectSlots(slots,links,[{...target,...patch}],art.sector,'origin')[0].projectId,undefined);
  }
  assert.equal(projectSlots(slots,links,[target],art.sector,'target')[0],slots[0]);
  for(const invalid of [['../foo',null,null],['https://example.org',null,null],[{},null,null],['x']]){
    assert.throws(()=>schema.normalize({...data,lobbyLinks:invalid}));
  }
  assert.throws(()=>schema.normalize({version:1,lobbyLinks:links}));
  assert.equal(schema.normalize({...data,lobbyLinks:[null,null,null]}).lobbyLinks,undefined);
});

import {upgradeCatalogue} from '../../packages/project-model/shared/library-rules.mjs';

test('blue doors never clone bubbles or target a local instrument',()=>{
  for(const profile of lobbies){
    const {doors,bubbles}=portalLayout(stationSlots(profile));
    const keys=rows=>rows.filter(Boolean).map(item=>item.id);
    assert.deepEqual(keys(doors),profile.id==='industria'?['bodega']:profile.id==='artes'?['angel']:[]);
    assert.deepEqual(keys(bubbles),profile.id==='artes'?['retrato','paisaje']:profile.id==='turismo'?profile.stations:[]);
  }
  const slots=stationSlots(lobbyFor('industria'));
  const {doors}=portalLayout(slots,[{scene:'vr-robot-dispatch'},{scene:'study'}]);
  assert.deepEqual(doors.map(row=>row?.scene),['vr-robot-dispatch','study',undefined]);
});

test('upgrading a saved industrial catalogue preserves hidden levels and mission rules',()=>{
  const level={id:'vr-robot-dispatch',min:20,task:'inspección'};
  const data={projects:[{id:'operations',levels:[{id:'lobby'}]},{id:level.id,hidden:true,levels:[level]}]};
  for(let pass=0;pass<2;pass++){
    upgradeCatalogue('industria',data);
    assert.deepEqual(data.projects,[{id:'operations',levels:[{id:'lobby'},{...level,hidden:true}]}]);
  }
});
