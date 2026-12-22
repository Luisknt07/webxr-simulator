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

function textureShell(group,center,radius,cols,depth){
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
  if(faces<240||layers.some(m=>m.positions.length>=3*65536))return;
  return layers.filter(m=>m.triangles.length).sort((a,b)=>b.triangles.length-a.triangles.length)
    .map(({camera,positions,uv,triangles})=>({
      index:camera.index,width:camera.width,height:camera.height,focal:camera.focal,transform:camera.transform,
      refined:camera.refined,refs:camera.refs,visualOnly:true,positions:new Float32Array(positions),uv:new Float32Array(uv),
      triangles:new Uint16Array(triangles),count:positions.length/3
    }));
}

// For registered geometry use overlapping camera neighbourhoods. The source
// triangles already describe openings, silhouettes and occlusions. Reusing
// their topology avoids interpolating across a missing ray of a global shell.
const distance=(a,b)=>norm(a.transform.offset,b.transform.offset);
function depthScale(m){
  const {positions:p,count,transform:{offset:o,basis:r}}=m,depths=[];
  for(let k=0;k<count;k+=Math.max(1,Math.floor(count/128))){
    const z=(o[0]-p[3*k])*r[0][2]+(o[1]-p[3*k+1])*r[1][2]+(o[2]-p[3*k+2])*r[2][2];
    if(z>0&&Number.isFinite(z))depths.push(z);
  }
  return median(depths);
}

