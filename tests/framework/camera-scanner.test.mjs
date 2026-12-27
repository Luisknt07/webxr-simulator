import {coverageScan,directions} from '../../packages/scene-capture/ScanCoverage.mjs';
import {sectorPlan,repairHint} from '../../packages/scene-capture/CaptureGuide.mjs';
import {surveyFrame,overviewPose,screenPoint,stationPose,nearbyView,track} from '../../packages/scene-capture/SceneWalk.mjs';
import {scanPanorama,fuseSurface} from '../../packages/scene-capture/ScanPanorama.mjs';
import {solveSweep,checkBundle,fuseSweep,referencePlan} from '../../packages/scene-capture/SweepAlignment.mjs';
import {sector,sparseSector,extendSector,undoRepair,refineSector} from '../../packages/scene-capture/ScanRepair.mjs';
import {sceneCameras,encodeScene} from '../../packages/scene-capture/ScanScene.mjs';
import twins from '../../packages/tools/editor/src/TwinPackage.cjs';
import {DepthMap,PhotoMap,PointMap,readDepth,cloudPoints} from '../../packages/scene-capture/PointFusion.mjs';
import {ownedKeys} from '../../packages/scene-capture/ScanStore.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
import {archive} from '../../packages/render-three/workers/GaussianReader.mjs';
import {identity,relativePose,buildScene,liveSurface,liveWindow,recoverSurface,pairPreview,pyramid,correspondences as correspondencesOf} from '../../packages/scene-capture/ScanStructure.mjs';
import {surfaceGlb,observedSurface,photoRelief,blendPose,visibilityDepth,projectionMask} from '../../packages/scene-capture/PhotoSurface.mjs';
import archives from '../../packages/scene-capture/ScanArchive.cjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import inspector from '../../packages/tools/editor/src/ScanInspector.cjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';

import {previewDepth,previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';

import {sweepHealth,cameraTrack,coverageHint,packWindow,registration,routeProgress,windows,worldPoints} from '../../packages/scene-capture/ScanRoutes.mjs';

const {assess,trackPatches}=scanner;
const {project,raster,nearest,measure,csv}=inspector;
const camera={width:400,height:300,eye:[1,2,3],right:[1,0,0],up:[0,1,0],forward:[0,0,-1],intrinsics:[220,225,200,150]};

test('camera timing separates video and sensor and retains only aggregate data for this open session',()=>{
  const stats=scanner.cameraStats();
  assert.deepEqual(stats.report().writes,[]);assert.equal(stats.report().video,null);
  stats.open(320,240,29.971);stats.events.disconnected++;
  const ref={width:320,height:240,pixels:'secret',gps:[1,2],deviceId:'id',name:'file'};
  for(let n=0;n<19;n++)stats.write('video',ref,31);
  stats.write('video',ref,550);stats.write('sensor',{width:4080,height:3000},12400);
  const result=stats.report();stats.events.disconnected++;
  assert.equal(result.events.disconnected,1);assert.equal(result.video.nominalFps,30);
  assert.deepEqual(result.writes,[{source:'video',width:320,height:240,count:20,p95Ms:30,maxMs:550},
    {source:'sensor',width:4080,height:3000,count:1,p95Ms:10000,maxMs:12400}]);
  assert(!/secret|gps|deviceId|file/.test(JSON.stringify(result)));
});

test('framing rejects flat, dark, overexposed, repeated and unrelated frames, and tracks a lateral step',()=>{
  function pixels(dx=0,dy=0,seed=17){
    return Uint8Array.from({length:128*80},(_,i)=>{
      const x=i%128-dx,y=Math.floor(i/128)-dy;
      const hash=Math.imul(x,724159)^Math.imul(y,32783)^Math.imul(x*y,seed);
      return 24+(((hash>>>6)^hash)&191);
    });
  }
  const a=pixels(),b=pixels(12,-4);
  const expected=trackPatches(a,b);
  assert.equal(expected.dx,12);assert.equal(expected.dy,-4);assert(expected.count>=12);
  assert.equal(expected.overlap,(1-12/128)*(1-4/80));
  const score={pixels:b,detail:20,delta:27};
  assert(assess(score,a).ready);
  assert(!assess({...score,pixels:a},a).ready);
  assert(!assess({...score,delta:.01},a).ready);
  assert(!assess({...score,pixels:pixels(22,-8,517)},a).ready);
  for(const value of [4,251])assert(!assess({...score,pixels:new Uint8Array(128*80).fill(value)}).ready);
  assert(!assess({...score,detail:1}).ready);
  assert(assess(score).ready);
  const pan=assess({...score,pixels:pixels(30,0)},a,true);
  assert(pan.ready);
  assert.equal(pan.dx,30);
  assert(!assess({...score,pixels:pixels(30,0,617)},a,true).ready);
  assert.equal(scanner.captureDelay(assess({...score,pixels:a},a,true)),Infinity);
  assert(scanner.captureDelay(pan,100)<800);
  assert(scanner.captureDelay(pan)<scanner.captureDelay({ready:true,overlap:.965}));
  // A new wall can be photographed even before its depth is known.
  const fresh=scanner.sweepSample({...score,pixels:pixels(30,0,617)},a);
  assert(fresh.ready&&fresh.reseed);
  assert(scanner.captureDelay(fresh,20)<400);
  assert(!scanner.sweepSample({...score,pixels:Uint8Array.from(a,v=>v+8),delta:8},a).ready);
  assert(!scanner.sweepSample({...score,pixels:a,delta:0},a).ready);
  assert(!scanner.sweepSample({...score,pixels:new Uint8Array(a.length).fill(120),detail:0},a).ready);
  assert(scanner.sweepSample({...score,detail:4},a).ready);
});

test('oriented measurements separate width, perpendicular height, thickness and angle in a rotated object',()=>{
  const data=measure([[2,0,1],[2,0,-3],[2,3,-3],[5,2,1]]);
  assert.deepEqual(data,{width:4,length:3,angle:90,height:3,depth:3});
  const oblique=measure([[0,0,0],[4,0,0],[3,2,0],[7,9,-1.5]]);
  assert.equal(oblique.height,2);assert.equal(oblique.depth,1.5);
  assert(Math.abs(oblique.angle-63.4349488)<1e-6);
  assert(measure([[0,0,0],[0,0,0]]).invalid);
  assert(measure([[0,0,0],[0,1,0],[0,2,0]]).invalid);
});

test('camera projection and picking use the closest measured sample only, also on a downscaled preview',()=>{
  assert.deepEqual(project([2,3,-2],camera),[244,105,5]);
  assert.equal(project([1,2,4],camera),undefined);
  const data={position:[0,0,-3,0,0,-1,0,0,1,1,1,-5],span:1,center:camera.eye};
  for(const limit of [200,400]){
    const map=raster(data,camera,limit);
    assert.equal(map.visible.length,2);
    assert.equal(nearest(map,200,150,1),1);
    assert.equal(nearest(map,244,105,1),3);
    assert.equal(nearest(map,20,100,1),-1);
    assert.equal(nearest(map,204,150,4),-1);
  }
});

test('position export includes all rows with unscaled RGB and adds metres only on field calibration',async()=>{
  const n=8193,body=new Uint8Array(n*15),dv=new DataView(body.buffer);
  dv.setFloat32(body.length-15,1.25,true);body[body.length-1]=255;
  const header='ply\nformat binary_little_endian 1.0\nelement vertex '+n+'\nproperty float x\nproperty float y\n'+
    'property float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n';
  const file=new Blob([header,body]);
  const abort=new AbortController();
  for(const scale of [null,2]){
    const progress=[];
    const result=await csv(file,abort.signal,scale,i=>progress.push(i));
    const text=await result.text(),rows=text.trim().split('\n');
    assert.deepEqual(progress,[8192,8193]);assert.equal(rows.length,n+1);
    assert.equal(rows.at(-1),'8192,1.25,0,0,0,0,255'+(scale?',2.5,0,0':''));
    assert.equal(rows[0].includes('x_m'),!!scale);
  }
  await assert.rejects(csv(file.slice(0,-1),abort.signal,1,()=>{}),/formato/);
  await assert.rejects(csv(file,abort.signal,1,()=>abort.abort()),{name:'AbortError'});
});

test('drag, cancelled pointers and pinch gestures never place a survey or scanner mark',t=>{
  const old=globalThis.ResizeObserver,win=globalThis.window;
  t.after(()=>{if(old)globalThis.ResizeObserver=old;else delete globalThis.ResizeObserver;
    if(win)globalThis.window=win;else delete globalThis.window;});
  globalThis.ResizeObserver=class{observe(){}disconnect(){}};
  globalThis.window={devicePixelRatio:2};
  const marks=[];
  const canvas={parentElement:{clientWidth:400,clientHeight:300},setPointerCapture(){},
    getBoundingClientRect:()=>({left:0,top:0}),getContext:()=>({setTransform(){},clearRect(){}})};
  const api=surface.viewport(canvas,()=>{},(x,y)=>marks.push([x,y]));
  api.reset({width:800,height:600});
  const event=(pointerId,x)=>({pointerId,button:0,clientX:x,clientY:100});
  const a=event(1,110),b=event(2,280);
  canvas.onpointerdown(a);canvas.onpointerup(a);assert.deepEqual(marks,[[220,200]]);
  canvas.onpointerdown(a);canvas.onpointermove(event(1,155));canvas.onpointerup(a);
  canvas.onpointerdown(b);canvas.onpointercancel(b);canvas.onpointerup(b);
  canvas.onpointerdown(a);canvas.onpointerdown(b);canvas.onpointermove(event(1,64));
  canvas.onpointerup(a);canvas.onpointerup(b);assert.equal(marks.length,1);
  api.disconnect();
});

test('offline backup preserves complete image bytes, CRC, order and cancellation across chunks',async()=>{
  const originals=[new Uint8Array(1048579).fill(121),new Uint8Array([8,6,7,5,3,0,9])];
  const files=originals.map((bytes,i)=>new File([bytes],'picture',{type:i?'image/png':'image/jpeg'}));
  const ctrl=new AbortController(),progress=[];
  const zip=await scanner.photoArchive(files,ctrl.signal,n=>progress.push(n));
  assert.equal(zip.type,'application/zip');assert.deepEqual(progress,[1,2]);
  const bytes=new Uint8Array(await zip.arrayBuffer()),entries=archive(bytes);
  const names=['Vista-0001.jpg','Vista-0002.png'];
  let offset=0;
  for(const [index,name] of names.entries()){
    const original=originals[index];
    assert.deepEqual(await entries(name,original.length),original);
    assert.equal(new DataView(bytes.buffer).getUint32(offset+14,true),crc32(original));
    offset+=30+name.length+original.length;
  }
  await assert.rejects(scanner.photoArchive(files,ctrl.signal,()=>ctrl.abort()),{name:'AbortError'});
});

// Two textured surfaces at a known 2:1 depth ratio, without scale in metres.
function sweep(position,vertical=0,width=320,height=216) {
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const near=x+12*position>=95&&x+12*position<217&&y>=23&&y<196;
    const dx=x+position*(near?12:6),dy=y+position*vertical;
    let k=Math.imul(dx,374761393)+Math.imul(dy,668265263);
    k=Math.imul(k^(k>>>13),1274126177);
    const p=(y*width+x)*4,l=40+((k^(k>>>16))&159);
    data[p]=near?l:40;data[p+1]=l;data[p+2]=near?30:l;data[p+3]=255;
  }
  return {width,height,data};
}

