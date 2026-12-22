// One calibrated coordinate frame for a photographic sweep. The solver runs
// in the scan worker. A track names a real landmark across several images.
import {blockedAt,guardMaterial} from './SurfaceMaterials.mjs';
import {guideGroup,gridColors,rebuildPatch} from './GuidedDepth.mjs';
import {depthField,checkDepth,projectSeeds,consensusDepth} from './DenseDepth.mjs';
import {samplePreview} from './RefineSweep.mjs';
import {pyramid,landmarks,locate,relativePose,median,solve,turn,rotate,identity,dot,resection,colorsFor,reconstruct,toScene,surfaceFromDepth} from './ScanStructure.mjs';

function follow(A,B,x,y){
  let point;
  for(let l=A.length-1;l>=0;l--){
    const a=A[l],b=B[l],s=2**l;
    const u=Math.round(x/s),v=Math.round(y/s);
    if(!point)point=locate(a,b,u,v,u,v,Math.round(.31*a.w),Math.round(.25*a.h),3);
    else point=locate(a,b,u,v,Math.round(2*point.x),Math.round(2*point.y),5,5,4);
    if(!point)return;
  }
  const u=Math.round(x),v=Math.round(y);
  if(point.score<.76)return;
  const back=locate(B[0],A[0],Math.round(point.x),Math.round(point.y),u,v,4,4,4);
  if(!back||Math.hypot(back.x-u,back.y-v)>1.2)return;
  return [x+point.x-u,y+point.y-v];
}

// Recover short-lived landmarks at full resolution, guided by the motion
// of adjacent corners. A reverse match rejects repeating texture.
function nearMatch(a,b,x,y,u,v,r){
  const X=Math.round(x),Y=Math.round(y);
  const q=locate(a,b,X,Y,Math.round(u),Math.round(v),r,r,4);
  if(!q||q.score<.77)return;
  const p=locate(b,a,Math.round(q.x),Math.round(q.y),X,Y,r,r,4);
  if(!p||Math.hypot(p.x-X,p.y-Y)>1.1)return;
  return [x+q.x-X,y+q.y-Y];
}

function trace(A,B,active){
  const rays=[],lost=[],field=[];
  for(const p of active){
    const q=follow(A,B,p.x,p.y);
    if(q)rays.push({p,q});else lost.push(p);
  }
  if(rays.length<42&&A.length>=2){
    const a=A[1],b=B[1];
    for(const p of lost){
      const x=Math.round(p.x/2),y=Math.round(p.y/2);
      const m=locate(a,b,x,y,x,y,Math.round(a.w*.7),Math.round(a.h*.3),3);
      if(!m)continue;
      const q=nearMatch(A[0],B[0],p.x,p.y,2*m.x,2*m.y,5);
      if(q)rays.push({p,q});
    }
  }
  const dx=m=>m.q[0]-m.p.x,dy=m=>m.q[1]-m.p.y;
  // Require consistent local optical flow. This filters accidental matches
  // when the camera crosses an edge, reverses or jumps to a different room.
  for(const m of rays){
    let n=0;
    for(const z of rays){
      if(m===z)continue;
      const d=(z.p.x-m.p.x)**2+(z.p.y-m.p.y)**2;
      if(d<85*85&&(dx(z)-dx(m))**2+(dy(z)-dy(m))**2<16+.15*d&&++n>=2)break;
    }
    if(n>=2)field.push(m);
  }
  if(field.length<5)return [];
  const used=new Set(field.map(m=>m.p.id)),out=field.slice();
  for(const p of active){
    if(used.has(p.id))continue;
    let nearest,dist=70*70;
    for(const m of field){
      const d=(p.x-m.p.x)**2+(p.y-m.p.y)**2;
      if(d<dist){nearest=m;dist=d;}
    }
    if(!nearest)continue;
    const q=nearMatch(A[0],B[0],p.x,p.y,p.x+dx(nearest),p.y+dy(nearest),Math.min(12,5+Math.ceil(Math.sqrt(dist)*.15)));
    if(q)out.push({p,q});
  }
  return out;
}

export function trackPhotos(frames,progress=()=>{},materials){
  const tracks=[],observations=frames.map(()=>[]);
  let active=[],prev;
  for(const [i,image] of frames.entries()){
    progress(i);
    const levels=pyramid(image),{w,h}=levels[0];
    const cells=new Set();
    const accept=(track,x,y)=>{
      if(blockedAt(materials?.[i],x,y,w,h))return;
      const key=Math.round(y/5)*1000+Math.round(x/5);
      if(cells.has(key))return;
      cells.add(key);
      const item={x,y,i,id:track.id};
      observations[i].push(item);track.obs.push(item);
    };
    if(prev&&prev[0].w===w&&prev[0].h===h){
      for(const {p,q} of trace(prev,levels,active))accept(tracks[p.id],q[0],q[1]);
    }
    for(const {u,v} of landmarks([levels[0]])){
      const t={id:tracks.length,obs:[]};
      accept(t,u,v);
      if(t.obs.length)tracks.push(t);
    }
    active=observations[i].slice(0,280);prev=levels;
  }
  return {tracks,observations,materials};
}

const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const add=(a,b)=>a.map((v,i)=>v+b[i]);
const transpose=R=>R.map((_,i)=>R.map(row=>row[i]));
const product=(a,b)=>a.map(row=>rotate(transpose(b),row));
const camera=(cam,X)=>add(rotate(cam.R,X),cam.t);
const project=(v)=>[v[0]/v[2],v[1]/v[2],1];
const err=(v,q)=>v[2]>.01?Math.hypot(v[0]/v[2]-q[0],v[1]/v[2]-q[1]):Infinity;

