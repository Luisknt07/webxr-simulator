import {blockedAt,guardMaterial} from './SurfaceMaterials.mjs';
import {densify} from './DenseDepth.mjs';

// Calibrated two-view estimation for the browser. Coordinates use +z forward,
// +y down. The focal length is an estimate and all distances are relative.
export const median=a=>a.sort((x,y)=>x-y)[a.length>>1];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=v=>{const n=Math.hypot(...v)||1;return v.map(x=>x/n);};
export const rotate=(R,p)=>R.map(row=>dot(row,p));
export const identity=()=>[[1,0,0],[0,1,0],[0,0,1]];
export function turn(R,v){
  const a=Math.hypot(...v);
  if(a<1e-10)return R;
  const u=unit(v),s=Math.sin(a),c=Math.cos(a);
  // Rodrigues rotation applied to each column of R.
  const next=identity();
  for(let i=0;i<3;i++){
    const r=R.map(row=>row[i]),w=cross(u,r),d=dot(r,u)*(1-c);
    for(let j=0;j<3;j++)next[j][i]=r[j]*c+w[j]*s+u[j]*d;
  }
  return next;
}
export function solve(A){
  const n=A.length;
  for(let i=0;i<n;i++){
    let k=i;
    for(let j=i+1;j<n;j++)if(Math.abs(A[j][i])>Math.abs(A[k][i]))k=j;
    [A[k],A[i]]=[A[i],A[k]];
    if(Math.abs(A[i][i])<1e-10)return;
    for(let j=n;j>=i;j--)A[i][j]/=A[i][i];
    for(let r=0;r<n;r++)if(r!==i){
      const f=A[r][i];
      for(let j=i;j<=n;j++)A[r][j]-=A[i][j]*f;
    }
  }
  return A.map(row=>row[n]);
}
export function pyramid({data,width:w,height:h}){
  let gray=new Uint8Array(w*h);
  for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+2*data[i*4+1]+data[i*4+2])>>2;
  const levels=[{gray,w,h}];
  while(Math.max(w,h)>175&&Math.min(w,h)>=100){
    const a=w>>1,b=h>>1,small=new Uint8Array(a*b);
    for(let y=0;y<b;y++)for(let x=0;x<a;x++){
      const i=2*(x+y*w);
      small[x+y*a]=(gray[i]+gray[i+1]+gray[i+w]+gray[i+w+1]+2)>>2;
    }
    w=a;h=b;gray=small;levels.push({gray,w,h});
  }
  levels[0].half=levels[1];
  levels[0].quarter=levels[2];
  return levels;
}

// Prefer a corner in each cell. This spreads evidence over the whole frame
// instead of fitting the camera to a single high-contrast object.
export function landmarks(levels){
  const {gray:g,w,h}=levels.at(-1),out=[];
  const step=Math.max(5,Math.floor(Math.sqrt(w*h/330)));
  for(let y=5;y<h-5;y+=step)for(let x=5;x<w-5;x+=step){
    let score=85,point;
    for(let v=y;v<Math.min(h-4,y+step);v+=2)for(let u=x;u<Math.min(w-4,x+step);u+=2){
      let xx=0,xy=0,yy=0;
      for(let j=-w;j<=w;j+=w)for(let i=-1;i<=1;i++){
        const k=u+v*w+j+i,dx=g[k+1]-g[k-1],dy=g[k+w]-g[k-w];
        xx+=dx*dx;xy+=dx*dy;yy+=dy*dy;
      }
      const value=(xx*yy-xy*xy)/(xx+yy+1);
      if(value>score){score=value;point={u,v};}
    }
    if(point)out.push(point);
  }
  return out;
}

// Zero-mean normalized correlation tolerates automatic exposure changes.
// The same small kernel is used for correspondence and epipolar refinement.
function patch(frame,x,y,r){
  const {gray,w,h}=frame;
  if(x<r||y<r||x+r>=w||y+r>=h)return;
  const n=(2*r+1)**2,values=new Float32Array(n);
  let sum=0,sq=0,k=0;
  for(let j=-r;j<=r;j++)for(let i=-r;i<=r;i++){
    const v=gray[(y+j)*w+x+i];values[k++]=v;sum+=v;sq+=v*v;
  }
  const norm=Math.sqrt(Math.max(0,sq-sum*sum/n));
  if(norm<3*Math.sqrt(n))return;
  for(let i=0;i<n;i++)values[i]=(values[i]-sum/n)/norm;
  return values;
}
// Most plane-sweep candidates project into patches already visited at
// another depth. Cache their inverse contrast once for each pyramid level.
function contrast({gray,w,h}){
  const norms=new Float64Array(w*h);
  const sum=new Int32Array(w),squares=new Int32Array(w);
  for(let y=0;y<h;y++){
    let s=0,q=0;
    for(let x=0;x<w;x++){
      const k=y*w+x,v=gray[k],old=y<7?0:gray[k-7*w];
      sum[x]+=v-old;squares[x]+=v*v-old*old;
      s+=sum[x];q+=squares[x];
      if(x<6)continue;
      const variance=q-s*s/49;
      if(y>=6&&variance>196)norms[k-3*w-3]=1/Math.sqrt(variance);
      s-=sum[x-6];q-=squares[x-6];
    }
  }
  return norms;
}
function ncc(kernel,frame,x,y,r){
  const {gray,w,h}=frame;
  if(x<r||y<r||x+r>=w||y+r>=h)return -1;
  let sum=0,sq=0,c=0,k=0;
  if(r===3){
    const norm=(frame.norms??=contrast(frame))[x+y*w];
    if(!norm)return -1;
    for(let j=-3;j<=3;j++){
      const p=x+(y+j)*w;
      c+=gray[p-3]*kernel[k++];c+=gray[p-2]*kernel[k++];c+=gray[p-1]*kernel[k++];
      c+=gray[p]*kernel[k++];
      c+=gray[p+1]*kernel[k++];c+=gray[p+2]*kernel[k++];c+=gray[p+3]*kernel[k++];
    }
    return c*norm;
  }
  for(let j=-r;j<=r;j++){
    const p=x+(y+j)*w;
    for(let i=-r;i<=r;i++){
      const v=gray[p+i];sum+=v;sq+=v*v;c+=v*kernel[k++];
    }
  }
  const variance=sq-sum*sum/kernel.length;
  return variance>4*kernel.length?c/Math.sqrt(variance):-1;
}
function peak(a,b,c){
  const d=2*b-a-c;
  return d>1e-5?clamp(.5*(c-a)/d,-.5,.5):0;
}
export function locate(a,b,x,y,u,v,dx,dy,r){
  const kernel=patch(a,x,y,r);
  if(!kernel)return;
  let best=-1,second=-1,X,Y;
  for(let j=Math.max(r,v-dy);j<=Math.min(b.h-1-r,v+dy);j++)
    for(let i=Math.max(r,u-dx);i<=Math.min(b.w-1-r,u+dx);i++){
      const s=ncc(kernel,b,i,j,r);
      const far=Math.abs(i-X)>1||Math.abs(j-Y)>1;
      if(s>best){if(far)second=best;X=i;Y=j;best=s;}
      else if(far&&s>second)second=s;
    }
  if(best<.62||best-second<.016)return;
  const value=(x,y)=>ncc(kernel,b,x,y,r);
  return {x:X+peak(value(X-1,Y),best,value(X+1,Y)),y:Y+peak(value(X,Y-1),best,value(X,Y+1)),score:best};
}

