import * as THREE from 'three';
import tour from '../../project-model/shared/panorama-tour.cjs';

// Detach an in-flight image on exit, without retaining a second blob or
// invalidating an already decoded texture that another view is still using.
export async function decodeTourImage(url,signal){
  if(signal?.aborted)throw new DOMException('Carga cancelada','AbortError');
  const image=new Image();
  const cancel=()=>image.removeAttribute('src');
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    image.decoding='async';image.src=url;
    await image.decode();
    return image;
  }finally{signal?.removeEventListener('abort',cancel);}
}

// Select the upload size before allocating the texture on the GPU. Browsers
// without a memory estimate still obey their WebGL hardware limit.
export async function loadPanorama(url,renderer,limit=8192,signal){
  const image=await decodeTourImage(url,signal);
  tour.checkSize(image.naturalWidth,image.naturalHeight);
  const {capabilities}=renderer;
  const mobile=matchMedia('(pointer:coarse)').matches||innerWidth<760;
  const cap=Math.min(limit,capabilities.maxTextureSize,mobile||navigator.deviceMemory<6?4096:8192);
  let source=image;
  if(image.naturalWidth>cap){
    const w=cap,h=cap/2;
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,w,h);source=canvas;
  }
  const texture=new THREE.Texture(source);
  const power=THREE.Math.isPowerOfTwo(source.width)&&THREE.Math.isPowerOfTwo(source.height);
  texture.encoding=THREE.sRGBEncoding;
  texture.wrapS=power||capabilities.isWebGL2?THREE.RepeatWrapping:THREE.ClampToEdgeWrapping;
  texture.generateMipmaps=power||capabilities.isWebGL2;
  texture.minFilter=texture.generateMipmaps?THREE.LinearMipmapLinearFilter:THREE.LinearFilter;
  texture.anisotropy=Math.min(8,capabilities.getMaxAnisotropy());
  texture.needsUpdate=true;
  return texture;
}

// This version of Three uploads VideoTexture on every render, even on pause.
// In supporting browsers, invalidate only when the decoder presents a frame.
export function videoPanorama(video,renderer,redraw){
  tour.checkSize(video.videoWidth,video.videoHeight,renderer.capabilities.maxTextureSize);
  const map=new THREE.VideoTexture(video);
  map.encoding=THREE.sRGBEncoding;
  map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  let frame,disposed=false;
  const native=typeof video.requestVideoFrameCallback==='function';
  const refresh=()=>{
    if(disposed)return;
    if(native)map.needsUpdate=true;
    redraw?.();
  };
  function present(){
    if(disposed)return;
    refresh();
    if(native)frame=video.requestVideoFrameCallback(present);
    else if(!video.paused)frame=requestAnimationFrame(present);
  }
  if(native){
    map.update=()=>{};
    frame=video.requestVideoFrameCallback(present);
  }else if(redraw){
    // Older browsers keep Three's default uploads. Only the editor needs a loop.
    video.addEventListener('play',present);
    video.addEventListener('pause',stop);
  }
  function stop(){
    if(frame===undefined)return;
    if(native)video.cancelVideoFrameCallback(frame);
    else cancelAnimationFrame(frame);
    frame=undefined;
  }
  video.addEventListener('seeked',refresh);
  map.addEventListener('dispose',()=>{
    disposed=true;stop();
    video.removeEventListener('play',present);
    video.removeEventListener('pause',stop);
    video.removeEventListener('seeked',refresh);
  });
  return map;
}

export function panoramaSphere(){
  const geometry=new THREE.SphereBufferGeometry(50,144,88);
  geometry.scale(-1,1,1);
  const sphere=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({toneMapped:false}));
  sphere.frustumCulled=false;
  return sphere;
}
