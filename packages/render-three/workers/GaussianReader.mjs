import {frame,harmonics,coefficient} from './PointCloudReader.mjs';

// SOG v2/v3. Entries are addressed by name in memory, never extracted to disk.
// Bound the archive and the actual WebP dimensions before asking a codec for memory.
const requireData=(ok,detail='Captura SOG incompleta o dañada.')=>{if(!ok)throw Error(detail);};
const MiB=1048576;
const view=bytes=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
export function archive(bytes){
  const d=view(bytes),files=new Map();
  const end=bytes.length-22;
  requireData(end>=0&&d.getUint32(end,true)===0x06054b50&&d.getUint16(end+20,true)===0);
  const total=d.getUint16(end+10,true);
  let cursor=d.getUint32(end+16,true),used=0;
  requireData(total>0&&total<=32&&cursor+d.getUint32(end+12,true)===end);
  for(let i=0;i<total;i++){
    requireData(cursor+46<=end&&d.getUint32(cursor,true)===0x02014b50);
    const word=n=>d.getUint16(cursor+n,true),size=n=>d.getUint32(cursor+n,true);
    const offset=size(42),length=size(20),raw=size(24),method=word(10);
    requireData(offset+30<cursor&&d.getUint32(offset,true)===0x04034b50&&!(word(8)&1));
    const start=offset+30+d.getUint16(offset+26,true)+d.getUint16(offset+28,true);
    const name=new TextDecoder().decode(bytes.subarray(cursor+46,cursor+46+word(28)));
    used+=raw;
    requireData(!files.has(name)&&name.length<=256&&start+length<=cursor&&used<=128*MiB);
    requireData(method===0?length===raw:method===8,'Guarda el SOG con ZIP sin compresión o Deflate.');
    files.set(name,async(limit)=>{
      requireData(raw<=limit);
      const data=bytes.subarray(start,start+length);
      if(!method)return data;
      const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const reader=stream.getReader(),out=new Uint8Array(raw);
      let n=0;
      try{
        while(true){
          const {value,done}=await reader.read();
          if(done)break;
          requireData(n+value.length<=raw);out.set(value,n);n+=value.length;
        }
      }finally{await reader.cancel();}
      requireData(n===raw);
      return out;
    });
    cursor+=46+word(28)+word(30)+word(32);
  }
  requireData(cursor===end);
  return (name,limit=24*MiB)=>{
    requireData(files.has(name));
    return files.get(name)(limit);
  };
}

export function dimensions(bytes){
  const d=view(bytes);
  requireData(bytes.length>=25&&d.getUint32(0)===0x52494646&&d.getUint32(8)===0x57454250&&
    d.getUint32(12)===0x5650384c&&bytes[20]===47,'El SOG requiere mapas WebP sin pérdida (VP8L).');
  const bits=d.getUint32(21,true);
  const width=(bits&16383)+1,height=((bits>>>14)&16383)+1;
  requireData(width*height<=4194304&&width<=4096&&height<=4096,'Mapa SOG demasiado grande. Divide la escena por zonas.');
  return {width,height};
}

// A 2D canvas premultiplies alpha, corrupting the rotation tag and low-opacity
// color indices. Read unmodified RGBA from a temporary worker GL attachment.
function decoder(){
  const gl=typeof OffscreenCanvas!=='undefined'&&new OffscreenCanvas(1,1).getContext('webgl2');
  requireData(gl,'Activa WebGL 2 y actualiza el navegador para abrir archivos SOG.');
  const texture=gl.createTexture(),fbo=gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);
  return {
    async read(bytes,w,h){
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/webp'}),{premultiplyAlpha:'none',colorSpaceConversion:'none'});
      try{
        requireData(bitmap.width===w&&bitmap.height===h);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
        requireData(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE);
        const rgba=new Uint8Array(w*h*4);
        gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
        requireData(gl.getError()===gl.NO_ERROR);
        return rgba;
      }finally{bitmap.close();}
    },
    close(){gl.deleteTexture(texture);gl.deleteFramebuffer(fbo);gl.getExtension('WEBGL_lose_context')?.loseContext();}
  };
}

