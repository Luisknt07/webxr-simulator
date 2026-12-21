// Poses are camera-to-world matrices. WebGL reads the flattened rows as
// columns, i.e. the inverse rotation for projection. No world units assumed.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(u,v)=>[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const unit=v=>{const n=Math.hypot(...v);return v.map(x=>x/n);};
const column=(m,j)=>m.map(row=>row[j]);
const transpose=m=>[0,1,2].map(j=>column(m,j));
const clamp=x=>Math.max(-1,Math.min(1,x));

function quaternion(m){
  const trace=m[0][0]+m[1][1]+m[2][2];
  if(trace>0)return unit([m[2][1]-m[1][2],m[0][2]-m[2][0],m[1][0]-m[0][1],1+trace]);
  const i=[0,1,2].reduce((i,k)=>m[k][k]>m[i][i]?k:i),j=(i+1)%3,k=(j+1)%3;
  const q=[];
  q[i]=1+2*m[i][i]-trace;q[j]=m[j][i]+m[i][j];q[k]=m[k][i]+m[i][k];
  q[3]=m[k][j]-m[j][k];
  return unit(q);
}

// Spherical interpolation also handles opposite headings in a room scan.
function rotation(a,b,t){
  if(!t||a===b)return a;
  if(t===1)return b;
  const p=quaternion(a),q=quaternion(b);
  const d=clamp(dot(p,q)+p[3]*q[3]),theta=Math.acos(Math.abs(d));
  const w=v=>theta<.001?v:Math.sin(theta*v)/Math.sin(theta);
  const [x,y,z,s]=unit(p.map((v,i)=>v*w(1-t)+q[i]*w(t)*(d<0?-1:1)));
  return [[1-2*(y*y+z*z),2*(x*y-z*s),2*(x*z+y*s)],
    [2*(x*y+z*s),1-2*(x*x+z*z),2*(y*z-x*s)],
    [2*(x*z-y*s),2*(y*z+x*s),1-2*(x*x+y*y)]];
}

export function blendPose(a,b,t,yaw=0,pitch=0){
  const basis=rotation(a.basis,b.basis,t);
  const rotate=(u,v,r)=>u.map((d,k)=>d*Math.cos(r)+v[k]*Math.sin(r));
  const [x,y,z]=transpose(basis);
  const right=rotate(x,z,yaw),back=rotate(z,x,-yaw);
  const up=rotate(y,back,-pitch),axis=rotate(back,y,pitch);
  const view=transpose([right,up,axis]).flat();
  return {view,eye:a.offset.map((v,k)=>v+(b.offset[k]-v)*t),scale:a.scale+(b.scale-a.scale)*t};
}

export function stationPose(stations,t,yaw=0,pitch=0){
  const i=Math.floor(t);
  return blendPose(stations[i].transform,stations[Math.min(i+1,stations.length-1)].transform,t-i,yaw,pitch);
}

// Keep all stations and reject only the long tails of the reconstruction
// for initial framing. Rotating the model never clips it to this box.
export function surveyFrame(stations,positions,count){
  const centers=stations.map(c=>c.transform.offset);
  const average=j=>[0,1,2].map(k=>stations.reduce((n,c)=>n+c.transform.basis[k][j],0)/stations.length);
  const base=stations[0].transform;
  const up=average(1),back=average(2);
  const basis=Math.hypot(...cross(up,back))>.05?(()=>{
    const x=unit(cross(up,back)),y=unit(up);
    return transpose([x,y,cross(x,y)]);
  })():base.basis;
  const axes=transpose(basis),samples=[[],[],[]];
  const stride=3*Math.max(1,Math.ceil(count/4096));
  for(let k=0;k<count*3;k+=stride){
    const p=[positions[k],positions[k+1],positions[k+2]];
    axes.forEach((axis,i)=>samples[i].push(dot(p,axis)));
  }
  const limits=samples.map((a,i)=>{
    a.sort((a,b)=>a-b);
    const tail=Math.floor(a.length*.01),path=centers.map(p=>dot(p,axes[i]));
    return [Math.min(a[tail]??Infinity,...path),Math.max(a[a.length-1-tail]??-Infinity,...path)];
  });
  const center=basis.map(r=>dot(r,limits.map(([a,b])=>(a+b)/2)));
  const size=Math.max(base.scale*.01,...limits.map(([a,b])=>b-a));
  const bounds=Array.from({length:8},(_,i)=>basis.map(r=>dot(r,limits.map((p,k)=>p[i>>k&1]))));
  const mapPoint=p=>[dot(p,axes[0]),dot(p,axes[2])];
  const path=centers.map(mapPoint);
  const range=path[0].map((_,k)=>{
    const values=path.map(p=>p[k]);
    return [Math.min(...values),Math.max(...values)];
  });
  const span=Math.max(.001*size,...range.map(([a,b])=>b-a));
  const locate=p=>mapPoint(p).map((v,i)=>.5+(v-(range[i][0]+range[i][1])/2)/span);
  return {size,center,basis,bounds,locate,mapPoint};
}

