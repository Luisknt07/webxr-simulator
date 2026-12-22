import {identity,pyramid,reconstruct,toScene,colorsFor} from '../../packages/scene-capture/ScanStructure.mjs';
import {depthField,projectSeeds,checkDepth,densify,consensusDepth} from '../../packages/scene-capture/DenseDepth.mjs';
import originals from '../../packages/scene-capture/NativePhoto.cjs';
import {textureFile} from '../../packages/scene-capture/PhotoSurface.mjs';
import {mergeBurst} from '../../packages/scene-capture/PhotoBurst.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import quality from '../../packages/scene-capture/CaptureQuality.cjs';
import {refineSweep,refinementPlan,replaceSurfaces,refinedGeometry,relativeCamera} from '../../packages/scene-capture/RefineSweep.mjs';
import {fuseSweep,solveSweep,captureField,integrateSurface} from '../../packages/scene-capture/SweepAlignment.mjs';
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

// Render two intersecting fields of view of sloped planes analytically.
// A translating pinhole camera sees different occlusions to the left and right.
function planeImages(width=480,height=300){
  const f=Math.max(width,height)*.85;
  const pixel=(x,y,plane)=>{
    const seed=plane?34:7;
    return Math.round(126+28*Math.sin(x*.73+y*.25+seed)+21*Math.cos(y*.39+x*.27+seed)+16*Math.cos(x*.29-y*.63)+14*Math.sin(y*.14-x*.32)*Math.sin(x*.06)+12*Math.sin(x*.052+y*.17));
  };
  const foreground=(x,y)=>x>=width*.35&&x<width*.7&&y>=height*.2&&y<height*.86;
  const inv=(x,near)=>near?1.32+.5*(x/width-.5):.67-.18*(x/width-.5);
  function frame(tx){
    const data=new Uint8ClampedArray(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const u=x-f*tx*inv(x,true)/(1+f*tx*.5/width);
      const near=foreground(u,y);
      const coord=near?u:x-f*tx*inv(x,false)/(1-f*tx*.18/width);
      const value=pixel(coord,y,near);
      const k=4*(x+width*y);
      data[k]=data[k+1]=data[k+2]=value;
      data[k+3]=255;
    }
    return {width,height,data};
  }
  return {frame,inv,foreground,f};
}

test('subpixel depths follow sloping surfaces and keep a distinct foreground on a denser grid',()=>{
  const width=480,height=300;
  const {frame,inv,foreground,f}=planeImages(width,height);
  const side=t=>({t:[t,0,0],R:identity(),image:pyramid(frame(t))[0]});
  const pair={left:side(-.041),right:side(.032),samples:[{d:.6},{d:.7},{d:1.4}]};
  const mesh=reconstruct(pyramid(frame(0))[0],pair,f/width,32000);
  assert.ok(mesh.count<65536&&mesh.coverage>.84);
  const errors=[],edges=[];
  for(let i=0;i<mesh.count;i++){
    if(!mesh.observed[i])continue;
    const x=Math.round(mesh.uv[2*i]*width-.5),y=Math.round(mesh.uv[2*i+1]*height-.5);
    const e=Math.abs(-mesh.positions[3*i+2]*inv(x,foreground(x,y))-1);
    if(y>height*.23&&y<height*.82&&Math.min(Math.abs(x-width*.35),Math.abs(x-width*.7))<8)edges.push(e);
    else errors.push(e);
  }
  const p90=values=>values.sort((a,b)=>a-b)[Math.floor(values.length*.9)];
  assert.ok(errors.length+edges.length>28000&&edges.length>=300);
  assert.ok(p90(errors)<.006&&p90(edges)<.015);
  assert.ok(errors.filter(e=>e>.07).length<errors.length*.005);
  assert.ok(mesh.triangles.every(i=>i<mesh.count));
});

