// Plain PLY/LAS readers use bounded buffers. The samples span the whole file,
// including the last vertex. Subtract the survey origin before float32 conversion.
const check=(ok,msg)=>{if(!ok)throw Error(msg||'La captura está incompleta o tiene datos no válidos.');};
const types={
  char:['getInt8',1],uchar:['getUint8',1],short:['getInt16',2],ushort:['getUint16',2],
  int:['getInt32',4],uint:['getUint32',4],float:['getFloat32',4],double:['getFloat64',8]
};
for(const [i,key] of ['int8','uint8','int16','uint16','int32','uint32','float32','float64'].entries()){
  types[key]=Object.values(types)[i];
}
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const blockSize=4*1024*1024;
const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e13;

// Shared by progressive rendering and full-resolution PLY export.
export async function openSource({url,file,signal}){
  const MiB=1048576;
  let size=file?.size,blob=file;
  if(!blob){
    const path=new URL(url,self.location.href);
    check(path.origin===location.origin||path.protocol==='data:','Usa una captura del proyecto.');
    const r=await fetch(path,{signal,headers:{Range:'bytes=0-65535'}});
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
    signal?.throwIfAborted();
    if(a===0&&b===65536)b=Math.min(size,b);
    check(Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&a<=b&&b<=size&&b-a<=128*MiB,'Bloque de nube fuera de los límites.');
    if(b<=blob.size)return new Uint8Array(await blob.slice(a,b).arrayBuffer());
    const r=await fetch(url,{signal,headers:{Range:'bytes='+a+'-'+(b-1)}});
    check(r.status===206&&r.headers.get('Content-Range')==='bytes '+a+'-'+(b-1)+'/'+size,'El servidor de la nube no admite lecturas parciales.');
    const data=new Uint8Array(await r.arrayBuffer());check(data.length===b-a);return data;
  };
  return {get,size};
}

function samples(count,limit){
  check(Number.isSafeInteger(count)&&count>0&&count<=100000000);
  const length=Math.min(count,limit);
  let n=0;
  const xyz=new Float64Array(length*3),color=new Uint8Array(length*3);
  const min=[Infinity,Infinity,Infinity],max=min.map(()=>-Infinity);
  function observe(x,y,z){
    if(!finite(x)||!finite(y)||!finite(z))return false;
    min[0]=Math.min(min[0],x);min[1]=Math.min(min[1],y);min[2]=Math.min(min[2],z);
    max[0]=Math.max(max[0],x);max[1]=Math.max(max[1],y);max[2]=Math.max(max[2],z);
    return true;
  }
  function add(x,y,z,r,g,b){
    if(!observe(x,y,z))return;
    const index=n++*3;
    xyz[index]=x;xyz[index+1]=y;xyz[index+2]=z;
    color[index]=r;color[index+1]=g;color[index+2]=b;
    return index/3;
  }
  function finish(origin){
    check(n,'La captura no tiene puntos válidos.');
    const stats=origin||frame(min,max);
    const position=new Float32Array(n*3);
    // Center after subtraction so a millimetre-scale span next to a large
    // map offset does not lose bits when the midpoint is rounded.
    for(let j=0;j<position.length;j++)position[j]=(xyz[j]-stats.min[j%3])/stats.span-stats.extent[j%3]/2;
    return {position,color:n===length?color:color.slice(0,n*3),...stats};
  }
  return {add,observe,finish,length,index:i=>Math.round(i*(count-1)/Math.max(1,length-1))};
}
export function frame(min,max){
  check(min.every((a,i)=>finite(a)&&finite(max[i])&&a<=max[i]),'Límites XYZ no válidos.');
  const span=Math.max(...max.map((x,i)=>x-min[i]));
  check(span>0,'La nube no tiene extensión.');
  return {min,center:max.map((x,i)=>(x+min[i])/2),span,extent:max.map((x,i)=>(x-min[i])/span)};
}
export function plyHeader(bytes){
  const text=new TextDecoder('latin1').decode(bytes);
  const end=text.match(/^end_header[ \t]*\r?\n/m);
  check(end&&/^ply\r?\n/.test(text),'Falta la cabecera PLY.');
  const format=text.match(/^format (\S+) 1\.0\s*$/m)?.[1];
  check(['ascii','binary_little_endian','binary_big_endian'].includes(format),'Formato PLY no compatible.');
  const fields=[];
  let count,width=0;
  for(const row of text.slice(0,end.index).split(/\r?\n/)){
    const [tag,type,key]=row.trim().split(/\s+/);
    if(tag==='element'){
      if(count!==undefined)break;
      check(type==='vertex','El primer elemento del PLY debe ser vertex.');
      count=Number(key);
    }
    if(tag==='property'&&count!==undefined){
      check(Object.hasOwn(types,type)&&fields.length<128,'Propiedad de vértice PLY no admitida.');
      const [method,size]=types[type];
      fields.push({key,method,size,offset:width});width+=size;
    }
  }
  const indices=['x','y','z','red','green','blue','intensity','f_dc_0','f_dc_1','f_dc_2'].map(k=>fields.findIndex(f=>f.key===k));
  check(indices.slice(0,3).every(i=>i>=0),'Faltan las coordenadas X, Y o Z.');
  return {format,count,fields,width,indices,start:end.index+end[0].length};
}
// Compact directional color. One RGBA8 texel encodes a signed RGB vector
// and its shared magnitude. Cap the palette at 32 MiB across all formats.
export function harmonics(count,available){
  const terms=[15,8,3].find(n=>n<=available&&n*count<=8388608);
  if(!terms)return;
  const pixels=new Uint8ClampedArray(Math.ceil(terms*count/4096)*4096*4);
  return {terms,pixels};
}
export function coefficient(pixels,i,x,y,z){
  const peak=Math.max(Math.abs(x),Math.abs(y),Math.abs(z));
  check(Number.isFinite(peak),'Color direccional incorrecto.');
  if(!peak)return;
  const f=127/peak;
  pixels[i]=128+x*f;pixels[i+1]=128+y*f;pixels[i+2]=128+z*f;
  pixels[i+3]=127.5*Math.sqrt(peak);
}