test('guidance targets a missing back wall and only new lateral images recover it with known rig poses',()=>{
  const anchor={index:0,width:320,height:240,focal:288,
    transform:{scale:1,basis:identity(),offset:[0,0,0]}};
  const front=liveSurface([-1,0,1].map(i=>sweep(i,0,320,240)));
  const before=coverageScan([front],[anchor],{width:64,height:48});
  const prior=before.sample(0).counts[12];
  assert.equal(prior.missing,before.settings.pixels);
  const state=new Uint8Array(36).fill(3);
  state[18]=prior.seen>0?3:0;
  assert.equal(sectorPlan(state,12).target,18);
  assert.match(repairHint(directions[12]),/atrás/);
  const triplet=[-1,0,1].map(i=>sweep(i,1,320,240));
  assert.equal(liveSurface(Array(3).fill(triplet[1])),undefined);
  const rear=liveSurface(triplet);
  assert(rear?.triangles.length);
  // Use the known half-turn and lateral offset of the test rig. The two independent sweeps
  // do not establish a shared coordinate frame by themselves.
  for(let j=0;j<rear.positions.length;j+=3){
    rear.positions[j]=.04-rear.positions[j];
    rear.positions[j+2]*=-1;
  }
  const after=coverageScan([front,rear],[anchor],{width:64,height:48});
  const now=after.sample(0).counts[12];
  assert.deepEqual(before.sample(0).counts[0],after.sample(0).counts[0]);
  assert(now.seen>before.settings.pixels*.8);
  assert(now.missing>0&&now.missing<prior.missing*.2);
});

test('a pair produces only a provisional estimate and three compatible cameras can already be fitted',async()=>{
  const images=[-1,0,1].map(i=>sweep(i));
  const pair=pairPreview(images.slice(0,2));
  assert(pair?.provisional&&pair.count>1000);
  const near=[],far=[];
  for(let i=0;i<pair.count;i++)(pair.rgb[3*i+2]===30?near:far).push(-pair.positions[3*i+2]);
  const median=depths=>depths.sort((a,b)=>a-b)[depths.length>>1];
  assert(Math.abs(median(far)/median(near)-2)<.16);
  assert.equal(pairPreview([images[0],images[0]]),undefined);
  assert.equal(pairPreview([images[0],sweep(0,0,240,320)]),undefined);
  assert.deepEqual(solveSweep(images.slice(0,2)),[]);
  const model=await fuseSweep(solveSweep(images),images,[1,1,1],i=>images[i]);
  assert.deepEqual(model.registration[0].stations.map(s=>s.index),[0,1,2]);
  assert(model.groups[0].every(m=>!m.provisional&&m.refs.length===3));
});

