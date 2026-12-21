// An orbitable, textured preview for a compact sweep. Fuse samples on
// common rays instead of drawing overlapping, ragged layers from outside.
// Never use this display LOD for measurements, exports or reconstruction.
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
const norm=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1],p[2]-q[2]);
const dot=(v,m,k)=>v[0]*m[0][k]+v[1]*m[1][k]+v[2]*m[2][k];
const tau=2*Math.PI,cols=320,rows=160;
function cell(u,v){return v*cols+(u+cols)%cols;}

export function scanPanorama(map,group,stations){
  if(!map||map.size<2500||group.length<2||group.some(m=>!m.transform))return;
  const eyes=stations.map(c=>c.transform.offset);
  const center=[0,1,2].map(i=>median(eyes.map(p=>p[i])));
  const {positions:P,size}=map,radii=[];
  for(let i=0;i<size;i+=Math.max(1,Math.floor(size/1000)))radii.push(norm(P.subarray(i*3,i*3+3),center));
  const radius=median(radii);
  // A single spherical layer cannot represent a long walk or the back of
  // an object scanned from opposite sides. Keep the full mesh in those cases.
  if(!radius||eyes.some(p=>norm(center,p)>.43*radius))return;
  const spread=median(radii.map(r=>Math.abs(r-radius)));
  const max=radius+Math.max(.52*radius,3.75*spread);
  const bins=new Array(cols*rows);
  for(let k=0;k<size*3;k+=3){
    const x=P[k]-center[0],y=P[k+1]-center[1],z=P[k+2]-center[2];
    const r=Math.sqrt(x*x+y*y+z*z);
    if(r<.08*radius||r>max)continue;
    const u=Math.floor(cols*(.5+Math.atan2(x,-z)/tau));
    const v=Math.min(rows-1,Math.floor(rows*(.5-Math.asin(y/r)/Math.PI)));
    (bins[cell(u,v)]??=[]).push(r);
  }
  let depth=Float32Array.from(bins,a=>a?median(a):0);
  // Remove isolated rays and close small gaps only near supported samples.
  // A direction with no neighbouring observations must remain open.
  for(let pass=0;pass<4;pass++){
    const next=new Float32Array(depth.length);
    for(let v=0;v<rows;v++)for(let u=0;u<cols;u++){
      const k=cell(u,v),d=depth[k],samples=[];
      if(!d&&pass>2)continue;
      const size=pass===0?2:1;
      for(let j=Math.max(0,v-size);j<=Math.min(rows-1,v+size);j++){
        for(let i=u-size;i<=u+size;i++){
          const r=depth[cell(i,j)];
          if(r)samples.push(r);
        }
      }
      if(samples.length<(pass===0?(d?6:10):d?3:5))continue;
      const middle=median(samples);
      if(!d){next[k]=middle;continue;}
      const local=samples.filter(r=>Math.abs(r-middle)<.085*middle);
      const target=local.reduce((a,b)=>a+b,0)/local.length;
      next[k]=Math.abs(d-target)<.16*d? .38*d+.62*target:middle;
    }
    depth=next;
  }
  // Texture-only support around the sampled shell. Interpolate within a
  // bounded angular neighbourhood (~25 degrees), then clip every quad to
  // an actual camera frustum. No extrapolation on the back of a half-sweep.
  const observed=depth;
  for(let pass=0;pass<22;pass++){
    const next=new Float32Array(depth.length);
    for(let v=1;v<rows-1;v++)for(let u=0;u<cols;u++){
      const k=v*cols+u;
      const a=depth[cell(u-1,v)],b=depth[cell(u+1,v)],c=depth[k-cols],d=depth[k+cols];
      const n=(a>0)+(b>0)+(c>0)+(d>0);
      if(!n)continue;
      const mean=(a+b+c+d)/n;
      next[k]=observed[k]? .14*observed[k]+.86*mean:mean;
    }
    depth=next;
  }
  const world=new Float32Array(depth.length*3);
  for(let v=0;v<rows;v++){
    const lat=(.5-(v+.5)/rows)*Math.PI,s=Math.sin(lat),c=Math.cos(lat);
    for(let u=0;u<cols;u++){
      const k=cell(u,v),d=depth[k],a=((u+.5)/cols-.5)*tau;
      world[k*3]=center[0]+d*c*Math.sin(a);
      world[k*3+1]=center[1]+d*s;
      world[k*3+2]=center[2]-d*c*Math.cos(a);
    }
  }
  const layers=group.map(camera=>({camera,penalty:.36*norm(camera.transform.offset,center)/radius,indices:new Map(),positions:[],uv:[],triangles:[]}));
  function project(layer,k,save){
    const {width,height,focal,transform:{offset,basis}}=layer.camera;
    const p=[world[3*k]-offset[0],world[3*k+1]-offset[1],world[3*k+2]-offset[2]];
    const z=-dot(p,basis,2);
    if(z<=0)return -1;
    const u=dot(p,basis,0)*focal/(width*z),v=dot(p,basis,1)*focal/(height*z);
    if(Math.max(Math.abs(u),Math.abs(v))>.499)return -1;
    if(save){
      if(!layer.indices.has(k)){
        layer.indices.set(k,layer.indices.size);
        layer.positions.push(world[k*3],world[k*3+1],world[k*3+2]);
        layer.uv.push(.5+u,.5-v);
      }
      layer.triangles.push(layer.indices.get(k));
    }
    return 1-u*u-v*v-layer.penalty;
  }
  // Give both triangles the same calibrated photograph. Duplicate only
  // seam vertices. A patch outside every frustum gets no texture or face.
  let faces=0;
  for(let v=0;v<rows-1;v++)for(let u=0;u<cols;u++){
    const a=cell(u,v),b=cell(u+1,v),c=a+cols,d=b+cols;
    const low=Math.min(depth[a],depth[b],depth[c],depth[d]);
    if(!low||Math.max(depth[a],depth[b],depth[c],depth[d])>1.23*low)continue;
    let best,score=0;
    for(const layer of layers){
      const s=project(layer,a,false);
      if(s>score&&project(layer,b,false)>0&&project(layer,c,false)>0&&project(layer,d,false)>0){
        best=layer;score=s;
      }
    }
    if(!best)continue;
    for(const k of [a,c,b,b,c,d])project(best,k,true);
    faces++;
  }
  if(faces<240)return;
  return layers.filter(m=>m.triangles.length).sort((a,b)=>b.triangles.length-a.triangles.length)
    .map(({camera,positions,uv,triangles})=>({
      index:camera.index,width:camera.width,height:camera.height,focal:camera.focal,transform:camera.transform,
      refined:camera.refined,visualOnly:true,positions:new Float32Array(positions),uv:new Float32Array(uv),
      triangles:new Uint16Array(triangles),count:positions.length/3
    }));
}