// Both the live worker and the joint camera adjustment use this tracker.
// Return only features with a reciprocal match and coherent nearby motion.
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

export function trace(A,B,active){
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

export function correspondences(A,B,features=landmarks(A),factor=.9){
  if(A.length!==B.length||A[0].w!==B[0].w||A[0].h!==B[0].h)return [];
  const points=[],{w,h}=A[0],f=Math.max(w,h)*factor;
  const ray=(x,y)=>[(x-w*.5)/f,(y-h*.5)/f,1];
  for(const [id,{u,v}] of features.entries()){
    let match,x=u,y=v;
    for(let l=A.length-1;l>=0;l--){
      const a=A[l],b=B[l];
      if(!match)match=locate(a,b,x,y,x,y,Math.round(a.w*.23),Math.round(a.h*.21),3);
      else{
        x*=2;y*=2;
        match=locate(a,b,x,y,Math.round(2*match.x),Math.round(2*match.y),4,4,4);
      }
      if(!match)break;
    }
    if(!match||match.score<.76)continue;
    const back=locate(B[0],A[0],Math.round(match.x),Math.round(match.y),x,y,3,3,4);
    if(!back||Math.hypot(back.x-x,back.y-y)>1.25)continue;
    if(blockedAt(A[0].material,x,y,w,h)||blockedAt(B[0].material,match.x,match.y,w,h))continue;
    points.push({id,x,y,p:ray(x,y),q:ray(match.x,match.y)});
  }
  return points;
}

// Minimize geometric epipolar error with robust, progressively tighter
// weights. Rotation lives on SO(3), translation has two free directions.
// Multiple initial axes handle side steps, vertical passes and forward walks.
function optimize(matches,f,axis){
  let R=identity(),t=unit(axis);
  for(let iter=0;iter<19;iter++){
    const u=unit(cross(t,Math.abs(t[2])>.8?[1,0,0]:[0,0,1])),v=cross(t,u);
    const A=Array.from({length:5},()=>new Float64Array(6));
    const cutoff=Math.max(.9,6*Math.pow(.74,iter));
    for(const {p,q} of matches){
      const ray=rotate(R,p),line=cross(t,ray),den=Math.hypot(line[0],line[1]);
      if(den<.05)continue;
      const e=dot(q,line),residual=e*f/den;
      const weight=1/((1+(residual/cutoff)**2)*den*den);
      const dr=cross(ray,cross(q,t)),dt=cross(ray,q);
      const j=[...dr,dot(dt,u),dot(dt,v),-e];
      for(let row=0;row<5;row++)for(let col=0;col<6;col++)A[row][col]+=weight*j[row]*j[col];
    }
    for(let k=0;k<5;k++)A[k][k]+=k<3 ? .00001 : .00015;
    const step=solve(A);
    if(!step||Math.hypot(...step)<1e-7)break;
    R=turn(R,step.slice(0,3));
    t=unit(t.map((x,i)=>x+step[3]*u[i]+step[4]*v[i]));
  }
  const valid=[];
  for(const item of matches){
    const {p,q}=item,ray=rotate(R,p);
    const dx=q[0]*ray[2]-ray[0],dy=q[1]*ray[2]-ray[1];
    const a=t[0]-q[0]*t[2],b=t[1]-q[1]*t[2],d=a*a+b*b;
    if(d<.0025||ray[2]<.4)continue;
    const inv=(a*dx+b*dy)/d,error=f*Math.abs(dx*b-dy*a)/Math.sqrt(d);
    const angle=f*Math.hypot(dx,dy)/ray[2];
    if(error<1.6&&angle>1.6&&ray[2]+t[2]*inv>.3)valid.push({...item,inv,error,angle});
  }
  if(valid.length<12)return;
  const sign=Math.sign(median(valid.map(p=>p.inv)));
  const same=valid.filter(p=>p.inv*sign>0);
  if(same.length<Math.max(12,valid.length*.78,matches.length*.45))return;
  const scale=median(same.map(p=>p.inv));
  const tracks=new Map(),tiles=new Set();
  let score=0;
  for(const point of same){
    const d=point.inv/scale;
    if(d<.22||d>4.5)continue;
    tracks.set(point.id,{...point,d});
    tiles.add(Math.floor(point.p[0]*6)+':'+Math.floor(point.p[1]*6));
    score+=Math.min(point.angle/6,1)/(1+point.error**2);
  }
  if(tracks.size<12||tiles.size<5)return;
  const separation=median(same.map(p=>p.angle));
  if(separation<2.4)return;
  return {R,t:t.map(x=>x*scale),tracks,separation,score};
}

function rotationErrors(matches,f){
  // A rotation about the lens centre gives no triangulatable baseline.
  // Fit it independently to avoid converting a pan into a photographed wall.
  let rotation=identity();
  for(let iter=0;iter<8;iter++){
    const A=Array.from({length:3},()=>new Float64Array(4));
    for(const {p,q} of matches){
      const ray=unit(rotate(rotation,p)),e=cross(ray,unit(q)),weight=1/(1+(f*Math.hypot(...e)/2)**2);
      for(let i=0;i<3;i++){
        for(let j=0;j<3;j++)A[i][j]+=weight*((i===j?1:0)-ray[i]*ray[j]);
        A[i][3]+=weight*e[i];
      }
    }
    const step=solve(A);
    if(!step)break;
    rotation=turn(rotation,step);
  }
  return matches.map(({p,q})=>f*Math.hypot(...cross(unit(rotate(rotation,p)),unit(q))));
}

export function relativePose(matches,f){
  if(matches.length<12)return;
  const dx=median(matches.map(({q,p})=>q[0]-p[0])),dy=median(matches.map(({q,p})=>q[1]-p[1]));
  const errors=rotationErrors(matches,f);
  if(errors.filter(x=>x<.95).length>matches.length*.78||median(errors)<.62)return;
  let best;
  for(const axis of [[dx,dy,0],[1,0,0],[0,1,0],[0,0,1],[1,1,0],[1,-1,0]]){
    if(!Math.hypot(...axis))continue;
    const candidate=optimize(matches,f,axis);
    if(candidate&&(!best||candidate.score>best.score))best=candidate;
  }
  return best;
}

// Translating to the same camera centre twice does not make two
// independent baselines. Compare centres after bringing both to one scale.
function separate(a,b,f){
  let distance=0;
  for(let i=0;i<3;i++){
    const coordinate=({R,t})=>R[0][i]*t[0]+R[1][i]*t[1]+R[2][i]*t[2];
    distance+=(coordinate(a)-coordinate(b))**2;
  }
  return distance*f*f>1.5**2;
}

// All cameras observe the same landmarks in the reference. Only combine
// baselines when their independent triangulations agree after scale alignment.
export function alignViews(views,f){
  let best;
  for(const a of views)for(const b of views){
    if(a===b)continue;
    const common=[];
    for(const [id,p] of a.tracks){
      const q=b.tracks.get(id);
      if(q)common.push([p,q]);
    }
    if(common.length<9)continue;
    const ratio=median(common.map(([p,q])=>p.d/q.d));
    const agreed=common.filter(([p,q])=>Math.abs(Math.log(p.d/q.d/ratio))<.19);
    if(agreed.length<Math.max(9,.55*common.length))continue;
    const score=agreed.length*Math.min(1,Math.min(a.separation,b.separation)/7)*
      (dot(a.t,b.t)<0 ? 1.45 : 1)*(1+.002*(a.score+b.score));
    if(best&&best.score>=score)continue;
    const aligned={...b,t:b.t.map(x=>x/ratio)};
    if(f&&!separate(a,aligned,f))continue;
    const samples=agreed.map(([p,q])=>({x:p.x,y:p.y,d:(p.d+q.d*ratio)*.5}));
    best={left:a,right:aligned,samples,score};
  }
  return best;
}

// Plane sweep in inverse depth. Require agreement in both other views
// for reconstruction. Only the provisional pair uses a single match.
function sweep(ray,kernels,cameras,f,w,h,low,high){
  let speed=0;
  const rays=[];
  for(const camera of cameras){
    const p=rotate(camera.R,ray),t=camera.t;
    rays.push({p,x:NaN,y:NaN,score:0});
    speed=Math.max(speed,f*Math.hypot(t[0]*p[2]-p[0]*t[2],t[1]*p[2]-p[1]*t[2])/(p[2]*p[2]));
  }
  if(speed<2)return;
  const n=clamp(Math.ceil((high-low)*speed*1.35),6,104),step=(high-low)/n;
  let best=-1,second=-1,chosen=0,bestWeak=0;
  const scores=new Float32Array(n+1);
  for(let i=0;i<=n;i++){
    const d=low+i*step;
    let total=0,weak=1;
    for(let j=0;j<cameras.length;j++){
      const {t,image}=cameras[j],cache=rays[j],{p}=cache,z=p[2]+d*t[2];
      if(z<.25){total=-2;break;}
      const x=Math.round((p[0]+d*t[0])*f/z+w/2),y=Math.round((p[1]+d*t[1])*f/z+h/2);
      // Consecutive inverse depths often visit the same pixel, especially
      // on the shorter baseline. Its integer patch score is unchanged.
      if(cache.x!==x||cache.y!==y){
        cache.x=x;cache.y=y;cache.score=ncc(kernels,image,x,y,3);
      }
      const s=cache.score;
      weak=Math.min(weak,s);
      total+=s;
      if(s<.36){total=-2;break;}
    }
    const score=scores[i]=total/cameras.length;
    if(score>best){best=score;chosen=i;bestWeak=weak;}
  }
  if(best<.71||bestWeak<.55||cameras.length===1&&best<.88)return;
  for(let i=0;i<=n;i++)if(Math.abs(i-chosen)*speed*step>2.2)second=Math.max(second,scores[i]);
  if(second>best-(cameras.length===1? .09 : .045))return;
  const sub=chosen>0&&chosen<n?peak(scores[chosen-1],best,scores[chosen+1]):0;
  return low+(chosen+sub)*step;
}

// Suppress isolated samples. Gap filling for display happens later,
// separately from the point evidence exported to PLY.
function filtered(depth,cols,rows){
  const result=new Float32Array(depth.length);
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const i=y*cols+x,here=depth[i],near=[];
    for(let v=Math.max(0,y-1);v<=Math.min(rows-1,y+1);v++)
      for(let u=Math.max(0,x-1);u<=Math.min(cols-1,x+1);u++){
        const value=depth[v*cols+u];
        if(value&&(!here||Math.abs(value-here)<.10*here))near.push(value);
      }
    if(here&&near.length>=3)result[i]=.4*here+.6*median(near);
  }
  return result;
}

