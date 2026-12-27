'use strict';

const tour=require('../project-model/shared/panorama-tour.cjs');
const movies=require('./LocalVideo.cjs');
const W=288,H=180;

// A pin shows a perspective view of the destination, not the equirectangular
// strip. Wrap longitude at the seam. Read only a small intermediate bitmap.
function project(pixels,w,h,out,width,height,yaw,pitch){
  const t=pitch*Math.PI/180,c=Math.cos(t),s=Math.sin(t);
  const mid=.5+yaw/360,f=width*.5;
  for(let y=0,i=0;y<height;y++){
    const dy=(height*.5-y-.5)/f,up=s+c*dy,forward=c-s*dy;
    for(let x=0;x<width;x++,i+=4){
      const right=(x+.5-width*.5)/f;
      const u=(mid+Math.atan2(right,forward)/(2*Math.PI)+1)%1;
      const v=.5-Math.atan2(up,Math.sqrt(forward*forward+right*right))/Math.PI;
      const k=(Math.min(h-1,Math.floor(v*h))*w+Math.floor(u*w))*4;
      out[i]=pixels[k];out[i+1]=pixels[k+1];out[i+2]=pixels[k+2];out[i+3]=255;
    }
  }
}
function bitmap(source,pose){
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const w=source.videoWidth||source.width,h=source.videoHeight||source.height;
  if(!w||!h)throw Error('Sin imagen');
  if(pose){
    canvas.width=Math.min(1152,w);canvas.height=Math.min(576,h);
    ctx.drawImage(source,0,0,canvas.width,canvas.height);
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
    const dest=ctx.createImageData(W,H);
    project(pixels.data,pixels.width,pixels.height,dest.data,W,H,pose.yaw,pose.pitch);
    canvas.width=W;canvas.height=H;
    ctx.putImageData(dest,0,0);
  }else{
    canvas.width=W;canvas.height=H;
    const scale=Math.max(W/w,H/h);
    ctx.drawImage(source,(W-w*scale)/2,(H-h*scale)/2,w*scale,h*scale);
  }
  return canvas;
}
function describe(stop,library,arrival){
  if(!stop)return;
  const file=(key,movie)=>{
    const entry=library?.getEntry(key);
    if(entry?.id&&tour.media[movie?'video':'image'](entry.name))return library.getURL(entry);
  };
  if(stop.cover)return {url:file(stop.cover)};
  // Built-in rooms have small rendered covers. Do not load another Basis
  // panorama, stereoscopic pair or WebGL renderer for a thumbnail.
  const item=tour.catalog.find(v=>v.id===(stop.gallery||(!stop.asset&&stop.id)));
  if(item?.preview)return {url:item.preview};
  const url=item?.url||(stop.asset&&file(stop.asset,stop.movie));
  if(url)return {url,movie:!!stop.movie,pose:arrival||{yaw:stop.heading||0,pitch:stop.tilt||0}};
}
function subject(point,dest,style){
  if(point.kind==='link')return (point.marker||style.marker)==='photo'?dest:null;
  if(point.kind==='image'||point.kind==='info'||point.kind==='web'){
    if(point.image)return {cover:point.image};
    if(point.poster==='projects/smarttwin/previews/original-hall.png')return {poster:point.poster};
  }
  if(point.kind==='video'&&point.video)return {clip:point.video};
}
async function read({url,movie,pose},signal){
  if(movie){
    const video=await movies.open(url,signal);
    try{return bitmap(video,pose);}finally{movies.release(video);}
  }
  const img=new Image();
  const abort=()=>img.removeAttribute('src');
  signal.addEventListener('abort',abort,{once:true});
  try{
    img.decoding='async';img.src=url;
    await img.decode();
    if(!signal.aborted)return bitmap(img,pose);
  }finally{signal.removeEventListener('abort',abort);abort();}
}

// Share the cache between stop buttons and the itinerary. One decoder at a
// time, on demand. Navigation cancels pending reads and never blocks entry.
class TourPreviews{
  constructor(library){
    this.library=library;this.cache=new Map();this.jobs=new Map();
    if(typeof IntersectionObserver!=='undefined'){
      this.observer=new IntersectionObserver(entries=>{
        for(const e of entries){
          const job=this.jobs.get(e.target);
          if(job)job.visible=e.isIntersecting;
        }
        this.pump();
      });
    }
  }
  style(host,style){
    host.style.setProperty('--tour-size',style.size+'px');
    host.style.setProperty('--tour-accent',style.accent);
    host.dataset.captions=style.captions;host.dataset.tray=style.tray;
  }
  bind(node,stop,arrival){
    if(!stop)return;
    this.jobs.set(node,{stop,arrival,visible:!this.observer});
    if(this.observer)this.observer.observe(node);
    else this.pump();
  }
  request(node){
    const job=this.jobs.get(node);
    if(job&&!job.xr){job.xr=true;this.pump();}
  }
  async pump(){
    if(this.busy)return;
    const next=Array.from(this.jobs).find(([,j])=>j.visible||j.xr);
    if(!next)return;
    const [node,job]=next;
    this.jobs.delete(node);this.observer?.unobserve(node);
    const controller=this.busy=new AbortController();
    try{
      const {stop,arrival}=job;
      const spec=stop.poster==='projects/smarttwin/previews/original-hall.png'?{url:stop.poster}:
        describe(stop.clip?{asset:stop.clip,movie:true}:stop,this.library,arrival);
      if(!spec?.url)return;
      if(stop.clip)delete spec.pose;
      const key=JSON.stringify(spec);
      const frame=this.cache.get(key)||await read(spec,controller.signal);
      if(controller.signal.aborted||!frame)return;
      this.cache.delete(key);this.cache.set(key,frame);
      if(this.cache.size>18)this.cache.delete(this.cache.keys().next().value);
      const thumb=document.createElement('canvas');
      thumb.className='tour-cover';thumb.width=W;thumb.height=H;
      thumb.setAttribute('aria-hidden','true');thumb.getContext('2d').drawImage(frame,0,0);
      node.prepend(thumb);node.dataset.photo='true';node.tourCover=thumb;
    }catch(_){/* Keep the accessible icon and title when there is no decodable frame. */}
    finally{
      if(this.busy===controller){this.busy=null;queueMicrotask(()=>this.pump());}
    }
  }
  reset(clear=false){
    this.observer?.disconnect();this.jobs.clear();this.busy?.abort();this.busy=null;
    if(clear)this.cache.clear();
  }
}
module.exports={TourPreviews,project,subject,describe};
