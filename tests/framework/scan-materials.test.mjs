import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,materialBench,edgeTolerance} from '../../tooling/qa/scan-materials.mjs';
import {side,cells,cellAt,validMask,packMasks,unpackMasks,inspectMaterial,guardMaterial,
  compareMaterial,reviewMaterials,bracketed} from '../../packages/scene-capture/SurfaceMaterials.mjs';
import {trackPhotos,closeLoops} from '../../packages/scene-capture/SweepAlignment.mjs';
import {measuredGrid} from '../../packages/scene-capture/DenseDepth.mjs';
import {observedSurface} from '../../packages/scene-capture/PhotoSurface.mjs';
import {fuseSurface} from '../../packages/scene-capture/ScanPanorama.mjs';
import {scanStore,newProject,modelKey,materialKey,ownedKeys} from '../../packages/scene-capture/ScanStore.mjs';
import room from '../../packages/scene-capture/RoomCapture.cjs';
import archive from '../../packages/scene-capture/ScanArchive.cjs';
import {ScanProject} from '../../apps/public-viewer/ScanProject.js';

const blank='0'.repeat(cells);
const frames=(data,manual)=>data.input.map((f,i)=>inspectMaterial(f,manual?data.marks[i]:undefined));

test('independent material controls retain the frame, cut marked virtual layers and keep real depth in both light passes',()=>{
  const result=materialBench();
  assert.equal(result.rows.length,24);
  for(const {reserved,kind,automatic:a,before:b,corrected:c,cameras,hash} of result.rows){
    assert.equal(hash.length,64);
    assert.equal(cameras,4);
    assert.equal(c.max,0);
    assert.equal(c.p90,0);
    if([1,2,6].includes(kind)){
      assert(b.phantom>1000);
      assert.equal(c.phantom,0);
      assert.equal(c.obstructions,0);
      assert.equal(c.missing,0);
      assert(c.edge<=edgeTolerance);
      assert.equal(a.outside,0);
      assert.equal(a.suggested,a.positive);
      if(kind!==6){
        // A perfect planar mirror and a clear opening can be indistinguishable.
        assert.equal(a.omissions,a.positive);
        assert(a.phantom>0);
      }else if(reserved)assert(a.omissions<a.positive*.25);
    }else if(kind===4){
      assert.equal(a.observed,b.observed);
      assert(a.estimated<b.estimated&&a.estimated>0);
      assert(a.missing>0);
    }else{
      assert.equal(a.missing,0);
      assert.equal(a.observed,b.observed);
      assert(a.omissions<a.positive);
    }
  }
});

test('manual masking removes endpoints of native tracks and of revisit proposals',()=>{
  const data=fixture(2);
  const input=Array.from({length:12},(_,i)=>data.input[i%4]);
  const atlas=input.map(f=>inspectMaterial(f,'2'.repeat(cells)));
  const graph=trackPhotos(input,undefined,atlas);
  assert.equal(graph.tracks.length,0);
  assert(closeLoops(input,graph).every(p=>p.reason&&p.links.length===0&&p.checks.length===0));
  const ordinary=trackPhotos(input.slice(0,3));
  assert(ordinary.tracks.length>30);
  const partial=trackPhotos(input.slice(0,3),undefined,frames(data,true));
  for(const list of partial.observations)for(const {x,y,i} of list)
    assert.equal(data.marks[i][cellAt(x/256,y/256)],'0');
});

test('an excluded pane cannot survive in a mesh, a seed, a fused patch or an observed GLB source',()=>{
  const data=fixture(1),atlas=frames(data,true);
  const unedited=structuredClone(data.meshes),input={groups:[data.meshes],registration:[{stations:data.meshes}]};
  const result=reviewMaterials(input,atlas);
  assert.deepEqual(data.meshes,unedited);
  const safe=result.groups[0],fused=fuseSurface(safe,data.meshes);
  assert(fused?.length);
  for(const m of [...safe,...fused,...safe.map(observedSurface)]){
    assert(m.triangles.every(id=>id<m.count));
    for(let i=0;i<m.count;i++){
      assert.equal(data.marks[m.index][cellAt(m.uv[2*i],m.uv[2*i+1])],'0');
      assert(Math.abs(m.positions[3*i+2]+2)<.00001);
    }
  }
  for(const m of safe){
    const depth=measuredGrid(m);
    assert(!depth.some(z=>z&&z<.49));
    assert.equal(guardMaterial(m,atlas,safe),m);
  }
});

test('a moving glint may affect colour without erasing corroborated depth, and copies are not independent sensors',()=>{
  const d=fixture(3,1),atlas=frames(d,false);
  const result=reviewMaterials({groups:[d.meshes]},atlas);
  assert.deepEqual(result.groups[0],d.meshes);
  const p=atlas[0],glint=p.kind.indexOf(3);
  assert(glint>=0&&p.variation[glint]>55&&p.base[glint]<p.tone[glint]);
  assert(p.support[glint]>=2&&!p.blocked[glint]);
  const source={...d.meshes[0],rgb:new Uint8Array(d.meshes[0].count*3).fill(255)};
  const shaded=guardMaterial(source,atlas,d.meshes);
  assert(shaded.highlights>0&&shaded.rgb.some(v=>v<255));
  assert(source.rgb.every(v=>v===255));
  assert.strictEqual(shaded.positions,source.positions);
  assert(p.peers.some(a=>Math.abs(1-a.gain)>.1));
  const data=frames(d,false);
  compareMaterial(d.meshes[0],d.meshes.map(s=>({...s,transform:d.meshes[0].transform})),data);
  assert.equal(data[0].peers.length,0);
  assert(!data[0].kind.includes(3));
});

