'use strict';
const room=require('./RoomCapture.cjs');
const quality=require('./CaptureQuality.cjs');
const nativePhoto=require('./NativePhoto.cjs');
const adaptive=require('./AutoCapture.cjs');

function frameScore(ctx,frame,prior){
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(frame,0,0,128,80);
  const raw=ctx.getImageData(0,0,128,80).data,pixels=new Uint8Array(128*80);
  let delta=0,detail=0;
  for(let i=0;i<pixels.length;i++){
    const p=i*4;
    pixels[i]=(raw[p]+2*raw[p+1]+raw[p+2])/4;
    if(prior)delta+=Math.abs(prior[i]-pixels[i]);
    if(i>128&&i%128)detail+=Math.abs(pixels[i]-pixels[i-1])+Math.abs(pixels[i]-pixels[i-128]);
  }
  return {pixels,detail:detail/pixels.length,delta:prior?delta/pixels.length:255};
}

async function encode(canvas,name,quality=.97){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
  if(!blob?.size)throw Error('No hay memoria para generar la foto. Prueba una resolución inferior.');
  return new File([blob],name,{type:'image/jpeg'});
}

// Track textured patches on the 128 × 80 luminance preview. This is a framing
// aid. It cannot determine parallax, a camera pose or a physical distance.
function trackPatches(a,b){
  const matches=[];
  function cost(i,j,other=b){
    let sum=0;
    for(let y=-256;y<=256;y+=128){
      for(let x=-2;x<=2;x++)sum+=Math.abs(a[i+y+x]-other[j+y+x]);
    }
    return sum/25;
  }
  for(let y=12;y<=68;y+=14)for(let x=16;x<116;x+=16){
    let i,texture=12;
    // Select a textured feature close to each grid node. A fixed pixel
    // often lands on a blank wall even if a useful edge is very close.
    for(let py=y-4;py<=y+4;py+=2)for(let px=x-6;px<=x+6;px+=2){
      const k=py*128+px;
      const value=cost(k,k+2,a)+cost(k,k+256,a);
      if(value>texture){texture=value;i=k;}
    }
    if(!i)continue;
    const cx=i%128,cy=(i-cx)/128;
    let best=Infinity,dx=0,dy=0,next=Infinity;
    for(let v=-Math.min(16,cy-2);v<=Math.min(16,77-cy);v++){
      for(let u=-Math.min(24,cx-2);u<=Math.min(24,125-cx);u++){
        const error=cost(i,i+128*v+u);
        if(error<best){next=best;best=error;dx=u;dy=v;}
        else next=Math.min(next,error);
      }
    }
    if(best<22&&best<.9*next)matches.push([dx,dy]);
  }
  const middle=values=>values.sort((x,y)=>x-y)[Math.floor(values.length/2)]||0;
  const dx=middle(matches.map(p=>p[0])),dy=middle(matches.map(p=>p[1]));
  const count=matches.filter(p=>Math.hypot(p[0]-dx,p[1]-dy)<=5).length;
  return {count,dx,dy,overlap:count>=5?(1-Math.abs(dx)/128)*(1-Math.abs(dy)/80):null};
}

// A slow pan or a portrait sweep can exceed the narrow search in a single
// tick. Recover only shifts agreed on by separated, textured patches. This
// never registers 3D geometry or equates image motion with metric distance.
function wideMatch(a,b){
  function reduce(p){
    const out=new Uint8Array(64*40);
    for(let y=0;y<40;y++)for(let x=0;x<64;x++){
      const i=2*x+256*y;
      out[x+64*y]=(p[i]+p[i+1]+p[i+128]+p[i+129])>>2;
    }
    return out;
  }
  // A rim or straight edge can match at many places in a 5x5 patch.
  // Rank distinct peaks across a larger area and tolerate a gentle arc.
  const from=reduce(a),to=reduce(b),matches=[],cost=new Float32Array(39*25);
  for(let y=6;y<36;y+=7)for(let x=6;x<59;x+=8){
    const k=x+64*y;
    let total=0,energy=0;
    for(let j=-256;j<=256;j+=64)for(let i=-4;i<=4;i++){
      const v=from[k+i+j];total+=v;energy+=v*v;
    }
    energy-=total*total/81;
    if(energy<8100)continue;
    let best=.8,dx,dy;
    cost.fill(0);
    for(let v=Math.max(4-y,-12);v<=Math.min(35-y,12);v++)
      for(let u=Math.max(4-x,-19);u<=Math.min(59-x,19);u++){
        const l=k+u+64*v;
        let sum=0,sq=0,prod=0;
        for(let j=-256;j<=256;j+=64)for(let i=-4;i<=4;i++){
          const c=to[l+i+j];sum+=c;sq+=c*c;prod+=from[k+i+j]*c;
        }
        sq-=sum*sum/81;
        if(sq<5200||Math.abs(sum-total)>81*34)continue;
        const score=cost[19+u+39*(12+v)]=(prod-sum*total/81)/Math.sqrt(sq*energy);
        if(score>best){best=score;dx=u;dy=v;}
      }
    if(dx===undefined)continue;
    let second=0;
    for(let i=0;i<cost.length;i++)if(cost[i]>second&&(i%39-19-dx)**2+(Math.floor(i/39)-12-dy)**2>6)second=cost[i];
    if(best-second>.035)matches.push({x,y,dx,dy});
  }
  let group=[];
  for(const p of matches){
    const nearby=matches.filter(q=>(q.dx-p.dx)**2+(q.dy-p.dy)**2<=13);
    if(nearby.length>group.length)group=nearby;
  }
  if(group.length<5||group.length*2<matches.length||
    new Set(group.map(p=>p.x)).size<3||new Set(group.map(p=>p.y)).size<2)return;
  const med=k=>2*group.map(p=>p[k]).sort((a,b)=>a-b)[group.length>>1];
  const dx=med('dx'),dy=med('dy');
  return {dx,dy,count:group.length,overlap:(1-Math.abs(dx)/128)*(1-Math.abs(dy)/80)};
}

function assess(sample,previous,live=false){
  let light=0,clipped=0;
  for(const v of sample.pixels){light+=v;if(v<6||v>249)clipped++;}
  light=Math.round(light/sample.pixels.length);
  let motion=previous?(sample.delta<1.2?{overlap:1}:trackPatches(previous,sample.pixels)):{};
  if(live&&previous&&motion.overlap==null&&sample.detail>=7&&sample.delta>=1.2)
    motion=wideMatch(previous,sample.pixels)||motion;
  let warning;
  if(light<38)warning='Busca más luz';
  else if(light>227||clipped>sample.pixels.length*.4)warning='Evita reflejos y contraluces';
  else if(sample.detail<7)warning='Enfoca un borde con textura';
  else if(previous){
    if(sample.delta<1.2||motion.overlap>(live ? .985 : .959))warning='Desplázate un poco, sin girar sobre el sitio';
    else if(motion.overlap==null||motion.overlap<.68)warning='Mantén un borde de la referencia a la vista';
  }
  return {...motion,light,clipped:clipped/sample.pixels.length,warning,ready:!warning};
}