// Build an exact triangle lookup in projected coordinates. Bins accelerate
// candidate selection only. Visibility uses perspective-correct inverse depth
// at the actual continuous ray, independent of screen or texture resolution.
function projection(m){
  const {positions:p,triangles:t,count,transform:{basis:r,offset:o}}=m;
  const w=Math.min(192,Math.max(12,Math.ceil(Math.sqrt(count)*.68)));
  const x=new Float32Array(count),y=new Float32Array(count),d=new Float32Array(count);
  const normals=new Float32Array(3*count),heads=new Int32Array(w*w).fill(-1);
  const factor=w*m.focal/m.width,vertical=w*m.focal/m.height;
  for(let i=0;i<count;i++){
    const a=p[3*i]-o[0],b=p[3*i+1]-o[1],c=p[3*i+2]-o[2];
    const z=-(a*r[0][2]+b*r[1][2]+c*r[2][2]);
    if(!(z>0))continue;
    x[i]=w*.5+factor*(a*r[0][0]+b*r[1][0]+c*r[2][0])/z;
    y[i]=w*.5-vertical*(a*r[0][1]+b*r[1][1]+c*r[2][1])/z;
    d[i]=1/z;
  }
  const valid=new Uint8Array(t.length/3);
  let next=new Int32Array(t.length*2),face=new Int32Array(t.length*2),size=0;
  const add=(bin,i)=>{
    if(size===face.length){
      const a=new Int32Array(2*size),b=new Int32Array(2*size);
      a.set(next);b.set(face);next=a;face=b;
    }
    face[size]=i;next[size]=heads[bin];heads[bin]=size++;
  };
  function continuous(a,b){
    const span=Math.abs((x[a]-x[b])/factor)+Math.abs((y[a]-y[b])/vertical);
    return Math.abs(d[a]-d[b])<=Math.min(d[a],d[b])*Math.min(.12,Math.max(.055,4*span));
  }
  for(let j=0;j<t.length;j+=3){
    const a=t[j],b=t[j+1],c=t[j+2];
    if(!(d[a]&&d[b]&&d[c])||!continuous(a,b)||!continuous(b,c)||!continuous(a,c))continue;
    const lo=Math.max(0,Math.floor(Math.min(x[a],x[b],x[c])-.0001));
    const hi=Math.min(w-1,Math.floor(Math.max(x[a],x[b],x[c])+.0001));
    const top=Math.max(0,Math.floor(Math.min(y[a],y[b],y[c])-.0001));
    const bottom=Math.min(w-1,Math.floor(Math.max(y[a],y[b],y[c])+.0001));
    // A triangle spanning this many bins cannot be local on a depth grid.
    if(lo>hi||top>bottom||(hi-lo+1)*(bottom-top+1)>64)continue;
    const i=3*a,h=3*b,k=3*c;
    const u=p[h]-p[i],v=p[h+1]-p[i+1],z=p[h+2]-p[i+2];
    const l=p[k]-p[i],q=p[k+1]-p[i+1],s=p[k+2]-p[i+2];
    const nx=v*s-z*q,ny=z*l-u*s,nz=u*q-v*l;
    const facing=nx*(o[0]-p[i])+ny*(o[1]-p[i+1])+nz*(o[2]-p[i+2]);
    if(!(facing>0))continue;
    valid[j/3]=1;
    for(let k=0;k<3;k++){
      const id=3*t[j+k];
      normals[id]+=nx;normals[id+1]+=ny;normals[id+2]+=nz;
    }
    for(let row=top;row<=bottom;row++)for(let col=lo;col<=hi;col++)add(row*w+col,j);
  }
  for(let i=0;i<normals.length;i+=3){
    const length=Math.sqrt(normals[i]**2+normals[i+1]**2+normals[i+2]**2);
    if(!length)continue;
    normals[i]/=length;normals[i+1]/=length;normals[i+2]/=length;
  }
  const query={normals,valid};
  query.at=(X,Y,Z)=>{
    const a=X-o[0],b=Y-o[1],c=Z-o[2];
    const z=-(a*r[0][2]+b*r[1][2]+c*r[2][2]);
    if(!(z>0))return -1;
    const U=w*.5+factor*(a*r[0][0]+b*r[1][0]+c*r[2][0])/z;
    const V=w*.5-vertical*(a*r[0][1]+b*r[1][1]+c*r[2][1])/z;
    if(U<0||V<0||U>=w||V>=w)return -1;
    let hit=-1,best=0;
    for(let pos=heads[(U|0)+(V|0)*w];pos!==-1;pos=next[pos]){
      const j=face[pos],i=t[j],h=t[j+1],k=t[j+2];
      const bx=x[h]-x[i],by=y[h]-y[i],cx=x[k]-x[i],cy=y[k]-y[i];
      const det=bx*cy-by*cx;
      if(Math.abs(det)<1e-10)continue;
      const l=((U-x[i])*cy-(V-y[i])*cx)/det;
      if(l<-.0001||l>1.0001)continue;
      const q=((V-y[i])*bx-(U-x[i])*by)/det;
      if(q<-.0001||l+q>1.0001)continue;
      const value=d[i]+l*(d[h]-d[i])+q*(d[k]-d[i]);
      if(value<=best)continue;
      hit=j/3;best=value;
      query.measured=m.observed[i]&&m.observed[h]&&m.observed[k];
      query.normal=3*(l>.5?h:q>.5?k:i);
    }
    query.ratio=z*best;
    return hit;
  };
  return query;
}

