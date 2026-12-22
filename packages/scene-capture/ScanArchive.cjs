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
    if(names.has(name)||!match&&!/^Ruta-\d{3,4}\/Video-\d+\.(webm|mp4)$/.test(name)&&name!=='recorrido.json')error();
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
    if(match){
      if(!length||length>48*1048576)error();
      const id=match[1]||'001';
      if(!routes.has(id))routes.set(id,[]);
      const photos=routes.get(id);
      if(photos.length>=room.archiveLimit||Number(match[2])!==photos.length+1)error();
      const type=match[3]==='jpg'?'image/jpeg':'image/png';
      const blob=file.slice(offset,offset+length,type);
      if(await checksum(blob,signal)!==crc)throw Error('Foto dañada en el ZIP · '+name);
      photos.push(new File([blob],name.replace('/','-'),{type}));
      progress(i+1,n);
    }
    offset+=length;
  }
  if(cursor!==size||offset!==at)error();
  if(!routes.size)throw Error('El ZIP no contiene fotos. Selecciona el vídeo en el modo de vídeo.');
  return [...routes].map(([id,photos])=>{
    const {aims,materials}=manifest?.routes?.[Number(id)-1]||{};
    return {id,photos,...(materials?{materials}:{}),...(Array.isArray(aims)&&aims.length===photos.length?
      {aims:aims.map(a=>room.validAim(a)?a:null)}:{})};
  });
}

module.exports={readRoutes,checksum};