export function overviewPose(frame,aspect,yaw=0,pitch=0){
  const {basis,center,size,bounds}=frame;
  const ref={basis,offset:center,scale:size};
  const pose=blendPose(ref,ref,0,yaw-.32,pitch+.33);
  const x=[pose.view[0],pose.view[3],pose.view[6]],y=[pose.view[1],pose.view[4],pose.view[7]],z=[pose.view[2],pose.view[5],pose.view[8]];
  const focal=1.35*Math.min(1,aspect);
  let distance=.25*size;
  for(const p of bounds){
    const v=sub(p,center);
    distance=Math.max(distance,dot(v,z)+focal*Math.max(Math.abs(dot(v,x))/aspect,Math.abs(dot(v,y)))*1.1);
  }
  pose.eye=center.map((c,k)=>c+distance*z[k]);
  return pose;
}

export function screenPoint({eye,view,projection,scale},point){
  const [x,y,z]=sub(point,eye);
  const d=-(x*view[2]+y*view[5]+z*view[8]);
  if(d<=.012*scale)return null;
  return [.5+.5*projection[0]*(x*view[0]+y*view[3]+z*view[6])/d,
    .5-.5*projection[1]*(x*view[1]+y*view[4]+z*view[7])/d];
}

// Turning in place can expose a direction photographed by a different
// camera at the same stop. Never move the eye or borrow a distant wall.
export function turnPair(stations,pose,current){
  const {view,eye}=pose;
  const facing=c=>c.transform.basis.reduce((s,row,i)=>s+row[2]*view[3*i+2],0);
  const primary=facing(current);
  if(primary>.985)return {pair:[current,current],weight:0};
  let first=current,second=current,best=primary+.014,next=-Infinity;
  for(const c of stations){
    if(c===current)continue;
    const {offset,scale}=c.transform;
    const d=Math.hypot(...sub(offset,eye))/scale;
    if(!(d<=.29))continue;
    const score=facing(c)-d*1.3;
    if(score<.45)continue;
    if(score>best){second=first;next=best;first=c;best=score;}
    else if(score>next){second=c;next=score;}
  }
  // Preserve a continuous blend at the angular bisector, including 359°/0°.
  // Reject redundant, nearly parallel cameras that would double silhouettes.
  const parallel=dot(column(first.transform.basis,2),column(second.transform.basis,2));
  const f=Math.max(0,1-(best-next)/.105);
  const weight=parallel>.994||!f?0:.5*f*f*(3-2*f);
  return {pair:[first,weight?second:first],weight};
}

export function nearbyView(stations,pose,current){
  return turnPair(stations,pose,current).pair[0];
}

// Rank continuous runs by the distribution of verified landmarks. A long
// run of marginal views should not displace a well-covered connected route.
export function bestRun(stations){
  const {breaks}=track(stations);
  let start=0,score=0,best={start:0,end:0,score:0};
  for(let i=0;i<stations.length;i++){
    if(breaks.has(i)){start=i;score=0;}
    const {features,evidence}=stations[i];
    const coverage=evidence?.length?evidence.reduce((n,v)=>n+Math.min(1,v/3),0)/evidence.length:1;
    score+=.2+.8*coverage*Math.min(1,(features??60)/60);
    if(score>best.score)best={start,end:i,score};
  }
  return best;
}

