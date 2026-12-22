import {Vector3} from 'three';

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
export const response=(dt,seconds)=>seconds?-Math.expm1(-Math.max(0,dt)/seconds):1;

// A radial dead zone preserves direction even on a worn thumb stick.
export function thumb(x,y,dead=.1){
  const r=Math.hypot(x,y);
  if(!(r>dead))return {x:0,y:0};
  const amount=(Math.min(1,r)-dead)/(1-dead);
  const gain=amount*(.56+.44*amount)/r;
  return {x:x*gain,y:y*gain};
}

// Integrate velocity over the frame, not just the velocity at its end.
// Inputs are metres (or normalized scene units) per second in world axes.
// Tracked head/hand poses never go through this filter.
export class CloudMotion {
  constructor(reduced=false){
    this.reduced=reduced;
    this.velocity=new Vector3();
    this.speed=this.sensitivity=1;
    this.transfer=reduced?'instant':'glide';this.range=4;
    this.reset();
  }
  reset(){
    this.velocity.set(0,0,0);
    this.yaw=this.pitch=this.wheel=0;
  }
  get moving(){return this.velocity.lengthSq()>0;}
  get active(){return !!(this.moving||this.yaw||this.pitch||this.wheel);}
  look(dx,dy,width,height,touch){
    const frame=touch?Math.max(290,Math.min(width,height)):Math.max(360,height);
    const gain=(touch?1.65:1.35)*this.sensitivity/frame;
    this.yaw-=dx*gain;
    this.pitch-=dy*gain;
  }
  scroll(value,mode){
    const pixels=value*(mode===1?16:mode===2?600:1);
    this.wheel=clamp(this.wheel-clamp(pixels/100,-2,2),-3,3);
  }
  take(key,dt){
    const amount=this[key];
    if(!amount)return 0;
    const part=this.reduced||Math.abs(amount)<1e-5?amount:
      amount*response(dt,key==='wheel'?.086:.037);
    this[key]-=part;
    return part;
  }
  step(desired,dt,immersive=false){
    const v=this.velocity;
    desired.multiplyScalar(this.speed);
    const stop=desired.lengthSq()===0;
    const seconds=this.reduced?0:immersive?(stop?.036:.105):stop?.062:.1;
    const fraction=response(dt,seconds);
    const distance=desired.clone().multiplyScalar(dt)
      .addScaledVector(v,seconds*fraction).addScaledVector(desired,-seconds*fraction);
    v.lerp(desired,fraction);
    if(stop&&v.lengthSq()<1e-11)v.set(0,0,0);
    return distance;
  }
}

// Replace a sharp waypoint only if every segment of the rounded path fits
// the existing collision grid. Keep tight turns and both endpoints exact.
export function roundCorners(route,plan){
  if(route.points.length<3)return route;
  const raw=route.points.map(p=>new Vector3().copy(p)),points=[raw[0]];
  for(let i=1;i<raw.length-1;i++){
    const p=raw[i],a=raw[i-1],b=raw[i+1];
    const entry=p.distanceTo(a),exit=p.distanceTo(b);
    let radius=Math.min(.42/plan.scale,.4*entry,.4*exit),curve;
    for(;radius*plan.scale>.045;radius*=.5){
      const left=p.clone().lerp(a,radius/entry),right=p.clone().lerp(b,radius/exit);
      const arc=[left];
      for(let j=1;j<=6;j++){
        const t=j/6;
        arc.push(left.clone().lerp(p,t).lerp(p.clone().lerp(right,t),t));
      }
      if(arc.every((q,j)=>plan.clear(j?arc[j-1]:points.at(-1),q))&&plan.clear(right,b)){
        curve=arc;break;
      }
    }
    points.push(...(curve||[p]));
  }
  points.push(raw.at(-1));
  let length=0;
  const times=points.map((p,i)=>length+=i?p.distanceTo(points[i-1])*plan.scale:0);
  return {points,times,length};
}

