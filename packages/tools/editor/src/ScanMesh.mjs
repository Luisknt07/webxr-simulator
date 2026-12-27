// Local, open surface reconstruction in the selection's own unit frame.
// There is no "outside" value in unsupported cells. In particular, missing
// samples cannot produce a cap on a clipped edge or the back of an object.
import cloud from '../../../project-model/shared/point-cloud.cjs';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const fail=()=>{throw Error('Falta una superficie continua. Amplía la selección o añade vistas de esa zona.');};

// Bounded spatial buckets for local spacing and unorganised, plain XYZ data.
// Keep the same physical neighbourhood for every triangle, independent of
// the renderer's point budget and the order in which tiles arrived.
function neighbourhood(position){
  const n=position.length/3,bins=clamp(Math.round(Math.sqrt(n)/3),6,96);
  const side=bins+2,plane=side*side,head=new Int32Array(side*plane).fill(-1),link=new Int32Array(n);
  const cell=x=>1+clamp(Math.floor((x+.5)*bins),0,bins-1);
  const key=i=>cell(position[3*i])+side*cell(position[3*i+1])+plane*cell(position[3*i+2]);
  for(let i=0;i<n;i++){
    const k=key(i);link[i]=head[k];head[k]=i;
  }
  const offsets=[0];
  for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)for(let c=-1;c<=1;c++)
    if(a||b||c)offsets.push(a+b*side+c*plane);
  function visit(i,fn){
    const k=key(i);let budget=256;
    for(const off of offsets)for(let j=head[k+off];j>=0;j=link[j]){
      if(--budget===0)return;
      if(i===j)continue;
      const x=position[3*j]-position[3*i],y=position[3*j+1]-position[3*i+1],z=position[3*j+2]-position[3*i+2];
      const d=x*x+y*y+z*z;
      if(d>1e-14)fn(x,y,z,d);
    }
  }
  const gaps=[];
  for(let i=0;i<n;i+=Math.ceil(n/4096)){
    let first=Infinity,second=Infinity,third=Infinity;
    visit(i,(_x,_y,_z,d)=>{
      if(d<first){third=second;second=first;first=d;}
      else if(d<second){third=second;second=d;}
      else if(d<third)third=d;
    });
    if(Number.isFinite(third))gaps.push(Math.sqrt(third));
  }
  if(gaps.length<Math.min(n,200)*.4)fail();
  gaps.sort((a,b)=>a-b);
  return {visit,gap:gaps[gaps.length>>1]};
}

// Approximate the minor direction from the best conditioned cofactor of
// the weighted scatter matrix. Reject lines and volumetric noise.
function fitNormal(visit,i,r){
  let xx=0,xy=0,xz=0,yy=0,yz=0,zz=0,total=0;
  visit(i,(x,y,z,d)=>{
    if(d>=r*r)return;
    const w=1-d/(r*r);
    xx+=w*x*x;xy+=w*x*y;xz+=w*x*z;yy+=w*y*y;yz+=w*y*z;zz+=w*z*z;total++;
  });
  const a=yy*zz-yz*yz,b=xx*zz-xz*xz,c=xx*yy-xy*xy,m=Math.max(a,b,c),trace=xx+yy+zz;
  if(total<4||m<=.006*trace*trace||xx*a+xy*(yz*xz-xy*zz)+xz*(xy*yz-yy*xz)>.08*trace*m)return;
  if(a===m)return [a,xz*yz-xy*zz,xy*yz-xz*yy];
  if(b===m)return [xz*yz-xy*zz,b,xy*xz-xx*yz];
  return [xy*yz-xz*yy,xy*xz-xx*yz,c];
}

function tangentNormal(g,i){
  // The scanner stores its thin, third axis as the normal of each splat.
  const j=i*8;
  if(!(g[j+2]<.8*Math.min(g[j],g[j+1])&&g[j+3]>.12))return;
  const w=g[j+4],x=g[j+5],y=g[j+6],z=g[j+7],d=w*w+x*x+y*y+z*z;
  if(d>1e-10)return [2*(x*z+w*y),2*(y*z-w*x),d-2*(x*x+y*y)];
}