// Keep navigation in the same normalised coordinates as the renderer. Scene
// bounds can include a distant outlier, so neither the distance from the
// origin nor the PLY extent is a useful estimate of the nearest surface.
function sceneDepth(offset,back,positions){
  if(!positions?.length)return .1;
  const depths=[],step=3*Math.max(1,Math.ceil(positions.length/12288));
  for(let k=0;k<positions.length;k+=step){
    const x=positions[k]-offset[0],y=positions[k+1]-offset[1],z=positions[k+2]-offset[2];
    const d=-x*back[0]-y*back[1]-z*back[2];
    if(d>.0001&&x*x+y*y+z*z<d*d*1.9)depths.push(d);
  }
  depths.sort((a,b)=>a-b);
  return depths.length>=12?depths[Math.floor(depths.length*.25)]:.1;
}

function axes(back,vertical){
  let right=cross(vertical,back);
  if(Math.hypot(...right)<1e-5)right=cross(Math.abs(back[1])>.9?[1,0,0]:[0,1,0],back);
  right=unit(right);
  return transpose([right,cross(back,right),back]);
}

// The web scanner and the local photo pipeline share the on-disk path.
export function cameraRows(cameras){
  if(cameras.length<3)return;
  const rows=[];
  for(const {pos,forward} of cameras){
    if(Math.abs(Math.hypot(...forward)-1)>.001)return;
    const row=[...pos,...forward];
    if(row.length!==6||!row.every(x=>Number.isFinite(x)&&Math.abs(x)<=16))return;
    rows.push(row.map(x=>Math.round(x*1e8)/1e8));
  }
  return rows;
}

// Reuse intermediate camera poses without requiring more photographs in the
// portable package. Validate both ends again when playing an edited route.
export function cameraStations(views,positions){
  let budget=768;
  return views.map((v,index)=>{
    const back=unit(sub(v.pos,v.target)),up=v.photo?.up||[0,1,0];
    const calibrated=!!v.lens&&!v.photo?.sphere;
    const lens=v.lens||[.6,.75];
    const basis=axes(back,up),scale=sceneDepth(v.pos,back,positions);
    const transform={offset:v.pos,basis,scale};
    const s={index,width:2*lens[0],height:2*lens[1],focal:1,transform,calibrated};
    const rows=v.cameraPath,previous=views[index-1];
    if(!calibrated||!previous?.lens||previous.photo?.sphere||!Array.isArray(rows)||
       rows.length<3||rows.length>budget)return s;
    budget-=rows.length;
    if(!rows.every(row=>Array.isArray(row)&&row.length===6&&row.every(x=>Number.isFinite(x)&&Math.abs(x)<=16)&&
        Math.abs(Math.hypot(...row.slice(3))-1)<.001))return s;
    const matches=(row,c)=>Math.hypot(...sub(row,c.pos).slice(0,3))<1e-6&&
      dot(unit(row.slice(3)),unit(sub(c.target,c.pos)))>.99999;
    if(matches(rows[0],previous)&&matches(rows.at(-1),v))s.via=rows.slice(1,-1);
    return s;
  });
}