test('a flat infill needs bracketing on both axes and may never bridge an unsupported outlet or step',()=>{
  const grid=new Float32Array(81).fill(.5),measured=new Float32Array(81);
  const m={width:48,height:48,cols:9,rows:9,spacing:4,grid};
  const page={blocked:new Uint8Array(cells),kind:new Uint8Array(cells).fill(4)};
  for(const i of [38,42,22,58])measured[i]=.5;
  assert(bracketed(m,measured,40,page));
  measured[42]=0;assert(!bracketed(m,measured,40,page));
  measured[42]=.53;assert(!bracketed(m,measured,40,page));
  measured[42]=.5;
  page.blocked[cellAt(16.5/48,20.5/48)]=1;
  assert(!bracketed(m,measured,40,page));
  const d=fixture(4),out=reviewMaterials({groups:[d.meshes]},frames(d,false));
  for(const m of out.groups[0]){
    assert.deepEqual(measuredGrid(m),measuredGrid(d.meshes[m.index]));
    assert(observedSurface(m).count<=m.measured);
  }
});

test('sparse editor masks are bound to photo IDs, not the current preview order, with bounded ZIP inputs',()=>{
  const a='2'+blank.slice(1),b=blank.slice(1)+'8';
  const record=packMasks(['one','two','three'],{one:a,two:blank,three:b,orphan:b});
  assert.deepEqual(unpackMasks(['a','b','c'],record),{a,c:b});
  assert.equal(packMasks(['x'],{}),undefined);
  assert(validMask(b)&&!validMask(b+'0')&&!validMask('9'+blank.slice(1)));
  for(const bad of [{...record,version:4},{...record,side:64},{...record,views:[[0,a],[0,b]]},
    {...record,views:[[-1,a]]},{...record,views:[[3,a]]},{...record,views:[[1,b+'Z']]}])
    assert.throws(()=>unpackMasks(['x','y','z'],bad),/índice de materiales/);
});

test('a long sweep reopens on its original working cameras, including marked frames outside the default selection',()=>{
  const all=Array.from({length:400},(_,i)=>'photo-'+i);
  const initial=room.restoreSelection(all.length);
  assert(!initial.includes(1));
  const keys=[0,1,...initial.slice(2)],working=keys.map(i=>all[i]);
  const record=packMasks(all,{'photo-1':'2'.repeat(cells)},working);
  assert.deepEqual(room.restoreSelection(all.length,null,record),keys);
  assert.equal(unpackMasks(all,record)[working[1]],'2'.repeat(cells));
  for(const working of [[],[1,1],[2,1],[2.1],[-1],[400],Array.from({length:161},(_,i)=>i)])
    assert.throws(()=>room.restoreSelection(400,null,{working}),/selección/);
});

test('material replacement is atomic, survives ZIP and reopening, restores the exact previous model and invalidates with its source',async t=>{
  const c=new AbortController();t.after(()=>c.abort());
  const session=new ScanProject(c.signal),p=newProject('Control'),route=p.routes[0];
  session.store=await scanStore();session.projects=[p];session.process=()=>{};
  route.shots=['first','second','third'];
  const mask='2'+blank.slice(1),base={accepted:3,registration:[{stations:[{index:0},{index:1},{index:2}]}],revision:'old'};
  const put=route.shots.map(id=>[id,{file:new File([id],id+'.jpg',{type:'image/jpeg'})}]);
  await session.store.save(p,[[modelKey(route),base],...put]);await session.load(p);
  const edited={...base,revision:'new'},edit={before:session.model,masks:{second:mask}};
  await assert.rejects(session.commitMaterials(edit,edited,AbortSignal.abort()),{name:'AbortError'});
  await assert.rejects(session.commitMaterials(edit,{accepted:0},c.signal),/versión anterior/);
  await assert.rejects(session.commitMaterials(edit,{...edited,registration:[{stations:[{index:1},{index:2},{index:3}]}]},c.signal),/versión anterior/);
  assert.equal(session.model.revision,'old');
  await session.commitMaterials(edit,edited,c.signal);
  await session.load((await session.store.list())[0]);
  assert.equal(session.model.revision,'new');
  assert.equal(session.route.masks.second,mask);
  assert(ownedKeys(session.project).includes(materialKey(route)));
  const file=await session.archive(false,()=>{});
  const [copy]=await archive.readRoutes(file,c.signal);
  assert.deepEqual(unpackMasks(['x','y','z'],copy.materials),{y:mask});
  await assert.rejects(session.restoreMaterials(base,c.signal),/Reabre/);
  await session.restoreMaterials(session.model,c.signal);
  await session.load((await session.store.list())[0]);
  assert.deepEqual(session.model,base);
  assert(!session.route.masks&&!session.route.materialUndo);
  await session.commitMaterials({...edit,before:session.model},edited,c.signal);
  await session.remove(1);
  assert(!session.model&&!session.route.masks.second&&!session.route.materialUndo);
  assert.deepEqual(await session.store.read([materialKey(route)]),[undefined]);
});
