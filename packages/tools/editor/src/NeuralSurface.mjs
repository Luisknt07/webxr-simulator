// Neural depth augments a *copy* of an object. Only original PLY samples
// calibrate the cameras. Neither a smoothed vertex nor a repair can vote.
import {openEdges,indexBorders,roomPatch} from './RoomSurface.mjs';
import {project} from './ScanMesh.mjs';
import {calibrateDisparity} from '../../../scene-capture/GuidedDepth.mjs';

export function calibrateView(mesh,samples,view,prediction,image){
  if(!prediction||!image)return;
  const {map,w,h}=prediction;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<8||h<8||w>640||h>640||map?.length!==w*h)return;
  const anchors=new Float32Array(w*h);
  project({...mesh,positions:samples.position},view,1,(_,u,v,d)=>{
    const i=Math.floor(v*h)*w+Math.floor(u*w);
    anchors[i]=Math.max(anchors[i],mesh.scale/d);
  });
  const prior=calibrateDisparity(map,anchors,w,h);
  if(!prior)return;
  const {pos,right,up,lens}=view;
  const eye=pos.map((v,i)=>(v-mesh.center[i])/mesh.scale);
  const [a,b,c]=up,[x,y,z]=right;
  const forward=[b*z-c*y,c*x-a*z,a*y-b*x];
  return {...prior,w,h,eye,forward,right,up,lens,image};
}

