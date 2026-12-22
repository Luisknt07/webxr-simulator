import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ScanProject} from '../../apps/public-viewer/ScanProject.js';
import {newProject,scanStore} from '../../packages/scene-capture/ScanStore.mjs';
import {windows} from '../../packages/scene-capture/ScanRoutes.mjs';
import {anchorDirection,depthReferences,goalCue,linkState,repairHint,sectorPlan,usefulChange,zoneEvidence} from '../../packages/scene-capture/CaptureGuide.mjs';
import {directions} from '../../packages/scene-capture/ScanCoverage.mjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import native from '../../packages/scene-capture/NativePhoto.cjs';

const sample=(delta=0,offset=0)=>({detail:14,pixels:Uint8Array.from({length:10240},(_,k)=>60+offset+((k+delta)%31)*4)});
const mesh=()=>({observed:new Uint8Array(96).fill(1),tiles:new Uint16Array([6,8,6,9]),
  triangles:new Uint16Array([0,1,2]),confirmed:20});
test('each zone separates visits, duplicates, exposure, new content and triangulation',()=>{
  const a=sample(),b=sample(0,30),c=sample(11);
  assert.equal(usefulChange(a.pixels,b.pixels),false);
  assert.equal(usefulChange(a.pixels,Uint8Array.from(a.pixels,v=>Math.round(.62*v)+24)),false);
  assert(usefulChange(a.pixels,c.pixels));
  const log=['a','b','c','d','e'].map(id=>({id,aim:[id==='d'?2:1,12]}));
  const assets=new Map([['a',a],['b',b],['c',{...c,quality:{dark:.8}}],['d',c]]);
  const inspect=(ids=[],zone=1)=>zoneEvidence(log,zone,assets,new Set(ids)).state;
  assert.equal(inspect(['a'])[12],1);
  assert.equal(inspect(['a'],3)[12],0);
  assets.set('c',c);
  assert.equal(inspect(['d'])[12],2);
  assert.equal(inspect(['d'],2)[12],1);
  assert.equal(inspect(['a'])[12],3);
  assets.delete('a');assets.delete('b');
  assert.equal(inspect(['c'])[12],1);
});
test('only the central measured view gets geometric credit, with both workers and registered models',()=>{
  const shots=['a','b','c','d','e','f'];
  const m=mesh();
  const data=[m,{...m,tiles:[10,0,0,5]},{...m,confirmed:3},{...m,visualOnly:true}];
  const assets=new Map(windows(shots).map((k,i)=>[k,data[i]]));
  assert.deepEqual([...depthReferences(shots,assets)],['b']);
  const model={registration:[{}],groups:[[{...m,index:3,refs:[0,3,5]},{...m,index:4,refs:[4,4,5]}]]};
  assert.deepEqual([...depthReferences(shots,assets,model)],['d']);
});
test('the guide wraps, changes height, checks rear and does not ask for a third object orbit',()=>{
  const state=new Uint8Array(36);
  assert.equal(sectorPlan(state,12).target,12);
  state[12]=1;
  assert.match(sectorPlan(state,12).advice,/lateral/);
  state.fill(3,12,24);state[23]=0;
  assert.equal(sectorPlan(state,12).target,23);
  assert.match(sectorPlan(state,12).advice,/←/);
  state[23]=3;
  assert.match(sectorPlan(state,12).advice,/↑/);
  state.fill(3,0,12);
  assert.equal(sectorPlan(state,12,'object').target,undefined);
  assert.equal(sectorPlan(state,12,'object').confirmed,24);
  assert.match(sectorPlan(state,12).advice,/↓/);
  state[18]=0;
  assert.equal(sectorPlan(state,12,'object').target,18);
  assert.equal(sectorPlan(state,12,'wall').cells.length,9);
  assert(!sectorPlan(state,12,'wall').cells.includes(18));
});
test('a mid-step target is expressed relative to the camera used for insertion',()=>{
  const a={basis:[[1,0,0],[0,1,0],[0,0,1]]},b={basis:[[0,0,-1],[0,1,0],[1,0,0]]};
  for(const dir of directions)assert.deepEqual(anchorDirection(a,a,dir),dir);
  assert.equal(anchorDirection(b,a,directions[0]).yaw,90);
  assert.equal(anchorDirection(a,b,directions[6]).yaw,0);
  assert.match(repairHint(directions[12]),/atrás/);
  assert.match(repairHint(directions[72]),/arriba/);
  assert.match(repairHint(directions[73]),/abajo/);
});
test('repair instructions adapt to a known heading and never transfer between zones',()=>{
  const goal=directions[6];
  assert.match(goalCue(goal,[1,12],1,13),/60°/);
  assert.match(goalCue(goal,[1,12],1,16),/Izquierda 30°/);
  assert.match(goalCue(goal,[1,12],1,15),/lateral/);
  assert.match(goalCue(goal,[1,12],2,15),/90°/);
  assert.match(goalCue(directions[72],[1,12],1,12),/Sube/);
  assert.match(goalCue(directions[72],[1,12],1,0),/lateral/);
});