// Fill weak-texture interiors only inside locally supported regions.
// Each accepted span has independent depth on both sides and low variation.
// Stop at discontinuities. Confidence and coverage are reported separately.
function completeSurface(input,cols,rows){
  const output=input.slice(),span=Math.max(6,Math.floor(Math.min(cols,rows)*.10));
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
    const k=y*cols+x;
    if(input[k])continue;
    const predictions=[];
    for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1],[1,2],[2,-1],[1,-2],[2,1]]){
      let a=0,b=0,l=0,r=0;
      const step=dx+dy*cols;
      for(let i=1;i<=span;i++){
        if(!a&&x-dx*i>=0&&y-dy*i>=0&&y-dy*i<rows){a=input[k-i*step];l=i;}
        if(!b&&x+dx*i<cols&&y+dy*i>=0&&y+dy*i<rows){b=input[k+i*step];r=i;}
        if(a&&b)break;
      }
      if(a&&b&&Math.max(a,b)<Math.min(a,b)*1.23)predictions.push((a*r+b*l)/(l+r));
    }
    if(predictions.length<2)continue;
    const m=median(predictions),consistent=predictions.filter(d=>Math.abs(d-m)<.065*m);
    if(consistent.length>=Math.max(2,predictions.length*.66))output[k]=m;
  }
  return output;
}

// The previous mesh supplies a search interval only. Its interpolated
// vertices never qualify as measurements in the more detailed pass.
function localRange(prior,x,y,w,h,low,high){
  const i=Math.round(((x+.5)*prior.width/w-4.5)/prior.spacing);
  const j=Math.round(((y+.5)*prior.height/h-4.5)/prior.spacing);
  let a=Infinity,b=0,n=0;
  for(let v=Math.max(j-1,0);v<=Math.min(j+1,prior.rows-1);v++)
    for(let u=Math.max(i-1,0);u<=Math.min(i+1,prior.cols-1);u++){
      const d=prior.grid[v*prior.cols+u];
      if(d){n++;a=Math.min(a,d);b=Math.max(b,d);}
    }
  if(n<3||b>1.16*a)return;
  return [Math.max(low,a*.91),Math.min(high,b*1.09)];
}

