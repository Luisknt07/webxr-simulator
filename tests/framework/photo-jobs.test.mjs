import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Writable} from 'node:stream';
import {once} from 'node:events';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import pipeline from '../../apps/api/server/photo-jobs.js';
import stations from '../../packages/scene-capture/CaptureStations.cjs';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';

import * as THREE from 'three';
import {PhotoStops,calibratedLens,frameLens} from '../../packages/render-three/src/PhotoStops.js';
import {decodeTourImage} from '../../packages/render-three/src/PanoramaTexture.js';

test('leaving a view cancels only in-flight photographs and leaves decoded textures intact',async t=>{
  const original=globalThis.Image;
  t.after(()=>{if(original)globalThis.Image=original;else delete globalThis.Image;});
  const detached=[];
  globalThis.Image=class {
    decode(){return this.src==='complete'?Promise.resolve():new Promise((_,reject)=>{this.cancel=reject;});}
    removeAttribute(name){assert.equal(name,'src');detached.push(this.src);this.cancel(new DOMException('cancelled','AbortError'));}
  };
  const controller=new AbortController();
  const loaded=await decodeTourImage('complete',controller.signal);
  const pending=decodeTourImage('pending',controller.signal);
  controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  await assert.rejects(decodeTourImage('never-started',controller.signal),{name:'AbortError'});
  assert.equal(loaded.src,'complete');
  assert.deepEqual(detached,['pending']);
});

test('All corners stay inside the calibrated image when leveling roll on desktop, mobile and 8K',()=>{
  for(const aspect of [16/9,1,9/19.5])for(const angle of [0,.09,.6,Math.PI/2]){
    const camera={aspect,updateProjectionMatrix(){}};
    const c=Math.cos(angle),s=Math.sin(angle);
    const lens=calibratedLens({lens:[.49,.36],photo:{right:[c,s,0],up:[-s,c,0]}});
    frameLens(camera,lens);
    const t=Math.tan(camera.fov*Math.PI/360);
    for(const x of [-aspect*t,aspect*t])for(const y of [-t,t]){
      assert(Math.abs(c*x+s*y)/lens[0]<=.920001);
      assert(Math.abs(c*y-s*x)/lens[1]<=.920001);
    }
    frameLens(camera);assert.equal(camera.fov,52);
  }
});

test('Panorama transitions register both axes, free the previous GPU texture and never overlay stereo',()=>{
  const depth={radius:4,grid:Buffer.alloc(2048,128).toString('base64')};
  const view=(x,right)=>({lens:[1.5,.9],pos:[x,0,0],photo:{right,up:[0,1,0],sphere:true,depth}});
  const a=view(0,[1,0,0]),b=view(1,[0,0,1]);
  const e={camera:new THREE.PerspectiveCamera(),scene:new THREE.Scene(),points:{visible:true},
    settings:{views:[a,b],up:'y',finish:'auto',style:'rgb',cuts:[],clip:[0,0,0,1,1,1]}};
  const stops=new PhotoStops(e);
  let disposed=0;
  const texture=()=>{
    const t=new THREE.Texture();t.addEventListener('dispose',()=>disposed++);return t;
  };
  stops.view=a;stops.connect(a,texture());stops.update(.5);assert(stops.coversViewport);
  stops.load=()=>{stops.uniforms.arrival.value=texture();};
  e.motion=()=>{};
  const passage=stops.beginPassage(b,e.motion);
  passage.progress=.5;e.camera.position.x=.5;stops.update(.1);
  assert(Math.abs(stops.uniforms.dissolve.value-.5)<.00001);
  assert(stops.uniforms.correctDepth.value);assert.equal(stops.uniforms.departureOffset.value.x,.125);
  assert.equal(stops.uniforms.arrivalOffset.value.z,-.125);
  const forward=new THREE.Vector3(1,0,0).applyMatrix3(stops.uniforms.arrivalAxes.value);
  assert(forward.distanceTo(new THREE.Vector3(0,0,1))<1e-8);
  e.camera.position.x=1;e.motion=null;stops.update(.05);
  assert.equal(stops.uniforms.ranges.value,null);
  assert.equal(stops.view,b);assert.equal(disposed,1);assert.equal(stops.mesh.visible,true);
  e.motion=()=>{};stops.beginPassage(a,e.motion);
  e.xr={};stops.update(.05);assert(!stops.mesh.visible);assert(!stops.coversViewport);assert.equal(disposed,3);
  stops.dispose();assert(!e.scene.children.length);
});

const {imageType,pixelsOnly,fittedRoute,createPhotoJobs}=pipeline;
const jpeg=Buffer.from('ffd8ffe1000645786966ffc0000b080300040001011100ffda0002ffd9','hex');

test('Photo headers bound decoded size and corrected files discard embedded metadata',()=>{
  assert.equal(imageType(jpeg),'jpg');
  assert.equal(pixelsOnly(jpeg,'jpg').toString('hex'),'ffd8ffc0000b080300040001011100ffda0002ffd9');
  assert.throws(()=>imageType(Buffer.from('not an image')),e=>e.status===400);
  assert.throws(()=>imageType(Buffer.from([255,216,255,255,255])),e=>e.status===400);
  const png=Buffer.alloc(33);
  Buffer.from('89504e470d0a1a0a0000000d49484452','hex').copy(png);
  png.writeUInt32BE(8192,16);png.writeUInt32BE(4096,20);
  assert.equal(imageType(png,true),'png');
  assert.throws(()=>imageType(jpeg,true),/2:1/);
  png.writeUInt32BE(8192,20);
  assert.throws(()=>imageType(png),e=>e.status===400);
});

test('Calibrated stops survive normalization, require real project images and orthogonal axes',()=>{
  const view={name:'Sala',pos:[0,0,0],target:[0,0,-1],lens:[.6,.35],
    photo:{asset:'kitchen',right:[1,0,0],up:[0,1,0]}};
  const normalize=(v)=>cloud.normalize({asset:'capture',up:'y',views:[v]});
  const level={pointCloud:normalize(view)},assets=new Map([['capture','field.ply']]);
  assert.deepEqual(level.pointCloud.views[0],view);
  assert.throws(()=>cloud.validate(level,assets),/fotografía/);
  assets.set('kitchen','stop.jpg');cloud.validate(level,assets);
  assert.throws(()=>normalize({...view,lens:[0,.35]}));
  assert.throws(()=>normalize({...view,photo:{...view.photo,up:[1,0,0]}}));
  assert.throws(()=>normalize({...view,photo:{...view.photo,asset:'../input.jpg'}}));
});

