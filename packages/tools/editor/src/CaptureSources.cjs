'use strict';
const {frameScore,videoPlan,encode,open:openCamera}=require('../../../scene-capture/CameraScanner.cjs');
const movie=require('../../../navigation-ui/LocalVideo.cjs');
const nativePhoto=require('../../../scene-capture/NativePhoto.cjs');
const adaptive=require('../../../scene-capture/AutoCapture.cjs');
const {workstationLimit}=require('../../../scene-capture/RoomCapture.cjs');
const tour=require('../../../project-model/shared/panorama-tour.cjs');
const settings=[
  ['light','Exposición (EV)',-2,2,.1],['contrast','Contraste',-50,50,1],
  ['color','Saturación',-100,80,1],['warm','Temperatura',-40,40,1],['detail','Nitidez',0,100,1]
];
const neutral=()=>Object.fromEntries(settings.map(([key])=>[key,0]));
const changed=values=>settings.some(([key])=>values[key]!==0);
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));

// A single recipe for preview and original resolution. Strips have a one-row
// halo so the sharpening kernel never leaves lines at the strip boundaries.
function tone(source,out,w,h,recipe){
  if(out.width!==w)out.width=w;
  if(out.height!==h)out.height=h;
  const ctx=out.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(source,0,0,w,h);
  if(!changed(recipe))return;
  const exposure=2**(recipe.light/2.2),contrast=1+recipe.contrast/100;
  const sat=1+recipe.color/100,sharp=recipe.detail/100,heat=recipe.warm/200;
  const scale=[1+heat,1,1-heat],stride=w*4;
  let carry;
  for(let row=0;row<h;row+=128){
    const rows=Math.min(128,h-row);
    const input=ctx.getImageData(0,row,w,Math.min(rows+1,h-row)).data;
    const output=ctx.createImageData(w,rows),dst=output.data;
    for(let i=0;i<dst.length;i+=4){
      const l=.213*input[i]+.715*input[i+1]+.072*input[i+2];
      for(let c=0;c<3;c++){
        const k=i+c;
        let v=input[k];
        if(sharp){
          const top=i<stride?(carry?carry[k]:v):input[k-stride];
          const bottom=k+stride<input.length?input[k+stride]:v;
          const left=i%stride?input[k-4]:v,right=i%stride<stride-4?input[k+4]:v;
          v+=sharp*clamp(v-(top+bottom+left+right)*.25,-30,30);
        }
        dst[k]=((l+(v-l)*sat)*exposure*scale[c]-127.5)*contrast+127.5;
      }
      dst[i+3]=input[i+3];
    }
    carry=input.slice((rows-1)*stride,rows*stride);
    ctx.putImageData(output,0,row);
  }
}

async function decode(file){
  const pic=new Image(),url=URL.createObjectURL(file);
  try{pic.src=url;await pic.decode();return pic;}
  catch(_){throw Error('No se pudo leer '+file.name);}
  finally{URL.revokeObjectURL(url);}
}
function checkSize(w,h,sphere){
  if(sphere)tour.checkSize(w,h);
  if(Math.min(w,h)<240||Math.max(w,h)>16384||w*h>64000000)throw Error('Usa una imagen de 240 px por lado como mínimo y hasta 64 megapíxeles.');
}

// Meter thumbnails in file order. Keep each selected original (including EXIF)
// intact and release the decoder before moving to the next photo.
async function selectPhotos(files,sphere,signal,update){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=80;
  const ctx=canvas.getContext('2d',{willReadFrequently:true}),frames=[];
  for(const [index,file] of files.entries()){
    signal.throwIfAborted();
    update('Comparando fotos · '+(index+1)+' / '+files.length);
    const info=/\.webp$/i.test(file.name)?null:await nativePhoto.photoInfo(file);
    if(info)checkSize(info.width,info.height,sphere);
    const image=info&&typeof createImageBitmap==='function'?await nativePhoto.decodePhoto(file,384,info):await decode(file);
    try{
      signal.throwIfAborted();
      if(!info)checkSize(image.width,image.height,sphere);
      const {pixels,detail}=frameScore(ctx,image);
      frames.push({index,pixels,detail});
    }finally{image.close?.();}
  }
  const selected=adaptive.keyframes(frames,frames.length,{sphere,stills:true});
  if(selected.length<5)throw Error('Solo se distinguen '+selected.length+' vistas útiles. Añade fotos desde otros puntos o desmarca Automático para revisar el lote completo.');
  return new Set(selected.map(frame=>frame.index));
}

