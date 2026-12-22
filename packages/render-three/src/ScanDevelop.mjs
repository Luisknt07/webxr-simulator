// One set of uniforms per viewer. Point and Gaussian colour is developed
// per vertex, before accumulation. Surfaces and photos use the same curve.
export function developUniforms(){
  return {tone:{value:new Float32Array(4)},balance:{value:new Float32Array(2)},nearFade:{value:0},graded:{value:false}};
}
export function syncDevelop(u,settings,meters,original=false){
  const g=original?{}:settings.grade||{};
  u.tone.value.set([original?1:2**settings.exposure,g.shadows||0,g.highlights||0,g.contrast||0]);
  u.balance.value.set([g.saturation||0,g.warmth||0]);
  u.graded.value=u.tone.value[0]!==1||!!(g.shadows||g.highlights||g.contrast||g.saturation||g.warmth);
  u.nearFade.value=(g.near||0)/(meters||1);
}
export const developShader=`
uniform vec4 tone;
uniform vec2 balance;
uniform bool graded;
vec3 develop(vec3 c){
  if(!graded)return c;
  c=clamp(c,0.,1.);
  vec3 l=c*c;
  c=sqrt(max(vec3(0.),tone.x*l/(1.+(tone.x-1.)*l)));
  float y=dot(c,vec3(.2126,.7152,.0722));
  float lift=mix(tone.y,tone.z,smoothstep(.18,.82,y));
  // Foot and shoulder reach zero at black and white. Preserve neutral whites.
  vec3 room=c*(1.-c);
  c+=room*(.67*lift+tone.w*(y-.5)*1.6+balance.y*vec3(.43,.035,-.54));
  return clamp(mix(vec3(dot(c,vec3(.2126,.7152,.0722))),c,1.+balance.x),0.,1.);
}`;

// Never resize an XR swap chain or a tiled export. Only use intervals between
// consecutive active frames. Idle time, loading and tab suspension are not GPU cost.
export class MotionResolution {
  constructor(){this.reset();}
  reset(){
    this.scale=1;this.last=0;this.count=0;this.ms=0;this.slow=this.slowMs=0;
  }
  sample(now,rendering,enabled,fieldBudget=0){
    const elapsed=now-this.last;
    if(!enabled||!rendering){
      if(!enabled||elapsed>=240)this.reset();
      return this.scale;
    }
    if(this.last&&elapsed>0&&elapsed<=150){
      this.count++;this.ms+=elapsed;
      if(fieldBudget){
        // Dense splats are fill-rate bound. Confirm overload across several
        // moving frames, then resize once rather than stair-stepping through
        // several expensive framebuffer allocations on a two-second move.
        if(elapsed>fieldBudget+.5){
          this.slow++;this.slowMs+=elapsed;
        }else this.slow=this.slowMs=0;
        // A run of slow frames can straddle the recovery window.
        if(this.slow>=3){
          const target=this.scale*Math.sqrt(.6*fieldBudget*this.slow/this.slowMs);
          this.scale=Math.max(.625,Math.floor(target*16)/16);
          this.count=this.ms=this.slow=this.slowMs=0;
        }else if(this.count>=18){
          if(!this.slow&&this.ms/this.count<fieldBudget*.55&&this.scale<1){
            this.scale=Math.min(1,this.scale+.0625);
          }
          this.count=this.ms=0;
        }
      }else if(this.count>=14&&this.ms>=410){
        const mean=this.ms/this.count;
        if(mean>24)this.scale=Math.max(.625,this.scale-.125);
        else if(mean<18)this.scale=Math.min(1,this.scale+.125);
        this.count=this.ms=0;
      }
    }else this.count=this.ms=this.slow=this.slowMs=0;
    this.last=now;return this.scale;
  }
}
