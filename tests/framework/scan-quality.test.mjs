import originals from '../../packages/scene-capture/NativePhoto.cjs';
import {textureFile} from '../../packages/scene-capture/PhotoSurface.mjs';
import {mergeBurst} from '../../packages/scene-capture/PhotoBurst.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import quality from '../../packages/scene-capture/CaptureQuality.cjs';
import {refineSweep,refinementPlan,replaceSurfaces,relativeCamera} from '../../packages/scene-capture/RefineSweep.mjs';
import {fuseSweep,solveSweep} from '../../packages/scene-capture/SweepAlignment.mjs';
import {PhotoMap,reconstructedGroup,DepthMap,readDepth,depthBudget} from '../../packages/scene-capture/PointFusion.mjs';

test('photo negotiation respects the sensor steps and the decoded area limit',async()=>{
  const axis=max=>({min:240,max,step:16});
  assert.equal(quality.photoSize({}),undefined);
  const request=quality.photoSize({imageWidth:axis(12000),imageHeight:axis(9000)});
  assert.ok(request.imageWidth*request.imageHeight<=64000000);
  assert.ok(request.imageWidth>9000&&request.imageWidth%16===0&&request.imageHeight%16===0);
  assert.deepEqual(quality.photoSize({imageWidth:axis(8000),imageHeight:axis(6000)}),{imageWidth:8000,imageHeight:6000});
  let calls=0;
  const sensor={takePhoto(options){
    calls++;
    if(options)throw new DOMException('Unsupported pair','OverconstrainedError');
    return 'native';
  }};
  assert.equal(await quality.requestPhoto(sensor,request),'native');
  assert.equal(calls,4);
  assert.equal(await quality.requestPhoto(sensor,request),'native');
  assert.equal(calls,5);
  await assert.rejects(quality.requestPhoto({takePhoto(){throw new DOMException('No','NotAllowedError');}},request),{name:'NotAllowedError'});
});

// Two fixed textured planes at distances 1 and 2. The full exposure has
// real fine-scale features in addition to the texture in the preview.
function exposure(position,scale=1){
  const width=320*scale,height=240*scale,data=new Uint8ClampedArray(4*width*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const fg=x/scale+position*12>=95&&x/scale+position*12<217&&y/scale>=23&&y/scale<196;
    const X=x+scale*position*(fg?12:6);
    let k=Math.imul(Math.floor(X/scale),374761393)+Math.imul(Math.floor(y/scale),668265263);
    k=Math.imul(k^(k>>>13),1274126177);
    const p=4*(x+width*y),l=40+((k^(k>>>16))&159)+(scale===1?0:((X+7*y)%17)-8);
    data[p]=fg?l:40;data[p+1]=l;data[p+2]=fg?30:l;data[p+3]=255;
  }
  return {width,height,data};
}

test('automatic capture holds clipped frames and relative loss of fine detail',()=>{
  const frame=exposure(0);
  const sharp=quality.inspectFrame(frame);
  assert.equal(quality.retryPhoto(sharp),'');
  assert.match(quality.retryPhoto({...sharp,edge:sharp.edge*.4,focus:sharp.focus*.5},sharp),/nitidez/);
  frame.data.fill(255);
  assert.match(quality.retryPhoto(quality.inspectFrame(frame)),/saturadas/);
  frame.data.fill(0);
  assert.match(quality.retryPhoto(quality.inspectFrame(frame)),/Sombras/);
});

test('relative poses convert the Y and Z axes and use the reference depth unit',()=>{
  const a={offset:[0,0,0],basis:[[1,0,0],[0,1,0],[0,0,1]],scale:2};
  const b={offset:[1,.2,-.8],basis:[[0,-1,0],[1,0,0],[0,0,1]],scale:3};
  const {R,t}=relativeCamera(a,b);
  assert.deepEqual(R.map(row=>row.map(v=>v||0)),[[0,-1,0],[1,0,0],[0,0,1]]);
  assert.deepEqual(t,[-.1,-.5,-.4]);
});

