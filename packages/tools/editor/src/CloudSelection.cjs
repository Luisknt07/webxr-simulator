'use strict';
const {full,volumeFilter}=require('../../../project-model/shared/point-cloud.cjs');
const {plyHeader,openSource}=require('../../../render-three/workers/PointCloudReader.mjs');
const clamp=x=>Math.max(0,Math.min(1,x));
const fraction=(v,span)=>clamp(v/Math.max(span,1e-7)+.5);
const inside=(b,x,y,z)=>x>=b[0]&&y>=b[1]&&z>=b[2]&&x<=b[3]&&y<=b[4]&&z<=b[5];
function visible({clip,cuts},x,y,z){
  if(!inside(clip,x,y,z))return false;
  for(const box of cuts)if(inside(box,x,y,z))return false;
  return true;
}
const equal=(a,b)=>a.every((v,i)=>v===b[i]);
const contains=(box,b)=>inside(box,...b)&&inside(box,...b.slice(3));
const copy=({clip,cuts,barriers})=>({clip:clip.slice(),cuts:cuts.map(b=>b.slice()),barriers:barriers.map(b=>b.slice())});

// Freeze a bounded, evenly spaced inspection sample. Use all resident buffers,
// including hidden points, so restoring a cut doesn't depend on camera pose.
function sample({tiles,meta,mobile},limit=mobile?90000:240000){
  const buffers=[];
  let total=0;
  for(const {mesh} of tiles.values()){
    const a=mesh?.geometry.attributes;
    if(!a?.position?.count)continue;
    buffers.push(a);total+=a.position.count;
  }
  if(!total)throw Error('Espera a que se carguen los puntos de la captura.');
  const count=Math.min(total,limit),xyz=new Float32Array(count*3),rgb=new Uint8Array(count*3);
  let start=0,n=0;
  for(const {position,tint} of buffers){
    const end=start+position.count;
    while(n<count){
      const id=Math.floor((n+.5)*total/count);
      if(id>=end)break;
      for(let i=0;i<3;i++){
        const j=(id-start)*3+i;
        xyz[n*3+i]=fraction(position.array[j],meta.extent[i]);
        rgb[n*3+i]=tint?.array[j]??200;
      }
      n++;
    }
    start=end;
  }
  return {count,xyz,rgb,extent:meta.extent,span:meta.span};
}

function mask({xyz,count},state){
  const flags=new Uint8Array(count);
  let remaining=0;
  for(let i=0,j=0;i<count;i++,j+=3){
    if(visible(state,xyz[j],xyz[j+1],xyz[j+2])){flags[i]=1;remaining++;}
  }
  return {flags,remaining};
}
function selected({xyz,count},flags,box){
  let n=0;
  for(let i=0,j=0;i<count;i++,j+=3)if(flags[i]&&inside(box,xyz[j],xyz[j+1],xyz[j+2]))n++;
  return n;
}

// One undo step per committed operation, including batch cleanup. Never put
// resident points, media, survey data or temporary handles in the project.
function history(config,points){
  const entries=[copy(config)];
  let cursor=0,coverage=mask(points,entries[0]);
  function change(type,box){
    const draft=copy(entries[cursor]);
    if(type==='clip')draft.clip=box.slice();
    else if(type==='reset')draft.clip=full.slice();
    else if(type==='restore')draft.cuts.splice(box,1);
    else if(type==='remove')draft.barriers.splice(box,1);
    else if(type==='barrier'){
      if(!config.collisions)throw Error('Activa primero las colisiones al caminar.');
      if(equal(box,full))throw Error('Delimita el obstáculo antes de crear una barrera.');
      if(draft.barriers.some(b=>equal(b,box)))throw Error('Esta barrera ya existe.');
      if(draft.barriers.length>=32)throw Error('Se admiten hasta 32 barreras.');
      draft.barriers.push(box.slice());
    }else if(type==='hide'||type==='clean'){
      for(const b of type==='hide'?[box]:box){
        if(draft.cuts.some(c=>contains(c,b)))throw Error('Esa zona ya está oculta.');
        draft.cuts=draft.cuts.filter(c=>!contains(b,c));
        draft.cuts.push(b.slice());
      }
      if(draft.cuts.length>8)throw Error('Se admiten hasta ocho zonas ocultas.');
    }else throw Error('Operación desconocida.');
    if(JSON.stringify(draft)===JSON.stringify(entries[cursor]))return false;
    const next=mask(points,draft);
    if(['hide','clip','clean'].includes(type)&&!next.remaining)
      throw Error('El cambio dejaría la muestra vacía. Ajusta los límites o recupera una zona.');
    if(type==='hide'&&next.remaining===coverage.remaining)
      throw Error('No hay puntos visibles en la selección.');
    entries.splice(++cursor,Infinity,draft);
    if(entries.length>51){entries.shift();cursor--;}
    coverage=next;return true;
  }
  return {change,get current(){return entries[cursor];},get coverage(){return coverage;},
    get back(){return cursor>0;},get forward(){return cursor<entries.length-1;},
    step(delta){
      if(!entries[cursor+delta])return;
      cursor+=delta;coverage=mask(points,entries[cursor]);
    }};
}

