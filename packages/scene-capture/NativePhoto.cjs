'use strict';

// Read the dimensions from the encoded photo, before a memory-constrained
// browser has an opportunity to subsample it. The archive keeps the input.
// Only read optical fields. Skip unrecognised types, nested offsets outside
// this APP segment and unrelated IFDs (including location and thumbnails).
function readLens(d,offset,little,lens){
  if(offset<8||offset+2>d.byteLength)return;
  const count=d.getUint16(offset,little);
  if(offset+2+12*count>d.byteLength)return;
  for(let i=0;i<count;i++){
    const k=offset+2+12*i,tag=d.getUint16(k,little),type=d.getUint16(k+2,little);
    if(d.getUint32(k+4,little)!==1)continue;
    if(tag===0xa405&&type===3){
      const mm=d.getUint16(k+8,little);
      if(mm>0)lens.focal35=mm;
    }else if((tag===0x920a||tag===0xa404)&&type===5){
      const p=d.getUint32(k+8,little);
      if(p<8||p+8>d.byteLength)continue;
      const value=d.getUint32(p,little)/d.getUint32(p+4,little);
      if(value>0&&Number.isFinite(value))lens[tag===0x920a?'focalMm':'zoom']=value;
    }
  }
}
function changedLens(a,b){
  return ['focal35','focalMm','zoom'].some(k=>a?.[k]>0&&b?.[k]>0&&Math.abs(Math.log(b[k]/a[k]))>Math.log(1.06));
}
function orientation(bytes,start,end,lens){
  if(start+8>end)return;
  const d=new DataView(bytes.buffer,bytes.byteOffset+start,end-start);
  const order=d.getUint16(0),little=order===0x4949;
  if(!little&&order!==0x4d4d||d.getUint16(2,little)!==42)return;
  const pos=d.getUint32(4,little);
  if(pos<8||pos+2>d.byteLength)return;
  const n=d.getUint16(pos,little);
  if(pos+2+n*12>d.byteLength)return;
  let orientation=1;
  for(let i=0;i<n;i++){
    const k=pos+2+i*12;
    if(d.getUint16(k,little)===0x8769&&d.getUint16(k+2,little)===4&&d.getUint32(k+4,little)===1)
      readLens(d,d.getUint32(k+8,little),little,lens);
    if(d.getUint16(k,little)!==274)continue;
    if(d.getUint16(k+2,little)!==3||d.getUint32(k+4,little)!==1)return;
    const value=d.getUint16(k+8,little);
    orientation=value>=1&&value<=8?value:undefined;
  }
  return orientation;
}

function inspect(bytes,pixels=false){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const n=bytes.length,parts=[],lens={};
  let width,height,rotate=1,recode=false;
  const result=type=>({width,height,type,rotate,recode:recode||rotate!==1,parts,...lens});
  if(n>=33&&view.getUint32(0)===0x89504e47&&view.getUint32(4)===0x0d0a1a0a&&
    view.getUint32(8)===13&&view.getUint32(12)===0x49484452){
    width=view.getUint32(16);height=view.getUint32(20);
    parts.push(bytes.subarray(0,8));
    for(let p=8;p+12<=n;){
      if(parts.length>65536)return;
      const end=p+12+view.getUint32(p),name=String.fromCharCode(...bytes.subarray(p+4,p+8));
      if(name==='IDAT'&&!pixels)return result('png');
      if(end>n)break;
      if(name==='eXIf')rotate=orientation(bytes,p+8,end-4,lens);
      if(name==='iCCP'||name==='acTL')recode=true;
      if(pixels&&['IHDR','PLTE','tRNS','gAMA','sRGB','cHRM','IDAT','IEND'].includes(name))
        parts.push(bytes.subarray(p,end));
      if(name==='IEND')return result('png');
      p=end;
    }
    if(!pixels)return result('png');
    return;
  }
  if(n<4||view.getUint16(0)!==0xffd8)return;
  parts.push(bytes.subarray(0,2));
  let p=2,scan=false;
  while(p+1<n){
    if(parts.length>65536)return;
    const begin=p;
    if(bytes[p]!==255)return;
    while(bytes[p]===255)p++;
    const marker=bytes[p++];
    if(marker===217){
      if(!scan||!width||!height)return;
      parts.push(bytes.subarray(begin,p));
      return result('jpg');
    }
    if(p+2>n)return;
    const size=view.getUint16(p),end=p+size;
    if(size<2||end>n)return;
    if([192,193,194].includes(marker)&&size>=8){
      height=view.getUint16(p+3);width=view.getUint16(p+5);
      if(!pixels)return result('jpg');
    }
    if(marker===225&&size>=8&&view.getUint32(p+2)===0x45786966&&view.getUint16(p+6)===0)
      rotate=orientation(bytes,p+8,end,lens);
    if(marker===226&&size>=14&&view.getUint32(p+2)===0x4943435f)recode=true;
    // Drop APPn and COM, including GPS, embedded thumbnails and comments
    // between progressive scans. Stop strictly at EOI, excluding trailers.
    if(pixels&&marker!==254&&(marker<224||marker>239))parts.push(bytes.subarray(begin,end));
    p=end;
    if(marker!==218)continue;
    scan=true;
    const from=p;
    for(;;){
      const next=bytes.indexOf(255,p);
      if(next<0||next+1>=n)return;
      let j=next+1;
      while(bytes[j]===255)j++;
      if(bytes[j]!==0&&(bytes[j]<208||bytes[j]>215)){
        p=next;break;
      }
      p=j+1;
    }
    if(pixels)parts.push(bytes.subarray(from,p));
  }
}

function valid({width:w,height:h}){
  return Math.min(w,h)>=240&&Math.max(w,h)<=16384&&w*h<=64000000;
}

async function photoInfo(file){
  const read=async size=>inspect(new Uint8Array(await file.slice(0,size).arrayBuffer()));
  let info=await read(131072);
  if(!info&&file.size>131072)info=await read(file.size);
  if(!info||!valid(info))throw Error('Usa JPG o PNG de 240 a 16.384 px por lado y hasta 64 MP.');
  if(info.rotate>=5)[info.width,info.height]=[info.height,info.width];
  return info;
}

// Keep the decoder's output small for tracking, even with 48 MP originals.
async function decodePhoto(file,limit,info){
  const {width,height}=info||await photoInfo(file);
  const scale=Math.min(1,limit/Math.max(width,height));
  if(scale<1&&width*height>12000000){
    const resizeWidth=Math.round(width*scale),resizeHeight=Math.round(height*scale);
    try{
      const bitmap=await createImageBitmap(file,{resizeWidth,resizeHeight,resizeQuality:'high',imageOrientation:'from-image'});
      if(bitmap.width===resizeWidth&&bitmap.height===resizeHeight)return bitmap;
      bitmap.close();
    }catch{/* Older browsers only support decoding to the original size. */}
  }
  const bitmap=await createImageBitmap(file);
  if(limit===Infinity&&(bitmap.width!==width||bitmap.height!==height)){
    bitmap.close();
    throw Error('El navegador redujo la foto. Guarda el ZIP original o elige texturas optimizadas.');
  }
  return bitmap;
}

module.exports={changedLens,inspect,valid,photoInfo,decodePhoto};
