import test from 'node:test';
import assert from 'node:assert/strict';
import {runSectorExample} from '../../apps/sector-demo/index.mjs';
import {sectorModules} from '../../modules/catalog.js';
import {stationSlots,destinations,lobbies,lobbyFor,hallId} from '../../modules/lobbies.js';
import {createWelcomeNavigation} from '../../apps/public-viewer/WelcomeNavigation.mjs';
import {PUBLIC_SCENE_IDS} from '../../apps/public-viewer/GalleryData.mjs';
import {openArtActivity} from '../../packages/tools/collaboration/src/WorkshopActivity.js';

test('the portable Arts project and the public room use the same exercises',async()=>{
  const run=await runSectorExample('artes');
  assert.deepEqual(run.result,lobbyFor('artes').activities);
  assert.deepEqual(run.status.modules.map(m=>m.id),['sector.arts']);
  assert.deepEqual(run.status.functions.map(f=>f.id),['arts.atelier']);
});

test('each lobby maps to an installed sector and only approved scenes, with shared stations',()=>{
  const ids=new Set();
  for(const profile of lobbies){
    assert.ok(!ids.has(profile.id));ids.add(profile.id);
    assert.ok(sectorModules.some(m=>m.id===profile.sector));
    assert.equal(profile.scene,hallId);
    const entries=destinations(profile);
    assert.equal(entries.length,new Set(entries.map(item=>item.id)).size);
    for(const tool of ['web','board'])assert.equal(entries.filter(item=>item.tool===tool).length,1);
    for(const item of entries)if(item.scene)assert.ok(PUBLIC_SCENE_IDS.includes(item.scene));
  }
  assert.equal(destinations(lobbyFor('turismo')).filter(i=>i.tool==='cloud').length,3);
  assert.equal(lobbyFor('artes',{sketch:false}),undefined);
  assert.equal(lobbyFor('turismo',{tour360:false}),undefined);
  assert.deepEqual(destinations(lobbyFor('industria'),{meter:false,sketch:false}).map(r=>r.tool),['warehouse','web']);
  assert.deepEqual(destinations(lobbyFor('artes'),{sketch:false}),[]);
});

test('module links only load Hello and replace one active renderer on warehouse transfers',async()=>{
  const calls=[],paths=[];
  const nav=createWelcomeNavigation({
    demoIds:PUBLIC_SCENE_IDS,showScreen(){},writeHistory:(hash,mode)=>paths.push([hash,mode]),
    startDemo:async(current,id,p)=>{calls.push([id,p?.id]);return {};},
    stopDemo:async()=>calls.push('stop')
  });
  assert.equal(await nav.openDemo(hallId,'../example'),false);
  assert.equal(await nav.openDemo('vr-robot-dispatch','artes'),false);
  assert.deepEqual(calls,[]);
  assert.ok(await nav.initial('#demostracion/artes'));
  assert.equal(await nav.openDemo(hallId),false);
  assert.equal(await nav.changeDemo('unknown'),false);
  assert.ok(await nav.changeDemo('vr-robot-dispatch'));
  assert.ok(await nav.changeDemo(hallId,'industria'));
  assert.deepEqual(calls,['stop',[hallId,'artes'],'stop',['vr-robot-dispatch',undefined],'stop',[hallId,'industria']]);
  assert.deepEqual(paths,[['#demostracion/artes','push'],['#demostracion/vr-robot-dispatch','replace'],['#demostracion/industria','replace']]);
  await nav.dispose();
});

function fixture(){
  const w={ctx:{vrMode:false},editable:true,sketchEnabled:true,items:[],syncContext(){},
    art:{create(format,label){w.items.push({canvasFormat:format,label,id:'first'});},
      focus(id){w.focus=id;},openStudy(){w.items.push({canvasFormat:'landscape',label:'El lago al atardecer',id:'study'});}},
    setMode(mode){w.mode=mode;},setBrush(brush){w.brush=brush;},setSurfaceMode(value){w.surface=value;},
    xrTools:{open(page){w.menu=page;}}};
  return w;
}
test('portrait and landscape resume their existing canvases and the Angel binds paint to the mesh in XR',async()=>{
  const w=fixture(),[portrait,angel,study]=lobbyFor('artes').activities;
  for(const item of [portrait,study,portrait,study])await openArtActivity(w,item);
  assert.equal(w.items.length,2);
  assert.equal(w.focus,'study');
  w.ctx.vrMode=true;
  await openArtActivity(w,angel);
  assert.deepEqual([w.menu,w.mode,w.surface,w.brush],['sketch','pen3d',true,'oil']);
});
test('a disabled workshop, observer or cancelled visit cannot create a board',async()=>{
  const w=fixture(),[portrait]=lobbyFor('artes').activities;
  w.editable=false;await assert.rejects(openArtActivity(w,portrait));
  w.editable=true;w.sketchEnabled=false;await assert.rejects(openArtActivity(w,portrait));
  w.sketchEnabled=true;await openArtActivity(w,portrait,()=>false);
  assert.deepEqual(w.items,[]);
});

test('physical doors and plinths keep their destinations across feature changes',()=>{
  const ids=(profile,options)=>stationSlots(lobbyFor(profile),options).map(item=>item?.id);
  assert.deepEqual(ids('artes'),['retrato','angel','paisaje']);
  assert.deepEqual(ids('turismo'),['galeria','plaza','interior']);
  assert.deepEqual(ids('industria'),['bodega','medicion','web']);
  assert.deepEqual(ids('industria',{meter:false}),['bodega',undefined,'web']);
  assert.deepEqual(ids('turismo',{tour360:false}),[undefined,undefined,undefined]);
  for(const item of lobbies){
    assert.ok(item.heading&&item.subtitle);
    assert.ok(item.welcome && item.welcome.length<=140);
    for(const id of [...item.stations,...(item.id==='turismo'?['museum','tower','lake']:['board'])]){
      assert.ok(item.guide[id] && item.guide[id].length<=155, item.id+' / '+id);
    }
    assert.ok(ids(item.id).every(Boolean));
  }
});