// A patch on a slanted or low-contrast surface can fail the wide search.
// Recheck near an observed neighbour using a larger footprint and continuous
// projection in BOTH support photos. A neighbouring range is a proposal,
// never a measurement. A flat patch or inconsistent colours stay unknown.
function growMatches(input,cols,rows,spacing,image,cameras,f,wide){
  const {gray,w,h}=image,out=input.slice(),q=new Float32Array(25);
  const offsets=[-1,1,-cols,cols,-cols-1,-cols+1,cols-1,cols+1];
  const candidates=new Float32Array(8);
  const rays=cameras.map(({R,t,image})=>({R,t,image}));
  for(let j=2;j<rows-2;j++)for(let i=2;i<cols-2;i++){
    const k=j*cols+i;
    if(input[k])continue;
    const x=i*spacing+4,y=j*spacing+4,mid=x+y*w;
    let n=0;
    for(const offset of offsets){
      const p=k+offset,d=input[p];
      if(!d||Math.abs(gray[mid]-gray[4+(p%cols)*spacing+w*(4+Math.floor(p/cols)*spacing)])>20)continue;
      candidates[n++]=d;
    }
    if(n<3&&!wide)continue;
    let seed=0,support=0;
    for(let u=0;u<n;u++){
      let sum=0,m=0;
      for(let v=0;v<n;v++)if(Math.abs(candidates[u]-candidates[v])<.057*candidates[u]){
        sum+=candidates[v];m++;
      }
      if(m>support){support=m;seed=sum/m;}
    }
    if(support<3||support<n*.66){
      if(!wide)continue;
      // Use the coarse plane only as a proposal. Each accepted site still
      // needs bilateral photometric agreement along its own full-size ray.
      const cx=Math.floor(x/4),cy=Math.floor(y/4),coarse=image.quarter;
      const index=cx+cy*coarse.w;
      if(!wide.seen[index]){
        wide.seen[index]=1;
        const kernel=patch(coarse,cx,cy,3);
        if(kernel)wide.values[index]=sweep([(cx-coarse.w/2)*4/f,(cy-coarse.h/2)*4/f,1],
          kernel,wide.others,f/4,coarse.w,coarse.h,wide.low,wide.high)||0;
      }
      seed=wide.values[index];
      if(!seed)continue;
    }
    const stride=spacing>=4?4:3;
    let sum=0,sq=0,m=0;
    for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++){
      const c=q[m++]=gray[mid+stride*(v*w+u)];
      sum+=c;sq+=c*c;
    }
    const variance=sq-sum*sum/25;
    if(variance<64)continue;
    const rx=(x-w/2)/f,ry=(y-h/2)/f;
    let speed=0;
    for(const r of rays){
      const {R,t}=r;
      r.a=R[0][0]*rx+R[0][1]*ry+R[0][2];
      r.b=R[1][0]*rx+R[1][1]*ry+R[1][2];
      r.c=R[2][0]*rx+R[2][1]*ry+R[2][2];
      speed=Math.max(speed,f*Math.hypot(t[0]*r.c-r.a*t[2],t[1]*r.c-r.b*t[2])/(r.c+t[2]*seed)**2);
    }
    if(speed*seed<4)continue;
    const step=Math.min(.026*seed,.9/speed);
    let best=.82,chosen=0;
    for(const s of [0,-1,1,-2,2]){
      const d=seed+s*step;
      let score=0;
      for(const {a,b,c,t,image:target} of rays){
        const z=c+d*t[2],px=w/2+f*(a+d*t[0])/z,py=h/2+f*(b+d*t[1])/z;
        if(z<.25||px<2*stride||py<2*stride||px>=w-2*stride-1||py>=h-2*stride-1)break;
        const ux=px|0,uy=py|0,fx=px-ux,fy=py-uy,g=target.gray;
        let l=0,r=0,p=0,idx=0;
        for(let v=-2;v<=2;v++)for(let u=-2;u<=2;u++){
          const o=ux+uy*w+stride*(v*w+u);
          const value=(1-fy)*(g[o]*(1-fx)+g[o+1]*fx)+fy*(g[o+w]*(1-fx)+g[o+w+1]*fx);
          l+=value;r+=value*value;p+=q[idx++]*value;
        }
        const contrast=r-l*l/25;
        if(contrast<56||Math.abs(l-sum)>25*18)break;
        const agreement=(p-sum*l/25)/Math.sqrt(variance*contrast);
        if(agreement<.71)break;
        score+=agreement*.5;
      }
      score-=.01*Math.abs(s);
      if(score>best){best=score;chosen=d;}
    }
    if(chosen)out[k]=chosen;
  }
  return out;
}

export function reconstruct(image,{samples,left,right,prior,guide,alternate,additional},factor=.9,budget=48000,live=false){
  const {w,h}=image,f=Math.max(w,h)*factor;
  let spacing=Math.max(2,Math.ceil(Math.sqrt(w*h/Math.min(budget,prior?62500:48000))));
  // Search sparsely for seeds. Full frames up to 640 px can afford one
  // subpixel recheck per 2×2 cell, keeping the mesh in 16-bit indices.
  if(!live&&!prior&&budget>=32000&&w*h<=250000&&spacing===3)spacing=4;
  let cols=Math.floor((w-9)/spacing)+1,rows=Math.floor((h-9)/spacing)+1;
  let depth=new Float32Array(cols*rows);
  const distribution=samples.map(p=>p.d).sort((a,b)=>a-b);
  const low=Math.max(.14,distribution[Math.floor(distribution.length*.04)]*.55);
  const high=Math.min(5,distribution[Math.floor(distribution.length*.96)]*1.55);
  const cameras=[left,right];
  const suggested=alternate&&new Uint8Array(depth.length);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=i*spacing+4,y=j*spacing+4;
    const kernel=patch(image,x,y,3);
    if(!kernel)continue;
    const range=prior&&localRange(prior,x,y,w,h,low,high);
    if(prior&&(!range||range[0]>=range[1]))continue;
    const d=sweep([(x-w/2)/f,(y-h/2)/f,1],kernel,cameras,f,w,h,range?range[0]:low,range?range[1]:high);
    if(d)depth[j*cols+i]=d;
  }
  depth=filtered(depth,cols,rows);
  // Re-test weak areas with a wider patch footprint. Never mix camera
  // baselines: the two scales project the same 3D rays.
  if(image.half&&cameras.every(camera=>camera.image.half)){
    const coarse=image.half;
    const others=cameras.map(camera=>({...camera,image:camera.image.half}));
    const backup=additional?.length&&alternate?.every(c=>c.image.half)?alternate.map(c=>({...c,image:c.image.half})):null;
    const rangeB=backup&&additional.map(p=>p.d).sort((a,b)=>a-b);
    const loB=backup&&Math.max(.14,rangeB[Math.floor(rangeB.length*.04)]*.7);
    const hiB=backup&&Math.min(10,rangeB[Math.floor(rangeB.length*.96)]*1.25);
    const values=new Float32Array(depth.length);
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const k=j*cols+i;
      if(depth[k]){values[k]=depth[k];continue;}
      const x=Math.floor((i*spacing+4)/2),y=Math.floor((j*spacing+4)/2);
      const kernel=patch(coarse,x,y,3);
      if(!kernel)continue;
      const ray=[(x-coarse.w/2)*2/f,(y-coarse.h/2)*2/f,1];
      const range=prior&&localRange(prior,i*spacing+4,j*spacing+4,w,h,low,high);
      const narrow=range&&range[0]<range[1];
      const d=sweep(ray,kernel,others,f/2,coarse.w,coarse.h,narrow?range[0]:low,narrow?range[1]:high);
      if(d)values[k]=d;
      else if(backup){
        // Supplemental low-resolution matches are proposals. Require a
        // second, continuous full-resolution check before exporting them.
        values[k]=sweep(ray,kernel,backup,f/2,coarse.w,coarse.h,loB,hiB)||0;
        if(values[k])suggested[k]=1;
      }
    }
    const checked=filtered(values,cols,rows);
    for(let i=0;i<depth.length;i++)if(!depth[i])depth[i]=checked[i];
  }
  if(!live){
    let wide;
    if(!prior&&image.quarter&&cameras.every(c=>c.image.quarter)){
      const size=image.quarter.gray.length;
      wide={low,high,seen:new Uint8Array(size),values:new Float32Array(size),
        others:cameras.map(c=>({...c,image:c.image.quarter}))};
    }
    depth=growMatches(depth,cols,rows,spacing,image,cameras,f,wide);
  }
  if(live||budget>=32000){
    const source={grid:depth,cols,rows,spacing,suggested};
    if(!live){
      spacing=Math.max(2,Math.ceil(Math.sqrt(w*h/62500)));
      cols=Math.floor((w-9)/spacing)+1;rows=Math.floor((h-9)/spacing)+1;
    }
    depth=filtered(densify(image,cameras,f,source,{cols,rows,spacing},guide,alternate),cols,rows);
  }
  return surfaceFromDepth({width:w,height:h,focal:f,cols,rows,spacing,tracks:samples.length},depth,live);
}


