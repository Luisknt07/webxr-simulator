'use strict';
const room=require('./RoomCapture.cjs');

// Only read the numbered, uncompressed ZIPs written by CameraScanner.
// No filesystem extraction, directory traversal or general archive codecs.
const table=Uint32Array.from({length:256},(_,i)=>{
  let v=i;
  for(let bit=0;bit<8;bit++)v=(v>>>1)^((v&1)?0xedb88320:0);
  return v;
});
async function checksum(file,signal){
  let crc=-1;
  for(let at=0;at<file.size;at+=1048576){
    signal.throwIfAborted();
    const chunk=new Uint8Array(await file.slice(at,at+1048576).arrayBuffer());
    for(let k=0;k<chunk.length;k++)crc=(crc>>>8)^table[(crc^chunk[k])&255];
  }
  signal.throwIfAborted();
  return (~crc)>>>0;
}

async function readRoutes(file,signal,progress=()=>{}){
  const error=()=>{throw Error('Usa el ZIP original del escáner, sin modificar ni volver a comprimir.');};
  if(file.size<52||file.size>room.archiveBytes+8388608)error();
  const bytes=async(start,length)=>new DataView(await file.slice(start,start+length).arrayBuffer());
  const end=await bytes(file.size-22,22),n=end.getUint16(10,true);
  const size=end.getUint32(12,true),at=end.getUint32(16,true);
  if(end.getUint32(0,true)!==0x06054b50||at+size!==file.size-22||size>4194304||!n||n>8192||
      end.getUint16(8,true)!==n||end.getUint32(4,true)||end.getUint16(20,true))error();
  const dir=await bytes(at,size),decoder=new TextDecoder();
  const routes=new Map(),names=new Set();
  const bucket=id=>{
    if(!routes.has(id))routes.set(id,{id,photos:[],clips:[],names:[],clipBytes:0});
    return routes.get(id);
  };
  let cursor=0,offset=0,manifest;
  for(let i=0;i<n;i++){
    signal.throwIfAborted();
    if(cursor+46>size||dir.getUint32(cursor,true)!==0x02014b50)error();
    const len=dir.getUint16(cursor+28,true),length=dir.getUint32(cursor+24,true);
    if(cursor+46+len>size||len>80||dir.getUint32(cursor+8,true)!==0||
      dir.getUint32(cursor+30,true)!==0||length!==dir.getUint32(cursor+20,true)||
      dir.getUint32(cursor+42,true)!==offset||offset+30+len+length>at)error();
    const name=decoder.decode(new Uint8Array(dir.buffer,cursor+46,len));
    const match=/^(?:Ruta-(\d{3,4})\/)?Vista-(\d{4})\.(png|jpg)$/.exec(name);
    const clip=/^Ruta-(\d{3,4})\/Video-([1-9]\d{0,3})\.(webm|mp4)$/.exec(name);
    if(names.has(name)||!match&&!clip&&name!=='recorrido.json')error();
    names.add(name);
    const header=await bytes(offset,30+len);
    const crc=dir.getUint32(cursor+16,true);
    if(header.getUint32(0,true)!==0x04034b50||header.getUint32(6,true)!==0||
       header.getUint32(14,true)!==crc||header.getUint32(18,true)!==length||header.getUint32(22,true)!==length||
       header.getUint32(26,true)!==len||decoder.decode(new Uint8Array(header.buffer,30,len))!==name)error();
    offset+=30+len;cursor+=46+len;
    if(name==='recorrido.json'){
      // Up to 8,000 views can each carry a 1,024-byte annotation.
      if(length>10*1048576)error();
      const metadata=file.slice(offset,offset+length);
      if(await checksum(metadata,signal)!==crc)throw Error('El índice del ZIP está dañado.');
      try{manifest=JSON.parse(await metadata.text());}catch{/* Older archives only require photographs. */}
    }
    if(match||clip){
      const [,id='001',index,ext]=match||clip;
      if(!Number(id)||!length||id!==String(Number(id)).padStart(3,'0'))error();
      const route=bucket(id),list=clip?route.clips:route.photos;
      if(Number(index)!==list.length+1)error();
      if(clip){
        route.clipBytes+=length;
        if(route.clipBytes>room.routeVideoBytes)error();
      }else if(length>48*1048576||list.length>=room.archiveLimit)error();
      const type=clip?'video/'+ext:ext==='jpg'?'image/jpeg':'image/png';
      const blob=file.slice(offset,offset+length,type);
      if(await checksum(blob,signal)!==crc)throw Error((clip?'Vídeo dañado':'Foto dañada')+' en el ZIP · '+name);
      list.push(new File([blob],name.replace('/','-'),{type}));
      route.names.push(name);
      progress(i+1,n);
    }
    offset+=length;
  }
  if(cursor!==size||offset!==at)error();
  if(!routes.size)throw Error('El ZIP no contiene fotos ni vídeos.');
  // Older camera-only archives have no index. Indexed projects can also
  // include empty routes, e.g. a new floor prepared before saving.
  const index=Array.isArray(manifest?.routes)?manifest.routes:null;
  if(index){
    if(index.length>8192)error();
    for(const [i,entry] of index.entries()){
      if(!Array.isArray(entry?.files))continue;
      const route=bucket(String(i+1).padStart(3,'0'));
      if(entry.files.length!==route.names.length||entry.files.some((name,k)=>name!==route.names[k]))error();
    }
    if(index.some(r=>Array.isArray(r?.files))&&index.length!==routes.size)error();
  }
  const label=s=>typeof s==='string'?s.trim().slice(0,60):'';
  return [...routes.values()].sort((a,b)=>Number(a.id)-Number(b.id)).map(({id,photos,clips})=>{
    const {aims,spheres,materials,name}=index?.[Number(id)-1]||{};
    return {id,photos,clips,name:label(name),project:label(manifest?.project),
      active:manifest?.activeRoute===Number(id),...(materials?{materials}:{}),
      ...(Array.isArray(spheres)&&spheres.length===photos.length?{spheres:spheres.map(s=>room.validSphere(s)?s:null)}:{}),
      ...(Array.isArray(aims)&&aims.length===photos.length?{aims:aims.map(a=>room.validAim(a)?a:null)}:{})};
  });
}

module.exports={readRoutes,checksum};
