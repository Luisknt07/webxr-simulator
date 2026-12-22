// Angular coverage only. A direction does not imply depth or a camera position.
// The reference meridian is local to a zone. Nothing here requires a compass.
const rad=Math.PI/180,deg=1/rad;
const clamp=(x,min=-1,max=1)=>Math.min(max,Math.max(min,x));
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const angle=(a,b)=>Math.acos(clamp(dot(a,b)))*deg;
const wrap=n=>((n+180)%360+360)%360-180;
const tidy=n=>Math.round(n*100)/100;
export function ray(yaw,pitch){
  const x=yaw*rad,y=pitch*rad;
  return [Math.sin(x)*Math.cos(y),Math.cos(x)*Math.cos(y),Math.sin(y)];
}

// Store the complete optical frame, including roll at the two poles. W3C
// alpha/beta/gamma describe Z-X'-Y'' rotations. Camera looks along local -Z.
export function attitude(event,origin,screenAngle=0){
  const {alpha,beta,gamma}=event;
  if(![alpha,beta,gamma,origin,screenAngle].every(Number.isFinite))return;
  const a=(alpha+origin)*rad,b=beta*rad,g=gamma*rad,s=screenAngle*rad;
  const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b),cg=Math.cos(g),sg=Math.sin(g);
  const forward=[-ca*sg-sa*sb*cg,-sa*sg+ca*sb*cg,-cb*cg];
  const right=[ca*cg-sa*sb*sg,sa*cg+ca*sb*sg,-cb*sg];
  const up=[-sa*cb,ca*cb,sb];
  const r=right.map((v,i)=>v*Math.cos(s)-up[i]*Math.sin(s));
  const yaw=Math.hypot(forward[0],forward[1])<1e-6?0:Math.atan2(forward[0],forward[1])*deg;
  const pitch=Math.asin(clamp(forward[2]))*deg;
  const roll=Math.atan2(dot(r,ray(yaw,pitch+90)),dot(r,ray(yaw+90,0)))*deg;
  return [tidy(yaw),tidy(pitch),tidy(roll)];
}

// Browsers seldom disclose focal length. Prefer a measured horizontal FOV or
// EXIF equivalent. Otherwise reserve margins using a conservative diagonal.
export function field(width,height,{horizontal,focal35,zoom=1}={}){
  if(!(width>0&&height>0))return;
  const ratio=height/width;
  const physical=focal35>=10&&focal35<=200;
  const wide=horizontal>=20&&horizontal<=125;
  const tangent=wide?Math.tan(horizontal*rad/2):
    (physical?21.633/focal35:Math.tan(36*rad)/clamp(zoom||1,1,10))/Math.hypot(1,ratio);
  return [tidy(2*deg*Math.atan(tangent)),tidy(2*deg*Math.atan(tangent*ratio))];
}

export function frame([station,yaw,pitch,roll,h,v]){
  const front=ray(yaw,pitch),r=ray(yaw+90,0),u=ray(yaw,pitch+90);
  const c=Math.cos(roll*rad),s=Math.sin(roll*rad);
  return {station,front,right:r.map((x,i)=>x*c+u[i]*s),up:u.map((x,i)=>x*c-r[i]*s),
    tx:Math.tan(h*rad/2),ty:Math.tan(v*rad/2)};
}
export function project(camera,target){
  const depth=dot(target,camera.front);
  const x=dot(target,camera.right),y=-dot(target,camera.up);
  const error=Math.atan2(Math.hypot(x,y),depth)*deg;
  // Points behind the user keep the correct turning direction at the edge.
  const scale=Math.max(.05,depth);
  return {x:depth<=0&&Math.hypot(x,y)<1e-5?10:x/scale/camera.tx,y:y/scale/camera.ty,error};
}

export function planSphere(h,v){
  if(!Number.isFinite(h)||!Number.isFinite(v)||h<18||v<18||h>125||v>150)return [];
  // Arrange overlapping bands in angle space. The poles have their own
  // targets, even if a tall frame from a lower band appears to include them.
  const bands=Math.ceil(90/(.70*v)),points=[];
  // Follow contiguous sweeps. Start each row near the end of the last one
  // instead of crossing the entire sphere between the upper and lower rows.
  let heading=0;
  for(const sign of [1,-1])for(let i=sign===1?0:1;i<=bands;i++){
    const pitch=sign*90*i/bands;
    const n=i===bands?1:Math.max(3,Math.ceil(360*Math.cos(pitch*rad)/(.69*h)));
    const start=Math.round(heading*n/360);
    for(let k=0;k<n;k++){
      const yaw=n===1?heading:wrap(360*(start+k)/n);
      points.push({yaw,pitch,axis:ray(yaw,pitch),band:i*sign});
      heading=yaw;
    }
  }
  return points;
}