async function extract(file,options,signal,update){
  const url=URL.createObjectURL(file),canvas=document.createElement('canvas');
  const sample=document.createElement('canvas');sample.width=128;sample.height=80;
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  let video,bytes=0;
  const frames=[];
  try{
    video=await movie.open(url,signal);
    const {videoWidth:w,videoHeight:h,duration}=video;
    checkSize(w,h,options.sphere);
    const from=options.start,to=options.end||duration;
    if(!(from>=0&&to>from&&to<=duration+.05&&Number.isFinite(to)))throw Error('Revisa el inicio y el fin. El vídeo debe tener una duración definida.');
    const span=to-from;
    const requested=options.count||Math.max(8,Math.ceil(span*(options.sphere?2:3)));
    const count=Math.min(requested,Math.floor(span*10),options.maximum||workstationLimit,workstationLimit);
    if(count<5)throw Error('Selecciona un tramo más largo en el que la cámara avance.');
    const plan=options.filter?await videoPlan(ctx,video,{from,to,limit:count,sphere:options.sphere,seek:movie.seek,signal,
      progress:(i,n)=>update('Buscando movimiento y nitidez · '+i+' / '+n)}):
      Array.from({length:count},(_,i)=>({time:from+span*(i+.5)/count}));
    if(plan.length<5)throw Error('Solo se distinguen '+plan.length+' vistas útiles. Avanza entre posiciones con la cámara y evita girar sobre el mismo punto.');
    for(const [i,shot] of plan.entries()){
      signal.throwIfAborted();
      update('Preparando vistas · '+(i+1)+' / '+plan.length);
      await movie.seek(video,shot.time,signal);
      signal.throwIfAborted();
      if(video.videoWidth!==w||video.videoHeight!==h)throw Error('Cambió el tamaño del vídeo. Divide el clip en ese punto.');
      tone(video,canvas,w,h,options.recipe);
      const selected=await encode(canvas,'Fotograma-'+String(i+1).padStart(4,'0')+'.jpg');
      bytes+=selected.size;
      if(bytes>options.max)throw Error('El tramo supera el tamaño máximo. Extrae menos fotogramas.');
      frames.push(selected);
    }
    return frames;
  }finally{if(video)movie.release(video);URL.revokeObjectURL(url);canvas.width=1;}
}