test('a failed link stays provisional until joint verification spans the gap',()=>{
  const shots=['a','b','c','d','e','f'];
  const data=[mesh(),{error:'x'},{error:'y'}];
  const assets=new Map(windows(shots).map((k,i)=>[k,data[i]]));
  assert.equal(linkState(shots,assets,4),null);
  assert.deepEqual(linkState(shots,assets,5),{anchor:1,provisional:true});
  assert(linkState(shots,assets,5,{indices:[0,2,4]}).provisional);
  assert.equal(linkState(shots,assets,5,{indices:[1,2,4]}).provisional,false);
  assert.deepEqual(linkState(shots,assets,6),{anchor:1,provisional:true});
  const model={registration:[{stations:[{index:1},{index:5}]}]};
  assert.equal(linkState(shots,assets,6,null,model).provisional,false);
});
test('useful sectors can lower latency without bypassing the exposure or queue checks',()=>{
  const plain={ready:true,overlap:.98},preferred={...plain,priority:true};
  assert(scanner.captureDelay(preferred)<scanner.captureDelay(plain));
  assert(scanner.captureDelay(preferred,8)>scanner.captureDelay(preferred));
  assert.equal(scanner.captureDelay({...preferred,ready:false}),Infinity);
});

async function draft(t){
  const controller=new AbortController();t.after(()=>controller.abort());
  const s=new ScanProject(controller.signal);
  s.store=await scanStore();s.projects=[];s.process=()=>{};
  await s.load(newProject('Ensayo'));
  s.shot=(n,extra={})=>s.append(new File([String(n)],'view.jpg',{type:'image/jpeg'}),
    {small:{width:320,height:240},width:320,height:240,thumb:'',...extra},
    sample(n*8),false,null,null,[1,12+n%12]);
  for(let i=0;i<5;i++)assert(await s.shot(i));
  return s;
}
test('a repair persists by ID across reload, independent routes, insertion, quota failure and deletion',async t=>{
  const s=await draft(t),id=s.route.id,original=s.shots.slice();
  await s.setGoal(1,directions[12],{missing:100,pixels:100});
  assert.equal(s.cursor,2);
  assert(await s.shot(8));
  const view=s.goal.tail;
  assert.deepEqual(s.originals,[original[0],original[1],view,...original.slice(2)]);
  await s.changeRoute(null,'Otra ruta');
  assert.equal(s.goal,undefined);assert.equal(s.cursor,null);
  await s.changeRoute(id);
  assert.equal(s.cursor,3);assert.equal(s.goal.anchor,original[1]);
  assert.equal(s.goal.yaw,180);
  const {save}=s.store;
  s.store.save=async()=>{throw new DOMException('sin espacio','QuotaExceededError');};
  await assert.rejects(s.shot(9),{name:'QuotaExceededError'});
  s.store.save=save;
  assert.equal(s.total,6);assert.equal(s.goal.tail,view);assert.equal(s.cursor,3);
  await s.remove(2);assert.equal(s.cursor,2);assert.deepEqual(s.shots,original);
  await s.clearGoal();
  assert.equal(s.route.lastGoal.baseline.missing,100);
  assert.equal(s.cursor,null);
  await s.setGoal(1,directions[6]);
  await s.remove(1);
  assert.equal(s.goal,undefined);assert.equal(s.cursor,null);assert.equal(s.route.lastGoal,undefined);
  await s.update((p,r)=>{r.complete=true;});
  await assert.rejects(s.setGoal(0,directions[0]),/Reabre/);
});
test('zoom and lens discontinuities preserve all previously accepted originals',async t=>{
  const s=await draft(t);
  assert(await s.shot(8,{zoom:1,focal35:24}));
  await assert.rejects(s.shot(9,{zoom:2}),/zoom/);
  await assert.rejects(s.shot(9,{focal35:48}),/lente/);
  assert.equal(s.total,6);
  assert(await s.shot(9,{focal35:25}));
});
test('native photo inspection reads bounded focal tags independently of rotated dimensions',async()=>{
  const bytes=new Uint8Array(128),v=new DataView(bytes.buffer);
  bytes.set([255,216,255,225,0,108,69,120,105,102,0,0]);
  const t=12;
  const w=(i,x)=>v.setUint16(t+i,x,true),d=(i,x)=>v.setUint32(t+i,x,true);
  const tag=(i,n,type,value)=>{w(i,n);w(i+2,type);d(i+4,1);d(i+8,value);};
  w(0,0x4949);w(2,42);d(4,8);w(8,2);tag(10,274,3,6);tag(22,0x8769,4,38);
  w(38,3);tag(40,0xa405,3,24);tag(52,0x920a,5,80);tag(64,0xa404,5,88);
  d(80,43);d(84,10);d(88,2);d(92,1);
  bytes.set([255,192,0,8,8,1,224,2,128,3],112);
  const info=await native.photoInfo(new Blob([bytes]));
  assert.deepEqual([info.width,info.height,info.focal35,info.focalMm,info.zoom],[480,640,24,4.3,2]);
  d(60,0xfffffff0);d(92,0);
  const bad=native.inspect(bytes);
  assert.equal(bad.focalMm,undefined);assert.equal(bad.zoom,undefined);assert.equal(bad.rotate,6);
});
