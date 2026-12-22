import nativePhoto from './NativePhoto.cjs';
import {mergeBurst} from './PhotoBurst.mjs';
import {fuseSurface} from './ScanPanorama.mjs';
import {inspectMaterial,reviewMaterials} from './SurfaceMaterials.mjs';
import {routeMask} from './PhotoSurface.mjs';
import {coverageScan} from './ScanCoverage.mjs';
import {refineSweep,refinedGeometry} from './RefineSweep.mjs';
import {solveSweep,fuseSweep} from './SweepAlignment.mjs';
import {refineSector} from './ScanRepair.mjs';
import {previewDepth} from './PreviewDepth.mjs';
import {depthVersion,packWindow} from './ScanRoutes.mjs';

import {buildScene,liveSurface,recoverSurface,pairPreview} from './ScanStructure.mjs';

// Run one local model alongside stereo. It sees temporary downscaled
// references, never the live camera, the route ZIP or full-size originals.
// A missing runtime, a rejected download or a slow phone must not lose a scan.
function depthAssistant(){
  const {deviceMemory,hardwareConcurrency,connection}=self.navigator;
  if(typeof Worker==='undefined'||!self.isSecureContext||deviceMemory<=2||
    connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType))return;
  const side=deviceMemory<=4||hardwareConcurrency<=4?280:350;
  const url=new URL('packages/tools/ai/assets/depth-worker.js?v=1',self.location.href);
  let worker;
  try{worker=new Worker(url.href);}catch{return;}
  const pending=new Set(),predictions=new Map();
  let resume;
  function stop(){
    worker?.terminate();worker=null;
    pending.clear();resume?.();
  }
  worker.onerror=event=>{event.preventDefault();stop();};
  worker.onmessageerror=stop;
  worker.onmessage=({data})=>{
    if(data.unavailable){stop();return;}
    if(!pending.delete(data.index))return;
    predictions.set(data.index,data);
    if(!pending.size)resume?.();
  };
  return {
    enqueue(index,{image:{w,h},rgba}){
      if(!worker||pending.size>=8)return;
      try{
        const data=rgba.slice();
        worker.postMessage({data,width:w,height:h,index,side},[data.buffer]);
        pending.add(index);
      }catch{stop();}
    },
    async finish(){
      if(pending.size)await new Promise(resolve=>{
        const timer=setTimeout(resolve,6500);
        resume=()=>{clearTimeout(timer);resolve();};
      });
      stop();
      return predictions;
    },
    stop
  };
}

// The full pass decodes the original files one at a time. Keep only a
// rolling cache of grayscale pyramids, never the full-resolution route.
const buffersOf=m=>[m.positions.buffer,m.uv.buffer,m.triangles.buffer,m.grid.buffer,m.observed.buffer,m.rgb.buffer];
async function build({files,scores,selected,frames,plan,marks,materials,links}){
  try{
    const decode=async index=>{
      const image=await nativePhoto.decodePhoto(files[index],plan?1280:640);
      try{
        const scale=Math.min(1,(plan?1280:640)/Math.max(image.width,image.height));
        const w=Math.round(image.width*scale),h=Math.round(image.height*scale);
        const canvas=new OffscreenCanvas(w,h);
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,0,0,w,h);
        return ctx.getImageData(0,0,w,h);
      }finally{image.close();}
    };
    const report=progress=>self.postMessage({progress});
    // Surface consolidation runs off the UI thread. Never replace the
    // measured cloud or per-camera meshes with the compact representation.
    function consolidate(components,geometry,buffers){
      return components?.map((component,i)=>{
        const group=geometry(i);
        if(group.length<3)return;
        report({stage:'surface',index:group[0].index,total:components.length,attempted:i,accepted:group.length});
        const fused=fuseSurface(group,component.stations,self.navigator.deviceMemory<=2?608:800);
        if(fused)for(const m of fused)buffers.push(m.positions.buffer,m.uv.buffer,m.triangles.buffer,m.observed.buffer);
        return fused;
      });
    }
    if(plan){
      const audit=[];
      const changes=await refineSweep(plan,decode,report,audit,materials);
      const buffers=changes.flatMap(({mesh})=>buffersOf(mesh));
      const fused=changes.length?consolidate(plan,i=>changes.some(c=>c.group===i)?refinedGeometry(plan[i],changes,i):[],buffers):undefined;
      self.postMessage({changes,fused,audit},buffers);
      return;
    }
    let model;
    if(frames)materials=frames.map((frame,i)=>inspectMaterial(frame,marks?.[i]));
    if(frames?.length>=3&&selected==null){
      const solutions=solveSweep(frames,report,materials,links);
      if(solutions.length){
        const assistant=depthAssistant();
        try{model=await fuseSweep(solutions,frames,scores,decode,report,false,assistant,materials);}
        finally{assistant?.stop();}
      }
    }
    if(!model?.accepted)model=await buildScene(scores,decode,report,selected,materials,links);
    model=reviewMaterials(model,materials);
    model.solver=depthVersion;
    const buffers=model.groups.flat().flatMap(buffersOf);
    model.fused=consolidate(model.registration,i=>model.groups[i],buffers);
    self.postMessage({model},buffers);
  }catch(error){
    self.postMessage({error:error.message||'No fue posible preparar los originales en este dispositivo.'});
  }
}

