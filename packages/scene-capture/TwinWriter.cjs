'use strict';
const signature='STWIN01\n';
const maxHeader=4*1024*1024,maxFiles=256,maxBytes=1536*1024*1024;

function check(ok){
  if(!ok)throw Error('Paquete de gemelo no válido o incompleto. Vuelve a exportarlo desde Studio.');
}
function limits(files,total){
  if(files>maxFiles||total>maxBytes)throw Error('El paquete admite 256 archivos y 1,5 GiB en total.');
}

function encode(data,entries,parts){
  check(entries.length===parts.length&&entries.every((item,i)=>item.size>0&&item.size===parts[i].size));
  limits(parts.length,parts.reduce((sum,file)=>sum+file.size,0));
  const header=new TextEncoder().encode(JSON.stringify({data,entries}));
  check(header.length<=maxHeader);
  const size=new DataView(new ArrayBuffer(4));
  size.setUint32(0,header.length,true);
  return new File([signature,size.buffer,header,...parts],'gemelo.stwin',{type:'application/octet-stream'});
}
function filename(value){
  check(typeof value==='string'&&value.length>0&&value.length<=255&&!/[\\/\x00-\x1f:]/.test(value));
  return value;
}
function mime(name){
  const ext=name.split('.').pop().toLowerCase();
  return ({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:'video/mp4',webm:'video/webm',
    wav:'audio/wav',mp3:'audio/mpeg',ogg:'audio/ogg',m4a:'audio/mp4',aac:'audio/aac',flac:'audio/flac',glb:'model/gltf-binary'})[ext]||'application/octet-stream';
}

async function unpack(file,maxAsset){
  check(file?.size>=12&&await file.slice(0,8).text()===signature);
  const length=new DataView(await file.slice(8,12).arrayBuffer()).getUint32(0,true);
  let offset=12+length;
  check(length<=maxHeader&&offset<=file.size);
  let directory;
  try{directory=JSON.parse(await file.slice(12,offset).text());}catch(_){check(false);}
  check(directory?.data&&Array.isArray(directory.entries));
  const {entries,data}=directory,files=new Map();
  limits(entries.length,file.size-offset);
  for(const item of entries){
    check(typeof item?.id==='string'&&!files.has(item.id)&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<=maxAsset);
    const name=filename(item.name),end=offset+item.size;
    check(end<=file.size);
    files.set(item.id,new File([file.slice(offset,end)],name,{type:mime(name)}));
    offset=end;
  }
  check(offset===file.size);
  return {files,entries,data};
}
module.exports={signature,maxHeader,check,limits,encode,unpack,filename,mime};