test('Calibrated spherical stops validate all media, including ambience, against project files',()=>{
  const view={name:'Vestíbulo',pos:[0,0,0],target:[0,0,-1],lens:[1.5,.9],
    photo:{asset:'room',right:[1,0,0],up:[0,1,0],sphere:true},
    cards:[{kind:'video',title:'Entrada',video:'film',image:'img',body:'Voz',audio:'voice',url:'https://example.org/'}],
    ambience:{source:'file',asset:'sound',volume:.4,loop:false,rate:1.2}};
  const normalize=v=>cloud.normalize({asset:'capture',views:[v]});
  const level={pointCloud:normalize(view)};
  assert.deepEqual(level.pointCloud.views[0],view);
  const assets=new Map([['capture','walk.ply'],['room','sphere.jpg'],['img','image.webp'],['film','movie.webm'],['voice','audio.mp3'],['sound','air.ogg']]);
  cloud.validate(level,assets);
  for(const id of ['film','img','voice','sound']){
    const missing=new Map(assets);
    missing.delete(id);
    assert.throws(()=>cloud.validate(level,missing));
  }
  const [card]=view.cards;
  assert.throws(()=>normalize({...view,cards:[{...card,url:'http://test.invalid'}]}),/HTTPS/);
  assert.throws(()=>normalize({...view,cards:Array(13).fill(card)}),/12 fichas/);
  assert.throws(()=>normalize({...view,photo:{...view.photo,sphere:1}}));
  const depth={radius:2,grid:Buffer.alloc(2048,128).toString('base64')};
  assert.deepEqual(normalize({...view,photo:{...view.photo,depth}}).views[0].photo.depth,depth);
  assert.throws(()=>normalize({...view,photo:{...view.photo,depth:{...depth,grid:'aaa'}}}));
  assert.throws(()=>normalize({...view,photo:{...view.photo,depth:{...depth,radius:0}}}));
});

function temporary(t){
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'studio-photos-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:4}));
  return folder;
}

test('The path uses the full PLY bounds, selects at most 24 stops and preserves the first and last cameras',async t=>{
  const fields='f_dc_0 f_dc_1 f_dc_2 opacity rot_0 rot_1 rot_2 rot_3 scale_0 scale_1 scale_2 x y z'.split(' ');
  const header=['ply','format binary_little_endian 1.0','element vertex 100',
    ...fields.map(k=>'property float '+k),'end_header',''].join('\n');
  const bytes=Buffer.alloc(100*fields.length*4);
  bytes.writeFloatLE(20,(fields.length+11)*4);
  const file=path.join(temporary(t),'model.ply');
  fs.writeFileSync(file,Buffer.concat([Buffer.from(header),bytes]));
  const poses=Array.from({length:80},(_,i)=>({index:i,eye:[i/10,0,0],forward:[0,0,-1],lens:[.5,.35]}));
  const result=await fittedRoute(file,poses);
  assert.equal(result.views.length,24);assert.equal(result.splats,100);
  const volume={label:'Sofá',center:[15,0,0],size:[4,3,2],yaw:90,views:2,support:13,kind:'object'};
  const scene=await fittedRoute(file,poses,false,[],[volume,{...volume,size:[-1,0,1]},{...volume,support:0}]);
  assert.deepEqual(scene.volumes,[{...volume,center:[.25,0,0],size:[.2,.15,.1],locked:false,visible:true}]);
  assert(!result.volumes);
  const mask={bits:Buffer.alloc(1728,85).toString('base64'),views:2};
  const segmented=await fittedRoute(file,poses,false,[],[{...volume,mask}]);
  assert.deepEqual(segmented.volumes[0].mask,{...mask,center:[.25,0,0],size:[.2,.15,.1],yaw:90,enabled:true});
  assert.deepEqual(result.views[0].pos,[-.5,0,0]);
  assert.deepEqual(result.views[0].target,[-.5,0,-.08]);
  assert.equal(result.views.at(-1).name,'Foto 80');
  assert.deepEqual(result.views.map(v=>v.name),result.frames.map(p=>'Foto '+(p.index+1)));
  const saved=cloud.normalize({asset:'capture',up:'y',views:result.views}).views;
  assert.equal(saved.length+saved.reduce((n,v)=>n+(v.cameraPath?v.cameraPath.length-2:0),0),80);
  const [start,next]=saved;
  assert.deepEqual(next.cameraPath[0],[...start.pos,0,0,-1]);
  const row=next.cameraPath[0];
  for(const bad of [[row],[row,[0,0,0,0,0,0],row],[row,[0,NaN,0,0,0,-1],row],Array(769).fill(row)]){
    assert.throws(()=>cloud.normalize({asset:'capture',views:[start,{...next,cameraPath:bad}]}));
  }
  const pin={label:'Silla',position:[0,1,-2],confidence:.96,views:[1,2,3],pinViews:[1,2],support:23};
  const tagged=await fittedRoute(file,poses,false,[pin,{...pin,position:[0,0,1]},
    {...pin,position:[Infinity,1,2]},{...pin,views:[1,1]}, {...pin,pinViews:[2,3]},
    {...pin,pinViews:[2,4]}, {...pin,label:'<script>'}, {...pin,support:3}]);
  const cards=tagged.views.flatMap(v=>v.cards||[]);
  assert.equal(cards.length,1);
  assert.equal(cards[0].title,'Silla');
  assert.deepEqual(cards[0].pin,[-.5,.05,-.1]);
  assert.deepEqual(cloud.normalize({asset:'capture',up:'y',views:tagged.views}).views[0].cards,cards);
  const calibrated=poses.map(p=>({...p,width:400,height:500,intrinsics:[120,120,200,250],right:[1,0,0],up:[0,1,0]}));
  const visible=await fittedRoute(file,calibrated,false,[pin,{...pin,position:[17,2,-2]}]);
  assert.deepEqual(visible.markers,[{view:0,index:0,uv:[.5,.38]}]);
  await assert.rejects(fittedRoute(file,[poses[0],poses[0]]),/Trayectoria/);
});

