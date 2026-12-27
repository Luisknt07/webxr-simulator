'use strict';
const fs=require('node:fs');
const fsp=fs.promises;
const path=require('node:path');
const {spawn}=require('node:child_process');
const {randomUUID,createHash}=require('node:crypto');
const {ApiError}=require('./validation');
const evidence=require('../../../packages/project-model/shared/survey-evidence.cjs');
const survey=require('../../../packages/project-model/shared/capture-survey.cjs');
const cloud=require('../../../packages/project-model/shared/point-cloud.cjs');
const {cameraRows}=require('../../../packages/scene-capture/SceneWalk.mjs');
const {ply,plyHeader}=require('../../../packages/render-three/workers/PointCloudReader.mjs');

const route='/studio/photos';
const runtime=path.resolve(__dirname,'../../../data/photo-engine');
const brush=path.join(runtime,'brush',process.platform==='win32'?'brush_app.exe':'brush_app');
const neuralPython=path.join(runtime,'da3','Scripts','python.exe');
function available(type='points'){
  if(!fs.existsSync(path.join(runtime,'lib','pycolmap')))return false;
  if(type==='objects')return available('neural')&&['objects-ready-v1','boxer-source/boxernet/boxernet.py','boxer-lib/cv2',
    'boxer-weights/boxernet_hw960in2x6d768-c88128f8.ckpt','boxer-weights/owlv2-base-patch16-ensemble.pt',
    'boxer-weights/dinov3_vits16plus_pretrain_lvd1689m-4057cbaa.pth'].every(file=>fs.existsSync(path.join(runtime,file)));
  if(type==='sam3')return available('objects')&&['sam3-ready-v1','sam3/model.safetensors','sam3-lib/transformers']
    .every(file=>fs.existsSync(path.join(runtime,file)));
  if(type==='pi3x')return available('neural')&&['pi3x-ready-v1','Pi3X.safetensors','pi3-source/pi3/models/pi3x.py','pi3-lib/huggingface_hub']
    .every(file=>fs.existsSync(path.join(runtime,file)));
  if(type==='neural')return [neuralPython,path.join(runtime,'da3','ready-v1'),path.join(runtime,'DA3-SMALL','model.safetensors'),
    path.join(runtime,'da3-source','src','depth_anything_3','configs','da3-small.yaml')].every(file=>fs.existsSync(file));
  return type==='points'||fs.existsSync(brush);
}
const mib=1024*1024;
const presets={
  neural:{size:2048},
  pi3x:{size:2048},
  neuralFit:{size:1600,steps:1500,limit:240000,sh:1},
  few:{size:1600,steps:3000,limit:240000,sh:1},
  sweep:{size:1600,steps:3000,limit:360000,sh:2},
  sweepDetail:{size:3072,steps:6000,limit:600000,sh:2},
  fewDetail:{size:1600,steps:6000,limit:240000,sh:1},
  proof:{size:1280,steps:1000,limit:90000,sh:1},
  standard:{size:2048,steps:10000,limit:400000,sh:2},
  fine:{size:4096,steps:30000,limit:800000,sh:3},
  native:{size:8192,steps:30000,limit:800000,sh:3}
};
const room=require('../../../packages/scene-capture/RoomCapture.cjs');
const stations=require('../../../packages/scene-capture/CaptureStations.cjs');
const limits={min:5,max:room.previewLimit,room:room.workstationLimit,photo:48*mib,total:1536*mib};
const fail=(status,message)=>{throw new ApiError(status,message,'photo_job');};

const originals=require('../../../packages/scene-capture/NativePhoto.cjs');
// Validate the encoded dimensions before handing a source to the native reader.
function imageInfo(b,sphere=false){
  const info=originals.inspect(b);
  if(!info||!originals.valid(info))
    fail(400,'Usa fotos JPG o PNG de hasta 64 megapíxeles y al menos 240 px por lado.');
  const {width:w,height:h,type}=info;
  if(sphere&&Math.abs(w/h-2)>.02)fail(400,'Necesitas panoramas 360° ya unidos en una sola imagen de proporción 2:1.');
  return {type,w,h};
}
function imageType(b,sphere){return imageInfo(b,sphere).type;}

function pixelsOnly(data,extension){
  const image=originals.inspect(data,true);
  if(!image||image.type!==extension)throw Error('Foto calibrada incompleta');
  return Buffer.concat(image.parts);
}