// Weighted harmonic tangents vanish at a local extremum. The curve passes
// through every observed centre and cannot overshoot either end on any axis.
function monotone(a,b,ha,hb){
  if(a*b<=0)return 0;
  return 3*(ha+hb)/((ha+2*hb)/a+(2*ha+hb)/b);
}
function level(transform){
  const {basis}=transform,back=column(basis,2);
  // Keep intentional vertical / inverted shots in their measured frame.
  if(basis[1][1]<.38||Math.abs(basis[1][0])>.42)return transform;
  return {...transform,basis:axes(back,[0,1,0])};
}
const mix=(a,b,t)=>a+(b-a)*t;
function timeline(stations,breaks){
  const support=[...stations];
  const times=[0],keys=[],stamps=[0],cuts=new Set(),stops=[0];
  const eye=s=>s.calibrated?level(s.transform):s.transform;
  keys.push(eye(stations[0]));
  for(let i=1;i<stations.length;i++){
    const from=keys.at(-1),to=eye(stations[i]),via=stations[i].via||[];
    const segment=via.map((row,j)=>({
      offset:row.slice(0,3),basis:axes(unit(row.slice(3).map(x=>-x)),[0,1,0]),
      scale:mix(from.scale,to.scale,(j+1)/(via.length+1))
    }));
    for(const transform of segment)support.push({...stations[i],transform});
    segment.push(to);
    let p=from;
    const spans=segment.map(q=>{
      const distance=Math.hypot(...sub(q.offset,p.offset))/Math.max(.00001,Math.min(q.scale,p.scale));
      const turn=Math.acos(clamp(dot(column(p.basis,2),column(q.basis,2))));
      if(distance>1.35||stations[i].index-stations[i-1].index>2||
         stations[i].calibrated&&(distance>.78||turn>1.26))breaks.add(i);
      p=q;
      return Math.max(95,3200*distance,1550*turn);
    });
    if(breaks.has(i))cuts.add(keys.length);
    const factor=Math.max(1,330/spans.reduce((a,b)=>a+b,0));
    for(let j=0;j<segment.length;j++){
      keys.push(segment[j]);
      stamps.push(stamps.at(-1)+Math.min(2900,spans[j]*factor));
    }
    stops.push(keys.length-1);times.push(stamps.at(-1));
  }
  const data=keys.map(k=>[...k.offset,...column(k.basis,2),...column(k.basis,1)]);
  const slope=data.map((row,i)=>row.map((x,k)=>{
    if(!i||i===keys.length-1||cuts.has(i)||cuts.has(i+1))return 0;
    const a=stamps[i]-stamps[i-1],b=stamps[i+1]-stamps[i];
    return monotone((x-data[i-1][k])/a,(data[i+1][k]-x)/b,a,b);
  }));
  const timeAt=t=>{
    const i=Math.floor(t);
    return mix(times[i],times[i+1]??times[i],t-i);
  };
  const atTime=ms=>{
    let i=0;
    while(i<times.length-1&&times[i+1]<=ms)i++;
    return i===times.length-1?i:i+Math.max(0,ms-times[i])/(times[i+1]-times[i]);
  };
  function sample(t){
    if(Number.isInteger(t))return keys[stops[t]];
    const stop=Math.floor(t);
    if(breaks.has(stop+1))return keys[stops[Math.round(t)]];
    const now=timeAt(t);
    let i=stops[stop];
    while(i+1<stops[stop+1]&&stamps[i+1]<=now)i++;
    const dt=stamps[i+1]-stamps[i],u=(now-stamps[i])/dt,v=1-u;
    const row=data[i].map((a,k)=>a*(1+2*u)*v*v+data[i+1][k]*(1+2*v)*u*u+
      dt*u*v*(v*slope[i][k]-u*slope[i+1][k]));
    const back=row.slice(3,6),up=row.slice(6);
    const basis=Math.hypot(...cross(back,up))>.1?axes(unit(back),up):rotation(keys[i].basis,keys[i+1].basis,u);
    return {basis,offset:row.slice(0,3),scale:mix(keys[i].scale,keys[i+1].scale,u)};
  }
  return {times,timeAt,atTime,sample,keys,support,cuts,stamps};
}

// A shared lens avoids both a fisheye-like field of view on portrait screens
// and breathing as the route changes camera. Leave space for handheld roll.
export function routeLens(stations,aspect){
  let h=.89;
  for(const c of stations){
    if(!(c.width>0&&c.height>0&&c.focal>0))continue;
    const s=c.calibrated?Math.min(.35,Math.abs(c.transform.basis[1][0])):0;
    const x=c.width/(2*c.focal),y=c.height/(2*c.focal);
    h=Math.min(h,.9*x/(aspect+s),.9*y/(1+s*aspect));
  }
  return 1/Math.max(.01,Math.min(h,.81/aspect));
}

// Fit one focal length for the whole ride, including the turns between
// measured exposures. Never zoom in and out to follow individual frames.
function frameRoute(stations,rail,aspect){
  const base=routeLens(stations,aspect);
  if(!stations.every(s=>s.calibrated))return base;
  let focal=base;
  const {keys,stamps,sample,atTime,support,cuts}=rail;
  for(let i=1;i<keys.length;i++){
    if(cuts.has(i))continue;
    const span=stamps[i]-stamps[i-1];
    const steps=Math.min(48,Math.max(2,Math.ceil(span/32)));
    for(let j=1;j<steps;j++){
      const p=sample(atTime(stamps[i-1]+span*j/steps));
      const pose=blendPose(p,p,0);
      const fits=f=>supportedView(support,{...pose,projection:[f/aspect,f]});
      if(fits(focal)||!fits(base*1.24))continue;
      let lo=focal,hi=base*1.24;
      for(let k=0;k<4;k++){
        const mid=(lo+hi)/2;
        if(fits(mid))hi=mid;
        else lo=mid;
      }
      focal=Math.min(base*1.24,hi*1.035);
    }
  }
  return focal;
}

