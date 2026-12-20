import {sog,packGaussians,depthSorter} from './GaussianReader.mjs';
import {Copc,Las} from 'copc';
import wasm from 'laz-perf/lib/worker/laz-perf.wasm';
import {lasHeader,lasSampler,las,ply,frame} from './PointCloudReader.mjs';

// One worker per open capture. Its lifetime also owns the decoder heap,
// hierarchy, HTTP requests and any in-memory fallback for non-range hosts.
const MiB=1048576;
let laz,header,source,cloud,origin,sort;
const nodes=new Map(),pages=new Map();
const progress=value=>postMessage({type:'progress',value});
const check=(ok,message='Estructura de la nube no válida.')=>{if(!ok)throw Error(message);};
async function openSource({url,file}){
  let size=file?.size,blob=file;
  if(!blob){
    const path=new URL(url,self.location.href);
    check(path.origin===location.origin||path.protocol==='data:','Usa una captura del proyecto.');
    const r=await fetch(path,{headers:{Range:'bytes=0-65535'}});
    check(r.ok,'No se pudo leer la nube. Comprueba los permisos del proyecto.');
    if(r.status===206){
      const m=/^bytes 0-(\d+)\/(\d+)$/.exec(r.headers.get('Content-Range')||'');
      check(m);size=Number(m[2]);
      blob=await r.blob();check(blob.size===Math.min(size,65536));
    }else{
      check(Number(r.headers.get('Content-Length'))<=256*MiB,'El servidor de esta captura necesita admitir rangos.');
      blob=await r.blob();size=blob.size;
    }
  }
  check(size>16&&Number.isSafeInteger(size)&&size<=2048*MiB);
  const get=async(a,b)=>{
    if(a===0&&b===65536)b=Math.min(size,b);
    check(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&a<=b&&b<=size&&b-a<=128*MiB,'Bloque de nube fuera de los límites.');
    if(b<=blob.size)return new Uint8Array(await blob.slice(a,b).arrayBuffer());
    const r=await fetch(url,{headers:{Range:'bytes='+a+'-'+(b-1)}});
    check(r.status===206&&r.headers.get('Content-Range')==='bytes '+a+'-'+(b-1)+'/'+size,'El servidor de la nube no admite lecturas parciales.');
    const data=new Uint8Array(await r.arrayBuffer());check(data.length===b-a);return data;
  };
  return {get,size};
}
function output(id,data,count){
  const {position,color}=data;
  const transfer=[position.buffer,color.buffer];
  let splat;
  if(data.gaussian){
    splat=packGaussians(data);
    sort=depthSorter(position.slice(),splat.radius);
    delete splat.radius;
    source=null;
    transfer.push(splat.atlas.buffer,splat.contacts.buffer);
    if(splat.palette)transfer.push(splat.palette.pixels.buffer);
  }
  postMessage({type:'points',id,count,position,color,splat},transfer);
}
async function hierarchy(key,page){
  check(page.pageLength>0&&page.pageLength<=4*MiB&&page.pageLength%32===0);
  const tree=await Copc.loadHierarchyPage(source.get,page);
  const entries=[];
  for(const [id,p] of Object.entries(tree.pages)){
    check(!nodes.has(id)&&key!==id);
    if(!pages.has(id)){pages.set(id,p);entries.push({id,page:true});}
  }
  for(const [id,n] of Object.entries(tree.nodes)){
    if(!n.pointCount)continue;
    check(!nodes.has(id)&&n.pointCount<=1000000&&n.pointDataLength>0&&n.pointDataLength<=32*MiB&&n.pointCount*header.length<=64*MiB,'Nodo COPC demasiado grande. Subdivide los nodos al exportar.');
    nodes.set(id,n);entries.push({id,count:n.pointCount});
  }
  check(nodes.size+pages.size<=250000&&entries.length>0,'Jerarquía COPC vacía o demasiado grande.');
  postMessage({type:'hierarchy',key,entries});
}
async function load(id){
  if(pages.has(id)){
    const page=pages.get(id);pages.delete(id);
    return hierarchy(id,page);
  }
  const node=nodes.get(id);check(node);
  const bytes=await Copc.loadPointDataBuffer(source.get,cloud.header,node,laz);
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const out=lasSampler(header,node.pointCount,Math.min(node.pointCount,source.limit));
  for(let i=0;i<out.length;i++)out.point(d,out.index(i)*header.length);
  output(id,out.finish(origin),node.pointCount);
}
async function ordinaryLAZ(limit){
  check(source.size<=128*MiB&&header.count<=30000000,'Convierte esta nube grande a COPC para abrirla por zonas.');
  const bytes=await source.get(0,source.size);
  const reader=new laz.LASZip(),ptr=laz._malloc(bytes.length),temp=laz._malloc(header.length);
  try{
    check(ptr&&temp);
    laz.HEAPU8.set(bytes,ptr);
    reader.open(ptr,bytes.length);
    const out=lasSampler(header,header.count,limit);
    let i=0;
    for(let j=0;j<header.count;j++){
      reader.getPoint(temp);
      if(j===out.index(i)){out.point(new DataView(laz.HEAPU8.buffer),temp);i++;}
      if(!(j%131072))progress(j/header.count);
    }
    return {count:header.count,...out.finish(header.origin)};
  }finally{reader.delete();laz._free(ptr);laz._free(temp);}
}
async function open(input){
  source=await openSource(input);
  const limit=source.limit=Math.max(1,Math.min(1600000,input.limit));
  const {get,size}=source,bytes=await get(0,65536);
  const isPly=bytes[0]===112&&bytes[1]===108&&bytes[2]===121;
  const isSog=bytes[0]===80&&bytes[1]===75&&bytes[2]===3&&bytes[3]===4;
  if(isSog)check(size<=128*MiB,'Divide la captura SOG en archivos de hasta 128 MiB.');
  if(!isPly&&!isSog){
    header=lasHeader(bytes);
    if(header.compressed){
      const wasmBinary=Uint8Array.from(atob(wasm.split(',')[1]),c=>c.charCodeAt(0));
      laz=await Las.PointData.createLazPerf({wasmBinary,printErr:()=>{}});
    }
    if(header.copc){
      check(header.compressed&&[6,7,8].includes(header.format));
      cloud=await Copc.create(get);
      origin=frame(cloud.header.min,cloud.header.max);
      check(cloud.info.cube.every(Number.isFinite));
      postMessage({type:'meta',format:'COPC',count:header.count,...origin,cube:cloud.info.cube});
      return hierarchy(null,cloud.info.rootHierarchyPage);
    }
  }
  const data=isSog?await sog(await get(0,size),input.splatLimit||limit,progress):
    isPly?await ply(get,bytes,size,limit,progress,input.splatLimit||limit):
    header.compressed?await ordinaryLAZ(limit):await las(get,header,size,limit,progress);
  const {count,center,extent,span}=data;
  postMessage({type:'meta',format:isSog?'SOG':isPly?'PLY':header.compressed?'LAZ':'LAS',count,center,extent,span,
    gaussian:!!data.gaussian,terms:data.palette?.terms||0,antialias:!!data.antialias,dcOnly:!!data.dcOnly});
  output('file',data,count);
}
self.onmessage=async({data})=>{
  try{
    if(data.type==='open')await open(data);
    else if(data.type==='sort'){
      const order=sort(data.axis,data.buffer,data.view);
      postMessage({type:'sorted',order},[order.buffer]);
    }else await load(data.id);
  }
  catch(error){postMessage({type:'error',message:error.message||'No se pudo abrir la captura.'});}
};