// A live sensor is never a request to select another target. Advance only
// when the caller releases the current one after a save or explicit action.
export function chooseTarget(pending,locked){
  return locked??pending[0];
}

export function pendingTargets(plan,poses){
  const views=poses.map(p=>frame(p));
  return plan.filter(t=>!views.some(({front},i)=>
    dot(front,t.axis)>Math.cos(rad*Math.min(12,Math.min(poses[i][4],poses[i][5])*.29))));
}

// The target is the screen origin. Only the white ring follows the phone.
// Compress large errors so it always stays in view. The dead zone and
// damping are visual only. The shutter and archive always use raw poses.
export function ringOffset(cam,goal,limit,tolerance,prior,now){
  const {x,y,error}=project(cam,goal.axis);
  const norm=Math.hypot(x,y)||1;
  const center=error<tolerance*(prior?.center ? .7 : .48);
  const distance=center?0:limit*Math.min(1,Math.max(.1,(error-tolerance*.35)/30));
  let dx=-x/norm*distance,dy=-y/norm*distance;
  if(prior&&!center&&now-prior.time<500){
    const weight=1-Math.exp(-Math.max(1,now-prior.time)/80);
    dx=prior.dx+(dx-prior.dx)*weight;dy=prior.dy+(dy-prior.dy)*weight;
  }
  return {dx,dy,center,time:now};
}

// Propose photographs that look along the same axis from DIFFERENT stations.
// These are search hints only. Matches, parallax and material masks still
// have to pass exactly the same geometric checks as an unguided sweep.
export function stationLinks(rows){
  const views=rows.map(row=>row?.sphere&&row.aim?frame(row.sphere):null);
  return views.map((v,i)=>{
    if(!v)return [];
    const candidates=new Map();
    for(const [j,other] of views.entries()){
      if(!other||v.station===other.station||rows[i].aim[0]!==rows[j].aim[0])continue;
      const miss=angle(v.front,other.front),roll=angle(v.right,other.right);
      const limit=Math.min(14,Math.min(...rows[i].sphere.slice(4),...rows[j].sphere.slice(4))*.28);
      if(miss>limit||roll>20)continue;
      const cost=miss+.25*roll+Math.abs(v.station-other.station);
      const prior=candidates.get(other.station);
      if(!prior||cost<prior.cost)candidates.set(other.station,{j,cost});
    }
    return [...candidates.values()].sort((a,b)=>a.cost-b.cost).slice(0,2).map(c=>c.j);
  });
}

export function hold(previous,camera,target,now,tolerance){
  const miss=angle(camera.front,target.axis);
  if(miss>tolerance)return {miss,reason:'align',progress:0};
  // Focus and zoom metadata can rebuild the lens plan without moving the
  // cue. Preserve the timer for the same ray across those updates.
  if(!previous?.target||previous.target!==target&&angle(previous.target.axis,target.axis)>.2||
      now-previous.time>850||
      angle(previous.start.front,camera.front)>1.8||angle(previous.start.right,camera.right)>2.5)
    return {miss,target,start:camera,time:now,since:now,progress:0};
  return {...previous,miss,time:now,progress:clamp((now-previous.since)/200,0,1)};
}

// Equirectangular projection lookup, shared by all stations at this resolution.
// Evaluate solid angle, not filled pixels: polar rows subtend much less area.
const W=512,H=256;
let directions;
function rays(){
  if(directions)return directions;
  const xyz=new Float32Array(W*H*3),weight=new Float64Array(H);
  for(let y=0;y<H;y++){
    const lat=90-(y+.5)*180/H;
    weight[y]=Math.cos(lat*rad);
    for(let x=0;x<W;x++)xyz.set(ray((x+.5)*360/W-180,lat),3*(y*W+x));
  }
  return directions={xyz,weight,total:weight.reduce((a,b)=>a+b)*W};
}

