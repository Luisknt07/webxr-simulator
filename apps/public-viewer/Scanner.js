import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {previewDepth,previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import media from '../../packages/navigation-ui/LocalVideo.cjs';

function node(tag,text,parent){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  parent.append(el);return el;
}
function button(parent,text,action){
  const el=node('button',text,parent);
  el.type='button';el.onclick=action;return el;
}
function select(parent,title,options,value){
  const label=node('label',title,parent),el=node('select',undefined,label);
  for(const item of options)node('option',item.label,el).value=item.value;
  el.value=value;return el;
}

// Retain only small luminance/color inputs. Release each decoded image before
// opening the next one, even when a different page interrupts the preview.
async function samples(files,clip,signal,progress){
  const frames=[],canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  function add(source,w,h,id){
    signal.throwIfAborted();
    if(w*h>64000000||Math.min(w,h)<240)throw Error('Usa imágenes desde 240 px por lado y hasta 64 MP.');
    const scale=Math.min(1,384/Math.max(w,h));
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    const {width,height,data}=ctx.getImageData(0,0,canvas.width,canvas.height);
    frames.push({width,height,data,id});
  }
  if(clip){
    const url=URL.createObjectURL(files[0]);
    let video;
    try{
      video=await media.open(url,signal);
      if(!Number.isFinite(video.duration)||video.duration<.8)throw Error('Graba al menos un segundo de vídeo con un movimiento lateral.');
      const span=Math.min(video.duration,5);
      for(let i=0;i<9;i++){
        signal.throwIfAborted();progress('Leyendo vídeo',i+1,9);
        const time=video.duration/2+span*(i-4)/9;
        await media.seek(video,time,signal);
        add(video,video.videoWidth,video.videoHeight,time.toFixed(2)+' s');
      }
    }finally{
      if(video)media.release(video);
      URL.revokeObjectURL(url);
    }
  }else{
    const count=Math.min(9,files.length-(files.length%2===0?1:0));
    const first=Math.floor((files.length-count)/2);
    for(let i=0;i<count;i++){
      signal.throwIfAborted();progress('Leyendo fotos',i+1,count);
      const img=new Image(),url=URL.createObjectURL(files[first+i]);
      try{
        img.src=url;
        await img.decode().catch(()=>{throw Error('No se pudo leer la foto '+(first+i+1)+'. Usa JPG o PNG.');});
        add(img,img.naturalWidth,img.naturalHeight,first+i+1);
      }finally{img.removeAttribute('src');URL.revokeObjectURL(url);}
    }
  }
  return frames;
}

function cloudView(canvas,frame,points,colorMode){
  // Orbit around the median depth. The viewport handles pinch, wheel and resize.
  let yaw=0,pitch=0;
  const {width,height}=frame,focal=Math.max(width,height);
  for(const p of points){
    p.rgb='rgb('+p.r+','+p.g+','+p.b+')';
    p.depth='hsl('+Math.min(232,Math.max(40,135-130*(1+p.z)))+' 95% 63%)';
  }
  const view=surface.viewport(canvas,(ctx,image,ox,oy,scale)=>{
    const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    const size=Math.max(1.2,scale*2.3);
    for(const p of points){
      const z=p.z+1,u=cy*p.x+sy*z,v=cy*z-sy*p.x;
      p.dx=u;p.dy=cp*p.y-sp*v;p.d=1-cp*v-sp*p.y;
    }
    points.sort((a,b)=>b.d-a.d);
    for(const p of points){
      if(p.d<.15)continue;
      const x=ox+(width/2+focal*p.dx/p.d)*scale,y=oy+(height/2-focal*p.dy/p.d)*scale;
      ctx.fillStyle=colorMode.value==='depth'?p.depth:p.rgb;
      ctx.fillRect(x-size/2,y-size/2,size,size);
    }
  },()=>{},()=>true,(x,y)=>{
    const origin=yaw,elevation=pitch;
    return {move(a,b){
      yaw=origin+Math.PI*(a-x)/width;
      pitch=Math.max(-1.45,Math.min(1.45,elevation+Math.PI*(b-y)/height));
      view.draw();
    }};
  });
  colorMode.onchange=view.draw;view.reset(frame);
  return {zoom:view.zoom,reset(){yaw=pitch=0;view.reset(frame);},disconnect:view.disconnect};
}

function review(files,clip,signal,restart,exit){
  const dialog=node('dialog',undefined,document.body);
  dialog.className='st-survey st-scan-preview';
  dialog.setAttribute('aria-label','Vista previa del escáner');
  const head=node('header',undefined,dialog),title=node('div',undefined,head);
  node('strong','Escáner 3D',title);
  node('small',clip?'Vídeo local':files.length+' fotos en tu dispositivo',title);
  button(head,'Cerrar',exit);
  const main=node('main',undefined,dialog),strip=node('div',undefined,main);
  const colors=select(strip,'Color',[{label:'Color original',value:'rgb'},{label:'Profundidad',value:'depth'}],'rgb');
  colors.disabled=true;
  let view,points;
  const controls=[button(strip,'−',()=>view.zoom(.8)),button(strip,'+',()=>view.zoom(1.25)),button(strip,'Centrar',()=>view.reset())];
  controls.forEach(b=>b.disabled=true);
  const stage=node('section',undefined,main),canvas=node('canvas',undefined,stage);
  const loading=node('p','Preparando vistas…',stage);loading.setAttribute('role','status');
  const hint=node('small','La prueba se procesa en este navegador.',main);
  const side=node('aside',undefined,dialog);
  const stats=node('strong','Vista previa 3D',side);
  const views=node('p','Se buscan coincidencias a ambos lados de la vista central.',side);
  node('small','Profundidad relativa, sin escala física. Guarda los originales antes de salir para reconstruir y calibrar el recorrido en Studio.',side);
  const footer=node('footer',undefined,dialog),status=node('span','',footer);status.setAttribute('role','status');
  const originals=button(side,clip?'Guardar vídeo':'Guardar fotos ZIP',async()=>{
    originals.disabled=true;
    try{
      if(clip)surface.download(files[0],files[0].name,files[0].type);
      else{
        const file=await scanner.photoArchive(files,signal,n=>status.textContent='Guardando '+n+' / '+files.length);
        signal.throwIfAborted();surface.download(file,'fotos-escaneo.zip',file.type);
      }
      status.textContent='Descarga preparada. Compruébala antes de cerrar.';
    }catch(e){if(!signal.aborted)status.textContent=e.message;}
    finally{originals.disabled=false;}
  });
  const ply=button(footer,'Descargar PLY',()=>surface.download(previewPly(points),'escaneo-relativo.ply','application/octet-stream'));
  ply.name='preview-ply';ply.className='primary';ply.disabled=true;
  button(footer,'Nueva captura',restart);
  dialog.oncancel=e=>{e.preventDefault();exit();};
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.showModal();
  const progress=(label,i,n)=>{loading.textContent=label+' · '+Math.round(i/n*100)+' %';};
  (async()=>{
    const frames=await samples(files,clip,signal,progress);
    const result=await previewDepth(frames,signal,progress);
    signal.throwIfAborted();
    points=result.points;
    view=cloudView(canvas,frames[result.views[1]],points,colors);
    colors.disabled=ply.disabled=false;
    loading.hidden=true;controls.forEach(b=>b.disabled=false);
    stats.textContent=points.length.toLocaleString('es-EC')+' puntos · Vista previa';
    views.textContent=(clip?'Instantes utilizados':'Fotos utilizadas')+' · '+result.views.map(i=>frames[i].id).join(' · ');
    hint.textContent='Arrastra para girar. Usa dos dedos o la rueda para acercarte.';
  })().catch(e=>{
    if(signal.aborted)return;
    stats.textContent='Revisa la captura';
    views.textContent='Mantén la altura, iluminación y orientación. Evita el zoom y los objetos en movimiento.';
    hint.textContent='Puedes guardar los originales o repetir la prueba.';
    loading.textContent=e.message;
  });
  return ()=>{view?.disconnect();dialog.close();dialog.remove();};
}

export function openScanner(signal,exit){
  let dispose,task;
  function stop(){
    task?.abort();dispose?.();dispose=null;
  }
  function capture(){
    stop();
    if(signal.aborted)return;
    task=new AbortController();
    const current=task.signal;
    dispose=scanner.open({node,button,select,preview:true,onDismiss:exit,check:()=>current.throwIfAborted(),
      accept(files,clip){
        // Let the capture dialog stop its MediaStream and release the camera.
        queueMicrotask(()=>{if(!current.aborted)dispose=review(files,clip,current,capture,exit);});
      }});
  }
  signal.addEventListener('abort',stop,{once:true});
  capture();
}