test('anonymous preview recovers relative depth in both sweep directions and exports the central colors',async()=>{
  for(const positions of [[-3,-1,0,2,4],[4,2,0,-1,-3]]){
    const {points,views}=await previewDepth(positions.map(p=>sweep(p,1)),new AbortController().signal);
    assert(points.length>5000);
    assert(views[0]<2&&views[1]===2&&views[2]>2);
    const near=points.filter(p=>p.b===30),far=points.filter(p=>p.b!==30);
    assert(near.length>1500&&far.length>1500);
    const average=list=>list.reduce((sum,p)=>sum-p.z,0)/list.length;
    assert(Math.abs(average(far)/average(near)-2)<.05);
    const ply=Buffer.from(await previewPly(points).arrayBuffer());
    const header=ply.subarray(0,ply.indexOf('end_header\n')+11);
    assert.match(header.toString(),/relative units/);
    assert.equal(ply.length-header.length,points.length*15);
    assert.equal(ply[header.length+12],points[0].r);
  }
});

test('public trial rejects stationary, textureless or mixed images and stops when dismissed',async()=>{
  const abort=new AbortController(),still=Array(5).fill(sweep(0));
  await assert.rejects(previewDepth(still,abort.signal),/coincidencias/);
  await assert.rejects(previewDepth([...still.slice(1),sweep(2,0,241)],abort.signal),/orientación/);
  still[0].data.fill(127);
  await assert.rejects(previewDepth(still,abort.signal),/coincidencias/);
  abort.abort();
  await assert.rejects(previewDepth(still,abort.signal),{name:'AbortError'});
});

test('incremental windows preserve neighbours, register sweeps and never bridge a missing link',async()=>{
  const signal=new AbortController().signal,shots=['a','b','c','d','e'];
  const keys=windows(shots),results=new Map();
  assert.deepEqual(keys,['a:b:c','b:c:d','c:d:e']);
  const frames=[-2,-1,0,1,2].map(p=>sweep(p));
  for(const [i,key] of keys.entries()){
    const part=packWindow(await previewDepth(frames.slice(i,i+3),signal));
    results.set(key,part);
    const progress=routeProgress(shots,results);
    assert.equal(progress.pending,2-i);
    assert.equal(progress.ready,i===2);
    assert.equal(progress.groups.length,1);
    assert.equal(progress.covered.size,i+3);
    assert.equal(progress.groups[0].last,i+2);
  }
  const group=routeProgress(shots,results).groups[0];
  const path=cameraTrack(group);
  assert.equal(path.length,shots.length);
  assert(path.every((p,i)=>!i||p.x>path[i-1].x));
  assert(group.parts[2].transform.x>group.parts[1].transform.x);
  assert([...worldPoints(group,400)].length<410);
  const cloud=Buffer.from(await previewPly(worldPoints(group),group.count).arrayBuffer());
  assert.equal(cloud.length-cloud.indexOf('end_header\n')-11,group.count*15);
  const gap=routeProgress(['a','b','c','x','d','e'],results);
  assert.equal(gap.pending,3);assert.equal(gap.groups[0].last,2);
  const first=results.get(keys[0]),second=results.get(keys[1]);
  assert.equal(registration(first,{...second,before:first.after}),undefined);
  assert.equal(registration(first,{...second,width:100}),undefined);
  results.set(keys[1],{error:'sin enlace'});
  const broken=routeProgress(shots,results);
  assert(!broken.ready);assert.equal(broken.groups.length,2);
  assert.deepEqual(broken.issues,[{index:1,message:'sin enlace'}]);
  results.set(keys[1],{error:'formato distinto',odd:2});
  results.set(keys[2],{error:'formato distinto',odd:1});
  const mismatched=routeProgress(shots,results);
  assert.equal(mismatched.issues.length,1);
  assert.equal(mismatched.issues[0].suspect,3);
});

test('vertical sweeps retain the direction of translation and indicate weak image regions',async()=>{
  const frames=[-1,0,1].map(p=>{
    const {data,width,height}=sweep(p);
    const transposed=new Uint8ClampedArray(data.length);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const i=(y*width+x)*4;
      transposed.set(data.subarray(i,i+4),(x*height+y)*4);
    }
    return {width:height,height:width,data:transposed};
  });
  const {after,before,points}=await previewDepth(frames,new AbortController().signal);
  assert(points.length>3000);assert(before.y>0&&after.y<0);
  const tiles=Array(24).fill(70);
  assert.equal(coverageHint(tiles),'');
  for(const i of [4,5,10,11])tiles[i]=0;
  assert.match(coverageHint(tiles),/arriba a la derecha/);
});

