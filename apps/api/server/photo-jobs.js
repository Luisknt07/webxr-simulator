'use strict';
const fs=require('node:fs');
const fsp=fs.promises;
const path=require('node:path');
const {spawn}=require('node:child_process');
const {randomUUID,createHash}=require('node:crypto');
const {ApiError}=require('./validation');
const survey=require('../../../packages/project-model/shared/capture-survey.cjs');
const cloud=require('../../../packages/project-model/shared/point-cloud.cjs');
const {ply}=require('../../../packages/render-three/workers/PointCloudReader.mjs');

const route='/studio/photos';
const runtime=path.resolve(__dirname,'../../../data/photo-engine');
const brush=path.join(runtime,'brush',process.platform==='win32'?'brush_app.exe':'brush_app');
const mib=1024*1024;
const presets={
  few:{size:1600,steps:3000,limit:240000,sh:1},
  sweep:{size:1600,steps:3000,limit:360000,sh:2},
  sweepDetail:{size:3072,steps:6000,limit:600000,sh:2},
  fewDetail:{size:1600,steps:6000,limit:240000,sh:1},
  proof:{size:1280,steps:1000,limit:90000,sh:1},
  standard:{size:2048,steps:10000,limit:400000,sh:2},
  fine:{size:4096,steps:30000,limit:800000,sh:3},
  native:{size:8192,steps:30000,limit:800000,sh:3}
};
const limits={min:5,max:160,photo:48*mib,total:1536*mib};
const fail=(status,message)=>{throw new ApiError(status,message,'photo_job');};

// Bound decoded size before handing a source to the native image reader.
function imageInfo(b,sphere=false){
  let w=0,h=0,type='jpg';
  if(b.length>=33&&b.toString('hex',0,16)==='89504e470d0a1a0a0000000d49484452'){
    type='png';w=b.readUInt32BE(16);h=b.readUInt32BE(20);
  }else if(b[0]===255&&b[1]===216){
    let p=2;
    while(p+9<b.length&&b[p]===255){
      while(b[p]===255)p++;
      if(p+8>=b.length)break;
      const marker=b[p++],length=b.readUInt16BE(p);
      if(length<2||p+length>b.length||marker===218||marker===217)break;
      if([192,193,194].includes(marker)&&length>=8){
        w=b.readUInt16BE(p+5);h=b.readUInt16BE(p+3);break;
      }
      p+=length;
    }
  }
  if(Math.min(w,h)<240||Math.max(w,h)>16384||w*h>64000000)
    fail(400,'Usa fotos JPG o PNG de hasta 64 megapíxeles y al menos 240 px por lado.');
  if(sphere&&Math.abs(w/h-2)>.02)fail(400,'Necesitas panoramas 360° ya unidos en una sola imagen de proporción 2:1.');
  return {type,w,h};
}
function imageType(b,sphere){return imageInfo(b,sphere).type;}