export async function ply(get,bytes,size,limit,progress,splatLimit=limit){
  const {format,count,fields,width,indices,start}=plyHeader(bytes);
  const little=format==='binary_little_endian';
  let i=0,row=0,next=0;
  const [x,y,z,r,g,b,intensity,s0,s1,s2]=indices;
  const rgb=[r,g,b].every(v=>v>=0),sh=[s0,s1,s2].every(v=>v>=0);
  const shape=['scale_0','scale_1','scale_2','opacity','rot_0','rot_1','rot_2','rot_3'].map(key=>fields.findIndex(f=>f.key===key));
  const complete=sh&&shape.every(i=>i>=0);
  const out=samples(count,complete?splatLimit:limit);
  const gaussian=complete?new Float32Array(out.length*8):null;
  if(gaussian)indices.push(...shape);
  const ac=gaussian?fields.filter(f=>/^f_rest_\d+$/.test(f.key)).length/3:0;
  const palette=[3,8,15,24].includes(ac)?harmonics(out.length,ac):null;
  const coeffs=[];
  if(palette)for(let j=0;j<palette.terms;j++)for(let channel=0;channel<3;channel++){
    const idx=fields.findIndex(f=>f.key==='f_rest_'+(channel*ac+j));
    check(idx>=0,'Faltan coeficientes de color del PLY.');
    indices.push(idx);coeffs.push(idx);
  }
  const boost=rgb&&fields[r].size===2?1/257:1;
  const tint=v=>Math.max(0,Math.min(255,Math.round(255*(.5+v*.28209479))));
  // A PLY header has no survey bounds. Include skipped positions when
  // computing the frame so mobile decimation cannot shift a saved doorway.
  const axes=[x,y,z],vals=[];
  function vertex(){
    const l=intensity>=0?Math.min(255,vals[intensity]):205;
    const k=boost*(rgb&&fields[r].method.startsWith('getFloat')&&Math.max(vals[r],vals[g],vals[b])<=1?255:1);
    if(gaussian)check([s0,s1,s2].every(j=>Number.isFinite(vals[j])),'Color 3DGS incorrecto.');
    const index=out.add(vals[x],vals[y],vals[z],
      rgb?vals[r]*k:sh?tint(vals[s0]):l,rgb?vals[g]*k:sh?tint(vals[s1]):l,rgb?vals[b]*k:sh?tint(vals[s2]):l);
    if(gaussian&&index!==undefined){
      for(let j=0;j<8;j++){
        const value=vals[shape[j]];
        check(Number.isFinite(value),'Valores 3DGS no válidos.');
        gaussian[index*8+j]=j<3?Math.exp(value):j===3?1/(1+Math.exp(-value)):value;
      }
      if(palette)for(let j=0;j<palette.terms;j++){
        const k=3*j;
        coefficient(palette.pixels,4*(index*palette.terms+j),vals[coeffs[k]],vals[coeffs[k+1]],vals[coeffs[k+2]]);
      }
    }
    next=out.index(++i);
  }
  if(format==='ascii'){
    let rest='';
    const decoder=new TextDecoder();
    for(let offset=start;offset<size&&i<out.length;offset+=blockSize){
      const stop=Math.min(size,offset+blockSize);
      const text=rest+decoder.decode(await get(offset,stop))+(stop===size?'\n':'');
      let p=0,q;
      while((q=text.indexOf('\n',p))>=0&&i<out.length){
        const parts=text.slice(p,q).trim().split(/\s+/);
        check(parts.length>=fields.length);
        if(row++===next){
          for(const v of indices)if(v>=0)vals[v]=Number(parts[v]);
          vertex();
        }else out.observe(Number(parts[x]),Number(parts[y]),Number(parts[z]));
        p=q+1;
      }
      rest=i<out.length?text.slice(p):'';check(rest.length<65536);
      progress(i/out.length);
    }
  }else{
    check(start+count*width<=size);
    const rows=Math.floor(blockSize/width);
    for(let a=0;a<count;a+=rows){
      const end=Math.min(count,a+rows);
      const dv=view(await get(start+a*width,start+end*width));
      for(let r=a;r<end;r++){
        const keep=r===next;
        for(const v of keep?indices:axes)if(v>=0){
          const f=fields[v];vals[v]=dv[f.method]((r-a)*width+f.offset,little);
        }
        if(keep)vertex();else out.observe(vals[x],vals[y],vals[z]);
      }
      progress(i/out.length);
    }
  }
  check(i===out.length);
  const data=out.finish();
  if(gaussian){
    data.gaussian=gaussian.subarray(0,data.position.length/3*8);
    data.palette=palette;
    data.dcOnly=ac>0&&!palette;
  }
  return {count,...data};
}

