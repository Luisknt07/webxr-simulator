import * as THREE from 'three';
import schema from '../shared/workshop.cjs';
import {exportPainting, exportSculpture} from './ArtworkExport.js';
import landscape from './LandscapeStudy.js';
import {modelStamp,sculptureOf} from './SculptMesh.js';

// One transaction per copy. The catalogue reads keys only, even for large sculptures.
let database;
function open(){
  if(!database)database=new Promise((resolve,reject)=>{
    const request=indexedDB.open('smarttwin-sketch',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('art');
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  }).catch(error=>{database=null;throw error;});
  return database;
}
async function store(method,...args){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('art',method==='put'?'readwrite':'readonly');
    const op=tx.objectStore('art')[method](...args);
    tx.oncomplete=()=>resolve(op.result);
    tx.onabort=()=>reject(tx.error||Error('No hay espacio disponible en el navegador.'));
  });
}
const marker='@sketch-db';
const cm=n=>Math.round(100*n);
export const formats=Object.entries(schema.CANVASES).map(([key,[x,y]])=>[key,cm(x)+' × '+cm(y)+' cm']);
const titleFor=mesh=>mesh?.name==='object'?'Escultura':mesh?.name||'Superficie';
const scope=w=>JSON.stringify([w.studio.client.user?.id||'guest',w.studio.editor.currentProject?.id,w.ctx.roomId||w.studio.editor.roomId]);

