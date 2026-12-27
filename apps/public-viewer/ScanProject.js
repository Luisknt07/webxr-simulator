import {PointMap} from '../../packages/scene-capture/PointFusion.mjs';
import {refinementPlan,replaceSurfaces,restoreSurfaces} from '../../packages/scene-capture/RefineSweep.mjs';
import {undoRepair} from '../../packages/scene-capture/ScanRepair.mjs';
import archives from '../../packages/scene-capture/ScanArchive.cjs';
import nativePhoto from '../../packages/scene-capture/NativePhoto.cjs';
import quality from '../../packages/scene-capture/CaptureQuality.cjs';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import adaptive from '../../packages/scene-capture/AutoCapture.cjs';
import media from '../../packages/navigation-ui/LocalVideo.cjs';
import {packMasks,unpackMasks} from '../../packages/scene-capture/SurfaceMaterials.mjs';
import {newProject,newRoute,ownedKeys,modelKey,materialKey,scanStore,unique} from '../../packages/scene-capture/ScanStore.mjs';
import {depthVersion,routeProgress,windows} from '../../packages/scene-capture/ScanRoutes.mjs';

export const depthWorker=()=>new Worker(new URL(/* webpackChunkName: "scan-depth" */ '../../packages/scene-capture/ScanWorker.mjs',import.meta.url),{type:'module'});
import room from '../../packages/scene-capture/RoomCapture.cjs';
import {stationLinks} from '../../packages/scene-capture/SphereCapture.mjs';
const limit=room.archiveLimit;
const bytes=256*1024*1024;
const routeOf=project=>project.routes.find(r=>r.id===project.active);
// Reuse the frozen camera canvas while it is available. Imported files and
// sensor photos need the same downsampling and scoring as live frames.
const readPhoto=async(file,signal,frame,side=384,sample,header)=>{
  const info=frame||header||await nativePhoto.photoInfo(file);
  signal.throwIfAborted();
  const reduced=!frame&&info.width*info.height>12000000&&typeof createImageBitmap==='function';
  const image=frame||(reduced?await nativePhoto.decodePhoto(file,side,info):new Image());
  const url=frame||reduced?null:URL.createObjectURL(file);
  try{
    if(url){
      image.src=url;
      await image.decode().catch(()=>{throw Error('No se pudo leer la foto. Usa JPG o PNG.');});
    }
    signal.throwIfAborted();
    const {width:w,height:h}=info;
    if(!nativePhoto.valid(info))throw Error('Usa imágenes de 240 a 16.384 px por lado y hasta 64 MP.');
    const scale=Math.min(1,side/Math.max(w,h)),canvas=document.createElement('canvas');
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const small=ctx.getImageData(0,0,canvas.width,canvas.height);
    const thumb=canvas.toDataURL('image/jpeg',.7);
    canvas.width=128;canvas.height=80;
    const {pixels,detail}=sample||scanner.frameScore(ctx,image);
    const {focal35,focalMm,zoom}=info;
    return {file,small,thumb,pixels,detail,width:w,height:h,focal35,focalMm,zoom};
  }finally{if(reduced)image.close();if(url){image.removeAttribute('src');URL.revokeObjectURL(url);}}
};

// Only overlap two ordinary camera decodes when the browser reports enough
// memory. Large sensor images, unknown devices and low-memory phones stay
// serial. Preserve capture order regardless of which decoder finishes first.
async function preparePreviews(entries,signal,progress){
  const paired=globalThis.navigator?.deviceMemory>=4&&globalThis.navigator.hardwareConcurrency>=4;
  const light=({info})=>info.width*info.height<=9000000;
  for(let start=0;start<entries.length;){
    signal.throwIfAborted();
    const pair=paired&&start+1<entries.length&&light(entries[start])&&light(entries[start+1]);
    const batch=entries.slice(start,start+(pair?2:1));
    const frames=await Promise.all(batch.map(({data,info})=>readPhoto(data.file,signal,null,384,null,info)));
    signal.throwIfAborted();
    frames.forEach((frame,i)=>{
      Object.assign(batch[i].data,frame);
      delete batch[i].data.pendingPreview;
    });
    start+=batch.length;
    progress?.(start,entries.length);
  }
}

function similarity(a,b){
  let diff=0;
  for(let i=0;i<a.length;i+=4)diff+=Math.abs(a[i]-b[i]);
  return diff*4/a.length;
}