export function track(stations){
  const breaks=new Set();
  if(!stations.length)return {times:[],breaks,stops:[],support:[]};
  const rail=timeline(stations,breaks),{times}=rail;
  // Choose by actual path length and change in direction. Keep the original
  // indices for playback and the slider, including closely spaced cameras.
  const stops=[0],end=stations.length-1;
  const n=Math.min(8,end);
  for(let j=1;j<n;j++){
    let k=stops.at(-1)+1;
    while(k<end-(n-j)&&times[k]<times[end]*j/n)k++;
    stops.push(k);
  }
  if(end)stops.push(end);
  let ratio,focal;
  const framing=aspect=>{
    if(ratio!==aspect){
      focal=frameRoute(stations,rail,aspect);
      ratio=aspect;
    }
    return focal;
  };
  return {...rail,breaks,stops,framing};
}


// Test a viewport, not just its central ray. A neighbouring shot may cover
// part of a turn only if its centre is close at this scene's depth scale.
export function supportedView(stations,pose){
  const samples=[[-1,-1],[1,-1],[-1,1],[1,1],[-1,0],[1,0],[0,-1],[0,1],[0,0]];
  const {view,projection,eye,scale}=pose;
  const cameras=[];
  for(const s of stations){
    const c=s.transform;
    const x0=eye[0]-c.offset[0],y0=eye[1]-c.offset[1],z0=eye[2]-c.offset[2];
    if(x0*x0+y0*y0+z0*z0>(.24*Math.min(scale,c.scale))**2)continue;
    const [x,y,z]=transpose(c.basis);
    cameras.push({x,y,z,u:.49*s.width/s.focal,v:.49*s.height/s.focal});
  }
  return samples.every(([u,v])=>{
    const ray=[0,3,6].map(i=>view[i]*u/projection[0]+view[i+1]*v/projection[1]-view[i+2]);
    return cameras.some(c=>{
      const depth=-dot(c.z,ray);
      return depth>0&&Math.abs(dot(c.x,ray))<=depth*c.u&&Math.abs(dot(c.y,ray))<=depth*c.v;
    });
  });
}

// Pick photographs from the same calibrated group that cover holes near the
// edges of the current field of view. These rays affect only the background.
export function surroundViews(stations,{view,eye,projection,pair},limit=5){
  const rays=[];
  for(let y=-2;y<=2;y++)for(let x=-3;x<=3;x++){
    rays.push([0,3,6].map(i=>view[i]*x*.31/projection[0]+view[i+1]*y*.46/projection[1]-view[i+2]));
  }
  const pool=[],covered=new Float32Array(rays.length);
  for(const camera of stations){
    const {basis,offset,scale}=camera.transform;
    const delta=sub(eye,offset),distance=Math.hypot(...delta)/scale;
    if(!Number.isFinite(distance)||distance>.29||camera.focal<=0)continue;
    const [right,up,back]=transpose(basis);
    const tx=dot(delta,right)/scale,ty=dot(delta,up)/scale,tz=dot(delta,back)/scale;
    const scores=new Float32Array(rays.length);
    const primary=pair.includes(camera);
    for(let i=0;i<rays.length;i++){
      const ray=rays[i],z=-dot(ray,back);
      if(z<=.08)continue;
      const x=tx+dot(ray,right)*(1+tz)/z,y=ty+dot(ray,up)*(1+tz)/z;
      const margin=.5-Math.max(Math.abs(x)/camera.width,Math.abs(y)/camera.height)*camera.focal;
      if(!(margin>0))continue;
      scores[i]=Math.min(1,margin/.055)*(1-distance*2);
      if(primary)covered[i]=Math.max(covered[i],scores[i]);
    }
    if(!primary)pool.push({camera,scores});
  }
  const chosen=[];
  while(chosen.length<limit){
    let best=.12,choice;
    for(const item of pool){
      let gain=0;
      for(let i=0;i<rays.length;i++)gain+=Math.max(0,item.scores[i]-covered[i]);
      if(gain>best){best=gain;choice=item;}
    }
    if(!choice)break;
    chosen.push(choice.camera);
    for(let i=0;i<rays.length;i++)covered[i]=Math.max(covered[i],choice.scores[i]);
  }
  return chosen;
}