test('the dense pass checks original detail without re-solving the route or duplicating the previous surface',async()=>{
  const photos=[-2,-1,0,1,2],frames=photos.map(i=>exposure(i));
  const base=await fuseSweep(solveSweep(frames),frames,photos.map(()=>10),i=>frames[i]);
  const plan=refinementPlan(base),progress=[];
  const before=new PhotoMap().sync(reconstructedGroup(base.groups[0])).size;
  assert.equal(plan[0].surfaces[0].positions,undefined);
  const changes=await refineSweep(plan,i=>exposure(photos[i],3),p=>progress.push(p));
  assert.ok(changes.length>=3);
  assert.equal(progress.filter(p=>p.preview).length,changes.length);
  const refined=replaceSurfaces(base,changes);
  assert.equal(refined.registration,base.registration);
  assert.ok(base.groups.flat().every(m=>!m.refined));
  const after=new PhotoMap().sync(reconstructedGroup(refined.groups[0])).size;
  assert.ok(after>before);
  for(const {mesh} of changes){
    assert.ok(mesh.blended>300&&mesh.width===960);
    assert.ok(mesh.triangles.every(i=>i<mesh.count));
    assert.ok(mesh.count<=62500&&mesh.positions.every(Number.isFinite));
    const near=[],far=[];
    for(let k=0;k<mesh.count;k++){
      if(!mesh.observed[k])continue;
      const u=mesh.uv[2*k],v=mesh.uv[2*k+1];
      if(v<.3||v>.7)continue;
      if(u>.45&&u<.55)near.push(-mesh.positions[3*k+2]);
      if(u>.82&&u<.9)far.push(-mesh.positions[3*k+2]);
    }
    const mid=a=>a.sort((x,y)=>x-y)[a.length>>1];
    const ratio=mid(far)/mid(near);
    assert.ok(Math.abs(ratio-2)<.14,'Depth ratio '+ratio);
  }
  assert.deepEqual(await refineSweep(plan,i=>frames[i]),[]);
  const blank=exposure(0,3);blank.data.fill(120);
  assert.deepEqual(await refineSweep(plan,()=>blank),[]);
  assert.throws(()=>replaceSurfaces(base,[]),/conserva/);
});

test('temporal depth fusion damps axial jitter without moving edges or ignoring camera translation',()=>{
  const frame=(z,d)=>readDepth({getDepthInMeters:d},[1,0,0,0,0,1,0,0,0,0,-1,-1,0,0,-.2,0],
    [1,0,0,0,0,1,0,0,0,0,1,0,0,0,z,1],1,32);
  const map=new DepthMap();
  map.integrate(frame(0,()=>2));
  assert.ok(map.integrate(frame(-.1,()=>1.92)).accepted>700);
  // The world plane is at -2, the new observation at -2.02.
  const z=map.positions[2];
  assert.ok(z> -2.015&&z< -2.009);
  const edge=new DepthMap();
  edge.integrate(frame(0,u=>u<.5?2:4));
  edge.integrate(frame(0,()=>2.02));
  const values=Array.from({length:edge.size},(_,i)=>-edge.positions[i*3+2]);
  assert.ok(values.length<500&&values.length>300);
  assert.ok(values.every(v=>v>=2&&v<2.021));
  assert.ok(values.some(v=>v>2.019));
  assert.equal(depthBudget(144,4),168);
  assert.equal(depthBudget(216,4),216);
  assert.equal(depthBudget(144,10),144);
  assert.equal(depthBudget(144,18),120);
  assert.equal(depthBudget(96,28),96);
});