function fieldOf(samples,detail,cameras){
  const {position:p,color,gaussian}=samples,n=p.length/3;
  if(n<24)fail();
  const {visit,gap}=neighbourhood(p);
  const step=Math.max(1/(detail==='fine'?144:88),gap*(detail==='fine'?.62:.9));
  if(step>.14)fail();
  const [w,h,d]=samples.extent.map(x=>Math.ceil(x/step)+8),size=w*h*d;
  const middle=[(w-1)/2,(h-1)/2,(d-1)/2],stride=[1,w,w*h];
  const floats=()=>new Float32Array(size);
  const distance=floats(),weight=floats(),nx=floats(),ny=floats(),nz=floats();
  const nearest=new Uint32Array(size),best=floats();
  const radius=clamp(2.25*gap/step,2.05,3.4),r2=radius*radius;
  let used=0;
  for(let i=0;i<n;i++){
    const px=p[3*i],py=p[3*i+1],pz=p[3*i+2];
    const oriented=gaussian&&tangentNormal(gaussian,i);
    const normal=oriented||fitNormal(visit,i,3.2*gap);
    if(!normal)continue;
    let [a,b,c]=normal;
    const length=Math.hypot(a,b,c);
    if(!length||!Number.isFinite(length))continue;
    // Orient fitted planes towards a registered camera. For the scanner's
    // signed normals without photos, the third axis points into the scene.
    let side=-1,closest=Infinity;
    if(!oriented)for(const eye of cameras){
      const x=eye[0]-px,y=eye[1]-py,z=eye[2]-pz;
      const range=x*x+y*y+z*z,dot=a*x+b*y+c*z;
      if(range<closest&&dot*dot>.01*range*length*length){side=Math.sign(dot);closest=range;}
    }
    if(!oriented&&closest===Infinity)side=[a,b,c].reduce((u,v)=>Math.abs(u)>Math.abs(v)?u:v)>0?1:-1;
    a*=side/length;b*=side/length;c*=side/length;
    const x=px/step+middle[0],y=py/step+middle[1],z=pz/step+middle[2];
    const confidence=gaussian?clamp(gaussian[8*i+3],.05,1):1;
    used++;
    for(let k=Math.ceil(z-radius);k<=z+radius;k++)for(let j=Math.ceil(y-radius);j<=y+radius;j++){
      const dy=j-y,dz=k-z,yz=dy*dy+dz*dz;
      if(yz>=r2)continue;
      for(let t=Math.ceil(x-radius);t<=x+radius;t++){
        const dx=t-x,range=dx*dx+yz;
        if(range>=r2)continue;
        const v=t+j*w+k*w*h,sd=dx*a+dy*b+dz*c;
        const f=confidence*(1-range/r2)**2/(1+sd*sd);
        distance[v]+=f*sd;weight[v]+=f;
        nx[v]+=a*f;ny[v]+=b*f;nz[v]+=c*f;
        if(f>best[v]){best[v]=f;nearest[v]=i;}
      }
    }
  }
  if(used<20)fail();
  // Reject conflicting orientations and weak isolated votes at the fringe.
  for(let v=0;v<size;v++){
    const s=weight[v];
    if(s<.24||s<best[v]*1.12||nx[v]*nx[v]+ny[v]*ny[v]+nz[v]*nz[v]<.33*s*s)distance[v]=NaN;
    else distance[v]/=s;
  }
  // A sign jump across two unrelated planes can mimic a zero crossing.
  // Require the field to increase in the direction voted by the normals.
  const edges=new Uint8Array(size);
  for(let i=0;i<size;i++){
    const u=distance[i];
    if(Number.isNaN(u))continue;
    for(let axis=0;axis<3;axis++){
      const j=i+stride[axis],v=distance[j];
      if(!(u<0&&v>=0||v<0&&u>=0)||Math.abs(u-v)>1.45)continue;
      const component=axis===0?nx:axis===1?ny:nz;
      const projected=.5*(component[i]/weight[i]+component[j]/weight[j]);
      if(Math.abs(v-u-projected)<.85&&Math.sign(v-u)*projected>-.24)edges[i]|=1<<axis;
    }
  }
  return {w,h,d,stride,step,middle,distance,color,nearest,used,gap,edges};
}

