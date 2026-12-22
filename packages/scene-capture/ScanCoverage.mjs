// Local depth cube for a single eye. Sampling all headings from the same six
// faces keeps the cost of projecting a mesh independent of the turn interval.
import {track} from './SceneWalk.mjs';

const rad=Math.PI/180;
const headings=Array.from({length:24},(_,i)=>i>12?15*i-360:15*i);
export const directions=[...([0,30,-30].flatMap(pitch=>headings.map(yaw=>({yaw,pitch})))),
  {yaw:0,pitch:90},{yaw:0,pitch:-90}];
const face=(x,y,z)=>{
  const a=Math.abs(x),b=Math.abs(y),c=Math.abs(z);
  return a>=b&&a>=c?(x>0?1:0):b>=c?(y>0?3:2):(z>0?5:4);
};

function cubeBuffer(layers,side){
  const half=side/2,centre=half-.5,size=side*side;
  const nearest=new Float32Array(6*size),farthest=new Float32Array(6*size);
  const labels=new Uint8Array(6*size);
  const vertices=Math.max(...layers.map(m=>m.positions.length/3));
  const local=new Float32Array(vertices*3),faces=new Uint8Array(vertices);
  const px=new Float32Array(vertices),py=new Float32Array(vertices),iz=new Float32Array(vertices);
  let near,far;
  function paint(id,x,y,z,X,Y,Z,u,v,w,label){
    const dx=X-x,dy=Y-y,du=u-x,dv=v-y,det=dx*dv-dy*du;
    // Cyclic projection on X,Y,Z. The camera must see the side that was
    // reconstructed, never the reverse of a wall from a different room.
    if(!((id&1)?det< -1e-9:det>1e-9))return;
    const x0=Math.max(0,Math.ceil(Math.min(x,X,u))),x1=Math.min(side-1,Math.floor(Math.max(x,X,u)));
    if(x0>x1)return;
    const y0=Math.max(0,Math.ceil(Math.min(y,Y,v))),y1=Math.min(side-1,Math.floor(Math.max(y,Y,v)));
    const start=id*size;
    for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
      const a=((i-x)*dv-(j-y)*du)/det,b=((j-y)*dx-(i-x)*dy)/det;
      if(a< -1e-6||b< -1e-6||a+b>1.000001)continue;
      const depth=Math.fround(z+a*(Z-z)+b*(w-z));
      if(!(depth>0&&depth<=1/near&&depth>=1/far))continue;
      const k=start+j*side+i;
      if(depth>nearest[k]||depth===nearest[k]&&label===1){nearest[k]=depth;labels[k]=label;}
      if(!farthest[k]||depth<farthest[k])farthest[k]=depth;
    }
  }
  // A triangle can span faces without having a vertex inside each one.
  // Clip in homogeneous coordinates before dividing by forward depth.
  function seam(a,b,c,label){
    for(let id=0;id<6;id++){
      const axis=id>>1,h=(axis+1)%3,v=(axis+2)%3,sign=(id&1)?1:-1;
      const da=local[a+axis]*sign,db=local[b+axis]*sign,dc=local[c+axis]*sign;
      if(Math.max(da,db,dc)<near||
        local[a+h]>da&&local[b+h]>db&&local[c+h]>dc||
        local[a+h]<-da&&local[b+h]<-db&&local[c+h]<-dc||
        local[a+v]>da&&local[b+v]>db&&local[c+v]>dc||
        local[a+v]<-da&&local[b+v]<-db&&local[c+v]<-dc)continue;
      const poly=[];
      let u=local[c+h],w=local[c+v],d=dc;
      for(const k of [a,b,c]){
        const x=local[k+h],y=local[k+v],z=local[k+axis]*sign;
        if((d<near)!==(z<near)){
          const t=(near-d)/(z-d);
          poly.push(centre+half*(u+t*(x-u))/near,centre+half*(w+t*(y-w))/near,1/near);
        }
        if(z>=near)poly.push(centre+half*x/z,centre+half*y/z,1/z);
        u=x;w=y;d=z;
      }
      for(let i=6;i<poly.length;i+=3)paint(id,poly[0],poly[1],poly[2],
        poly[i-3],poly[i-2],poly[i-1],poly[i],poly[i+1],poly[i+2],label);
    }
  }
  return ({offset:o,basis:r,scale})=>{
    nearest.fill(0);farthest.fill(0);labels.fill(0);
    near=.012*scale;far=120*scale;
    for(const {positions:p,triangles:t,observed} of layers){
      for(let k=0,i=0;k<p.length;k+=3,i++){
        const x=p[k]-o[0],y=p[k+1]-o[1],z=p[k+2]-o[2];
        const a=local[k]=x*r[0][0]+y*r[1][0]+z*r[2][0];
        const b=local[k+1]=x*r[0][1]+y*r[1][1]+z*r[2][1];
        const c=local[k+2]=x*r[0][2]+y*r[1][2]+z*r[2][2];
        const id=faces[i]=face(a,b,c),axis=id>>1;
        const d=Math.abs(local[k+axis]);
        iz[i]=1/d;
        px[i]=centre+half*local[k+(axis+1)%3]/d;
        py[i]=centre+half*local[k+(axis+2)%3]/d;
      }
      for(let i=0;i<t.length;i+=3){
        const a=t[i],b=t[i+1],c=t[i+2],id=faces[a];
        const label=observed?.[a]&&observed[b]&&observed[c]?1:2;
        if(id===faces[b]&&id===faces[c]&&Number.isFinite(iz[a]+iz[b]+iz[c]))
          paint(id,px[a],py[a],iz[a],px[b],py[b],iz[b],px[c],py[c],iz[c],label);
        else seam(3*a,3*b,3*c,label);
      }
    }
    return {nearest,farthest,labels};
  };
}