// One reusable buffer per resolution on the separate capture worker.
// Never queue full-resolution images on the depth worker.
let full,preview;
async function encodeFrame(image,side){
  const {width:w,height:h}=image,scale=Math.min(1,side/Math.max(w,h));
  const x=Math.round(w*scale),y=Math.round(h*scale);
  if(full?.width!==w||full.height!==h)full=new OffscreenCanvas(w,h);
  if(preview?.width!==x||preview.height!==y)preview=new OffscreenCanvas(x,y);
  const ctx=preview.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,0,0,x,y);
  const small=ctx.getImageData(0,0,x,y);
  full.getContext('2d').drawImage(image,0,0);
  const [original,thumb]=await Promise.all([full.convertToBlob({type:'image/jpeg',quality:.95}),
    preview.convertToBlob({type:'image/jpeg',quality:.7})]);
  if(original.type!=='image/jpeg'||!original.size||!thumb.size)throw Error('No se pudo guardar el fotograma.');
  const metadata={width:w,height:h,small,thumb:new FileReaderSync().readAsDataURL(thumb)};
  self.postMessage({original,metadata},[small.data.buffer]);
}

// A single worker processes one three-view window at a time. Closing a
// project terminates it and leaves unprocessed references in the draft.
let coverage;
self.onmessage=async({data})=>{
  if(data.guide){
    try{
      const mask=routeMask(data.guide);
      self.postMessage({mask},mask?[mask.buffer]:[]);
    }catch{self.postMessage({error:true});}
    return;
  }
  // The inspection owns a dedicated instance. One position per request
  // allows immediate seeking, cancellation and bounded memory on phones.
  if(data.coverage){
    try{
      const {meshes,stations,t,withMap}=data.coverage;
      if(meshes)coverage=coverageScan(meshes,stations);
      const sample=coverage.sample(t,withMap);
      self.postMessage({sample,settings:meshes?coverage.settings:undefined},sample.map?[sample.map.buffer]:[]);
    }catch{self.postMessage({error:'No se pudo medir esta malla. Conserva el proyecto y revisa el grupo de cámaras.'});}
    return;
  }
  if(data.image){
    try{await encodeFrame(data.image,data.side);}
    catch{self.postMessage({});}
    finally{data.image.close();}
    return;
  }
  if(data.files)return build(data);
  if(data.pair){
    try{
      const pair=pairPreview(data.pair);
      if(pair)return self.postMessage({pair},[pair.positions.buffer,pair.rgb.buffer]);
    }catch{/* Optional first estimate. The normal three-view pass follows. */}
    self.postMessage({});
    return;
  }
  if(data.overview){
    // A small joint pass can bridge adjacent windows with weak parallax.
    // Never align disconnected fragments from timestamps or screen motion.
    try{
      const {frames,scores}=data.overview;
      const [solution]=solveSweep(frames);
      if(solution?.indices.length>=5&&solution.indices.at(-1)>=frames.length-3){
        const result=await fuseSweep([solution],frames,scores,i=>frames[i],()=>{},true);
        const meshes=result.groups[0];
        if(meshes?.length>=2)return self.postMessage({meshes,indices:solution.indices},meshes.flatMap(buffersOf));
      }
    }catch{/* Keep the independently checked windows on low-memory devices. */}
    self.postMessage({});
    return;
  }
  if(data.burst){
    try{
      const result=mergeBurst(data.burst);
      if(!result)return self.postMessage({});
      const {width,height,factor,bracket}=result,canvas=new OffscreenCanvas(width,height);
      canvas.getContext('2d').putImageData(new ImageData(result.data,width,height),0,0);
      const file=await canvas.convertToBlob({type:'image/jpeg',quality:.97});
      self.postMessage({enhanced:{file,factor,bracket}});
    }catch{self.postMessage({});}
    return;
  }
  if(data.repair){
    try{self.postMessage({part:await refineSector(data.repair)});}
    catch{self.postMessage({error:'No hay suficiente memoria para el detalle local.'});}
    return;
  }
  const {frames,previous,backups}=data;
  try{
    // A very small, nearly parallel motion can have too little angular
    // change for the six-axis solver. Retain the lateral estimator for it.
    const result=recoverSurface(frames,previous,backups,liveSurface(frames))||packWindow(await previewDepth(frames,new AbortController().signal));
    const buffers=[result.positions.buffer,result.rgb.buffer];
    result.solver=depthVersion;
    if(result.grid)buffers.push(result.grid.buffer);
    if(result.uv)buffers.push(result.observed.buffer,result.uv.buffer,result.triangles.buffer);
    self.postMessage(result,buffers);
  }catch(error){
    // If two shots have the same format, point to the odd one out.
    const shapes=frames.map(f=>f.width+'x'+f.height);
    const odd=shapes.findIndex(shape=>shapes.filter(x=>x===shape).length===1);
    if(new Set(shapes).size===2&&odd!==-1){
      self.postMessage({error:'Formato distinto. Elimina esta foto y repítela con la orientación y el zoom anteriores.',odd});
    }else self.postMessage({error:error.message});
  }
};