// Surface nets. One shared vertex per active cube, placed at the average
// of signed zero crossings. A quad requires four supported neighbours.
function extract(field,inside){
  const {w,h,d,distance:f,stride,step,middle,color,nearest}=field;
  const ids=new Uint32Array(f.length);
  const xyz=[],rgb=[],faces=[];
  const edges=[];
  for(let a=0;a<3;a++)for(let m=0;m<8;m++)if(!(m&(1<<a))){
    const x=m&1,y=(m>>1)&1,z=m>>2;
    edges.push([x+y*w+z*w*h,a,x,y,z]);
  }
  const length=(i,j)=>(xyz[i*3]-xyz[j*3])**2+(xyz[i*3+1]-xyz[j*3+1])**2+(xyz[i*3+2]-xyz[j*3+2])**2;
  function triangle(i,j,k){
    const x=3*i,y=3*j,z=3*k;
    const a=xyz[y]-xyz[x],b=xyz[y+1]-xyz[x+1],c=xyz[y+2]-xyz[x+2];
    const l=xyz[z]-xyz[x],m=xyz[z+1]-xyz[x+1],n=xyz[z+2]-xyz[x+2];
    if((b*n-c*m)**2+(c*l-a*n)**2+(a*m-b*l)**2<step**4*1e-6)return;
    if(!inside(xyz[x]+(a+l)/3,xyz[x+1]+(b+m)/3,xyz[x+2]+(c+n)/3))return;
    faces.push(i,j,k);
  }
  for(let z=1;z<d-1;z++)for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
    const base=x+w*(y+h*z);
    if(!(field.edges[base]|field.edges[base+1]|field.edges[base+w]|field.edges[base+w+1]|
      field.edges[base+w*h]|field.edges[base+w*h+1]|field.edges[base+w*h+w]))continue;
    let dx=0,dy=0,dz=0,r=0,g=0,b=0,count=0;
    for(let e=0;e<12;e++){
      const edge=edges[e],i=base+edge[0],axis=edge[1],j=i+stride[axis];
      if(!(field.edges[i]&(1<<axis)))continue;
      const u=f[i],v=f[j];
      const t=u/(u-v);
      dx+=edge[2]+(axis===0?t:0);dy+=edge[3]+(axis===1?t:0);dz+=edge[4]+(axis===2?t:0);
      const k=nearest[t<.5?i:j]*3;
      r+=color[k];g+=color[k+1];b+=color[k+2];count++;
    }
    if(!count)continue;
    const px=(x+dx/count-middle[0])*step,py=(y+dy/count-middle[1])*step,pz=(z+dz/count-middle[2])*step;
    if(!inside(px,py,pz))continue;
    const a=xyz.length/3;
    if(a>=360000)throw Error('Hay demasiadas superficies. Reduce la caja o usa el detalle normal.');
    xyz.push(px,py,pz);rgb.push(r/count,g/count,b/count);
    ids[base]=a+1;
    for(let k=0;k<3;k++){
      if(!(field.edges[base]&(1<<k)))continue;
      const u=f[base];
      const s=stride[(k+1)%3],t=stride[(k+2)%3];
      const b=ids[base-(u<0?s:t)]-1,c=ids[base-s-t]-1,d=ids[base-(u<0?t:s)]-1;
      if(b<0||c<0||d<0)continue;
      if(length(a,c)<=length(b,d)){triangle(a,b,c);triangle(a,c,d);}
      else{triangle(a,b,d);triangle(b,c,d);}
    }
  }
  return {xyz,rgb,faces};
}