test('a refined cloud blends coplanar colours, rejects foreground occlusion and preserves the exported bytes',async t=>{
  const {pointView}=await import('../../apps/public-viewer/LivePointCloud.js');
  let render,pixels;
  for(const [key,value] of Object.entries({
    ResizeObserver:class{observe(){}disconnect(){}},devicePixelRatio:1,
    requestAnimationFrame:fn=>{render=fn;return 1;},cancelAnimationFrame:()=>{}
  })){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{value,configurable:true});
    t.after(()=>{if(old)Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  const view=pointView({clientWidth:16,clientHeight:16,getContext:()=>({
    createImageData:(w,h)=>({width:w,height:h,data:new Uint8ClampedArray(w*h*4)}),
    putImageData:image=>{pixels=image.data;}
  })});
  const frame={focal:12,width:16,height:16};
  const rgb=Uint8Array.of(255,0,0,0,0,255,0,255,0);
  const map={size:3,refined:true,positions:Float32Array.of(0,0,-1,0,0,-1,0,0,-2),rgb};
  const center=() => [...pixels.slice(4*136,4*137)];
  view.set(map,frame);render();
  assert.deepEqual(center(),[128,0,128,255]);
  map.positions[8]=-.5;
  view.set(map,frame);render();
  assert.deepEqual(center(),[0,255,0,255]);
  assert.deepEqual([...rgb],[255,0,0,0,0,255,0,255,0]);
  view.dispose();
});

function burstExposure(dx,dy,gain=1){
  const width=320,height=240,data=new Uint8ClampedArray(4*width*height);
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const x=i-dx,y=j-dy;
    const v=120+32*Math.sin(x*.31+y*.25)+21*Math.cos(y*.94-x*.17)+
      24*Math.cos(y*.12+x*.78)+19*Math.sin(.004*x*y)+11*Math.sin(1.75*x+.52*y);
    const p=4*(j*width+i);
    data[p]=data[p+1]=data[p+2]=gain*v;
    data[p+3]=255;
  }
  return {data,width,height};
}
test('four independent sample phases recover detail, repeated exposures cannot invent resolution',()=>{
  const first=burstExposure(0,0);
  const burst=mergeBurst([first,burstExposure(.5,0),burstExposure(0,.5),burstExposure(.5,.5)]);
  assert.equal(burst?.factor,2);
  assert.equal(burst.width,first.width*2);
  assert.equal(burst.bracket,false);
  assert.equal(mergeBurst([first,first,first,first]),undefined);
  assert.equal(mergeBurst([first,burstExposure(-18,-12),first,burstExposure(0,.5)]),undefined);
  const truth=burstExposure(-.25,-.25);
  let base=0,refined=0;
  for(let y=12;y<220;y++)for(let x=12;x<300;x++){
    const k=4*(320*y+x),p=first.data;
    const bilinear=(9*p[k]+3*p[k+4]+3*p[k+1280]+p[k+1284])/16;
    const value=burst.data[4*((2*y+1)*640+2*x+1)];
    base+=(bilinear-truth.data[k])**2;
    refined+=(value-truth.data[k])**2;
  }
  assert.ok(refined<base,'squared error ratio '+refined/base);
});

test('exposure fusion checks actual brightness, restores settings after failure and does not require HDR support',async()=>{
  const a=burstExposure(0,0),dark=burstExposure(0,0,.68),bright=burstExposure(0,0,1.3);
  const calls=[],track={readyState:'live',getCapabilities:()=>({exposureCompensation:{min:-2,max:2,step:.5}}),
    getSettings:()=>({exposureCompensation:.5}),applyConstraints:async c=>calls.push(c.advanced[0].exposureCompensation)};
  const photos=[a,a,dark,bright];
  const frames=await quality.burstFrames(track,()=>photos.shift(),async()=>{});
  assert.deepEqual(calls,[-.5,1.5,.5]);
  const merged=mergeBurst(frames);
  assert.equal(merged?.bracket,true);
  assert.equal(merged.factor,1);
  calls.length=0;
  await assert.rejects(quality.burstFrames(track,()=>a,async change=>{if(change)throw Error('Stopped');}),/Stopped/);
  assert.deepEqual(calls,[-.5,.5]);
  assert.equal((await quality.burstFrames({},()=>a,async()=>{})).length,4);
});

test('native still retries one axis at a time, then keeps the successful combination until the device changes',async()=>{
  const calls=[],settings={imageWidth:8000,imageHeight:6000};
  const sensor={async takePhoto(opts){
    calls.push(opts);
    if(opts?.imageHeight)throw new DOMException('size','OverconstrainedError');
    return 'camera-original';
  }};
  assert.equal(await quality.requestPhoto(sensor,settings),'camera-original');
  assert.equal(await quality.requestPhoto(sensor,settings),'camera-original');
  assert.deepEqual(calls,[settings,{imageWidth:8000},{imageWidth:8000}]);
  await assert.rejects(quality.requestPhoto(sensor,settings,()=>false),{name:'AbortError'});
  assert.equal(calls.length,3);
});

test('original JPEG keeps its scans and dimensions, excluding metadata between scans, EXIF and the trailer',async()=>{
  const sof='ffc2000b0817701f4001011100',sos='ffda0002',scan='bb11ff00bbffd101';
  const comment='fffe00076162636465',gps='ffe100084750532d5141';
  const file=new Blob([Buffer.from('ffd8'+gps+sof+sos+scan+comment+sos+scan+'ffd9aabbcc','hex')],{type:'image/jpeg'});
  const signal=new AbortController().signal;
  const {width,height}=await originals.photoInfo(file);
  assert.deepEqual([width,height],[8000,6000]);
  const texture=await textureFile(file,Infinity,signal);
  assert.equal(texture.type,'image/jpeg');
  assert.equal(Buffer.from(await texture.arrayBuffer()).toString('hex'),'ffd8'+sof+sos+scan+sos+scan+'ffd9');
  assert.ok(Buffer.from(await file.arrayBuffer()).toString('hex').includes(gps));
  const truncated=file.slice(0,file.size-6);
  await assert.rejects(textureFile(truncated,Infinity,signal),/verificar/);
  await assert.rejects(textureFile(file,Infinity,AbortSignal.abort()),{name:'AbortError'});
});

test('rotated photos report the display dimensions and require a pixel rotation before sanitizing',async()=>{
  const exif='45786966000049492a0008000000010012010300010000000600000000000000';
  const data=Buffer.from('ffd8ffe10022'+exif+'ffc0000b0817701f4001011100ffda000200ffd9','hex');
  const meta=await originals.photoInfo(new Blob([data]));
  assert.equal(meta.recode,true);
  assert.deepEqual([meta.width,meta.height],[6000,8000]);
  assert.equal(originals.inspect(data,true).rotate,6);
  assert.equal(originals.valid({width:12000,height:9000}),false);
  await assert.rejects(originals.photoInfo(new Blob([Buffer.from('not a jpeg')])),/JPG/);
});

test('native export reports subsampling by the decoder and releases the bitmap',async t=>{
  let closed=false;
  const bitmap={width:4000,height:3000,close(){closed=true;}};
  const old=globalThis.createImageBitmap;
  globalThis.createImageBitmap=async()=>bitmap;
  t.after(()=>{if(old)globalThis.createImageBitmap=old;else delete globalThis.createImageBitmap;});
  await assert.rejects(originals.decodePhoto(new Blob(),Infinity,{width:8000,height:6000}),/ZIP original/);
  assert(closed);
});

test('native PNG keeps its original pixel data without a hidden conversion to JPEG',async()=>{
  const header='89504e470d0a1a0a0000000d494844520000100000000c00080200000000000000';
  const data='0000000349444154000102000000000000000049454e4400000000';
  const file=new Blob([Buffer.from(header+'000000037445587447505300000000'+data,'hex')],{type:'image/png'});
  const pixels=await textureFile(file,Infinity,new AbortController().signal);
  assert.equal(pixels.type,'image/png');
  assert.equal(Buffer.from(await pixels.arrayBuffer()).toString('hex'),header+data);
});
