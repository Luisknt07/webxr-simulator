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
    const gain=(touch?2.05:1.76)*this.sensitivity/frame;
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
