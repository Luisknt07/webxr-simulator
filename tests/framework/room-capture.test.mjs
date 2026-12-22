import test from 'node:test';
import assert from 'node:assert/strict';
import {ScanProject} from '../../apps/public-viewer/ScanProject.js';
import {newProject,ownedKeys,scanStore} from '../../packages/scene-capture/ScanStore.mjs';
import {surroundViews,turnPair,track,bestRun,blendPose,cameraStations,routeLens,supportedView} from '../../packages/scene-capture/SceneWalk.mjs';
import room from '../../packages/scene-capture/RoomCapture.cjs';
import archives from '../../packages/scene-capture/ScanArchive.cjs';

test('Playback travels continuously without moving the original cameras or crossing a cut',()=>{
  const make=(index,x,angle=0)=>({index,features:65,transform:{scale:1,offset:[x,0,0],
    basis:[[Math.cos(angle),0,Math.sin(angle)],[0,1,0],[-Math.sin(angle),0,Math.cos(angle)]]}});
  const stations=[make(0,0),make(1,.12),make(2,.2),make(8,.3),make(9,.45)];
  const {sample,breaks}=track(stations);
  assert.deepEqual([...breaks],[3]);
  assert.equal(stations[1].transform.offset[0],.12);
  for(const [i,s] of stations.entries())assert.deepEqual(sample(i).offset,s.transform.offset);
  assert(sample(.5).offset[0]>0&&sample(.5).offset[0]<.12);
  assert.deepEqual(sample(2.49).offset,stations[2].transform.offset);
  assert.equal(bestRun(stations).end,2);
  for(const s of stations.slice(0,3))s.evidence=[0,0,0,0];
  assert.equal(bestRun(stations).start,3);
  const left=make(0,0,2*Math.PI-.45),right=make(1,0,.45),far=make(2,1);
  const {pair,weight}=turnPair([left,right,far],{view:[1,0,0,0,1,0,0,0,1],eye:[0,0,0]},left);
  assert.deepEqual(pair,[left,right]);
  assert(weight>.43&&weight<=.5);
});

test('A registered bend follows every exposure, slows at reversals and rejects stale poses',()=>{
  const view=(x,y)=>({pos:[x,y,0],target:[x,y,-1],lens:[.62,.48]});
  const a=view(0,0),b=view(.04,0);
  b.cameraPath=[[0,0,0,0,0,-1],[.02,.03,0,0,0,-1],[.04,0,0,0,0,-1]];
  const s=cameraStations([a,b]),route=track(s);
  assert.equal(route.support.length,3);
  assert.deepEqual(route.sample(.5).offset,[.02,.03,0]);
  assert(route.sample(.4999).offset[1]>.02999998);
  for(let i=0;i<=100;i++){
    const t=i/100,[x,y,z]=route.sample(t).offset;
    assert(x>=0&&x<=.04&&y>=0&&y<=.03&&z===0);
    assert(Math.abs(route.atTime(route.timeAt(t))-t)<1e-10);
  }
  assert.equal(track(cameraStations([view(.001,0),b])).keys.length,2);
  assert.equal(track(cameraStations([a,{...b,target:[0,0,1]}])).keys.length,2);
  assert.equal(track(cameraStations([b,a])).keys.length,2);
  assert.equal(track(cameraStations([a,{...b,photo:{sphere:true}}])).keys.length,2);
  const gap=track(cameraStations([a,view(.1,0)]));
  assert(gap.breaks.has(1));
  assert.deepEqual(gap.sample(.3).offset,a.pos);
  assert.deepEqual(gap.sample(.8).offset,[.1,0,0]);
});

test('Guided framing keeps the whole viewport within nearby captures even across north',()=>{
  const make=r=>({pos:[0,0,0],target:[Math.sin(r),0,-Math.cos(r)],lens:[.65,.8]});
  const s=cameraStations([make(2*Math.PI-.1),make(.1),{...make(Math.PI),pos:[0,0,-.4]}]);
  const route=track(s),p=route.sample(.5);
  assert(p.basis[2][2]>.999);
  for(const aspect of [.47,1,1.8,2.5]){
    const f=route.framing(aspect);
    assert(f>=routeLens(s,aspect)&&f<=1.24*routeLens(s,aspect));
    assert.equal(route.framing(aspect),f);
    const allowed=yaw=>supportedView(s,{...blendPose(p,p,0,yaw),projection:[f/aspect,f]});
    assert(allowed(0));assert(!allowed(.75));assert(!allowed(Math.PI));
    assert(aspect/f<=.65&&1/f<=.8);
  }
});