test('joint reprojection reduces actual depth error on tilted planes without filling across the silhouette',()=>{
  const w=480,h=300,{frame,inv,foreground,f}=planeImages(w,h);
  const shifts=[0,-.034,.03,-.067,.07,-.092,.096];
  const images=shifts.map(x=>{
    const source=frame(x);
    return {image:pyramid(source)[0],rgba:source.data};
  });
  // Each field uses a different stereo pair. The analytical depth function
  // is used only for scoring, never as an input to the matcher.
  const sides=[[1,2],[3,0],[0,4],[5,1],[2,6],[3,1],[4,2]];
  const surfaces=shifts.map((x,index)=>{
    const view=j=>({t:[shifts[j]-x,0,0],R:identity(),image:images[j].image});
    const [a,b]=sides[index];
    const mesh=reconstruct(images[index].image,{
      samples:[{d:.6},{d:.7},{d:1.4}],left:view(a),right:view(b)
    },f/w,32000);
    mesh.index=index;mesh.rgb=colorsFor(mesh,images[index].rgba);
    return toScene(mesh,{scale:1,offset:[-x,0,0],basis:identity()});
  });
  const fields=surfaces.map((m,i)=>captureField(m,images[i]));
  const source=surfaces[0],base=structuredClone(source);
  const before=fields.map(view=>view.depth.slice());
  checkDepth(base,fields);
  const merged=integrateSurface(source,fields[0],fields);
  checkDepth(merged,fields);
  fields.forEach((view,i)=>assert.deepEqual(view.depth,before[i]));
  function errors(mesh){
    const observed=[],inferred=[];
    for(let i=0;i<mesh.count;i++){
      const x=Math.round(mesh.uv[2*i]*w-.5),y=Math.round(mesh.uv[2*i+1]*h-.5);
      const relative=Math.abs(-mesh.positions[3*i+2]*inv(x,foreground(x,y))-1);
      (mesh.observed[i]?observed:inferred).push(relative);
    }
    observed.sort((a,b)=>a-b);
    return {p50:observed[observed.length>>1],p95:observed[Math.floor(observed.length*.95)],
      measured:observed.length,outliers:observed.filter(v=>v>.07).length,inferred};
  }
  const a=errors(base),b=errors(merged);
  assert.ok(b.measured>1.04*a.measured);
  assert.ok(b.p50<.75*a.p50&&b.p95<.006&&b.p95<a.p95);
  assert.ok(b.outliers<=a.outliers&&b.inferred.length>0&&b.inferred.every(e=>e<.07));
  assert.ok(merged.triangles.every(i=>i<merged.count)&&merged.positions.every(Number.isFinite));
});

test('planar interpolation cannot cast a vote, fill an occluder or pass for a third viewpoint',()=>{
  const cols=60,rows=60,w=128,h=128;
  const field=(index,x)=>{
    const depth=new Float32Array(cols*rows).fill(1);
    for(let j=20;j<40;j++)depth.fill(0,j*cols+20,j*cols+40);
    return {index,width:w,height:h,focal:112,cols,rows,spacing:2,depth,
      transform:{basis:identity(),scale:1,offset:[x,0,0]},
      image:{w,h,gray:new Uint8Array(w*h).fill(110)},rgb:new Uint8Array(cols*rows*3).fill(110)};
  };
  const a=field(0,0),b=field(1,.05),c=field(2,-.05),k=30*cols+30;
  assert.equal(consensusDepth(a,[a,b,field(3,.05001)]),undefined);
  const patch=consensusDepth(a,[a,b,c]);
  assert.equal(patch.measured[k],0);
  assert.equal(patch.surface[k],1);
  assert.deepEqual(a.depth,patch.measured);
  b.image.gray.fill(200);c.image.gray.fill(200);
  assert.equal(consensusDepth(a,[a,b,c]).surface[k],0);
});