// A saddle in a grid face may send four quads through one edge. Keep at
// most one triangle in either direction and split disconnected vertex fans.
// Faces touching only at a corner must not turn into a pinched connection.
function splitFans({xyz,rgb,faces}){
  const head=new Int32Array(xyz.length/3).fill(-1),next=new Int32Array(faces.length);
  const parent=new Int32Array(faces.length).fill(-1);
  const after=i=>i%3===2?i-2:i+1;
  function find(a,b){
    for(let i=head[a];i>=0;i=next[i])if(faces[after(i)]===b)return i;
    return -1;
  }
  const root=i=>{
    while(parent[i]>=0){
      if(parent[parent[i]]>=0)parent[i]=parent[parent[i]];
      i=parent[i];
    }
    return i;
  };
  const join=(i,j)=>{const a=root(i),b=root(j);if(a!==b)parent[a]=b;};
  let kept=0;
  for(let j=0;j<faces.length;j+=3){
    const a=faces[j],b=faces[j+1],c=faces[j+2];
    if(find(a,b)>=0||find(b,c)>=0||find(c,a)>=0)continue;
    faces[kept]=a;faces[kept+1]=b;faces[kept+2]=c;
    for(let i=kept;i<kept+3;i++){
      const p=faces[i],q=faces[after(i)],reverse=find(q,p);
      if(reverse>=0){join(i,after(reverse));join(after(i),reverse);}
      next[i]=head[p];head[p]=i;
    }
    kept+=3;
  }
  faces.length=kept;
  const used=new Uint8Array(head.length);
  for(let i=0;i<kept;i++){
    const j=root(i);
    if(parent[j]===-1){
      const a=faces[i];
      if(!used[a]){parent[j]=-2-a;used[a]=1;}
      else{
        parent[j]=-2-xyz.length/3;
        xyz.push(xyz[3*a],xyz[3*a+1],xyz[3*a+2]);rgb.push(rgb[3*a],rgb[3*a+1],rgb[3*a+2]);
      }
    }
    faces[i]=-2-parent[j];
  }
}

// Remove unreferenced vertices even after small components are discarded.
// This keeps the exported pivot and colour data independent of loose debris.
function compact({xyz,rgb,faces},cleanup){
  const total=faces.length;
  splitFans({xyz,rgb,faces});
  const count=xyz.length/3,parent=new Int32Array(count).fill(-1);
  function root(i){
    while(parent[i]>=0){
      if(parent[parent[i]]>=0)parent[i]=parent[parent[i]];
      i=parent[i];
    }
    return i;
  }
  for(let i=0;i<faces.length;i+=3)for(let j=1;j<3;j++){
    let a=root(faces[i]),b=root(faces[i+j]);
    if(a===b)continue;
    if(parent[a]>parent[b])[a,b]=[b,a];
    parent[a]+=parent[b];parent[b]=a;
  }
  const remap=new Int32Array(count).fill(-1),points=[],colors=[],indices=[];
  const minimum=cleanup?clamp(Math.floor(count*.004),12,160):3;
  let components=0;
  for(let i=0;i<count;i++)if(parent[i]<=-minimum)components++;
  for(const i of faces){
    if(-parent[root(i)]<minimum)continue;
    if(remap[i]===-1){
      remap[i]=points.length/3;
      for(let k=0;k<3;k++){
        points.push(xyz[3*i+k]);colors.push(Math.round(rgb[3*i+k]));
      }
    }
    indices.push(remap[i]);
  }
  if(indices.length<36)fail();
  const type=points.length/3>=65535?Uint32Array:Uint16Array;
  return {positions:new Float32Array(points),colors:new Uint8Array(colors),triangles:new type(indices),
    components,removed:(total-indices.length)/3};
}

function smoothMesh(mesh,rounds,inside){
  const {positions:p,triangles:t}=mesh;
  const sums=new Float32Array(p.length),degree=new Uint32Array(p.length/3);
  // An oriented boundary has an unmatched outgoing edge. Freeze its
  // endpoints so a smoothing pass cannot shrink an opening.
  const boundary=new Int32Array(degree.length);
  for(let i=0;i<t.length;i+=3)for(let j=0;j<3;j++){
    const a=t[i+j],b=t[i+(j+1)%3],c=t[i+(j+2)%3];
    degree[a]+=2;boundary[a]^=b^c;
  }
  for(let pass=0;pass<rounds;pass++){
    sums.fill(0);
    for(let i=0;i<t.length;i+=3)for(let j=0;j<3;j++){
      const a=3*t[i+j],b=3*t[i+(j+1)%3],c=3*t[i+(j+2)%3];
      for(let k=0;k<3;k++)sums[a+k]+=p[b+k]+p[c+k];
    }
    for(let i=0;i<degree.length;i++)if(!boundary[i]){
      const j=3*i;
      for(let k=j;k<j+3;k++)sums[k]=.6*p[k]+.4*sums[k]/degree[i];
      if(inside(sums[j],sums[j+1],sums[j+2]))for(let k=j;k<j+3;k++)p[k]=sums[k];
    }
  }
}