// In a disocclusion the background can have excellent patch correlation
// while the centre pixel belongs to a closer object. Use independent depth
// on each side of the contour. Inferred samples never vote here.
function guardContours(surface,evidence,cols,rows){
  for(let k=0;k<surface.length;k++){
    const d=surface[k];
    if(!d||evidence[k])continue;
    const x=k%cols,y=Math.floor(k/cols);
    let other=0;
    for(let v=Math.max(0,y-3);v<=Math.min(rows-1,y+3)&&other<3;v++){
      for(let u=Math.max(0,x-3);u<=Math.min(cols-1,x+3);u++){
        const p=evidence[u+v*cols];
        if(p&&Math.abs(p-d)>.16*Math.min(p,d))other++;
      }
    }
    if(other>=3)surface[k]=0;
  }
}

// Re-tessellate in the same camera coordinates after cross-view fusion.
// Keep the input observation mask separate from all hole repairs.
export function surfaceFromDepth({width:w,height:h,focal:f,cols,rows,spacing,tracks},evidence,live=false,depth=evidence){
  for(const radius of [1,2,4]){
    const filled=depth.slice();
    for(let y=radius;y<rows-radius;y++)for(let x=radius;x<cols-radius;x++){
      const k=y*cols+x;
      if(depth[k])continue;
      let min=Infinity,max=0,sum=0,n=0;
      for(const delta of [radius,radius*cols,radius*(cols-1),radius*(cols+1)]){
        const a=depth[k-delta],b=depth[k+delta];
        if(a&&b){min=Math.min(min,a,b);max=Math.max(max,a,b);sum+=a+b;n+=2;}
      }
      if(n>=4&&max<min*1.095)filled[k]=sum/n;
    }
    depth=filled;
  }
  depth=completeSurface(depth,cols,rows);
  if(!live)guardContours(depth,evidence,cols,rows);
  return triangulateGrid({width:w,height:h,focal:f,cols,rows,spacing,tracks},evidence,depth,live);
}

// An extension must follow the diagonal already used by the original
// triangle, otherwise its new half would overlap a measured face.
export function gridFaces(cols,rows,depth,face,base){
  for(let j=0;j<rows-1;j++)for(let i=0;i<cols-1;i++){
    const a=j*cols+i,b=a+1,c=a+cols,d=c+1;
    const fixed=base&&base[a]&&base[b]&&base[c]&&base[d];
    if(fixed)continue;
    const three=base&&Number(!!base[a])+Number(!!base[b])+Number(!!base[c])+Number(!!base[d])===3;
    if(three?base[a]&&base[d]:Math.abs(depth[a]-depth[d])<Math.abs(depth[b]-depth[c])){
      face(a,c,d);face(a,d,b);
    }else{face(a,c,b);face(b,c,d);}
  }
}

// One byte per cell records the diagonal and any rejected half. Recreating
// faces from post-consensus depths can otherwise reconnect a removed edge.
export function gridTopology({width,height,cols,rows,spacing,uv,triangles:t,count}){
  const nodes=new Uint32Array(count),mask=new Uint8Array(cols*rows);
  for(let i=0;i<count;i++){
    const x=Math.round((uv[2*i]*width-4.5)/spacing);
    const y=Math.round((uv[2*i+1]*height-4.5)/spacing);
    nodes[i]=x+y*cols;
  }
  for(let i=0;i<t.length;i+=3){
    // Same four windings as gridFaces, including appended guided faces.
    const a=nodes[t[i]],b=nodes[t[i+1]],c=nodes[t[i+2]];
    if(b-a===cols-1)mask[a-1]|=8;
    else if(b-a===cols+1)mask[a]|=2;
    else mask[a]|=c-a===cols+1?1:4;
  }
  return mask;
}

function replayFaces(mask,cols,face){
  for(let a=0;a<mask.length;a++){
    const bits=mask[a];
    if(!bits)continue;
    const b=a+1,c=a+cols,d=c+1;
    if(bits&1)face(a,c,d);
    if(bits&2)face(a,d,b);
    if(bits&4)face(a,c,b);
    if(bits&8)face(b,c,d);
  }
}

// Re-use the exact grid when an HQ pass retains a previously solved camera.
export function triangulateGrid({width:w,height:h,focal:f,cols,rows,spacing,tracks},evidence,depth,live=false,topology){
  const coords=[],uv=[],faces=[],indices=new Int32Array(depth.length).fill(-1);
  let covered=0;
  function face(a,b,c){
    const lo=Math.min(depth[a],depth[b],depth[c]),hi=Math.max(depth[a],depth[b],depth[c]);
    if(!lo||!topology&&hi>lo*1.12)return;
    for(const k of [a,b,c]){
      if(indices[k]===-1){
        const x=(k%cols)*spacing+4,y=Math.floor(k/cols)*spacing+4,z=1/depth[k];
        indices[k]=coords.length/3;
        coords.push((x-w/2)*z/f,(h/2-y)*z/f,-z);
        uv.push((x+.5)/w,(y+.5)/h);
      }
      faces.push(indices[k]);
    }
    covered++;
  }
  if(topology)replayFaces(topology,cols,face);
  else gridFaces(cols,rows,depth,face);
  const coverage=covered/(2*(cols-1)*(rows-1));
  if(coverage<.025)return;
  let measured=0;
  const observed=new Uint8Array(coords.length/3);
  for(let k=0;k<indices.length;k++){
    if(indices[k]<0)depth[k]=0;
    else if(evidence[k]){observed[indices[k]]=1;measured++;}
  }
  if(measured<150)return;
  return {width:w,height:h,focal:f,observed,positions:Float32Array.from(coords),uv:Float32Array.from(uv),
    triangles:Uint16Array.from(faces),count:coords.length/3,coverage,measured,grid:live?evidence:depth,cols,rows,spacing,tracks};
}

// Browser video frames do not report focal length. Retry a wider field
// of view using the same matches before declaring a gap. These are priors,
// not calibrated camera parameters.
function baselines(pairs,size,factors=[.9,.48]){
  if(pairs.filter(p=>p.matches.length>=12).length<2)return;
  let best;
  for(const factor of factors){
    const ray=p=>[p[0]*.9/factor,p[1]*.9/factor,1];
    const views=[];
    for(const pair of pairs){
      const {matches,side,image}=pair;
      // Cache solved and rejected baselines when a farther view is tried.
      pair.poses??=new Map();
      if(!pair.poses.has(factor)){
        const scaled=factor===.9?matches:matches.map(m=>({...m,p:ray(m.p),q:ray(m.q)}));
        pair.poses.set(factor,relativePose(scaled,size*factor));
      }
      const pose=pair.poses.get(factor);
      if(pose)views.push({...pose,side,image});
    }
    const alignment=alignViews(views,size*factor);
    if(alignment&&(!best||alignment.score>best.alignment.score))best={alignment,views,factor};
    if(best?.alignment.samples.length>=24)break;
  }
  return best;
}