test('route backups preserve per-route paths and reject invalid entry names',async()=>{
  const signal=new AbortController().signal;
  const file=new File(['photo'],'frame.jpg'),path='Ruta-001/Vista-0001.jpg';
  const zip=await scanner.archive([{file,path}],signal,()=>{});
  const entries=archive(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(new TextDecoder().decode(await entries(path,5)),'photo');
  await assert.rejects(scanner.archive([{file,path:'../foto.jpg'}],signal,()=>{}),/Nombre/);
});

// A pinhole camera makes a side step and pans a few degrees. A pure turn
// over the same landmarks must never give us a fabricated 3D surface.
test('relative pose separates a turn in place from parallax with rotation',()=>{
  const f=576,yaw=.06,c=Math.cos(yaw),s=Math.sin(yaw);
  function correspondences(offset){
    const matches=[];
    for(let i=0;i<120;i++){
      const x=((i%12)-5)/18,y=(Math.floor(i/12)-4)/15,z=.62+.08*(i*17%13);
      const right=x*c+s+offset/z,forward=c-x*s;
      matches.push({id:i,p:[x,y,1],q:[right/forward,y/forward,1]});
    }
    return matches;
  }
  assert.equal(relativePose(correspondences(0),f),undefined);
  const pose=relativePose(correspondences(-.10),f);
  assert(pose&&pose.tracks.size>110);
  assert(Math.abs(pose.R[0][2]-s)<.001);
  assert(pose.t[0]<0&&Math.abs(pose.t[2])<.002);
  assert.equal(relativePose([],f),undefined);
});

test('the observed GLB drops incomplete triangles and unreferenced estimates without mutating the model',async()=>{
  const m={index:1,refs:[0,1,2],count:5,measured:4,coverage:.8,
    positions:Float32Array.from([0,0,0,1,0,0,2,2,100,0,1,0,3,3,3]),
    observed:Uint8Array.of(1,1,0,1,1),uv:new Float32Array(10),
    triangles:Uint16Array.of(0,1,3,1,2,3)};
  const subset=observedSurface(m);
  assert.equal(subset.count,3);
  assert.deepEqual([...subset.triangles],[0,1,2]);
  assert.ok(Math.abs(subset.coverage-.4)<1e-8);
  assert.equal(subset.positions.length,9);
  assert.equal(m.positions[8],100);
  const bytes=Buffer.from(await surfaceGlb([subset],[new Blob([new Uint8Array(4)])]).arrayBuffer());
  const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  assert.deepEqual(doc.accessors[0].max,[1,1,0]);
  assert.equal(doc.nodes[0].extras.estimatedVertices,0);
  assert.equal(observedSurface({...m,observed:new Uint8Array(5)}),undefined);
});

test('station hints can recover distant matching views but never manufacture a baseline',async()=>{
  const scores=Array(29).fill(1),sides={14:[0,28]};
  const photos=i=>sweep(i===0?-1:i===28?1:0,0,320,240);
  const result=await buildScene(scores,photos,()=>{},14,null,sides);
  assert.deepEqual(result.groups[0][0].refs,[0,14,28]);
  const flat=await buildScene(scores,()=>photos(14),()=>{},14,null,sides);
  assert.equal(flat.accepted,0);
  const repeated=await buildScene(scores,photos,()=>{},14,null,{14:[0,0]});
  assert.equal(repeated.accepted,0);
});

test('originals yield an indexed textured surface, and a stationary batch yields none',async()=>{
  const scores=[22,23,22];
  const result=await buildScene(scores,i=>sweep(i-1,0,320,240),()=>{});
  assert.equal(result.accepted,1);
  const mesh=result.groups[0][0];
  assert(mesh.coverage>.35&&mesh.triangles.length>2500);
  assert(mesh.uv.every(n=>n>0&&n<1));
  assert.equal(mesh.observed.length,mesh.count);
  assert.equal(mesh.rgb.length,mesh.count*3);
  assert(mesh.observed.some(Boolean));
  assert(mesh.positions.every(Number.isFinite));
  assert(mesh.triangles.every(n=>n<mesh.count));
  const z=[];
  for(let i=0;i<mesh.count;i++)if(Math.abs(mesh.uv[i*2]-.5)<.10&&Math.abs(mesh.uv[i*2+1]-.5)<.10)z.push(-mesh.positions[3*i+2]);
  assert(z.length>20);
  const original=mesh.grid.slice(),relief=photoRelief(mesh);
  assert.deepEqual(mesh.grid,original);
  assert(relief.positions.every(Number.isFinite));
  assert(relief.triangles.every(n=>n<relief.count));
  assert.equal(relief.triangles.length,6*(mesh.rows-1)*(mesh.cols-1));
  assert.throws(()=>surfaceGlb([relief],[]),/visualizar/);
  for(let i=0;i<relief.count;i+=43){
    const [x,y,z]=relief.positions.subarray(i*3,i*3+3);
    assert(z<0);
    assert(Math.abs(.5-x/z*mesh.focal/mesh.width-relief.uv[2*i])<1e-5);
    assert(Math.abs(.5+y/z*mesh.focal/mesh.height-relief.uv[2*i+1])<1e-5);
  }
  const file=surfaceGlb([mesh],[new Blob([new Uint8Array([255,216,255,217])])]);
  const bytes=Buffer.from(await file.arrayBuffer());
  assert.equal(bytes.readUInt32LE(0),0x46546c67);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  const data=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
  assert.equal(data.meshes[0].primitives[0].attributes.TEXCOORD_0,1);
  assert.equal(data.accessors[2].count,mesh.triangles.length);
  const series=await buildScene([1,1,1,1,1,1],i=>sweep(i-2,0,320,240),()=>{});
  assert.equal(series.accepted,2);
  assert.equal(series.linked,1);
  const flat=await buildScene(scores,()=>sweep(0),()=>{});
  assert.equal(flat.accepted,0);
});

test('ZIP keeps mixed media, route labels, empty floors and the active route, and checks every clip',async()=>{
  const signal=new AbortController().signal;
  const paths=['Ruta-001/Vista-0001.jpg','Ruta-001/Video-1.webm','Ruta-003/Video-1.mp4'];
  const entries=paths.map((path,i)=>({path,file:new File(['original '+i],path)}));
  const manifest={project:' Edificio ',activeRoute:3,routes:[
    {name:'Entrada',files:paths.slice(0,2)},{name:'Piso 1',files:[]},{name:'Terraza',files:paths.slice(2)}]};
  const make=()=>scanner.archive([...entries,{path:'recorrido.json',file:new Blob([JSON.stringify(manifest)])}],signal,()=>{});
  const zip=await make();
  const routes=await archives.readRoutes(zip,signal);
  assert.equal(routes[0].project,'Edificio');
  assert.deepEqual(routes.map(r=>[r.name,r.photos.length,r.clips.length,r.active]),
    [['Entrada',1,1,false],['Piso 1',0,0,false],['Terraza',0,1,true]]);
  assert.equal(routes[0].clips[0].type,'video/webm');
  assert.equal(routes[2].clips[0].type,'video/mp4');
  assert.equal(await routes[2].clips[0].text(),'original 2');
  const broken=Buffer.from(await zip.arrayBuffer());
  broken[broken.indexOf('original 1')]^=1;
  await assert.rejects(archives.readRoutes(new Blob([broken]),signal),/Vídeo dañado/);
  manifest.routes[0].files.reverse();
  await assert.rejects(archives.readRoutes(await make(),signal),/ZIP original/);
  manifest.routes[0].files.reverse();
  entries.pop();
  await assert.rejects(archives.readRoutes(await make(),signal),/ZIP original/);
});

test('scanner ZIP round trips multiple ordered routes and detects corrupt photos and names',async()=>{
  const signal=new AbortController().signal;
  const file=new File(['image bytes'],'ignored-name.jpg');
  const entries=['Ruta-001/Vista-0001.jpg','Ruta-001/Vista-0002.jpg','Ruta-002/Vista-0001.png','recorrido.json']
    .map(path=>({file,path}));
  const zip=await scanner.archive(entries,signal,()=>{});
  const routes=await archives.readRoutes(zip,signal);
  assert.deepEqual(routes.map(r=>[r.id,r.photos.length]),[['001',2],['002',1]]);
  assert.equal(await routes[0].photos[1].text(),'image bytes');
  const content=Buffer.from(await zip.arrayBuffer());
  content[content.indexOf('image bytes')]^=1;
  await assert.rejects(archives.readRoutes(new Blob([content]),signal),/dañada/);
  const other=await scanner.archive([{file,path:'misc/foto.jpg'}],signal,()=>{});
  await assert.rejects(archives.readRoutes(other,signal),/ZIP original/);
  await assert.rejects(archives.readRoutes(zip,AbortSignal.abort()),{name:'AbortError'});
});

test('live window follows displaced texture beyond the coarse search and rejects duplicate baselines',()=>{
  const frames=[-9,0,1].map(p=>sweep(p,0,216,288));
  const coarse=correspondencesOf(pyramid(frames[1]),pyramid(frames[0]));
  assert(coarse.length<12);
  const part=liveWindow(frames);
  assert(part?.count>500);
  assert(part.afterPose.tracks.size>=12);
  assert(part.positions.every(Number.isFinite));
  assert(part.triangles.every(index=>index<part.count));
  assert.equal(liveWindow([frames[0],frames[1],structuredClone(frames[0])]),undefined);
  assert.equal(liveWindow([frames[1],frames[1],frames[2]]),undefined);
  assert.equal(liveWindow(frames.slice(1)),undefined);
  assert.equal(liveWindow([frames[0],frames[1],sweep(1,0,240,320)]),undefined);
});

test('live triangulation links adjacent frames only with compatible depths',()=>{
  const frames=[-2,-1,0,1,2].map(i=>sweep(i,0,320,240));
  const ids=frames.map((_,i)=>String(i)),parts=new Map();
  assert.equal(liveSurface([frames[0],frames[0],frames[0]]),undefined);
  for(const [i,key] of windows(ids).entries()){
    const part=liveSurface(frames.slice(i,i+3));
    assert(part?.coverage>.15);
    assert.equal(part.rgb.length,part.count*3);
    assert(part.afterPose.tracks.size>10);
    parts.set(key,structuredClone(part));
  }
  const result=routeProgress(ids,parts);
  const linked=recoverSurface([frames[2],frames[2],frames[3]],parts.get(windows(ids)[0]),[{id:'prior',small:frames[1]}]);
  assert.equal(linked?.support,'prior');
  assert.equal(recoverSurface(frames.slice(0,3),null,[],linked),linked);
  assert.equal(result.covered.size,5);
  assert.equal(result.groups.length,1);
  assert(cameraTrack(result.groups[0]).every(c=>Object.values(c).every(Number.isFinite)));
  assert([...worldPoints(result.groups[0],500)].every(p=>Object.values(p).every(Number.isFinite)));
  const key=windows(ids)[1];
  parts.set(key,{...parts.get(key),grid:new Float32Array(parts.get(key).grid.length)});
  assert.equal(routeProgress(ids,parts).groups.length,3);
});

test('short steps reproject existing depth and the same calibrated rays can refine a sector',async()=>{
  const views=[-2,-1,0,.5].map(i=>sweep(i,0,320,240));
  const first=liveSurface(views.slice(0,3));
  const backups=[{small:views[0],id:'a'}];
  const part=recoverSurface(views.slice(1),first,backups,undefined);
  assert(part?.tracked?.samples.length>=14);
  assert.equal(part.focal,first.focal);
  assert.equal(part.support,'a');
  assert.equal(recoverSurface([views[1],views[2],views[2]],first,backups,undefined),undefined);
  const route=routeProgress(['a','b','c','d'],new Map([['a:b:c',first],['b:c:d',part]]));
  assert.equal(route.ready,true);
  const centers=cameraTrack(route.groups[0]);
  assert(centers[3].x>centers[2].x);
  assert(centers[3].x-centers[2].x<centers[2].x-centers[1].x);
  const photos=views.slice(1).map((small,id)=>({id,small}));
  const fine=await refineSector({base:structuredClone(part),photos,middle:1,region:14});
  assert(fine?.count>part.count);
  assert.deepEqual(undoRepair(fine),part);
});

test('the parallel-motion fallback provides texture coordinates and reversible local detail',async()=>{
  const views=[-1,0,1].map(i=>sweep(i,0,320,240));
  const part=packWindow(await previewDepth(views,new AbortController().signal));
  assert(part.lateral&&part.triangles.length>0);
  assert(part.triangles.every(i=>i<part.count));
  assert.equal(part.observed.length,part.count);
  assert(part.uv.every(v=>v>0&&v<1));
  for(let i=0;i<part.count;i++){
    const x=Math.floor(part.uv[i*2]*320),y=Math.floor(part.uv[i*2+1]*240);
    assert.equal(views[1].data[4*(x+320*y)+1],part.rgb[3*i+1]);
  }
  const photos=views.map((small,id)=>({id,small}));
  const fine=await refineSector({base:part,photos,middle:1,region:14});
  assert(fine?.count>part.count);
  assert.deepEqual(undoRepair(fine),part);
});

test('sweep status distinguishes pending analysis from consecutive recent gaps',()=>{
  const shots=['a','b','c','d','e'],results=new Map();
  const [a,b,c]=windows(shots);
  assert.deepEqual(sweepHealth(shots,results,3),{});
  assert.deepEqual(sweepHealth(shots,results),{waiting:true});
  results.set(a,{error:'gap'});results.set(b,{error:'gap'});
  assert.equal(sweepHealth(shots,results,4).lost,b);
  assert.deepEqual(sweepHealth(shots,results),{});
  results.set(c,{count:430});
  assert.deepEqual(sweepHealth(shots,results),{});
});

test('the live point map fuses only observed pixels and rebuilds when the user replaces a view',()=>{
  const part={positions:Float32Array.of(0,0,-1,.001,0,-1,1,1,-1),rgb:Uint8Array.of(20,40,60,100,140,160,220,50,55),
    observed:Uint8Array.of(1,1,0)};
  const transform={x:0,y:0,scale:1};
  const parts=[{part,transform}];
  const photo=new PhotoMap();
  const first=photo.sync({parts});
  assert.equal(first.size,1);
  assert.equal(first.weights[0],1);
  assert.equal(photo.sync({parts}).frames,1);
  parts.push({part:{...part},transform:{...transform,x:1}});
  assert.equal(photo.sync({parts}),first);
  assert.deepEqual([...cloudPoints(first)].map(p=>p.x),[0,1]);
  parts.shift();
  const replacement=photo.sync({parts});
  assert.notEqual(first,replacement);
  assert.equal(replacement.size,1);
  assert.equal(photo.sync(null),undefined);
  const map=new PointMap(.1,1);
  map.add(1,1,1,24,42,10);map.add(0,1,1,24,42,10);
  assert.equal(map.size,1);
});

test('depth uses the asymmetric projection and a second consistent frame, excluding jumps and duplicate poses',async()=>{
  const projection=[1,0,0,0,0,1,0,0,.1,-.1,-1,-1,0,0,-.2,0];
  const sensor=(x,z=2)=>readDepth({getDepthInMeters:()=>z},projection,
    [1,0,0,0,0,1,0,0,0,0,1,0,x,0,0,1],1,32);
  const map=new DepthMap();
  assert.ok(map.integrate(sensor(0)).warming);
  assert.equal(map.size,0);
  const rgba=new Uint8Array(4*32*32).fill(71);
  assert.equal(map.integrate(sensor(0),rgba).accepted,30*30);
  const snap=map.snapshot();
  assert.equal(snap.count,900);
  assert.ok(Math.abs(snap.positions[0]-(-1.6125))<1e-5);
  assert.ok(Math.abs(snap.positions[1]-1.6125)<1e-5);
  assert.equal(snap.positions[2],-2);
  assert.deepEqual([...snap.rgb.slice(0,3)],[71,71,71]);
  assert.ok(map.integrate(sensor(0)).stationary);
  assert.ok(map.integrate(sensor(.03)).accepted>800);
  const size=map.size;
  assert.ok(map.integrate(sensor(.06,6)).lost);
  assert.ok(map.integrate(sensor(1)).lost);
  assert.equal(map.size,size);
  assert.equal(map.frames,2);
  assert.ok(map.integrate(sensor(.06)).accepted);
  assert.equal(snap.count,900);
  const ply=await previewPly(cloudPoints(snap),snap.count,true).slice(0,128).text();
  assert.match(ply,/metres - not surveyed/);
  assert.match(ply,/vertex 900/);
  assert.deepEqual(ownedKeys({routes:[],depthModels:[{id:'local-depth'}]}),['local-depth']);
});

test('tracked AR can turn a corner without returning to the previous view or committing a transient jump',()=>{
  const projection=[1,0,0,0,0,1,0,0,0,0,-1,-1,0,0,-.2,0];
  const sensor=(side,z=2)=>readDepth({getDepthInMeters:()=>z},projection,
    side?[0,0,-1,0,0,1,0,0,1,0,0,0,0,0,0,1]:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],1,32);
  const map=new DepthMap();
  map.integrate(sensor(false));
  assert.ok(map.integrate(sensor(false)).accepted);
  const first=map.size;
  assert.ok(map.integrate(sensor(true)).checking);
  assert.ok(map.integrate(sensor(true,6)).checking);
  assert.ok(map.integrate(sensor(true)).checking);
  assert.ok(map.integrate(sensor(true)).checking);
  assert.equal(map.size,first);
  assert.ok(map.integrate(sensor(true)).accepted);
  assert.ok(map.size>first);
  assert.equal(map.frames,2);
  assert.equal(map.views.length,2);
  assert.ok([...cloudPoints(map)].every(p=>Math.abs(p.x)<=2&&Math.abs(p.z)<=2));
});