// A one-sided pile-up can mean that the detection box cuts through a
// surface. Only suggest an adjustment. Never expand an authored mask.
export function edgeHint(samples,center,scale,{kind,mask,size,yaw,center:origin}){
  if(kind!=='object'||mask?.enabled)return;
  const p=samples.position,n=p.length/3,counts=[0,0,0,0,0,0];
  const a=yaw*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const axes=[[c,0,-s],[0,1,0],[s,0,c]];
  for(let i=0;i<p.length;i+=3){
    const x=p[i]*scale+center[0]-origin[0],y=p[i+1]*scale+center[1]-origin[1],z=p[i+2]*scale+center[2]-origin[2];
    for(let k=0;k<3;k++){
      const axis=axes[k],u=(x*axis[0]+y*axis[1]+z*axis[2])/size[k];
      if(Math.abs(u)>.45)counts[2*k+(u>0?1:0)]++;
    }
  }
  const score=Math.max(...counts),side=counts.indexOf(score),k=side>>1;
  if(score<Math.max(24,n*.095)||score<2*counts[side^1])return;
  const growth=size[k]*.32,sign=side%2?1:-1;
  const patch={size:size.slice(),center:origin.map((v,i)=>v+sign*axes[k][i]*growth/2)};
  patch.size[k]+=growth;
  if(patch.size[k]>4||patch.center.some(x=>Math.abs(x)>2))return;
  return {patch,percent:Math.round(score*100/n),edge:'XYZ'[k]+(sign>0?'+':'−')};
}

// Convert the local, unit-width mesh back to the full cloud frame only
// for clipping and preview. GLB copies keep an independent, centred pivot.
export function meshBounds({center,scale},meta,{volume,clip,cuts}){
  const accept=cloud.volumeFilter(volume);
  const fraction=(v,k)=>clamp(v/Math.max(meta.extent[k],1e-7)+.5,0,1);
  const inside=(x,y,z)=>{
    x=center[0]+x*scale;y=center[1]+y*scale;z=center[2]+z*scale;
    if(!accept(x,y,z))return false;
    const a=fraction(x,0),b=fraction(y,1),c=fraction(z,2);
    const contains=q=>a>=q[0]&&b>=q[1]&&c>=q[2]&&a<=q[3]&&b<=q[4]&&c<=q[5];
    return contains(clip)&&!cuts.some(contains);
  };
  // An explicit narrow cut between probes also prevents a repair.
  if(cuts.length)inside.intersectsCut=points=>{
    const min=[1,1,1],max=[0,0,0];
    for(const p of points)for(let k=0;k<3;k++){
      const v=fraction(center[k]+scale*p[k],k);
      min[k]=Math.min(min[k],v);max[k]=Math.max(max[k],v);
    }
    return cuts.some(box=>min.every((v,k)=>v<=box[k+3]&&max[k]>=box[k]));
  };
  return inside;
}

export function reconstruct(samples,meta,state,eyes=[]){
  const {volume}=state;
  const {detail='fine',smooth=1,cleanup=true}=volume.mesh||{};
  const scale=samples.span/meta.span;
  const center=samples.min.map((v,i)=>(v-meta.min[i])/meta.span+samples.extent[i]*scale/2-meta.extent[i]/2);
  const inside=meshBounds({center,scale},meta,state);
  const cameras=eyes.map(eye=>eye.map((v,i)=>(v-center[i])/scale));
  const field=fieldOf(samples,detail,cameras);
  const mesh=compact(extract(field,inside),cleanup);
  if(smooth)smoothMesh(mesh,smooth,inside);
  return {...mesh,center,scale,step:field.step,used:field.used,samples:samples.count,hint:edgeHint(samples,center,scale,volume)};
}