test('Room compass uses the rear lens axis, wraps at north and accepts manual coverage per zone',()=>{
  assert.equal(room.viewDirection({alpha:null,beta:90,gamma:0}),undefined);
  const at=(alpha,beta,gamma=0)=>room.viewDirection({alpha,beta,gamma});
  assert.equal(room.sectorOf(at(0,90),0),12);
  assert.equal(room.sectorOf(at(360,120),0),0);
  assert.equal(room.sectorOf(at(90,50),0),33);
  assert.equal(room.sectorOf(at(3,90),358),12);
  assert.equal(room.sectorOf(at(0,0,-90),0),15);
  assert(!room.validAim([1,36]));assert(!room.validAim([-1,0]));
  const coverage=room.coverage([{aim:[1,3]},{aim:[2,3]},{aim:[1,9]},{aim:[1,9]},{}],1);
  assert.deepEqual([coverage.seen,coverage.complete,coverage.counts[3]],[2,1,1]);
});

test('Long ZIP selection preserves rare viewpoints, chronological order and both ends',()=>{
  const aims=Array.from({length:900},()=>[1,16]);
  aims[110]=[1,1];aims[457]=[2,10];
  for(const limit of [160,640]){
    const indices=room.spread(aims.length,limit,aims);
    assert.equal(indices.length,limit);
    assert.equal(indices[0],0);assert.equal(indices.at(-1),899);
    assert(indices.includes(110)&&indices.includes(457));
    assert(indices.every((n,i)=>!i||indices[i-1]<n));
  }
});

test('A long backup gets a quick preview before the full solve, with bounded waiting across gaps',async t=>{
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  await session.init();
  session.route.shots=Array.from({length:12},(_,i)=>String(i));
  let builds=0;
  session.calculate=async()=>{builds++;};
  session.prepareModel(true);
  assert.equal(session.waitForPreview,true);
  session.resumeCapture();
  assert.equal(session.waitForPreview,false);
  assert.equal(builds,0);
  session.assets.set('0:1:2',{count:100});
  session.prepareModel(true);
  await session.autoModel.promise;
  assert.equal(builds,1);
  for(let i=0;i<4;i++){
    session.assets.set([i,i+1,i+2].join(':'),{count:0,error:'Sin paralaje'});
    session.prepareModel(true);
    if(i<3)assert.equal(builds,1);
  }
  await session.autoModel.promise;
  assert.equal(session.waitForPreview,false);
  assert.equal(builds,2);
});

test('Opening a damaged inactive route does not select it or erase the route being removed',async t=>{
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  session.process=()=>{};
  await session.init();
  const first=session.route.id;
  await session.update((p,r)=>r.shots.push('corrupt'),[['corrupt',{file:new Blob(['broken']),pendingPreview:true}]]);
  await session.changeRoute(null,'Entrada');
  await session.clip(new File(['original'],'entrada.webm',{type:'video/webm'}));
  const current=session.route.id;
  await assert.rejects(session.changeRoute(first),/JPG/);
  await assert.rejects(session.removeRoute(),/JPG/);
  assert.equal(session.route.id,current);
  assert.equal(await session.lastClip.text(),'original');
  const [stored]=await session.store.list();
  assert.equal(stored.active,current);
  assert.equal(stored.routes.length,2);
});

test('Restoring video routes creates a separate editable draft and never overwrites the open project',async t=>{
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  session.process=()=>{};
  await session.init();
  await assert.rejects(session.archive(true,()=>{}),/Añade/);
  await session.clip(new File(['clip A'],'a.webm',{type:'video/webm'}));
  await session.changeRoute(null,'Patio');
  await session.clip(new File(['clip B'],'b.mp4',{type:'video/mp4'}));
  await session.update(p=>{p.done=true;});
  const original=session.project;
  const zip=await session.archive(true,()=>{});
  const damaged=Buffer.from(await zip.arrayBuffer());
  damaged[damaged.indexOf('clip B')]^=1;
  await assert.rejects(session.importRoute(new Blob([damaged])),/Vídeo dañado/);
  assert.equal(session.project,original);
  assert.equal((await session.store.list()).length,1);
  await session.importRoute(zip);
  const copy=session.project;
  assert.notEqual(copy.id,original.id);
  assert.equal(copy.name,'Mi recorrido (copia)');
  assert.equal(session.locked,false);
  assert.equal(session.route.name,'Patio');
  assert.equal(await session.lastClip.text(),'clip B');
  assert(!ownedKeys(original).some(key=>ownedKeys(copy).includes(key)));
  await session.changeRoute(copy.routes[0].id);
  assert.equal(await session.lastClip.text(),'clip A');
  const roundTrip=await archives.readRoutes(await session.archive(true,()=>{}),controller.signal);
  assert.equal(roundTrip.length,2);
  assert.equal(roundTrip[0].active,true);
  assert.equal(await roundTrip[1].clips[0].text(),'clip B');
  await session.importRoute(zip);
  assert.equal(session.project.name,'Mi recorrido (copia 2)');
  await session.erase();
  await session.changeProject(original.id);
  assert.equal(session.locked,true);
  assert.equal(await session.lastClip.text(),'clip B');
});