test('selected patches densify an observed three-camera sector and undo without altering the original',()=>{
  const frames=[-1,0,1].map(i=>sweep(i,0,320,240));
  const base=liveSurface(frames);
  const dense=liveSurface(frames,48000);
  const region=14;
  assert.equal(extendSector(base,{...dense,focal:base.focal*2},region,[]),undefined);
  assert.equal(extendSector(base,{...dense,observed:new Uint8Array(dense.count)},region,[]),undefined);
  const fixed=extendSector(base,dense,region,['left','right']);
  assert(fixed.count>base.count+100);
  for(let i=base.count;i<fixed.count;i++){
    assert.equal(sector(fixed.uv[2*i],fixed.uv[2*i+1]),region);
    assert(fixed.observed[i]);
  }
  assert(fixed.triangles.every(i=>i>=0&&i<fixed.count));
  assert.deepEqual(undoRepair(fixed),base);
  assert.equal(sparseSector({tiles:Uint16Array.from({length:24},(_,i)=>i===6?0:55)}),6);
});

test('camera and AR captures reopen as private editable Studio twins with normalized camera axes',async()=>{
  const map=new PointMap(.005,20);
  map.add(-1,-1,-3,120,125,128);
  map.add(1,1,-5,100,150,200);
  const basis=[[0,0,1],[0,1,0],[-1,0,0]];
  const part={width:320,height:240,focal:300};
  const poses=sceneCameras([{index:2,part,transform:{basis,x:0,y:0,z:0,scale:1}}]);
  const signal=new AbortController().signal;
  const photo=()=>new Blob(['image']);
  const packageFile=await encodeScene(map,poses,photo,signal);
  const saved=await twins.open(packageFile);
  const restored=saved.restore(saved.files.map((f,i)=>({id:'asset'+i,path:f.name}))).pointCloud;
  assert.equal(restored.shared,false);
  assert.equal(restored.views.length,1);
  assert.deepEqual(restored.views[0].pos,[0,0,2]);
  assert.deepEqual(restored.views[0].target,[-.08,0,2]);
  assert.equal(restored.views[0].photo.asset,'asset1');
  assert.deepEqual(restored.views[0].photo.right,[0,0,-1]);
  assert.equal(restored.survey,undefined);
  const long=sceneCameras(Array.from({length:160},(_,index)=>({index,part,transform:{basis,x:index/160,y:0,z:0,scale:1}})));
  const tour=await twins.open(await encodeScene(map,long,photo,signal));
  const stops=tour.restore(tour.files.map((f,i)=>({id:'asset'+i,path:f.name}))).pointCloud.views;
  assert.equal(stops.length,24);
  assert.equal(stops.reduce((n,v)=>n+(v.cameraPath?v.cameraPath.length-2:0),stops.length),160);
  assert.deepEqual(stops[1].cameraPath[0],[...stops[0].pos,-1,0,0]);
  const ar=await twins.open(await encodeScene(map.snapshot(),poses,null,signal));
  assert.equal(ar.files.length,1);
  assert.equal(ar.restore([{id:'ar',path:'spatial.ply'}]).pointCloud.views[0].photo,undefined);
  await assert.rejects(encodeScene(map,poses,photo,AbortSignal.abort()),{name:'AbortError'});
});

