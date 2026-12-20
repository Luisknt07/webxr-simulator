import {Vector3,CatmullRomCurve3} from 'three';
import {roundCorners} from './CloudMotion.mjs';

const clamp=t=>Math.max(0,Math.min(1,t));
const ease=t=>clamp(t)**2*(3-2*clamp(t));
const turn=(a,b,t)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;
const yaw=d=>Math.atan2(d.x,d.z);

function autoPath(settings,scale){
  const first=settings.views[0];
  if(!first)return [];
  const eye=new Vector3().fromArray(first.pos),dir=new Vector3().fromArray(first.target).sub(eye);
  const right=new Vector3(-dir.z,0,dir.x).normalize();
  if(!right.lengthSq())right.x=1;
  const radius=settings.simulation.actor==='drone'?2:.42;
  dir.normalize();
  return Array.from({length:8},(_,i)=>{
    const t=i*.25*Math.PI;
    return eye.clone().addScaledVector(dir,(radius*(3.6+.76*Math.sin(t)))/scale)
      .addScaledVector(right,radius*Math.cos(t)/scale)
      .addScaledVector(new Vector3(0,1,0),.28*radius*Math.sin(t*2)/scale).toArray();
  });
}

// Points, speed and distance inside the simulation are SI values. The camera,
// grid and saved path retain their original, normalized coordinate system.
export function createTrack(settings,scale,plan){
  const {actor,path}=settings.simulation;
  const ground=actor==='robot';
  if(ground&&!plan)throw Error('Activa la planta interior y espera a que se calcule el suelo.');
  const keys=path.length?path:ground?settings.views.slice(0,6).map(v=>v.pos):autoPath(settings,scale);
  if(keys.length<2)throw Error('Añade dos posiciones o guarda vistas para crear una ruta.');
  const points=keys.map(p=>new Vector3().fromArray(p).multiplyScalar(scale));
  if(ground)return groundTrack(settings,scale,plan,keys);
  const back=points.length===2;
  const curve=back?null:new CatmullRomCurve3(points,true,'centripetal');
  if(curve)curve.arcLengthDivisions=points.length*48;
  const length=back?points[0].distanceTo(points[1])*2:curve.getLength();
  const duration=Math.max(4,length/(actor==='drone'?2.45:.39));
  const position=t=>{
    const u=t/duration;
    return back?points[0].clone().lerp(points[1],.5-.5*Math.cos(u*2*Math.PI)):curve.getPointAt(u-Math.floor(u));
  };
  function sample(t){
    const p=position(t),past=position(t-.1),future=position(t+.1);
    const velocity=future.clone().sub(past).multiplyScalar(5);
    const acceleration=future.add(past).addScaledVector(p,-2).multiplyScalar(100);
    return {p,yaw:yaw(velocity),speed:velocity.length(),acceleration};
  }
  return {duration,length,sample,trace:Array.from({length:129},(_,i)=>position(duration*i/128))};
}

// Route each leg through measured free cells. Straight travel brakes before
// a waypoint, then the differential drive turns in place and accelerates.
function groundTrack(settings,scale,plan,keys){
  const y=plan.eye*scale-settings.indoor.eye;
  const stops=keys.map((p,i)=>{
    const pos=plan.snap(p[0],p[2],.22);
    if(!pos)throw Error('La posición '+(i+1)+' queda fuera del suelo transitable.');
    return pos;
  });
  let duration=0,length=0;
  const trace=[];
  const legs=stops.map((start,i)=>{
    const path=plan.route(start,stops[(i+1)%stops.length]);
    if(!path||path.length<.06)throw Error('Sin paso libre desde la posición '+(i+1)+'. Separa las posiciones o ajusta la planta.');
    const leg=roundCorners(path,plan);
    const points=leg.points.map(p=>new Vector3(p.x*scale,y,p.z*scale));
    trace.push(...points.slice(0,-1));
    const time=duration,seconds=leg.length/.36+.55;
    length+=leg.length;duration+=seconds+1.1;
    const at=d=>{
      let j=1;
      while(j<points.length-1&&leg.times[j]<d)j++;
      const f=clamp((d-leg.times[j-1])/Math.max(.000001,leg.times[j]-leg.times[j-1]));
      return points[j-1].clone().lerp(points[j],f);
    };
    const heading=d=>yaw(at(d+.09).sub(at(d-.09)));
    return {time,seconds,at,heading,length:leg.length};
  });
  trace.push(trace[0].clone());
  function sample(t){
    t=((t%duration)+duration)%duration;
    let i=0;
    while(i+1<legs.length&&legs[i+1].time<=t)i++;
    const leg=legs[i],seconds=leg.seconds,u=(t-leg.time)/seconds;
    const ramp=Math.min(.55/seconds,.45),v=Math.min(1,u);
    const start=f=>f<ramp?f*f/(2*ramp):f-ramp*.5;
    const d=leg.length*(v<=.5?start(v)/(1-ramp):1-start(1-v)/(1-ramp));
    const speed=leg.length/seconds/(1-ramp)*clamp(Math.min(v,1-v)/ramp);
    const next=legs[(i+1)%legs.length];
    return {p:leg.at(d),speed,yaw:turn(leg.heading(d),next.heading(0),ease((u-1)*seconds/1.1))};
  }
  return {duration,length,sample,trace};
}