test('Over 640 photos survive live decimation, middle insertion, removal, reload, ZIP and project deletion',async t=>{
  const controller=new AbortController();t.after(()=>controller.abort());
  const session=new ScanProject(controller.signal);
  session.store=await scanStore();
  session.projects=[];
  session.process=()=>{};
  await session.load(newProject('Prueba'));
  const shot=n=>session.append(new File([String(n)],'shot.jpg',{type:'image/jpeg'}),
    {small:{width:320,height:240},width:320,height:240,thumb:''},
    {detail:10,pixels:new Uint8Array(64).fill((n%2)*120+n%19)},false,null,null,[1,n%36]);
  for(let i=0;i<654;i++){
    assert(await shot(i));
    if(![159,160,161,320].includes(i+1))continue;
    const saved=session.originals.slice();
    await session.load(session.project);
    assert.deepEqual(session.originals,saved);
    const [batch]=await archives.readRoutes(await session.archive(true,()=>{}),controller.signal);
    assert.equal(batch.photos.length,i+1);
    for(let j=0;j<=i;j++)assert.equal(await batch.photos[j].text(),String(j));
  }
  assert.equal(session.total,654);
  assert(session.shots.length<=160);
  assert.equal([...session.assets.values()].filter(a=>a?.file).length,session.shots.length);
  assert.equal(await session.reference.file.text(),'653');
  assert.equal(session.shots[0],session.originals[0]);
  assert.equal(session.shots.at(-1),session.originals.at(-1));
  assert.equal(new Set(session.originals).size,654);
  const old=session.originals.find(key=>!session.shots.includes(key));
  const [archived]=await session.store.read([old]);
  assert(archived.file&&!archived.small&&!archived.pixels);
  const tail=session.originals.at(-1);
  session.cursor=21;
  const previous=session.shots[20];
  await shot(805);
  const pos=session.originals.indexOf(previous)+1;
  const inserted=session.originals[pos];
  assert.equal(await session.reference.file.text(),'805');
  assert.equal(session.reference,session.assets.get(inserted));
  await session.remove(session.shots.indexOf(inserted));
  assert.equal(session.total,654);
  assert(!session.originals.includes(inserted));
  const project=session.project;
  await session.load(project);
  assert.equal(session.shots.at(-1),tail);
  assert.equal(session.total,654);
  const zip=await session.archive(true,()=>{});
  const [r]=await archives.readRoutes(zip,controller.signal);
  assert.equal(r.photos.length,654);
  assert.deepEqual(room.restoreSelection(r.photos.length,r.aims,r.materials).map(i=>session.originals[i]),session.shots);
  for(let i=0;i<654;i++){
    assert.equal(await r.photos[i].text(),String(i));
    assert.deepEqual(r.aims[i],[1,i%36]);
  }
  const ids=session.originals;
  const keys=new Set(ownedKeys(project));
  assert(ids.every(key=>keys.has(key)));
  await session.erase();
  assert((await session.store.read(ids)).every(a=>!a));
});

test('Complementary photographs cover only nearby rays and ignore redundant or distant frames',()=>{
  function camera(yaw,x=0){
    const a=yaw*Math.PI/180, c=Math.cos(a),s=Math.sin(a);
    return {width:300,height:450,focal:400,transform:{offset:[x,0,0],scale:1,basis:[[c,0,s],[0,1,0],[-s,0,c]]}};
  }
  const center=camera(0),left=camera(35),right=camera(-35),far=camera(20,2),back=camera(180);
  const state={view:[1,0,0,0,1,0,0,0,1],projection:[1,2],eye:[0,0,0],pair:[center,center]};
  const selected=surroundViews([center,left,right,far,back,camera(35)],state);
  assert.equal(selected.length,2);
  assert(selected.includes(left)&&selected.includes(right));
  assert.deepEqual(surroundViews([center,far,back],state),[]);
});