function triangulate(t,poses,f){
  const obs=t.obs.filter(o=>poses.has(o.i));
  if(obs.length<2)return;
  let X;
  for(let iter=0;iter<3;iter++){
    const A=Array.from({length:3},()=>new Float64Array(4));
    for(const {i,q} of obs){
      const cam=poses.get(i),{R,t}=cam;
      const v=X&&camera(cam,X);
      const w=v?1/(1+(err(v,q)*f/1.5)**2):1;
      for(let k=0;k<2;k++){
        const j=R[k].map((x,l)=>x-q[k]*R[2][l]);
        j.push(q[k]*t[2]-t[k]);
        for(let a=0;a<3;a++)for(let b=0;b<4;b++)A[a][b]+=j[a]*j[b]*w;
      }
    }
    X=solve(A);
    if(!X)return;
  }
  const hits=obs.filter(o=>err(camera(poses.get(o.i),X),o.q)*f<1.8);
  if(hits.length<Math.max(2,obs.length*.65))return;
  const rays=hits.map(({i,q})=>rotate(transpose(poses.get(i).R),q).map(x=>x/Math.hypot(...q)));
  if(!rays.some(v=>Math.hypot(...sub(v,rays[0]))*f>2.3))return;
  return X;
}

function localize(visible,points,anchor,f){
  const matches=[],reference=new Map();
  for(const {id,q} of visible){
    const X=points.get(id);
    if(!X)continue;
    const v=camera(anchor,X);
    if(v[2]<.05)continue;
    matches.push({id,p:project(v),q});
    reference.set(id,1/v[2]);
  }
  if(matches.length<10)return;
  const {R,t}=resection(matches,reference,f);
  const pose={R:product(R,anchor.R),t:add(rotate(R,anchor.t),t)};
  const keep=matches.filter(({id,q})=>err(camera(pose,points.get(id)),q)*f<2);
  if(keep.length<Math.max(10,matches.length*.55))return;
  const cells=new Set(keep.map(({q})=>Math.round(q[0]*7)+':'+Math.round(q[1]*7)));
  if(cells.size<4)return;
  return pose;
}