// Shutter eligibility is independent of pose estimation. On a bend, a
// failed match can be the first useful photo of the next wall. Check for
// real image change after compensating for auto exposure. A saved photo
// never implies that the depth worker registered it to the previous one.
function sweepSample(sample,previous,priority=false,previousQuality){
  const info=assess(sample,previous,true);
  const {light,clipped,overlap}=info;
  if(sample.detail<3||light<26||light>240||clipped>.55||sample.delta<1.2)return info;
  const hold=adaptive.sweepGate(sample,previous,info,priority,previousQuality);
  if(hold)return {...info,hold,warning:hold==='soft'?'Avanza más despacio · Imagen movida':'Encuadre estable',ready:false};
  return {...info,ready:true,warning:undefined,reseed:!!previous&&(overlap==null||overlap<.68)};
}

function captureDelay(info,pending=0){
  if(!info.ready)return Infinity;
  const ms=info.reseed?225:info.overlap==null?0:info.overlap>.97?360:info.overlap>.93?245:info.overlap>.84?190:150;
  return (info.priority?Math.min(ms,165):ms)+Math.min(4,Math.max(0,pending-2))*35;
}

// Scan once at low resolution, then revisit only the selected instants.
function videoPlan(ctx,video,options){
  return adaptive.videoPlan(ctx,video,{...options,read:frameScore});
}

// A pair of close instants for callers seeking a single reference.
async function videoReference(ctx,video,prior,time,interval,seek,signal){
  const step=Math.min(.08,interval*.25);
  const samples=[];
  for(const at of [time,time+step]){
    signal.throwIfAborted();
    await seek(video,at,signal);signal.throwIfAborted();
    samples.push({...frameScore(ctx,video,prior),time:at});
  }
  const [chosen]=adaptive.keyframes(samples,1,{prior});
  if(chosen?.time===time){await seek(video,time,signal);signal.throwIfAborted();}
  return chosen;
}

const budget=room.photoBytes,clipBudget=128*1024*1024;
// Store numbered, already-compressed photographs without decoding them or
// retaining another whole batch in RAM. One bounded local job fits ZIP32.
async function photoArchive(files,signal,progress){
  if(!files.length||files.length>room.workstationLimit||files.reduce((s,f)=>s+f.size,0)>budget)throw Error('Lote de fotos no válido.');
  return archive(files.map((file,i)=>({file,path:'Vista-'+String(i+1).padStart(4,'0')+(file.type==='image/png'?'.png':'.jpg')})),signal,progress);
}
async function archive(entries,signal,progress){
  if(!entries.length||entries.length>8192||entries.reduce((sum,e)=>sum+e.file.size,0)>room.archiveBytes)
    throw Error('El proyecto supera 1,5 GiB o 8192 archivos. Guarda cada ruta por separado.');
  const {checksum}=require('./ScanArchive.cjs');
  const parts=[],directory=[];
  let offset=0,centralSize=0;
  for(const [i,{file,path}] of entries.entries()){
    if(!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.[a-z0-9]+$/.test(path))throw Error('Nombre de archivo no válido.');
    const name=new TextEncoder().encode(path);
    const crc=await checksum(file,signal);
    const local=new DataView(new ArrayBuffer(30)),entry=new DataView(new ArrayBuffer(46));
    local.setUint32(0,0x04034b50,true);local.setUint16(4,20,true);
    const t=new Date(file.lastModified);
    local.setUint16(10,(t.getHours()<<11)|(t.getMinutes()<<5)|(t.getSeconds()>>1),true);
    local.setUint16(12,((t.getFullYear()-1980)<<9)|((t.getMonth()+1)<<5)|t.getDate(),true);
    local.setUint32(14,crc,true);local.setUint32(18,file.size,true);local.setUint32(22,file.size,true);
    local.setUint16(26,name.length,true);
    entry.setUint32(0,0x02014b50,true);entry.setUint16(4,20,true);
    new Uint8Array(entry.buffer).set(new Uint8Array(local.buffer,4),6);
    entry.setUint32(42,offset,true);
    parts.push(local,name,file);directory.push(entry,name);
    offset+=30+name.length+file.size;centralSize+=46+name.length;
    progress(i+1);
  }
  const end=new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);end.setUint16(8,entries.length,true);end.setUint16(10,entries.length,true);
  end.setUint32(12,centralSize,true);end.setUint32(16,offset,true);
  return new Blob([...parts,...directory,end],{type:'application/zip'});
}

// Per-open, aggregate-only diagnostics. Deliberately exclude device IDs,
// filenames, clock times, browser identity, coordinates and sensor readings.
function cameraStats(){
  const events={opened:0,denied:0,unavailable:0,disconnected:0,background:0,discarded:0,errors:0};
  const modes=new Map();
  let video;
  return {
    events,
    open(width,height,hz){
      events.opened++;
      video={width,height,nominalFps:Number.isFinite(hz)&&hz>0?Math.round(10*hz)/10:null};
    },
    write(source,ref,elapsed){
      if(!['sensor','video'].includes(source)||!Number.isFinite(elapsed)||elapsed<0)return;
      if(!modes.has(source))modes.set(source,{width:0,height:0,count:0,bins:new Uint32Array(2001),maxMs:0});
      const row=modes.get(source);
      row.width=ref?.width||null;row.height=ref?.height||null;row.count++;
      row.maxMs=Math.max(row.maxMs,Math.round(elapsed));
      row.bins[Math.min(2000,Math.round(elapsed/5))]++;
    },
    report(){
      const writes=Array.from(modes,([source,{width,height,count,bins,maxMs}])=>{
        let pending=Math.ceil(.95*count);
        return {source,width,height,count,p95Ms:5*bins.findIndex(n=>(pending-=n)<=0),maxMs};
      });
      return {format:'smarttwin.camera-timing',version:1,events:{...events},video:video||null,writes};
    }
  };
}

function cameraProblem(e){
  return ({NotAllowedError:'Permite la cámara para este sitio y vuelve a intentarlo.',
    NotFoundError:'Conecta una cámara o selecciona un archivo.',
    NotReadableError:'La cámara está ocupada o desconectada. Cierra otras aplicaciones e inténtalo de nuevo.',
    OverconstrainedError:'Esta cámara no admite los ajustes solicitados. Prueba otra resolución.',
    SecurityError:'El navegador ha bloqueado la cámara.'})[e.name]||e.message||'No se pudo abrir la cámara.';
}

