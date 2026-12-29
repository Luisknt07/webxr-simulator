import sketch from '../shared/sketch.cjs';

const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v));
const smooth=x=>x*x*(3-2*x);

// Resolve hardware input before committing. Replay and GLB export only need the
// resulting footprint per point, never the user's device or a live clock.
export default class BrushDynamics {
  static pointer(pointer,e){
    if(!e)return;
    if(Number.isFinite(e.timeStamp))pointer.sampleTime=e.timeStamp;
    if(pointer.device==='pen'||pointer.device==='touch' && e.pressure!==.5){
      if(e.pressure>0)pointer.pressure=clamp(e.pressure);
      if(pointer.device==='pen'&&e.pressure>0){
        const tilt=Math.hypot(e.tiltX||0,e.tiltY||0);
        pointer.incidence=Math.cos(Math.min(90,tilt)*Math.PI/180);
      }
    }
  }
  // Only allocate a width profile if the artist changes the nib mid-stroke.
  // Already deposited paint and previously transmitted packets stay intact.
  static sampleWidth(g,travel){
    if(!g.widths&&g.nextWidth!=null&&g.nextWidth!==g.width)g.widths=g.points.map(()=>g.width);
    if(!g.widths)return;
    const target=g.nextWidth??g.width,previous=g.widths.at(-1);
    // Limit the slope across the paper, independent of polling rate or FPS.
    // The spray cone can change instantly, whereas bristles flex over distance.
    const change=travel*.85;
    const width=previous==null||g.brush==='spray'?target:clamp(target,previous-change,previous+change);
    g.widths.push(Math.round(width*10000)/10000);
  }
  static begin(g,sample,xr){
    if(g.tipMode==='uniform'&&g.brush!=='spray'){g.pressure=undefined;return;}
    if(g.shape!=='free'||!(sketch.flexible(g.brush)||g.brush==='spray'))return;
    g.pressure=[];
    if(g.brush==='spray')g.spread=[];
    g.dynamics=new BrushDynamics();
    g.dynamics.add(g,sample,0,xr);
  }
  wheel(g,delta){
    if(!delta||!['mouse','touch'].includes(g.controller.device))return false;
    const step=clamp(-delta/100,-1,1);
    if(g.spread)this.fan=clamp((this.fan??1)+step*.12,.08,Math.min(.24/(g.nextWidth??g.width),1.75));
    else if(g.brush!=='spray')this.manual=clamp((this.manual??this.force??.65)+step*.14,.02,1);
    else return false;
    return true;
  }
  add(g,sample,travel,xr){
    const c=g.controller,now=performance.now(),time=c.sampleTime??now,width=g.nextWidth??g.width;
    const start=g.pressure.length===0;
    if(start){
      this.distance=0;this.speed=.25;this.force=.72;
      this.lengths=[];this.carry=false;
    }
    const dt=clamp(time-(this.time??time),.25,140);
    this.time=time;this.distance+=travel;this.lengths.push(this.distance);
    const trigger=xr?.trigger(c);
    if(g.brush==='spray'){
      const span=xr?.sprayDistance(c,sample);
      const fan=this.fan??(span==null||g.tipMode==='uniform'?1:clamp(.13+span*2.35,.16,1.75));
      const opening=g.tipMode==='fine' ? .12+.88*smooth(clamp(this.distance/Math.max(.004,width*.65))):1;
      g.spread?.push(Math.max(.05,Math.min(fan*opening,.24/width)));
      // Exposure is integral to this sample. A slow pass deposits more.
      this.valve=trigger??c.pressure??1;
      this.base=start?0:clamp((dt/1000)*.36/Math.max(.0005,travel)*.21,0,.62)*this.valve;
      g.pressure.push(this.base);
      g.contactTime=now;this.deposited=0;this.elapsed=0;
      return;
    }
    const load=sample?.load??c.pressure??trigger;
    if(load!=null){
      this.force=sketch.tipLoad(load,sample?.incidence??c.incidence??1);
    }else{
      // A mouse has no pressure sensor. Filter speed in metres/second, not
      // in events per frame. The wheel overrides speed for this gesture.
      const amount=1-Math.exp(-travel/Math.max(.004,width*.45));
      this.speed+=(clamp(travel*1000/dt,0,2)-this.speed)*amount;
      const desired=this.manual??(.16+.84/(1+(this.speed/.56)**1.65));
      this.force+=(desired-this.force)*amount;
    }
    let force=this.force;
    if(g.tipMode==='fine'||load==null&&!this.manual){
      const fine=g.tipMode==='fine';
      const ramp=clamp(this.distance/Math.max(fine ? .009:.004,width*(fine?2.3:1.35)));
      force*=fine?smooth(ramp):.05+.95*smooth(ramp);
    }
    g.pressure.push(clamp(force));
  }
  stationary(g,hit){
    if(g.spread||!g.pressure.length||g.seeded&&g.pressure.length===1)return;
    const c=g.controller,load=hit?.load??c.pressure;
    if(load==null)return;
    const force=sketch.tipLoad(load,hit?.incidence??c.incidence??1);
    const i=g.pressure.length-1;
    // Lifting the tool cannot erase pigment already deposited in place.
    if(force>g.pressure[i]+.01){g.pressure[i]=force;g.dirty=true;}
  }
  hold(g,now,xr){
    if(!g.spread||!g.points.length)return;
    const last=g.pressure.length-1;
    const elapsed=Math.floor(Math.max(0,now-g.contactTime)/50);
    if(elapsed<=this.elapsed)return;
    this.valve=xr?.trigger(g.controller)??g.controller.pressure??this.valve;
    this.deposited+=(elapsed-this.elapsed)*this.valve/16;
    this.elapsed=elapsed;
    const flow=clamp(this.base+this.deposited);
    if(flow>g.pressure[last]+.005){
      g.pressure[last]=flow;g.dirty=true;g.seeded=false;
    }
  }
  // A packet boundary is not a lift. Keep pressure and arc length continuous.
  finish(g,carry){
    if(carry){
      this.lengths=[this.distance];this.carry=true;
      if(g.spread){this.base=0;g.contactTime=performance.now();}
      return;
    }
    const fine=g.tipMode==='fine';
    if(g.pressure.length===1){
      if(!this.carry&&!g.spread&&g.controller.pressure==null)g.pressure[0]=this.force;
      return;
    }
    if(g.spread&&!fine||!g.spread&&g.brush==='pencil'&&g.controller.pressure!=null&&!fine)return;
    // A very fast flick on paper can consist of just down and up. Keep
    // a full contact between its two tips. Mesh contacts must stay raycast.
    if(!this.carry&&!g.surface&&!g.spread&&g.pressure.length===2&&this.distance>.001&&
       (fine||g.brush==='oil'||g.brush==='brush'||g.controller.device==='mouse')){
      g.points.splice(1,0,sketch.mix(g.points[0],g.points[1],.5));
      g.pressure.splice(1,0,Math.max(...g.pressure));
      if(g.widths)g.widths.splice(1,0,(g.widths[0]+g.widths[1])/2);
      this.lengths.splice(1,0,this.distance*.5);
    }
    // Two samples on a mesh have no reliable middle contact to interpolate.
    if(!this.carry&&g.pressure.length===2)return;
    const tail=Math.min(this.distance*.46,Math.max(fine ? .009:.004,sketch.widthAt(g,g.points.length-1)*(fine?2.3:1.25)));
    if(!tail)return;
    for(let i=g.pressure.length-1;i>=(this.carry?1:0);i--){
      const t=(this.distance-this.lengths[i])/tail;
      if(t>=1)break;
      if(g.spread)g.spread[i]=Math.max(.05,g.spread[i]*(.12+.88*smooth(t)));
      else g.pressure[i]*=fine?smooth(t):.035+.965*smooth(t);
    }
  }
}