test('video import chooses the sharp usable frame and respects cancellation before a second decode',async()=>{
  let time=0;
  const ctx={drawImage(){},getImageData(){return {data:time===1?new Uint8ClampedArray(128*80*4).fill(90):sweep(1,0,128,80).data};}};
  const seek=async(_,t)=>{time=t;};
  assert((await scanner.videoReference(ctx,{},null,1,.25,seek,new AbortController().signal)).detail>1);
  assert(time>1);
  await assert.rejects(scanner.videoReference(ctx,{},null,1,.25,seek,AbortSignal.abort()),{name:'AbortError'});
});

test('whole-route fit shares one coordinate system, observes real depths and restores the camera path',async()=>{
  const frames=[-2,-1,0,1,2].map(i=>sweep(i,0,320,240));
  const groups=solveSweep(frames);
  assert.equal(groups.length,1);
  const [group]=groups;
  assert.deepEqual(group.indices,[0,1,2,3,4]);
  assert(group.observations>100&&group.median<.55);
  const previews=[];
  const model=await fuseSweep(groups,frames,frames.map(()=>1),i=>frames[i],p=>{if(p.preview)previews.push(p.preview);});
  const joint=await fuseSweep(groups,frames,frames.map(()=>1),i=>frames[i],undefined,true);
  assert(joint.accepted>=2&&joint.accepted<=4);
  assert.deepEqual(joint.registration[0].stations.map(s=>s.index),group.indices);
  assert(joint.groups[0].every(m=>m.measured>0&&m.rgb.length===m.positions.length));
  const stations=model.registration[0].stations;
  assert.equal(stations.length,5);
  for(const c of stations){
    assert.equal(c.evidence.length,24);
    const tracked=c.evidence.reduce((sum,n)=>sum+n,0);
    assert(tracked>=10&&tracked<=c.features);
  }
  assert.equal(previews.length,model.accepted);
  assert(previews.every(p=>p.positions.length===p.rgb.length&&p.positions.every(Number.isFinite)));
  const eyes=sceneCameras(stations,true).map(c=>c.eye);
  const steps=eyes.slice(1).map((eye,i)=>eye[0]-eyes[i][0]);
  assert(Math.min(...steps)>0&&Math.max(...steps)<1.1*Math.min(...steps));
  assert(model.groups[0].every(m=>m.positions.every(Number.isFinite)&&m.measured>0));
  const anchor=model.groups[0][0];
  const front=[],back=[];
  for(let i=0;i<anchor.count;i++){
    if(!anchor.observed[i])continue;
    const u=anchor.uv[i*2],v=anchor.uv[i*2+1];
    if(v<.25||v>.75)continue;
    if(u>.45&&u<.55)front.push(-anchor.positions[3*i+2]);
    if(u>.8&&u<.9)back.push(-anchor.positions[3*i+2]);
  }
  const medianZ=a=>a.sort((x,y)=>x-y)[a.length>>1];
  const ratio=medianZ(back)/medianZ(front);
  assert(Math.abs(ratio-2)<.15,'recovered near/far depth ratio '+ratio);
  assert.deepEqual(solveSweep(Array(5).fill(frames[0])),[]);
  assert.deepEqual(solveSweep([...frames,sweep(3,0,240,320)]),[]);
});

