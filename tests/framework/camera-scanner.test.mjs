import test from 'node:test';
import assert from 'node:assert/strict';
import {crc32} from 'node:zlib';
import {archive} from '../../packages/render-three/workers/GaussianReader.mjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import inspector from '../../packages/tools/editor/src/ScanInspector.cjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';

import {previewDepth,previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';

import {cameraTrack,coverageHint,packWindow,registration,routeProgress,windows,worldPoints} from '../../packages/scene-capture/ScanRoutes.mjs';

const {assess,trackPatches}=scanner;
const {project,raster,nearest,measure,csv}=inspector;
const camera={width:400,height:300,eye:[1,2,3],right:[1,0,0],up:[0,1,0],forward:[0,0,-1],intrinsics:[220,225,200,150]};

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