function service(t,run,installed=()=>true){
  const dataDir=temporary(t);
  const api=createPhotoJobs({
    store:{dataDir},studio:{requireEditor:req=>({id:req.user})},installed,run,
    json:(_,status,data)=>({status,...data}),readBody:async req=>req.data
  });
  t.after(()=>api.close());
  const send=(method,url='',data,user='alice',res={})=>api.handle({user,method,data,studioWriteGuard(){}},res,'/studio/photos'+url);
  return {send,dataDir};
}

test('ZIP and mobile photos retain camera directions after subsampling and keep route meridians separate',()=>{
  const route=n=>({
    photos:Array.from({length:18},(_,i)=>n+'-'+i),
    aims:Array.from({length:18},()=>[1,2]),
    spheres:Array.from({length:18},(_,i)=>[1,i*10,0,0,56,45])
  });
  const a=route('a'),b=route('b');
  b.spheres[17]=null;
  const {photos,orientations,originals}=stations.selectViews([a,b],13);
  assert.equal(originals,36);assert.equal(photos.length,13);
  assert.equal(orientations.at(-1),null);
  assert.equal(stations.validRows(orientations,13),true);
  for(const [i,file] of photos.slice(0,-1).entries()){
    const [route,index]=file.split('-');
    assert.deepEqual(orientations[i],[route==='a'?1:2,1,index*10,0,0,56,45]);
  }
  assert.equal(stations.selectViews([{photos:a.photos}],18).orientations,undefined);
});