async function download(res,file,name,type='application/octet-stream'){
  const {size}=await fsp.stat(file);
  res.writeHead(200,{'Content-Type':type,'Content-Length':size,
    'Content-Disposition':'attachment; filename="'+name+'"','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
  const stream=fs.createReadStream(file);
  stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);
}

async function references(job,frames){
  const images=job.mode==='sphere'?path.join(job.dir,'input'):path.join(job.dir,'dataset','images');
  const folder=path.join(job.dir,'stops');
  await fsp.mkdir(folder);
  let total=0;
  const result=[];
  for(const [index,pose] of frames.entries()){
    if(job.cancelled||job.timeout)break;
    const {name,right,up}=pose;
    if(!/^\d{4}\.(jpg|png)$/.test(name))continue;
    const file=path.join(images,name),ext=name.slice(-3);
    if((await fsp.stat(file)).size>limits.photo)continue;
    const data=pixelsOnly(await fsp.readFile(file),ext);
    if(total+data.length>256*mib)break;
    total+=data.length;
    await fsp.writeFile(path.join(folder,String(index)),data);
    result.push({index,right,up,ext,size:data.length,sphere:job.mode==='sphere',depth:pose.depth});
  }
  return result;
}

function validObject(o){
  return o&&typeof o.label==='string'&&/^[\p{L} ]{1,60}$/u.test(o.label)&&
    Array.isArray(o.position)&&o.position.length===3&&o.position.every(Number.isFinite)&&
    Array.isArray(o.views)&&o.views.length>=2&&o.views.length<=64&&new Set(o.views).size===o.views.length&&
    o.views.every(n=>Number.isInteger(n)&&n>=1&&n<=room.workstationLimit)&&
    Array.isArray(o.pinViews)&&o.pinViews.length>=2&&o.pinViews.length<=o.views.length&&
    new Set(o.pinViews).size===o.pinViews.length&&o.pinViews.every(n=>o.views.includes(n))&&
    Number.isSafeInteger(o.support)&&o.support>=4&&Number.isFinite(o.confidence)&&o.confidence>=.77&&o.confidence<=1;
}

// Attach each editable pin to one selected stop that actually observed it.
function placeObjects(objects,views,frames,center,span){
  const markers=[];
  for(const o of objects.filter(validObject).slice(0,32)){
    const pin=o.position.map((x,k)=>(x-center[k])/span);
    if(pin.some(x=>!Number.isFinite(x)||Math.abs(x)>16))continue;
    let best=-1,score=0,uv;
    for(const [i,p] of frames.entries()){
      if(!o.pinViews.includes(p.index+1)||views[i].cards?.length>=12)continue;
      const ray=pin.map((x,k)=>x-views[i].pos[k]);
      const facing=p.forward.reduce((a,x,k)=>a+x*ray[k],0)/Math.hypot(...ray);
      if(!(facing>score))continue;
      let pixel;
      if(p.intrinsics?.length===4&&p.right&&p.up){
        const dot=v=>v.reduce((a,x,k)=>a+x*ray[k],0);
        const z=dot(p.forward),[fx,fy,cx,cy]=p.intrinsics;
        pixel=[(cx+fx*dot(p.right)/z)/p.width,(cy-fy*dot(p.up)/z)/p.height];
        if(!pixel.every(x=>Number.isFinite(x)&&x>=0&&x<=1))continue;
      }
      best=i;score=facing;uv=pixel;
    }
    if(best<0)continue;
    markers.push({view:best,index:views[best].cards?.length||0,uv});
    (views[best].cards??=[]).push({kind:'info',title:o.label,pin,
      body:'Detección automática en '+o.views.length+' vistas con '+o.support+' referencias compartidas. Revisa la etiqueta y su ubicación.'});
  }
  return markers;
}

// Keep untrusted model output out of the project until its schema and evidence
// have been checked. A detector failure must never discard the reconstruction.
async function detectVolumes(job,run=execute){
  job.state='objects';
  try{
    await run(job,neuralPython,['-I','-B',path.join(__dirname,'scan_objects.py'),...(job.sam3?['--sam3']:[])]);
    const file=path.join(job.dir,'objects.json');
    if((await fsp.stat(file)).size>128*1024)throw Error();
    const {version,frames,detections,masked,instances=0,samFailed,seconds,volumes}=JSON.parse(await fsp.readFile(file,'utf8'));
    if(version!==1||!Number.isInteger(frames)||frames<2||frames>Math.min(job.stats.aligned,24)||
      !Number.isInteger(detections)||detections<0||detections>16*frames||
      !Number.isInteger(masked)||masked<0||masked>detections||(!job.sam3&&masked)||
      !Number.isInteger(instances)||instances<0||instances+masked>detections||
      typeof samFailed!=='boolean'||!Number.isFinite(seconds)||seconds<0||
      !Array.isArray(volumes)||volumes.length>32)throw Error();
    job.stats.objects={frames,detections,masked,instances,samFailed,seconds};
    return volumes.filter(v=>v?.views<=frames&&[v.center,v.size].every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite)));
  }catch{
    if(job.cancelled||job.timeout)throw Error('Procesamiento interrumpido');
    job.stats.objects={unavailable:true};
    return [];
  }finally{delete job.stats.objectProgress;}
}

function fitVolumes(volumes,center,span){
  const result=[];
  for(const v of volumes){
    try{
      const frame={center:v.center.map((x,i)=>(x-center[i])/span),size:v.size.map(x=>x/span),yaw:v.yaw};
      const item=cloud.volume({...v,...frame,locked:false,visible:true,
        ...(v.mask?{mask:{...frame,views:v.mask.views,bits:v.mask.bits,enabled:true}}:{})});
      if(item.center.every(x=>Math.abs(x)<=.5+Math.hypot(...item.size)/2))result.push(item);
    }catch{ /* Reject invalid priors individually. */ }
  }
  return result;
}

// Match the exact frame used by the viewer, even when a mobile GPU decimates the splats.
async function fittedRoute(file,poses,pointsOnly=false,objects=[],proposals=[]){
  const handle=await fsp.open(file,'r');
  try{
    const {size}=await handle.stat();
    const get=async(start,end)=>{
      const buf=Buffer.alloc(end-start);
      if((await handle.read(buf,0,buf.length,start)).bytesRead!==buf.length)throw Error('PLY truncado');
      return buf;
    };
    const {center,span,count,gaussian}=await ply(get,await get(0,Math.min(size,65536)),size,64,()=>{});
    if(!pointsOnly&&!gaussian)throw Error('PLY sin gaussianas');
    const candidates=[];
    let distance=0,prev;
    for(const p of poses){
      const pos=p.eye.map((x,k)=>(x-center[k])/span);
      const target=pos.map((x,k)=>x+.08*p.forward[k]);
      if([...pos,...target].some(x=>!Number.isFinite(x)||Math.abs(x)>16))continue;
      if(prev){
        const delta=Math.hypot(...pos.map((x,k)=>x-prev.pos[k]));
        const angle=Math.acos(Math.max(-1,Math.min(1,p.forward.reduce((s,x,k)=>s+x*prev.forward[k],0))));
        if(delta<.0001&&angle<.012)continue;
        distance+=delta+.06*angle;
      }
      prev={pos,forward:p.forward};
      candidates.push({distance,pose:p,view:{name:'Foto '+(p.index+1),pos,target,lens:p.lens}});
    }
    if(candidates.length<2)throw Error('Trayectoria insuficiente');
    const n=Math.min(24,candidates.length),views=[],frames=[];
    let cursor=0,last=0;
    for(let i=0;i<n;i++){
      const target=distance*i/(n-1);
      while(cursor<candidates.length-(n-i)&&Math.abs(candidates[cursor+1].distance-target)<Math.abs(candidates[cursor].distance-target))cursor++;
      const {pose,view}=candidates[cursor];
      // Keep the calibrated path between stops without storing more image
      // assets. Include endpoints so a reordered or edited stop cannot reuse
      // an unrelated path. A spherical tour has its own depth transition.
      if(i&&cursor>last+1&&pose.lens&&pose.projection!=='sphere'&&!pose.depth){
        view.cameraPath=cameraRows(candidates.slice(last,cursor+1).map(c=>({pos:c.view.pos,forward:c.pose.forward})));
      }
      last=cursor;
      frames.push(pose.depth?{...pose,depth:{...pose.depth,radius:pose.depth.radius/span}}:pose);
      views.push(candidates[cursor++].view);
    }
    const markers=placeObjects(objects,views,frames,center,span);
    cloud.normalize({asset:'capture',up:'y',views});
    const volumes=fitVolumes(proposals,center,span);
    return {views,size,splats:count,frames,...(volumes.length?{volumes}:{}),...(markers.length?{markers}:{})};
  }finally{await handle.close();}
}