export function colorsFor(mesh,data,tiles){
  const {width,height,uv,count}=mesh;
  const rgb=new Uint8Array(3*count);
  for(let i=0;i<count;i++){
    const u=uv[2*i],v=uv[2*i+1];
    const p=(Math.floor(u*width)+Math.floor(v*height)*width)*4;
    if(tiles&&mesh.observed[i])tiles[Math.floor(u*6)+6*Math.floor(v*4)]++;
    for(let j=0;j<3;j++)rgb[3*i+j]=data[p+j];
  }
  return rgb;
}

// A two-view estimate is only a live cue. Never use it as the input to
// registration, three-view fusion, measurement or any file writer.
export function pairPreview(frames){
  if(frames.length!==2)return;
  const [{width:w,height:h},ref]=frames;
  if(w!==ref.width||h!==ref.height||Math.max(w,h)>384||Math.min(w,h)<80)return;
  const a=pyramid(ref),b=pyramid(frames[0]),f=.9*Math.max(w,h);
  const matches=correspondences(a,b);
  const pose=relativePose(matches,f);
  if(!pose||pose.tracks.size<16||pose.separation<3)return;
  const depths=[...pose.tracks.values()].map(p=>p.d).sort((u,v)=>u-v);
  const lo=Math.max(.15,depths[Math.floor(depths.length*.05)]*.68);
  const hi=Math.min(4,depths[Math.floor(depths.length*.95)]*1.4);
  const cameras=[{...pose,image:b[0]}];
  const spacing=Math.max(2,Math.ceil(Math.sqrt(w*h/9000)));
  const cols=Math.floor((w-9)/spacing)+1,rows=Math.floor((h-9)/spacing)+1;
  const candidates=new Float32Array(cols*rows);
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const x=4+i*spacing,y=4+j*spacing,kernel=patch(a[0],x,y,3);
    if(!kernel)continue;
    const ray=[(x-w*.5)/f,(y-h*.5)/f,1];
    const d=sweep(ray,kernel,cameras,f,w,h,lo,hi);
    if(d)candidates[j*cols+i]=d;
  }
  const depth=filtered(candidates,cols,rows),xyz=[],colors=[],tiles=new Set();
  for(let k=0;k<depth.length;k++){
    const d=depth[k];
    if(!d)continue;
    const x=4+k%cols*spacing,y=4+Math.floor(k/cols)*spacing,p=4*(y*w+x);
    xyz.push((x-w*.5)/(f*d),(h*.5-y)/(f*d),-1/d);
    colors.push(ref.data[p],ref.data[p+1],ref.data[p+2]);
    tiles.add(Math.floor(x*5/w)+5*Math.floor(y*4/h));
  }
  if(xyz.length<240||tiles.size<4)return;
  return {width:w,height:h,focal:f,spacing,positions:Float32Array.from(xyz),
    rgb:Uint8Array.from(colors),count:xyz.length/3,provisional:true};
}

// When the coarse corners have little common support, follow a denser
// set of full-resolution corners through both pyramids. Keep the same IDs
// on both sides so a landmark must survive *both* independent camera fits.
function motionPairs(levels,work,factor=.9){
  const ref=levels[1];
  const {w,h}=ref[0],f=factor*Math.max(w,h),ray=(x,y)=>[(x-w/2)/f,(y-h/2)/f,1];
  if(!work.rays){
    const active=landmarks([ref[0]]).map(({u,v},id)=>({x:u,y:v,id}));
    work.rays=[0,2].map(side=>trace(ref,levels[side],active));
  }
  return [0,2].map((side,i)=>{
    const target=levels[side],matches=[],used=new Set();
    for(const {p,q} of work.rays[i]){
      const key=Math.round(q[0]/3)+Math.round(q[1]/3)*w;
      if(used.has(key)||blockedAt(ref[0].material,p.x,p.y,w,h)||blockedAt(target[0].material,q[0],q[1],w,h))continue;
      used.add(key);
      matches.push({...p,p:ray(p.x,p.y),q:ray(...q)});
    }
    return {matches,image:target[0],side};
  });
}

// RGB always comes from the centre exposure. Each worker request owns
// its scratch data. Unsuccessful fits can reuse the same rays and pyramid.
export function liveSurface(frames,budget=13000,work={}){
  if(frames.length!==3)return;
  const {width,height}=frames[1],size=Math.max(width,height);
  if(frames.some(f=>f.width!==width||f.height!==height))return;
  const levels=work.levels=frames.map(pyramid),ref=levels[1];
  // Even an exact revisit of a textured wall can have thousands of
  // matches. Never count the same image as two independent exposures.
  for(const [i,j] of [[0,1],[1,2],[0,2]]){
    const a=levels[i][0].gray,b=levels[j][0].gray;
    if(a.every((v,k)=>v===b[k])){work.duplicate=true;return;}
  }
  const features=landmarks(ref);
  const pairs=[0,2].map(side=>({matches:correspondences(ref,levels[side],features),image:levels[side][0],side}));
  const preferred=[.9,.48,.62,.75].find(f=>f*size===work.focal);
  const solve=p=>preferred&&baselines(p,size,[preferred])||baselines(p,size);
  function surface(set){
    if(!set)return;
    const {alignment,views,factor}=set;
    const mesh=reconstruct(ref[0],alignment,factor,budget,true);
    if(!mesh)return;
    return liveResult(mesh,frames[1],alignment,views[1]);
  }
  const first=surface(solve(pairs));
  if(first||work.backup||size>640||features.length<5)return first;
  const wide=motionPairs(levels,work);
  return surface(solve(wide)||baselines(wide,size,[.62,.75]));
}

function liveResult(mesh,{width,height,data},alignment,{R,t,tracks}){
  const focal=mesh.focal;
  const {positions,count,grid,cols,rows,spacing,coverage}=mesh;
  const tiles=new Uint16Array(24),rgb=colorsFor(mesh,data,tiles);
  const eye=side=>{
    const {R,t}=alignment.left.side===side?alignment.left:alignment.right;
    const axis=i=>R[0][i]*t[0]+R[1][i]*t[1]+R[2][i]*t[2];
    return {x:-axis(0),y:axis(1),z:axis(2)};
  };
  return {width,height,focal,positions,count,rgb,uv:mesh.uv,triangles:mesh.triangles,observed:mesh.observed,tiles,grid,cols,rows,spacing,coverage,
    before:eye(0),after:eye(2),afterPose:{R,t,tracks},views:[0,1,2]};
}

function depthAt(surface,x,y){
  const {cols,rows,grid,spacing}=surface;
  const u=Math.round((x-4)/spacing),v=Math.round((y-4)/spacing);
  if(u<1||u>=cols-1||v<1||v>=rows-1)return 0;
  const k=v*cols+u;
  if(grid[k])return grid[k];
  const near=[grid[k-1],grid[k+1],grid[k-cols],grid[k+cols]].filter(Boolean);
  return near.length>=2?median(near):0;
}