export function lasHeader(bytes){
  check(bytes.length>=227&&String.fromCharCode(...bytes.subarray(0,4))==='LASF','Se esperaba una captura LAS o LAZ.');
  const d=view(bytes),word=d.getUint8(104),format=word&63,length=d.getUint16(105,true),start=d.getUint32(96,true);
  const get3=offset=>[0,8,16].map(i=>d.getFloat64(offset+i,true));
  const count=d.getUint32(107,true)||(d.byteLength>=375&&Number(d.getBigUint64(247,true)));
  const minimum=[20,28,26,34,57,63,30,36,38,59,67][format];
  check(minimum&&length>=minimum&&length<=4096&&start>=227&&Number.isSafeInteger(count)&&count>0);
  const scale=get3(131),offset=get3(155);
  check(scale.every(n=>finite(n)&&n>0)&&offset.every(finite));
  // LAS stores max and min interleaved. Keep the same registration for
  // different point budgets, including the companion mesh and saved poses.
  const max=[179,195,211].map(p=>d.getFloat64(p,true));
  const min=[187,203,219].map(p=>d.getFloat64(p,true));
  const valid=min.every((v,i)=>finite(v)&&finite(max[i])&&v<=max[i])&&min.some((v,i)=>v<max[i]);
  return {count,format,length,start,scale,offset,origin:valid?frame(min,max):undefined,compressed:!!(word&128),
    copc:d.byteLength>=383&&String.fromCharCode(...bytes.subarray(377,381))==='copc'};
}
export function lasSampler(header,count,limit){
  const {scale:s,offset:o,format}=header;
  const out=samples(count,limit);
  const rgb=({2:20,3:28,5:28,7:30,8:30,10:30})[format];
  function point(d,p){
    let r,g,b;
    if(rgb){
      r=d.getUint16(p+rgb,true);g=d.getUint16(p+rgb+2,true);b=d.getUint16(p+rgb+4,true);
      if(Math.max(r,g,b)>255){r>>=8;g>>=8;b>>=8;}
    }else{
      const intensity=d.getUint16(p+12,true);
      r=g=b=intensity?Math.min(255,40+Math.sqrt(intensity)*2):196;
    }
    out.add(d.getInt32(p,true)*s[0]+o[0],d.getInt32(p+4,true)*s[1]+o[1],
      d.getInt32(p+8,true)*s[2]+o[2],r,g,b);
  }
  return {...out,point};
}
export async function las(get,header,size,limit,progress){
  const {count,length,start}=header;
  check(start+count*length<=size);
  const out=lasSampler(header,count,limit);
  let i=0;
  for(let r=0,n=Math.floor(blockSize/length);r<count;r+=n){
    const end=Math.min(count,r+n);
    const d=view(await get(start+r*length,start+end*length));
    while(i<out.length&&out.index(i)<end)out.point(d,(out.index(i++)-r)*length);
    progress(i/out.length);
  }
  return {count,...out.finish(header.origin)};
}
