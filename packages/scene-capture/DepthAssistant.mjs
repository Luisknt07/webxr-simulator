// Run one local model alongside stereo. It sees temporary downscaled
// references, never the live camera, the route ZIP or full-size originals.
// A missing runtime, a rejected download or a slow phone must not lose a scan.
export function depthAssistant({quality=350,timeout=6500,progress}={}){
  const {deviceMemory,hardwareConcurrency,connection}=self.navigator;
  if(typeof Worker==='undefined'||!self.isSecureContext||deviceMemory<=2||
    connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType))return;
  const side=deviceMemory<=4||hardwareConcurrency<=4?280:quality;
  const url=new URL('packages/tools/ai/assets/depth-worker.js?v=2',self.location.href);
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
    progress?.(predictions.size);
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
        const timer=setTimeout(resolve,timeout);
        resume=()=>{clearTimeout(timer);resolve();};
      });
      stop();
      return predictions;
    },
    stop
  };
}
