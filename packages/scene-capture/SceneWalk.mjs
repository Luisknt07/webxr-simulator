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

// A bounded, symmetric filter for playback only. The registered poses used by
// texture projection, exports and the measurements never move. Gaps, corners
// and the ends of each connected run are hard limits for the filter.
function stabilized(stations,breaks){
  return stations.map((station,i)=>{
    if(!i||i===stations.length-1||breaks.has(i)||breaks.has(i+1))return station;
    const a=stations[i-1].transform,b=station.transform,c=stations[i+1].transform;
    const turn=Math.min(...[1,2].flatMap(k=>[dot(column(a.basis,k),column(b.basis,k)),
      dot(column(b.basis,k),column(c.basis,k))]));
    if(turn<.90)return station;
    const delta=b.offset.map((v,j)=>(a.offset[j]+c.offset[j])*.5-v);
    const length=Math.hypot(...delta);
    if(length>.06*b.scale)return station;
    const amount=Math.min(.46,.015*b.scale/Math.max(1e-9,length));
    const basis=rotation(b.basis,rotation(a.basis,c.basis,.5),Math.min(amount,.05/Math.max(.001,Math.acos(clamp(turn)))));
    const offset=b.offset.map((v,j)=>v+delta[j]*amount);
    return {...station,transform:{...b,basis,offset}};
  });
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

export function track(stations){
  const times=[0],breaks=new Set();
  for(let i=1;i<stations.length;i++){
    const a=stations[i-1],b=stations[i],p=a.transform,q=b.transform;
    const distance=Math.hypot(...sub(q.offset,p.offset))/Math.max(.00001,(q.scale+p.scale)/2);
    const angle=Math.acos(clamp(dot(column(p.basis,2),column(q.basis,2))));
    if(b.index-a.index>2||distance>1.35)breaks.add(i);
    times.push(times[i-1]+Math.max(230,Math.min(2200,160+2300*distance+950*angle)));
  }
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
  return {times,breaks,stops,stable:stabilized(stations,breaks)};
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
