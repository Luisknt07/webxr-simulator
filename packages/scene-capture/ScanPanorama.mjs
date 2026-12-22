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
  return textureShell(group,center,radius,cols,depth);
}

// Reproject the current shell into each original view. Near objects can
// hide large parts of the room from the central ray, even on a short walk.
// Use a low resolution coverage buffer, never a plane behind the geometry.
function coverageBuffer(layers,camera){
  const {width,height,focal,transform:{offset,basis}}=camera;
  const scale=176/Math.max(width,height),w=Math.round(width*scale),h=Math.round(height*scale);
  const mask=new Uint8Array(w*h);
  for(const {positions:p,triangles:t} of layers){
    if(!t.length)continue;
    const x=new Float32Array(p.length/3),y=new Float32Array(x.length);
    for(let i=0;i<x.length;i++){
      const a=p[3*i]-offset[0],b=p[3*i+1]-offset[1],c=p[3*i+2]-offset[2];
      const depth=-(a*basis[0][2]+b*basis[1][2]+c*basis[2][2]);
      if(depth<=0){x[i]=NaN;continue;}
      const z=focal*scale/depth;
      x[i]=(w-1)*.5+z*(a*basis[0][0]+b*basis[1][0]+c*basis[2][0]);
      y[i]=(h-1)*.5-z*(a*basis[0][1]+b*basis[1][1]+c*basis[2][1]);
    }
    for(let j=0;j<t.length;j+=3){
      const a=t[j],b=t[j+1],c=t[j+2],u=x[a],v=y[a];
      const x0=Math.max(0,Math.ceil(Math.min(u,x[b],x[c]))),x1=Math.min(w-1,Math.floor(Math.max(u,x[b],x[c])));
      if(!(x1>=x0)||x1-x0>24)continue;
      const y0=Math.max(0,Math.ceil(Math.min(v,y[b],y[c]))),y1=Math.min(h-1,Math.floor(Math.max(v,y[b],y[c])));
      if(y0>y1||y1-y0>24)continue;
      const bx=x[b]-u,cx=x[c]-u,by=y[b]-v,cy=y[c]-v,d=bx*cy-cx*by;
      if(Math.abs(d)<1e-6)continue;
      for(let r=y0;r<=y1;r++)for(let l=x0;l<=x1;l++){
        const q=((l-u)*cy-(r-v)*cx)/d,s=((r-v)*bx-(l-u)*by)/d;
        if(q>=0&&s>=0&&q+s<=1)mask[l+r*w]=1;
      }
    }
  }
  return (u,v)=>!mask[Math.floor(u*w)+w*Math.floor(v*h)];
}

function textureShell(group,center,radius,cols,depth,visibility){
  const rows=cols/2;
  const cell=(u,v)=>v*cols+(u+cols)%cols;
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
  const layers=group.map((camera,id)=>({camera,id,penalty:.36*norm(camera.transform.offset,center)/radius,indices:new Map(),positions:[],uv:[],triangles:[]}));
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
    if(!low||Math.max(depth[a],depth[b],depth[c],depth[d])>(visibility?1.12:1.23)*low)continue;
    let best,score=0;
    for(const layer of layers){
      if(visibility){
        const mask=layer.id<32?visibility.low:visibility.high,bit=1<<(layer.id%32);
        if(!((mask[a]|mask[b]|mask[c]|mask[d])&bit))continue;
      }
      const s=project(layer,a,false);
      if(s>score&&project(layer,b,false)>0&&project(layer,c,false)>0&&project(layer,d,false)>0){
        best=layer;score=s;
      }
    }
    if(!best)continue;
    for(const k of [a,c,b,b,c,d])project(best,k,true);
    faces++;
  }
  if(visibility){
    // Keep original faces behind a silhouette. The central ray can see
    // only the nearer layer, but translated viewpoints see its background.
    const boundary=new Uint8Array(depth.length);
    for(let k=cols;k<depth.length-cols;k++){
      const z=depth[k];
      if(!z||Math.abs(z-depth[k-1])>.115*z||Math.abs(z-depth[k+1])>.115*z||
        Math.abs(z-depth[k-cols])>.115*z||Math.abs(z-depth[k+cols])>.115*z)boundary[k]=1;
    }
    function supported(k,r){
      const a=visibility.low[k],b=visibility.high[k];
      return Math.abs(r-depth[k])<.12*r&&!!((a&&b)||(a&(a-1))||(b&(b-1)));
    }
    for(const layer of layers){
      const {positions:p,uv,triangles:t,count}=layer.camera;
      const absent=layer.camera.cols&&layer.camera.observed?coverageBuffer(layers,layer.camera):null;
      const keep=new Uint8Array(count),ids=new Uint32Array(count);
      for(let j=0;j<count;j++){
        if(absent&&absent(uv[j*2],uv[j*2+1])){keep[j]=1;continue;}
        const x=p[3*j]-center[0],y=p[3*j+1]-center[1],z=p[3*j+2]-center[2],r=Math.sqrt(x*x+y*y+z*z);
        if(!(r>0))continue;
        const u=Math.floor(cols*(.5+Math.atan2(x,-z)/tau)),v=Math.min(rows-1,Math.floor(rows*(.5-Math.asin(Math.max(-1,Math.min(1,y/r)))/Math.PI)));
        const k=cell(u,v);
        if(visibility.behind[k]&&Math.abs(r-visibility.behind[k])<.09*r)keep[j]=1;
        else if(boundary[k]){
          // Check the rim as well as the empty ray. A distant outlier
          // projecting through the gap must not bridge the silhouette.
          if(depth[k])keep[j]=supported(k,r);
          else for(const jn of [cell(u-1,v),cell(u+1,v),k-cols,k+cols]){
            if(supported(jn,r)){keep[j]=1;break;}
          }
        }
      }
      for(let i=0;i<t.length;i+=3){
        if(!keep[t[i]]&&!keep[t[i+1]]&&!keep[t[i+2]])continue;
        for(let j=i;j<i+3;j++){
          const v=t[j];
          if(!ids[v]){
            layer.positions.push(p[v*3],p[v*3+1],p[v*3+2]);
            layer.uv.push(uv[v*2],uv[v*2+1]);
            ids[v]=layer.positions.length/3;
          }
          layer.triangles.push(ids[v]-1);
        }
      }
    }
  }
  if(faces<240||layers.some(m=>m.positions.length>=3*65536))return;
  return layers.filter(m=>m.triangles.length).sort((a,b)=>b.triangles.length-a.triangles.length)
    .map(({camera,positions,uv,triangles})=>({
      index:camera.index,width:camera.width,height:camera.height,focal:camera.focal,transform:camera.transform,
      refined:camera.refined,refs:camera.refs,neural:!!visibility&&group.some(m=>m.neural),visualOnly:!visibility,fused:!!visibility,positions:new Float32Array(positions),uv:new Float32Array(uv),
      triangles:new Uint16Array(triangles),count:positions.length/3
    }));
}