function execute(job,program,args){
  return new Promise((resolve,reject)=>{
    const child=job.child=spawn(program,args,{cwd:job.dir,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let tail='';
    child.stdout.setEncoding('utf8').on('data',s=>{
      tail=(tail+s).slice(-4096);
      const lines=tail.split(/\r?\n/);
      tail=lines.pop();
      for(const line of lines){
        const phase=/^STUDIO (features|matching|revisiting|mapping|undistort|densifying|archiving|insufficient|recognizing|neural|fusing)$/.exec(line);
        if(phase)job.state=phase[1];
        const cloud=/^STUDIO cloud (anchors|dense) (\d{1,5})$/.exec(line);
        if(cloud&&job.scan&&Number(cloud[2])<=40000)
          job.cloudSample={stage:cloud[1],count:Number(cloud[2])};
        const object=/^STUDIO objects (\d+) (\d+)$/.exec(line);
        if(object&&job.stats)job.stats.objectProgress={done:Number(object[1]),total:Number(object[2])};
        const block=/^STUDIO neural (\d+) (\d+)$/.exec(line);
        if(block&&job.stats)job.stats.depthProgress={done:Number(block[1]),total:Number(block[2])};
      }
    });
    child.stderr.resume();
    child.once('error',reject);
    child.once('close',code=>{
      job.child=null;
      if(code===0&&!job.cancelled&&!job.timeout)resolve();
      else reject(Error('Proceso interrumpido'));
    });
  });
}

const fewViews=p=>p==='few'||p==='fewDetail';
const sweepProfile=p=>p==='sweep'||p==='sweepDetail';
const detailProfile=p=>p==='fewDetail'||p==='sweepDetail';
const samples=profile=>[1,2,3,4].map(n=>n*presets[profile].steps/4);
// The browser only gets a step and frame number. Absolute paths and other
// jobs never cross the API. Do not offer partially written PNGs.
async function latestSample(job){
  if(job?.state!=='validating'||job.preview?.selected)return;
  for(const step of samples(job.profile).reverse()){
    if(job.preview?.step>=step)return;
    const dir=path.join(job.dir,'eval_'+step);
    const files=await fsp.readdir(dir).catch(()=>[]);
    const name=files.filter(f=>/^\d{4}\.png$/.test(f)).sort()[0];
    if(!name)continue;
    const index=Number(name.slice(0,4));
    if(index>=job.total)continue;
    const file=await fsp.open(path.join(dir,name),'r').catch(()=>null);
    if(!file)continue;
    try{
      const {size}=await file.stat();
      if(size<48||size>16*mib)continue;
      const end=Buffer.alloc(12);
      await file.read(end,0,12,size-12);
      if(end.toString('hex')!=='0000000049454e44ae426082')continue;
      if(job.state==='validating'&&!job.preview?.selected&&(!job.preview||job.preview.step<step))job.preview={step,index};
      return;
    }finally{await file.close();}
  }
}
function sampleFile(job,step,index){
  return path.join(job.dir,'eval_'+step,String(index).padStart(4,'0')+'.png');
}
async function retainSample(job,result){
  const index=result.weakest-1;
  if(!Number.isInteger(index)||index<0||index>=job.total)return;
  try{
    await fsp.copyFile(sampleFile(job,result.step,index),path.join(job.dir,'comparison.png'));
    job.preview={step:result.step,index,selected:true};
  }catch{delete job.preview;}
}

// Only reserve images when the batch can sustain it. Refit on all aligned
// photos afterwards, including endpoints held out during model selection.
function trainingArgs(profile,steps,validation=false,source='dataset'){
  const {size,limit,sh}=presets[profile],few=profile==='few'||profile==='sweep',detail=detailProfile(profile);
  const paired=profile==='neuralFit';
  const growth=paired?1025:detail&&validation?4100:Math.round(steps*(few ? .65 : detail ? .68 : .8));
  return [source,'--total-steps',String(steps),'--max-resolution',String(size),
    '--max-splats',String(limit),'--sh-degree',String(sh),'--refine-every',few?'24':detail||paired?'60':steps<=1000?'50':'100',
    '--growth-stop-iter',String(growth),'--export-every',String(steps),
    ...(few?['--ssim-weight','0.28','--mean-noise-weight','24']:[]),
    ...(validation?['--eval-split-every','5','--eval-every',String(paired?steps:samples(profile)[0]),'--eval-save-to-disk']:[]),
    '--export-path','.','--export-name',validation?'validation.ply':'tour.ply'];
}

async function train(job,run=execute){
  const few=fewViews(job.profile)||sweepProfile(job.profile);
  let steps=few?3000:presets[job.profile].steps;
  if(few&&job.stats.aligned>=10){
    job.state='validating';
    try{
      await run(job,brush,trainingArgs(job.profile,presets[job.profile].steps,true));
      if(job.cancelled||job.timeout)return;
      await run(job,process.env.SMARTTWIN_PYTHON||'python',['-I','-B',path.join(__dirname,'align-photos.py'),'--evaluate',...(detailProfile(job.profile)?['--detail']:[])]);
      const result=JSON.parse(await fsp.readFile(path.join(job.dir,'quality.json'),'utf8'));
      if(!samples(job.profile).includes(result.step)||!Number.isFinite(result.psnr)||!Number.isInteger(result.reserved)||result.reserved<2||result.reserved>=job.stats.aligned)
        throw Error('Invalid validation report');
      job.stats.validation=result;
      await retainSample(job,result);
      steps=result.step;
    }catch{
      if(job.cancelled||job.timeout)return;
      // A renderer without evaluation output can still fit all views.
      delete job.preview;job.stats.validationUnavailable=true;
    }
  }
  if(job.cancelled||job.timeout)return;
  job.state='training';
  job.stats.trainingSteps=steps;
  await run(job,brush,trainingArgs(job.profile,steps));
}

async function estimateDepth(job,run,seed=false,challenger=false){
  job.state='neural';
  const trial=job.profile==='pi3x';
  if(trial){
    job.stats.depthPass=challenger?'Pi3X':'DA3-SMALL';
    delete job.stats.depthProgress;
  }
  const flags=trial?[challenger?'--pi3x':'--baseline']:seed?['--seed']:[];
  await run(job,neuralPython,['-I','-B',path.join(__dirname,'neural_scan.py'),...flags]);
  const report=JSON.parse(await fsp.readFile(path.join(job.dir,challenger?'pi3x.json':'neural.json'),'utf8'));
  if(report.model!==(challenger?'Pi3X':'DA3-SMALL')||!Number.isInteger(report.used)||report.used<3||
     !Number.isInteger(report.selected)||report.used>report.selected||report.selected>Math.min(64,job.stats.aligned)||
     !Array.isArray(report.missing)||report.missing.length!==report.selected-report.used||
     !report.missing.every(n=>Number.isInteger(n)&&n>=1&&n<=room.workstationLimit)||
     !Number.isFinite(report.seconds)||report.seconds<0||
     !Number.isInteger(report.observations)||report.observations<0||
     report.observations>=20&&![report.rawMedian,report.adjustedMedian,report.rawP90,report.adjustedP90].every(n=>Number.isFinite(n)&&n>=0)||
     seed&&(!Number.isInteger(report.seeds)||report.seeds<100||report.seeds>22000)||
     !Number.isInteger(report.splats)||report.splats<1500||report.splats>420000)
    throw Error('Informe de profundidad incompleto');
  if(report.vision){
    const v=report.vision;
    report.vision=v.model==='Mask R-CNN v2'&&v.frames===report.selected&&Array.isArray(v.objects)
      ?{model:v.model,frames:v.frames,objects:v.objects.filter(validObject).slice(0,32),
        flat:Array.isArray(v.flat)?v.flat.filter(s=>typeof s==='string'&&/^[\p{L} ]{1,60}$/u.test(s)).slice(0,32):[]}
      :{unavailable:true};
  }
  if(!challenger)job.stats.neural=report;
  return report;
}

// Run sequentially in separate processes. Keep the baseline intact even if the GPU
// runs out of memory, Pi3X fails its checks or the server cannot read its output.
async function compareDepth(job,run){
  const a=await estimateDepth(job,run);
  if(job.cancelled||job.timeout)return;
  try{
    const b=await estimateDepth(job,run,false,true);
    const p=b.pair;
    const bounded=(x,limit)=>Number.isInteger(x)&&x>=0&&x<=limit;
    const scores=v=>Array.isArray(v)&&v.length===2&&v.every(x=>Number.isFinite(x)&&x>=0);
    if(b.selected!==a.selected||b.side!==a.side||!p||
       !bounded(p.observations,Math.min(a.observations,b.observations))||
       !bounded(p.cameras,Math.min(a.used,b.used,p.observations))||!bounded(p.tracks,p.observations)||
       !bounded(p.lostViews,a.used)||!Number.isFinite(p.retained)||p.retained<0||p.retained>100||
       !['few','coverage','baseline','improved'].includes(p.reason)||
       p.reason!=='few'&&(!scores(p.median)||!scores(p.p90)||p.observations<40||p.cameras<3||p.tracks<12))
      throw Error('Comparación de profundidad incompleta');
    if(!Array.isArray(p.views)||p.views.length!==3||!p.views.every(n=>Number.isInteger(n)&&n>0&&n<=job.total))delete p.views;
    const selected=p.reason==='improved';
    if(selected&&(p.lostViews||b.missing.some(n=>!a.missing.includes(n))||
       p.retained<95||p.median[1]>p.median[0]*.98+.001||p.p90[1]>p.p90[0]))
      throw Error('La selección de Pi3X no concuerda con la comparación');
    const file=path.join(job.dir,'pi3x.ply');
    const blob=await fs.openAsBlob(file);
    const ply=plyHeader(new Uint8Array(await blob.slice(0,4096).arrayBuffer()));
    if(ply.format!=='binary_little_endian'||ply.width!==56||ply.count!==b.splats||
       blob.size!==ply.start+ply.width*ply.count||
       ply.fields.map(f=>f.key).join(' ')!=='x y z f_dc_0 f_dc_1 f_dc_2 opacity scale_0 scale_1 scale_2 rot_0 rot_1 rot_2 rot_3')
      throw Error('Modelo Pi3X incompleto');
    const summary=({model,used,splats,seconds,peakMiB})=>({model,used,splats,seconds,peakMiB});
    delete b.pair;
    job.stats.depthComparison={...p,models:[summary(a),summary(b)]};
    if(selected){
      job.alternative=job.file;
      job.file=file;
      job.stats.neural=b;
    }else job.alternative=file;
  }catch(error){
    if(job.cancelled||job.timeout)throw error;
    job.stats.depthComparison={reason:'unavailable'};
  }finally{delete job.stats.depthPass;}
}

async function chooseSeeds(job,run){
  const {steps}=presets.neuralFit;
  const root=job.dir;
  if(job.stats.aligned<10){job.stats.comparisonUnavailable=true;return 'dataset';}
  try{
    await estimateDepth(job,run,true);
    job.state='control';
    await run(job,brush,trainingArgs(job.profile,steps,true));
    await fsp.rename(path.join(root,'eval_'+steps),path.join(root,'control'));
    if(job.cancelled||job.timeout)throw Error('Interrumpido');
    job.state='challenger';
    await run(job,brush,trainingArgs(job.profile,steps,true,'seeded'));
    job.state='comparing';
    await run(job,neuralPython,['-I','-B',path.join(__dirname,'neural_scan.py'),'--compare']);
    const {views,baseline,candidate,improved,worstDelta}=JSON.parse(await fsp.readFile(path.join(root,'paired.json'),'utf8'));
    if(views!==Math.ceil(job.stats.aligned/5)||![baseline,candidate,improved,worstDelta].every(a=>Array.isArray(a)&&a.length===2&&a.every(Number.isFinite))||
       !improved.every(n=>Number.isInteger(n)&&n>=0&&n<=views))throw Error('Comparación incompleta');
    const seeded=baseline.every((score,i)=>candidate[i]>score&&improved[i]>views/2);
    job.stats.comparison={views,baseline,candidate,improved,worstDelta,seeded};
    return seeded?'seeded':'dataset';
  }catch(error){
    if(job.cancelled||job.timeout)throw error;
    job.stats.comparisonUnavailable=true;
    return 'dataset';
  }
}

async function visualModel(job,run=execute){
  const neural=job.profile==='neural'||job.profile==='pi3x';
  try{
    if(job.profile==='pi3x')return await compareDepth(job,run);
    if(neural)return await estimateDepth(job,run);
    if(job.profile!=='neuralFit')return await train(job,run);
    const source=await chooseSeeds(job,run);
    if(job.cancelled||job.timeout)return;
    job.state='training';
    // The control and challenger use identical budgets. Spend more only on
    // the winning full fit, and retain the compact path for limited GPU memory.
    if(job.autoDetail){
      try{
        job.stats.trainingSteps=presets.sweepDetail.steps;
        await run(job,brush,trainingArgs('sweepDetail',job.stats.trainingSteps,false,source));
        return;
      }catch(error){
        if(job.cancelled||job.timeout)throw error;
        job.stats.compactFallback=true;
      }
    }
    job.stats.trainingSteps=presets.neuralFit.steps;
    await run(job,brush,trainingArgs(job.profile,job.stats.trainingSteps,false,source));
  }catch(error){
    if(job.cancelled||job.timeout)throw error;
    // A failed visual pass must not discard measured correspondences.
    if(neural)job.stats.neuralFailed=true;
    else job.stats.trainingFailed=true;
    job.output='points';job.file=path.join(job.dir,'points.ply');
  }
}

async function reconstruct(job){
  const {size}=presets[job.autoDetail?'sweepDetail':job.profile];
  if(job.plan){
    await fsp.writeFile(path.join(job.dir,'plan.json'),JSON.stringify({
      version:1,id:job.id,registered:job.registered,mode:job.mode,profile:job.profile,
      scan:job.scan,sharedLens:job.sharedLens,plan:job.plan,inputSha256:[...job.hashes]
    },null,2),{flag:'wx'});
  }
  if(job.orientations){
    await fsp.writeFile(path.join(job.dir,'orientations.json'),JSON.stringify(job.orientations),{flag:'wx',mode:0o600});
  }
  await execute(job,process.env.SMARTTWIN_PYTHON||'python',['-I','-B',path.join(__dirname,'align-photos.py'),String(size),job.mode,job.output,
    ...(job.scan?['--scan']:[]),...(job.sharedLens?['--shared-lens']:[]),...(job.aerialGPS?['--aerial-gps']:[])]);
  const {poses,...stats}=JSON.parse(await fsp.readFile(path.join(job.dir,'cameras.json'),'utf8'));
  job.stats=stats;
  if(job.plan||job.scan){
    if(job.plan)job.stations=JSON.parse(await fsp.readFile(path.join(job.dir,'stations.json'),'utf8'));
    job.poses=poses.map(({depth,...camera})=>camera);
  }
  if(job.cancelled||job.timeout)return;
  if(job.output==='gaussian')await visualModel(job);
  if(job.cancelled||job.timeout)return;
  const proposals=job.objects?await detectVolumes(job):[];
  if(job.cancelled||job.timeout)return;
  job.state='fitting';
  const vision=job.stats.neural?.vision;
  const {frames,...result}=await fittedRoute(job.file,poses,job.output==='points',vision?.objects,proposals);
  if(job.stats.objects&&!job.stats.objects.unavailable)job.stats.objects.accepted=result.volumes?.length||0;
  if(vision?.objects)vision.pins=result.views.reduce((n,v)=>n+(v.cards?.length||0),0);
  job.result={...result,photos:await references(job,frames)};
  if(job.scan)job.frameIndices=frames.map(p=>p.index);
}

// A nearby cloud vertex describes local sampling only. It must never
// replace a ray intersection or take part in the dimensional fit.
async function cloudSupport(file,report){
  const {scale,targets,plan}=report;
  if(!scale)return;
  const radius=plan.toleranceMm/(1000*scale);
  const points=targets.filter(t=>t.point&&!t.reason);
  const cells=new Map(),nearest=new Map();
  const key=(x,y,z)=>x+'|'+y+'|'+z;
  for(const target of points){
    const [x,y,z]=target.point.map(v=>Math.floor(v/radius));
    for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++){
      const cell=key(x+a,y+b,z+c);
      if(!cells.has(cell))cells.set(cell,[]);
      cells.get(cell).push(target);
    }
  }
  const header=new Uint8Array(await file.slice(0,65536).arrayBuffer());
  const {format,start,width,count,fields,indices}=plyHeader(header);
  if(format!=='binary_little_endian'||!Number.isInteger(count)||count<1||start+width*count>file.size)return;
  const [x,y,z]=indices.slice(0,3).map(i=>fields[i]);
  const block=Math.max(1,Math.floor(mib/width));
  for(let i=0;i<count;i+=block){
    const offset=start+i*width,bytes=width*Math.min(count-i,block);
    const view=new DataView(await file.slice(offset,offset+bytes).arrayBuffer());
    for(let j=0;j<bytes;j+=width){
      const u=view[x.method](j+x.offset,true),v=view[y.method](j+y.offset,true),w=view[z.method](j+z.offset,true);
      const nearby=cells.get(key(Math.floor(u/radius),Math.floor(v/radius),Math.floor(w/radius)));
      if(!nearby)continue;
      for(const {id,point:p} of nearby){
        const d=Math.hypot(u-p[0],v-p[1],w-p[2]);
        if(d<=radius&&d<(nearest.get(id)??Infinity))nearest.set(id,d);
      }
    }
  }
  return {radiusMm:plan.toleranceMm,vertexCount:count,tested:points.length,nearby:nearest.size,
    distances:points.map(({id})=>({id,nearestMm:nearest.has(id)?nearest.get(id)*scale*1000:null}))};
}

function createPhotoJobs({store,studio,json,readBody,run=reconstruct,installed=available}){
  const root=path.join(store.dataDir,'photo-jobs');
  const jobs=new Map();
  const remove=name=>fsp.rm(name,{force:true,recursive:true,maxRetries:4,retryDelay:300}).catch(()=>{});
  const description=({id,mode,output,profile,scan,sharedLens,aerialGPS,state,count,total,stats,result,error,preview,cloudSample,plan,revision,receipt})=>
    ({id,mode,output,profile,scan,sharedLens,aerialGPS,state,count,total,stats,result,error,...(preview?{preview}:{}),...(cloudSample&&state!=='failed'?{cloudSample}:{}),...(plan?{plan,revision,receipt}:{})});
  function cancel(job){
    jobs.delete(job.id);job.cancelled=true;job.child?.kill();
    if(!job.processing&&!job.uploading&&!job.saving)void remove(job.dir);
  }
  const expiry=setInterval(()=>{
    for(const j of jobs.values())if(!j.processing&&Date.now()-j.touched>3600000)cancel(j);
  },60000);
  expiry.unref();
  // Clear abandoned, private workspaces after a power failure.
  if(fs.existsSync(root))for(const name of fs.readdirSync(root)){
    if(!/^[0-9a-f-]{36}$/.test(name))continue;
    const folder=path.join(root,name);
    const stat=fs.lstatSync(folder,{throwIfNoEntry:false});
    if(stat?.isDirectory()&&Date.now()-stat.mtimeMs>86400000)void remove(folder);
  }
  async function processJob(job){
    job.state='features';job.processing=true;
    const timer=setTimeout(()=>{job.timeout=true;job.child?.kill();},4*3600000);
    try{
      await run(job);
      if(job.plan&&!job.cancelled)job.geometry=await evidence.geometry(await fs.openAsBlob(job.file));
      if(job.timeout)throw Error('Tiempo agotado');
      job.state='ready';
    }catch(_){
      job.error=job.timeout?'Se agotaron las cuatro horas de procesamiento. Reduce el lote o la calidad.':
        job.state==='densifying'?'Faltan coincidencias fiables en tres vistas o memoria para el escaneo. Acércate con luz uniforme o prueba un perfil menor.':
        job.state==='archiving'?'No se pudo guardar la evidencia. Verifica el espacio disponible y la resolución del lote.':
        job.state==='training'?'No se completó el entrenamiento en GPU. Revisa el controlador gráfico o prueba con menos resolución.':
        job.state==='undistort'?'Se encontraron cámaras, pero falló la conversión de las fotos. Revisa la resolución y la memoria disponible.':
        job.state==='fitting'?'No se pudo ajustar la ruta al modelo generado.':
        job.state==='features'?'No se pudieron leer las fotos. Verifica la instalación local y el formato de las imágenes.':
        'No se encontró suficiente geometría común. Añade fotos nítidas desde distintas posiciones con zonas compartidas.';
      job.state='failed';
    }finally{
      clearTimeout(timer);
      // Evidence is opt-in, private to the job and has the same expiry.
      const entries=await fsp.readdir(job.dir).catch(()=>[]);
      const keep=new Set();
      if(job.state==='ready'){
        keep.add('stops').add('points.ply');
        if(job.cloudSample)keep.add(job.cloudSample.stage+'.ply');
        if(job.preview?.selected)keep.add('comparison.png');
        if(job.output==='gaussian')keep.add('tour.ply');
        if(job.alternative)keep.add('pi3x.ply');
        if(job.stats?.depthComparison?.views)keep.add('depth-pair.jpg');
        if(job.plan)keep.add('capture.zip').add('reviews');
      }
      await Promise.all(entries.filter(f=>!keep.has(f)).map(f=>remove(path.join(job.dir,f))));
      job.processing=false;job.touched=Date.now();
      if(job.cancelled)await remove(job.dir);
    }
  }
  async function handle(req,res,pathname){
    const actor=studio.requireEditor(req).id,method=req.method;
    const send=(value,status=200)=>json(res,status,value);
    if(pathname===route){
      if(method==='GET'){
        const job=Array.from(jobs.values()).find(j=>j.actor===actor);
        if(job)await latestSample(job);
        return send({enabled:installed(),training:installed('gaussian'),neural:installed('neural'),objects:installed('objects'),sam3:installed('objects')&&installed('sam3'),pi3x:installed('neural')&&installed('pi3x'),neuralFit:installed('neural')&&installed('gaussian'),fewViews:true,sweepValidation:true,sweepDetail:true,aerialGPS:true,detailValidation:true,surveyVersion:1,scanVersion:1,orientationVersion:1,limits,job:job&&description(job)});
      }
      if(method!=='POST')fail(405,'Operación no disponible.');
      const {total,profile,mode='photo',output='gaussian',scan=false,sharedLens=false,aerialGPS=false,longRoute=false,autoDetail=false,objects=false,orientations,plan:requested}=await readBody(req,128*1024,'La ficha supera 128 KiB.')||{};
      let plan;
      if(requested!==undefined){
        try{plan=survey.register(requested);}catch(e){fail(400,e.message);}
      }
      if(!['photo','aerial','sphere'].includes(mode)||!['gaussian','points'].includes(output))fail(400,'Origen o resultado no admitido.');
      if(typeof objects!=='boolean'||objects&&mode!=='photo')fail(400,'Los objetos requieren fotografías o fotogramas de perspectiva.');
      if(objects&&!installed('objects'))fail(503,'Instala el reconocimiento local con npm run setup:objects.');
      if(typeof longRoute!=='boolean'||longRoute&&mode!=='photo')fail(400,'La ruta larga requiere fotos o vídeo de perspectiva.');
      const maxViews=longRoute?limits.room:limits.max;
      if(typeof scan!=='boolean'||scan&&mode==='sphere')fail(400,'El escáner requiere imágenes de perspectiva normal.');
      if(typeof sharedLens!=='boolean'||sharedLens&&(!scan||mode!=='photo'))fail(400,'La lente fija requiere un barrido de cámara con el escáner activo.');
      if(typeof aerialGPS!=='boolean'||aerialGPS&&mode!=='aerial')
        fail(400,'El cruce por GPS solo está disponible en fotos verticales de dron.');
      if(sweepProfile(profile)&&(mode==='sphere'||output!=='gaussian'))
        fail(400,'El barrido validado requiere fotos de perspectiva y un modelo fotográfico.');
      if(fewViews(profile)&&(mode!=='photo'||total>24||output!=='gaussian'))
        fail(400,'El ajuste con pocas vistas requiere de 5 a 24 fotos y un modelo fotográfico.');
      const usesDepth=profile==='neural'||profile==='neuralFit'||profile==='pi3x';
      if(typeof autoDetail!=='boolean'||autoDetail&&profile!=='neuralFit')fail(400,'El ajuste automático requiere comparar los modelos.');
      if(profile==='neuralFit'&&total<10)fail(400,'Para comparar modelos necesitas al menos 10 vistas.');
      if(usesDepth&&(output!=='gaussian'||mode==='sphere'))
        fail(400,'La IA multivista requiere fotos de perspectiva y un modelo fotográfico.');
      if(usesDepth&&!installed('neural'))fail(503,'Instala la IA local con npm run setup:depth.');
      if(profile==='pi3x'&&plan)fail(400,'Usa un perfil de captura convencional para control dimensional.');
      if(profile==='pi3x'&&!installed('pi3x'))fail(503,'El ensayo local requiere npm run setup:pi3x.');
      if(profile!=='neural'&&profile!=='pi3x'&&!installed(output))fail(503,'Instala el motor en el servidor con npm run setup:photos.');
      if(typeof profile!=='string'||!Object.hasOwn(presets,profile)||!Number.isInteger(total)||total<limits.min||total>maxViews)
        fail(400,'Selecciona entre 5 y '+maxViews+' fotografías y una calidad válida.');
      if(orientations!==undefined&&(mode!=='photo'||!scan||!stations.validRows(orientations,total)))
        fail(400,'Las orientaciones deben corresponder a las fotografías del escáner, en el mismo orden.');
      if(jobs.size>=4||Array.from(jobs.values()).some(j=>j.actor===actor||!['failed','ready'].includes(j.state)))
        fail(409,'Hay un lote pendiente. Revisa el progreso o espera a que termine.');
      const id=randomUUID(),dir=path.join(root,id);
      fs.mkdirSync(path.join(dir,'input'),{recursive:true,mode:0o700});
      const job={id,actor,profile,mode,output,scan,orientations,sharedLens,aerialGPS,autoDetail,objects,sam3:objects&&installed('sam3'),dir,plan,revision:0,registered:new Date().toISOString(),file:path.join(dir,output==='points'?'points.ply':'tour.ply'),state:'upload',total,count:0,bytes:0,hashes:new Set(),touched:Date.now()};
      jobs.set(id,job);
      return send(description(job),201);
    }
    const [,id,action]=/^\/studio\/photos\/([0-9a-f-]{36})(?:\/(preview|image|model|alternative|depth-pair|points|cloud-sample|geometry|archive|review(?:-[1-9]\d{0,5})?|station-\d{1,3}|frame-\d{1,2}))?$/.exec(pathname)||[];
    const job=jobs.get(id);
    if(!job||job.actor!==actor)fail(404,'El lote ya no está disponible.');
    if(!action&&method==='DELETE'){cancel(job);return send({ok:true});}
    if(!action&&method==='GET'){await latestSample(job);return send(description(job));}
    if(action==='preview'&&method==='GET'){
      const view=job.preview;
      if(!view||job.state==='failed')fail(404,'Vista aún no disponible.');
      const file=view.selected?path.join(job.dir,'comparison.png'):sampleFile(job,view.step,view.index);
      return download(res,file,'avance.png','image/png');
    }
    if(action==='cloud-sample'&&method==='GET'){
      if(!job.scan||!job.cloudSample||job.state==='failed')fail(404,'Nube de avance aún no disponible.');
      const file=path.join(job.dir,job.cloudSample.stage+'.ply');
      return download(res,file,'avance.ply');
    }
    if(action==='geometry'&&job.scan&&job.state==='ready'){
      if(method!=='GET')fail(405,'Operación no disponible.');
      job.touched=Date.now();
      return send({version:1,id,mode:job.mode,profile:job.profile,poses:job.poses,frames:job.frameIndices,
        stats:job.stats,revision:job.revision,receipt:job.receipt});
    }
    if(job.plan&&job.state==='ready'&&(action?.startsWith('review')||action==='archive'||action?.startsWith('station-'))){
      const file=path.join(job.dir,'capture.zip');
      job.touched=Date.now();
      if(action.startsWith('review')){
        const {plan,registered,poses,stats,geometry}=job;
        const metadata={version:2,id,registered,plan,coverage:stats.coverage,mode:job.mode,profile:job.profile,
          geometry,limits:survey.limits,inputSha256:[...job.hashes]};
        if(method==='GET'){
          if(action!=='review'){
            const previous=Number(action.slice(7));
            if(previous<1||previous>job.revision)fail(404,'La revisión no está disponible.');
            return send(JSON.parse(await fsp.readFile(path.join(job.dir,'reviews',previous+'.json'),'utf8')));
          }
          return send({...metadata,revision:job.revision,poses,saved:job.saved});
        }
        if(method!=='POST'||action!=='review')fail(405,'Operación no disponible.');
        const payload=await readBody(req,512*1024,'Las marcas superan 512 KiB.');
        if(job.cancelled)fail(404,'El lote ya no está disponible.');
        if(job.saving||payload?.revision!==job.revision)fail(409,'El registro se modificó en otra ventana. Vuelve a abrir la inspección.');
        let report;
        try{report=survey.review(plan,poses,payload,stats.coverage);}catch(e){fail(400,e.message);}
        job.saving=true;
        try{
          const model=await fs.openAsBlob(job.file);
          if(await evidence.geometry(model)!==geometry)
            fail(409,'El modelo cambió después de alinear el lote. Repite el procesamiento.');
          if(report.scale){
            const file=job.output==='points'?model:await fs.openAsBlob(path.join(job.dir,'points.ply'));
            report.support=await cloudSupport(file,report);
          }
          const revision=job.revision+1;
          const receipt=survey.receipt({...plan,id,revision,geometry,pending:report.pending,
            pairs:report.rows.map(r=>[r.role,r.meters,r.model??null])});
          const saved=await evidence.seal({...metadata,...report,poses,receipt,revision,evaluated:new Date().toISOString()});
          req.studioWriteGuard();
          if(job.cancelled)fail(404,'El lote ya no está disponible.');
          const folder=path.join(job.dir,'reviews');
          await fsp.mkdir(folder,{recursive:true,mode:0o700});
          const target=path.join(folder,revision+'.json');
          try{
            await fsp.writeFile(target,JSON.stringify(saved),{mode:0o600});
            req.studioWriteGuard();
            if(job.cancelled)fail(404,'El lote ya no está disponible.');
          }catch(e){await fsp.unlink(target).catch(()=>{});throw e;}
          Object.assign(job,{revision,receipt,saved});
          return send(saved);
        }finally{job.saving=false;if(job.cancelled)await remove(job.dir);}
      }
      if(method!=='GET')fail(405,'Operación no disponible.');
      if(action==='archive')return download(res,file,'captura-'+id+'.zip','application/zip');
      const index=Number(action.slice(8)),station=job.stations[index];
      if(!station)fail(404,'Cámara no alineada.');
      const {offset,size}=station;
      if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(size)||size<1||size>limits.photo)
        fail(422,'Referencia de cámara no válida.');
      const handle=await fsp.open(file,'r');
      try{
        const buffer=Buffer.alloc(size);
        if((await handle.read(buffer,0,size,offset)).bytesRead!==size)fail(422,'Referencia incompleta.');
        const ext=imageType(buffer),body=pixelsOnly(buffer,ext);
        res.writeHead(200,{'Content-Type':ext==='jpg'?'image/jpeg':'image/png','Content-Length':body.length,
          'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
        return res.end(body);
      }finally{await handle.close();}
    }
    if(action?.startsWith('frame-')&&method==='GET'&&job.state==='ready'){
      const photo=job.result.photos.find(p=>p.index===Number(action.slice(6)));
      if(!photo)fail(404,'Foto no disponible.');
      const body=await fsp.readFile(path.join(job.dir,'stops',String(photo.index)));
      res.writeHead(200,{'Content-Type':photo.ext==='jpg'?'image/jpeg':'image/png','Content-Length':body.length,
        'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
      return res.end(body);
    }
    if(action==='depth-pair'&&method==='GET'){
      if(job.state!=='ready'||!job.stats?.depthComparison?.views)fail(404,'Comparación no disponible.');
      const body=await fsp.readFile(path.join(job.dir,'depth-pair.jpg'));
      res.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':body.length,
        'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'});
      return res.end(body);
    }
    if(action==='alternative'&&method==='GET'){
      if(job.state!=='ready'||!job.alternative)fail(404,'Modelo alternativo no disponible.');
      job.touched=Date.now();
      return download(res,job.alternative,job.stats.neural.model==='Pi3X'?'da3.ply':'pi3x.ply');
    }
    if(['model','points'].includes(action)&&method==='GET'&&job.state==='ready'){
      const file=action==='model'?job.file:path.join(job.dir,'points.ply');
      job.touched=Date.now();
      return download(res,file,(action==='points'?'puntos':'recorrido')+'.ply');
    }
    if(action!=='image'||method!=='POST'||job.uploading||job.state!=='upload')fail(409,'El lote no admite más imágenes.');
    job.uploading=true;
    try{
      const data=await readBody(req,Math.min(limits.photo,limits.total-job.bytes),'Límite de 48 MiB por foto y 1,5 GiB por lote.',true);
      if(job.cancelled)fail(409,'El lote se canceló.');
      const {type,w,h}=imageInfo(data,job.mode==='sphere');
      if(job.sharedLens){
        job.format??=w+'x'+h;
        if(job.format!==w+'x'+h)fail(400,'La foto '+(job.count+1)+' cambia de tamaño u orientación. Desactiva la lente fija para mezclar formatos.');
      }
      const hash=createHash('sha256').update(data).digest('hex');
      if(job.hashes.has(hash))fail(400,'La foto '+(job.count+1)+' ya está en el lote. Retira la copia y vuelve a intentarlo.');
      const file=String(job.count).padStart(4,'0')+'.'+type;
      await fsp.writeFile(path.join(job.dir,'input',file),data,{flag:'wx'});
      req.studioWriteGuard();
      if(job.cancelled)fail(409,'El lote se canceló.');
      job.hashes.add(hash);job.bytes+=data.length;job.count++;job.touched=Date.now();
      if(job.count===job.total)void processJob(job);
      return send(description(job));
    }catch(error){cancel(job);throw error;}
    finally{job.uploading=false;if(job.cancelled)void remove(job.dir);}
  }
  return {handle,close(){clearInterval(expiry);for(const job of jobs.values())cancel(job);}};
}

module.exports={detectVolumes,cloudSupport,createPhotoJobs,train,visualModel,fittedRoute,imageType,pixelsOnly};