export class ScanProject {
  constructor(signal){
    this.signal=signal;
    this.chain=Promise.resolve();
    this.capacity=bytes;
    this.assets=new Map();
    this.render=()=>{};
    this.message=()=>{};
    this.cursor=null;
    this.generation=0;
    signal.addEventListener('abort',()=>{
      this.stopAnalysis();
      this.chain.finally(()=>this.store?.close());
    },{once:true});
  }
  async init(owner){
    this.store=await scanStore(owner);
    if(this.signal.aborted){this.store.close();return;}
    try{
      const {usage,quota}=await navigator.storage.estimate();
      if(!this.store.temporary&&quota-usage>1024**3)this.capacity=Math.min(room.photoBytes,Math.floor((quota-usage)/2));
    }catch{/* Nominal limit when origin quota is unavailable. */}
    const all=await this.store.list();
    this.projects=all.sort((a,b)=>b.updated-a.updated);
    await this.load(this.projects[0]||newProject('Mi recorrido'));
  }
  get route(){return routeOf(this.project);}
  get shots(){return this.route.shots;}
  get goal(){return this.route.goal;}
  restoreGoal(){
    const at=this.shots.indexOf(this.goal?.tail);
    this.cursor=at>=0?at+1:null;
  }
  setGoal(index,{yaw,pitch},baseline){
    const anchor=this.shots[index],routeId=this.route.id;
    return this.update((p,r)=>{
      if(p.done||r.complete||r.id!==routeId||!anchor||!r.shots.includes(anchor))
        throw Error('Reabre la ruta y elige una vista disponible.');
      r.goal={anchor,tail:anchor,yaw,pitch,baseline};
    });
  }
  clearGoal(){
    if(this.goal)return this.update((p,r)=>{r.lastGoal=r.goal;delete r.goal;});
  }
  get total(){return this.route.log?.length??this.shots.length;}
  get originals(){return room.originalIds(this.route);}
  sourceNumber(index){
    const key=this.shots[index];
    return this.route.log?this.route.log.findIndex(entry=>entry.id===key)+1:index+1;
  }
  get reference(){return this.assets.get(this.shots[(this.cursor??this.shots.length)-1]);}
  get captureInput(){
    for(const id of this.shots){
      const input=this.assets.get(id)?.input;
      if(input)return input;
    }
  }
  get locked(){return this.project.done||this.route.complete;}
  get used(){
    if(this.route.log)return this.route.log.reduce((n,r)=>n+r.bytes,0);
    return this.shots.reduce((total,key)=>{
      const item=this.assets.get(key);
      return total+item.file.size+(item.enhanced?.file.size||0);
    },0);
  }
  get lastClip(){return this.assets.get(this.route.clips.at(-1));}
  get pendingDepth(){return windows(this.shots).reduce((n,key)=>n+!this.assets.get(key),0);}
  get progress(){return routeProgress(this.shots,this.assets);}
  stopOverview(keep=false){
    clearTimeout(this.overviewTimer);
    this.joiner?.terminate();this.joiner=null;
    if(!keep)this.joined=null;
    this.attempted=0;
  }
  overview(progress){
    const n=this.cursor??this.shots.length,limited=navigator.hardwareConcurrency<=4||navigator.deviceMemory<=2;
    if(n<5||this.signal.aborted||this.model)return;
    if(this.building)return this.joined&&n-this.joined.end<8?this.joined:null;
    if(progress.groups.length<2&&!progress.issues.length&&progress.groups.length)return;
    if(!this.joiner&&n!==this.attempted&&progress.pending<=(limited?1:4)){
      clearTimeout(this.overviewTimer);
      // Coalesce successive exposures. Allow the cheap three-frame worker
      // to keep running while the joint pass uses bounded copies of previews.
      this.overviewTimer=setTimeout(()=>{
        if(this.signal.aborted||this.building||this.model||this.joiner||n!==(this.cursor??this.shots.length))return;
        this.attempted=n;
        const start=Math.max(0,n-(limited?12:20));
        const entries=this.shots.slice(start,n).map(key=>this.assets.get(key));
        try{
          const worker=this.joiner=depthWorker();
          const finish=()=>{
            worker.terminate();
            if(this.joiner===worker){this.joiner=null;this.render();}
          };
          worker.onerror=finish;
          worker.onmessage=({data})=>{
            if(this.joiner!==worker)return;
            if(data.meshes){
              for(const part of data.meshes){
                part.index+=start;part.refs=part.refs.map(i=>i+start);
              }
              this.joined={meshes:data.meshes,indices:data.indices.map(i=>i+start),end:n};
            }
            finish();
          };
          worker.postMessage({overview:{frames:entries.map(e=>e.small),scores:entries.map(e=>e.detail)}});
        }catch{this.joiner?.terminate();this.joiner=null;}
      },n-(this.attempted||0)>=5?65:limited?950:650);
    }
    if(this.joined&&n>=this.joined.end&&n-this.joined.end<8)return this.joined;
  }
  stopAnalysis(){
    this.resumeCapture();this.stopOverview();this.pair=this.pairKey=null;
    this.generation++;
    this.trial?.terminate();this.trial=null;
    this.worker?.terminate();this.worker=null;
    this.analysis=null;
  }
  async readAssets(project,cache){
    const {shots,clips}=routeOf(project),ids=[...shots,...clips,...windows(shots),modelKey(routeOf(project))];
    const values=await this.store.read(ids);
    this.signal.throwIfAborted();
    const assets=new Map(ids.map((key,index)=>[key,values[index]]));
    if(shots.some(key=>!assets.get(key)?.file))throw Error('Faltan imágenes locales en esta ruta.');
    const pending=[];
    for(const key of shots){
      const entry=assets.get(key);
      if(!entry.pendingPreview)continue;
      const data={file:entry.file};
      pending.push({data,info:await nativePhoto.photoInfo(data.file)});
      assets.set(key,data);
      cache?.push([key,data]);
    }
    await preparePreviews(pending,this.signal,(n,total)=>this.message('Preparando ruta · '+n+' de '+total));
    return assets;
  }
  async load(project,prepared){
    const assets=prepared||await this.readAssets(project);
    this.signal.throwIfAborted();
    this.stopAnalysis();
    this.project=project;this.assets=assets;this.restoreGoal();
    this.retryReason='';this.analysisError=null;this.render(true);this.process();
  }
  enqueue(work){
    const op=this.chain.then(()=>{this.signal.throwIfAborted();return work();});
    this.chain=op.catch(()=>{});
    return op;
  }
  update(edit,put=[],remove=[]){
    return this.enqueue(async()=>{
      const next=structuredClone(this.project);
      edit(next,routeOf(next));
      const route=routeOf(next),before=windows(this.shots),after=new Set(windows(route.shots));
      if(next.active!==this.project.active||route.shots.join(':')!==this.shots.join(':'))this.resumeCapture();
      if(next.active===this.project.active){
        const retained=new Set(route.shots);
        const invalid=new Set(remove);
        for(const [index,key] of before.entries()){
          const part=this.assets.get(key);
          if(!after.has(key)||(part?.support&&!retained.has(part.support))||
             part?.patch?.support.some(id=>!retained.has(id))||
             (part?.tracked&&invalid.has(before[index-1])))invalid.add(key);
        }
        remove=[...invalid];
      }
      if(next.active===this.project.active&&route.shots.join(':')!==this.shots.join(':')){
        if(this.model)remove.push(modelKey(route));
        if(route.materialUndo){remove.push(materialKey(route));delete route.materialUndo;}
        if(route.masks){
          const originals=new Set(room.originalIds(route));
          for(const key of Object.keys(route.masks))if(!originals.has(key))delete route.masks[key];
        }
      }
      // If another route cannot be decoded, keep the current route selected
      // both in memory and on disk, including when removing a route.
      const prepared=next.active!==this.project.active?await this.readAssets(next,put):null;
      await this.store.save(next,put,remove);
      this.projects=[next,...this.projects.filter(p=>p.id!==next.id)];
      if(this.signal.aborted)return;
      if(prepared){await this.load(next,prepared);return;}
      for(const key of remove)this.assets.delete(key);
      for(const [key,value] of put)this.assets.set(key,value);
      if(this.shots.some((key,i)=>key!==route.shots[i])){
        const active=new Set(route.shots);
        for(const key of this.shots)if(!active.has(key))this.assets.delete(key);
        this.stopOverview();this.pair=this.pairKey=null;
      }
      const guided=this.goal||route.goal;
      this.project=next;
      if(guided)this.restoreGoal();
      else if(this.cursor!==null){
        const inserted=put.length?this.shots.indexOf(put[0][0]):-1;
        if(inserted>=0)this.cursor=inserted+1;
        this.cursor=Math.min(this.cursor,this.shots.length);
      }
      this.render(true);
      this.process();
    });
  }
  async changeProject(id,name){
    await this.enqueue(async()=>{
      const next=id?this.projects.find(p=>p.id===id):newProject(name);
      if(!next)throw Error('Ya no está disponible el proyecto.');
      await this.load(next);
    });
    await this.update(()=>{});
  }
  async erase(){
    return this.enqueue(async()=>{
      const current=this.project;
      await this.store.save(current,[],ownedKeys(current),true);
      this.projects=this.projects.filter(p=>p.id!==current.id);
      await this.load(this.projects[0]||newProject('Mi recorrido'));
    });
  }
  changeRoute(id,name){
    return this.update(p=>{
      if(!id){
        const next=newRoute(name);
        p.routes.push(next);id=next.id;p.done=false;
      }
      p.active=id;
    });
  }
  removeRoute(){
    if(this.locked||this.project.routes.length<2)throw Error('Esta ruta no se puede eliminar.');
    const route=this.route;
    return this.update(p=>{
      p.routes=p.routes.filter(r=>r.id!==route.id);
      p.active=p.routes[0].id;
    },[],ownedKeys({routes:[route]}));
  }
  windowInput(end,last){
    const history=this.shots.slice(Math.max(0,end-5),end);
    const frames=[...history.slice(-2).map(id=>this.assets.get(id).small),last];
    const prior=history.length>=3&&this.assets.get(history.slice(-3).join(':'));
    if(!prior?.afterPose)return {frames};
    const {width,height,focal,grid,cols,rows,spacing,afterPose}=prior;
    const backups=history.slice(0,-2).reverse().map(id=>({id,small:this.assets.get(id).small}));
    return {frames,previous:{width,height,focal,grid,cols,rows,spacing,afterPose},backups};
  }
  async improve(index,region,signal){
    const key=windows(this.shots)[index-1],base=this.assets.get(key);
    if(!base?.observed||!base.uv||this.locked)throw Error('Esta vista necesita una nueva triangulación.');
    let part=undoRepair(base);
    if(region!=null){
      const start=Math.max(0,index-2);
      const photos=this.shots.slice(start,index+3).map(id=>({id,small:this.assets.get(id).small}));
      const worker=depthWorker();
      try{
        const result=await new Promise((resolve,reject)=>{
          signal.throwIfAborted();
          const abort=()=>reject(new DOMException('Cancelado','AbortError'));
          signal.addEventListener('abort',abort,{once:true});
          worker.onmessage=({data})=>{signal.removeEventListener('abort',abort);resolve(data);};
          worker.onerror=()=>{signal.removeEventListener('abort',abort);reject(Error('Error al revisar la zona.'));};
          worker.postMessage({repair:{photos,middle:index-start,base:part,region}});
        });
        if(!result.part)throw Error(result.error||'Falta otra perspectiva. Pulsa Añadir después de esta vista y da un paso lateral.');
        part=result.part;
      }finally{worker.terminate();}
    }
    signal.throwIfAborted();
    await this.update(()=>{
      signal.throwIfAborted();
      if(this.assets.get(key)!==base||this.locked)throw Error('La ruta cambió. Vuelve a elegir la zona.');
    },[[key,part]]);
    return part.count-(part.patch?.count??part.count);
  }
  async retryLinks(){
    if(this.locked||this.analysis||this.building)return;
    const keys=windows(this.shots);
    const gaps=new Set(this.progress.issues.map(problem=>problem.index));
    // Older drafts have independent lateral windows. Re-evaluate their
    // neighbours together so the first reliable pose can guide later views.
    const remove=keys.filter((key,index)=>{
      const part=this.assets.get(key);
      return !part?.patch&&(gaps.has(index)||part?.solver!==depthVersion);
    });
    if(remove.length)await this.update(()=>{},[],remove);
  }
  // Offload continuous JPEG capture when supported. On devices without
  // transferable video frames, fall back to the normal canvas encoder.
  async encodeVideoFrame(video){
    if(this.localEncoder||typeof OffscreenCanvas==='undefined'||typeof createImageBitmap!=='function')return;
    const prior=this.reference?.small;
    const side=prior&&Math.max(prior.width,prior.height)===288?288:384;
    let image;
    try{
      image=await createImageBitmap(video);
      if(image.width!==(video.videoWidth||video.width)||image.height!==(video.videoHeight||video.height))throw Error();
      const frame=await this.probe({image,side});
      if(frame.original)return frame;
    }catch{this.signal.throwIfAborted();}
    finally{image?.close();}
    this.localEncoder=true;
  }
  // Camera capture and exposure fusion share one serial worker. Depth is independent.
  async probe(frames){
    this.signal.throwIfAborted();
    const worker=this.trial??=depthWorker();
    return new Promise((resolve,reject)=>{
      const finish=(fn,value)=>{
        this.signal.removeEventListener('abort',abort);
        worker.onmessage=worker.onerror=null;
        fn(value);
      };
      const abort=()=>finish(reject,new DOMException('Cancelado','AbortError'));
      this.signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=({data})=>finish(resolve,data);
      worker.onerror=()=>{
        worker.terminate();this.trial=null;
        finish(reject,Error('No se pudo verificar la profundidad. Puedes continuar en Foto.'));
      };
      try{worker.postMessage(frames,frames.image?[frames.image]:frames.burst?.map(f=>f.data.buffer)||[]);}catch(error){finish(reject,error);}
    });
  }
  async append(file,frame,sample,guided=false,input,enhanced,aim,sphere){
    this.retryReason='';
    if(this.locked)throw Error('Reabre la ruta para añadir vistas.');
    if(this.total>=limit)throw Error('Límite de originales del ZIP. Guarda el proyecto e inicia otra ruta.');
    if(file.size>48*1024*1024)throw Error('Esta imagen supera los 48 MiB.');
    if(this.used+file.size>this.capacity)
      throw Error('Límite de almacenamiento de la ruta. Guarda el ZIP de originales y continúa en otra ruta.');
    const prior=this.reference?.small;
    const side=prior&&Math.max(prior.width,prior.height)===288?288:384;
    const routeId=this.route.id,id=unique();
    const spherical=room.validAim(aim)&&room.validSphere(sphere);
    const entry=frame?.small?{...frame,file,pixels:sample.pixels,detail:sample.detail}:
      await readPhoto(file,this.signal,frame,side,sample);
    if(!entry.zoom&&sample?.zoom>0)entry.zoom=sample.zoom;
    for(const k of ['focal35','focalMm','zoom']){
      if(!(entry[k]>0))continue;
      const first=this.assets.get(this.shots.find(id=>this.assets.get(id)?.[k]>0));
      if(nativePhoto.changedLens(first,entry))
        throw Error('Cambió la lente o el zoom. Mantén el ajuste inicial o usa otra ruta para esta óptica.');
    }
    if(input){
      const first=this.assets.get(this.shots.find(key=>this.assets.get(key)?.input));
      if(first&&(first.input!==input||first.width!==entry.width||first.height!==entry.height))
        throw Error('Cambió el tamaño o el tipo de captura. Recupera el ajuste inicial o crea otra ruta.');
      entry.input=input;
      if(enhanced?.file.size&&this.used+file.size+enhanced.file.size<=this.capacity)entry.enhanced=enhanced;
      entry.quality=quality.inspectFrame(entry.small);
      if(guided){
        // A plain door after a textured wall can have much fewer edges.
        // Reject an unusable exposure on its own merits, never on that change.
        this.retryReason=quality.retryPhoto(entry.quality,undefined,spherical);
        if(this.retryReason)return false;
      }
    }
    if((input||frame&&!frame.small)&&prior&&(entry.small.width!==prior.width||entry.small.height!==prior.height))
      throw Error('Recupera la orientación y el formato anteriores o empieza otra ruta.');
    const ref=this.reference;
    if(spherical){
      this.retryReason=quality.sphereSample(entry,ref?.pixels).warning;
      if(this.retryReason)return false;
    }else if(entry.detail<1)return false;
    else if(ref){
      const delta=similarity(entry.pixels,ref.pixels);
      if(delta<1.2||delta<8&&scanner.trackPatches(ref.pixels,entry.pixels).overlap===1)return false;
    }
    const cursor=this.cursor;
    const put=[[id,entry]];
    // Commit the original first. process() triangulates pending windows
    // in order, including after a restart. Failed links stay separate.
    await this.update((p,r)=>{
      if(r.id!==routeId||r.complete||p.done)throw Error('Cambió la ruta. Vuelve a capturar la vista.');
      r.log??=r.shots.map(key=>({id:key,bytes:room.byteSize(this.assets.get(key))}));
      const at=cursor==null?r.log.length:cursor===0?0:r.log.findIndex(row=>row.id===r.shots[cursor-1])+1;
      const row={id,bytes:room.byteSize(entry)};
      if(room.validAim(aim))row.aim=aim;
      if(spherical){
        row.aim=[aim[0],room.sectorOf({yaw:sphere[1],pitch:sphere[2]},0)];
        row.sphere=sphere;
      }
      r.log.splice(at,0,row);
      r.shots.splice(cursor??r.shots.length,0,id);r.complete=false;p.done=false;
      if(r.goal)r.goal.tail=id;
      for(const key of room.compact(r,this.assets,id)){
        // Keep the original blob but retire the decoded preview in the same
        // transaction as the new capture. A failed write changes neither.
        const {small,thumb,pixels,...original}=this.assets.get(key);
        put.push([key,original]);
      }
    },put);
    return true;
  }
  remove(index){
    if(this.locked||!this.shots[index])return;
    const id=this.shots[index];
    this.cursor=null;
    return this.update((p,r)=>{
      if(r.lastGoal?.anchor===id)delete r.lastGoal;
      if(r.goal?.anchor===id)delete r.goal;
      else if(r.goal?.tail===id)r.goal.tail=r.shots[index-1];
      r.shots.splice(index,1);
      if(r.log)r.log=r.log.filter(row=>row.id!==id);
    },[],[id]);
  }
  clip(file){
    if(this.locked)throw Error('Reabre la ruta para grabar.');
    const videos=this.route.clips.map(id=>this.assets.get(id));
    if(videos.some(clip=>!clip?.size))throw Error('Faltan vídeos locales. Conserva la copia original y utiliza otra ruta.');
    const used=videos.reduce((sum,clip)=>sum+clip.size,0);
    if(used+file.size>room.routeVideoBytes)throw Error('Límite de vídeo de la ruta. Guarda la ruta y crea otra.');
    const id=unique();
    return this.update((p,r)=>r.clips.push(id),[[id,file]]);
  }
  // Restore originals in an independent draft. Only the open route needs
  // decoded buffers. Other routes are decoded on first use, not all at once.
  async importRoute(file,notify=text=>this.message(text)){
    const routes=await archives.readRoutes(file,this.signal,(i,n)=>notify('Verificando ZIP · '+i+' de '+n));
    const current=routes.find(r=>r.active)||routes.find(r=>r.photos.length)||routes.find(r=>r.clips.length);
    const label=routes[0].project;
    const base=(label||'Proyecto importado').slice(0,45);
    const names=new Set(this.projects.map(p=>p.name));
    let name=base+' (copia)';
    for(let n=2;names.has(name);n++)name=base+' (copia '+n+')';
    const project=newProject(name);
    project.routes=[];
    const put=[],prepared=new Map(),previews=[];
    for(const info of routes){
      const {photos,aims,spheres,materials,clips}=info;
      const route=newRoute(info.name||'Ruta '+Number(info.id));
      project.routes.push(route);
      if(info===current)project.active=route.id;
      const active=new Set(room.restoreSelection(photos.length,aims,materials));
      route.log=[];
      for(const [i,photo] of photos.entries()){
        this.signal.throwIfAborted();
        notify(route.name+' · Verificando foto '+(i+1)+' de '+photos.length);
        const id=unique(),data={file:photo},header=await nativePhoto.photoInfo(photo);
        if(active.has(i)){
          route.shots.push(id);
          if(info===current){
            previews.push({data,info:header});
            prepared.set(id,data);
          }else data.pendingPreview=true;
        }
        put.push([id,data]);
        route.log.push({id,bytes:photo.size,...(aims?.[i]?{aim:aims[i]}:{}),...(aims?.[i]&&spheres?.[i]?{sphere:spheres[i]}:{})});
      }
      if(materials)route.masks=unpackMasks(room.originalIds(route),materials);
      for(const clip of clips){
        const id=unique();
        route.clips.push(id);
        if(info===current)prepared.set(id,clip);
        put.push([id,clip]);
      }
    }
    await preparePreviews(previews,this.signal,(n,total)=>notify('Preparando ruta · '+n+' de '+total));
    await this.enqueue(async()=>{
      // All clips, photographs and the project commit in one transaction.
      await this.store.save(project,put,[],false,this.signal);
      this.projects.unshift(project);
      await this.load(project,prepared);
    });
    this.message('Copia abierta · '+routes.length+' rutas · '+current.photos.length+' fotos y '+current.clips.length+' vídeos en la ruta actual.');
  }
  async import(files,movie,saved=false,notify=text=>this.message(text)){
    if(!movie){
      let kept=0;
      // A single pending preview is enough to prefer the best exposure in
      // a run. Do not hold a decoded album in RAM or reread a chosen photo.
      const selection=this.automaticFlow&&files.length>1&&this.cursor===null&&!this.goal?
        adaptive.picker({prior:this.reference?.pixels,stills:true}):null;
      const commit=async chosen=>{
        this.signal.throwIfAborted();
        const frame=chosen?.frame;
        if(frame&&await this.append(frame.file,frame,frame))kept++;
      };
      const side=this.reference?.small;
      const size=side&&Math.max(side.width,side.height)===288?288:384;
      for(const [i,file] of files.entries()){
        this.signal.throwIfAborted();
        notify('Revisando foto '+(i+1)+' de '+files.length+'…');
        if(selection)await commit(selection.offer(await readPhoto(file,this.signal,null,size)));
        else if(await this.append(file))kept++;
      }
      if(selection)await commit(selection.finish());
      notify(kept+' fotos añadidas · '+(files.length-kept)+' repetidas o sin detalle suficiente');
      return;
    }
    const file=files[0];
    const url=URL.createObjectURL(file),canvas=document.createElement('canvas');
    let video;
    try{
      video=await media.open(url,this.signal);
      const {videoWidth:w,videoHeight:h,duration}=video;
      if(!Number.isFinite(duration)||duration<.8||duration>91||w*h>32000000||Math.min(w,h)<240)
        throw Error('Elige un vídeo de 1 a 90 segundos con resolución de cámara.');
      const count=Math.min(270,Math.max(7,Math.ceil(duration*3)),limit-this.total);
      if(!count)throw Error('Crea otra ruta para añadir el vídeo.');
      if(!saved)await this.clip(file);
      const scale=Math.min(1,3840/Math.max(w,h));
      canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
      const ctx=canvas.getContext('2d');
      const sample=document.createElement('canvas');
      sample.width=128;sample.height=80;
      const small=sample.getContext('2d',{willReadFrequently:true});
      let kept=0;
      const plan=await scanner.videoPlan(small,video,{from:0,to:duration,limit:count,
        prior:this.reference?.pixels,seek:media.seek,signal:this.signal,
        progress:(i,n)=>notify('Buscando movimiento y nitidez · '+i+' de '+n)});
      for(const [i,best] of plan.entries()){
        this.signal.throwIfAborted();
        notify('Guardando referencias · '+(i+1)+' de '+plan.length);
        await media.seek(video,best.time,this.signal);
        this.signal.throwIfAborted();
        if(video.videoWidth!==w||video.videoHeight!==h)
          throw Error('Cambió el tamaño del vídeo. Divide el clip en ese punto y usa otra ruta.');
        ctx.drawImage(video,0,0,canvas.width,canvas.height);
        if(await this.append(await scanner.encode(canvas,'Video-'+(i+1)+'.jpg'),canvas,scanner.frameScore(small,canvas)))kept++;
      }
      this.message(kept?'Vídeo procesado · '+kept+' referencias nuevas. Puedes seguir añadiendo vistas.':
        'Vídeo guardado sin vistas nuevas. Camina con la cámara y mantén un borde en común.');
    }finally{
      if(video)media.release(video);
      URL.revokeObjectURL(url);
    }
  }
  async archive(all,notify){
    const docs=[],manifest={project:this.project.name,complete:this.project.done,routes:[]};
    const routes=all?this.project.routes:[this.route];
    manifest.activeRoute=routes.indexOf(this.route)+1;
    if(!routes.some(r=>(r.log?.length??r.shots.length)||r.clips.length))throw Error('Añade al menos una foto o un vídeo antes de guardar el ZIP.');
    for(const [index,r] of routes.entries()){
      const folder='Ruta-'+String(index+1).padStart(3,'0')+'/';
      const videos=await this.store.read(r.clips);
      this.signal.throwIfAborted();
      if(videos.some(file=>!file?.size))throw Error('Faltan vídeos locales en '+r.name+'.');
      const paths=[];
      // Read a few thumbnails at a time so the backup never materializes
      // all routes' decoded pixel buffers at once on a phone.
      const originals=room.originalIds(r);
      for(let start=0;start<originals.length;start+=8){
        const batch=await this.store.read(originals.slice(start,start+8));
        this.signal.throwIfAborted();
        if(batch.some(entry=>!entry?.file?.size))throw Error('Faltan imágenes locales en '+r.name+'.');
        for(const [i,{file}] of batch.entries()){
          const path=folder+'Vista-'+String(start+i+1).padStart(4,'0')+(file.type==='image/png'?'.png':'.jpg');
          docs.push({path,file});paths.push(path);
        }
      }
      for(const [i,file] of videos.entries()){
        const path=folder+'Video-'+(i+1)+(file.type.includes('mp4')?'.mp4':'.webm');
        docs.push({path,file});paths.push(path);
      }
      manifest.routes.push({name:r.name,complete:r.complete,partial:!!r.partial,files:paths,materials:packMasks(originals,r.masks,r.shots),
        ...(r.log?.some(row=>row.sphere)?{spheres:r.log.map(row=>row.sphere||null)}:{}),
        ...(r.log?.some(row=>row.aim)?{aims:r.log.map(row=>row.aim||null)}:{})});
    }
    docs.push({path:'recorrido.json',file:new File([JSON.stringify(manifest)],'recorrido.json')});
    return scanner.archive(docs,this.signal,n=>notify('Preparando ZIP · '+n+' de '+docs.length));
  }
  recall(pixels){
    let min=Infinity,index=-1;
    for(let i=0;i<this.shots.length;i++){
      const ref=this.assets.get(this.shots[i]);
      if(ref===this.reference)continue;
      const diff=similarity(pixels,ref.pixels);
      if(diff<min){min=diff;index=i;}
    }
    if(index<0||min>24)return;
    const ref=this.assets.get(this.shots[index]);
    const match=scanner.trackPatches(ref.pixels,pixels);
    if(min<1.2||match.count>=8&&match.overlap>.81)return index;
  }
  get unified(){
    return this.model?.registration?.length===1&&this.model.registration[0].stations.length===this.shots.length;
  }
  get model(){return this.assets.get(modelKey(this.route));}
  // Auto-build once when capture pauses or a batch finishes. A user opening the result while it
  // is being built attaches to the same worker. Resume cancels obsolete work.
  resumeCapture(){
    this.waitForPreview=false;
    const job=this.autoModel;
    this.autoModel=null;
    job?.controller.abort();
  }
  prepareModel(previewFirst=false){
    if(this.shots.length<3||this.model||this.building||this.signal.aborted||this.locked)return;
    // Do not starve the first thumbnail while registering a large backup.
    // Give the quick pass up to four windows, then release the CPU to the
    // complete model even if none of those windows had enough parallax.
    if(previewFirst&&this.shots.length>6){
      const {groups,pending,windows}=this.progress;
      if(pending&&!groups.length&&windows-pending<4&&(this.analysis||!this.analysisError)){
        this.waitForPreview=true;
        return;
      }
    }
    this.waitForPreview=false;
    const controller=new AbortController();
    const job=this.autoModel={controller,label:'Preparando escena…'};
    job.promise=this.calculate(controller.signal,progress=>{
      if(progress.partial)job.partial=progress.partial;
      job.show?.(progress);
      const label=progress.stage==='fusion'||progress.stage==='depth'?
        'Superficies · '+progress.accepted+' de '+progress.total:
        progress.stage==='tracking'?'Enlazando vista '+(progress.index+1):'Ajustando cámaras…';
      if(label!==job.label&&this.autoModel===job){
        job.label=label;this.render();
      }
    }).catch(error=>{job.error=error;}).finally(()=>{
      if(this.autoModel!==job)return;
      this.autoModel=null;
      this.render();
      if(job.error&&job.error.name!=='AbortError')this.message('Fotos guardadas. '+job.error.message);
    });
    this.render();
  }
  async restoreModel(base,signal){
    return this.enqueue(async()=>{
      signal.throwIfAborted();
      if(base!==this.model||this.building||this.locked)throw Error('Vuelve a abrir el modelo de esta ruta.');
      const restored=restoreSurfaces(base),id=modelKey(this.route);
      await this.store.save(this.project,[[id,restored]],[],false,signal);
      this.assets.set(id,restored);
      return restored;
    });
  }
  // Save both models and the mask in the same IndexedDB transaction.
  // Only one previous revision is retained and only read when requested.
  async commitMaterials(edit,model,signal){
    signal.throwIfAborted();
    const lost=edit.before.registration?.some(({stations})=>{
      const ids=new Set(stations.map(s=>s.index));
      return !model.registration?.some(g=>g.stations.filter(s=>ids.has(s.index)).length>=Math.min(3,ids.size));
    });
    if(this.locked||this.model!==edit.before||!model.accepted||lost)
      throw Error('No se pudo conservar el recorrido. Se mantiene la versión anterior.');
    const project=structuredClone(this.project),route=routeOf(project);
    const previous={masks:route.masks,model:edit.before};
    route.masks=unpackMasks(this.originals,packMasks(this.originals,edit.masks));
    route.materialUndo=true;
    await this.store.save(project,[[modelKey(route),model],[materialKey(route),previous]],[],false,signal);
    this.project=project;
    this.projects=[project,...this.projects.filter(p=>p.id!==project.id)];
    this.assets.set(modelKey(route),model);
  }
  restoreMaterials(base,signal){
    return this.enqueue(async()=>{
      signal.throwIfAborted();
      if(this.building||this.locked||this.model!==base||!this.route.materialUndo)throw Error('Reabre la ruta para restaurar el modelo.');
      const project=structuredClone(this.project),route=routeOf(project);
      const [backup]=await this.store.read([materialKey(route)]);
      if(!backup?.model)throw Error('Falta la versión anterior en este navegador.');
      route.masks=backup.masks;delete route.materialUndo;
      await this.store.save(project,[[modelKey(route),backup.model]],[materialKey(route)],false,signal);
      this.project=project;
      this.projects=[project,...this.projects.filter(p=>p.id!==project.id)];
      this.assets.set(modelKey(route),backup.model);
    });
  }
  async reconstruct(signal,onprogress,selected,base,selection,edit){
    signal.throwIfAborted();
    const job=this.autoModel;
    if(!job||selected!=null||base||edit){
      this.resumeCapture();
      return this.calculate(signal,onprogress,selected,base,selection,edit);
    }
    job.show=onprogress;
    const cancel=()=>job.controller.abort();
    signal.addEventListener('abort',cancel,{once:true});
    try{
      const result=await job.promise;
      signal.throwIfAborted();
      if(job.error)throw job.error;
      return result;
    }finally{signal.removeEventListener('abort',cancel);job.show=null;}
  }
  async calculate(signal,onprogress,selected,base,selection,edit){
    signal.throwIfAborted();
    const stamp=this.shots.join(':'),id=modelKey(this.route),generation=this.generation;
    const references=this.shots.map(key=>this.assets.get(key));
    const worker=depthWorker();
    const cancel=()=>worker.terminate();
    try{
      // Pause the quick estimate while the full pass owns the CPU.
      this.stopOverview(true);this.building=worker;
      const result=await new Promise((resolve,reject)=>{
        const abort=()=>{cancel();reject(new DOMException('Cancelado','AbortError'));};
        signal.addEventListener('abort',abort,{once:true});
        const finish=fn=>value=>{signal.removeEventListener('abort',abort);fn(value);};
        // Share the first registered component between the camera thumbnail
        // and the model dialog, including surfaces received before opening it.
        let partial;
        worker.onmessage=({data})=>{
          if(data.progress){
            const {preview}=data.progress;
            if(preview){
              partial??=new PointMap(.005,32000);
              partial.frames++;
              const {positions:p,rgb:c}=preview;
              for(let k=0;k<p.length;k+=3)partial.add(p[k],p[k+1],p[k+2],c[k],c[k+1],c[k+2]);
              data.progress.partial=partial;
            }
            onprogress(data.progress);
          }
          else if(data.error)finish(reject)(Error(data.error));
          else finish(resolve)(data.changes?data:data.model);
        };
        worker.onerror=()=>finish(reject)(Error('Falló el cálculo local. Conserva tu ZIP y prueba en Studio.'));
        const guided=!base&&this.route.log?.some(r=>r.sphere?.[0]>1);
        const byId=guided&&new Map(this.route.log.map(row=>[row.id,row]));
        const links=guided?stationLinks(this.shots.map(id=>byId.get(id))):undefined;
        worker.postMessage({files:references.map(item=>item.file),scores:references.map(item=>item.detail),links,
          plan:base?refinementPlan(base,selection):undefined,
          materials:base?.materials,marks:this.shots.map(id=>(edit?.masks||this.route.masks)?.[id]),
          frames:!base&&references.length>=3?references.map(item=>item.small):undefined,selected});
      });
      signal.throwIfAborted();
      if(base&&!result.changes.length&&result.audit?.some(a=>a.protected.length))
        throw Error('El refinado cambió bordes o profundidades sin apoyo suficiente. Se conserva el modelo anterior.');
      const model=base?replaceSurfaces(base,result.changes,result.fused,result.audit):result;
      if(!model.accepted)throw Error('Falta profundidad fiable. Prueba desde otra foto o da dos pasos laterales conservando los mismos objetos en cuadro. Si solo giras el móvil no se puede triangular.');
      if(selected==null)await this.enqueue(async()=>{
        signal.throwIfAborted();
        if(generation!==this.generation||this.shots.join(':')!==stamp)throw Error('Cambió la ruta. Vuelve a calcular.');
        if(edit)return this.commitMaterials(edit,model,signal);
        try{
          await this.store.save(this.project,[[id,model]],[],false,signal);
          this.assets.set(id,model);
        }catch(error){signal.throwIfAborted();model.warning=error.message+' Descarga el GLB antes de cerrar.';}
      });
      return model;
    }finally{
      cancel();
      if(this.building===worker)this.building=null;
      if(!this.signal.aborted)this.process();
    }
  }
  process(){
    if(this.signal.aborted||this.building||this.analysis||this.analysisError)return;
    const keys=windows(this.shots);
    // Process imported photos in order so the last good baseline is available.
    const preview=this.shots.length===2&&this.pairKey!==this.shots.join(':');
    // Give the current part of a long moving sweep one turn first. Then
    // work in order, so older links still get a chance to finish.
    const latest=this.cursor==null?keys.at(-1):keys[this.cursor-3];
    const urgent=(this.cursor!==null||this.total>room.previewLimit)&&latest&&!this.assets.get(latest)&&!this.recentFirst;
    const key=preview?this.shots.join(':'):urgent?latest:keys.find(k=>!this.assets.get(k));
    this.recentFirst=!!urgent;
    if(!key)return;
    const generation=this.generation;
    const fail=error=>{
      if(generation!==this.generation||this.signal.aborted)return;
      this.stopAnalysis();
      this.analysisError=error.message||'No se pudo procesar la ruta. Vuelve a abrir el escáner.';
      this.render();
    };
    try{
      this.analysis=key;
      if(!this.worker){
        this.worker=depthWorker();
        this.worker.onerror=fail;
      }
      this.worker.onmessage=async({data})=>{
        if(generation!==this.generation||this.signal.aborted)return;
        if(preview){
          if(this.shots.slice(0,2).join(':')===key){
            this.pairKey=key;this.pair=data.pair;
          }
          this.analysis=null;this.render();this.process();return;
        }
        try{
          await this.enqueue(async()=>{
            if(generation!==this.generation||!windows(this.shots).includes(key)||data.support&&!this.shots.includes(data.support))return;
            await this.store.save(this.project,[[key,data]]);
            this.assets.set(key,data);
          });
          if(generation!==this.generation)return;
          this.analysis=null;
          this.render();
          if(this.waitForPreview)this.prepareModel(true);
          this.process();
        }catch(e){fail(e);}
      };
      if(preview){
        this.worker.postMessage({pair:this.shots.map(id=>this.assets.get(id).small)});
        return;
      }
      const end=keys.indexOf(key)+2;
      this.worker.postMessage(this.windowInput(end,this.assets.get(this.shots[end]).small));
    }catch(e){fail(e);}
  }
}
