// Position buffers stay in their source axes. Index horizontal columns per
// resident tile, without duplicating XYZ or scanning all the vertices per step.
const clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const key=(x,z)=>(x+1024)*4096+z;
const inside=(b,x,y,z)=>x>=b[0]&&y>=b[1]&&z>=b[2]&&x<=b[3]&&y<=b[4]&&z<=b[5];
const gap=(a,b,c,d)=>Math.max(0,c-b,a-d);

// Measurements in metres around the optical centre. The flying camera
// should be able to pass over a desk without dragging a pair of feet.
export const walkBody={radius:.20,down:1.34,up:.11};
export const flyBody={radius:.17,down:0,up:0};
export const xrBody={radius:.26,down:1.34,up:.11};

export class CloudContacts {
  constructor(){
    this.tiles=new Map();
    this.boxes=[];
  }
  configure(meta,s){
    const scale=meta.span*s.units,vertical=s.up==='z';
    const rebuild=vertical!==this.vertical||scale!==this.scale;
    this.scale=scale;
    this.vertical=vertical;
    this.enabled=s.collisions;
    this.cell=Math.max(.36/scale,1/256);
    const raw=b=>b.map((n,i)=>(n-.5)*meta.extent[i%3]);
    this.bounds=raw(s.clip).map((v,i)=>v+(i<3?-1e-7:1e-7));
    this.cuts=s.cuts.map(raw);
    this.boxes=s.barriers.map(raw).map(b=>vertical?[b[0],b[2],-b[4],b[3],b[5],-b[1]]:b);
    if(rebuild)for(const [id,{points}] of this.tiles)this.attach(id,points);
  }
  attach(id,points){
    const heads=new Map(),next=new Int32Array(points.length/3);
    const h=this.vertical?1:2,ratio=(this.vertical?-1:1)/this.cell;
    let left=Infinity,right=-Infinity,near=Infinity,far=-Infinity;
    for(let i=0,j=0;i<points.length;i+=3,j++){
      const x=Math.floor(points[i]/this.cell),z=Math.floor(points[i+h]*ratio);
      left=Math.min(left,x);right=Math.max(right,x);near=Math.min(near,z);far=Math.max(far,z);
      const k=key(x,z);
      next[j]=heads.get(k)||0;heads.set(k,j+1);
    }
    this.tiles.set(id,{heads,next,points,left,right,near,far});
  }
  // Query a thin beam against resident samples, using the same index and
  // clipping as navigation. Inputs are a metric origin and a unit direction.
  // A missing return is a gap in coverage, never a synthetic hit at max range.
  firstEcho(origin,dir,range=70,beam=.14){
    const cell=this.cell*this.scale;
    const stride=.5*cell/Math.max(.001,Math.hypot(dir.x,dir.z));
    const x=origin.x,z=origin.z,y=origin.y;
    let first=Infinity;
    for(const {heads,next,points,left,right,near,far} of this.tiles.values()){
      let a=Infinity,b=Infinity;
      for(let t=0;t<=Math.min(range,first)+stride;t+=stride){
        const u=Math.floor((x+dir.x*t)/cell),v=Math.floor((z+dir.z*t)/cell);
        if((u===a&&v===b)||u<left-1||u>right+1||v<near-1||v>far+1)continue;
        for(let i=u-1;i<=u+1;i++)for(let j=v-1;j<=v+1;j++){
          if(Math.abs(i-a)<=1&&Math.abs(j-b)<=1)continue;
          for(let k=heads.get(key(i,j));k;k=next[k-1]){
            const offset=(k-1)*3,px=points[offset],py=points[offset+1],pz=points[offset+2];
            const dx=px*this.scale-x,dy=(this.vertical?pz:py)*this.scale-y,dz=(this.vertical?-py:pz)*this.scale-z;
            const d=dx*dir.x+dy*dir.y+dz*dir.z;
            if(d<=.16||d>range||d>=first||dx*dx+dy*dy+dz*dz-d*d>beam*beam)continue;
            if(!inside(this.bounds,px,py,pz)||this.cuts.some(box=>inside(box,px,py,pz)))continue;
            first=d;
          }
        }
        a=u;b=v;
      }
    }
    return Number.isFinite(first)?first:null;
  }
  // Block only *deeper* penetration,
  // allowing the visitor to leave a newly refined wall or an embedded bookmark.
  blocks(old,x,y,z,body=xrBody){
    const r=body.radius/this.scale,r2=r*r,lo=body.down/this.scale,hi=body.up/this.scale;
    const side=Math.abs(y-old.y)*this.scale<1e-6;
    const distance=(a,b,c,px,py,pz)=> (a-px)**2+(c-pz)**2+gap(b-lo,b-hi,py,py)**2;
    for(const box of this.boxes){
      const d=(a,b,c)=>gap(a,a,box[0],box[3])**2+gap(b-lo,b-hi,box[1],box[4])**2+gap(c,c,box[2],box[5])**2;
      const v=d(x,y,z);
      if(v<r2&&v<d(old.x,old.y,old.z))return true;
    }
    const l=Math.floor((x-r)/this.cell),u=Math.floor((x+r)/this.cell);
    const n=Math.floor((z-r)/this.cell),f=Math.floor((z+r)/this.cell);
    for(const {heads,next,points,left,right,near,far} of this.tiles.values()){
      if(l>right||u<left||n>far||f<near)continue;
      for(let a=l;a<=u;a++)for(let b=n;b<=f;b++){
        for(let k=heads.get(key(a,b));k;k=next[k-1]){
          const i=(k-1)*3,px=points[i],py=points[i+1],pz=points[i+2];
          const height=this.vertical?pz:py,depth=this.vertical?-py:pz;
          if(side&&height<y-(body.down?1.45:body.radius)/this.scale)continue;
          const d=distance(x,y,z,px,height,depth);
          if(d>=r2||d>=distance(old.x,old.y,old.z,px,height,depth))continue;
          if(!inside(this.bounds,px,py,pz)||this.cuts.some(v=>inside(v,px,py,pz)))continue;
          return true;
        }
      }
    }
    return false;
  }
  // A point-to-point transfer must stop on the first obstruction. Sliding
  // separately on X and Z could silently move it to the other side of a corner.
  reach(start,delta,body){
    if(!this.enabled)return 1;
    const steps=Math.max(1,Math.ceil(delta.length()*this.scale/.065));
    const old=start.clone(),q=start.clone();
    for(let i=1;i<=steps;i++){
      q.copy(start).addScaledVector(delta,i/steps);
      if(this.blocks(old,q.x,q.y,q.z,body))return (i-1)/steps;
      old.copy(q);
    }
    return 1;
  }
  // Split a fast stride and slide along the free axes. Never use an unchecked
  // displacement after a long frame or a headset reference-space reset.
  slide(start,delta,body=xrBody){
    if(!this.enabled)return false;
    const steps=clamp(Math.ceil(delta.length()*this.scale/.09),1,96);
    const increment=delta.clone().clampLength(0,8.64/this.scale).divideScalar(steps);
    const probe=start.clone();
    let blocked=false;
    for(let j=0;j<steps;j++)for(const axis of ['y','x','z']){
      if(!increment[axis])continue;
      const value=probe[axis]+increment[axis];
      if(this.blocks(probe,axis==='x'?value:probe.x,axis==='y'?value:probe.y,axis==='z'?value:probe.z,body)){
        blocked=true;continue;
      }
      probe[axis]=value;
    }
    delta.subVectors(probe,start);
    return blocked;
  }
}
