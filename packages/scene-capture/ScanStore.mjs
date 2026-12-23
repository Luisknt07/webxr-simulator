import room from './RoomCapture.cjs';
import {windows} from './ScanRoutes.mjs';

// Photos, clips and geometry live in separate records. Only small ordered ID
// lists and status summaries change when one new reference arrives.
export const unique=()=>crypto.randomUUID();
export const newRoute=name=>({id:unique(),name,shots:[],clips:[],complete:false});
export function newProject(name){
  const route=newRoute('Ruta 1');
  return {id:unique(),name,revision:0,routes:[route],active:route.id,done:false};
}

export const modelKey=route=>'surface-v1:'+route.id;
export const materialKey=route=>'material-backup-v1:'+route.id;
export function ownedKeys(project){
  return [...(project.depthModels||[]).map(m=>m.id),...project.routes.flatMap(route=>[modelKey(route),...(route.materialUndo?[materialKey(route)]:[]),...room.originalIds(route),...route.clips,...windows(route.shots)])];
}

function openDatabase(owner){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('smarttwin.scanner.'+location.pathname+(owner?'.user.'+owner:''),1);
    request.onupgradeneeded=()=>{
      request.result.createObjectStore('projects');
      request.result.createObjectStore('assets');
    };
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('Cierra las otras pestañas del escáner.'));
    request.onsuccess=()=>resolve(request.result);
  });
}

export async function scanStore(owner){
  let db;
  try{db=await openDatabase(owner);}catch{
    // A private window can deny storage. Keep explicitly temporary captures
    // available to download until the visitor leaves the scanner.
    const projects=new Map(),assets=new Map();
    return {temporary:true,async list(){return [...projects.values()];},
      async read(ids){return ids.map(id=>assets.get(id));},
      async save(p,put=[],remove=[],erase=false,signal){
        signal?.throwIfAborted();
        if(erase)projects.delete(p.id);else projects.set(p.id,p);
        for(const id of remove)assets.delete(id);
        for(const [id,data] of put)assets.set(id,data);
      },close(){projects.clear();assets.clear();}};
  }
  db.onversionchange=()=>db.close();
  async function read(ids){
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(ids?'assets':'projects');
      const store=tx.objectStore(ids?'assets':'projects');
      const requests=ids?ids.map(id=>store.get(id)):[store.getAll()];
      tx.oncomplete=()=>resolve(ids?requests.map(r=>r.result):requests[0].result);
      tx.onabort=()=>reject(tx.error||Error('No se pudo recuperar el proyecto.'));
    });
  }
  function save(p,put=[],remove=[],erase=false,signal){
    return new Promise((resolve,reject)=>{
      signal?.throwIfAborted();
      const tx=db.transaction(['projects','assets'],'readwrite');
      const projects=tx.objectStore('projects'),assets=tx.objectStore('assets');
      const request=projects.get(p.id);
      const cancel=()=>{try{tx.abort();}catch{/* Commit already finished. */}};
      signal?.addEventListener('abort',cancel,{once:true});
      let conflict=false;
      request.onsuccess=()=>{
        if((request.result?.revision||0)!==p.revision){
          conflict=true;tx.abort();return;
        }
        if(erase)projects.delete(p.id);
        else projects.put({...p,revision:p.revision+1,updated:Date.now()},p.id);
        for(const key of remove)assets.delete(key);
        for(const [key,value] of put)assets.put(value,key);
      };
      tx.oncomplete=()=>{signal?.removeEventListener('abort',cancel);p.revision++;resolve();};
      tx.onabort=()=>{
        signal?.removeEventListener('abort',cancel);
        reject(signal?.aborted?signal.reason:Error(conflict?'El proyecto cambió en otra pestaña. Cierra y vuelve a abrir el escáner.':
        tx.error?.name==='QuotaExceededError'?'Sin espacio para guardar. Descarga los originales y libera espacio.':
        'No se pudo guardar el cambio. Revisa el almacenamiento del navegador.'));
      };
    });
  }
  return {temporary:false,list:()=>read(),read,save,close:()=>db.close()};
}
