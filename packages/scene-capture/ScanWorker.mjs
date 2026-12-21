import nativePhoto from './NativePhoto.cjs';
import {mergeBurst} from './PhotoBurst.mjs';
import {refineSweep} from './RefineSweep.mjs';
import {solveSweep,fuseSweep} from './SweepAlignment.mjs';
import {refineSector} from './ScanRepair.mjs';
import {previewDepth} from './PreviewDepth.mjs';
import {packWindow} from './ScanRoutes.mjs';

import {buildScene,liveSurface,recoverSurface} from './ScanStructure.mjs';

// The full pass decodes the original files one at a time. Keep only a
// rolling cache of grayscale pyramids, never the full-resolution route.
const buffersOf=m=>[m.positions.buffer,m.uv.buffer,m.triangles.buffer,m.grid.buffer,m.observed.buffer,m.rgb.buffer];
async function build({files,scores,selected,frames,plan}){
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
    if(plan){
      const changes=await refineSweep(plan,decode,report);
      self.postMessage({changes},changes.flatMap(({mesh})=>buffersOf(mesh)));
      return;
    }
    let model;
    if(frames?.length>=5&&selected==null){
      const solutions=solveSweep(frames,report);
      if(solutions.length)model=await fuseSweep(solutions,frames,scores,decode,report);
    }
    if(!model?.accepted)model=await buildScene(scores,decode,report,selected);
    const buffers=model.groups.flat().flatMap(buffersOf);
    self.postMessage({model},buffers);
  }catch(error){
    self.postMessage({error:error.message||'No fue posible preparar los originales en este dispositivo.'});
  }
}

// A single worker processes one three-view window at a time. Closing a
// project terminates it and leaves unprocessed references in the draft.
self.onmessage=async({data})=>{
  if(data.files)return build(data);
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
    result.solver=2;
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