// Align local models only when independently estimated depths support the
// same relative scale in both cameras. Keep unverified components separate.
export function linkSurfaces(a,b,pose){
  if(!pose||a.width!==b.width||a.height!==b.height||a.focal!==b.focal)return;
  const evidence=[];
  for(const {x,y,p,q,d} of pose.tracks.values()){
    const u=depthAt(a,x,y),v=depthAt(b,q[0]*b.focal+b.width/2,q[1]*b.focal+b.height/2);
    const z=dot(pose.R[2],p)/d+pose.t[2];
    if(u&&v&&z>0)evidence.push([d/u,1/(v*z)]);
  }
  if(evidence.length<9)return;
  const sa=median(evidence.map(e=>e[0])),sb=median(evidence.map(e=>e[1]));
  if(sa/sb<.3||sa/sb>3)return;
  const support=evidence.filter(([u,v])=>Math.abs(u/sa-1)<.16&&Math.abs(v/sb-1)<.16);
  if(support.length<Math.max(9,evidence.length*.62))return;
  const signs=[1,-1,-1],basis=identity().map((row,i)=>row.map((_,j)=>signs[i]*signs[j]*pose.R[j][i]));
  const offset=rotate(basis,pose.t.map((v,i)=>-v*sa*signs[i]));
  return {basis,offset,scale:sa/sb,matches:support.length};
}
export function resection(matches,reference,f){
  let R=identity(),t=[0,0,0];
  for(let iter=0;iter<14;iter++){
    const A=Array.from({length:6},()=>new Float64Array(7));
    const threshold=Math.max(1.25,8*Math.pow(.74,iter));
    for(const {id,p,q} of matches){
      const d=reference.get(id),[x,y,z]=rotate(R,p),Z=z+t[2]*d;
      if(Z<.25)continue;
      const u=(x+t[0]*d)/Z,v=(y+t[1]*d)/Z;
      const a=q[0]-u,b=q[1]-v;
      const weight=1/(Z*Z*(1+(a*a+b*b)*(f/threshold)**2));
      const jx=[-u*y,z+x*u,-y,d,0,-u*d,a*Z],jy=[-z-v*y,x*v,x,0,d,-v*d,b*Z];
      for(let j=0;j<6;j++)for(let k=0;k<7;k++)A[j][k]+=weight*(jx[j]*jx[k]+jy[j]*jy[k]);
    }
    for(let j=0;j<6;j++)A[j][j]+=.00001;
    const step=solve(A);
    if(!step)return;
    if(Math.hypot(...step)<1e-7)break;
    R=turn(R,step.slice(0,3));
    t=t.map((v,i)=>v+step[i+3]);
  }
  return {R,t};
}

// A short step can be too small to calibrate two new baselines from scratch.
// Reproject established depth into the middle camera, then solve its motion
// to the new photograph with robust 3D-to-2D reprojection residuals.
function followSurface(frames,previous,work,budget=13000){
  const {width:w,height:h,focal:f,afterPose:pose}=previous;
  if(!pose||frames.some(frame=>frame.width!==w||frame.height!==h))return;
  const depths=[];
  for(const {x,y,d} of pose.tracks.values()){
    const z=depthAt(previous,x,y);
    if(z)depths.push(d/z);
  }
  if(depths.length<14)return;
  const scale=median(depths),translation=pose.t.map(t=>t*scale);
  const levels=work.levels||frames.map(pyramid),factor=f/Math.max(w,h);
  const [{matches:prior},{matches:next}]=motionPairs(levels,work,factor);
  const reference=new Map();
  for(const {q,id,p} of prior){
    const d=depthAt(previous,q[0]*f+w/2,q[1]*f+h/2);
    if(!d)continue;
    // Depth on a sparse grid belongs to a nearby pixel. Refine the
    // inverse depth on the actual feature ray when this pair has parallax.
    const r=rotate(pose.R,q),z=r[2]+translation[2]*d;
    const a=translation[0]-p[0]*translation[2],b=translation[1]-p[1]*translation[2];
    const x=p[0]*r[2]-r[0],y=p[1]*r[2]-r[1];
    if(z<=.15*d||f*Math.hypot(x-a*d,y-b*d)>=1.8*z)continue;
    // One pixel of image noise and a 10% relative prior on inverse depth.
    const variance=(z/(f*d*.1))**2;
    const refined=(a*x+b*y+variance*d)/(a*a+b*b+variance);
    const depth=r[2]/refined+translation[2];
    if(Math.abs(refined/d-1)<.25&&depth>.15)reference.set(id,1/depth);
  }
  const matches=next.filter(m=>reference.has(m.id));
  if(matches.length<16||matches.length<.2*next.length)return;
  // Alternate pose and inverse-depth refinement with the previous
  // camera fixed. Penalize changes to its scale. The other ray still
  // has to corroborate the result independently below.
  const adjusted=new Map(reference);
  function residual({R,t}){
    return median(matches.map(({id,p,q})=>{
      const v=rotate(R,p).map((value,i)=>value+t[i]*adjusted.get(id));
      return v[2]>.25?f*Math.hypot(v[0]/v[2]-q[0],v[1]/v[2]-q[1]):Infinity;
    }));
  }
  // Stop as soon as both the camera error and the two depth fields
  // agree. Allow one additional mesh after refining a failed fit.
  const pan=median(rotationErrors(matches,f));
  let retry=0;
  for(let pass=0;pass<8;pass++){
    const poseFit=resection(matches,adjusted,f);
    if(!poseFit)return;
    const error=residual(poseFit);
    if(pass>=retry&&error<1&&pan>Math.max(.3,error*1.5)){
      const candidate=confirm(poseFit,error);
      if(candidate&&linkSurfaces(previous,candidate,pose))return candidate;
      if(retry)return;
      retry=pass+2;
    }
    if(pass===7)return;
    for(const {id,p,q} of matches){
      const {R,t}=poseFit,v=rotate(R,p),z=v[2]+t[2]*adjusted.get(id);
      if(z<=.25)continue;
      const a=t[0]-q[0]*t[2],b=t[1]-q[1]*t[2],x=q[0]*v[2]-v[0],y=q[1]*v[2]-v[1];
      const d=reference.get(id),deviation=f*Math.hypot(x-a*d,y-b*d)/z;
      const weight=(z/(f*d*.05))**2*(1+(deviation/2)**2);
      const proposal=(a*x+b*y+weight*d)/(a*a+b*b+weight);
      if(Math.abs(proposal/d-1)<.12)adjusted.set(id,proposal);
    }
  }

  function confirm({R,t},error){
    // Independently triangulate with the new ray. Reject rotations, nearly
    // stationary pairs and features inconsistent with the previous depth.
    const tracks=new Map(),cells=new Set(),motion=[];
    for(const m of matches){
      const {p,q,id,x,y}=m;
      const v=rotate(R,p);
      const a=t[0]-q[0]*t[2],b=t[1]-q[1]*t[2];
      const dx=q[0]*v[2]-v[0],dy=q[1]*v[2]-v[1];
      const d=(a*dx+b*dy)/(a*a+b*b);
      const angle=f*Math.hypot(dx,dy);
      if(!(angle>1.25&&d>.2&&d<5&&v[2]+t[2]*d>.25&&Math.abs(d/reference.get(id)-1)<.25&&
          f*Math.hypot(dx-a*d,dy-b*d)<1.4))continue;
      tracks.set(id,{...m,d});
      motion.push(angle);cells.add(Math.floor(6*x/w)+6*Math.floor(4*y/h));
    }
    if(tracks.size<Math.max(14,matches.length/3)||cells.size<5)return;
    // Small displacements are useful only if the model beats a pure pan by
    // more than the tracking noise and retains measurable parallax.
    if(!(median(motion)>Math.max(1.5,error*4)))return;
    const inverse=identity().map((row,i)=>row.map((_,j)=>pose.R[j][i]));
    const left={R:inverse,t:rotate(inverse,translation).map(x=>-x),side:0};
    const right={R,t,side:2};
    if(!separate(left,right,f))return;
    const set={left,right,samples:[...tracks.values()].map(({x,y,d})=>({x,y,d}))};
    return trackedMesh(frames,set,factor,tracks,budget,levels);
  }
}