export function orientation(version,bytes,i,q){
  if(version===3){
    const x=(bytes[i]-128)/127,y=(bytes[i+1]-128)/127,z=(bytes[i+2]-128)/127;
    const len=Math.sqrt(x*x+y*y+z*z),angle=len*Math.PI*.5,k=len?Math.sin(angle)/len:0;
    q[0]=Math.cos(angle);q[1]=x*k;q[2]=y*k;q[3]=z*k;
  }else{
    const omit=bytes[i+3]-252;
    requireData(omit>=0&&omit<=3,'Rotación SOG no válida.');
    let sum=0;
    for(let j=0;j<4;j++)if(j!==omit){
      const v=(bytes[i++]/255-.5)*Math.SQRT2;
      q[j]=v;sum+=v*v;
    }
    q[omit]=Math.sqrt(Math.max(0,1-sum));
  }
}
const unlog=n=>Math.sign(n)*Math.expm1(Math.abs(n));
const numbers=(v,n,bound)=>Array.isArray(v)&&v.length===n&&v.every(k=>Number.isFinite(k)&&Math.abs(k)<=bound);
export async function sog(bytes,limit,progress=()=>{},createDecoder=decoder){
  const file=archive(bytes);
  const m=JSON.parse(new TextDecoder().decode(await file('meta.json',256*1024)));
  const {version,count,means,scales,sh0,quats}=m;
  requireData([2,3].includes(version)&&(!m.model||m.model==='antialiased'),'Exporta un SOG 3D de versión 2 o 3.');
  requireData(Number.isInteger(count)&&count>0&&count<=4000000,'Divide el SOG en zonas de hasta 4 millones de gaussianas.');
  requireData(numbers(means?.mins,3,29)&&numbers(means?.maxs,3,29)&&numbers(scales?.codebook,256,50)&&numbers(sh0?.codebook,256,1024));
  const signs=[-1,-1,1]; // SOG to +Y up, half turn around Z.
  const lo=means.mins.map(unlog),hi=means.maxs.map(unlog);
  const stats=frame([-hi[0],-hi[1],lo[2]],[-lo[0],-lo[1],hi[2]]);
  const codec=createDecoder(),maps=[];
  let palette,labels;
  try{
    let shape;
    for(const name of [means.files?.[0],means.files?.[1],quats?.files?.[0],scales.files?.[0],sh0.files?.[0]]){
      const block=await file(name),{width,height}=dimensions(block);
      shape||={width,height};
      requireData(width===shape.width&&height===shape.height&&width*height>=count);
      maps.push(await codec.read(block,width,height));
      progress(.1+maps.length*.14);
    }
    if(m.shN){
      const sh=m.shN,channels=[0,3,8,15,24][sh.bands];
      requireData(Number.isInteger(sh.count)&&sh.count>0&&sh.count<=16777216&&channels&&numbers(sh.codebook,256,1024));
      palette=harmonics(sh.count,channels);
      if(palette){
        const bytes=await file(sh.files[0]),{width,height}=dimensions(bytes);
        requireData(width===64*channels&&width*height>=sh.count*channels);
        const colors=await codec.read(bytes,width,height);
        const indexBytes=await file(sh.files[1]),dim=dimensions(indexBytes);
        requireData(dim.width===shape.width&&dim.height===shape.height);
        labels=await codec.read(indexBytes,dim.width,dim.height);
        for(let i=0;i<sh.count;i++)for(let k=0;k<palette.terms;k++){
          const j=4*(i*channels+k);
          coefficient(palette.pixels,4*(i*palette.terms+k),sh.codebook[colors[j]],sh.codebook[colors[j+1]],sh.codebook[colors[j+2]]);
        }
      }
    }
  }finally{codec.close();}
  const [lower,upper,rot,sizes,dc]=maps,total=Math.min(count,limit);
  const position=new Float32Array(total*3),color=new Uint8ClampedArray(total*3),gaussian=new Float32Array(total*8);
  const indices=palette?new Uint32Array(total):null;
  const q=[0,0,0,0],step=means.maxs.map((x,i)=>(x-means.mins[i])/65535);
  for(let i=0;i<total;i++){
    const k=4*Math.floor(i*count/total),a=i*8;
    for(let j=0;j<3;j++){
      const n=means.mins[j]+(upper[k+j]*256+lower[k+j])*step[j];
      position[i*3+j]=(unlog(n)*signs[j]-stats.center[j])/stats.span;
      color[i*3+j]=255*(.5+.28209479177387814*sh0.codebook[dc[k+j]]);
      gaussian[a+j]=Math.exp(scales.codebook[sizes[k+j]]);
    }
    gaussian[a+3]=version===3?(dc[k+3]/204)**2:dc[k+3]/255;
    if(indices){
      indices[i]=labels[k]+256*labels[k+1]+(version===3?65536*labels[k+2]:0);
      requireData(indices[i]<m.shN.count,'Etiqueta de color SOG fuera del catálogo.');
    }
    orientation(version,rot,k,q);
    // Rz(pi) * q, in wxyz order. Keep scale in source units until packing.
    gaussian[a+4]=-q[3];gaussian[a+5]=-q[2];gaussian[a+6]=q[1];gaussian[a+7]=q[0];
  }
  return {...stats,count,position,color:new Uint8Array(color.buffer),gaussian,indices,palette,antialias:m.model==='antialiased',dcOnly:!!m.shN&&!palette};
}