// Optional visit diagnostics. Use the unbounded animation clock, never
// the clamped physics delta. Histograms stay the same size on long tours.
export class NavigationLog {
  constructor(compact=false){
    this.streams=new Map();
    this.screenBudget=compact?33.3:16.7;
  }
  pause(reason='interrupciones'){
    // A hidden window or lost pose may last hundreds of callbacks.
    if(this.last!=null)this.current.breaks[reason]=(this.current.breaks[reason]||0)+1;
    this.last=null;
  }
  sample(time,mode,hz,eyes){
    if(!Number.isFinite(time))return;
    const xr=mode==='WebXR';
    const rate=xr&&Number.isFinite(hz)&&hz>=24&&hz<=240?Math.round(hz*10)/10:null;
    const key=rate?mode+rate:mode;
    if(!this.streams.has(key))this.streams.set(key,{
      mode,hz:rate,budget:xr?(rate?1000/rate:null):this.screenBudget,
      bins:new Uint32Array(10001),intervals:0,elapsedMs:0,maxMs:0,over100Ms:0,blocked:0,
      late:0,missed:0,stereo:0,samples:0,breaks:{},renders:{}
    });
    const row=this.streams.get(key);
    if(this.last!=null&&row===this.current&&time>this.last){
      const ms=time-this.last;
      row.intervals++;row.elapsedMs+=ms;
      row.maxMs=Math.max(row.maxMs,ms);
      if(ms>100)row.over100Ms++;
      if(row.budget&&ms>row.budget)row.late++;
      if(rate)row.missed+=Math.max(0,Math.round(ms/row.budget)-1);
      row.bins[Math.min(10000,Math.round(ms*10))]++;
    }
    row.samples++;if(xr&&eyes===2)row.stereo++;
    this.current=row;this.last=time;
  }
  poll(ms,age,health){
    if(this.last==null||!Number.isFinite(ms))return;
    const stats=this.current.network??={polls:0,totalMs:0,maxMs:0,guideSamples:0,maxGuideAgeMs:null};
    stats.polls++;stats.totalMs+=ms;stats.maxMs=Math.max(ms,stats.maxMs);
    if(health){
      if(this.health!==health){this.health=health;this.counts={...health};}
      for(const key of ['interruptions','retries','rejected']){
        stats[key]=(stats[key]||0)+Math.max(0,health[key]-this.counts[key]);
        this.counts[key]=health[key];
      }
    }
    if(Number.isFinite(age)){
      stats.guideSamples++;stats.maxGuideAgeMs=Math.max(stats.maxGuideAgeMs||0,Math.round(age));
    }
  }
  rendered(layer){
    if(this.last==null)return;
    const {renders}=this.current;
    renders[layer]=(renders[layer]||0)+1;
  }
  blocked(){if(this.current)this.current.blocked++;}
  report(){
    return Array.from(this.streams.values(),row=>{
      const {mode,hz,budget,bins,intervals,elapsedMs,maxMs,over100Ms,blocked,samples,stereo,breaks,renders}=row;
      const percentile=p=>{
        if(!intervals)return null;
        let remaining=Math.ceil(p*intervals);
        return bins.findIndex(n=>(remaining-=n)<=0)/10;
      };
      return {mode,intervals,elapsedMs:Math.round(elapsedMs),medianMs:percentile(.5),
        p95Ms:percentile(.95),maxMs:intervals?Math.round(maxMs*10)/10:null,over100Ms,blocked,
        budgetMs:budget?Math.round(budget*100)/100:null,overBudget:budget?row.late:null,
        hz,estimatedMissed:hz?row.missed:null,samples,stereo,breaks:{...breaks},renders:{...renders},
        ...(row.network?{network:{...row.network}}:{})};
    });
  }
}

