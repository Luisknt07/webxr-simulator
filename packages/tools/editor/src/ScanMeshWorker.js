import {ply,openSource} from '../../../render-three/workers/PointCloudReader.mjs';
import selection from './CloudSelection.cjs';
import {reconstruct,refineColors} from './ScanMesh.mjs';

// A separate, disposable Studio worker. Never read decimated display tiles
// and never stall the active tour's Gaussian sorter while editing a mesh.
async function pixels(view){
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
    const k=Math.min(1,2048/Math.max(bitmap.width,bitmap.height));
    const width=Math.round(bitmap.width*k),height=Math.round(bitmap.height*k);
    if(width<32||height<32)return;
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');
    ctx.drawImage(bitmap,0,0,width,height);
    return ctx.getImageData(0,0,width,height);
  }catch{
    // An unreadable photo does not invalidate the coloured PLY.
  }finally{bitmap?.close();}
}

let samples;
self.onmessage=async({data})=>{
  try{
    const {url,meta,state,views}=data;
    if(!samples){
      const {signal}=new AbortController();
      const file=await selection.filteredPLY({url},meta,state,signal,
        progress=>postMessage({progress}),96*1048576);
      const {get,size}=await openSource({file,signal});
      samples=await ply(get,await get(0,65536),size,160000,()=>{});
    }
    const mesh=reconstruct(samples,meta,state,views.map(v=>v.pos));
    if(views.length&&state.volume.mesh?.photos!==false){
      postMessage({painting:true});
      await refineColors(mesh,views,pixels);
    }
    postMessage({mesh},[mesh.positions.buffer,mesh.triangles.buffer,mesh.colors.buffer]);
  }catch(e){
    postMessage({error:e.message||'No se pudo reconstruir la superficie.'});
  }
};