// Pack centers, opacity, six independent terms of R diag(s²) Rᵀ and 24-bit
// color. Only one sorted index per instance crosses the bus when looking around.
export function packGaussians({position,color,gaussian,span,indices,palette}){
  const n=position.length/3;
  const atlas=new Float32Array(Math.ceil(n/512)*512*12);
  const contacts=new Float32Array(position.length);
  const radius=new Float32Array(n);
  let cursor=0;
  for(let i=0;i<n;i++){
    const k=i*8,j=i*3,t=i*12;
    const a=gaussian[k]/span,b=gaussian[k+1]/span,c=gaussian[k+2]/span,alpha=gaussian[k+3];
    const w=gaussian[k+4],x=gaussian[k+5],y=gaussian[k+6],z=gaussian[k+7];
    const norm=w*w+x*x+y*y+z*z;
    requireData(norm>1e-18&&Number.isFinite(norm)&&Math.min(a,b,c)>=0&&Math.max(a,b,c)<1e6&&Number.isFinite(alpha),'Escala o rotación 3DGS inválida.');
    const k2=2/norm;
    const xx=a*(1-k2*(y*y+z*z)),yx=a*k2*(x*y+w*z),zx=a*k2*(x*z-w*y);
    const xy=b*k2*(x*y-w*z),yy=b*(1-k2*(x*x+z*z)),zy=b*k2*(y*z+w*x);
    const xz=c*k2*(x*z+w*y),yz=c*k2*(y*z-w*x),zz=c*(1-k2*(x*x+y*y));
    radius[i]=3.34*Math.max(a,b,c);
    atlas[t]=position[j];atlas[t+1]=position[j+1];atlas[t+2]=position[j+2];atlas[t+3]=alpha;
    atlas[t+4]=xx*xx+xy*xy+xz*xz;atlas[t+5]=xx*yx+xy*yy+xz*yz;atlas[t+6]=xx*zx+xy*zy+xz*zz;
    atlas[t+7]=yx*yx+yy*yy+yz*yz;atlas[t+8]=yx*zx+yy*zy+yz*zz;atlas[t+9]=zx*zx+zy*zy+zz*zz;
    atlas[t+10]=color[j]+256*color[j+1]+65536*color[j+2];
    if(palette)atlas[t+11]=indices?indices[i]:i;
    // Weak, translucent observations are not evidence of a solid obstacle.
    if(alpha>=.32){
      contacts[cursor++]=position[j];contacts[cursor++]=position[j+1];contacts[cursor++]=position[j+2];
    }
  }
  return {atlas,radius,palette,contacts:contacts.slice(0,cursor)};
}

