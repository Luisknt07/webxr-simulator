// Directed half-edges without an incident opposite face. Use the same
// definition for recovery and for inspection after manual brush edits.
export function openEdges(mesh){
  const triangles=mesh.triangles,n=mesh.positions.length/3,edges=new Map();
  for(let i=0;i<triangles.length;i+=3)for(let j=0;j<3;j++){
    const a=triangles[i+j],b=triangles[i+(j+1)%3];
    if(!edges.delete(b*n+a))edges.set(a*n+b,triangles[i+(j+2)%3]);
  }
  return edges;
}

export function borderSegments(mesh){
  const edges=openEdges(mesh),n=mesh.positions.length/3;
  const indices=new Uint32Array(edges.size*2);
  let i=0;
  for(const key of edges.keys()){
    indices[i++]=Math.floor(key/n);indices[i++]=key%n;
  }
  return indices;
}

// Conforming triangulation for a missing planar region in a scan. All tests
// run on the original mesh. A failed proposal leaves no partial triangles.
const mix=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);

// Project onto an orthonormal basis in the plane, preserving winding.
function flatten(normal,center){
  const [x,y,z]=normal,d=Math.hypot(x,y);
  const [a,b,c]=d>1e-6?[-y/d,x/d,0]:[1,0,0];
  const u=y*c-z*b,v=z*a-x*c,w=x*b-y*a;
  return p=>{
    const i=p[0]-center[0],j=p[1]-center[1],k=p[2]-center[2];
    return [i*a+j*b+k*c,i*u+j*v+k*w,i*x+j*y+k*z];
  };
}
function contains(rim,x,y){
  let odd=false;
  for(let i=0,j=rim.length-1;i<rim.length;j=i++){
    const [a,b]=rim[i],[c,d]=rim[j];
    if((b>y)!==(d>y)&&x<a+(c-a)*(y-b)/(d-b))odd=!odd;
  }
  return odd;
}

// An island in a hole is not missing geometry. Index the measured boundary
// positions once per room instead of rescanning the whole cloud per patch.
export function indexBorders(mesh,borders){
  const p=mesh.positions,step=Math.max(mesh.step*5,.04),size=Math.ceil(2/step)+2;
  const cell=x=>Math.floor((x+1)/step);
  const key=(i,j,k)=>(i*size+j)*size+k;
  const bins=new Map();
  for(const i of borders){
    const id=key(cell(p[3*i]),cell(p[3*i+1]),cell(p[3*i+2]));
    if(!bins.has(id))bins.set(id,[]);
    bins.get(id).push(i);
  }
  return (center,radius,project,polygon,ignore)=>{
    const [a,b,c]=center.map(v=>cell(v-radius)),[x,y,z]=center.map(v=>cell(v+radius));
    for(let i=a;i<=x;i++)for(let j=b;j<=y;j++)for(let k=c;k<=z;k++){
      const bucket=bins.get(key(i,j,k));
      if(!bucket)continue;
      for(const index of bucket)if(!ignore.has(index)){
        const [u,v,h]=project(p.subarray(index*3,index*3+3));
        if(Math.abs(h)<mesh.step*1.5&&contains(polygon,u,v))return true;
      }
    }
    return false;
  };
}

// Test camera travel separately from image agreement. A trajectory crossing
// the proposed face can indicate a passage even with two misleading depth maps.
function crosses(path,project,polygon){
  let last;
  for(const eye of path){
    const next=project(eye);
    if(last&&next[2]*last[2]<=0&&last[2]!==next[2]){
      const t=last[2]/(last[2]-next[2]);
      if(contains(polygon,last[0]+t*(next[0]-last[0]),last[1]+t*(next[1]-last[1])))return true;
    }
    last=next;
  }
  return false;
}

export function roomPatch({mesh,ring,rim,center,radius,normal,area,context,inside,vote,triangulate}){
  const {step,colors}=mesh;
  if(radius>Math.min(.36,step*52)||area>.18||area<=0)return;
  const project=flatten(normal,center),polygon=rim.map(project);
  if(polygon.reduce((s,p)=>s+p[2]*p[2],0)>ring.length*(step*.6)**2)return;
  const ids=ring.map(edge=>edge[0]),n=ids.length;
  if(crosses(context.path,project,polygon)||
     context.overlap(center,radius+step*2,project,polygon,new Set(ids)))return;

  // The volume clip, visibility and depth votes also apply between vertices.
  // We examine many small triangles rather than testing one large fan at
  // its centre. New positions follow the plane and taper to the original rim.
  const points=rim.slice(),added=[],tints=ids.map(i=>Array.from(colors.subarray(i*3,i*3+3)));
  function check(point,tint){
    if(--context.budget<0||!inside(...point))return;
    return vote(point,tint);
  }
  function insert(point,tint){
    if(added.length>=8192||added.length>=context.remaining)return;
    const h=project(point)[2];
    const p=point.map((v,k)=>v-.55*h*normal[k]);
    const proof=check(p,tint);
    if(!proof)return;
    added.push({p,tint,rgb:proof.rgb});
    tints.push(tint);
    return points.push(p)-1;
  }

  // Bisect the longest edge. Both incident faces must split it, using
  // exactly the same new vertex. Original rim edges are never split.
  const triangles=triangulate();
  if(!triangles)return;
  const split=new Map(),faces=[];
  const boundary=(a,b)=>a<n&&b<n&&(Math.abs(a-b)===1||Math.abs(a-b)===n-1);
  const edge=(a,b)=>Math.min(a,b)*10000+Math.max(a,b);
  while(triangles.length){
    const [a,b,c]=triangles.pop();
    let longest=step*2.2,side;
    for(const triple of [[a,b,c],[b,c,a],[c,a,b]]){
      const [i,j]=triple;
      if(boundary(i,j))continue;
      const len=distance(points[i],points[j]);
      if(len>longest){side=triple;longest=len;}
    }
    if(side){
      const [i,j,k]=side,id=edge(i,j);
      if(!split.has(id)){
        const index=insert(mix(points[i],points[j]),mix(tints[i],tints[j]));
        if(index===undefined)return;
        split.set(id,index);
      }
      const m=split.get(id);
      triangles.push([i,m,k],[m,j,k]);
      continue;
    }
    const mid=points[a].map((v,k)=>(v+points[b][k]+points[c][k])/3);
    const tint=tints[a].map((v,k)=>(v+tints[b][k]+tints[c][k])/3);
    if(a<n&&b<n&&c<n){
      const d=insert(mid,tint);
      if(d===undefined)return;
      faces.push(a,b,d,b,c,d,c,a,d);
    }else{
      if(!check(mid,tint))return;
      faces.push(a,b,c);
    }
  }
  if(!added.length)return;
  const height=context.eyeY-center[1];
  const type=Math.abs(normal[1])>.85&&Math.abs(height)>2*step?(height>0?'floor':'ceiling'):
    Math.abs(normal[1])<.32?'wall':'inclined';
  return {added,faces,ids,type,area};
}