// Positive yaw turns right. Positive elevation looks up. The viewing cone is
// the same fitted lens at every position, including half steps in the walk.
function lookup(side,w,h,focal){
  const cell=(x,y,z)=>{
    const id=face(x,y,z),axis=id>>1;
    const q=side*.5/Math.abs(axis===0?x:axis===1?y:z);
    const pixel=v=>Math.max(0,Math.min(side-1,Math.floor(side*.5+q*v)));
    return id*side*side+pixel(axis===0?y:axis===1?z:x)+side*pixel(axis===0?z:axis===1?x:y);
  };
  const rays=directions.map(({yaw,pitch})=>{
    const s=Math.sin(yaw*rad),c=Math.cos(yaw*rad),u=Math.sin(pitch*rad),v=Math.cos(pitch*rad);
    const out=new Uint32Array(w*h);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const x=(2*i+1-w)/(h*focal),y=(h-2*j-1)/(h*focal),d=v-u*y;
      out[j*w+i]=cell(x*c+s*d,u+y*v,x*s-c*d);
    }
    return out;
  });
  const panorama=new Uint32Array(side*4*side*2);
  for(let j=0;j<side*2;j++){
    const p=(.5-(j+.5)/(side*2))*Math.PI,c=Math.cos(p);
    for(let i=0;i<side*4;i++){
      const a=((i+.5)/(side*4)-.5)*2*Math.PI;
      panorama[j*side*4+i]=cell(Math.sin(a)*c,Math.sin(p),-Math.cos(a)*c);
    }
  }
  return {rays,panorama};
}

export function coverageScan(meshes,stations,{side=80,width=36,height=64}={}){
  const layers=meshes.filter(m=>!m.visualOnly&&m.triangles?.length&&m.positions?.length);
  if(!layers.length||!stations.length)throw Error('Falta una malla con cámaras alineadas.');
  if(![side,width,height].every(x=>Number.isInteger(x)&&x>=8&&x<=320))throw Error('Resolución de control no válida.');
  const path=track(stations),positions=[],breaks=[];
  for(let i=0;i<stations.length;i++){
    if(i&&!path.breaks.has(i))positions.push(i-.5);
    if(path.breaks.has(i))breaks.push(i);
    positions.push(i);
  }
  const focal=path.framing(width/height),pixels=width*height;
  const {rays,panorama}=lookup(side,width,height,focal);
  const render=cubeBuffer(layers,side);
  const settings={side,width,height,focal,pixels,breaks,positions,directions,
    observedMask:layers.every(m=>m.observed?.length===m.positions.length/3)};
  function sample(t,withMap=false){
    if(!positions.includes(t))throw Error('La posición queda fuera de los tramos enlazados.');
    const pose=path.sample(t);
    if(!(pose.scale>0&&Number.isFinite(pose.scale)&&pose.offset.every(Number.isFinite)&&
      pose.basis.every(row=>row.every(Number.isFinite))))throw Error('Posición de cámara no válida.');
    const {nearest,farthest,labels}=render(pose);
    const counts=rays.map(indices=>{
      let seen=0,estimated=0,occluded=0;
      for(let i=0;i<indices.length;i++){
        const k=indices[i];
        if(labels[k]===1)seen++;
        else if(labels[k]===2)estimated++;
        if(farthest[k]*1.08<nearest[k])occluded++;
      }
      return {seen,estimated,missing:pixels-seen-estimated,occluded};
    });
    const map=withMap?Uint8Array.from(panorama,k=>labels[k]):undefined;
    return {t,pose,counts,map};
  }
  return {settings,sample};
}

function distribution(values){
  if(!values.length)return null;
  const a=values.sort((a,b)=>a-b),n=a.length;
  return {min:a[0],mean:a.reduce((s,v)=>s+v,0)/n,median:(a[(n-1)>>1]+a[n>>1])/2,
    p90:a[Math.ceil(n*.9)-1],max:a[n-1]};
}

// Preserve raw pixel counts. Occluded is an overlapping diagnostic, not a
// fourth area. A jump in the path is never interpolated as a camera pose.
export function coverageSummary(samples){
  return directions.map(({yaw,pitch},i)=>{
    const counts=samples.map(s=>s.counts[i]);
    let worst=null;
    for(const s of samples){
      const c=s.counts[i],w=worst?.counts[i];
      if(!w||c.missing>w.missing||c.missing===w.missing&&c.seen<w.seen)worst=s;
    }
    return {yaw,pitch,count:counts.length,worst:worst?.t??null,
      seen:distribution(counts.map(c=>c.seen)),missing:distribution(counts.map(c=>c.missing)),
      estimated:distribution(counts.map(c=>c.estimated)),occluded:distribution(counts.map(c=>c.occluded))};
  });
}