// Translation cancels out of the order. Stable counting sort, far to near,
// using the current view axis in the same normalized frame as the positions.
export function depthSorter(position,radius){
  const n=position.length/3,bins=new Uint32Array(65536),keys=new Uint16Array(n);
  return ([x,y,z],buffer,view,mask)=>{
    const indices=new Float32Array(buffer?.byteLength===4*n?buffer:new ArrayBuffer(n*4));
    const scale=65533/Math.max(1e-10,Math.abs(x)+Math.abs(y)+Math.abs(z));
    // Bound the projected ellipse with a sphere. Widen the cone to include
    // the next frame and the edges of the viewport during normal head motion.
    const [cx,cy,cz,tan,pad]=view||[];
    const factor=Math.hypot(1,tan||0);
    let drawn=0;
    bins.fill(0);
    for(let i=0,k=0;i<n;i++,k+=3){
      if(mask&&!mask[i]){keys[i]=65535;continue;}
      const d=x*position[k]+y*position[k+1]+z*position[k+2];
      if(view&&radius){
        const u=position[k]-cx,v=position[k+1]-cy,w=position[k+2]-cz;
        const forward=-x*u-y*v-z*w;
        const reach=forward*tan+(pad+radius[i])*factor;
        if(reach<0||u*u+v*v+w*w-forward*forward>reach*reach){keys[i]=65535;continue;}
      }
      keys[i]=Math.max(0,Math.min(65534,32767+Math.round(scale*d)));
      bins[keys[i]]++;drawn++;
    }
    for(let i=0,start=0;i<bins.length;i++){
      const count=bins[i];bins[i]=start;start+=count;
    }
    for(let i=0;i<n;i++)if(keys[i]!==65535)indices[bins[keys[i]]++]=i;
    return indices.subarray(0,drawn);
  };
}

// A single candidate set for both eyes. Score the projected footprint before
// sorting. A deterministic tie break spreads equally sized samples across
// the source, including spatially ordered SOG files. Last-frame ownership
// provides a small deadband around the visibility budget.
export function fieldSorter(position,radius){
  const n=radius.length,sort=depthSorter(position,radius);
  let ranks,kept;
  const counts=new Uint32Array(256);
  return ({axis,second,view,buffer,otherBuffer,limit=n,eye})=>{
    let mask;
    if(limit<n&&eye){
      ranks??=new Uint8Array(n);
      kept??=new Uint8Array(n);
      const [cx,cy,cz]=eye,cone=view?.[3],guard=view?Math.hypot(1,cone):0;
      counts.fill(0);
      for(let i=0,k=0;i<n;i++,k+=3){
        const u=position[k]-cx,v=position[k+1]-cy,w=position[k+2]-cz;
        const z=-(u*axis[0]+v*axis[1]+w*axis[2]);
        if(view){
          const span=z*cone+(view[4]+radius[i])*guard;
          if(span<0||u*u+v*v+w*w-z*z>span*span){ranks[i]=0;continue;}
        }
        const hash=(Math.imul(i,0x9e3779b1)>>>24)/256;
        const size=radius[i]/Math.max(.0001,Math.hypot(u,v,w));
        const rank=Math.max(1,Math.min(255,Math.floor(20*Math.log2(1+size*2048)+hash*22+kept[i]*4)));
        ranks[i]=rank;counts[rank]++;
      }
      let cut=255,left=Math.max(1,limit);
      while(cut>1&&counts[cut]<=left)left-=counts[cut--];
      let carry=0;
      for(let i=0;i<n;i++){
        const score=ranks[i];
        kept[i]=score>cut||score===cut&&(carry+=left)>=counts[cut]?1:0;
        if(score===cut&&kept[i])carry-=counts[cut];
      }
      mask=kept;
    }
    const order=sort(axis,buffer,mask?null:view,mask);
    // Translation alone cannot alter a depth order. Canted displays can.
    const parallel=second&&axis.every((v,i)=>Math.abs(v-second[i])<1e-7);
    const other=second&&!parallel?sort(second,otherBuffer,null,mask):undefined;
    return {order,other};
  };
}