export class SphereMap{
  constructor(){
    this.width=W;this.height=H;
    this.pixels=new Uint8ClampedArray(W*H*4);
    this.strength=new Float32Array(W*H);
    this.filled=0;
  }
  get percent(){
    const ratio=this.filled/rays().total;
    return ratio>=1-1e-8?100:Math.min(99,Math.floor(100*ratio));
  }
  add(pose,image){
    if(!image?.data||!image.width||!image.height)return;
    const {front:f,right:r,up:u,tx,ty}=frame(pose);
    const {xyz,weight}=rays(),{width:w,height:h,data}=image;
    const {pixels,strength}=this;
    for(let i=0,j=0;i<W*H;i++,j+=3){
      const a=xyz[j],b=xyz[j+1],c=xyz[j+2];
      const z=f[0]*a+f[1]*b+f[2]*c;
      if(z<=0)continue;
      const x=(r[0]*a+r[1]*b+r[2]*c)/(z*tx);
      if(Math.abs(x)>=.94)continue;
      const y=-(u[0]*a+u[1]*b+u[2]*c)/(z*ty);
      if(Math.abs(y)>=.94)continue;
      const score=.95-Math.max(Math.abs(x),Math.abs(y)),old=strength[i];
      if(old>score+.12)continue;
      if(!old)this.filled+=weight[Math.floor(i/W)];
      const mix=old?clamp(.5+(score-old)/.24,0,1):1;
      const dest=i*4,src=4*(Math.floor((y+1)*h*.5)*w+Math.floor((x+1)*w*.5));
      for(let k=0;k<3;k++)pixels[dest+k]+=(data[src+k]-pixels[dest+k])*mix;
      pixels[dest+3]=255;strength[i]=Math.max(old,score);
    }
  }
  // Find the centre of an uncovered patch using wrapped neighbourhoods.
  // Tiny slivers remain visible on the map, never silently counted as photos.
  gap(){
    if(this.percent===100)return;
    const score=new Uint16Array(W*H);
    let best=0,at;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++){
      const i=y*W+x;
      if(this.strength[i])continue;
      score[i]=1+Math.min(x?score[i-1]:W,y?score[i-W]:H);
    }
    for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){
      const i=y*W+x;
      if(!score[i])continue;
      score[i]=Math.min(score[i],1+Math.min(score[y*W+(x+1)%W],y<H-1?score[i+W]:H));
      const value=score[i]*Math.max(.1,rays().weight[y]);
      if(value>best){best=value;at=i;}
    }
    if(at===undefined)return;
    const yaw=(at%W+.5)*360/W-180,pitch=90-(Math.floor(at/W)+.5)*180/H;
    return {axis:ray(yaw,pitch),yaw,pitch,gap:true};
  }

  // Draw the saved directions around a locked optical frame.
  // Low resolution here is intentional. The archive retains the sensor files.
  view(data,w,h,camera,frameWidth,frameHeight){
    const {front:f,right:r,up:u,tx,ty}=camera;
    const sx=2*tx/frameWidth,sy=2*ty/frameHeight;
    const src=this.pixels;
    for(let j=0,d=0;j<h;j++){
      const v=(h/2-j-.5)*sy;
      const a=f[0]+u[0]*v,b=f[1]+u[1]*v,c=f[2]+u[2]*v;
      for(let i=0;i<w;i++,d+=4){
        const q=(i+.5-w/2)*sx;
        const x=a+r[0]*q,y=b+r[1]*q,z=c+r[2]*q;
        const col=(Math.atan2(x,y)/(Math.PI*2)+.5)*W;
        const row=(.5-Math.atan2(z,Math.sqrt(x*x+y*y))/Math.PI)*H;
        const k=4*(Math.min(H-1,Math.floor(row))*W+Math.floor(col)%W);
        // Smooth only inside saved patches. Never paint a hole with a
        // neighbour's colour, even where the spherical texture wraps.
        if(!src[k+3]){
          data[d]=data[d+1]=data[d+2]=data[d+3]=0;
          continue;
        }
        const x0=Math.floor(col-.5),y0=Math.floor(row-.5);
        const left=(x0+W)%W,right=(x0+1)%W;
        const top=W*Math.max(0,y0),bottom=W*Math.min(H-1,y0+1);
        const tl=4*(top+left),tr=4*(top+right),bl=4*(bottom+left),br=4*(bottom+right);
        data[d+3]=255;
        if(src[tl+3]&&src[tr+3]&&src[bl+3]&&src[br+3]){
          const fx=col-.5-x0,fy=row-.5-y0;
          for(let m=0;m<3;m++){
            const upper=src[tl+m]*(1-fx)+src[tr+m]*fx;
            const lower=src[bl+m]*(1-fx)+src[br+m]*fx;
            data[d+m]=upper*(1-fy)+lower*fy;
          }
        }else{
          data[d]=src[k];data[d+1]=src[k+1];data[d+2]=src[k+2];
        }
      }
    }
  }
}