// Keep calibrated pixels for selected stops only. Drop camera EXIF, GPS, XMP
// and comments losslessly, without a second JPEG encode.
function pixelsOnly(data,extension){
  const png=extension==='png';
  let offset=png?8:2;
  const parts=[data.subarray(0,offset)];
  while(offset<data.length){
    const begin=offset;
    if(png){
      const length=data.readUInt32BE(offset),kind=data.toString('ascii',offset+4,offset+8);
      offset+=length+12;
      if(offset>data.length)break;
      if(['IHDR','PLTE','tRNS','gAMA','sRGB','IDAT','IEND'].includes(kind))parts.push(data.subarray(begin,offset));
      if(kind==='IEND')return Buffer.concat(parts);
    }else{
      if(data[offset]!==255)break;
      while(data[offset]===255)offset++;
      const marker=data[offset++];
      if(marker===218)return Buffer.concat([...parts,data.subarray(begin)]);
      const size=data.readUInt16BE(offset);
      if(size<2||offset+size>data.length)break;
      offset+=size;
      if(marker!==254&&(marker<=224||marker>239))parts.push(data.subarray(begin,offset));
    }
  }
  throw Error('Foto calibrada incompleta');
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

// Match the exact frame used by the viewer, even when a mobile GPU decimates the splats.
async function fittedRoute(file,poses,pointsOnly=false){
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
    let cursor=0;
    for(let i=0;i<n;i++){
      const target=distance*i/(n-1);
      while(cursor<candidates.length-(n-i)&&Math.abs(candidates[cursor+1].distance-target)<Math.abs(candidates[cursor].distance-target))cursor++;
      const {pose}=candidates[cursor];
      frames.push(pose.depth?{...pose,depth:{...pose.depth,radius:pose.depth.radius/span}}:pose);
      views.push(candidates[cursor++].view);
    }
    cloud.normalize({asset:'capture',up:'y',views});
    return {views,size,splats:count,frames};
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
        const phase=/^STUDIO (features|matching|mapping|undistort|densifying|archiving|insufficient)$/.exec(line);
        if(phase)job.state=phase[1];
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
function trainingArgs(profile,steps,validation=false){
  const {size,limit,sh}=presets[profile],few=profile==='few'||profile==='sweep',detail=detailProfile(profile);
  const growth=detail&&validation?4100:Math.round(steps*(few ? .65 : detail ? .68 : .8));
  return ['dataset','--total-steps',String(steps),'--max-resolution',String(size),
    '--max-splats',String(limit),'--sh-degree',String(sh),'--refine-every',few?'24':detail?'60':steps<=1000?'50':'100',
    '--growth-stop-iter',String(growth),'--export-every',String(steps),
    ...(few?['--ssim-weight','0.28','--mean-noise-weight','24']:[]),
    ...(validation?['--eval-split-every','5','--eval-every',String(samples(profile)[0]),'--eval-save-to-disk']:[]),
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

async function reconstruct(job){
  const {size}=presets[job.profile];
  if(job.plan){
    await fsp.writeFile(path.join(job.dir,'plan.json'),JSON.stringify({
      version:1,id:job.id,registered:job.registered,mode:job.mode,profile:job.profile,
      scan:job.scan,sharedLens:job.sharedLens,plan:job.plan,inputSha256:[...job.hashes]
    },null,2),{flag:'wx'});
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
  if(job.output==='gaussian'){
    try{
      await train(job);
    }catch(error){
      if(job.cancelled||job.timeout)throw error;
      // A GPU/driver failure must not waste a valid CPU reconstruction.
      job.stats.trainingFailed=true;
      job.output='points';job.file=path.join(job.dir,'points.ply');
    }
  }
  if(job.cancelled||job.timeout)return;
  job.state='fitting';
  const {frames,...result}=await fittedRoute(job.file,poses,job.output==='points');
  job.result={...result,photos:await references(job,frames)};
  if(job.scan)job.frameIndices=frames.map(p=>p.index);
}

function createPhotoJobs({store,studio,json,readBody,run=reconstruct,installed=(type='points')=>(type==='points'||fs.existsSync(brush))&&fs.existsSync(path.join(runtime,'lib','pycolmap'))}){
  const root=path.join(store.dataDir,'photo-jobs');
  const jobs=new Map();
  const remove=name=>fsp.rm(name,{force:true,recursive:true,maxRetries:4,retryDelay:300}).catch(()=>{});
  const description=({id,mode,output,profile,scan,sharedLens,aerialGPS,state,count,total,stats,result,error,preview,plan,revision,receipt})=>
    ({id,mode,output,profile,scan,sharedLens,aerialGPS,state,count,total,stats,result,error,...(preview?{preview}:{}),...(plan?{plan,revision,receipt}:{})});
  function cancel(job){
    jobs.delete(job.id);job.cancelled=true;job.child?.kill();
    if(!job.processing&&!job.uploading)void remove(job.dir);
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
      await Promise.all(entries.filter(f=>job.state!=='ready'||!(f==='stops'||f==='comparison.png'&&job.preview?.selected||f==='points.ply'||f==='tour.ply'&&job.output==='gaussian'||job.plan&&f==='capture.zip')).map(f=>remove(path.join(job.dir,f))));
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
        return send({enabled:installed(),training:installed('gaussian'),fewViews:true,sweepValidation:true,sweepDetail:true,aerialGPS:true,detailValidation:true,surveyVersion:1,scanVersion:1,limits,job:job&&description(job)});
      }
      if(method!=='POST')fail(405,'Operación no disponible.');
      const {total,profile,mode='photo',output='gaussian',scan=false,sharedLens=false,aerialGPS=false,plan:requested}=await readBody(req,65536,'La ficha supera 64 KiB.')||{};
      let plan;
      if(requested!==undefined){
        try{plan=survey.plan(requested);}catch(e){fail(400,e.message);}
      }
      if(!['photo','aerial','sphere'].includes(mode)||!['gaussian','points'].includes(output))fail(400,'Origen o resultado no admitido.');
      if(typeof scan!=='boolean'||scan&&mode==='sphere')fail(400,'El escáner requiere imágenes de perspectiva normal.');
      if(typeof sharedLens!=='boolean'||sharedLens&&(!scan||mode!=='photo'))fail(400,'La lente fija requiere un barrido de cámara con el escáner activo.');
      if(typeof aerialGPS!=='boolean'||aerialGPS&&mode!=='aerial')
        fail(400,'El cruce por GPS solo está disponible en fotos verticales de dron.');
      if(sweepProfile(profile)&&(mode==='sphere'||output!=='gaussian'))
        fail(400,'El barrido validado requiere fotos de perspectiva y un modelo fotográfico.');
      if(fewViews(profile)&&(mode!=='photo'||total>24||output!=='gaussian'))
        fail(400,'El ajuste con pocas vistas requiere de 5 a 24 fotos y un modelo fotográfico.');
      if(!installed(output))fail(503,'Instala el motor en el servidor con npm run setup:photos.');
      if(typeof profile!=='string'||!Object.hasOwn(presets,profile)||!Number.isInteger(total)||total<limits.min||total>limits.max)
        fail(400,'Selecciona entre 5 y 160 fotografías y una calidad válida.');
      if(jobs.size>=4||Array.from(jobs.values()).some(j=>j.actor===actor||!['failed','ready'].includes(j.state)))
        fail(409,'Hay un lote pendiente. Revisa el progreso o espera a que termine.');
      const id=randomUUID(),dir=path.join(root,id);
      fs.mkdirSync(path.join(dir,'input'),{recursive:true,mode:0o700});
      const job={id,actor,profile,mode,output,scan,sharedLens,aerialGPS,dir,plan,revision:0,registered:new Date().toISOString(),file:path.join(dir,output==='points'?'points.ply':'tour.ply'),state:'upload',total,count:0,bytes:0,hashes:new Set(),touched:Date.now()};
      jobs.set(id,job);
      return send(description(job),201);
    }
    const [,id,action]=/^\/studio\/photos\/([0-9a-f-]{36})(?:\/(preview|image|model|points|geometry|archive|review|station-\d{1,3}|frame-\d{1,2}))?$/.exec(pathname)||[];
    const job=jobs.get(id);
    if(!job||job.actor!==actor)fail(404,'El lote ya no está disponible.');
    if(!action&&method==='DELETE'){cancel(job);return send({ok:true});}
    if(!action&&method==='GET'){await latestSample(job);return send(description(job));}
    if(action==='preview'&&method==='GET'){
      const view=job.preview;
      if(!view||job.state==='failed')fail(404,'Vista aún no disponible.');
      const file=view.selected?path.join(job.dir,'comparison.png'):sampleFile(job,view.step,view.index);
      return download(job,res,file,'avance.png','image/png');
    }
    if(action==='geometry'&&job.scan&&job.state==='ready'){
      if(method!=='GET')fail(405,'Operación no disponible.');
      job.touched=Date.now();
      return send({version:1,id,mode:job.mode,profile:job.profile,poses:job.poses,frames:job.frameIndices,
        stats:job.stats,revision:job.revision,receipt:job.receipt});
    }
    if(job.plan&&job.state==='ready'&&(action==='review'||action==='archive'||action?.startsWith('station-'))){
      const file=path.join(job.dir,'capture.zip');
      job.touched=Date.now();
      if(action==='review'){
        const {plan,registered,poses,stats}=job;
        const metadata={version:1,id,registered,plan,coverage:stats.coverage,mode:job.mode,profile:job.profile,
          limits:survey.limits,inputSha256:[...job.hashes]};
        if(method==='GET'){
          const saved=job.draft&&{...metadata,...survey.review(plan,poses,job.draft,stats.coverage),
            revision:job.revision,evaluated:job.evaluated,receipt:job.receipt};
          return send({...metadata,revision:job.revision,poses,saved});
        }
        if(method!=='POST')fail(405,'Operación no disponible.');
        const payload=await readBody(req,512*1024,'Las marcas superan 512 KiB.');
        if(job.cancelled)fail(404,'El lote ya no está disponible.');
        if(payload?.revision!==job.revision)fail(409,'El registro se modificó en otra ventana. Vuelve a abrir la inspección.');
        let report;
        try{report=survey.review(plan,poses,payload,stats.coverage);}catch(e){fail(400,e.message);}
        req.studioWriteGuard();
        const {marks,issues,inspected}=report;
        const revision=job.revision+1;
        const receipt=survey.receipt({...plan,id,revision,pending:report.pending,
          pairs:report.rows.map(r=>[r.role,r.meters,r.model??null])});
        const evaluated=new Date().toISOString();
        Object.assign(job,{draft:{marks,issues,inspected},revision,receipt,evaluated});
        return send({...metadata,...report,receipt,revision,evaluated});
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

module.exports={createPhotoJobs,train,fittedRoute,imageType,pixelsOnly};