function mount({panel,input,node,button,select,editor,assertCurrent,container,selected,onScan}){
  let closeCamera,closePlan;
  const camera=button(panel,'Escanear con cámara',()=>{
    if(busy)return;
    assertCurrent();
    closeCamera=openCamera({node,button,select,check:assertCurrent,
      accept(batch,clip,side,native){
        if(busy)throw Error('Hay otra operación en curso.');
        if(files.length&&!window.confirm('¿Reemplazar la selección actual por esta captura?'))throw Error('Se conserva la selección anterior.');
        source.value=clip?'video':'photo';input.value='';refresh();
        if(clip){count.value='';start.value=end.value=0;filter.checked=true;}
        selected(batch);onScan(side,native);
      }});
  });
  camera.className='ed-photo-camera';
  panel.insertBefore(camera,input);
  const source=select(panel,'Origen de la captura',[
    {value:'photo',label:'Fotos · Cámara, móvil o dron oblicuo'},
    {value:'aerial',label:'Dron · Fotos verticales hacia el suelo'},
    {value:'sphere',label:'Fotos 360° · Equirectangulares 2∶1'},
    {value:'video',label:'Vídeo · Cámara, móvil o dron'},
    {value:'videoAerial',label:'Vídeo de dron · Cámara hacia el suelo'},
    {value:'video360',label:'Vídeo 360° · Equirectangular 2∶1'}
  ],'photo');
  source.name='capture-source';panel.insertBefore(source.parentElement,input);
  const advice=node('p','',panel);panel.insertBefore(advice,input);
  const planner=button(panel,'Planificar captura y revisar GPS',()=>{
    assertCurrent();
    closePlan?.();
    closePlan=require('../../../scene-capture/CapturePlanner.cjs').open({
      mode:mode()==='aerial'?'aerial':'wall',source:video()?[]:files
    });
  });
  planner.name='capture-plan';panel.insertBefore(planner,input);
  const movieBox=node('div',undefined,panel);movieBox.className='ed-capture-movie';
  const number=(label,key,value,max)=>{
    const field=node('input',undefined,node('label',label,movieBox));
    Object.assign(field,{type:'number',min:key==='count'?5:0,max,value,step:key==='count'?1:.1,name:'capture-'+key});return field;
  };
  const count=number('Máximo de vistas','count','',workstationLimit),start=number('Desde (s)','start',0,86400),end=number('Hasta (s)¹','end',0,86400);
  node('small','¹ Cero usa el final del vídeo. Elige un tramo continuo sin cortes.',movieBox);
  const filterRow=node('label',undefined,movieBox),filter=node('input',undefined,filterRow);
  filter.type='checkbox';filter.checked=true;filterRow.className='ed-photo-keep';
  count.placeholder='Automático';filter.name='capture-filter';
  node('span','Elegir vistas nítidas según el desplazamiento y omitir pausas',filterRow);
  const lab=node('details',undefined,panel);
  node('summary','Laboratorio fotográfico',lab);
  const tools=node('div',undefined,lab);
  const choose=select(tools,'Vista previa',[]);choose.name='capture-preview';
  const preview=node('canvas',undefined,tools);preview.className='ed-capture-preview';
  const notice=node('p','',tools);
  let files=[],recipe=neutral(),local=new Map(),picture,serial=0,busy=false,loaded=false;
  const single=node('input',undefined,node('label','Ajustar solo la foto seleccionada',tools));
  single.type='checkbox';single.name='capture-single';
  const handles=new Map();
  const video=()=>source.value.startsWith('video');
  const mode=()=>video()?(source.value==='video360'?'sphere':source.value==='videoAerial'?'aerial':'photo'):source.value;
  const current=()=>files[Number(choose.value)||0];
  const values=()=>single.checked&&local.has(current())?local.get(current()):recipe;
  function paint(original=false){
    if(!picture)return;
    const ratio=Math.min(1,640/Math.max(picture.width,picture.height));
    tone(picture,preview,Math.round(picture.width*ratio),Math.round(picture.height*ratio),original?neutral():values());
  }
  function sync(){
    for(const [key,{slider,caption,label}] of handles){
      slider.value=values()[key];caption.textContent=label+' · '+slider.value;
    }
    paint();
  }
  async function show(){
    const file=current(),token=++serial;
    picture=null;preview.hidden=true;notice.textContent='';loaded=false;
    if(!file||!lab.open)return;
    try{
      const url=URL.createObjectURL(file);
      let image;
      try{image=video()?await movie.poster(url):await decode(file);}finally{URL.revokeObjectURL(url);}
      if(token!==serial)return;
      picture=image;preview.hidden=false;loaded=true;sync();
      notice.textContent=picture.width+' × '+picture.height+' px · '+(video()?'Ajustes para todo el tramo.':'Los originales se conservan.');
    }catch(e){if(token===serial)notice.textContent=e.message;}
  }
  for(const [key,label,min,max,step] of settings){
    const row=node('label',undefined,tools),caption=node('span',label,row),slider=node('input',undefined,row);
    Object.assign(slider,{type:'range',name:'capture-'+key,min,max,step,value:0});
    handles.set(key,{slider,caption,label});
    slider.oninput=()=>{
      if(single.checked&&!local.has(current()))local.set(current(),{...recipe});
      values()[key]=Number(slider.value);caption.textContent=label+' · '+slider.value;paint();
    };
  }
  const compare=button(tools,'Mantén pulsado para ver el original',()=>{});
  compare.onpointerdown=e=>{compare.setPointerCapture(e.pointerId);paint(true);};
  compare.onlostpointercapture=()=>paint();
  button(tools,'Restablecer ajustes',()=>{if(single.checked)local.delete(current());else recipe=neutral();sync();});
  const copy=button(tools,'Guardar copia en Recursos',async()=>{
    if(!loaded||busy)return;
    copy.disabled=true;
    try{
      assertCurrent();
      const canvas=document.createElement('canvas');
      tone(picture,canvas,picture.width,picture.height,values());
      const file=await encode(canvas,'Ajuste-'+current().name.replace(/\.[^.]+$/,'')+'.jpg');
      assertCurrent();await editor.importFiles([file]);
      assertCurrent();editor.entries=await editor.library.getCatalog();assertCurrent();editor.renderAssets();
      editor.refreshFeatureControls?.();notice.textContent='Copia guardada en Recursos. Guarda el proyecto para conservarla.';
    }catch(e){notice.textContent=e.message;}
    finally{copy.disabled=false;}
  });
  copy.className='ed-capture-copy';
  single.onchange=sync;choose.onchange=()=>{single.checked=local.has(current());show();};lab.ontoggle=show;
  function use(list){
    files=list;local.clear();single.checked=false;recipe=neutral();choose.replaceChildren();
    for(const [i,f] of files.entries())node('option',f.name,choose).value=i;
    lab.hidden=!files.length;single.parentElement.hidden=copy.hidden=video();show();
  }
  function refresh(){
    planner.hidden=mode()==='sphere';
    movieBox.hidden=!video();input.multiple=!video();
    input.accept=video()?'.mp4,.webm,.mov,.m4v':mode()==='photo'?'.jpg,.jpeg,.png,.webp,.zip':'.jpg,.jpeg,.png,.webp';
    advice.textContent=(mode()==='sphere'?'Usa panoramas unidos 2∶1 desde posiciones distintas. Para una sola toma elige Recorrido 360°.':
      mode()==='aerial'?'Usa pasadas paralelas con solape frontal y lateral. Conserva los JPG originales. Ajusta el plan con la altura sobre el terreno. El vídeo no aporta GPS por fotograma.':
      'Avanza en pasos cortos con luz estable y 70–80 % de solape. En interiores vuelve a cubrir las puertas y esquinas.')+
      (video()?' El vídeo se descodifica aquí. Solo se envían fotogramas al servidor de Studio.':'');
  }
  source.onchange=()=>{input.value='';refresh();selected([]);};
  refresh();use([]);
  container.addEventListener('studio-workspace-close',()=>{closeCamera?.();closePlan?.();serial++;picture=null;files=[];local.clear();},{once:true});
  return {use,mode,video,openCamera:()=>camera.click(),restore(token){source.value=token;refresh();},
    lock(state){busy=state;planner.disabled=camera.disabled=source.disabled=state;for(const el of movieBox.querySelectorAll('input'))el.disabled=state;
      for(const el of tools.querySelectorAll('button,input,select'))el.disabled=state;},
    async batch(signal,update,max,maximum,automatic){
      if(video()){
        if(![count,start,end].every(el=>(el===count||el.value!=='')&&el.validity.valid))throw Error('Revisa el tramo y el número de vistas.');
        return extract(files[0],{count:+count.value,start:+start.value,end:+end.value,filter:filter.checked,
          sphere:mode()==='sphere',recipe,max,maximum},signal,update);
      }
      const chosen=automatic&&!local.size&&files.length>5?await selectPhotos(files,mode()==='sphere',signal,update):null;
      const result=[];
      for(const [i,file] of files.entries()){
        signal.throwIfAborted();
        if(chosen&&!chosen.has(i))continue;
        const edits=local.get(file)||recipe;
        if(!changed(edits)&&!/\.webp$/i.test(file.name)){result.push(file);continue;}
        update('Ajustando foto '+(i+1)+' / '+files.length);
        const image=await decode(file),canvas=document.createElement('canvas');
        checkSize(image.width,image.height,mode()==='sphere');
        tone(image,canvas,image.width,image.height,edits);
        result.push(await encode(canvas,'Foto-'+i+'.jpg'));canvas.width=1;
      }
      return result;
    }
  };
}
module.exports={mount,tone,frameScore,extract};
