// Local scan previews use only supported triangles. Each 22-byte record
// contains three positions quantized in a block's AABB and a texture UV.
// The input mesh and its evidence mask are never rewritten.
export const stride=22;
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
const MiB=1048576;

export function scanBudget(memory,coarse){
  const small=memory>0&&memory<=2,mobile=coarse||memory>0&&memory<=4;
  return {blocks:(small?3:mobile?7:16)*MiB,visible:small?62000:mobile?140000:360000,
    pixels:small?450000:mobile?800000:1350000,ms:mobile?33.3:16.7,slice:mobile?3:5};
}

export function indexSurface(mesh,slot){
  const {positions:p,triangles:t,uv,observed,transform}=mesh;
  if(!transform||mesh.visualOnly||!t?.length||!observed||observed.length*3!==p.length)return [];
  const side=clamp(Math.ceil(Math.sqrt(t.length/12288)),1,6);
  const cells=Array.from({length:side*side},()=>[]);
  const degree=new Uint8Array(observed.length);
  const {offset:o,basis:r}=transform;
  const depth=i=>(o[0]-p[3*i])*r[0][2]+(o[1]-p[3*i+1])*r[1][2]+(o[2]-p[3*i+2])*r[2][2];
  const edge=(i,j)=>(p[3*i]-p[3*j])**2+(p[3*i+1]-p[3*j+1])**2+(p[3*i+2]-p[3*j+2])**2;
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    if(!observed[a]||!observed[b]||!observed[c])continue;
    const A=depth(a),B=depth(b),C=depth(c),z=Math.min(A,B,C);
    if(!(z>0&&Math.max(A,B,C)<=1.12*z))continue;
    const span=Math.max(edge(a,b),edge(a,c),edge(b,c));
    if(!(span>0&&span<.04*z*z))continue;
    const x=(uv[2*a]+uv[2*b]+uv[2*c])/3,y=(uv[2*a+1]+uv[2*b+1]+uv[2*c+1])/3;
    if(!(x>=0&&y>=0&&x<=1&&y<=1))continue;
    degree[a]++;degree[b]++;degree[c]++;
    cells[Math.min(side-1,Math.floor(x*side))+side*Math.min(side-1,Math.floor(y*side))].push(i/3);
  }
  const blocks=[];
  for(const cell of cells)for(let first=0;first<cell.length;first+=4096){
    const count=Math.min(4096,cell.length-first);
    const ids=t.length/3<=65536?new Uint16Array(count):new Uint32Array(count);
    const low=[Infinity,Infinity,Infinity],high=[-Infinity,-Infinity,-Infinity];
    // A prefix must retain silhouettes and sample the entire zone. A fixed
    // permutation is stable when returning to the same camera at a lower LOD.
    let front=0,back=count;
    for(let j=0;j<4096;j++){
      const k=j*1597%4096;
      if(k>=count)continue;
      const id=cell[first+k];
      let rim=false;
      for(let s=id*3;s<id*3+3;s++){
        const a=t[s];
        if(degree[a]<5)rim=true;
        for(let d=0;d<3;d++){
          const x=p[3*a+d];
          low[d]=Math.min(low[d],x);high[d]=Math.max(high[d],x);
        }
      }
      ids[rim?front++:--back]=id;
    }
    const span=low.map((x,i)=>high[i]-x),center=low.map((x,i)=>x+span[i]*.5);
    blocks.push({slot,source:mesh.index,low,span,center,radius:Math.hypot(...span)*.5,ids,
      count,rim:front,bytes:count*stride,level:0,drawn:0});
  }
  return blocks;
}

export function packBlock({low,span,ids},mesh){
  const {positions:p,triangles:t,uv}=mesh;
  const out=new Uint16Array(11*ids.length);
  const factor=span.map(x=>x?65535/x:0);
  for(let j=0;j<ids.length;j++){
    let x=0,y=0;
    for(let k=0;k<3;k++){
      const id=t[3*ids[j]+k];
      x+=uv[2*id];y+=uv[2*id+1];
      for(let d=0;d<3;d++)out[11*j+3*k+d]=Math.round((p[id*3+d]-low[d])*factor[d]);
    }
    out[11*j+9]=Math.round(x*21845);out[11*j+10]=Math.round(y*21845);
  }
  return out;
}

// Conservative sphere-frustum overlap in the same frame as SceneWalk.
// Keep the next stop warm without letting it displace visible blocks.
export function visibleBlocks(blocks,pose,height,limit,next){
  const {eye,view:r,projection:f}=pose;
  const visible=[],prefetch=[];
  let requested=0;
  for(const b of blocks){
    const x=b.center[0]-eye[0],y=b.center[1]-eye[1],z=b.center[2]-eye[2];
    const d=-(r[2]*x+r[5]*y+r[8]*z),u=r[0]*x+r[3]*y+r[6]*z,v=r[1]*x+r[4]*y+r[7]*z;
    const radius=b.radius*1.1;
    if(d+radius<=0||Math.abs(u*f[0])>d+radius*Math.hypot(1,f[0])||
       Math.abs(v*f[1])>d+radius*Math.hypot(1,f[1])){
      if(next===b.source)prefetch.push(b);
      continue;
    }
    const pixels=height*f[1]*radius/Math.max(d-radius,.001*pose.scale);
    const size=pixels/Math.sqrt(b.count);
    // Separate entry and exit thresholds to avoid oscillation at a border.
    if(!b.level)b.level=size>1.5?4:size>.65?2:1;
    else if(size>1.8)b.level=4;
    else if(size<.48)b.level=1;
    else if(b.level===4&&size<1.2||b.level===1&&size>.82)b.level=2;
    b.target=Math.max(b.rim,Math.ceil(b.count*b.level/4));
    b.priority=(pose.pair?.some(s=>s.index===b.source)?2:1)*pixels/
      (1+Math.hypot(u,v)/Math.max(.001,Math.abs(d)));
    requested+=b.target;
    visible.push(b);
  }
  visible.sort((a,b)=>b.priority-a.priority||a.slot-b.slot);
  if(requested>limit){
    const factor=limit/requested;
    for(const b of visible)b.target=Math.floor(factor*b.target);
  }
  return {visible,prefetch};
}

// Only motion intervals influence the cap. Pauses and background tabs never
// count as overloaded frames. Raise the budget more slowly than lowering it.
export class MotionBudget {
  constructor(config){
    this.config=config;this.limit=config.visible;this.times=[];this.last=0;
  }
  sample(now,moving){
    const dt=now-this.last;
    if(this.last&&moving&&dt>0&&dt<250){
      this.times.push(dt);
      if(this.times.length===24){
        this.times.sort((a,b)=>a-b);
        this.p95=this.times[22];this.times.length=0;
        const {ms,visible}=this.config;
        if(this.p95>ms*1.24)this.limit=Math.max(Math.floor(visible*.35),Math.floor(this.limit*.78));
        else if(this.p95<ms*1.04)this.limit=Math.min(visible,Math.ceil(this.limit*1.1));
      }
    }else this.times.length=0;
    this.last=moving?now:0;
    return this.limit;
  }
}