// Find small 26-connected islands in cubic cells. An empty border avoids
// wrap-around between rows. Only suggest boxes containing the island alone.
// The sample is NOT evidence that a feature is noise. The user must review it.
function islands(points,{flags,remaining},resolution=72){
  const {xyz,extent,count}=points;
  const cells=extent.map(v=>v*resolution),side=resolution+2,stride=side*side;
  const grid=new Uint32Array(side*stride),queue=new Uint32Array(count);
  const cell=(p,k)=>1+Math.min(Math.max(0,Math.ceil(cells[k])-1),Math.floor(p*cells[k]));
  for(let i=0,j=0;i<count;i++,j+=3){
    if(flags[i])grid[cell(xyz[j],0)+cell(xyz[j+1],1)*side+cell(xyz[j+2],2)*stride]++;
  }
  const offsets=[];
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
    if(i||j||k)offsets.push(i+side*j+stride*k);
  }
  const candidates=[],limit=Math.max(2,Math.min(256,Math.floor(remaining*.002)));
  let largest=0;
  for(let id=0;id<grid.length;id++){
    if(!grid[id])continue;
    let size=grid[id],end=1,x0=side,y0=side,z0=side,x1=0,y1=0,z1=0;
    queue[0]=id;grid[id]=0;
    for(let q=0;q<end;q++){
      const index=queue[q],x=index%side,y=Math.floor(index/side)%side,z=Math.floor(index/stride);
      x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z);
      x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z);
      for(const offset of offsets){
        const key=index+offset;
        if(!grid[key])continue;
        size+=grid[key];grid[key]=0;queue[end++]=key;
      }
    }
    largest=Math.max(largest,size);
    if(size>limit||candidates.length===20&&size<=candidates.at(-1).size)continue;
    const box=[x0-1,y0-1,z0-1,x1,y1,z1].map((n,k)=>cells[k%3]?clamp(n/cells[k%3]):k<3?0:1);
    candidates.push({box,size});candidates.sort((a,b)=>b.size-a.size);
    if(candidates.length>20)candidates.pop();
  }
  if(largest<Math.max(5,remaining*.05))return [];
  return candidates.filter(({box,size})=>selected(points,flags,box)===size).slice(0,8);
}