// The exportable fusion has a separate input path from the visual panorama.
// Rasterize *actual triangles* into a central depth buffer per camera, then
// combine independent layers on common rays. An empty direction stays empty.
function rasterize(mesh,center,width,depth,confidence){
  const {positions:p,triangles:t,observed,count}=mesh;
  const factor=width/tau,half=width/2;
  const X=new Float32Array(count),Y=new Float32Array(count),Z=new Float32Array(count);
  for(let i=0;i<count;i++){
    const x=p[3*i]-center[0],y=p[3*i+1]-center[1],z=p[3*i+2]-center[2];
    const r=Math.sqrt(x*x+y*y+z*z);
    X[i]=half-.5+factor*Math.atan2(x,-z);
    Y[i]=half*.5-.5-factor*Math.asin(Math.max(-1,Math.min(1,y/r)));
    Z[i]=1/r;
  }
  depth.fill(0);
  for(let n=0;n<t.length;n+=3){
    const a=t[n],b=t[n+1],c=t[n+2],u=X[a],v=Y[a];
    let bx=X[b]-u,cx=X[c]-u;
    if(Math.abs(bx)>half)bx-=Math.sign(bx)*width;
    if(Math.abs(cx)>half)cx-=Math.sign(cx)*width;
    const by=Y[b]-v,cy=Y[c]-v,det=bx*cy-cx*by;
    // Reject back faces, folds and singular projections through the eye.
    if(!(det<-.00001)||Math.max(Math.abs(bx),Math.abs(by),Math.abs(cx),Math.abs(cy))>18)continue;
    const lo=Math.ceil(u+Math.min(0,bx,cx)),hi=Math.floor(u+Math.max(0,bx,cx));
    const start=Math.max(0,Math.ceil(v+Math.min(0,by,cy))),end=Math.min(half-1,Math.floor(v+Math.max(0,by,cy)));
    const weight=1+observed[a]+observed[b]+observed[c];
    for(let y=start;y<=end;y++)for(let x=lo;x<=hi;x++){
      const l=((x-u)*cy-(y-v)*cx)/det,r=((y-v)*bx-(x-u)*by)/det;
      if(l<-.0001||r<-.0001||l+r>1.0001)continue;
      const k=(x+width)%width+y*width,d=Z[a]+l*(Z[b]-Z[a])+r*(Z[c]-Z[a]);
      if(d>depth[k]){depth[k]=d;confidence[k]=weight;}
    }
  }
}