const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const minus=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const norm=a=>Math.sqrt(dot(a,a));
const vertex=(p,i)=>[p[i*3],p[i*3+1],p[i*3+2]];
const midpoint=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const rgbError=(a,b)=>((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2)/3;

// Check a local point against an independent depth map. Do not interpolate
// across a depth step, a conflicting observation or an image boundary.
function observation(field,point,step,room=false){
  const {eye,forward,right,up,lens,depth,anchors,image,w,h}=field;
  const ray=minus(point,eye),z=dot(ray,forward);
  if(z<=0)return;
  const u=.5+.5*dot(ray,right)/(z*lens[0]),v=.5-.5*dot(ray,up)/(z*lens[1]);
  const x=u*w-.5,y=v*h-.5;
  if(!(x>=0&&y>=0&&x<w-1&&y<h-1))return;
  const i=Math.floor(x),j=Math.floor(y),k=j*w+i;
  const a=depth[k],b=depth[k+1],c=depth[k+w],d=depth[k+w+1];
  const near=Math.max(anchors[k],anchors[k+1],anchors[k+w],anchors[k+w+1]);
  // A camera seeing behind the candidate is evidence of free space.
  // A nearer foreground merely hides it from this particular view.
  if(room){
    const far=z+Math.max(step*2.25,z*.035);
    if(near>0&&near*far<1)return null;
    if(!near&&Math.min(a,b,c,d)>0&&Math.max(a,b,c,d)*far<1)return null;
  }
  if(!(Math.min(a,b,c,d)*1.07>Math.max(a,b,c,d)))return;
  if(near>0&&Math.abs(1/near-z)>Math.max(step*2.25,z*.015))return;
  const top=a+(b-a)*(x-i),bottom=c+(d-c)*(x-i);
  const delta=1/(top+(bottom-top)*(y-j))-z;
  if(Math.abs(delta)>Math.min(.06*z,step*2.5+z*.012))return;
  const pixel=4*(Math.floor(v*image.height)*image.width+Math.floor(u*image.width));
  const data=image.data;
  if(data[pixel+3]<250)return;
  const rgb=[data[pixel],data[pixel+1],data[pixel+2]];
  return {ray,z,delta,rgb,quality:image.width/(z*lens[0]*(1+Math.abs(delta)/step))};
}

// Require parallax, colour and consistent signed residuals in two views.
// A repeated photo or a pure rotation cannot confirm a new vertex.
function consensus(fields,p,base,step,room=false){
  const votes=[];
  for(const field of fields){
    const v=observation(field,p,step,room);
    if(v===null)return;
    if(v)v.field=field;
    if(v&&rgbError(v.rgb,base)<62**2)votes.push(v);
  }
  let score=0,pair;
  for(let i=0;i<votes.length;i++)for(let j=0;j<i;j++){
    const a=votes[i],b=votes[j];
    const cos=dot(a.ray,b.ray)/(norm(a.ray)*norm(b.ray));
    if(cos>.99985||cos<.42)continue;
    const diff=rgbError(a.rgb,b.rgb);
    if(diff>36**2||Math.abs(a.delta-b.delta)>2*step+.008*Math.min(a.z,b.z))continue;
    const value=(a.quality+b.quality)/(1+diff/350);
    if(value>score){
      score=value;
      const t=a.quality/(a.quality+b.quality);
      const rgb=a.rgb.map((v,k)=>Math.round(t*v+(1-t)*b.rgb[k]));
      pair={rgb,views:[a.field,b.field]};
    }
  }
  return pair;
}

function boundaries(mesh,limit){
  const triangles=mesh.triangles,n=mesh.positions.length/3,edges=openEdges(mesh);
  // Traverse each rim with the winding of the missing faces. Skip
  // branches, open chains and large contours instead of capping a scan.
  const next=new Map(),seen=new Set(),rings=[];
  for(const [key,c] of edges){
    const a=Math.floor(key/n),b=key%n;
    next.set(b,next.has(b)?null:[a,c]);
  }
  for(const start of next.keys()){
    if(seen.has(start))continue;
    let i=start;
    const ring=[];
    while(next.get(i)&&!seen.has(i)){
      seen.add(i);
      const [j,k]=next.get(i);
      if(ring.length<=limit)ring.push([i,j,k]);
      i=j;
    }
    if(i===start&&ring.length>=3&&ring.length<=limit)rings.push(ring);
  }
  const occupied=new Set();
  for(let i=0;i<triangles.length;i+=3)for(let j=0;j<3;j++){
    const a=triangles[i+j],b=triangles[i+(j+1)%3];
    if(next.has(a)&&next.has(b))occupied.add(Math.min(a,b)*n+Math.max(a,b));
  }
  return {rings,borders:next.keys(),connected:(a,b)=>occupied.has(Math.min(a,b)*n+Math.max(a,b))};
}

// Triangulate a simple concave contour in its tangent plane. Reject
// crossings, existing interior edges and slivers. Picking the shortest
// legal diagonal keeps the depth probes close to the supporting rim.
function partition(rim,normal,connected,room=false){
  const ids=rim.map((_,i)=>i),pieces=[];
  // Project once. Testing ears on a long architectural boundary must
  // not allocate new vectors inside the innermost search loop.
  const axis=normal.map(Math.abs).indexOf(Math.max(...normal.map(Math.abs)));
  const u=(axis+1)%3,v=(axis+2)%3;
  const x=rim.map(p=>p[u]-p[axis]*normal[u]/normal[axis]);
  const y=rim.map(p=>p[v]-p[axis]*normal[v]/normal[axis]);
  const orient=(i,j,k)=>normal[axis]*((x[j]-x[i])*(y[k]-y[i])-(x[k]-x[i])*(y[j]-y[i]));
  const turns=(a,b,c,d)=>orient(a,b,c)*orient(a,b,d)<0;
  const n=ids.length;
  for(let i=0;i<n;i++)for(let j=i+2;j<n;j++){
    const a=(i+1)%n,b=(j+1)%n;
    if(b!==i&&turns(i,a,j,b)&&turns(j,b,i,a))return;
  }
  while(ids.length>3){
    let best,at,cost=Infinity;
    for(let q=0;q<ids.length;q++){
      const a=ids[(q+ids.length-1)%ids.length],b=ids[q],c=ids[(q+1)%ids.length];
      const area=orient(a,b,c);
      if(area<=1e-10||connected(a,c))continue;
      const d=norm(minus(rim[a],rim[c]));
      if(d>=cost||area<(room? .001 : .02)*d*d)continue;
      if(ids.some(k=>k!==a&&k!==b&&k!==c&&orient(a,b,k)>=-1e-10&&orient(b,c,k)>=-1e-10&&orient(c,a,k)>=-1e-10))continue;
      cost=d;best=[a,b,c];at=q;
    }
    if(!best)return;
    pieces.push(best);
    ids.splice(at,1);
  }
  if(orient(...ids)<=1e-10)return;
  pieces.push(ids);
  return pieces;
}

function average(values){
  return [0,1,2].map(k=>values.reduce((s,p)=>s+p[k],0)/values.length);
}

// A missing region along a silhouette is deliberately left open. A hole
// must be compact, have a coherent normal and have support across the
// entire interior. One rejected sector cancels the whole repair.
function patch(mesh,ring,fields,inside,connected,context){
  const {positions:p,colors,step}=mesh;
  const rim=ring.map(([i])=>vertex(p,i)),center=average(rim);
  const normal=[0,0,0],adjacent=[],areas=[];
  let radius=0,perimeter=0;
  for(const [i,j,k] of ring){
    const a=minus(vertex(p,i),center),b=minus(vertex(p,j),center),c=minus(vertex(p,k),center);
    const area=cross(a,b),edge=minus(b,a);
    adjacent.push(cross(minus(c,a),edge));areas.push(area);
    radius=Math.max(radius,norm(a));perimeter+=norm(edge);
    for(let t=0;t<3;t++)normal[t]+=area[t];
  }
  const length=norm(normal);
  if(length<step*step*.22||(!context&&radius>Math.min(.09,step*9))||length<perimeter**2*.023||inside.intersectsCut?.(rim))return;
  for(let k=0;k<3;k++)normal[k]/=length;
  if(rim.some(p=>Math.abs(dot(minus(p,center),normal))>step*1.6))return;
  if(adjacent.filter(a=>dot(a,normal)>.1*norm(a)).length<ring.length*.75)return;
  if(context){
    return roomPatch({mesh,ring,rim,center,radius,normal,area:length/2,context,inside,
      vote:(point,color)=>consensus(fields,point,color,step,true),
      triangulate:()=>partition(rim,normal,(a,b)=>connected(ring[a][0],ring[b][0]),true)});
  }
  const star=areas.every(a=>dot(a,normal)>step*step*.001);
  const pieces=star?[ring.map((_,i)=>i)]:partition(rim,normal,(a,b)=>connected(ring[a][0],ring[b][0]));
  if(!pieces)return;
  const result=[];
  for(const piece of pieces){
    const ids=piece.map(i=>ring[i][0]);
    const mid=average(piece.map(i=>rim[i])),tint=average(ids.map(i=>vertex(colors,i)));
    const check=consensus(fields,mid,tint,step);
    if(!check)return;
    // A bias shared by both depth maps can pass consensus. Let the
    // observed rim set the curvature, never the absolute monocular offset.
    // For a quadratic profile, half the tangent extrapolation estimates
    // the rise from the chord. Ignore grazing and inconsistent neighbours.
    const slopes=[];
    if(star)for(const [i,n] of adjacent.entries()){
      const den=dot(n,normal);
      if(den>.8*norm(n))slopes.push(dot(n,minus(rim[i],mid))/den);
    }
    slopes.sort((a,b)=>a-b);
    const half=slopes.length>>1;
    const rise=slopes.length>=.75*rim.length?(slopes[half]+slopes[slopes.length-1-half])*.25:0;
    const limit=Math.min(step*.08,radius*.1);
    const shift=Math.max(-limit,Math.min(limit,rise));
    const point=mid.map((v,k)=>v+shift*normal[k]);
    if(!inside(...point))return;
    for(let q=0;q<ids.length;q++){
      const i=ids[q],j=ids[(q+1)%ids.length],a=vertex(p,i),b=vertex(p,j);
      const base=midpoint(vertex(colors,i),vertex(colors,j));
      const steps=Math.ceil(Math.max(norm(minus(a,b)),norm(minus(a,point)))/(step*.65));
      for(let k=1;k<steps;k++){
        const t=k/steps;
        if(!inside(...a.map((v,l)=>v+(point[l]-v)*t))||!inside(...a.map((v,l)=>v+(b[l]-v)*t)))return;
        if(k%3===0&&!consensus(fields,a.map((v,l)=>v+(point[l]-v)*t),tint,step))return;
      }
      const sector=midpoint(point,midpoint(a,b));
      if(!inside(...sector)||!consensus(fields,sector,midpoint(base,tint),step))return;
    }
    result.push({ids,point,tint,rgb:check.rgb});
  }
  return result;
}

// Refine both faces sharing an edge together. Original vertices stay
// fixed. A depth difference common to both endpoints is a registration
// bias, not relief. Only agreeing, local changes can bend the midpoint.
function detail(a,b,c,d,tint,fields,step,inside,photos,room){
  const edge=minus(b,a),length=norm(edge);
  if(length<step*.55)return;
  const n=cross(edge,minus(c,a)),m=cross(minus(d,a),edge);
  const u=norm(n),v=norm(m);
  if(Math.min(u,v)<.14*length*length||dot(n,m)<.68*u*v)return;
  const mid=midpoint(a,b);
  if(!inside(...mid)||inside.intersectsCut?.([a,b]))return;
  const vote=consensus(fields,mid,tint,step);
  if(!vote)return;
  const {views,rgb}=vote;
  const normal=n.map((x,i)=>(x+m[i])/(u+v));
  const limit=Math.min(step*.18,.12*Math.min(u,v)/length,.15*length);
  let amount=0,sign=0,agree=true;
  const contrast=[];
  for(const field of views){
    const left=observation(field,a,step),right=observation(field,b,step);
    const z=observation(field,mid,step);
    if(!left||!right||!z){agree=false;break;}
    if(room&&photos)contrast.push(z.rgb.map((v,i)=>v-.5*(left.rgb[i]+right.rgb[i])));
    const residual=z.delta-.5*(left.delta+right.delta);
    const delta=residual*dot(field.forward,normal);
    if(Math.abs(delta)<step*.002||(sign&&delta*sign<=0))agree=false;
    amount+=.5*delta;sign=Math.sign(delta);
  }
  // A change of exposure is not texture. Only add local photo contrast
  // which has the same sign in both images, avoiding a dotted surface.
  if(room)for(let i=0;i<3;i++){
    const a=contrast[0]?.[i],b=contrast[1]?.[i];
    const value=a*b>0?Math.sign(a)*Math.min(20,Math.abs(a),Math.abs(b)):0;
    rgb[i]=Math.round(Math.max(0,Math.min(255,tint[i]+value)));
  }
  amount=agree?Math.max(-limit,Math.min(limit,amount)):0;
  if(Math.abs(amount)<step*.012)amount=0;
  if(!amount&&(!photos||rgbError(rgb,tint)<5**2))return;
  const p=mid.map((x,k)=>x+normal[k]*amount);
  if(inside(...p))return {p,color:photos?rgb:tint.map(Math.round),relief:amount!==0};
}

function subdivide(mesh,fields,inside,photos,add,report,room){
  const {positions:p,colors,triangles:t,step}=mesh;
  const n=p.length/3,edges=new Map(),out=[];
  const key=(a,b)=>Math.min(a,b)*n+Math.max(a,b);
  for(let i=0;i<t.length;i+=3)for(let j=0;j<3;j++){
    const a=t[i+j],b=t[i+(j+1)%3],c=t[i+(j+2)%3],k=key(a,b);
    if(!edges.has(k)){edges.set(k,-1-c);continue;}
    const d=-1-edges.get(k);
    edges.delete(k);
    if(report.details>=90000)continue;
    const tint=midpoint(vertex(colors,a),vertex(colors,b));
    const candidate=detail(vertex(p,a),vertex(p,b),vertex(p,c),vertex(p,d),tint,fields,step,inside,photos,room);
    if(!candidate)continue;
    edges.set(k,add(candidate.p,candidate.color,1));
    report.details++;
    if(candidate.relief)report.relief++;
  }
  // Transition templates for one, two and three split edges. Every
  // inserted vertex has one index shared by both neighbouring triangles.
  for(let i=0;i<t.length;i+=3){
    const a=t[i],b=t[i+1],c=t[i+2];
    const x=edges.get(key(a,b))>=0,y=edges.get(key(b,c))>=0,z=edges.get(key(c,a))>=0;
    const count=Number(x)+Number(y)+Number(z);
    if(!count){out.push(a,b,c);continue;}
    const j=count===1?(x?0:y?1:2):(!x?1:!y?2:0);
    const l=t[i+j],r=t[i+(j+1)%3],s=t[i+(j+2)%3];
    const f=edges.get(key(l,r)),g=edges.get(key(r,s)),h=edges.get(key(s,l));
    if(count===1)out.push(l,f,s,f,r,s);
    else if(count===2)out.push(l,f,s,f,r,g,f,g,s);
    else out.push(l,f,h,f,r,g,h,g,s,f,g,h);
  }
  return out;
}

export function repairMesh(mesh,calibrations,inside,photos=true,route){
  const fields=calibrations.filter(f=>f&&f.checks>=40&&f.median<.035&&f.p90<.10);
  const report={views:fields.length,checks:fields.reduce((n,v)=>n+v.checks,0),holes:0,details:0,relief:0};
  if(fields.length<2||mesh.positions.length/3>160000)return {...mesh,report};
  const xyz=Array.from(mesh.positions),rgb=Array.from(mesh.colors);
  const source=new Array(xyz.length/3).fill(0);
  const add=(p,color,tag)=>{
    xyz.push(...p);rgb.push(...color);
    return source.push(tag)-1;
  };
  const indices=subdivide(mesh,fields,inside,photos,add,report,!!route);
  const {rings,borders,connected}=boundaries(mesh,route?384:96);
  let context;
  if(route){
    const path=route.map(eye=>eye.map((x,i)=>(x-mesh.center[i])/mesh.scale));
    const heights=(path.length?path:fields.map(f=>f.eye)).map(p=>p[1]).sort((a,b)=>a-b);
    context={path,eyeY:heights[heights.length>>1],overlap:indexBorders(mesh,borders),budget:180000,remaining:45000};
    report.room={wall:0,floor:0,ceiling:0,inclined:0,area:0,limited:false};
  }
  for(const ring of rings){
    if(context&&(context.budget<=0||context.remaining<=0)){report.room.limited=true;break;}
    const proposal=patch(mesh,ring,fields,inside,connected,context);
    if(!proposal)continue;
    if(context){
      const {ids,faces,added,type,area}=proposal;
      const map=ids.concat(added.map(v=>add(v.p,photos?v.rgb:v.tint.map(Math.round),2)));
      for(const i of faces)indices.push(map[i]);
      report.room[type]++;
      report.room.area+=area;
      context.remaining-=added.length;
      report.holes++;
      continue;
    }
    for(const {point,tint,rgb:color,ids} of proposal){
      const k=add(point,photos?color:tint.map(Math.round),2);
      for(let i=0;i<ids.length;i++)indices.push(ids[i],ids[(i+1)%ids.length],k);
    }
    report.holes++;
  }
  const Index=source.length>=65535?Uint32Array:Uint16Array;
  return {...mesh,report,positions:Float32Array.from(xyz),colors:Uint8Array.from(rgb),
    triangles:Index.from(indices),origin:Uint8Array.from(source)};
}