test('a photographed return closes at the first camera under reserved point checks',()=>{
  const frames=[-3,-2,-1,0,1,2,3,2,1,0,-1,-2,-3].map(i=>sweep(i,0,320,240));
  const groups=solveSweep(frames);
  assert.equal(groups.length,1);
  const [g]=groups;
  assert.equal(g.indices.length,frames.length);
  const loop=g.revisits.find(l=>l.i===0&&l.j===frames.length-1);
  assert.ok(loop&&!loop.reason&&loop.valid>=4);
  assert.ok(loop.relativeGap<.005&&loop.angle<.2);
  assert.ok(loop.checked>=loop.valid&&loop.checked<=loop.reserved&&loop.medianPx<1.5);
});

test('the stereo fallback recovers a missing image sector without replacing the long-baseline pair',()=>{
  const indices=[0,1,2,3,4,5,6],labels=new Map(),poses=new Map(),common=new Map();
  // Three strongly linked cameras turn past a near object. Two less
  // oblique views still see it. The sixth merely pivots in place.
  const yaw=[0,.53,.55,.51,0,.02,0],move=[0,.096,-.095,.114,.046,-.041,0];
  for(const i of indices){
    const c=Math.cos(yaw[i]),s=Math.sin(yaw[i]);
    const n=i===4||i===5?38:115;
    poses.set(i,{R:[[c,0,s],[0,1,0],[-s,0,c]],t:[move[i],0,0]});
    labels.set(i,new Map(Array.from({length:n},(_,id)=>[id,{z:1}])));
    common.set(i,new Map());
    if(i)common.get(0).set(i,n);
  }
  const group={indices,labels,poses,common,f:160},scores=indices.map(()=>10);
  const [old]=referencePlan(group,scores,1);
  const [view]=referencePlan(group,scores,1,{width:216,height:384});
  assert.deepEqual([view.left.side,view.right.side],[old.left.side,old.right.side]);
  assert.notDeepEqual(view.alternate,old.alternate);
  assert.deepEqual(view.alternate.slice().sort(),[4,5]);
  assert.equal(view.additional.length,38);
  assert.equal(view.backup[0].side,view.alternate[0]);
  assert.equal(view.candidates,undefined);
  common.get(0).delete(4);
  const [partial]=referencePlan(group,scores,1,{width:216,height:384});
  assert.ok(!partial.alternate.includes(6));
});

test('a missing intersection never connects unrelated cameras through timestamps alone',()=>{
  const poses=new Map(),points=new Map(),tracks=[];
  for(let i=0;i<6;i++)poses.set(i,{R:[[1,0,0],[0,1,0],[0,0,1]],t:[-.05*i,0,0]});
  for(const start of [0,3])for(let j=0;j<36;j++){
    const id=tracks.length,x=(j%6-3)*.2,y=(Math.floor(j/6)-3)*.16;
    points.set(id,[x,y,1]);
    tracks.push({id,obs:[start,start+1,start+2].map(i=>({i,id,x:160+120*(x-.05*i),y:120+120*y}))});
  }
  const result=checkBundle({poses,points,f:120},tracks,320,240);
  assert.deepEqual(result.map(g=>g.indices),[[0,1,2],[3,4,5]]);
});

test('orbital overview includes camera centres, and the route keeps clustered stops and gaps separate',()=>{
  const basis=[[1,0,0],[0,1,0],[0,0,1]];
  const stations=Array.from({length:160},(_,i)=>({index:i+(i>=80?5:0),transform:{
    offset:[i*.001,.02*Math.sin(i),.012*Math.cos(i)],basis,scale:1}}));
  const frame=surveyFrame(stations,new Float32Array([-.8,-.4,-1,.8,.4,-1.5,0,.1,-1]),3);
  for(const aspect of [.55,1,2.4]){
    const pose=overviewPose(frame,aspect);
    const f=1.35*Math.min(1,aspect);
    pose.projection=[f/aspect,f];
    for(const {transform:{offset}} of stations){
      assert.ok(screenPoint(pose,offset).every(v=>v>=0&&v<=1));
      assert.ok(frame.locate(offset).every(v=>v>=-1e-7&&v<=1.000001));
    }
  }
  const route=track(stations);
  assert.deepEqual([...route.breaks],[80]);
  assert.equal(route.stops.length,9);
  assert.equal(route.stops[0],0);assert.equal(route.stops.at(-1),159);
  assert.equal(new Set(route.stops).size,route.stops.length);
  for(let i=1;i<160;i++)assert.ok(route.times[i]>route.times[i-1]);
  const reverse={offset:[0,0,-1],basis:[[-1,0,0],[0,1,0],[0,0,-1]],scale:1};
  const opposite=blendPose(reverse,reverse,0);
  const local={transform:reverse},remote={transform:{...reverse,offset:[0,0,-4]}};
  assert.equal(nearbyView([stations[0],remote],opposite,stations[0]),stations[0]);
  assert.equal(nearbyView([stations[0],remote,local],opposite,stations[0]),local);
  const middle=blendPose(stations[0].transform,reverse,.5);
  assert.ok(middle.view.every(Number.isFinite));
  assert.ok(Math.abs(middle.view[8])<1e-7);
  const eye=stationPose(stations,75.5).eye;
  assert.equal(eye[0],.0755);
  assert.equal(screenPoint({eye:[0,0,0],view:basis.flat(),scale:1,projection:[1,1]},[0,0,1]),null);
});

