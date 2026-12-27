'use strict';

// Decode in the browser. Object URLs stay with the caller that owns the File.
function waitFor(video,event,signal){
  return new Promise((resolve,reject)=>{
    const end=error=>{
      video.removeEventListener(event,done);video.removeEventListener('error',failed);
      signal?.removeEventListener('abort',cancel);clearTimeout(timer);
      if(error)reject(error);else resolve();
    };
    const done=()=>end(),failed=()=>end(Error('No se pudo decodificar el vídeo. Usa MP4 o WebM compatible con el navegador.'));
    const cancel=()=>end(Error('Lectura cancelada.'));
    const timer=setTimeout(failed,30000);
    video.addEventListener(event,done,{once:true});video.addEventListener('error',failed,{once:true});
    signal?.addEventListener('abort',cancel,{once:true});
    if(signal?.aborted)cancel();
  });
}
function release(video){
  video.pause();video.removeAttribute('src');video.load();
}
async function open(url,signal){
  const video=document.createElement('video');
  video.preload='auto';video.muted=true;video.playsInline=true;
  const ready=waitFor(video,'loadeddata',signal);
  video.src=url;
  try{
    await ready;
    if(!video.videoWidth||!video.videoHeight)throw Error('El archivo no contiene vídeo.');
    // MediaRecorder WebM clips sometimes omit the duration in their header.
    if(!Number.isFinite(video.duration)&&url.startsWith('blob:')){
      await seek(video,1e7,signal);
      await seek(video,0,signal);
    }
    return video;
  }catch(e){release(video);throw e;}
}
async function seek(video,time,signal){
  if(Math.abs(video.currentTime-time)<.0001&&video.readyState>=2)return;
  const ready=waitFor(video,'seeked',signal);
  video.currentTime=time;await ready;
}
function resolution(video){
  const {videoWidth:w,videoHeight:h}=video;
  const format=w>=7680&&w<=8192?'8K':w>=3840&&w<=4096?'4K':'';
  return (format?format+' · ':'')+w+' × '+h;
}
async function poster(url,signal,onReady){
  const video=await open(url,signal);
  try{
    onReady?.(video);
    const canvas=document.createElement('canvas');
    canvas.width=Math.min(2048,video.videoWidth);canvas.height=Math.round(canvas.width*video.videoHeight/video.videoWidth);
    canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{release(video);}
}
module.exports={open,seek,release,poster,resolution};