// Project only calibrated pinhole cameras. Select a few complementary
// views on a bounded sample before decoding any photos.
export function project({center,scale,positions:p},{pos,lens,right,up},stride,visit){
  const [a,b,c]=up,[l,m,n]=right;
  const dx=b*n-c*m,dy=c*l-a*n,dz=a*m-b*l;
  for(let i=0;i<p.length;i+=3*stride){
    const x=p[i]*scale+center[0]-pos[0],y=p[i+1]*scale+center[1]-pos[1],z=p[i+2]*scale+center[2]-pos[2];
    const depth=x*dx+y*dy+z*dz;
    if(depth<=.00001)continue;
    const u=.5+.5*(l*x+m*y+n*z)/(depth*lens[0]),v=.5-.5*(a*x+b*y+c*z)/(depth*lens[1]);
    const edge=Math.min(u,v,1-u,1-v);
    if(edge>.006)visit(i/3,u,v,depth,Math.min(1,edge*10));
  }
}

export function chooseViews(mesh,views,limit=3,distinct=false,paired=false){
  const stride=Math.ceil(mesh.positions.length/12000),selected=[],used=new Uint8Array(Math.ceil(mesh.positions.length/(3*stride)));
  while(selected.length<limit){
    let score=0,best;
    for(const view of views){
      if(selected.includes(view)||distinct&&view.url&&selected.some(s=>s.url===view.url))continue;
      const separation=distinct?selected.reduce((min,s)=>Math.min(min,Math.hypot(...view.pos.map((v,k)=>v-s.pos[k]))/mesh.scale),Infinity):Infinity;
      if(separation<.015)continue;
      let gain=0;
      project(mesh,view,stride,(i,u,v,d,margin)=>{
        // Prefer a second angle on a sector over repeated close-ups.
        const visits=used[i/stride],weight=visits===0?1:(paired&&visits===1? .8 : .12);
        gain+=(.55+.45*margin)*weight*Math.min(3,mesh.scale/(view.lens[0]*d));
      });
      gain*=Math.min(1,.25+separation*3);
      if(gain>score){score=gain;best=view;}
    }
    if(!best)break;
    selected.push(best);
    project(mesh,best,stride,i=>{used[i/stride]++;});
  }
  return selected;
}

// The z minimum is deliberately coarser than the photo. When surfaces
// overlap or colours disagree, retain the original sample. Never include
// the whole source photograph, a crop or camera metadata in the GLB.
export async function refineColors(mesh,views,pixels){
  const rgb=mesh.colors,output=rgb.slice(),best=new Float32Array(rgb.length/3);
  let count=0;
  for(const view of chooseViews(mesh,views)){
    const image=await pixels(view);
    if(!image)continue;
    const {width,height,data}=image;
    const w=Math.ceil(width/4),h=Math.ceil(height/4),near=new Float32Array(w*h).fill(Infinity);
    const cell=(u,v)=>Math.floor(u*width/4)+w*Math.floor(v*height/4);
    project(mesh,view,1,(_,u,v,d)=>{
      const k=cell(u,v);
      if(d<near[k])near[k]=d;
    });
    project(mesh,view,1,(i,u,v,d,margin)=>{
      if(d>near[cell(u,v)]+mesh.scale*mesh.step*1.8)return;
      const k=4*(Math.floor(v*height)*width+Math.floor(u*width)),j=i*3;
      const error=((rgb[j]-data[k])**2+(rgb[j+1]-data[k+1])**2+(rgb[j+2]-data[k+2])**2)/3;
      if(error>55**2||data[k+3]<250)return;
      const consistency=1-error/(55**2);
      const score=consistency*(.65+.35*margin)*width/(d*view.lens[0]);
      if(score<=best[i])return;
      if(!best[i])count++;
      best[i]=score;
      const weight=.85*consistency;
      for(let a=0;a<3;a++)output[j+a]=Math.round(rgb[j+a]*(1-weight)+data[k+a]*weight);
    });
  }
  mesh.colors=output;
  mesh.painted=count;
}