function consolidate(view,neighbours,read,selected){
  const {positions:p,uv,triangles:t,observed,count,transform:{offset:o}}=view;
  const {normals:n,valid}=read(view);
  const owners=new Uint8Array(count),overlap=new Uint8Array(count),reject=new Uint8Array(count),delta=new Float32Array(count);
  const layers=neighbours.map(m=>({m,lookup:read(m),kept:selected.get(m)}));
  const supports=new Set();
  let corroborated=0;
  for(let i=0;i<count;i++){
    const k=3*i;
    let total=0,weight=0,agree=0,occluded=0,contradicted=0;
    for(let j=0;j<layers.length;j++){
      const {m,lookup,kept}=layers[j];
      const hit=lookup.at(p[k],p[k+1],p[k+2]);
      if(hit<0)continue;
      const error=lookup.ratio-1;

      if(Math.abs(error)>.035){
        if(lookup.measured){
          if(error>.085)occluded++;
          else if(error<-.065)contradicted++;
        }
        continue;
      }
      const b=lookup.normal,g=lookup.normals;
      const alignment=n[k]*g[b]+n[k+1]*g[b+1]+n[k+2]*g[b+2];
      if(alignment<.82)continue;
      if(kept?.[hit]){
        overlap[i]|=1<<j;
        if(lookup.measured&&Math.abs(error)<=.018)owners[i]|=1<<j;
      }
      if(!lookup.measured||Math.abs(error)>.018)continue;
      supports.add(m.index);
      const wt=alignment/(1+10000*error*error);
      total+=wt*(1/lookup.ratio-1);weight+=wt;agree++;
    }
    // A hidden second layer needs independent support when multiple cameras
    // see a foreground in its place. Never let inferred geometry cast votes.
    if(!agree&&(occluded>=3||!observed[i]&&contradicted>=3))reject[i]=1;
    if(observed[i]&&agree){
      corroborated++;
      // Limit sub-pixel denoising to the original calibrated ray. Do not
      // move a silhouette, a one-sided match or an occlusion boundary.
      if(agree>=2&&!occluded&&!contradicted)
        delta[i]=Math.max(-.004,Math.min(.004,total/(2+weight)));
    }
  }
  const kept=new Uint8Array(t.length/3);
  selected.set(view,kept);
  for(let j=0;j<t.length;j+=3){
    const a=t[j],b=t[j+1],c=t[j+2];
    if(!valid[j/3]||reject[a]||reject[b]||reject[c])continue;
    // One retained surface must cover the entire face, not three unrelated
    // neighbours on either side of a silhouette.
    const measured=observed[a]&&observed[b]&&observed[c],coverage=measured?owners:overlap;
    let mask=coverage[a]&coverage[b]&coverage[c],covered=false;
    while(mask){
      const i=31-Math.clz32(mask&-mask);
      mask&=mask-1;
      const other=layers[i],lookup=other.lookup;
      const h=lookup.at((p[3*a]+p[3*b]+p[3*c])/3,(p[3*a+1]+p[3*b+1]+p[3*c+1])/3,
        (p[3*a+2]+p[3*b+2]+p[3*c+2])/3);
      if(h>=0&&other.kept[h]&&Math.abs(lookup.ratio-1)<(measured ? .018:.035)&&
        (lookup.measured||!measured)){covered=true;break;}
    }
    if(covered)continue;
    kept[j/3]=1;
  }
  // Keep the visibility index on the undivided calibrated faces.
  const flags=kept.slice(),indices=reduceFaces(view,flags,3);
  const used=new Uint8Array(count);
  let size=0;
  for(let j=0;j<indices.length;j+=3)if(flags[j/3]){
    size+=3;used[indices[j]]=used[indices[j+1]]=used[indices[j+2]]=1;
  }
  if(!size)return;
  const length=used.reduce((a,b)=>a+b,0),map=new Uint16Array(count);
  const out={index:view.index,width:view.width,height:view.height,focal:view.focal,transform:view.transform,
    detailPatch:view.detailPatch,refs:view.refs,neural:!!view.neural,refined:view.refined,fused:true,visualOnly:false,count:length,measured:0,
    support:[...supports],corroborated,positions:new Float32Array(3*length),uv:new Float32Array(2*length),
    triangles:new Uint16Array(size),observed:new Uint8Array(length)};
  let vertex=0;
  for(let i=0;i<count;i++)if(used[i]){
    for(let k=0;k<3;k++){
      const value=p[3*i+k];
      out.positions[3*vertex+k]=value+delta[i]*(value-o[k]);
    }
    out.uv[2*vertex]=uv[2*i];out.uv[2*vertex+1]=uv[2*i+1];
    out.observed[vertex]=observed[i];out.measured+=observed[i];
    map[i]=vertex++;
  }
  let k=0;
  for(let j=0;j<indices.length;j+=3)if(flags[j/3]){
    out.triangles[k++]=map[indices[j]];out.triangles[k++]=map[indices[j+1]];out.triangles[k++]=map[indices[j+2]];
  }
  return out;
}