export default class Artwork {
  constructor(w){this.w=w;}
  reset(){
    this.target=null;this.activeCanvas=null;this.spilled=false;this.warned=false;this.readFailed=false;
  }
  // Keep old browsers and existing compact sessions compatible. Switch large
  // drafts to structured storage; publish the pointer only after commit.
  load(key,generation,restore){
    const w=this.w;
    this.spilled=true;
    w.queue=w.queue.catch(()=>{}).then(async()=>{
      try{
        const saved=await store('get',key);
        if(w.generation!==generation)return;
        if(!Array.isArray(saved))throw Error();
        restore(saved);w.updateItems();w.changed();
      }catch(_){
        if(w.generation!==generation)return;
        this.readFailed=true;
        w.studio.message('No se pudo leer el borrador. Se conserva sin sobrescribir.');
      }
    });
  }
  read(key,restore){
    const value=this.w.storage?.getItem(key);
    if(value===marker)this.load(key,this.w.generation,restore);
    else restore(JSON.parse(value||'[]'));
  }
  async persist(key,items){
    const w=this.w,generation=w.generation;
    if(!w.storage||this.readFailed)return;
    const large=this.spilled||items.length>240 && typeof indexedDB!=='undefined';
    if(!large){
      try{w.storage.setItem(key,JSON.stringify(items));return;}catch(_){ /* try IndexedDB */ }
    }
    try{
      await store('put',items,key);
      w.storage.setItem(key,marker);
      if(generation===w.generation)this.spilled=true;
    }catch(_){
      if(!this.warned&&generation===w.generation){
        this.warned=true;
        w.studio.message('Sin espacio para guardar automáticamente. Descarga tu obra antes de salir.');
      }
    }
  }
  pose(format){
    const w=this.w,c=w.ctx,cam=c.vrMode&&c.renderer?.xr?.getCamera?.(c.camera)||c.camera;
    cam.updateWorldMatrix(true,false);
    const [width,height]=schema.CANVASES[format];
    const p=cam.getWorldPosition(new THREE.Vector3()),dir=cam.getWorldDirection(new THREE.Vector3());
    const facing=dir.clone().setY(0);
    if(facing.lengthSq()<.001)facing.set(0,0,-1);
    facing.normalize();
    const fov=Math.tan((cam.fov||65)*Math.PI/360);
    const distance=c.vrMode ? .52:Math.max(.68,.68*Math.max(height+.14,width/(cam.aspect||1))/fov);
    p.addScaledVector(facing,distance);
    p.y+=THREE.Math.clamp(dir.y*distance,-.45,.4)-(c.vrMode ? .12:.045);
    return {position:p.toArray(),quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(-facing.x,-facing.z)).toArray()};
  }
  async create(format,name=''){
    const w=this.w,choice=formats.find(([key])=>key===format);
    w.syncContext();
    if(!choice)throw Error('Elige un tamaño de lienzo.');
    const label=name.trim()||'Lienzo '+choice[1];
    const generation=w.generation;
    const {id}=await w.create('board',{label,canvasFormat:format,...this.pose(format)});
    if(generation===w.generation)this.focus(id);
  }
  async openStudy(){
    const w=this.w;
    w.syncContext();
    if(w.roomId)throw Error('Abre la práctica en el taller individual.');
    const generation=w.generation,study=landscape(schema.sketch.layers.stack()[0]);
    const {id}=await w.send('open-artwork',{...study,pose:this.pose(study.board.canvasFormat)});
    if(w.generation===generation)this.focus(id);
  }
  focus(id){
    const w=this.w;
    if(!w.roomId && w.items.some(i=>i.canvasFormat&&i.id===id)){
      this.activeCanvas=id;
      w.view.sync(w.items);
    }
    const entry=w.view.nodes.get(id);
    if(!entry?.item.canvasFormat)throw Error('El lienzo ya no está en la sala.');
    if(!w.roomId){
      // Bring an existing work back to the easel without changing its ink.
      const frame=entry.frame,pose=this.pose(entry.item.canvasFormat);
      entry.node.updateWorldMatrix(true,false);
      frame.position.copy(entry.node.worldToLocal(new THREE.Vector3().fromArray(pose.position)));
      frame.quaternion.copy(entry.node.getWorldQuaternion(new THREE.Quaternion()).inverse()).multiply(new THREE.Quaternion().fromArray(pose.quaternion));
      frame.scale.setScalar(1);
      for(const other of w.view.nodes.values())if(other.item.canvasFormat&&entry!==other)other.bar.setMode('closed');
    }
    entry.bar.setMode('open');
    this.target=this.activeCanvas=id;w.selectedId=id;w.sketchPanel?.closeSheet();
    w.setMode('draw');w.shape='free';w.note=null;
    if(!w.ctx.vrMode)w.sketchPanel?.open();
  }
  targets(){
    const w=this.w,rows=new Map(),labels=new Map();
    for(const item of w.items){
      if(item.canvasFormat){
        const n=(labels.get(item.label)||0)+1;
        labels.set(item.label,n);rows.set(item.id,item.label+(n>1?' · '+n:''));
      }
      if(item.surface){
        const mesh=w.view.ink.targets.get(item.surface);
        if(mesh)rows.set(item.surface,titleFor(mesh));
      }
    }
    return rows;
  }
  current(){
    const w=this.w;
    if(w.mode!=='pen3d'&&w.selected()?.canvasFormat)return w.selectedId;
    return this.target||[...this.targets().keys()].pop();
  }
  async snapshot(target){
    const w=this.w,g=w.generation;
    await w.queue;
    if(g!==w.generation||w.gesture||w.disposed)throw Error('Termina el trazo antes de guardar.');
    const board=w.items.find(i=>i.id===target&&i.canvasFormat);
    const strokes=w.items.filter(i=>i.kind==='stroke'&&(board?i.boardId===target:i.surface===target));
    if(!target||!board&&!strokes.length)throw Error('Elige un lienzo o modifica una escultura primero.');
    const mesh=!board&&w.view.ink.targets.get(target);
    if(!board&&!mesh)throw Error('Vuelve a la sala de la escultura.');
    if(!board&&(w.view.ink.comparing||strokes.some(s=>s.sculpt)&&!sculptureOf(mesh)))
      throw Error('Vuelve a la forma esculpida antes de guardar.');
    if(!board&&strokes.some(s=>s.sculpt&&s.sculpt.model!==modelStamp(sculptureOf(mesh)?.base||mesh.geometry)))
      throw Error('La malla cambió. Abre la escultura original antes de guardar.');
    return {target,board,strokes,title:board?.label||titleFor(mesh),scope:scope(w)};
  }
  async save(target=this.current(),name=''){
    const data=await this.snapshot(target);
    const title=name.trim().slice(0,70)||data.title;
    const key=[data.scope,Date.now(),crypto.randomUUID(),title];
    await store('put',data,key);
    return key;
  }
  async list(){
    const id=scope(this.w);
    return (await store('getAllKeys',IDBKeyRange.bound([id],[id,[]]))).reverse();
  }
  async original(target){
    const w=this.w,g=w.generation,revision=w.revision;
    if(w.roomId||!w.items.some(i=>i.surface===target))throw Error('Elige una escultura modificada en el taller individual.');
    await this.save(target);
    if(g!==w.generation||revision!==w.revision||w.gesture)throw Error('La obra cambió. Se conservó la pintura.');
    await w.send('open-artwork',{strokes:[],target});
    this.target=null;w.setMode('pen3d');w.setSurfaceMode(true);
  }
  async reopen(key){
    const w=this.w,g=w.generation;
    if(w.roomId)throw Error('Abre la copia en el taller individual de esta sala.');
    const copy=await store('get',key);
    if(!copy||copy.scope!==scope(w)||g!==w.generation)throw Error('La copia no pertenece a esta sala.');
    const {board,strokes,target}=copy,revision=w.revision;
    if(!board){
      w.view.ink.collect();
      if(!w.view.ink.targets.has(target))throw Error('No se encontró la malla original de esta copia.');
      const mesh=w.view.ink.targets.get(target);
      if(strokes.some(s=>s.sculpt&&s.sculpt.model!==modelStamp(sculptureOf(mesh)?.base||mesh.geometry)))
        throw Error('La malla cambió. Se conserva la obra actual.');
      if(w.items.some(i=>i.surface===target))await this.save(target,'Antes de abrir '+key[3]);
    }
    if(g!==w.generation)return;
    if(w.gesture||revision!==w.revision)throw Error('Termina de pintar antes de cambiar de obra.');
    const pose=board&&this.pose(board.canvasFormat);
    const result=await w.send('open-artwork',{board:board&&{...board,label:key[3]+' · copia'},strokes,target,pose});
    if(g!==w.generation)return;
    if(board)this.focus(result.id);
    else{this.target=target;w.setMode('pen3d');w.setSurfaceMode(true);
      if(strokes.at(-1)?.sculpt)w.setSculpt(strokes.at(-1).sculpt.tool);}
  }
  async download(target=this.current(),name=''){
    const w=this.w,data=await this.snapshot(target);
    const blob=data.board?await exportPainting(w,data):await exportSculpture(w,data);
    const url=URL.createObjectURL(blob);
    try{
      const a=w.dom.createElement('a');a.href=url;
      a.download=(name.trim()||data.title).replace(/[^\p{L}\d_-]+/gu,'-').slice(0,72)+(data.board?'.png':'.glb');
      a.click();
    }finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }
}