// Each camera contributes once per ray. Prefer the strongest consensus and
// break ties in favour of the nearer surface. A triangle with three observed
// vertices has four times the weight of a triangle with only inferred ones.
export function fuseSurface(group,stations,side=800){
  if(group.length<3||group.length>40||group.some(m=>!m.observed||!m.transform||!m.triangles||!m.uv))return;
  const eyes=stations.map(c=>c.transform.offset);
  if(!eyes.length)return;
  const center=[0,1,2].map(i=>median(eyes.map(p=>p[i]))),radii=[];
  for(const {positions:p} of group)for(let i=0;i<p.length;i+=153)radii.push(norm(p.subarray(i,i+3),center));
  const radius=median(radii);
  // Only compact sweeps admit a single central surface. Preserve every
  // original layer for long paths and orbits around a subject.
  if(!Number.isFinite(radius)||!radius||eyes.some(p=>norm(p,center)>.40*radius))return;
  const size=side*side/2,grid=new Float32Array(size),votes=new Uint8Array(size);
  const depth=new Float32Array(size),low=new Uint32Array(size),high=new Uint8Array(size);
  const head=new Int32Array(size).fill(-1),behind=new Float32Array(size);
  const layers=group.map((mesh,index)=>{
    rasterize(mesh,center,side,grid,votes);
    let count=0;
    for(let k=0;k<size;k++)if(grid[k]>0)count++;
    const values=new Float32Array(count),weights=new Uint8Array(count),next=new Int32Array(count);
    let j=0;
    for(let k=0;k<size;k++)if(grid[k]>0){
      values[j]=grid[k];weights[j]=votes[k];next[j]=head[k];
      head[k]=(j<<6)|index;j++;
    }
    return {values,weights,next};
  });
  grid.fill(0);
  const d=new Float32Array(group.length),q=new Uint8Array(group.length),ids=new Uint8Array(group.length);
  for(let k=0;k<size;k++){
    let n=0;
    for(let h=head[k];h>=0;){
      const id=h&63,i=h>>>6,layer=layers[id];
      d[n]=layer.values[i];q[n]=layer.weights[i];ids[n++]=id;
      h=layer.next[i];
    }
    let best=0,mode=0;
    for(let i=0;i<n;i++){
      let weight=0;
      for(let j=0;j<n;j++)if(Math.abs(d[j]-d[i])<.065*d[i])weight+=q[j];
      if(weight>best||weight===best&&d[i]>mode){best=weight;mode=d[i];}
    }
    if(!best)continue;
    let beyond=0;
    for(let j=0;j<n;j++)if(d[j]<.87*mode)beyond++;
    if(beyond>=2){
      for(let j=0;j<n;j++)if(d[j]<.87*mode){
        for(let i=0;i<n;i++)if(i!==j&&Math.abs(d[j]-d[i])<.065*d[j]){
          behind[k]=2/(d[i]+d[j]);break;
        }
        if(behind[k])break;
      }
    }
    let total=0,weight=0;
    for(let j=0;j<n;j++){
      const diff=(d[j]-mode)/mode;
      if(Math.abs(diff)>.065)continue;
      const w=q[j]/(1+650*diff*diff);
      total+=d[j]*w;weight+=w;
      if(ids[j]<32)low[k]|=1<<ids[j];else high[k]|=1<<(ids[j]-32);
    }
    depth[k]=weight/total;
  }
  // Compensate for sampling gaps between neighbouring projections. Require
  // support either on both axes or on opposite diagonals. A lone surface
  // cannot grow into space without a measured boundary across the gap.
  for(let v=3;v<side/2-3;v++)for(let u=0;u<side;u++){
    const k=v*side+u;
    const z=depth[k];
    // Every supported pair includes at least one sample on the left,
    // right or a diagonal. Skip the empty region outside all frusta.
    if(!z&&u>=2&&u<side-2){
      let nearby=false;
      for(let j=k-2*side;j<=k+2*side;j+=side){
        if(depth[j-1]||depth[j+1]||depth[j-2]||depth[j+2]){nearby=true;break;}
      }
      if(!nearby)continue;
    }
    let n=0,sum=0;
    for(let y=v-1;y<=v+1;y++)for(let x=u-1;x<=u+1;x++){
      const value=depth[y*side+(x+side)%side];
      if(value&&Math.abs(z-value)<.065*z){sum+=value;n++;}
    }
    if(n>=4){grid[k]=.32*z+.68*sum/n;continue;}
    for(let radius=1;radius<=2;radius++){
      const a=v*side+(u+side-radius)%side,b=v*side+(u+radius)%side,l=radius*side;
      let left=0,right=0,total=0,support=0;
      const pair=(i,j)=>{
        if(depth[i]&&depth[j]&&Math.abs(depth[i]-depth[j])<.08*depth[i]){
          const value=(depth[i]+depth[j])*.5;
          if(support&&Math.abs(value-total/support)>.08*value)return;
          left|=low[i]|low[j];right|=high[i]|high[j];
          total+=value;support++;
        }
      };
      pair(a,b);pair(k-l,k+l);pair(a-l,b+l);pair(a+l,b-l);
      if(support>=2){
        grid[k]=total/support;
        low[k]=left;high[k]=right;break;
      }
    }
    if(!grid[k]&&n>=2)grid[k]=z;
  }
  return textureShell(group,center,radius,side,grid,{low,high,behind});
}