// Unit-length rows in the original capture axes. The top view looks down
// from +up; the profile is viewed from +X. Orthographic drags change two
// coordinates only. The orbit view is for checking the resulting depth.
function projection(mode,up,extent,yaw=.57,pitch=.42){
  const row=(x,y,z)=>up==='z'?[x,-z,y]:[x,y,z];
  const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch);
  const [u,v,w]=mode==='top'?[row(1,0,0),row(0,0,-1),row(0,1,0)]:
    mode==='front'?[row(1,0,0),row(0,1,0),row(0,0,1)]:
    mode==='side'?[row(0,0,-1),row(0,1,0),row(1,0,0)]:
    [row(a,0,-b),row(-b*d,c,-a*d),row(b*c,d,a*c)];
  const orbit=mode==='orbit',floor=.001;
  const scale=r=>r.map((v,i)=>v*Math.max(extent[i],floor));
  const span=r=>orbit?Math.hypot(...extent):Math.max(...scale(r).map(Math.abs));
  const width=span(u)*1100+48,height=span(v)*1100+48;
  const axes=orbit?[]:[u,v].map(r=>r.findIndex(x=>x!==0));
  const [hx,hy,hz]=scale(u).map(x=>x*1100),[vx,vy,vz]=scale(v).map(x=>-x*1100);
  const depth=scale(w);
  const project=([x,y,z])=>[width/2+(x-.5)*hx+(y-.5)*hy+(z-.5)*hz,
    height/2+(x-.5)*vx+(y-.5)*vy+(z-.5)*vz];
  const rect=(box,from,to)=>{
    if(orbit)return box;
    const next=box.slice();
    for(const [i,k] of axes.entries()){
      const size=i?height:width,dir=i?-v[k]:u[k];
      const value=p=>clamp(.5+dir*(p[i]-size/2)/(size-48));
      const low=value(from),high=value(to);
      // A gesture wholly inside the letterbox must not select a strip.
      if(Math.abs(low-high)<=1e-6)return box;
      next[k]=Math.min(low,high);next[k+3]=Math.max(low,high);
    }
    return next;
  };
  return {width,height,project,axes,rect,h:[hx,hy,hz],v:[vx,vy,vz],depth};
}

// Copy surviving binary vertex records verbatim, independent of the display
// budget. Dropping vertices from a mesh would invalidate its face indices.
async function filteredPLY(source,meta,state,signal,progress=()=>{},byteLimit=Infinity){
  signal.throwIfAborted();
  const {get,size}=await openSource({...source,signal});
  if(meta.bytes!==undefined&&size!==meta.bytes)throw Error('El archivo cambió. Abre de nuevo el recorrido.');
  const bytes=await get(0,65536);
  const {start,format,count,fields,indices,width}=plyHeader(bytes);
  const header=new TextDecoder('latin1').decode(bytes.subarray(0,start));
  const elements=header.match(/^[ \t]*element[^\r\n]*/gm)||[];
  if(format==='ascii'||elements.length!==1||count!==meta.count||start+count*width!==size)
    throw Error('La copia requiere un PLY binario de puntos sin caras, como el del escáner.');
  const line=/^[ \t]*element[ \t]+vertex[ \t]+(\d+)[ \t]*\r?$/m.exec(header);
  if(!line)throw Error('No se pudo actualizar el número de vértices del PLY.');
  const offset=line.index+line[0].indexOf(line[1]);
  const little=format==='binary_little_endian',parts=[],rows=Math.max(1,Math.floor(1048576/width));
  const {extent,span,min}=meta;
  const select=state.volume&&volumeFilter(state.volume);
  const axes=indices.slice(0,3).map(i=>fields[i]);
  let kept=0;
  for(let i=0;i<count;i+=rows){
    signal.throwIfAborted();
    const end=Math.min(count,i+rows);
    const block=await get(start+i*width,start+end*width);
    const dv=new DataView(block.buffer,block.byteOffset,block.byteLength);
    const coordinate=(p,k)=>{
      const f=axes[k],raw=dv[f.method](p+f.offset,little);
      if(!Number.isFinite(raw)||Math.abs(raw)>=1e13)return NaN;
      return Math.fround((raw-min[k])/span-extent[k]/2);
    };
    let used=0;
    for(let p=0;p<block.length;p+=width){
      const x=coordinate(p,0),y=coordinate(p,1),z=coordinate(p,2);
      if(select&&!select(x,y,z))continue;
      if(!visible(state,Math.fround(fraction(x,extent[0])),Math.fround(fraction(y,extent[1])),Math.fround(fraction(z,extent[2]))))continue;
      if(used!==p)block.copyWithin(used,p,p+width);
      kept++;used+=width;
    }
    if(kept*width>byteLimit)throw Error('Selección muy grande para crear una malla. Reduce la caja.');
    if(used)parts.push(new Blob([block.subarray(0,used)]));
    progress(end/count);
  }
  signal.throwIfAborted();
  if(!kept)throw Error('La copia no tendría puntos.');
  return new Blob([bytes.subarray(0,offset),String(kept),bytes.subarray(offset+line[1].length,start),...parts],
    {type:'application/octet-stream'});
}

module.exports={inside,equal,sample,mask,selected,history,islands,projection,filteredPLY};