// A wrong local scale can be consistent in a short run of neighbouring
// photos. Test a bounded sample of the whole reference against independent
// sight lines across the component before choosing any local owners.
// A nearer layer in the other view is an occluder, never a contradiction.
function disputedViews(group,radii,read){
  if(group.length<4)return [];
  const probes=group.map(m=>{
    const ids=[],limit=640,step=Math.max(1,m.count/limit);
    for(let k=0;k<m.count;k+=step)if(m.observed[Math.floor(k)])ids.push(Math.floor(k));
    return {m,ids,far:new Uint8Array(ids.length),near:new Uint8Array(ids.length),eyes:[]};
  });
  // Stream the indices so peak memory stays bounded by the local cache.
  for(const other of group){
    let view;
    for(const {m,ids,far,near,eyes} of probes){
      if(m===other||ids.length<64||m.index===other.index)continue;
      const separation=.005*radii.get(m);
      if(distance(m,other)<separation||eyes.some(b=>b.index===other.index||distance(b,other)<separation))continue;
      const facing=m.transform.basis.reduce((s,r,i)=>s+r[2]*other.transform.basis[i][2],0);
      if(facing<.35)continue;
      eyes.push(other);
      view??=read(other);
      const p=m.positions;
      for(let k=0;k<ids.length;k++){
        const i=3*ids[k];
        if(view.at(p[i],p[i+1],p[i+2])<0||!view.measured)continue;
        if(view.ratio<.67)far[k]++;
        else if(Math.abs(view.ratio-1)<.05)near[k]++;
      }
    }
  }
  const conflicts=[];
  for(const {m,ids,far,near} of probes){
    let blocked=0,matched=0;
    const cells=new Set();
    for(let k=0;k<ids.length;k++){
      if(near[k]>=2)matched++;
      if(far[k]<3||near[k]>=2)continue;
      const i=2*ids[k];
      cells.add(Math.floor(6*m.uv[i])+6*Math.floor(4*m.uv[i+1]));
      blocked++;
    }
    // Never discard a whole reference for an isolated silhouette or a
    // disputed thin feature. The raw mesh stays available for inspection.
    if(cells.size>=4&&blocked>ids.length*.10&&matched<ids.length*.50)
      conflicts.push({index:m.index,samples:ids.length,blocked,matched,zones:cells.size});
  }
  return conflicts;
}

// Keep the original component coordinates. A camera looking into the next
// room can share a neighbourhood with both passes, never with another group.
export function fuseSurface(group,stations,side=800){
  if(group.length<3||group.length>40||!stations?.length||group.some(m=>m.visualOnly||!m.transform||
    !m.count||m.count>65535||m.observed?.length!==m.count||!m.triangles?.length||!m.uv))return;
  const radii=new Map(group.map(m=>[m,depthScale(m)]));
  if(group.some(m=>!(radii.get(m)>0)))return;
  const limit=side<=608?4:6,cache=new Map(),selected=new Map(),out=[];
  function read(m){
    let data=cache.get(m);
    if(data)cache.delete(m);
    else{
      if(cache.size>=limit+1)cache.delete(cache.keys().next().value);
      data=projection(m);
    }
    cache.set(m,data);
    return data;
  }
  const deferred=disputedViews(group,radii,read);
  if(deferred.length)group=group.filter(m=>!deferred.some(d=>d.index===m.index));
  // Do not extrapolate a nearby patch to a remote station.
  if(group.length<3||stations.some(s=>!group.some(m=>distance(s,m)<=.45*radii.get(m))))return;
  // Prefer the most complete measured reference. Stable ties make ownership
  // independent of asynchronous camera completion order.
  const score=new Map(group.map(m=>[m,m.measured??m.observed.reduce((a,b)=>a+b,0)]));
  const ordered=group.slice().sort((a,b)=>Number(!!b.detailPatch)-Number(!!a.detailPatch)||
    score.get(b)-score.get(a)||a.index-b.index);
  for(const view of ordered){
    const nearby=[],basis=view.transform.basis;
    const radius=radii.get(view);
    for(const m of ordered){
      if(view===m||view.index===m.index)continue;
      const baseline=distance(m,view);
      if(baseline>Math.min(radius,radii.get(m))*.72||baseline<radius*.001)continue;
      const facing=basis.reduce((sum,row,k)=>sum+row[2]*m.transform.basis[k][2],0);
      if(facing>.35)nearby.push({m,score:facing/(1+baseline/radius)});
    }
    const peers=[];
    for(const {m} of nearby.sort((a,b)=>b.score-a.score)){
      if(peers.some(other=>distance(m,other)<radius*.001))continue;
      peers.push(m);
      if(peers.length===limit)break;
    }
    const patch=consolidate(view,peers,read,selected);
    if(patch)out.push(patch);
  }
  if(!out.length||!out.some(p=>p.corroborated)&&group.some(m=>score.get(m)))return;
  if(deferred.length)out[0].deferred=deferred;
  return out;
}