test('Studio binds orientations to the submitted batch and never returns the raw guide to a browser',async t=>{
  let received;
  const {send}=service(t,async job=>{received=job.orientations;});
  assert.equal((await send('GET')).orientationVersion,1);
  const row=[1,2,-179.5,15,90,55.5,63],orientations=[row,row,null,row,row];
  const create=opts=>send('POST','',{profile:'standard',mode:'photo',output:'points',total:5,scan:true,orientations,...opts});
  for(const bad of [[],null,[row],Array(5).fill(null),Array(5).fill([0,...row.slice(1)]),
    Array(5).fill([1,1,12,95,0,49,60]),Array(5).fill([1,2,NaN,0,0,56,45]),Array(5).fill([...row,1])]){
    await assert.rejects(create({orientations:bad}),e=>e.status===400);
  }
  for(const opts of [{mode:'aerial'},{scan:false}])await assert.rejects(create(opts),e=>e.status===400);
  const job=await create({});
  assert.equal(job.orientations,undefined);
  for(let i=0;i<5;i++)await send('POST','/'+job.id+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  assert.deepEqual(received,orientations);
  const state=await send('GET','/'+job.id);
  assert.equal(state.orientations,undefined);
  await assert.rejects(send('GET','/'+job.id,undefined,'bob'),e=>e.status===404);
});

test('Studio only raises the perspective batch limit for an explicit long route',async t=>{
  const {send}=service(t,async()=>{});
  const {limits}=await send('GET');
  assert.equal(limits.room,640);
  assert.equal(limits.max,160);
  const create=opts=>send('POST','',{profile:'sweep',mode:'photo',total:640,longRoute:true,scan:true,...opts});
  for(const opts of [{total:641},{total:161,longRoute:false},{longRoute:'true'},{mode:'sphere'},{mode:'aerial'}])
    await assert.rejects(create(opts),e=>e.status===400);
  const job=await create({});
  assert.equal(job.total,640);
  assert.equal(job.state,'upload');
  await send('DELETE','/'+job.id);
});

test('IA multivista solo acepta perspectiva, GPU local habilitada y salida visual',async t=>{
  const {send}=service(t,async()=>{},type=>type!=='gaussian');
  const state=await send('GET');
  assert.equal(state.training,false);
  assert.equal(state.neural,true);
  const create=opts=>send('POST','',{profile:'neural',total:12,...opts});
  for(const opts of [{mode:'sphere'},{output:'points'},{total:4},{total:161}])
    await assert.rejects(create(opts),e=>e.status===400);
  await assert.rejects(create({profile:'standard'}),e=>e.status===503);
  const photo=await create({scan:true,sharedLens:true});
  assert.equal(photo.output,'gaussian');
  assert.equal(photo.profile,'neural');
  await send('DELETE','/'+photo.id);
  assert.equal((await create({mode:'aerial',total:160})).mode,'aerial');
  const offline=service(t,async()=>{},type=>type!=='neural');
  assert.equal((await offline.send('GET')).neural,false);
  await assert.rejects(offline.send('POST','',{profile:'neural',total:10}),e=>e.status===503);
});

test('3D selections require private model availability and perspective photos',async t=>{
  const req={total:7,mode:'photo',objects:true,profile:'standard'};
  const off=service(t,async()=>{},k=>k!=='objects');
  assert.equal((await off.send('GET')).objects,false);
  await assert.rejects(off.send('POST','',req),e=>e.status===503);
  const {send}=service(t,async()=>{},k=>k!=='sam3');
  const state=await send('GET');
  assert(state.objects&&!state.sam3);
  for(const bad of [{objects:'yes'},{mode:'sphere'},{mode:'aerial'}])
    await assert.rejects(send('POST','',{...req,...bad}),e=>e.status===400);
  assert.equal((await send('POST','',req)).status,201);
});

test('object analysis fails independently, keeps cancellation and rejects unverified model data',async t=>{
  const dir=temporary(t),job={dir,stats:{aligned:5},objects:true,sam3:false};
  const report={version:1,frames:5,detections:6,masked:0,samFailed:false,seconds:1.1,
    volumes:[{center:[0,0,0],size:[1,1,1],yaw:0,views:2,kind:'object',label:'Mesa',support:13}]};
  const write=async(_,program,args)=>{
    assert(!args.includes('--sam3'));
    fs.writeFileSync(path.join(dir,'objects.json'),JSON.stringify(report));
  };
  assert.deepEqual(await pipeline.detectVolumes(job,write),report.volumes);
  assert.equal(job.state,'objects');assert.equal(job.stats.objects.detections,6);
  for(const frames of [0,6,Infinity]){
    report.frames=frames;
    assert.deepEqual(await pipeline.detectVolumes(job,write),[]);
    assert(job.stats.objects.unavailable);
  }
  report.frames=5;report.masked=1;
  assert.deepEqual(await pipeline.detectVolumes(job,write),[]);
  job.cancelled=true;
  await assert.rejects(pipeline.detectVolumes(job,async()=>{throw Error();}),/interrumpido/);
});

test('Pi3X is opt-in, gated by both installations and separate from spherical and survey modes',async t=>{
  const request={profile:'pi3x',total:5};
  for(const absent of ['pi3x','neural']){
    const {send}=service(t,async()=>{},name=>name!==absent);
    assert.equal((await send('GET')).pi3x,false);
    await assert.rejects(send('POST','',request),e=>e.status===503);
  }
  const {send}=service(t,async()=>{},name=>name!=='gaussian');
  assert.equal((await send('GET')).pi3x,true);
  for(const other of [{mode:'sphere'},{output:'points'},{autoDetail:true},{total:4}])
    await assert.rejects(send('POST','',{...request,...other}),e=>e.status===400);
  const {id,profile}=await send('POST','',{...request,scan:true});
  assert.equal(profile,'pi3x');
  await assert.rejects(send('GET','/'+id+'/alternative'),e=>e.status===404);
  await send('DELETE','/'+id);
  assert.equal((await send('POST','',{...request,mode:'aerial'})).profile,'pi3x');
});

test('Depth comparison isolates both passes, preserves the baseline and never trains on estimates',async t=>{
  const dir=temporary(t);
  const a=path.join(dir,'tour.ply'),b=path.join(dir,'pi3x.ply');
  const base={model:'DA3-SMALL',selected:7,used:7,missing:[],observations:88,rawMedian:6,adjustedMedian:2,
    rawP90:12,adjustedP90:4,splats:1510,seconds:4,side:504};
  const pair={observations:86,cameras:7,tracks:21,median:[2,1],p90:[4,2],retained:99,lostViews:0,reason:'improved'};
  const make=()=>({dir,profile:'pi3x',output:'gaussian',stats:{aligned:7},file:a});
  async function check(patch={},fail){
    const job=make(),passes=[];
    await pipeline.visualModel(job,async (current,program,args)=>{
      const first=passes.length===0;
      passes.push(args.at(-1));
      if(!first&&fail){await fail(current);return;}
      const report=first?base:{...base,model:'Pi3X',pair:{...pair,...patch}};
      fs.writeFileSync(path.join(dir,first?'neural.json':'pi3x.json'),JSON.stringify(report));
      const fields='x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3';
      const header=['ply','format binary_little_endian 1.0','element vertex '+report.splats,
        ...fields.split(' ').map(field=>'property float '+field),'end_header',''].join('\n');
      fs.writeFileSync(first?a:b,Buffer.concat([Buffer.from(header),Buffer.alloc(56*report.splats)]));
    });
    assert.deepEqual(passes,['--baseline','--pi3x']);
    assert.equal(job.output,'gaussian');
    return job;
  }
  const chosen=await check();
  assert.equal(chosen.file,b);
  assert.equal(chosen.alternative,a);
  assert.equal(chosen.stats.neural.model,'Pi3X');
  assert.equal(chosen.stats.depthComparison.models.length,2);
  const tied=await check({reason:'baseline',median:[2,2]});
  assert.equal(tied.file,a);
  assert.equal(tied.alternative,b);
  for(const job of [await check({retained:10}),await check({observations:500}),
    await check({p90:[3,7]}),await check({},()=>{throw Error('CUDA');})]){
    assert.equal(job.stats.depthComparison.reason,'unavailable');
    assert.equal(job.stats.neural.model,'DA3-SMALL');
    assert.equal(job.file,a);
    assert.equal(job.alternative,undefined);
  }
  await assert.rejects(check({},job=>{job.cancelled=true;throw Error('cancel');}),/cancel/);
});

test('IA conserva la geometría CPU, rechaza informes incompletos y respeta la cancelación',async t=>{
  const dir=temporary(t);
  const newJob=()=>({profile:'neural',output:'gaussian',dir,file:path.join(dir,'tour.ply'),stats:{aligned:9}});
  const report={model:'DA3-SMALL',selected:9,used:8,missing:[6],observations:70,rawMedian:6,adjustedMedian:1,rawP90:12,adjustedP90:4,splats:20118,seconds:4};
  const run=async(job,program,args)=>{
    assert.equal(job.state,'neural');
    assert.equal(path.basename(program),'python.exe');
    assert.equal(path.basename(args.at(-1)),'neural_scan.py');
    fs.writeFileSync(path.join(dir,'neural.json'),JSON.stringify(report));
  };
  const job=newJob();
  await pipeline.visualModel(job,run);
  assert.deepEqual(job.stats.neural,report);
  assert.equal(job.output,'gaussian');
  const object={label:'Sofá',position:[1,2,3],views:[2,3,5],pinViews:[2,5],support:12,confidence:.93};
  report.vision={model:'Mask R-CNN v2',frames:9,objects:[object,{...object,pinViews:[4,5]}],flat:['Televisor','<img>']};
  const withMasks=newJob();
  await pipeline.visualModel(withMasks,run);
  assert.deepEqual(withMasks.stats.neural.vision.objects,[object]);
  assert.deepEqual(withMasks.stats.neural.vision.flat,['Televisor']);
  report.vision.frames=5;
  await pipeline.visualModel(withMasks,run);
  assert.equal(withMasks.stats.neural.vision.unavailable,true);
  assert.equal(withMasks.output,'gaussian');
  for(const task of [run,async()=>{throw Error('CUDA');}]){
    report.used=2;
    const fallback=newJob();
    await pipeline.visualModel(fallback,task);
    assert.equal(fallback.file,path.join(dir,'points.ply'));
    assert.equal(fallback.stats.neuralFailed,true);
    assert.equal(fallback.output,'points');
  }
  for(const flag of ['cancelled','timeout']){
    const stopped=newJob();
    await assert.rejects(pipeline.visualModel(stopped,async j=>{j[flag]=true;throw Error('stop');}),/stop/);
    assert.equal(stopped.output,'gaussian');
  }
});

test('IA compara el mismo conjunto y vuelve a entrenar la variante ganadora con todas las vistas',async t=>{
  const {send}=service(t,async()=>{});
  assert.equal((await send('GET')).neuralFit,true);
  const create=opts=>send('POST','',{profile:'neuralFit',total:15,...opts});
  for(const opts of [{mode:'sphere'},{output:'points'},{total:9},{autoDetail:1},{profile:'sweep',autoDetail:true}])await assert.rejects(create(opts),e=>e.status===400);
  assert.equal((await create({mode:'aerial'})).profile,'neuralFit');
  for(const [candidate,improved,winner] of [
    [[28.2,.86],[2,3],'seeded'],[[27,.86],[2,3],'dataset'],[[29,.84],[2,3],'dataset'],[[29,.86],[3,1],'dataset']
  ]){
    const dir=temporary(t),job={dir,profile:'neuralFit',output:'gaussian',stats:{aligned:15}};
    const calls=[];
    await pipeline.visualModel(job,async(j,program,args)=>{
      calls.push(args);
      if(args.includes('--seed')){
        fs.writeFileSync(path.join(dir,'neural.json'),JSON.stringify({model:'DA3-SMALL',seconds:5,seeds:200,
          used:12,selected:12,missing:[],observations:12,splats:5000}));
      }else if(args.includes('--compare')){
        assert(fs.existsSync(path.join(dir,'control')));
        fs.writeFileSync(path.join(dir,'paired.json'),JSON.stringify({views:3,baseline:[28,.85],candidate,improved,worstDelta:[-1,0]}));
      }else if(args.includes('--eval-every'))fs.mkdirSync(path.join(dir,'eval_1500'));
    });
    assert.equal(calls.length,5);
    assert.deepEqual(calls[1].slice(1),calls[2].slice(1));
    assert.equal(calls[1][0],'dataset');assert.equal(calls[2][0],'seeded');
    assert.equal(calls[1][calls[1].indexOf('--eval-split-every')+1],'5');
    assert.equal(calls[1][calls[1].indexOf('--eval-every')+1],'1500');
    assert.equal(calls[4][0],winner);
    assert.equal(job.stats.comparison.seeded,winner==='seeded');
    assert(!calls[4].includes('--eval-every'));
    assert.equal(job.stats.trainingSteps,1500);
  }
  for(const fallback of [true,false]){
    const job={dir:temporary(t),profile:'neuralFit',autoDetail:true,output:'gaussian',stats:{aligned:12}},calls=[];
    await pipeline.visualModel(job,async(j,program,args)=>{
      if(args.includes('--seed'))throw Error('Optional depth unavailable');
      calls.push(args);
      if(fallback&&args.includes('6000'))throw Error('GPU memory');
    });
    assert.equal(job.stats.trainingSteps,fallback?1500:6000);
    assert.equal(!!job.stats.compactFallback,fallback);
    assert.equal(calls[0][calls[0].indexOf('--max-resolution')+1],'3072');
    assert.equal(job.output,'gaussian');
  }
  for(const aligned of [9,13]){
    const job={dir:temporary(t),profile:'neuralFit',output:'gaussian',stats:{aligned}},calls=[];
    await pipeline.visualModel(job,async(j,program,args)=>{
      if(args.includes('--seed'))throw Error('CUDA');
      calls.push(args);
    });
    assert.equal(job.stats.comparisonUnavailable,true);
    assert.equal(calls.length,1);
    assert.equal(calls[0][0],'dataset');
    assert.equal(job.output,'gaussian');
  }
});

test('Spherical and aerial batches keep the intended projection and accept point-only output',async t=>{
  const {send}=service(t,()=>assert.fail('A rejected batch should not run.'));
  const create=(mode,output='points')=>send('POST','',{profile:'proof',total:5,mode,output});
  await assert.rejects(create('invalid'),e=>e.status===400);
  await assert.rejects(create('photo','invalid'),e=>e.status===400);
  const sphere=await create('sphere');
  assert.equal(sphere.output,'points');assert.equal(sphere.mode,'sphere');
  await assert.rejects(send('POST','/'+sphere.id+'/image',jpeg),/2:1/);
  const aerial=await create('aerial');
  assert.equal(aerial.mode,'aerial');
  assert.equal((await send('POST','/'+aerial.id+'/image',jpeg)).count,1);
  await send('DELETE','/'+aerial.id);
});

test('A private phone can inspect the sparse and dense previews without accessing unfinished model files',async t=>{
  let complete;
  const {send}=service(t,async job=>{
    fs.writeFileSync(path.join(job.dir,'anchors.ply'),'anchored');
    job.cloudSample={stage:'anchors',count:120};
    job.state='densifying';
    await new Promise(resolve=>{complete=resolve;});
    fs.writeFileSync(path.join(job.dir,'dense.ply'),'dense');
    job.cloudSample={stage:'dense',count:40000};
  });
  const {id}=await send('POST','',{profile:'standard',mode:'photo',scan:true,output:'points',total:5});
  const url='/'+id+'/cloud-sample';
  await assert.rejects(send('GET',url),e=>e.status===404);
  async function preview(){
    const parts=[];
    const res=new Writable({write(data,enc,done){parts.push(data);done();}});
    res.writeHead=(status,headers)=>{
      assert.equal(status,200);assert.equal(headers['Cache-Control'],'private, no-store');
    };
    const done=once(res,'finish');
    await send('GET',url,undefined,'alice',res);
    await done;return Buffer.concat(parts).toString();
  }
  for(let i=0;i<5;i++)await send('POST','/'+id+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  assert.equal(await preview(),'anchored');
  await assert.rejects(send('GET',url,undefined,'bob'),e=>e.status===404);
  await assert.rejects(send('GET','/'+id+'/points'),e=>e.status===409);
  complete();
  for(let i=0;i<100&&(await send('GET')).job.state!=='ready';i++)await wait(15);
  assert.equal((await send('GET')).job.cloudSample.stage,'dense');
  assert.equal(await preview(),'dense');
  await send('DELETE','/'+id);
  await assert.rejects(send('GET',url),e=>e.status===404);
});

test('Only the owner can read completed Pi3X projections and the alternate PLY',async t=>{
  const {send}=service(t,async job=>{
    job.stats={depthComparison:{views:[1,3,5]},neural:{model:'Pi3X'}};
    job.alternative=path.join(job.dir,'tour.ply');
    fs.writeFileSync(job.alternative,'alternate');
    fs.writeFileSync(path.join(job.dir,'depth-pair.jpg'),'projection');
    fs.writeFileSync(path.join(job.dir,'baseline.npz'),'private reference');
  });
  const {id}=await send('POST','',{profile:'pi3x',total:5});
  for(let i=0;i<5;i++)await send('POST','/'+id+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  for(let i=0;i<80&&(await send('GET','/'+id)).state!=='ready';i++)await wait(10);
  for(const [action,data] of [['alternative','alternate'],['depth-pair','projection']]){
    const url='/'+id+'/'+action;
    await assert.rejects(send('GET',url,null,'bob'),e=>e.status===404);
    const parts=[];
    const res=new Writable({write(chunk,enc,done){parts.push(chunk);done();}});
    res.writeHead=(status,headers)=>{
      assert.equal(status,200);assert.equal(headers['Cache-Control'],'private, no-store');
    };
    const done=once(res,'finish');
    await send('GET',url,undefined,'alice',res);
    await done;
    assert.equal(Buffer.concat(parts).toString(),data);
  }
  await send('DELETE','/'+id);
  await assert.rejects(send('GET','/'+id+'/depth-pair'),e=>e.status===404);
});

test('Only the creator accesses a batch, duplicated images and cancelled jobs leave no usable result',async t=>{
  const {send}=service(t,()=>assert.fail('A partial batch must not start training.'));
  const create=()=>send('POST','',{profile:'standard',total:5});
  await assert.rejects(send('POST','',{profile:'--invalid',total:11}),e=>e.status===400);
  await assert.rejects(send('POST','',{profile:'fine',total:4}),e=>e.status===400);
  const job=await create(),url='/'+job.id;
  await assert.rejects(create(),e=>e.status===409);
  for(const [method,sub] of [['GET',''],['GET','/model'],['GET','/points'],['GET','/cloud-sample'],['GET','/frame-0'],['POST','/image'],['DELETE','']]){
    await assert.rejects(send(method,url+sub,jpeg,'bob'),e=>e.status===404);
  }
  assert.equal((await send('POST',url+'/image',jpeg)).count,1);
  await assert.rejects(send('POST',url+'/image',jpeg),/ya está en el lote/);
  assert.equal((await send('GET')).job,undefined);
  const pending=await create();
  await send('DELETE','/'+pending.id);
  await assert.rejects(send('GET','/'+pending.id),e=>e.status===404);
});

test('A complete batch runs once, can be recovered from the panel and removes inputs on finish',async t=>{
  let calls=0,release;
  const gate=new Promise(resolve=>{release=resolve;});
  const {send,dataDir}=service(t,async job=>{
    calls++;
    await gate;
    job.result={photos:[],views:[],size:10};
  });
  const {id}=await send('POST','',{profile:'native',total:5});
  for(let i=0;i<5;i++)await send('POST','/'+id+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  assert.equal(calls,1);
  assert.equal((await send('GET')).job.id,id);
  await assert.rejects(send('POST','/'+id+'/image',jpeg),e=>e.status===409);
  release();
  const input=path.join(dataDir,'photo-jobs',id,'input');
  for(let i=0;i<80&&fs.existsSync(input);i++)await wait(20);
  assert.equal((await send('GET')).job.state,'ready');assert.equal(fs.existsSync(input),false);
  await send('DELETE','/'+id);
});

test('cloud sampling looks across cell borders, keeps absent measurements distinct and never moves marks',async()=>{
  const header='ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n';
  const points=new Blob([header,new Float32Array([.014,0,0,.011,0,0,.009,0,0])]);
  const report={scale:2,plan:{toleranceMm:10},targets:[
    {id:'A',point:[.0105,0,0]},{id:'B',point:[.03,0,0]},
    {id:'C',point:[.018,0,0]},{id:'D',reason:'Sin posición'}]};
  const snapshot=structuredClone(report),result=await pipeline.cloudSupport(points,report);
  assert.equal(result.tested,3);assert.equal(result.nearby,2);
  assert(Math.abs(result.distances[0].nearestMm-1)<.001);
  assert.equal(result.distances[1].nearestMm,null);
  assert(Math.abs(result.distances[2].nearestMm-8)<.001);
  assert.deepEqual(report,snapshot);
  assert.equal(await pipeline.cloudSupport(points,{...report,scale:null}),undefined);
});

test('only an owner can inspect an opted-in job and the server locks the plan across review revisions',async t=>{
  const {send,dataDir}=service(t,async job=>{
    fs.writeFileSync(job.file,'ply model');
    fs.writeFileSync(path.join(job.dir,'capture.zip'),Buffer.concat([Buffer.alloc(37),jpeg,Buffer.alloc(11)]));
    job.poses=[{index:0,width:1024,height:768}];job.stations={0:{offset:37,size:jpeg.length}};
    job.stats={coverage:{weak:[],missing:[]}};job.result={photos:[],views:[],size:10};
  });
  const plan={name:'Proyecto',site:'interior',source:'trial',lines:Array.from({length:23},(_,i)=>({
    a:'A'+i,b:'B'+i,zone:'Patio',role:i<3?'fit':'check',meters:i+1
  }))};
  const create=()=>send('POST','',{profile:'proof',output:'points',total:5,plan});
  await assert.rejects(create(),e=>e.status===400&&/tolerancia/.test(e.message));
  plan.toleranceMm=5;
  const {id}=await create(),url='/'+id;
  for(let i=0;i<5;i++)await send('POST',url+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  const dir=path.join(dataDir,'photo-jobs',id);
  for(let i=0;i<80&&fs.existsSync(path.join(dir,'input'));i++)await wait(20);
  assert.deepEqual(fs.readdirSync(dir).sort(),['capture.zip','points.ply']);
  for(const route of ['/review','/station-0','/archive']){
    await assert.rejects(send('GET',url+route,null,'bob'),e=>e.status===404);
  }
  const result=await send('GET',url+'/review');
  assert.equal(result.revision,0);assert.equal(result.poses.length,1);
  let image;
  await send('GET',url+'/station-0',null,'alice',{
    writeHead(status,headers){assert.equal(status,200);assert.match(headers['Cache-Control'],/no-store/);},
    end(data){image=data;}
  });
  assert.deepEqual(image,pixelsOnly(jpeg,'jpg'));
  await assert.rejects(send('GET',url+'/station-1'),e=>e.status===404);
  const submit=data=>send('POST',url+'/review',data);
  const draft={revision:0,plan:{...plan,source:'field',toleranceMm:1000},result:'passed',
    inspected:true,marks:[],issues:[{index:0,kind:'hole',zone:'Techo',note:'Falta la esquina'}]};
  await assert.rejects(submit({...draft,marks:[{index:3}]}),e=>e.status===400);
  const saved=await submit(draft);
  assert.equal(saved.revision,1);assert.equal(saved.result,'incomplete');assert.equal(saved.receipt.result,'incomplete');
  assert.equal(saved.receipt.source,'trial');assert.equal(saved.receipt.toleranceMm,5);
  await assert.rejects(submit(draft),e=>e.status===409);
  const restored=await send('GET',url+'/review');
  assert.deepEqual({status:200,...restored.saved},saved);
  assert.equal(restored.saved.issues[0].note,'Falta la esquina');
  const job=(await send('GET')).job;
  assert(!job.poses&&!job.draft&&!job.saved);assert.deepEqual(job.receipt,saved.receipt);
  const second=await submit({...draft,revision:1,issues:[]});
  assert.notEqual(second.reportSha256,saved.reportSha256);
  assert.deepEqual(await send('GET',url+'/review-1'),saved);
  assert.deepEqual(await send('GET',url+'/review-2'),second);
  await assert.rejects(send('GET',url+'/review-3'),e=>e.status===404);
  await assert.rejects(send('GET',url+'/review-1',null,'bob'),e=>e.status===404);
  await assert.rejects(send('POST',url+'/review-1',draft),e=>e.status===405);
  fs.writeFileSync(path.join(dir,'points.ply'),'other ply');
  await assert.rejects(submit({...draft,revision:2}),e=>e.status===409&&/modelo cambió/.test(e.message));
  assert.deepEqual(await send('GET',url+'/review-2'),second);
  await send('DELETE',url);
  await assert.rejects(send('GET',url+'/review'),e=>e.status===404);
});

test('scanner accepts only perspective batches and restricts calibration to the capturing editor',async t=>{
  const {send}=service(t,async job=>{
    assert.equal(job.scan,true);
    job.poses=[{index:1,eye:[0,0,0]}];job.frameIndices=[1];
    job.stats={points:12456,scan:{added:3456}};job.result={photos:[],views:[],size:10};
  });
  const create=(mode,scan)=>send('POST','',{mode,scan,profile:'proof',total:5,output:'points'});
  assert.equal((await send('GET')).scanVersion,1);
  await assert.rejects(create('sphere',true),e=>e.status===400);
  await assert.rejects(create('photo','true'),e=>e.status===400);
  const job=await create('photo',true),url='/'+job.id;
  assert.equal(job.scan,true);
  await assert.rejects(send('GET',url+'/geometry'),e=>e.status===409);
  for(let i=0;i<5;i++)await send('POST',url+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  for(let i=0;i<30&&(await send('GET',url)).state!=='ready';i++)await wait(10);
  await assert.rejects(send('GET',url+'/geometry',null,'bob'),e=>e.status===404);
  await assert.rejects(send('POST',url+'/geometry',{}),e=>e.status===405);
  await assert.rejects(send('GET',url+'/archive'),e=>e.status===409);
  const geometry=await send('GET',url+'/geometry');
  assert.equal(geometry.poses[0].index,1);assert.deepEqual(geometry.frames,[1]);
  assert.equal(geometry.stats.scan.added,3456);
  assert.equal((await send('GET',url)).poses,undefined);
  await send('DELETE',url);
  await assert.rejects(send('GET',url+'/geometry'),e=>e.status===404);
});

test('fixed-lens calibration is opt-in for perspective scans, with one image size',async t=>{
  const {send}=service(t,()=>assert.fail('A mismatched batch cannot start calibration.'));
  const create=options=>send('POST','',{mode:'photo',profile:'standard',total:5,scan:true,sharedLens:true,...options});
  for(const invalid of [{mode:'sphere'},{sharedLens:'true'},{scan:false},{mode:'aerial'}])
    await assert.rejects(create(invalid),e=>e.status===400);
  const job=await create();
  assert.equal(job.sharedLens,true);
  const url='/'+job.id+'/image';
  assert.equal((await send('POST',url,jpeg)).count,1);
  const other=Buffer.from(jpeg);
  other.writeUInt16BE(800,17);
  await assert.rejects(send('POST',url,other),/tamaño u orientación/);
});

test('few views compares held-out renders and refits every calibrated photo at the selected step',async t=>{
  const dir=temporary(t),calls=[];
  const job={dir,profile:'few',stats:{aligned:16}};
  await pipeline.train(job,async(job,program,args)=>{
    calls.push(args);
    if(args.includes('--evaluate'))fs.writeFileSync(path.join(dir,'quality.json'),JSON.stringify({step:1500,psnr:23.5,reserved:4}));
  });
  assert.equal(calls.length,3);
  assert.ok(calls[0].includes('--eval-split-every'));
  assert.ok(calls[1].includes('--evaluate'));
  assert.equal(calls[2][calls[2].indexOf('--total-steps')+1],'1500');
  assert.equal(calls[2].includes('--eval-split-every'),false);
  assert.equal(calls[2].at(-1),'tour.ply');
  assert.equal(job.stats.validation.reserved,4);
  assert.equal(job.stats.trainingSteps,1500);
});

test('few views keeps all training photos for small batches and never refits cancelled validation',async t=>{
  for(const variant of ['small','cancel','failed']){
    let attempts=0;
    const job={dir:temporary(t),profile:'few',stats:{aligned:variant==='small'?7:14}};
    await pipeline.train(job,async(j,program,args)=>{
      attempts++;
      if(variant==='cancel')j.cancelled=true;
      if(args.includes('--evaluate'))throw Error('No images');
    });
    assert.equal(attempts,variant==='failed'?3:1);
    assert.equal(job.stats.trainingSteps,variant==='cancel'?undefined:3000);
    assert.equal(!!job.stats.validationUnavailable,variant==='failed');
  }
});

test('the few-view preset requires 5 to 24 perspective images and a Gaussian job',async t=>{
  const {send}=service(t,()=>assert.fail('No photo job should start during configuration.'));
  assert.equal((await send('GET')).fewViews,true);
  const create=opts=>send('POST','',{profile:'few',total:16,...opts});
  for(const opts of [{total:4},{total:25},{mode:'sphere'},{mode:'aerial'},{output:'points'}])
    await assert.rejects(create(opts),e=>e.status===400);
  assert.equal((await create({total:24})).profile,'few');
});

test('only the owner sees complete PNG checkpoints and a cancelled capture loses the preview',async t=>{
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const {send,dataDir}=service(t,async job=>{
    job.state='validating';
    await gate;
    job.result={photos:[],views:[],size:10};
  });
  const {id}=await send('POST','',{profile:'few',total:10});
  const url='/'+id;
  for(let i=0;i<10;i++)await send('POST',url+'/image',Buffer.concat([jpeg,Buffer.from([i])]));
  try{
    const dir=path.join(dataDir,'photo-jobs',id,'eval_750');
    fs.mkdirSync(dir);
    const frame=path.join(dir,'0000.png');
    fs.writeFileSync(frame,Buffer.alloc(54));
    assert.equal((await send('GET')).job.preview,undefined);
    fs.appendFileSync(frame,Buffer.from('0000000049454e44ae426082','hex'));
    assert.deepEqual((await send('GET')).job.preview,{step:750,index:0});
    await assert.rejects(send('GET',url+'/preview',null,'bob'),e=>e.status===404);
    await send('DELETE',url);
    await assert.rejects(send('GET',url+'/preview'),e=>e.status===404);
  }finally{release();await wait(60);}
});

test('detail validation keeps the longer fit and reserves the comparison render independently of originals',async t=>{
  const dir=temporary(t),job={dir,profile:'fewDetail',stats:{aligned:16},total:16};
  const calls=[];
  await pipeline.train(job,async(j,program,args)=>{
    calls.push(args);
    if(args.includes('--evaluate')){
      fs.mkdirSync(path.join(dir,'eval_3000'));
      fs.writeFileSync(path.join(dir,'eval_3000','0005.png'),'held out');
      fs.writeFileSync(path.join(dir,'quality.json'),JSON.stringify({step:3000,psnr:23,weakest:6,reserved:4}));
    }
  });
  assert.equal(calls[0][calls[0].indexOf('--total-steps')+1],'6000');
  assert(calls[1].includes('--detail'));
  assert.deepEqual(job.preview,{index:5,step:3000,selected:true});
  assert.equal(fs.readFileSync(path.join(dir,'comparison.png'),'utf8'),'held out');
});

test('validated sweeps fit longer perspective routes with a separate held-out pass',async t=>{
  const {send}=service(t,async()=>{});
  assert.equal((await send('GET')).sweepValidation,true);
  const create=opts=>send('POST','',{profile:'sweep',total:48,...opts});
  for(const opts of [{mode:'sphere'},{output:'points'},{total:161}])await assert.rejects(create(opts),e=>e.status===400);
  assert.equal((await create({})).profile,'sweep');
  const dir=temporary(t),job={dir,profile:'sweep',stats:{aligned:48}},calls=[];
  await pipeline.train(job,async(_job,_program,args)=>{
    calls.push(args);
    if(args.includes('--evaluate'))fs.writeFileSync(path.join(dir,'quality.json'),JSON.stringify({step:2250,psnr:27,reserved:10}));
  });
  assert.equal(calls[0][calls[0].indexOf('--max-splats')+1],'360000');
  assert.equal(calls[2][calls[2].indexOf('--total-steps')+1],'2250');
  assert(!calls[2].includes('--eval-split-every'));
});

test('high-detail sweeps validate four checkpoints at 3072 then fit all registered cameras',async t=>{
  const {send}=service(t,async()=>{});
  assert.equal((await send('GET')).sweepDetail,true);
  const create=opts=>send('POST','',{profile:'sweepDetail',total:96,...opts});
  for(const opts of [{mode:'sphere'},{output:'points'},{total:161}])await assert.rejects(create(opts),e=>e.status===400);
  assert.equal((await create({mode:'aerial'})).profile,'sweepDetail');
  const dir=temporary(t),job={dir,profile:'sweepDetail',stats:{aligned:95}},calls=[];
  await pipeline.train(job,async(_job,_program,args)=>{
    calls.push(args);
    if(args.includes('--evaluate'))fs.writeFileSync(path.join(dir,'quality.json'),JSON.stringify({step:4500,psnr:27,reserved:19}));
  });
  assert.equal(calls.length,3);
  for(const args of [calls[0],calls[2]]){
    assert.equal(args[args.indexOf('--max-resolution')+1],'3072');
    assert.equal(args[args.indexOf('--max-splats')+1],'600000');
  }
  assert.equal(calls[0][calls[0].indexOf('--eval-every')+1],'1500');
  assert.ok(calls[1].includes('--detail'));
  assert.equal(calls[2][calls[2].indexOf('--total-steps')+1],'4500');
  assert(!calls[2].includes('--eval-split-every'));
});

test('only vertical flights accept opt-in GPS pairing and the validated aerial profile',async t=>{
  const {send}=service(t,async()=>{});
  assert.equal((await send('GET')).aerialGPS,true);
  const create=opts=>send('POST','',{profile:'sweep',mode:'aerial',total:77,aerialGPS:true,...opts});
  for(const opts of [{mode:'photo'},{mode:'sphere'},{aerialGPS:'yes'},{output:'points'},{sharedLens:true}]){
    await assert.rejects(create(opts),e=>e.status===400);
  }
  const job=await create({});
  assert.equal(job.aerialGPS,true);
  assert.equal(job.profile,'sweep');
  await send('DELETE','/'+job.id);
  assert.equal((await create({aerialGPS:undefined})).aerialGPS,false);
});