test('compact fusion keeps a real opening, discards a conflicting layer and refuses a walk behind the object',async()=>{
  const w=80,h=64;
  function layer(index,z,x){
    const positions=[],triangles=[],uv=[];
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      positions.push((i-40)/67,(32-j)/67,-z);
      uv.push(.5+((i-40)/67-x)*100/(160*z),.5+(j-32)/67*100/(128*z));
      if(i+1===w||j+1===h||i>=34&&i<46&&j>=26&&j<38)continue;
      const a=j*w+i;
      triangles.push(a,a+w,a+1,a+1,a+w,a+w+1);
    }
    return {index,refs:[0,1,2],width:160,height:128,focal:100,
      transform:{offset:[x,0,0],scale:1,basis:identity()},
      count:w*h,observed:new Uint8Array(w*h).fill(1),uv:new Float32Array(uv),
      positions:new Float32Array(positions),triangles:new Uint16Array(triangles)};
  }
  const layers=[layer(0,1,-.04),layer(1,1,.02),layer(2,1,.04),layer(3,1.3,.06)];
  const fused=fuseSurface(layers,layers,352);
  assert.ok(fused.length&&fused.every(m=>m.fused&&!m.visualOnly));
  assert.ok(fused.every(m=>m.observed.length===m.count&&m.measured===m.observed.reduce((n,x)=>n+x,0)));
  assert.ok(fused.some(m=>m.measured>0));
  const inferred=fuseSurface(layers.map(m=>({...m,observed:new Uint8Array(m.count)})),layers,352);
  assert.ok(inferred.every(m=>m.measured===0&&!observedSurface(m)));
  let covered=0;
  for(const m of fused){
    assert.ok(m.triangles.every(i=>i<m.count)&&m.uv.every(x=>x>=0&&x<=1));
    for(let k=0;k<m.positions.length;k+=3){
      const x=m.positions[k],y=m.positions[k+1],z=m.positions[k+2];
      assert.ok(Math.max(Math.abs(x),Math.abs(y))>.055,'a hole remains a hole');
      if(Math.max(Math.abs(x),Math.abs(y))>.13&&Math.abs(x)<.4&&Math.abs(y)<.38){
        assert.ok(Math.abs(z+1)<.012);covered++;
      }
    }
  }
  assert.ok(covered>400);
  // A second, independent view of the background changes the decision.
  const additional=[...layers,layer(4,1.3,-.065)];
  const behind=fuseSurface(additional,additional,352);
  assert.ok(behind.some(m=>m.positions.some((z,i)=>i%3===2&&Math.abs(z+1.3)<.001&&
    Math.abs(m.positions[i-2])<.36&&Math.abs(m.positions[i-1])<.32)));
  const file=surfaceGlb(fused,fused.map(()=>new Blob([new Uint8Array(4)])));
  assert.ok(file.size>5000);
  const bytes=Buffer.from(await file.arrayBuffer()),length=bytes.readUInt32LE(12);
  const doc=JSON.parse(bytes.toString('utf8',20,20+length));
  for(const [i,mesh] of doc.meshes.entries()){
    const attr=doc.accessors[mesh.primitives[0].attributes._OBSERVED];
    const start=bytes.byteOffset+28+length+doc.bufferViews[attr.bufferView].byteOffset;
    assert.deepEqual([...new Float32Array(bytes.buffer,start,attr.count)],[...fused[i].observed]);
  }
  assert.equal(fuseSurface(layers,[...layers,layer(4,1,2)],352),undefined);
});

test('the panoramic display fuses a compact sweep, rejects distant fragments and cannot leak into exports',()=>{
  const positions=[];
  for(let y=-40;y<=40;y++)for(let x=-48;x<=48;x++){
    if(Math.abs(x)<7&&Math.abs(y)<10)continue;
    positions.push(x*.012,y*.012,-1);
  }
  for(let i=0;i<140;i++)positions.push(.002*i,0,-8);
  const map={positions:new Float32Array(positions),size:positions.length/3};
  const group=[-.05,.05].map((x,index)=>({width:480,height:400,focal:360,index,
    transform:{offset:[x,0,0],scale:1,basis:[[1,0,0],[0,1,0],[0,0,1]]}}));
  const meshes=scanPanorama(map,group,group);
  assert.equal(meshes.length,2);
  for(const m of meshes){
    assert.ok(m.visualOnly&&m.count>100);
    assert.ok(m.triangles.every(k=>k<m.count));
    assert.ok(m.uv.every(x=>x>=0&&x<=1));
    for(let i=0;i<m.positions.length;i+=3){
      const [x,y,z]=m.positions.subarray(i,i+3);
      // Inside the measured rectangle the plane stays flat. Beyond it only
      // the photo has support, and its temporary backing can curve.
      if(Math.abs(x)<.57&&Math.abs(y)<.48)assert.ok(Math.abs(1+z)<.05);
      assert.ok(Math.abs(1+z)<.1);
      assert.ok(z<0&&Math.abs(x)<.8&&Math.abs(y)<.65);
      assert.ok(Math.abs((x-m.transform.offset[0])/-z*m.focal/m.width+.5-m.uv[2*i/3])<.00001);
    }
  }
  assert.throws(()=>surfaceGlb(meshes,[]),/visualizar/);
  assert.ok(map.positions.includes(-8));
  assert.ok(meshes.some(m=>m.positions.some((x,i,p)=>i%3===0&&Math.hypot(x,p[i+1])<.025)));
  for(let k=0;k<map.positions.length;k+=3)assert.ok(Math.hypot(map.positions[k],map.positions[k+1])>.025||map.positions[k+2]===-8);
  group[1].transform.offset=[2,0,0];
  assert.equal(scanPanorama(map,group,group),undefined);
});

test('the photographic tour interpolates camera centres and preserves rigid axes',()=>{
  const a={basis:[[1,0,0],[0,1,0],[0,0,1]],offset:[0,1,2],scale:1};
  const c=Math.cos(.24),s=Math.sin(.24);
  const b={basis:[[c,0,s],[0,1,0],[-s,0,c]],offset:[.14,.96,2.02],scale:1.1};
  assert.deepEqual(blendPose(a,b,0).view,a.basis.flat());
  blendPose(a,b,1).view.forEach((value,i)=>assert(Math.abs(value-b.basis.flat()[i])<1e-9));
  const {view,eye,scale}=blendPose(a,b,.5,.15,-.12);
  assert.deepEqual(eye,[.07,.98,2.01]);
  assert.equal(scale,1.05);
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    const dot=[0,1,2].reduce((sum,k)=>sum+view[3*k+i]*view[3*k+j],0);
    assert(Math.abs(dot-Number(i===j))<1e-9);
  }
});

test('Guided parallax fills only the visual channel and never invents occluders',()=>{
  const camera={transform:{offset:[0,0,0],basis:[[1,0,0],[0,1,0],[0,0,1]],scale:2},
    focal:100,width:100,height:100};
  const grid=visibilityDepth({...camera,positions:[-.25,.25,-1,3,0,-1,0,0,1]});
  const k=32*128+32;
  assert.equal(grid[k],96);
  assert.equal(grid.filter(Boolean).length,1);
  const observed=projectionMask(grid),other=projectionMask(grid,false);
  assert.deepEqual([...observed.slice(k*4,k*4+4)],[96,192,0,255]);
  assert.deepEqual([...observed.slice(0,4)],[0,192,0,0]);
  assert.deepEqual([...other.slice(k*4,k*4+4)],[0,192,0,0]);
  assert.equal(grid.filter(Boolean).length,1);
  assert.deepEqual([...projectionMask(new Uint8Array(grid.length)).slice(0,4)],[0,96,0,0]);
});

test('Texture visibility retains the nearer sample regardless of mesh order or world scale',()=>{
  const transform={offset:[0,0,-1],basis:[[1,0,0],[0,1,0],[0,0,1]],scale:2};
  for(const [a,b] of [[-3,-5],[-5,-3]]){
    const depth=visibilityDepth({transform,positions:[0,0,a,0,0,b,0,0,2],uv:[.5,.5,.5,.5,.1,.1]});
    assert.deepEqual([...depth.filter(Boolean)],[128]);
  }
});