function trackedMesh(frames,set,factor,tracks,budget,levels=frames.map(pyramid)){
  const alignment={...set,left:{...set.left,image:levels[0][0]},right:{...set.right,image:levels[2][0]}};
  const mesh=reconstruct(levels[1][0],alignment,factor,budget,true);
  if(!mesh)return;
  return {...liveResult(mesh,frames[1],alignment,{...set.right,tracks}),tracked:set};
}

export function refineSurface(frames,base,budget){
  if(!base.tracked)return liveSurface(frames,budget,{focal:base.focal});
  return trackedMesh(frames,base.tracked,base.focal/Math.max(base.width,base.height),base.afterPose.tracks,budget);
}

// When the baseline is too short, try an earlier exposure without moving
// the centre of the current window. The extra exposure stays a dependency
// of the result, so replacing it invalidates this link as well.
export function recoverSurface(frames,previous,backups=[],first,work={}){
  const fits=surface=>surface?.afterPose&&linkSurfaces(previous,surface,previous.afterPose);
  if(!previous?.afterPose||!backups.length||fits(first))return first;
  const tracked=!work.duplicate&&followSurface(frames,previous,work);
  if(tracked)return {...tracked,support:backups[0].id};
  for(const {id,small} of backups){
    const candidate=liveSurface([small,frames[1],frames[2]],13000,{focal:previous.focal,backup:true});
    if(fits(candidate))return {...candidate,support:id};
  }
  return first;
}

export function liveWindow(frames,previous,backups){
  if(frames.length!==3)return;
  const work={focal:previous?.focal};
  const first=liveSurface(frames,13000,work);
  return recoverSurface(frames,previous,backups,first,work);
}

export function toScene(mesh,transform){
  const {positions}=mesh;
  const world=new Float32Array(positions.length);
  const {basis,scale,offset}=transform;
  for(let k=0;k<positions.length;k+=3){
    const p=positions.subarray(k,k+3);
    for(let j=0;j<3;j++)world[k+j]=offset[j]+scale*dot(basis[j],p);
  }
  return {...mesh,positions:world,transform};
}
export function compose(a,b){
  const basis=a.basis.map(row=>row.map((_,j)=>row.reduce((sum,v,k)=>sum+v*b.basis[k][j],0)));
  const offset=rotate(a.basis,b.offset).map((v,k)=>a.offset[k]+a.scale*v);
  return {scale:a.scale*b.scale,basis,offset};
}

export function centers(scores,selected){
  if(selected!=null)return [selected];
  const n=scores.length,chosen=[];
  // Sample the length of the route, with a limited number of textured
  // surfaces resident on the phone. A specific photo can always be retried.
  const count=Math.min(9,Math.max(1,Math.ceil((n-2)/2)));
  for(let j=0;j<count;j++){
    const left=1+Math.floor(j*(n-2)/count),right=1+Math.floor((j+1)*(n-2)/count);
    let winner=left,top=-Infinity;
    for(let i=left;i<right;i++){
      const score=Math.log(1+scores[i])-.28*Math.abs(i-(left+right-1)/2);
      if(score>top){winner=i;top=score;}
    }
    chosen.push(winner);
  }
  return chosen;
}

export async function buildScene(scores,decode,report,selected,materials,links){
  const targets=centers(scores,selected),groups=[];
  const cache=new Map();
  const photo=async index=>{
    if(cache.has(index))return cache.get(index);
    const image=await decode(index),levels=pyramid(image);
    levels.rgba=image.data;
    levels[0].material=materials?.[index];
    if(cache.size>=5)cache.delete(cache.keys().next().value);
    cache.set(index,levels);return levels;
  };
  let previous,group,transform,accepted=0,attempted=0,linked=0;
  async function attempt(index){
    report({index,attempted,accepted,total:targets.length,stage:'align'});
    const ref=await photo(index),{w,h}=ref[0],features=landmarks(ref);
    const pairs=[];
    const distances=[...new Set([1,2,4,Math.max(3,Math.round(scores.length/targets.length)),8])];
    let set;
    // Corresponding directions can be tens of photographs apart. A station
    // label never supplies a pose or a baseline and cannot duplicate a match.
    const batches=distances.map(d=>[index-d,index+d]);
    if(links?.[index]?.length)batches.unshift(links[index]);
    const seen=new Set([index]);
    for(const batch of batches){
      for(const side of batch){
        if(!Number.isInteger(side)||side<0||side>=scores.length||seen.has(side))continue;
        seen.add(side);
        const target=await photo(side);
        pairs.push({matches:correspondences(ref,target,features),side,image:target[0]});
      }
      set=baselines(pairs,Math.max(w,h));
      if(set?.alignment.samples.length>=18)break;
    }
    if(!set)return;
    const {alignment,factor}=set;
    report({index,attempted,accepted,total:targets.length,stage:'depth'});
    const mesh=reconstruct(ref[0],alignment,factor);
    if(!mesh)return;
    mesh.rgb=colorsFor(mesh,ref.rgba);
    mesh.refs=[alignment.left.side,index,alignment.right.side].sort((a,b)=>a-b);
    mesh.index=index;
    const safe=guardMaterial(mesh,materials,[],true);
    if(safe)return {mesh:safe,ref,factor};
  }
  for(const center of targets){
    // Try a second, sharp reference inside a failed bin. Never substitute
    // another image when the user explicitly asked for a particular view.
    let result=await attempt(center);
    if(!result&&selected==null){
      const lo=1+Math.floor(attempted*(scores.length-2)/targets.length);
      const hi=1+Math.floor((attempted+1)*(scores.length-2)/targets.length);
      const others=Array.from({length:hi-lo},(_,i)=>lo+i).filter(i=>i!==center)
        .sort((a,b)=>scores[b]-scores[a]);
      for(const index of others.slice(0,2)){
        result=await attempt(index);
        if(result)break;
      }
    }
    attempted++;
    if(!result)continue;
    const {mesh,ref,factor}=result,{index}=mesh;
    let link;
    if(previous&&previous.focal===mesh.focal&&index-previous.index<=Math.max(10,2*scores.length/targets.length)){
      const old=await photo(previous.index);
      const between=relativePose(correspondences(old,ref,undefined,factor),mesh.focal);
      link=linkSurfaces(previous,mesh,between);
    }
    if(link){
      transform=compose(transform,link);linked++;
    }else{
      transform={basis:identity(),offset:[0,0,0],scale:1};
      group=[];groups.push(group);
    }
    group.push(toScene(mesh,transform));
    previous=mesh;accepted++;
  }
  groups.sort((a,b)=>b.reduce((s,m)=>s+m.coverage,0)-a.reduce((s,m)=>s+m.coverage,0));
  return {groups,attempted,accepted,linked};
}