// Retriangulate only the interior of closed, nearly planar fans. Leave all
// boundary vertices, colour seams, changing evidence and thin rims in place.
// Reuse a real vertex and its UV instead of inventing a midpoint.
function reduceFaces(view,kept,passes){
  const {count,triangles:input,observed,uv,positions:p,transform:{basis:r,offset:o}}=view;
  if(view.detailPatch||count<4096)return input;
  const depth=new Float32Array(count),t=input.slice(),head=new Int32Array(count),next=new Int32Array(t.length);
  const ring=new Int32Array(12),outer=new Int32Array(12),mark=new Uint8Array(count);
  const area=(a,b,c)=>(uv[2*b]-uv[2*a])*(uv[2*c+1]-uv[2*a+1])-(uv[2*c]-uv[2*a])*(uv[2*b+1]-uv[2*a+1]);
  const adjacent=(j,k)=>t[j-j%3+(j%3+k)%3];
  for(let i=0;i<count;i++){
    depth[i]=1/((o[0]-p[3*i])*r[0][2]+(o[1]-p[3*i+1])*r[1][2]+(o[2]-p[3*i+2])*r[2][2]);
  }
  for(let pass=0;pass<passes;pass++){
    head.fill(-1);mark.fill(0);
    for(let j=0;j<t.length;j+=3)if(kept[j/3]){
      for(let h=j;h<j+3;h++){next[h]=head[t[h]];head[t[h]]=h;}
    }
    let changes=0;
    vertex:for(let i=0;i<count;i++){
      if(mark[i]||head[i]<0)continue;
      let size=0,far=0;
      for(let j=head[i];j>=0;j=next[j]){
        const a=adjacent(j,1),b=adjacent(j,2);
        if(size===12||observed[a]!==observed[i]||observed[b]!==observed[i])continue vertex;
        far=Math.max(far,Math.abs(depth[a]-depth[i]),Math.abs(depth[b]-depth[i]));
        ring[size]=j;outer[size++]=a;
      }
      if(size<4||far>.012*depth[i])continue;
      // Every spoke must have one incident face on either side. A missing
      // neighbour marks a contour or hole and rules out this contraction.
      for(let k=0;k<size;k++){
        const b=adjacent(ring[k],2);
        let n=0;
        for(let q=0;q<size;q++)if(outer[q]===b)n++;
        if(n!==1)continue vertex;
      }
      candidate:for(let q=0;q<size;q++){
        const h=outer[q];
        for(let k=0;k<size;k++){
          const a=outer[k],b=adjacent(ring[k],2);
          if(h===a||h===b)continue;
          const signed=area(i,a,b),after=area(h,a,b);
          if(!(after/signed>.15))continue candidate;
          // Inverse axial depth varies linearly over a projected plane.
          // Reject a diagonal even across a shallow ridge if it bends it.
          const z=(depth[h]*signed+depth[a]*area(h,i,b)+depth[b]*area(h,a,i))/after;
          if(Math.abs(z-depth[i])>.002*depth[i])continue candidate;
        }
        for(let k=0;k<size;k++){
          const j=ring[k],a=outer[k],b=adjacent(j,2);
          mark[a]=1;
          if(h===a||h===b)kept[Math.floor(j/3)]=0;
          else t[j]=h;
        }
        changes++;break;
      }
    }
    if(changes<count*.015)break;
  }
  return t;
}
