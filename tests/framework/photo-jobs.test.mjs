import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import pipeline from '../../apps/api/server/photo-jobs.js';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';

import {calibratedLens,frameLens} from '../../packages/render-three/src/PhotoStops.js';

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
  assert.equal(imageType(png),'png');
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
  assert.deepEqual(result.views[0].pos,[-.5,0,0]);
  assert.deepEqual(result.views[0].target,[-.5,0,-.08]);
  assert.equal(result.views.at(-1).name,'Foto 80');
  assert.deepEqual(result.views.map(v=>v.name),result.frames.map(p=>'Foto '+(p.index+1)));
  await assert.rejects(fittedRoute(file,[poses[0],poses[0]]),/Trayectoria/);
});

function service(t,run){
  const dataDir=temporary(t);
  const api=createPhotoJobs({
    store:{dataDir},studio:{requireEditor:req=>({id:req.user})},installed:()=>true,run,
    json:(_,status,data)=>({status,...data}),readBody:async req=>req.data
  });
  t.after(()=>api.close());
  const send=(method,url='',data,user='alice')=>api.handle({user,method,data,studioWriteGuard(){}},{},'/studio/photos'+url);
  return {send,dataDir};
}

test('Only the creator accesses a batch, duplicated images and cancelled jobs leave no usable result',async t=>{
  const {send}=service(t,()=>assert.fail('A partial batch must not start training.'));
  const create=()=>send('POST','',{profile:'standard',total:5});
  await assert.rejects(send('POST','',{profile:'--invalid',total:11}),e=>e.status===400);
  await assert.rejects(send('POST','',{profile:'fine',total:4}),e=>e.status===400);
  const job=await create(),url='/'+job.id;
  await assert.rejects(create(),e=>e.status===409);
  for(const [method,sub] of [['GET',''],['GET','/model'],['GET','/frame-0'],['POST','/image'],['DELETE','']]){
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