function seed(tracks,observations,pool,f){
  const candidates=[];
  for(const i of pool){
    for(const step of [1,2,4,8,12]){
      const j=i+step;
      if(!pool.has(j))continue;
      const match=[];
      for(const o of observations[i]){
        const target=tracks[o.id].obs.find(p=>p.i===j);
        if(target)match.push({...o,p:o.q,q:target.q});
      }
      if(match.length<20)continue;
      const shift=median(match.map(m=>Math.hypot(...sub(m.p,m.q))*f));
      if(shift>2)candidates.push({i,j,match,score:match.length*Math.min(1,shift/15)});
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  let best;
  for(const {i,j,match} of candidates.slice(0,18)){
    const pose=relativePose(match,f);
    if(!pose||pose.tracks.size<20)continue;
    if(!best||pose.score>best.pose.score)best={i,j,pose};
    if(pose.score>=95&&pose.separation>=6)break;
  }
  return best;
}

export function alignTracks({tracks,observations},w,h,f,report=()=>{}){
  for(const t of tracks)for(const o of t.obs)o.q=[(o.x-w*.5)/f,(o.y-h*.5)/f,1];
  const pool=new Set(observations.map((_,i)=>i)),groups=[];
  while(pool.size>=3&&groups.length<8){
    const start=seed(tracks,observations,pool,f);
    if(!start)break;
    const {i,j,pose}=start;
    const poses=new Map([[i,{R:identity(),t:[0,0,0]}],[j,{R:pose.R,t:pose.t}]]);
    const points=new Map();
    const update=k=>{
      for(const {id} of observations[k]){
        const X=triangulate(tracks[id],poses,f);
        if(X)points.set(id,X);
      }
    };
    pool.delete(i);pool.delete(j);update(j);
    while(pool.size){
      const choices=[];
      for(const k of pool){
        let n=0;
        for(const o of observations[k])if(points.has(o.id))n++;
        if(n>=10)choices.push([k,n]);
      }
      let accepted=false;
      for(const [k,n] of choices.sort((a,b)=>b[1]-a[1])){
        const near=[...poses.keys()].sort((a,b)=>Math.abs(a-k)-Math.abs(b-k));
        const next=localize(observations[k],points,poses.get(near[0]),f);
        if(!next)continue;
        poses.set(k,next);pool.delete(k);update(k);
        report(k,n);accepted=true;break;
      }
      if(!accepted)break;
    }
    if(poses.size>=3)groups.push({poses,points,f,anchor:i});
  }
  return groups.sort((a,b)=>b.poses.size-a.poses.size);
}

// Look for another pass over the same area. Similarity only proposes pairs.
// Registration still needs independent 3D correspondences in both views.
function signature({width,height,data}){
  const code=new Float32Array(12*18);
  for(let y=0;y<height;y+=2)for(let x=0;x<width;x+=2){
    code[Math.floor(y*18/height)*12+Math.floor(x*12/width)]+=data[(x+y*width)*4+1]*864/(width*height);
  }
  const mean=code.reduce((a,b)=>a+b,0)/code.length;
  return code.map(v=>v-mean);
}
function revisitPair(frames,{tracks,observations,materials},levels,i,j){
  const links=[],checks=[],cells=new Set();
  function match(from,to){
    // Only existing tracks can constrain a return. A corner seen once
    // could agree perfectly on a repeated door without any known depth.
    const input=observations[from].slice(0,220).filter(m=>{
      const obs=tracks[m.id].obs;
      return obs.length>=2&&!obs.some(o=>o.i===to);
    });
    if(input.length<12)return;
    const targets=new Set();
    for(const {p,q} of trace(levels(from),levels(to),input)){
      if(blockedAt(materials?.[to],q[0],q[1],frames[to].width,frames[to].height))continue;
      const key=Math.round(q[0]/5)+1000*Math.round(q[1]/5);
      if(targets.has(key))continue;
      targets.add(key);
      const item={id:p.id,x:q[0],y:q[1],i:to};
      const x=to===i?q[0]:p.x,y=to===i?q[1]:p.y;
      cells.add(Math.floor(x*6/frames[i].width)+6*Math.floor(y*4/frames[i].height));
      // Spatially distributed tracks are reserved in their entirety.
      if(p.id%9===0)checks.push(item);else links.push(item);
    }
  }
  match(i,j);match(j,i);
  const reason=cells.size<5||links.length<12?'spread':checks.length<5?'controls':null;
  return {i,j,links,checks,reason};
}
export function closeLoops(frames,{tracks,observations,materials},progress=()=>{},hints){
  const sig=frames.map(signature),pairs=[];
  for(let i=0;i<frames.length;i++)for(let j=i+9;j<frames.length;j++){
    if(frames[i].width!==frames[j].width||frames[i].height!==frames[j].height)continue;
    // Two passes often share just the upper/lower part of a wall. Rank
    // shifted overlap too. trace() must still verify actual landmarks.
    let cost=sig[i].reduce((sum,v,k)=>sum+(v-sig[j][k])**2,0)/sig[i].length;
    for(const rows of [-4,-2,2,4]){
      const start=Math.max(0,-rows)*12,end=Math.min(18,18-rows)*12;
      let sum=0;
      for(let k=start;k<end;k++)sum+=(sig[i][k]-sig[j][k+12*rows])**2;
      cost=Math.min(cost,sum/(end-start)+rows*rows*8);
    }
    // Prefer compatible returning directions within the normal search budget.
    const repeat=hints?.[i]?.includes(j)||hints?.[j]?.includes(i);
    if(cost<45**2)pairs.push({i,j,cost:repeat?cost*.55:cost});
  }
  const chosen=[],used=frames.map(()=>0),cache=new Map();
  function levels(i){
    if(!cache.has(i)){
      if(cache.size>=4)cache.delete(cache.keys().next().value);
      cache.set(i,pyramid(frames[i]));
    }
    return cache.get(i);
  }
  pairs.sort((a,b)=>a.cost-b.cost);
  for(const {i,j} of pairs){
    if(chosen.length>=Math.ceil(frames.length*.55))break;
    if(used[i]>=2||used[j]>=2||chosen.some(c=>Math.abs(c.i-i)<3&&Math.abs(c.j-j)<3))continue;
    chosen.push(revisitPair(frames,{tracks,observations,materials},levels,i,j));
    used[i]++;used[j]++;progress(j);
  }
  return chosen;
}

// Never modify the native graph. A rejected revisit can be removed without
// leaking its landmarks into the pose solver, dense matching or later passes.
function trialGraph(graph,loops){
  const held=new Set(loops.flatMap(l=>l.checks.map(c=>c.id)));
  const tracks=graph.tracks.map(t=>({id:t.id,obs:held.has(t.id)?[]:t.obs.slice()}));
  const observations=graph.observations.map(row=>row.filter(o=>!held.has(o.id)));
  for(const {links} of loops)for(const p of links){
    if(tracks[p.id].obs.some(o=>o.i===p.i))continue;
    tracks[p.id].obs.push(p);
    observations[p.i].push(p);
  }
  return {tracks,observations};
}

// Triangulate only from the original side, then predict the other view.
// A near-identical crop or a pure camera pivot cannot create depth here.
export function checkRevisit(pair,tracks,groups,w,h){
  const {i,j,checks}=pair;
  const group=groups.find(g=>g.indices.includes(i)&&g.indices.includes(j));
  if(!group)return {reason:'separate'};
  const {f}=group,poses=new Map(group.indices.map(k=>[k,group.poses.get(k)]));
  const ray=p=>[(p.x-w/2)/f,(p.y-h/2)/f,1];
  const errors=[],tiles=new Set();
  for(const p of checks){
    const obs=tracks[p.id].obs.filter(q=>q.i!==p.i&&poses.has(q.i)).map(q=>({...q,q:ray(q)}));
    const point=triangulate({obs},poses,f);
    if(!point)continue;
    const error=err(camera(poses.get(p.i),point),ray(p))*f;
    errors.push(error);
    if(error<=2)tiles.add(Math.floor(p.x*4/w)+4*Math.floor(p.y*3/h));
  }
  const valid=errors.filter(v=>v<=2).length;
  const medianPx=errors.length?median(errors):Infinity;
  const ok=valid>=4&&valid>=checks.length*.5&&valid>=errors.length*.7&&tiles.size>=3&&medianPx<=1.5;
  const a=poses.get(i),b=poses.get(j),eye=p=>rotate(transpose(p.R),p.t);
  const distance=Math.hypot(...sub(eye(a),eye(b))),ids=group.indices.filter(k=>k>=i&&k<=j);
  let path=0;
  for(let k=1;k<ids.length;k++)path+=Math.hypot(...sub(eye(poses.get(ids[k])),eye(poses.get(ids[k-1]))));
  const R=product(a.R,transpose(b.R));
  return {reason:ok?null:'reprojection',valid,checked:errors.length,medianPx:Number.isFinite(medianPx)?medianPx:null,
    relativeGap:path>1e-7?distance/path:null,
    angle:Math.acos(Math.min(1,Math.max(-1,(R[0][0]+R[1][1]+R[2][2]-1)/2)))*180/Math.PI};
}

// Sparse, damped bundle adjustment. Each residual only touches one camera,
// one landmark and the common focal length. Solve the normal equations via
// matrix-free preconditioned conjugate gradients to bound phone memory.
function stepFor(rows,n,damping){
  const rhs=new Float64Array(n),diag=new Float64Array(n),out=new Float64Array(n);
  const z=new Float64Array(n),p=new Float64Array(n),Ap=new Float64Array(n);
  let rz=0;
  for(const {ids,j,e} of rows)for(let k=0;k<10;k++){
    rhs[ids[k]]+=j[k]*e;
    diag[ids[k]]+=j[k]*j[k];
  }
  for(let k=0;k<n;k++){
    diag[k]=Math.max(diag[k],1e-6);
    p[k]=rhs[k]/diag[k];rz+=p[k]*rhs[k];
  }
  const tolerance=rz*1e-8;
  for(let iter=0;iter<30&&rz>tolerance;iter++){
    for(let k=0;k<n;k++)Ap[k]=damping*diag[k]*p[k];
    for(const {ids,j} of rows){
      let v=0;
      for(let k=0;k<10;k++)v+=j[k]*p[ids[k]];
      for(let k=0;k<10;k++)Ap[ids[k]]+=j[k]*v;
    }
    let denom=0,next=0;
    for(let k=0;k<n;k++)denom+=Ap[k]*p[k];
    if(!(denom>0))break;
    const alpha=rz/denom;
    for(let k=0;k<n;k++){
      out[k]+=alpha*p[k];rhs[k]-=alpha*Ap[k];z[k]=rhs[k]/diag[k];next+=rhs[k]*z[k];
    }
    for(let k=0;k<n;k++)p[k]=z[k]+next/rz*p[k];
    rz=next;
  }
  return out;
}

export function refineBundle(group,tracks,w,h){
  const {anchor}=group;
  const ci=new Map(),pi=new Map(),rays=[];
  let n=1;
  for(const i of group.poses.keys()){ci.set(i,n);n+=6;}
  for(const id of group.points.keys()){
    pi.set(id,n);
    for(const p of tracks[id].obs)if(ci.has(p.i)){
      if(err(camera(group.poses.get(p.i),group.points.get(id)),[(p.x-w/2)/group.f,(p.y-h/2)/group.f,1])*group.f>6)continue;
      const k=ci.get(p.i);
      rays.push({p,ids:[0,k,k+1,k+2,k+3,k+4,k+5,n,n+1,n+2]});
    }
    n+=3;
  }
  function linearize({poses,points,f},delta,rows){
    let cost=0;
    for(const {p,ids} of rays){
      const pose=poses.get(p.i),[X,Y,Z]=camera(pose,points.get(p.id));
      if(!(Z>.01))return Infinity;
      const u=X/Z,v=Y/Z,ex=p.x-w/2-f*u,ey=p.y-h/2-f*v;
      const r2=(ex*ex+ey*ey)/(delta*delta);
      cost+=Math.log1p(r2);
      if(!rows)continue;
      const K=f/Math.sqrt(1+r2),L=p.i===anchor?0:K;
      const x=[K*u,-L*u*v,L*(1+u*u),-L*v,L/Z,0,-L*u/Z];
      const y=[K*v,-L*(1+v*v),L*u*v,L*u,0,L/Z,-L*v/Z];
      const R=pose.R;
      for(let i=0;i<3;i++){
        x.push(K*(R[0][i]-u*R[2][i])/Z);
        y.push(K*(R[1][i]-v*R[2][i])/Z);
      }
      rows.push({ids,j:x,e:K*ex/f},{ids,j:y,e:K*ey/f});
    }
    return cost;
  }
  let damping=.002;
  for(let iteration=0;iteration<9;iteration++){
    const rows=[],delta=Math.max(.8,2.4*Math.pow(.73,iteration));
    const initial=linearize(group,delta,rows);
    if(!Number.isFinite(initial))break;
    const d=stepFor(rows,n,damping);
    const f=group.f*Math.exp(d[0]),poses=new Map(),points=new Map();
    if(!(f>.31*Math.max(w,h)&&f<1.6*Math.max(w,h))){damping*=4;continue;}
    for(const [i,k] of ci){
      const pose=group.poses.get(i);
      const D=turn(identity(),d.subarray(k,k+3));
      poses.set(i,{R:product(D,pose.R),t:add(rotate(D,pose.t),d.subarray(k+3,k+6))});
    }
    for(const [id,k] of pi)points.set(id,add(group.points.get(id),d.subarray(k,k+3)));
    const trial={poses,points,f,anchor};
    const score=linearize(trial,delta);
    if(score>=initial||!Number.isFinite(score)){damping*=6;continue;}
    group=trial;damping=Math.max(.00002,damping*.5);
    if(initial-score<initial*1e-5)break;
  }
  return group;
}

// Retain only observations reprojecting in at least three images. Link
// cameras through shared verified landmarks, never just temporal adjacency.
export function checkBundle(group,tracks,w,h){
  const {poses,points,f}=group;
  const labels=new Map([...poses.keys()].map(i=>[i,new Map()]));
  const hits=[];
  for(const [id,X] of points){
    const valid=[];
    for(const p of tracks[id].obs){
      if(!poses.has(p.i))continue;
      const value=camera(poses.get(p.i),X);
      const e=f*err(value,[(p.x-w/2)/f,(p.y-h/2)/f,1]);
      if(e<=1.5)valid.push({...p,e,z:value[2]});
    }
    if(valid.length<3)continue;
    hits.push(valid);
    for(const p of valid)labels.get(p.i).set(id,p);
  }
  const keep=new Set();
  for(const [i,row] of labels){
    const cells=new Set([...row.values()].map(p=>Math.floor(p.x/w*6)+6*Math.floor(p.y/h*4)));
    if(row.size>=10&&cells.size>=4)keep.add(i);
  }
  const common=new Map([...keep].map(i=>[i,new Map()]));
  for(const list of hits)for(const p of list)if(keep.has(p.i)){
    const m=common.get(p.i);
    for(const q of list)if(keep.has(q.i)&&p.i!==q.i)m.set(q.i,(m.get(q.i)||0)+1);
  }
  const result=[];
  while(keep.size){
    const connected=new Set([keep.values().next().value]);
    for(const i of connected){
      keep.delete(i);
      for(const [j,n] of common.get(i))if(n>=8)connected.add(j);
    }
    if(connected.size<3)continue;
    const indices=[...connected].sort((a,b)=>a-b),errors=[];
    for(const i of indices)for(const p of labels.get(i).values())errors.push(p.e);
    if(errors.length<72)continue;
    result.push({poses,f,indices,labels,common,median:median(errors),observations:errors.length});
  }
  return result.sort((a,b)=>b.indices.length-a.indices.length||a.median-b.median);
}

export function solveSweep(frames,report=()=>{},materials,hints){
  const {width:w,height:h}=frames[0];
  if(frames.length<3||frames.some(p=>p.width!==w||p.height!==h))return [];
  const status=(stage,index)=>report({stage,index,attempted:index,accepted:0,total:frames.length});
  const graph=trackPhotos(frames,i=>status('tracking',i),materials);
  if(!graph.tracks.some(t=>t.obs.length>=3))return [];
  const attempts=closeLoops(frames,graph,i=>status('revisit',i),hints);
  function fit(input,factors){
    let best=[],score=0;
    for(const factor of factors){
      status('adjust',0);
      const groups=alignTracks(input,w,h,Math.max(w,h)*factor);
      const valid=[];
      for(const group of groups.slice(0,6)){
        const result=refineBundle(group,input.tracks,w,h);
        valid.push(...checkBundle(result,input.tracks,w,h));
      }
      valid.sort((a,b)=>b.indices.length-a.indices.length||b.observations-a.observations);
      const primary=valid[0];
      if(!primary)continue;
      const strength=primary.indices.length*(1+.05*Math.log(1+primary.observations/primary.indices.length))/(1+.2*primary.median);
      if(strength>score){best=valid;score=strength;}
      if(primary.indices.length===frames.length&&primary.median<.5&&primary.observations>frames.length*40)break;
    }
    return best;
  }
  // Fit native tracks first. A proposed joint adjustment must preserve the
  // previous registered intervals, not merely improve the largest group.
  let links=attempts.filter(a=>!a.reason);
  const native=links.length?trialGraph(graph,links.map(l=>({...l,links:[]}))):graph;
  const stable=fit(native,[.42,.62,.88,1.18]);
  const membership=new Map();
  stable.forEach(({indices},component)=>indices.forEach(i=>membership.set(i,component)));
  // Check independence in camera space. Frame number separation says
  // nothing about parallax when the operator slowed down or paused.
  const eyes=new Map();
  for(const g of stable)for(const i of g.indices){
    const pose=g.poses.get(i),z=median([...g.labels.get(i).values()].map(p=>p.z));
    eyes.set(i,{p:rotate(transpose(pose.R),pose.t),unit:z/g.f});
  }
  function distinct(i,j){
    if(i===j||!membership.has(i)||membership.get(i)!==membership.get(j))return false;
    const a=eyes.get(i),b=eyes.get(j);
    return Math.hypot(...sub(a.p,b.p))>2.4*Math.max(a.unit,b.unit);
  }
  const supports=(a,b)=>distinct(a.i,b.i)&&distinct(a.j,b.j)||distinct(a.i,b.j)&&distinct(a.j,b.i);
  const bridge=l=>membership.has(l.i)&&membership.has(l.j)&&membership.get(l.i)!==membership.get(l.j);
  // The cheap global ranking can miss the second edge of a short pass.
  // Probe a bounded set of nearby keyframes with independent baselines.
  let budget=6;
  for(const a of links.filter(bridge)){
    if(!budget||links.some(b=>supports(a,b)))continue;
    const candidates=[];
    const nearby=i=>stable[membership.get(i)].indices.filter(j=>Math.abs(i-j)<=6&&distinct(i,j));
    for(const l of nearby(a.i))for(const r of nearby(a.j)){
      const i=Math.min(l,r),j=Math.max(l,r);
      if(j-i<3||attempts.some(c=>i===c.i&&j===c.j))continue;
      const x=signature(frames[i]),y=signature(frames[j]);
      const cost=x.reduce((n,v,k)=>n+(v-y[k])**2,0)/x.length;
      if(cost<45**2)candidates.push({i,j,cost});
    }
    for(const {i,j} of candidates.sort((a,b)=>a.cost-b.cost).slice(0,Math.min(3,budget))){
      status('revisit',j);budget--;
      const row=revisitPair(frames,graph,k=>pyramid(frames[k]),i,j);
      attempts.push(row);
      if(!row.reason)links.push(row);
    }
  }
  let result=stable;
  for(let pass=0;links.length&&pass<2;pass++){
    const trial=fit(trialGraph(graph,links),stable.length?[stable[0].f/Math.max(w,h)]:[.42,.62,.88,1.18]);
    for(const link of links)Object.assign(link,checkRevisit(link,graph.tracks,trial,w,h));
    // A single repeated motif must not bridge two independently solved
    // components. Demand another corroborated pair away from both endpoints.
    const bridges=links.filter(l=>!l.reason&&bridge(l));
    for(const a of bridges)if(!bridges.some(b=>supports(a,b)))a.reason='ambiguous';
    if(links.some(l=>l.reason)){
      links=links.filter(l=>!l.reason);
      continue;
    }
    const preserved=stable.every(s=>trial.some(t=>s.indices.every(i=>t.indices.includes(i))&&
      t.median<=s.median*1.25+.12));
    if(preserved){result=trial;break;}
    for(const l of links)l.reason='regression';
    break;
  }
  if(result===stable)for(const l of links)l.reason??='rollback';
  const revisits=attempts.map(({links,checks,...row})=>({...row,matches:links.length,reserved:checks.length}));
  for(const group of result)group.revisits=revisits.filter(r=>group.indices.includes(r.i)||group.indices.includes(r.j));
  return result;
}

function relative(a,b){
  const R=product(b.R,transpose(a.R));
  return {R,t:sub(b.t,rotate(R,a.t))};
}

// A high track count on a wall can select two cameras which both miss the
// table in front of it. Score the fallback stereo pair on uncovered rays
// at several depths, with parallax and image-border checks in both cameras.
function complement(best,{labels,f},{width,height}){
  const sides=best.candidates;
  const compact=sides.slice().sort((a,b)=>b.merit-a.merit).slice(0,9);
  const rays=[];
  for(const d of [1,2,4])for(let j=0;j<6;j++)for(let i=0;i<6;i++){
    rays.push([((i+.5)/6-.5)*width/f,((j+.5)/6-.5)*height/f,d]);
  }
  const cache=new Map();
  function footprint(index){
    if(cache.has(index))return cache.get(index);
    const {R,t}=sides.find(s=>s.side===index);
    const projection=rays.map(([x,y,d])=>{
      const a=R[0][0]*x+R[0][1]*y+R[0][2],b=R[1][0]*x+R[1][1]*y+R[1][2],c=R[2][0]*x+R[2][1]*y+R[2][2];
      const z=c+d*t[2];
      if(c<.2||z<.25)return 0;
      const u=(a+d*t[0])*f/z,v=(b+d*t[1])*f/z;
      if(Math.abs(u)>width*.49||Math.abs(v)>height*.49)return 0;
      const delta=Math.hypot(u-f*a/c,v-f*b/c);
      return delta>1.2?delta:0;
    });
    cache.set(index,projection);
    return projection;
  }
  const a=footprint(best.left.side),b=footprint(best.right.side);
  function score(option){
    const p=footprint(option.pair[0]),q=footprint(option.pair[1]);
    let extra=0;
    for(let i=0;i<rays.length;i++){
      if((a[i]&&b[i])||!p[i]||!q[i])continue;
      const delta=Math.max(p[i],q[i]);
      if(delta<3)continue;
      extra+=Math.min(1,delta/6,28/delta);
    }
    return extra*Math.min(1,Math.sqrt(option.rays.length/35));
  }
  // Keep the original track-based alternative unless the new pair
  // can recover a meaningful extra fraction of the 108 test rays.
  let choice,gain=9;
  if(best.backup)gain+=score({pair:best.alternate,rays:best.additional});
  for(let l=0;l<compact.length;l++)for(let r=l+1;r<compact.length;r++){
    const left=compact[l],right=compact[r];
    if(Math.hypot(...sub(left.baseline,right.baseline))*f<2)continue;
    const samples=[];
    for(const [id,p] of labels.get(best.index))if(labels.get(left.side).has(id)&&labels.get(right.side).has(id))samples.push({id,d:best.scale/p.z});
    if(samples.length<12)continue;
    const option={pair:[left.side,right.side],rays:samples,views:[left,right]};
    const value=score(option);
    if(value>gain){choice=option;gain=value;}
  }
  if(choice){
    best.alternate=choice.pair;
    best.additional=choice.rays;
    best.backup=choice.views;
  }
}

function camerasFor(group,index){
  const {labels,poses,common,indices,f}=group;
  const samples=labels.get(index),scale=median([...samples.values()].map(p=>p.z));
  const sides=[];
  for(const [j,n] of common.get(index)){
    if(!indices.includes(j)||n<10)continue;
    const view=relative(poses.get(index),poses.get(j));
    const t=view.t.map(x=>x/scale);
    const shift=Math.hypot(...t)*f;
    if(shift<2||shift>f*.55)continue;
    const baseline=rotate(transpose(view.R),t);
    const turn=Math.max(0,1-view.R[2][2]);
    const merit=Math.sqrt(n)*Math.min(1,shift/5,12/shift)/(1+turn*18);
    sides.push({...view,t,shift,baseline,side:j,merit,score:n*Math.min(1,shift/12)*Math.min(1,40/shift)});
  }
  sides.sort((a,b)=>b.score-a.score);
  let best;
  const options=[];
  for(const left of sides.slice(0,5))for(const right of sides.slice(0,12)){
    if(left===right||Math.hypot(...sub(left.baseline,right.baseline))*f<Math.max(1,.01*left.shift,.01*right.shift))continue;
    const rays=[];
    const a=labels.get(left.side),b=labels.get(right.side);
    for(const [id,p] of samples)if(a.has(id)&&b.has(id))rays.push({id,d:scale/p.z});
    if(rays.length<9)continue;
    const angle=dot(left.baseline,right.baseline)/(Math.hypot(...left.baseline)*Math.hypot(...right.baseline));
    const score=(1-.36*angle)*Math.sqrt(left.score*right.score)*Math.sqrt(rays.length);
    if(!best||score>best.score)best={index,left,right,samples:rays,scale,score};
    options.push({pair:[left.side,right.side],rays,score:score/Math.max(10,left.shift+right.shift)});
  }
  if(best){
    // The best pair can describe only the distant wall. Prefer a second
    // baseline that actually observed landmarks missing from the first.
    best.candidates=sides;
    const primary=new Set(best.samples.map(p=>p.id));
    const main=[best.left.side,best.right.side];
    for(const option of options){
      let extra=0;
      for(const {id,d} of option.rays)if(!primary.has(id))extra+=Math.min(3,d);
      option.score*=1+extra/20;
    }
    const other=options.sort((a,b)=>b.score-a.score).find(({pair})=>pair.some(i=>!main.includes(i)));
    best.alternate=other?.pair;
    best.additional=other?.rays;
    best.backup=best.alternate?.map(i=>sides.find(s=>s.side===i));
  }
  return best;
}

// Spend the dense matching budget on changes of viewpoint, not time intervals.
// A pause or a second pass over the same corner should not displace a doorway.
export function referencePlan(group,scores,limit,frame){
  const rows=group.indices.map(i=>camerasFor(group,i)).filter(Boolean);
  const plan=[],seen=new Set();
  while(rows.length&&plan.length<limit){
    let at,best=-1;
    for(const [k,row] of rows.entries()){
      const features=group.labels.get(row.index);
      let novel=0;
      for(const id of features.keys())if(!seen.has(id))novel++;
      const look=group.poses.get(row.index).R[2];
      let nearest=-1;
      for(const ref of plan)nearest=Math.max(nearest,dot(look,group.poses.get(ref.index).R[2]));
      const angular=1+Math.min(2,Math.max(0,1-nearest)*7);
      const score=angular*(novel+6)*Math.pow(row.score,.25)*Math.log(2+scores[row.index]);
      if(score>best){at=k;best=score;}
    }
    const [row]=rows.splice(at,1);plan.push(row);
    for(const id of group.labels.get(row.index).keys())seen.add(id);
  }
  // A weak but geometrically viable rear/upper view must not be crowded out
  // by sharp, almost parallel shots. Replace only a redundant direction and
  // never lose the sole representative of another eligible viewing cone.
  if(rows.length&&plan.length>1){
    const possible=[...plan,...rows];
    const axis=row=>group.poses.get(row.index).R[2];
    const cones=new Map(possible.map(a=>[a,new Set(possible.filter(b=>dot(axis(a),axis(b))>=Math.cos(Math.PI/6)))]));
    const count=new Map(possible.map(a=>[a,plan.filter(b=>cones.get(a).has(b)).length]));
    for(const candidate of rows.sort((a,b)=>b.score-a.score)){
      if(count.get(candidate))continue;
      for(let k=plan.length-1;k>0;k--){
        const prev=plan[k];
        if([...cones.get(prev)].some(r=>count.get(r)===1&&!cones.get(candidate).has(r)))continue;
        for(const r of cones.get(prev))count.set(r,count.get(r)-1);
        for(const r of cones.get(candidate))count.set(r,count.get(r)+1);
        plan[k]=candidate;
        break;
      }
    }
  }
  for(const row of plan){
    if(frame)complement(row,group,frame);
    delete row.candidates;
  }
  return plan;
}

// The first surface defines the look direction and the relative depth unit.
// Convert CV's Y-down, Z-forward coordinates to the viewer's Y-up frame.
function transform(group,origin,index,scale){
  const local=relative(group.poses.get(index),group.poses.get(origin.index));
  const s=[1,-1,-1];
  return {offset:local.t.map((v,k)=>v*s[k]/origin.scale),scale:scale/origin.scale,
    basis:local.R.map((row,i)=>row.map((v,j)=>v*s[i]*s[j]))};
}

// Count only reprojected landmarks backed by at least three cameras
// retained in this component. A blank cell can also mean a plain wall.
function trackSupport(group,width,height){
  const counts=new Map();
  for(const index of group.indices){
    for(const id of group.labels.get(index).keys())counts.set(id,(counts.get(id)||0)+1);
  }
  return index=>{
    const bins=Array(24).fill(0);
    for(const [id,{x,y}] of group.labels.get(index)){
      if(counts.get(id)>=3&&x>=0&&x<width&&y>=0&&y<height)
        bins[Math.floor(y*4/height)*6+Math.floor(x*6/width)]++;
    }
    return bins;
  };
}

// Cache a single luminance plane and the grid colours, not the full RGBA
// photographs. This keeps the second pass independent of decoder latency.
export function captureField(mesh,ref){
  const field=depthField(mesh);
  field.image={w:field.width,h:field.height,gray:ref.image.gray};
  field.rgb=gridColors(field,ref.rgba);
  return field;
}

export function integrateSurface(mesh,field,fields){
  const depth=consensusDepth(field,fields);
  if(!depth)return mesh;
  const patch=surfaceFromDepth(mesh,depth.measured,false,depth.surface);
  if(!patch)return mesh;
  return rebuildPatch(mesh,field,patch);
}

export async function fuseSweep(solutions,frames,scores,decode,report=()=>{},live=false,assistant,materials){
  const groups=[],registration=[];
  let attempted=0,accepted=0;
  // Keep the live estimate small. Spend a larger budget on full rooms, with
  // a rolling decode cache and fewer samples per surface on low-memory devices.
  const lowMemory=globalThis.navigator?.deviceMemory<=2;
  const capacity=lowMemory?20:36;
  const jobs=solutions.slice(0,5).map((group,i)=>{
    const allowance=Math.min(i?6:capacity,Math.max(i?3:12,Math.ceil(group.indices.length*.38)));
    return {group,plan:referencePlan(group,scores,live?4:allowance,live?null:frames[0])};
  });
  const total=Math.min(live?16:capacity+4,jobs.reduce((sum,{plan})=>sum+plan.length,0));
  const cache=new Map();
  async function get(index){
    if(!cache.has(index)){
      if(cache.size>=4)cache.delete(cache.keys().next().value);
      const image=await decode(index);
      const levels=pyramid(image);
      cache.set(index,{image:levels[0],rgba:image.data});
    }
    return cache.get(index);
  }
  for(const {group,plan} of jobs){
    let out=[],origin;
    const fields=[];
    const {width,height}=frames[0],factor=group.f/Math.max(width,height);
    for(const item of plan){
      if(attempted>=total)break;
      const {index,left,right,samples,scale}=item;
      report({stage:'fusion',index,total,attempted,accepted,aligned:group.indices.length});
      attempted++;
      const ref=await get(index);
      const a=await get(left.side),b=await get(right.side);
      const {w,h}=ref.image;
      const pose=transform(group,origin||item,index,scale);
      const guide=fields.length?projectSeeds(fields,pose,index,w,h,Math.max(w,h)*factor,3):null;
      let alternate;
      if(!live&&item.backup){
        alternate=[];
        for(const camera of item.backup){
          const photo=camera===left?a:camera===right?b:await get(camera.side);
          alternate.push({...camera,image:photo.image});
        }
      }
      const mesh=reconstruct(ref.image,{left:{...left,image:a.image},right:{...right,image:b.image},
        samples,guide,alternate,additional:item.additional},factor,live?16000:lowMemory?22000:32000);
      if(!mesh)continue;
      mesh.rgb=colorsFor(mesh,ref.rgba);
      mesh.index=index;mesh.refs=[left.side,index,right.side];mesh.alternate=item.alternate;
      // Reject marked optical paths before they become seeds for another camera.
      const peers=materials?[left.side,right.side].map(side=>({index:side,width,height,focal:group.f,
        transform:transform(group,origin||item,side,scale)})):[];
      const aligned=guardMaterial(toScene(mesh,pose),materials,peers,true);
      if(!aligned)continue;
      origin??=item;
      if(!live){
        fields.push(captureField(aligned,ref));
        if(!groups.length)assistant?.enqueue(index,ref);
      }
      out.push(aligned);accepted++;
      if(!groups.length)report({stage:'fusion',index,total,attempted,accepted,aligned:group.indices.length,
        preview:samplePreview(aligned)});
    }
    if(!out.length)continue;
    if(!live&&out.length>1){
      for(let i=0;i<out.length;i++){
        report({stage:'consensus',index:out[i].index,total:out.length,attempted:i,accepted,aligned:group.indices.length});
        out[i]=integrateSurface(out[i],fields[i],fields);
        checkDepth(out[i],fields);
      }
      for(let i=out.length-1;i>=0;i--){
        if(out[i].measured<150||out[i].coverage<.025){out.splice(i,1);fields.splice(i,1);accepted--;}
      }
      if(!out.length)continue;
      if(!groups.length&&assistant&&out.length>=3){
        report({stage:'guided',index:out[0].index,total:out.length,attempted:0,accepted,aligned:group.indices.length});
        const maps=await assistant.finish();
        if(maps.size>=3)out=guideGroup(out,fields,maps);
      }
    }
    const evidence=trackSupport(group,width,height);
    const stations=group.indices.map(index=>({
      evidence:evidence(index),
      index,width,height,focal:group.f,features:group.labels.get(index).size,
      transform:transform(group,origin,index,median([...group.labels.get(index).values()].map(p=>p.z)))
    }));
    registration.push({stations,revisits:group.revisits,observations:group.observations,residual:group.median});
    groups.push(out);
  }
  return {groups,registration,accepted,attempted,linked:accepted-groups.length};
}