test('cross-view checks exclude filled depths, protect occlusions and compact contradicted geometry',()=>{
  const transform={scale:1,offset:[0,0,0],basis:identity()};
  const mesh={index:0,transform,width:26,height:26,cols:9,rows:9,spacing:2,focal:24,count:81,
    observed:new Uint8Array(81).fill(1),grid:new Float32Array(81).fill(1),
    positions:new Float32Array(243),rgb:new Uint8Array(243),uv:new Float32Array(162)};
  const faces=[];
  mesh.grid[40]=2; // in front of two independently visible surfaces
  mesh.grid[42]=.5; // behind both, so the other views cannot reject it
  mesh.observed[60]=0;
  for(let i=0;i<81;i++){
    const x=4+2*(i%9),y=4+2*Math.floor(i/9),z=1/mesh.grid[i];
    mesh.uv.set([(x+.5)/26,(y+.5)/26],2*i);
    mesh.positions.set([(x-13)*z/24,(13-y)*z/24,-z],3*i);
    if(i%9<8&&i<72)faces.push(i,i+9,i+1,i+1,i+9,i+10);
  }
  mesh.triangles=Uint16Array.from(faces);
  const field=depthField(mesh);
  assert.equal(field.depth[60],0);
  const other=[-1,1].map(index=>({...field,index,depth:new Float32Array(81).fill(2),
    transform:{...transform,scale:2,offset:[.015*index,0,0]}}));
  const seeds=projectSeeds(other,transform,0,26,26,24,2);
  assert.equal(seeds.grid[40],1);
  const partial=structuredClone(mesh);
  checkDepth(partial,other.slice(0,1));
  assert.equal(partial.grid[40],2);
  const repeated=structuredClone(mesh);
  checkDepth(repeated,[other[0],{...other[0],index:4}]);
  assert.equal(repeated.grid[40],2,'the same viewpoint cannot be two contradicting votes');
  checkDepth(mesh,other);
  assert.equal(mesh.count,80);
  assert.equal(mesh.grid[40],0);
  assert.equal(mesh.grid[42],.5);
  assert.equal(mesh.measured,79);
  assert.ok(mesh.confirmed>40&&mesh.confirmed<mesh.measured);
  assert.equal(mesh.rgb.length,mesh.count*3);
  assert.equal(mesh.positions.length,mesh.count*3);
  assert.equal(mesh.uv.length,mesh.count*2);
  assert.ok(mesh.triangles.every(i=>i<mesh.count));
  assert.equal(depthField(mesh).depth[60],0);
  // Even an excellent 3D prior must not grow a cloud in an empty image.
  const blank={w:26,h:26,gray:new Uint8Array(26*26).fill(127)};
  const view={image:blank,t:[.1,0,0],R:identity()};
  const source={...seeds,grid:new Float32Array(81)};
  assert.ok(!densify(blank,[view,view],24,source,source,seeds).some(Boolean));
});

test('a registered map preserves late cameras beyond the live preview budget without merging holes',()=>{
  const parts=Array.from({length:4},(_,frame)=>{
    const count=56000,positions=new Float32Array(3*count),rgb=new Uint8Array(3*count);
    const observed=new Uint8Array(count).fill(1);
    observed[0]=0;
    for(let i=0;i<count;i++){
      positions[3*i]=(i%280)*.01;
      positions[3*i+1]=Math.floor(i/280)*.01;
      positions[3*i+2]=-1-frame;
    }
    return {positions,rgb,observed};
  });
  const photos=new PhotoMap();
  const first=photos.sync(reconstructedGroup(parts.slice(0,3)));
  assert.equal(first.size,3*55999);
  const complete=photos.sync(reconstructedGroup(parts));
  assert.equal(complete.size,4*55999);
  assert.equal(complete.positions[complete.size*3-1],-4);
  assert.equal(photos.sync(reconstructedGroup(parts)),complete);
  assert.equal(complete.lookup.size,0);
});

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
  const output=refinedGeometry(plan[0],changes,0);
  assert.equal(output.length,base.groups[0].length);
  for(let i=0;i<output.length;i++){
    assert.equal(output[i].index,refined.groups[0][i].index);
    assert.ok(output[i].positions.every(Number.isFinite));
  }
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
