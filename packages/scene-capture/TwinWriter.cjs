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
module.exports={signature,maxHeader,check,limits,encode};
