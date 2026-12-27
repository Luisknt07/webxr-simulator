import {ply,openSource} from '../../../render-three/workers/PointCloudReader.mjs';
import selection from './CloudSelection.cjs';
import {reconstruct,refineColors,chooseViews,meshBounds} from './ScanMesh.mjs';
import {depthAssistant} from '../../../scene-capture/DepthAssistant.mjs';
import {calibrateView,repairMesh} from './NeuralSurface.mjs';

// A separate, disposable Studio worker. Never read decimated display tiles
// and never stall the active tour's Gaussian sorter while editing a mesh.
async function pixels(view,limit=2048){
  if(typeof OffscreenCanvas==='undefined'||typeof createImageBitmap==='undefined')return;
  let bitmap;
  try{
    const path=new URL(view.url);
    if(path.origin!==self.location.origin)return;
    const response=await fetch(path,{mode:'same-origin',redirect:'error'});
    if(!response.ok||Number(response.headers.get('Content-Length'))>32*1048576)return;
    const blob=await response.blob();
    if(blob.size>32*1048576||!/^image\/(jpeg|webp|png)$/.test(blob.type))return;
    bitmap=await createImageBitmap(blob);
    const k=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
    const width=Math.round(bitmap.width*k),height=Math.round(bitmap.height*k);
    if(width<32||height<32)return;
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0,width,height);
    return ctx.getImageData(0,0,width,height);
  }catch{
    // An unreadable photo does not invalidate the coloured PLY.
  }finally{bitmap?.close();}
}

// Predictions and temporary thumbnails live only until the selection
// changes. Reuse the same held-out calibration when toggling smoothing.
let cache;
async function enhance(mesh,meta,state,views,compact){
  if(mesh.positions.length>3*160000)return {reason:'Reduce la selección o elige detalle normal para usar IA.'};
  const room=state.volume.kind==='room';
  const lean=compact||self.navigator.deviceMemory<=4||self.navigator.hardwareConcurrency<=4;
  const selected=chooseViews(mesh,views.filter(v=>v.url),room&&!lean?8:4,true,room);
  if(selected.length<2)return {reason:'Se necesitan fotos calibradas tomadas desde posiciones distintas.'};
  const key=JSON.stringify(selected);
  if(cache?.key!==key){
    cache=null;
    const progress=done=>postMessage({depth:{done,total:selected.length}});
    const assistant=depthAssistant({quality:compact?280:420,timeout:room?75000:40000,progress});
    if(!assistant)return {reason:'La IA local necesita un navegador compatible y suficiente memoria.'};
    try{
      progress(0);
      const images=[];
      for(const [i,view] of selected.entries()){
        const image=images[i]=await pixels(view,1024);
        if(image)assistant.enqueue(i,{image:{w:image.width,h:image.height},rgba:image.data});
      }
      const maps=await assistant.finish();
      if(maps.size<2)return {reason:'No se pudieron calcular dos mapas de profundidad locales.'};
      const fields=selected.map((v,i)=>calibrateView(mesh,samples,v,maps.get(i),images[i]));
      cache={key,fields};
    }finally{assistant.stop();}
  }
  postMessage({checking:true});
  const enhanced=repairMesh(mesh,cache.fields,meshBounds(mesh,meta,state),state.volume.mesh?.photos!==false,
    room?views.map(v=>v.pos):undefined);
  if(enhanced.report.views<2)return {reason:'La profundidad estimada discrepa de los puntos reservados.'};
  if(!enhanced.report.holes&&!enhanced.report.details)return {reason:'Las vistas no confirman cambios de geometría o color.'};
  return {enhanced};
}

let samples;
self.onmessage=async({data})=>{
  try{
    const {url,meta,state,views}=data;
    const room=state.volume.kind==='room';
    if(!samples){
      const {signal}=new AbortController();
      // Stream a whole capture without duplicating the entire PLY in memory.
      const full=room&&!state.cuts.length&&state.clip.every((v,i)=>v===(i<3?0:1));
      const source=full?{url}:{file:await selection.filteredPLY({url},meta,state,signal,
        progress=>postMessage({progress}),96*1048576)};
      const {get,size}=await openSource({...source,signal});
      if(full&&meta.bytes!==undefined&&meta.bytes!==size)throw Error('Abre de nuevo la captura actualizada.');
      samples=await ply(get,await get(0,65536),size,data.compact?90000:160000,progress=>{if(full)postMessage({progress});});
    }
    const mesh=reconstruct(samples,meta,state,views.map(v=>v.pos));
    if(views.length&&state.volume.mesh?.photos!==false){
      postMessage({painting:true});
      await refineColors(mesh,views,pixels);
    }
    let result={};
    if(data.repair){
      if(room)postMessage({preview:mesh});
      try{result=await enhance(mesh,meta,state,views,data.compact);}
      catch{result={reason:'La asistencia local no terminó. Se mantiene la malla base.'};}
    }
    const buffers=m=>[m.positions.buffer,m.triangles.buffer,m.colors.buffer];
    const transfer=buffers(mesh);
    if(result.enhanced)transfer.push(...buffers(result.enhanced),result.enhanced.origin.buffer);
    postMessage({mesh,...result},transfer);
  }catch(e){
    postMessage({error:e.message||'No se pudo reconstruir la superficie.'});
  }
};