// Treat the two releases as one deliberate gesture. A drag or second
// finger invalidates the entire pair, even if it returns to the start.
export const slop=type=>type==='touch'?9:type==='pen'?6:4;
export class TravelGesture {
  reset(){this.press=this.first=null;}
  down(e){
    if(this.press||!e.isPrimary||e.button!==0){this.reset();return;}
    this.press={id:e.pointerId,x:e.clientX,y:e.clientY,type:e.pointerType,time:e.timeStamp};
  }
  move(e){
    const p=this.press;
    if(!p||p.id!==e.pointerId)return;
    const outside=q=>Math.hypot(q.clientX-p.x,q.clientY-p.y)>slop(p.type);
    if(outside(e)||e.getCoalescedEvents?.().some(outside))this.reset();
  }
  up(e){
    this.move(e);
    const p=this.press,time=e.timeStamp,first=this.first;
    this.press=null;
    if(!p||p.id!==e.pointerId||time<p.time||time-p.time>(p.type==='touch'?390:320)){
      this.reset();return 0;
    }
    const touch=p.type==='touch';
    if(first&&first.type===p.type&&p.time>=first.time&&time-first.time<=(touch?385:325)&&
        Math.hypot(e.clientX-first.x,e.clientY-first.y)<=(touch?22:10)){
      this.reset();return 2;
    }
    this.first={x:e.clientX,y:e.clientY,time,type:p.type};
    return 1;
  }
}

// Contact positions and saved poses use normalized coordinates. Travel
// lengths, clearances and the maximum advance are always measured in metres.
export function pointRoute(start,ray,contacts,plan,flight,body,limit,eye){
  const scale=contacts.scale,dir=ray.clone();
  if(!flight)dir.y=0;
  const horizontal=dir.length();
  if(horizontal<.035)return;
  dir.normalize();
  const ground=!flight&&ray.y<-.01?eye/-ray.y:Infinity;
  const hit=contacts.firstEcho(start.clone().multiplyScalar(scale),ray,Math.min(ground,(limit+1.45)/horizontal),flight?.12:.08);
  // Aiming at the ground selects the foot position. A wall or an object
  // requests a viewing position in front of that surface.
  const floorHit=!flight&&hit!=null&&Math.abs(eye+hit*ray.y)<.15;
  // Leave a useful view of a surface at the end of a long move. The next
  // click is a finer approach instead of another full stride into the wall.
  const depth=hit*horizontal;
  const stop=clamp(depth*(flight?.32:.22),flight?.38:.32,flight?1.45:1.05);
  const approach=hit==null||floorHit?Infinity:depth-stop;
  const metres=Math.min(limit,ground*horizontal,approach);
  if(metres<.12)return;
  const delta=dir.multiplyScalar(metres/scale);
  if(plan&&!flight){
    const goal=start.clone().add(delta),end=plan.snap(goal.x,goal.z,.20);
    if(end&&plan.clear(start,end,true)){
      const path=plan.route(start,end);
      if(path&&path.length>=.12&&path.length<=Math.min(limit+.001,metres+1.2)){
        return roundCorners(path,plan);
      }
    }
    // Stop on this side of an intervening wall or floor gap. Never use a
    // free point on the opposite side just because it was closer to the tap.
    let lo=0,hi=1;
    for(let i=0;i<10;i++){
      const mid=(lo+hi)/2;
      if(plan.clear(start,goal.copy(start).addScaledVector(delta,mid)))lo=mid;else hi=mid;
    }
    delta.multiplyScalar(lo);
  }else{
    const reach=contacts.reach(start,delta,body);
    // A sparse cloud can miss the centre ray but still touch the camera.
    const room=flight&&reach<1?clamp((reach*metres-.35)*.26,0,1):0;
    delta.multiplyScalar(reach-room/metres);
  }
  const length=delta.length()*scale;
  if(length<.12||start.clone().add(delta).length()>12)return;
  return {points:[start.clone(),start.clone().add(delta)],times:[0,length],length};
}

// Ease both ends, retaining a constant velocity through the main leg.
export function stepDistance(t){
  const ramp=.24,u=clamp(t,0,1),v=Math.min(u,1-u);
  const d=(v<ramp?v*v/(2*ramp):v-ramp/2)/(1-ramp);
  return u<.5?d:1-d;
}
