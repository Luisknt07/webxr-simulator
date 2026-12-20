'use strict';
const movie=require('../../../navigation-ui/LocalVideo.cjs');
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

function frameScore(ctx,frame,prior){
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

async function decode(file){
  const pic=new Image(),url=URL.createObjectURL(file);
  try{pic.src=url;await pic.decode();return pic;}
  catch(_){throw Error('No se pudo leer '+file.name);}
  finally{URL.revokeObjectURL(url);}
}
async function encode(canvas,name){
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.97));
  if(!blob?.size)throw Error('No hay memoria para generar la foto. Prueba una resolución inferior.');
  return new File([blob],name,{type:'image/jpeg'});
}
function checkSize(w,h,sphere){
  if(sphere)tour.checkSize(w,h);
  if(Math.min(w,h)<240||Math.max(w,h)>16384||w*h>64000000)throw Error('Usa una imagen de 240 px por lado como mínimo y hasta 64 megapíxeles.');
}

async function extract(file,options,signal,update){
  const url=URL.createObjectURL(file),canvas=document.createElement('canvas');
  const sample=document.createElement('canvas');sample.width=128;sample.height=80;
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  let video,prior,bytes=0;
  const frames=[];
  try{
    video=await movie.open(url,signal);
    const {videoWidth:w,videoHeight:h,duration}=video;
    checkSize(w,h,options.sphere);
    const from=options.start,to=options.end||duration;
    if(!(from>=0&&to>from&&to<=duration+.05&&Number.isFinite(to)))throw Error('Revisa el inicio y el fin. El vídeo debe tener una duración definida.');
    const count=Math.min(options.count,Math.floor((to-from)*10));
    if(count<5)throw Error('Selecciona un tramo más largo en el que la cámara avance.');
    for(let i=0;i<count;i++){
      update('Seleccionando fotogramas · '+(i+1)+' / '+count);
      const time=from+(to-from)*(i+.5)/count;
      await movie.seek(video,time,signal);signal.throwIfAborted();
      let best=frameScore(ctx,video,prior);
      if(options.filter){
        // Compare two close instants for each station before JPEG encoding.
        await movie.seek(video,time+Math.min(.08,(to-from)/count*.25),signal);
        const other=frameScore(ctx,video,prior);
        if(other.detail>best.detail&&other.delta>=1.2||best.delta<1.2)best=other;
        else await movie.seek(video,time,signal);
        if(best.delta<1.2||best.detail<1)continue;
      }
      signal.throwIfAborted();prior=best.pixels;
      tone(video,canvas,w,h,options.recipe);
      const selected=await encode(canvas,'Fotograma-'+String(i+1).padStart(4,'0')+'.jpg');
      bytes+=selected.size;
      if(bytes>options.max)throw Error('El tramo supera el tamaño máximo. Extrae menos fotogramas.');
      frames.push(selected);
    }
    if(frames.length<5)throw Error('Faltan vistas diferentes. Graba desplazándote y evita los giros desde un punto fijo.');
    return frames;
  }finally{if(video)movie.release(video);URL.revokeObjectURL(url);canvas.width=1;}
}

function mount({panel,input,node,button,select,editor,assertCurrent,container,selected,onScan}){
  let closeCamera;
  const camera=button(panel,'Escanear con cámara',()=>{
    if(busy)return;
    assertCurrent();
    closeCamera=require('./CameraScanner.cjs').open({node,button,select,check:assertCurrent,frameScore,encode,
      accept(batch,clip,side){
        if(busy)throw Error('Hay otra operación en curso.');
        if(files.length&&!window.confirm('¿Reemplazar la selección actual por esta captura?'))throw Error('Se conserva la selección anterior.');
        source.value=clip?'video':'photo';input.value='';refresh();
        if(clip){count.value=24;start.value=end.value=0;filter.checked=true;}
        onScan(side);selected(batch);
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
  const movieBox=node('div',undefined,panel);movieBox.className='ed-capture-movie';
  const number=(label,key,value,max)=>{
    const field=node('input',undefined,node('label',label,movieBox));
    Object.assign(field,{type:'number',min:key==='count'?5:0,max,value,step:key==='count'?1:.1,name:'capture-'+key});return field;
  };
  const count=number('Vistas','count',24,160),start=number('Desde (s)','start',0,86400),end=number('Hasta (s)¹','end',0,86400);
  node('small','¹ Cero usa el final del vídeo. Elige un tramo continuo sin cortes.',movieBox);
  const filterRow=node('label',undefined,movieBox),filter=node('input',undefined,filterRow);
  filter.type='checkbox';filter.checked=true;filterRow.className='ed-photo-keep';
  node('span','Elegir la toma más nítida y omitir fotogramas casi idénticos',filterRow);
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
    movieBox.hidden=!video();input.multiple=!video();
    input.accept=video()?'.mp4,.webm,.mov,.m4v':'.jpg,.jpeg,.png,.webp';
    advice.textContent=(mode()==='sphere'?'Usa panoramas unidos 2∶1 desde posiciones distintas. Para una sola toma elige Recorrido 360°.':
      mode()==='aerial'?'Usa pasadas paralelas con solape frontal y lateral. Mantén constante el objetivo y la altura.':
      'Avanza en pasos cortos con luz estable y 70–80 % de solape. En interiores vuelve a cubrir las puertas y esquinas.')+
      (video()?' El vídeo se descodifica aquí. Solo se envían fotogramas al servidor de Studio.':'');
  }
  source.onchange=()=>{input.value='';refresh();selected([]);};
  refresh();use([]);
  container.addEventListener('studio-workspace-close',()=>{closeCamera?.();serial++;picture=null;files=[];local.clear();},{once:true});
  return {use,mode,video,openCamera:()=>camera.click(),restore(token){source.value=token;refresh();},
    lock(state){busy=state;camera.disabled=source.disabled=state;for(const el of movieBox.querySelectorAll('input'))el.disabled=state;
      for(const el of tools.querySelectorAll('button,input,select'))el.disabled=state;},
    async batch(signal,update,max){
      if(video()){
        if(![count,start,end].every(el=>el.value!==''&&el.checkValidity()))throw Error('Revisa el tramo y el número de vistas.');
        return extract(files[0],{count:+count.value,start:+start.value,end:+end.value,filter:filter.checked,
          sphere:mode()==='sphere',recipe,max},signal,update);
      }
      const result=[];
      for(const [i,file] of files.entries()){
        signal.throwIfAborted();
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