function open({node,button,select,check,accept,project,onDismiss,maxFrames=project?room.archiveLimit:room.workstationLimit}){
  const preview=!!project,stats=preview?cameraStats():null;
  const dialog=node('dialog',undefined,document.body);dialog.className='st-survey st-scanner';
  dialog.setAttribute('aria-label','Escáner 3D con cámara');
  const header=node('header',undefined,dialog),heading=node('div',undefined,header);
  node('strong','Escáner 3D',heading);
  node('small',preview?'Guardado local · Sin subir imágenes':'Captura local · Sin micrófono',heading);
  button(header,'Cerrar',()=>dismiss()).name='scan-close';
  const main=node('main',undefined,dialog),strip=node('div',undefined,main);
  const count=node('strong','',strip),format=node('small','Cámara apagada',strip);
  const surface=node('section',undefined,main);
  const video=node('video',undefined,surface);video.muted=true;video.playsInline=true;
  const grid=node('div',undefined,surface);grid.className='st-camera-grid';
  const guide=node('span','',surface);
  const telemetry=node('div',undefined,main);
  const light=node('span','Luz —',telemetry),focus=node('span','Detalle —',telemetry),overlap=node('span','Solape —',telemetry);
  const aside=node('aside',undefined,dialog);
  const camera=select(aside,'Cámara',[{value:'',label:'Trasera preferida'}],'');camera.name='scan-camera';
  const resolution=select(aside,'Resolución del vídeo',[
    {value:4096,label:'Habitación · 4:3 hasta 4096 × 3072'},
    {value:3840,label:'4K · 3840 × 2160'},{value:1920,label:'Full HD · 1920 × 1080'},
    {value:1280,label:'HD · 1280 × 720'}
  ],preview?1920:3840);resolution.name='scan-resolution';
  const connect=button(aside,'Activar cámara',start);connect.className='primary';
  const torch=button(aside,'Encender luz',toggleTorch);torch.hidden=true;
  const modes=select(aside,'Modo',[
    {value:'photo',label:'Foto manual'},{value:'auto',label:'Barrido automático'},
    {value:'video',label:'Vídeo continuo'},{value:'native',label:'Foto nativa'}
  ],preview?'auto':'photo');modes.name='scan-mode';
  aside.prepend(connect,modes.parentElement);
  const diagnostics=node('small','',aside);diagnostics.className='scan-quality';
  const stillLabel=node('label',undefined,aside);stillLabel.className='st-survey-check';
  const still=node('input',undefined,stillLabel);still.type='checkbox';still.name='scan-still';
  node('span','Foto del sensor en Foto y Barrido · Mayor peso y posible GPS en los originales',stillLabel);
  const burstLabel=node('label',undefined,aside);burstLabel.className='st-survey-check';
  const burst=node('input',undefined,burstLabel);burst.type='checkbox';burst.name='scan-burst';
  node('span','Ráfaga de detalle · Foto hasta Full HD. Mantén la cámara quieta. Guarda la foto base y una textura local si mejora.',burstLabel);
  still.onchange=()=>{burst.checked=false;refresh();};
  burst.onchange=()=>{if(burst.checked)still.checked=false;refresh();};
  const how=node('small','',aside);
  let browse,importing=false,savingVideo=false,countAtStart=0,savingFrame,exposure;
  if(preview){
    const input=node('input',undefined,aside);
    input.type='file';input.multiple=true;input.hidden=true;input.accept='image/jpeg,image/png,video/mp4,video/webm,.zip';
    browse=button(aside,'Elegir fotos o vídeo',()=>input.click());
    connect.after(browse);
    browse.name='scan-import';browse.textContent='Fotos, vídeo o ZIP';
    input.onchange=async()=>{
      const batch=Array.from(input.files);input.value='';
      if(!batch.length||busy||opening||packing||automatic||recorder||importing||project.locked)return;
      try{
        check();
        if(batch.length===1&&/\.zip$/i.test(batch[0].name)){
          stop();importing=true;refresh();
          await project.importRoute(batch[0]);
          if(project.shots.length>=3)completeCapture();
          return;
        }
        const movie=batch.length===1&&/^video\/(mp4|webm)$/.test(batch[0].type);
        if(!movie&&(batch.length+project.total>maxFrames||batch.some(f=>!['image/jpeg','image/png'].includes(f.type))))
          throw Error('Selecciona entre 1 y '+maxFrames+' fotos JPG o PNG, o un vídeo MP4 o WebM.');
        if(batch.reduce((n,f)=>n+f.size,0)>(movie?clipBudget:project.capacity-project.used)||!movie&&batch.some(f=>f.size>48*1048576))
          throw Error('Reduce el lote. Cada foto admite hasta 48 MiB y cada vídeo hasta 128 MiB.');
        stop();importing=true;refresh();
        await project.import(batch.sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true})),movie);
        completeCapture();
      }catch(error){status.textContent=error.message;}
      finally{importing=false;refresh();}
    };
  }
  // The platform camera app can offer sensor modes outside getUserMedia.
  // Keep its returned file, including its orientation, for the original ZIP.
  const system=node('input',undefined,aside);
  system.type='file';system.hidden=true;system.name='scan-native-photo';
  system.setAttribute('capture','environment');system.accept='image/*';
  system.onchange=async()=>{
    const file=system.files[0];system.value='';
    if(!file||closed||busy||opening||stream||importing||packing||savingVideo||!nativeMode()||viewCount()>=maxFrames)return;
    importing=true;refresh();
    try{
      check();
      if(!['image/jpeg','image/png'].includes(file.type))throw Error('Elige JPG o PNG. Si tu móvil guarda HEIC, usa el formato compatible de la cámara.');
      if(file.size>48*1048576)throw Error('La foto supera los 48 MiB por toma.');
      let size;
      if(preview){
        if(!await project.append(file,null,null,false,'device',null,project.captureAim?.())){
          status.textContent='Vista repetida o sin detalle. Da un paso lateral y vuelve a enfocar.';return;
        }
        size=project.reference;
      }else{
        if(bytes+file.size>budget)throw Error('Lote lleno. Guarda estas fotos antes de continuar.');
        size=await nativePhoto.photoInfo(file);
        const shape=size.width+' × '+size.height;
        if(sensorShape&&sensorShape!==shape)throw Error('Mantén la misma resolución y orientación.');
        if(closed)return;
        // Studio sorts uploads by name. Native apps may return random or repeated names.
        const name='Vista-'+String(files.length+1).padStart(4,'0')+'.'+size.type;
        sensorShape=shape;deviceBatch=true;
        files.push(new File([file],name,{type:file.type,lastModified:file.lastModified}));
        bytes+=file.size;showLast();
      }
      status.textContent='Original guardado · '+quality.dimensions(size.width,size.height);
    }catch(e){status.textContent=e.message;}
    finally{importing=false;if(!closed)refresh();}
  };
  const lastImage=node('img',undefined,aside);lastImage.alt='Última vista aceptada';lastImage.hidden=true;
  const backup=button(aside,'Guardar fotos ZIP',savePhotos);backup.name='scan-backup';
  const undo=button(aside,'Retirar última',removeLast);
  const download=node('a','Guardar vídeo en el dispositivo',aside);
  const tips=node('details',undefined,aside);
  node('summary','Cómo obtener profundidad',tips);
  if(preview){
    node('p','Rodea el objeto o recorre la habitación. Conserva parte de lo que ya viste al girar. Mantén la misma lente y el zoom.',tips);
    node('p','El barrido guarda las vistas nuevas aunque se pierda el enlace. Toca Guía solo si quieres superponer la última foto. Las zonas sin coincidencias se revisan al unir el recorrido.',tips);
  }else{
    node('p','Rodea el objeto por arriba, por el centro y por abajo. En una sala, recorre las paredes y vuelve al inicio. Mantén la distancia, el objetivo y la orientación del dispositivo. Evita cristal, movimiento y zoom.',tips);
    node('p','La profundidad se calcula después de procesar. Incluye referencias medidas si necesitas escala física. Para una cámara externa, conéctala y elígela tras conceder permiso.',tips);
  }
  const footer=node('footer',undefined,dialog);
  const status=node('span','',footer);status.setAttribute('role','status');
  const shutter=button(footer,'Tomar foto',capture);shutter.className='primary';shutter.name='scan-shutter';
  const finish=button(footer,'Usar vistas',finishBatch);finish.name='scan-finish';
  const sampleCanvas=document.createElement('canvas'),canvas=document.createElement('canvas');
  sampleCanvas.width=128;sampleCanvas.height=80;
  const ctx=sampleCanvas.getContext('2d',{willReadFrequently:true});
  const files=[],history=[];
  const media=navigator.mediaDevices;
  let stream,track,timer,epoch=0,automatic=false,busy=false,opening=false,closed=false;
  let bytes=0,last=0,thumbnail,recorder,clip,clipURL,recordingAt,torchOn=false,cameraId,dimensions;
  let sensor,photoSettings,sensorShape,recordShape,packing,deviceBatch=false;
  let focusReference,focusScore,softTicks=0;
  const nativeMode=()=>modes.value==='native';
  const sweepMode=()=>modes.value==='auto'||modes.value==='sphere';
  const prior=()=>preview?project.reference?.pixels:history.at(-1)?.pixels;
  const viewCount=()=>preview?project.total:files.length;
  const videoMode=()=>modes.value==='video';
  const size=()=>video.videoWidth+' × '+video.videoHeight;
  const ready=()=>!!track&&track.readyState==='live'&&video.readyState>=2&&video.videoWidth>0;
  function refresh(){
    const running=automatic||!!recorder,locked=running||busy||opening||!!packing||importing||savingVideo;
    const frozen=preview&&project.locked;
    camera.disabled=locked||!!files.length||!!clip;
    resolution.disabled=camera.disabled||!!(preview&&project.captureInput);
    const input=preview?project.captureInput:files.length?(deviceBatch?'device':sensorShape?'sensor':'video'):null;
    if(input)still.checked=input==='sensor';
    if(input==='device')modes.value='native';
    if((input&&input!=='device'&&nativeMode())||(input==='sensor'&&videoMode()))modes.value='photo';
    modes.disabled=locked||!!clip||frozen||input==='device';
    modes.options[3].disabled=!!input&&input!=='device';
    camera.parentElement.hidden=resolution.parentElement.hidden=nativeMode();
    stillLabel.hidden=nativeMode()||videoMode()||(!sensor&&!!stream&&!still.checked)||(!stream&&!window.ImageCapture);
    still.disabled=locked||!!input;
    burstLabel.hidden=!preview||modes.value!=='photo'||input==='sensor';
    burst.disabled=locked||ready()&&video.videoWidth*video.videoHeight>2100000;
    torch.disabled=busy||opening;
    const actual=preview&&project.reference;
    const lastSize=actual?.width?quality.dimensions(actual.width,actual.height):sensorShape;
    diagnostics.textContent=(ready()?'Vídeo recibido · '+quality.dimensions(video.videoWidth,video.videoHeight)+
      (sensor?photoSettings?' · Foto solicitada hasta '+quality.dimensions(photoSettings.imageWidth,photoSettings.imageHeight):
        ' · Foto según el dispositivo':' · Solo fotogramas de vídeo'):'Activa la cámara para comprobar la resolución.')+
      (lastSize?' · Última foto guardada · '+lastSize:'')+
      (actual?.enhanced?' · Textura de ráfaga '+(actual.enhanced.factor===2?'2× ':'')+(actual.enhanced.bracket?'con varias exposiciones':''):'')+
      (burst.checked&&!burstLabel.hidden&&ready()?(video.videoWidth*video.videoHeight>2100000?
        ' · Reduce a Full HD para la ráfaga':quality.exposures(track)?' · Compensación de exposición disponible':' · Ráfaga con luz constante'):'');
    connect.classList.toggle('primary',!stream);
    modes.options[2].disabled=!!files.length||input==='sensor'||!window.MediaRecorder;
    connect.disabled=nativeMode()||opening||busy||!!clip||!!recorder||importing||savingVideo||frozen;
    connect.textContent=stream?'Apagar cámara':'Activar cámara';
    torch.hidden=!track?.getCapabilities?.().torch;
    torch.textContent=torchOn?'Apagar luz':'Encender luz';
    count.textContent=clip?'Vídeo preparado':recorder?'Grabando · '+Math.floor((Date.now()-recordingAt)/1000)+' s':
      files.length+' / '+maxFrames+' vistas · '+(bytes/1048576).toFixed(1)+' MiB';
    format.textContent=ready()?size():opening?'Abriendo cámara…':'Cámara apagada';
    how.textContent=videoMode()?'Graba un recorrido de hasta 90 s. Podrás elegir el tramo y las vistas antes de procesar.':
      sweepMode()?'Desplázate alrededor del objeto. Cada nueva vista se guarda aunque cambies de dirección.':
      'Toma de 5 a '+maxFrames+' fotos con un 70–80 % de solape. Mantén el móvil estable al disparar.';
    shutter.textContent=videoMode()?recorder?'Detener vídeo':'Grabar vídeo':sweepMode()?automatic?'Pausar barrido':'Iniciar barrido':'Tomar foto';
    shutter.disabled=!!clip||(!running&&(!ready()||busy||files.length>=maxFrames));
    finish.textContent=videoMode()?'Usar vídeo':'Usar '+files.length+(files.length===1?' vista':' vistas');
    finish.disabled=locked||(!clip&&files.length<5);
    if(preview){
      browse.disabled=locked||frozen;
      browse.hidden=!!stream;
      const n=viewCount();
      how.textContent=videoMode()?'El vídeo conserva el recorrido y se extraen fotos durante la grabación.':'Cambia de posición para ver cada objeto desde varios ángulos.';
      count.textContent=n+(n===1?' vista':' vistas')+(recorder?' · '+Math.floor((Date.now()-recordingAt)/1000)+' s':'');
      finish.textContent='Nube 3D';
      finish.disabled=locked||(!n&&!project.lastClip);
      shutter.disabled=frozen||importing||savingVideo||opening||(!running&&(busy||n>=maxFrames));
      if(!stream)shutter.textContent=videoMode()?'Grabar vídeo':sweepMode()?'Iniciar barrido':'Activar cámara';
      if(project.automaticFlow&&sweepMode())
        shutter.textContent=automatic?'Ver escena':n?'Seguir escaneando':'Escanear';
      if(project.automaticFlow&&videoMode()&&recorder)shutter.textContent='Ver escena';
      if(modes.value==='sphere'&&!automatic)shutter.textContent=n?'Continuar 360°':'Iniciar 360°';
      project.setBusy?.(locked,!!stream,automatic,busy);
    }
    if(nativeMode()){
      shutter.textContent='Tomar foto nativa';
      shutter.disabled=locked||frozen||viewCount()>=maxFrames;
      diagnostics.textContent='Elige la máxima resolución en la cámara del dispositivo. El JPG o PNG original puede incluir GPS.'+
        (lastSize?' · Última foto · '+lastSize:'');
      how.textContent='Cada toma cuenta como una vista. Mantén la misma lente, resolución y orientación.';
    }
    undo.textContent=clip?'Retirar vídeo':'Retirar última';
    backup.hidden=!files.length;backup.disabled=locked;
    if(packing){shutter.disabled=true;connect.disabled=true;}
    undo.hidden=preview?true:!clip&&!files.length;
    undo.disabled=locked;
    download.hidden=!clip;
    grid.hidden=!ready();
    if(ready()){
      const ratio=Math.min(surface.clientWidth/video.videoWidth,surface.clientHeight/video.videoHeight);
      grid.style.width=video.videoWidth*ratio+'px';grid.style.height=video.videoHeight*ratio+'px';
      if(sensorShape)format.textContent='Foto · '+sensorShape;
    }
    if(!stream){
      if(nativeMode())format.textContent=sensorShape||'Cámara del dispositivo';
      if(actual?.width){
        light.textContent=actual.width+' × '+actual.height;
        focus.textContent=(actual.width*actual.height/1000000).toLocaleString('es-EC',{maximumFractionDigits:2})+' MP';
        overlap.textContent=(actual.file.size/1048576).toLocaleString('es-EC',{maximumFractionDigits:2})+' MiB';
      }else{
        light.textContent='Luz —';focus.textContent='Detalle —';overlap.textContent='Solape —';
      }
    }
    if(!stream)guide.textContent=nativeMode()&&!frozen?'Foto nativa · El original puede incluir GPS':frozen?'Ruta cerrada · Nube 3D':importing?'Guardando referencias…':opening?'Esperando permiso':preview?(viewCount()?'Listo para continuar':'Mantén un borde común entre las tomas'):'Activa la cámara para encuadrar';
  }

  async function devices(){
    if(!media?.enumerateDevices)return;
    try{
      const list=(await media.enumerateDevices()).filter(v=>v.kind==='videoinput'&&v.deviceId);
      if(closed||!list.length)return;
      const id=track?.getSettings?.().deviceId||cameraId||camera.value;
      camera.replaceChildren();
      node('option','Trasera preferida',camera).value='';
      for(const [i,d] of list.entries())node('option',d.label||'Cámara '+(i+1),camera).value=d.deviceId;
      if(list.some(d=>d.deviceId===id))camera.value=id;
    }catch(_){/* Browsers may hide the list until permission is granted. */}
  }
  function stop(){
    epoch++;automatic=opening=busy=false;last=0;exposure=null;
    focusReference=focusScore=undefined;softTicks=0;
    clearInterval(timer);
    if(recorder&&recorder.state!=='inactive')recorder.stop();
    if(track)track.onended=null;
    stream?.getTracks().forEach(t=>t.stop());stream=track=null;
    video.pause();video.srcObject=null;torchOn=false;sensor=photoSettings=null;
    canvas.width=canvas.height=1;
    refresh();
  }
  async function start(shoot=false){
    if(stream){stop();return;}
    if(!window.isSecureContext||!media?.getUserMedia){
      status.textContent='Abre esta página por HTTPS o en localhost. También puedes cargar las fotos o un vídeo desde el dispositivo.';return;
    }
    const token=++epoch;
    if(shoot===true&&preview)project.resumeCapture();
    opening=true;status.textContent='Solicitando acceso a la cámara…';refresh();
    try{
      check();
      const id=cameraId||camera.value,width=Number(resolution.value);
      const reference=preview&&project.captureInput==='video'&&project.reference;
      const wide=width===4096;
      const constraints={...(id?{deviceId:{exact:id}}:{facingMode:{ideal:'environment'}}),
        width:{ideal:reference?.width||width},height:{ideal:reference?.height||(wide?3072:width*9/16)},
        frameRate:{ideal:30}};
      if(wide&&!reference)Object.assign(constraints,{aspectRatio:{ideal:4/3},resizeMode:{ideal:'none'}});
      const incoming=await media.getUserMedia({audio:false,video:constraints});
      if(closed||token!==epoch||document.hidden){incoming.getTracks().forEach(t=>t.stop());return;}
      stream=incoming;check();track=stream.getVideoTracks()[0];
      track.onended=()=>{if(token===epoch){if(stats)stats.events.disconnected++;stop();status.textContent='Se desconectó la cámara. Se conservan las vistas tomadas.';}};
      if(wide&&track.applyConstraints){
        const caps=track.getCapabilities?.()||{};
        const advanced=['focusMode','exposureMode','whiteBalanceMode'].filter(key=>caps[key]?.includes('continuous'))
          .map(key=>({[key]:'continuous'}));
        if(advanced.length)await track.applyConstraints({...constraints,advanced}).catch(()=>{});
        if(token!==epoch||closed)return;
      }
      video.srcObject=stream;await video.play();
      if(token!==epoch)return;
      if(typeof window.ImageCapture==='function'){
        try{const device=new ImageCapture(track);sensor=typeof device.takePhoto==='function'?device:null;}catch(_){sensor=null;}
      }
      if(sensor?.getPhotoCapabilities){
        // Video sweeps do not need still-photo settings on the critical path.
        const settings=async()=>{
          let timeout;
          try{
            const caps=await Promise.race([sensor.getPhotoCapabilities(),new Promise(resolve=>{timeout=setTimeout(resolve,1200);})]);
            if(token!==epoch)return;
            photoSettings=quality.photoSize(caps);
            if(!opening)refresh();
          }catch{/* Use the camera's default photo size. */}
          finally{clearTimeout(timeout);}
        };
        if(preview&&!still.checked&&shoot===true&&(videoMode()||sweepMode()))void settings();
        else await settings();
        if(token!==epoch)return;
      }
      if(still.checked&&!videoMode()&&!sensor){
        if(!sensorShape&&(!preview||!project.captureInput))still.checked=false;
        status.textContent='Este navegador no ofrece foto directa. Usa el vídeo en una ruta nueva o importa fotos.';
        shoot=false;
      }else status.textContent='';
      stats?.open(video.videoWidth,video.videoHeight,track.getSettings?.().frameRate);
      opening=false;void devices();
      if(shoot===true&&preview){
        if(videoMode())record();
        else if(sweepMode())automatic=true;
      }
      // Activate the selected guide before sampling the first video frame.
      refresh();
      timer=setInterval(monitor,105);monitor();
    }catch(e){
      if(token===epoch){
        const denied=['NotAllowedError','SecurityError'].includes(e.name);
        if(stats)stats.events[denied?'denied':'unavailable']++;
        stop();status.textContent=cameraProblem(e);
      }
    }
  }
  async function toggleTorch(){
    const current=track;
    try{
      const prior=current.getConstraints?.()||{};
      await current.applyConstraints({...prior,advanced:[...(prior.advanced||[]).filter(v=>!('torch' in v)),{torch:!torchOn}]});
      if(current===track){torchOn=!torchOn;refresh();}
    }catch(_){status.textContent='No fue posible cambiar la iluminación.';}
  }
  // Keep one new exposure while the previous one is being compressed or
  // committed to IndexedDB. Never let a slow device accumulate raw frames.
  async function recordFrames(sample,sphere){
    const token=epoch;
    let shot={sample,started:performance.now(),aim:project.captureAim?.(),sphere};
    while(shot&&token===epoch){
      exposure=shot;
      await snap(shot.sample,shot);
      if(shot.source)shot.source.width=1;
      if(exposure===shot)exposure=null;
      shot=shot.next;
      if(shot&&(token!==epoch||viewCount()>=maxFrames)){
        shot.source.width=1;return;
      }
    }
  }
  function monitor(tap=false){
    if(!ready())return;
    const capturing=automatic||preview&&recorder?.state==='recording';
    const guiding=preview&&automatic&&modes.value==='sphere';
    const buffer=busy&&preview&&capturing&&!guiding&&exposure&&
      !still.checked&&video.videoWidth*video.videoHeight<=8294400;
    if(busy&&!buffer)return;
    if((dimensions||recordShape)&&(dimensions||recordShape)!==size()){
      stop();status.textContent='Cambió la resolución. Vuelve a la orientación anterior para continuar el lote.';return;
    }
    const reference=buffer?exposure.sample.pixels:prior();
    const sample=frameScore(ctx,video,reference);
    const now=performance.now();
    if(focusReference!==reference){
      focusReference=reference;softTicks=0;
      focusScore=reference&&adaptive.inspect({pixels:reference,detail:buffer?exposure.sample.detail:
        preview?project.reference?.detail||0:history.at(-1)?.detail||0});
    }
    const info=guiding?quality.sphereSample(sample,reference):capturing?
      sweepSample(sample,reference,!!project?.priority,softTicks<2?focusScore:null):assess(sample,reference,preview);
    if(info.hold==='soft')softTicks++;
    if(preview&&capturing){
      info.priority=project.priority&&sample.detail>=7&&info.light>=38&&info.light<=227&&info.clipped<.4;
      sample.zoom=track.getSettings?.().zoom;
    }
    // The motion sample, camera frame and target belong to one exposure.
    // No speculative second exposure while a target is being committed.
    const decision=guiding?project.sphere.sample(video,track,info,now,tap):null;
    // A guide that just released control to free sweep needs a new sample.
    if(guiding&&!decision)return;
    const eligible=guiding?!!decision.pose:info.ready&&
      now-(buffer?exposure.started:last)>=captureDelay(info,preview?project.pendingDepth:0);
    const due=capturing&&!project?.roomPaused&&viewCount()<maxFrames&&eligible;
    if(buffer){
      if(due){
        // A slow write leaves one slot for the next shot. Improve its
        // sharpness only within the same framing, never skip a turn.
        const pending=exposure.next;
        if(pending&&(adaptive.change(pending.sample.pixels,sample.pixels).fraction>.16||
          adaptive.inspect(sample).score<1.08*adaptive.inspect(pending.sample).score))return;
        const source=pending?.source||document.createElement('canvas');
        if(!pending){source.width=video.videoWidth;source.height=video.videoHeight;}
        source.getContext('2d').drawImage(video,0,0);
        exposure.next={source,sample,started:now,aim:project.captureAim?.()};
      }
      return;
    }
    light.textContent='Luz '+Math.round(info.light*100/255)+' %';
    focus.textContent='Detalle '+(sample.detail>=15?'alto':sample.detail>=7?'medio':'bajo');
    overlap.textContent='Solape '+(info.overlap!=null?'≈ '+Math.round(info.overlap*100)+' %':'—');
    guide.dataset.ready=String(info.ready);
    if(decision){
      guide.dataset.ready=String(!!decision.pose||decision.holding);
      guide.textContent=decision.hint;
      status.textContent=decision.status;
    }else if(!preview||!project.guide?.(sample,info,automatic,!!recorder)){
      const message=info.warning||(capturing?'Capturando':'Encuadre listo');
      if(guide.textContent!==message)guide.textContent=message;
    }
    if(recorder&&Date.now()-recordingAt>=90000&&recorder.state==='recording'){recorder.stop();return;}
    if(due){
      if(guiding)guide.textContent='Guardando foto…';
      savingFrame=preview?recordFrames(sample,decision?.pose):snap(sample);
    }else if(recorder)refresh();
  }
  function showLast(){
    if(thumbnail)URL.revokeObjectURL(thumbnail);
    lastImage.hidden=!files.length;
    if(files.length)lastImage.src=thumbnail=URL.createObjectURL(files.at(-1));
    else{thumbnail=null;lastImage.removeAttribute('src');cameraId=dimensions=sensorShape=null;deviceBatch=false;}
  }
  async function captureBurst(token,w,h){
    const extra=document.createElement('canvas');
    extra.width=w;extra.height=h;
    const context=extra.getContext('2d',{willReadFrequently:true});
    const checkFrame=()=>{
      if(token!==epoch||!ready()||w!==video.videoWidth||h!==video.videoHeight)
        throw Error('El encuadre cambió durante la ráfaga.');
    };
    const read=()=>{
      checkFrame();
      context.drawImage(video,0,0);
      return context.getImageData(0,0,w,h);
    };
    const lightLevel=()=>frameScore(ctx,video).pixels.reduce((sum,v)=>sum+v,0)/(128*80);
    const initialLight=lightLevel();
    const next=async(settle,sign)=>{
      checkFrame();
      const initial=video.currentTime,start=performance.now();
      for(let i=0;i<22;i++){
        await new Promise(resolve=>setTimeout(resolve,40));
        checkFrame();
        if(video.currentTime<=initial)continue;
        if(!settle)return;
        // A driver can acknowledge a change before the corresponding
        // exposure arrives. Wait for a change in the delivered pixels.
        if(performance.now()-start>=160&&sign*(lightLevel()-initialLight)>Math.max(4,initialLight*.09))return;
      }
      throw Error('La cámara no cambió la exposición a tiempo.');
    };
    try{
      const frames=await quality.burstFrames(track,read,next);
      const {enhanced}=await project.probe({burst:frames});
      return enhanced;
    }finally{extra.width=1;}
  }
  async function snap(sample,shot){
    if(busy||!ready()||viewCount()>=maxFrames||importing||savingVideo||project?.roomPaused)return;
    if(sample.detail===0){status.textContent='Imagen sin detalle. Espera a que se vea la escena antes de disparar.';return;}
    if(!shot?.sphere&&prior()&&sample.delta<1.2){status.textContent='Esta vista se parece a la anterior. Cambia de posición.';return;}
    const token=epoch,started=shot?.started??performance.now(),continuous=!!shot||automatic||!!recorder;
    const source=shot?.source||video,aim=preview&&(shot?shot.aim:project.captureAim?.());
    busy=true;refresh();
    try{
      check();
      const w=video.videoWidth,h=video.videoHeight,shape=size();
      if(Math.min(w,h)<240||Math.max(w,h)>8192||w*h>32000000)throw Error('Elige una resolución entre 240 px por lado y 32 MP.');
      if(dimensions&&shape!==dimensions)throw Error('Mantén la orientación del dispositivo.');
      const name='Vista-'+String(viewCount()+1).padStart(4,'0');
      let file,stillSize,enhanced;
      const multi=preview&&burst.checked&&modes.value==='photo'&&!still.checked&&w*h<=2100000;
      const direct=still.checked&&!videoMode();
      if(preview&&!continuous)sample.zoom=track.getSettings?.().zoom;
      const captured=preview&&continuous&&!direct?await project.encodeVideoFrame(source):null;
      if(token!==epoch||closed)return;
      if(captured){
        file=new File([captured.original],name+'.jpg',{type:'image/jpeg'});
      }else if(direct){
        if(!sensor)throw Error('Activa la misma cámara para completar el lote de fotos.');
        const photo=await quality.requestPhoto(sensor,photoSettings,()=>token===epoch&&!closed).catch(()=>{throw Error('Falló la foto directa. Reintenta o inicia una ruta con fotogramas de vídeo.');});
        if(token!==epoch)return;
        if(!['image/jpeg','image/png'].includes(photo.type))throw Error('Formato del sensor no admitido. Usa el fotograma de vídeo.');
        if(photo.size>48*1048576)throw Error('La foto supera 48 MiB. Usa una resolución menor en una nueva ruta.');
        // The project writer already decodes the original. Avoid a second
        // full-size bitmap on mobile, where a single still can exceed 200 MB.
        if(!preview){
          const {width,height}=await nativePhoto.photoInfo(photo);
          if(token!==epoch)return;
          stillSize=width+' × '+height;
          if(sensorShape&&stillSize!==sensorShape)throw Error('La resolución de la foto cambió. Mantén el mismo objetivo y orientación.');
        }
        file=new File([photo],name+(photo.type==='image/png'?'.png':'.jpg'),{type:photo.type});
      }else{
        if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
        canvas.getContext('2d').drawImage(source,0,0);
        if(multi){
          guide.textContent='Mantén la cámara quieta · Ráfaga';
          try{enhanced=await captureBurst(token,w,h);}
          catch(e){
            if(token!==epoch)return;
            if(!ready()){stop();status.textContent=e.message;return;}
          }
          if(token!==epoch)return;
        }
        file=await encode(canvas,name+'.jpg',preview&&(automatic||recorder) ? .95 : .97);
      }
      if(closed||epoch!==token)return;
      if(preview){
        if(continuous&&!project.guide)guide.textContent='Guardando vista '+(viewCount()+1)+'…';
        const added=await project.append(file,direct?null:captured?.metadata||canvas,sample,continuous,direct?'sensor':'video',enhanced,aim,shot?.sphere);
        if(token!==epoch)return;
        if(shot?.sphere)project.sphere.committed(added);
        if(added)stats.write(direct?'sensor':'video',project.reference,performance.now()-started);
        else stats.events.discarded++;
        if(!added){last=performance.now();status.textContent=project.retryReason||'Vista repetida. Desplázate un poco más.';return;}
        // Encoding and durable storage already consumed part of the interval.
        last=started;
        if(direct)status.textContent='Foto de sensor guardada · '+project.reference.width+' × '+project.reference.height;
        if(multi)status.textContent=project.reference.enhanced?'Foto y textura de ráfaga guardadas.':'Se guardó la foto base. La ráfaga no añadió detalle utilizable.';
        if(viewCount()>=maxFrames){
          automatic=false;
          if(recorder?.state==='recording')recorder.stop();
          status.textContent='Ruta llena. Crea otra ruta para seguir capturando.';
        }
        return;
      }
      if(bytes+file.size>budget||file.size>48*1048576)throw Error('Límite de memoria de captura. Usa el lote o reduce la resolución.');
      sensorShape=stillSize;files.push(file);history.push({pixels:sample.pixels,detail:sample.detail});bytes+=file.size;last=started;
      cameraId=track.getSettings?.().deviceId||camera.value;dimensions=shape;
      status.textContent=files.length<5?'Faltan '+(5-files.length)+' vistas para procesar.':'Vistas preparadas para reconstrucción.';
      if(files.length>=maxFrames)automatic=false;
      showLast();
    }catch(e){
      if(token!==epoch)return;
      if(stats)stats.events.errors++;
      if(shot?.next){shot.next.source.width=1;shot.next=null;}
      automatic=false;if(recorder?.state==='recording')recorder.stop();status.textContent=e.message;
    }
    finally{if(epoch===token){busy=false;refresh();}}
  }
  function record(){
    if(recorder){if(recorder.state==='recording')recorder.stop();return;}
    try{
      const type=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/mp4','video/webm']
        .find(t=>MediaRecorder.isTypeSupported?.(t));
      const rec=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),videoBitsPerSecond:video.videoWidth*video.videoHeight>2200000?36000000:14000000});
      const chunks=[];let length=0,failed=false;
      rec.ondataavailable=e=>{
        if(!e.data.size||closed)return;
        length+=e.data.size;chunks.push(e.data);
        if(length>=clipBudget&&rec.state==='recording')rec.stop();
      };
      rec.onerror=()=>{failed=true;status.textContent='No se pudo grabar. Prueba el barrido automático.';};
      rec.onstop=async()=>{
        await savingFrame;
        if(closed||recorder!==rec)return;
        recorder=null;
        if(!failed&&chunks.length){
          const mime=chunks[0].type||rec.mimeType||type||'video/webm';
          const name='Recorrido.'+(mime.includes('mp4')?'mp4':'webm');
          if(preview){
            const movie=new File(chunks,name,{type:mime});
            savingVideo=true;recordShape=null;stop();
            try{
              await project.clip(movie);
              if(viewCount()-countAtStart<2)await project.import([movie],true,true);
              if(!document.hidden)completeCapture();else project.prepareModel();
            }catch(e){status.textContent=e.message;}
            finally{savingVideo=false;refresh();}
            return;
          }
          clip=new File(chunks,name,{type:mime});
          download.download=name;download.href=clipURL=URL.createObjectURL(clip);
          status.textContent='Vídeo local · '+(clip.size/1048576).toFixed(1)+' MiB.'+(preview?'':' Elige el tramo al volver al editor.');
        }else{recordShape=null;status.textContent='No se obtuvo vídeo. Prueba el barrido automático.';}
        stop();
      };
      countAtStart=viewCount();recordShape=size();rec.start(1000);recorder=rec;recordingAt=Date.now();status.textContent='Grabando solo imagen…';refresh();
    }catch(_){recordShape=null;status.textContent='Este dispositivo no admite la grabación solicitada. Usa el barrido automático.';}
  }
  function completeCapture(){
    if(closed||!preview)return;
    if(project.shots.length<3){
      status.textContent='Faltan vistas para el modelo. Sigue caminando de lado con un borde en común.';
      return;
    }
    if(project.automaticFlow&&!document.hidden&&!project.roomPaused&&dialog.open&&
       !document.querySelector('dialog[open]:not(.st-scanner)')){
      stop();project.openResult();
    }else project.prepareModel();
  }
  function capture(){
    if(preview&&!automatic&&!recorder&&(sweepMode()||videoMode()))project.beginGuide?.(!!stream);
    if(nativeMode()){system.click();return;}
    if(preview&&!stream){void start(true);return;}
    if(videoMode()){
      if(preview&&!recorder)project.resumeCapture();
      record();return;
    }
    if(sweepMode()){
      automatic=!automatic;
      if(preview){
        if(automatic)project.resumeCapture();
        else{
          const token=epoch;
          Promise.resolve(savingFrame).then(()=>{
            if(token===epoch&&!closed&&!automatic)completeCapture();
          });
        }
      }
      refresh();monitor();return;
    }
    void snap(frameScore(ctx,video,prior()));
  }
  async function savePhotos(){
    if(packing||busy||automatic||!files.length)return;
    packing=new AbortController();refresh();
    try{
      const archive=await photoArchive(files,packing.signal,n=>{status.textContent='Guardando '+n+' / '+files.length+' fotos…';});
      if(closed)return;
      check();
      require('./CaptureSurface.cjs').download(archive,'fotos-escaneo.zip','application/zip');
      status.textContent='Archivo local preparado. Comprueba la descarga antes de descartar las fotos.';
    }catch(e){if(!closed)status.textContent=e.message;}
    finally{packing=null;if(!closed)refresh();}
  }
  function removeLast(){
    if(clip){URL.revokeObjectURL(clipURL);download.removeAttribute('href');clip=clipURL=recordShape=null;}
    else if(files.length){bytes-=files.pop().size;history.pop();showLast();}
    status.textContent='';refresh();
  }
  function finishBatch(){
    if(preview){stop();project.review();return;}
    try{
      check();
      const [width,height]=(sensorShape||dimensions||recordShape).split(' × ').map(Number);
      accept(clip?[clip]:files.slice(),!!clip,Math.max(width,height),!!sensorShape);
      close();
    }catch(e){status.textContent=e.message;}
  }
  function dismiss(){
    if(preview){
      if(recorder){if(recorder.state==='recording')recorder.stop();return;}
      if(busy||savingVideo||importing){status.textContent='Termina de guardar antes de cerrar.';return;}
      if(project.store.temporary&&viewCount()&&!window.confirm('Sin almacenamiento local. ¿Cerrar sin guardar?'))return;
      close();onDismiss?.();return;
    }
    if(!(files.length||clip||recorder||busy)||window.confirm('¿Cerrar y descartar la captura local?')){close();onDismiss?.();}
  }
  function background(){
    if(document.hidden&&!nativeMode()&&(opening||stream)){
      if(stats)stats.events.background++;
      stop();status.textContent='Captura pausada. Activa la cámara para continuar.';
    }
  }
  function close(){
    if(closed)return;
    closed=true;packing?.abort();stop();document.removeEventListener('visibilitychange',background);
    window.removeEventListener('pagehide',close);
    media?.removeEventListener?.('devicechange',devices);
    if(thumbnail)URL.revokeObjectURL(thumbnail);
    if(clipURL)URL.revokeObjectURL(clipURL);
    files.length=history.length=0;clip=recorder=null;
    dialog.close();dialog.remove();
  }
  dialog.oncancel=e=>{e.preventDefault();dismiss();};
  dialog.onkeydown=e=>e.stopPropagation();
  camera.onchange=resolution.onchange=()=>{if(stream){stop();void start();}};
  modes.onchange=()=>{if(nativeMode()&&stream)stop();refresh();};
  document.addEventListener('visibilitychange',background);
  window.addEventListener('pagehide',close);
  media?.addEventListener?.('devicechange',devices);
  dialog.showModal();
  if(preview)project.mount({dialog,header,heading,main,strip,aside,surface,footer,guide,torch,modes,
    browse,connect,camera,resolution,diagnostics,stats,stillLabel,burstLabel,how,tips,finish,shutter,stop,refresh,status,
    shootTarget:()=>{if(automatic&&modes.value==='sphere'&&!document.hidden)monitor(true);}});
  refresh();void devices();
  if(!preview)status.textContent='Las imágenes se envían a Studio solo cuando pulses Procesar fotografías.';
  return close;
}
module.exports={open,cameraStats,captureDelay,sweepSample,assess,videoPlan,videoReference,trackPatches,photoArchive,archive,frameScore,encode};
