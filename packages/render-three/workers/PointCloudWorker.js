import {matchSpheres,stereoInput} from './PanoramaStereo.mjs';
import {sog,packGaussians,fieldSorter} from './GaussianReader.mjs';
import {Copc,Las} from 'copc';
import wasm from 'laz-perf/lib/worker/laz-perf.wasm';
import {openSource,lasHeader,lasSampler,las,ply,frame} from './PointCloudReader.mjs';

// One worker per open capture. Its lifetime also owns the decoder heap,
// hierarchy, HTTP requests and any in-memory fallback for non-range hosts.
const MiB=1048576;
let laz,header,source,cloud,origin,sort;
const nodes=new Map(),pages=new Map();
const progress=value=>postMessage({type:'progress',value});
const check=(ok,message='Estructura de la nube no válida.')=>{if(!ok)throw Error(message);};
function output(id,data,count){
  const {position,color}=data;
  const transfer=[position.buffer,color.buffer];
  let splat;
  if(data.gaussian){
    splat=packGaussians(data);
    sort=fieldSorter(position.slice(),splat.radius);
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
    ...(isPly?{min:data.min,bytes:size}:{}),gaussian:!!data.gaussian,terms:data.palette?.terms||0,antialias:!!data.antialias,dcOnly:!!data.dcOnly});
  output('file',data,count);
}
self.onmessage=async({data})=>{
  if(data.type==='panorama'){
    const {a,b,baseline,axis,compact}=data;
    try{
      const frame=v=>stereoInput(v.bitmap,v,baseline,compact);
      const result=matchSpheres({a:frame(a),b:frame(b),axis,compact});
      postMessage(result||null,result?[result.data.buffer]:[]);
    }catch(_){postMessage(null);}
    finally{a.bitmap.close();b.bitmap.close();}
    return;
  }
  try{
    if(data.type==='open')await open(data);
    else if(data.type==='sort'){
      const {order,other}=sort(data);
      postMessage({type:'sorted',order,other},other?[order.buffer,other.buffer]:[order.buffer]);
    }else await load(data.id);
  }
  catch(error){postMessage({type:'error',message:error.message||'No se pudo abrir la captura.'});}
};
