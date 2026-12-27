import {developShader} from './ScanDevelop.mjs';
import {decodeTourImage} from './PanoramaTexture.js';
import * as THREE from 'three';

// The viewer levels the horizon. Account for the original roll when
// inscribing a landscape or portrait viewport in the rectified photo.
export function calibratedLens(view){
  if(!view.lens)return;
  const p=view.photo;
  return [...view.lens,p&&!p.sphere?Math.atan2(Math.abs(p.right[1]),Math.abs(p.up[1])):0];
}

// Half-angle tangents from the rectified pinhole model. Fit inside the
// calibrated footprint instead of showing uncertain geometry at its margins.
export function frameLens(camera,lens){
  if(lens){
    const [x,y,roll=0]=lens,c=Math.cos(roll),s=Math.sin(roll),a=camera.aspect;
    const height=Math.min(x/(a*c+s),y/(c+a*s));
    camera.fov=360/Math.PI*Math.atan(.92*height);
    camera.zoom=1;
  }else{
    camera.fov=52;
    camera.zoom=Math.max(.36,Math.min(1,camera.aspect/.98));
  }
  camera.updateProjectionMatrix();
}

const vertexShader=`
varying vec3 ray;
void main(){
  vec2 slopes=(position.xy+projectionMatrix[2].xy)/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  ray=vec3(slopes,-1.)*mat3(viewMatrix);
  gl_Position=vec4(position.xy,0.,1.);
}`;
const fragmentShader=developShader+`
varying vec3 ray;
uniform vec3 east,north,forward;
uniform vec2 lens;
uniform sampler2D frameImage;
uniform float amount;
uniform bool sphere;
uniform float dissolve;
uniform sampler2D arrival;
uniform mat3 arrivalAxes;
uniform sampler2D ranges;
uniform vec3 departureOffset,arrivalOffset;
uniform bool correctDepth;
vec2 sphericalUV(vec3 local){
  vec3 d=normalize(local);
  return .5+vec2(atan(d.x,d.z)/6.28318530718,asin(clamp(d.y,-1.,1.))/3.14159265359);
}
// Intersect a ray from the moving eye with the measured radial surface.
// Bound the parallax where depth is poorly constrained or a foreground
// object occludes a background that wasn't photographed.
vec2 stationUV(vec3 local,vec3 shift,vec2 channel){
  vec2 uv=sphericalUV(local);
  if(!correctDepth)return uv;
  vec3 direction=normalize(local);
  float encoded=dot(texture2D(ranges,uv).rg,channel);
  float range=exp2((255.*encoded-128.)/40.);
  vec3 offset=shift/max(range,3.*length(shift));
  float along=dot(direction,offset);
  float t=sqrt(max(.0,1.+along*along-dot(offset,offset)))-along;
  return sphericalUV(offset+t*direction);
}
uniform sampler2D stereoDepth;
uniform mat3 polar;
uniform bool hasStereo,reverseStereo;
uniform float progress;
// Rectified longitude repeats around the baseline. RGB stores disparity
// layers at 1/4, 1/2 and 3/4 of the passage, alpha their joint support.
float pairRange(vec3 dir){
  vec3 p=polar*dir;
  float side=length(p.xy);
  if(side<.08)return 0.;
  vec2 uv=vec2(atan(side,p.z)/3.14159265,.5+atan(p.y,p.x)/6.28318531);
  vec4 sampleDepth=texture2D(stereoDepth,uv);
  if(sampleDepth.a<.5)return 0.;
  vec3 r=sampleDepth.rgb*(.85/sampleDepth.a);
  float t=clamp(4.*progress-2.,-1.,1.);
  if(reverseStereo)t=-t;
  return mix(r.g,t<0.?r.r:r.b,abs(t));
}
vec3 panoramaColor(vec3 dir){
  vec3 local=vec3(dot(dir,east),dot(dir,north),dot(dir,forward));
  vec3 dest=arrivalAxes*dir;
  vec2 a,b;
  float inverseRange=hasStereo?pairRange(dir):0.;
  if(inverseRange>0.){
    vec3 shift=inverseRange*vec3(polar[0].z,polar[1].z,polar[2].z);
    if(reverseStereo)shift=-shift;
    vec3 eye=dir+progress*shift;
    a=sphericalUV(vec3(dot(eye,east),dot(eye,north),dot(eye,forward)));
    b=sphericalUV(arrivalAxes*(eye-shift));
  }else{
    a=stationUV(local,departureOffset,vec2(1.,0.));
    b=stationUV(dest,arrivalOffset,vec2(0.,1.));
  }
  vec3 rgb=texture2D(frameImage,a).rgb;
  if(dissolve>0.)rgb=mix(rgb,texture2D(arrival,b).rgb,dissolve);
  return rgb;
}
void main(){
  float depth=dot(ray,forward);
  if(sphere){
    vec3 rgb=panoramaColor(normalize(ray));
    gl_FragColor=vec4(develop(rgb),amount);
    return;
  }
  if(depth<=0.)discard;
  vec2 p=vec2(dot(ray,east),dot(ray,north))/(depth*lens);
  float edge=max(abs(p.x),abs(p.y));
  if(edge>=1.)discard;
  vec4 color=texture2D(frameImage,p*.5+.5);
  gl_FragColor=vec4(develop(color.rgb),amount*color.a*(1.-smoothstep(.92,1.,edge)));
}`;

// Keep one calibrated photo, plus the destination only during a 360° move.
// Free translation, stereo and geometry edits use the actual 3D field.
export class PhotoStops {
  constructor(engine){
    this.pairs=[];this.engine=engine;this.enabled=engine.settings.enhance!==false;this.opacity=1;
    this.uniforms={...engine.develop,
      east:{value:new THREE.Vector3()},north:{value:new THREE.Vector3()},forward:{value:new THREE.Vector3()},
      ranges:{value:null},correctDepth:{value:false},
      stereoDepth:{value:null},polar:{value:new THREE.Matrix3()},progress:{value:0},hasStereo:{value:false},reverseStereo:{value:false},
      departureOffset:{value:new THREE.Vector3()},arrivalOffset:{value:new THREE.Vector3()},
      arrival:{value:null},arrivalAxes:{value:new THREE.Matrix3()},dissolve:{value:0},
      sphere:{value:false},lens:{value:new THREE.Vector2()},frameImage:{value:null},amount:{value:0}
    };
    this.mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:this.uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false,transparent:true
    }));
    this.mesh.visible=false;this.mesh.frustumCulled=false;this.mesh.renderOrder=10000;
    engine.scene.add(this.mesh);
  }
  get coversViewport(){
    return this.mesh.visible&&this.uniforms.sphere.value&&this.uniforms.amount.value===1;
  }
  available(){
    const {settings:s,xr}=this.engine;
    if(!this.enabled||this.engine.selection||xr||s.finish!=='auto'||s.style!=='rgb'||s.cuts.length||
      s.clip.some((x,i)=>x!==(i<3?0:1)))return false;
    return true;
  }
  atCamera(strict=true){
    if(!this.available())return;
    const {camera,settings:s,contacts}=this.engine;
    const feather=strict?0:Math.min(.004,.105/(contacts?.scale||1));
    // Only feather near the capture centre. Farther away, actual 3D
    // supplies parallax and depth instead of stretching a spherical image.
    const {x,y,z}=camera.position;
    let nearest,best=Infinity;
    for(const v of s.views){
      if(!v.photo||(!v.photo.angles&&s.up!=='y'))continue;
      const d=Math.hypot(v.pos[0]-x,v.pos[1]-y,v.pos[2]-z);
      const radius=v.photo.sphere?feather:0;
      if(d<Math.max(.00001,radius)&&d<best){
        nearest=v;best=d;
        this.weight=radius?1-Math.min(1,Math.max(0,(d/radius-.22)/.78)):1;
      }
    }
    return nearest;
  }
  invalidate(){
    this.request?.abort();
    this.dropNext();this.matcher?.terminate();this.matcher=this.job=null;this.pairs.length=0;
    this.endPassage();this.view=null;this.mesh.visible=false;
    this.serial=(this.serial||0)+1;
    this.uniforms.frameImage.value?.dispose();this.uniforms.frameImage.value=null;
    this.uniforms.amount.value=0;this.engine.dirty=true;
  }
  connect(view,tex){
    const u=this.uniforms;
    u.east.value.fromArray(view.photo.right);u.north.value.fromArray(view.photo.up);
    u.forward.value.crossVectors(u.north.value,u.east.value).normalize();
    u.lens.value.fromArray(view.lens||[1,1]);u.sphere.value=!!view.photo.sphere;
    u.frameImage.value=tex;this.engine.dirty=true;
    this.warm(view,tex.image);
  }
  // Prepare at most the next calibrated neighbour. Keep only two small
  // disparity maps, reusable on the return trip, outside the project.
  canMatch(a,b){
    if(!a?.photo?.sphere||!b?.photo?.sphere||!a.photo.depth||!b.photo.depth||
      !this.engine.renderer?.capabilities?.isWebGL2||!globalThis.createImageBitmap||
      !globalThis.OffscreenCanvas||!globalThis.Worker||this.unavailable)return false;
    const distance=new THREE.Vector3().fromArray(a.pos).distanceTo(new THREE.Vector3().fromArray(b.pos));
    const radius=Math.min(a.photo.depth.radius,b.photo.depth.radius);
    // At 192 angular samples per half-turn, smaller steps are subpixel.
    return distance>.02*radius&&distance<.8*radius;
  }
  dropNext(){
    this.next?.controller.abort();this.next=null;
  }
  warm(view,source){
    this.dropNext();
    const {settings,events}=this.engine,views=settings.views,index=views.indexOf(view);
    const dest=views[index+1];
    if(index<0||!source||!this.canMatch(view,dest)||globalThis.navigator?.connection?.saveData||
       globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches||this.lookup(view,dest))return;
    try{
      const url=new URL(events.photoURL(dest.photo.asset),document.baseURI);
      if(url.origin!==location.origin)return;
      const controller=new AbortController();
      const next=this.next={view:dest,controller};
      next.ready=decodeTourImage(url.href,controller.signal).then(image=>{
        if(this.next===next&&image.naturalWidth===2*image.naturalHeight)this.match(view,dest,source,image);
        return image;
      },()=>null);
    }catch(_){this.dropNext();}
  }
  lookup(from,to){
    return this.pairs.find(q=>(q.from===from&&q.to===to)||(q.from===to&&q.to===from));
  }
  async match(from,to,source,image){
    if(!source||!this.canMatch(from,to)||this.lookup(from,to))return;
    if(this.job?.from===from&&this.job?.to===to)return;
    const job=this.job={from,to};
    const delta=new THREE.Vector3().fromArray(to.pos).sub(new THREE.Vector3().fromArray(from.pos));
    const baseline=delta.length(),axis=delta.normalize().toArray();
    const compact=this.engine.mobile||this.engine.settings.detail==='light'||globalThis.navigator?.deviceMemory<=4;
    let a,b;
    try{
      // Limit the transfer on 8K panoramas. Keep the display textures intact.
      const width=compact?640:1024;
      const copy=image=>image.width>4096?createImageBitmap(image,{resizeWidth:width,resizeHeight:width/2}):createImageBitmap(image);
      a=await copy(source);
      if(job!==this.job)return;
      b=await copy(image);
      if(job!==this.job)return;
      // Use a separate instance of the cached geometry bundle. Matching
      // must never block point streaming, Gaussian sorting or the next step.
      this.matcher?.terminate();
      const worker=this.matcher=new Worker(new URL('point-cloud-worker.js?v=6',document.baseURI).href);
      const finish=result=>{
        worker.terminate();
        if(this.matcher===worker)this.matcher=null;
        if(this.job!==job)return;
        this.job=null;
        if(!result?.axes||!(result.data instanceof Uint8Array))return;
        this.pairs.unshift({from,to,result});
        if(this.pairs.length>2)this.pairs.pop();
        this.usePair();
      };
      worker.onerror=e=>{e.preventDefault();this.unavailable=true;finish();};
      worker.onmessage=e=>finish(e.data);
      const frame=(bitmap,{photo:{depth,right,up}})=>({bitmap,depth,right,up});
      worker.postMessage({type:'panorama',axis,baseline,compact,a:frame(a,from),b:frame(b,to)},[a,b]);
      a=b=null;
    }catch(_){
      if(this.job===job){this.matcher?.terminate();this.matcher=this.job=null;}
    }finally{a?.close();b?.close();}
  }
  usePair(){
    const p=this.passage,u=this.uniforms;
    // Freeze the representation for a whole move. A late answer is cached
    // for a later visit, never switched in during the panorama crossfade.
    if(!p?.from||p.progress>0||u.hasStereo.value)return;
    const pair=this.lookup(this.view,p.dest);
    if(!pair)return;
    const {data,axes,w,h}=pair.result;
    const map=u.stereoDepth.value=new THREE.DataTexture(data,w,h,THREE.RGBAFormat);
    map.minFilter=map.magFilter=THREE.LinearFilter;map.wrapT=THREE.RepeatWrapping;
    map.needsUpdate=true;
    u.polar.value.set(...axes[0],...axes[1],...axes[2]);
    u.reverseStereo.value=pair.to===this.view;
    u.hasStereo.value=true;
  }
  async load(view,passage){
    const e=this.engine;
    const serial=this.serial;
    const current=()=>!e.closed&&this.serial===serial&&(passage?this.passage===passage:this.view===view);
    try{
      const {signal}=this.request=new AbortController();
      const next=this.next;
      if(!passage||next?.view!==view)this.dropNext();
      const ready=this.next?await next.ready:null;
      if(!current())return;
      this.dropNext();
      const image=ready||await decodeTourImage(e.events.photoURL(view.photo.asset),signal);
      if(!current())return;
      if(view.photo.sphere&&Math.abs(image.naturalWidth/image.naturalHeight-2)>.02)throw Error('Proporción incorrecta.');
      let source=image;
      const max=Math.min(e.settings.detail==='light'?2048:e.mobile?4096:8192,e.renderer.capabilities.maxTextureSize);
      const k=max/Math.max(image.naturalWidth,image.naturalHeight);
      if(k<1){
        source=document.createElement('canvas');
        source.width=Math.round(image.naturalWidth*k);source.height=Math.round(image.naturalHeight*k);
        const ctx=source.getContext('2d');ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,0,0,source.width,source.height);
      }
      const tex=new THREE.Texture(source);
      if(view.photo.sphere&&e.renderer.capabilities.isWebGL2)tex.wrapS=THREE.RepeatWrapping;
      tex.minFilter=THREE.LinearFilter;tex.generateMipmaps=false;tex.needsUpdate=true;
      if(passage){
        this.uniforms.arrival.value=tex;e.dirty=true;
        if(passage.from)this.match(this.view,view,this.uniforms.frameImage.value.image,source);
      }
      else this.connect(view,tex);
    }catch(_){
      if(passage){if(current())this.endPassage();return;}
      if(current())e.events.lightingError('No se pudo abrir la fotografía. Se conserva la vista 3D.');
    }
  }
  beginPassage(dest,motion){
    this.endPassage();
    if(!dest.photo?.sphere||!this.view?.photo?.sphere||this.view===dest||
       this.opacity!==1||!this.mesh.visible||this.atCamera()!==this.view)return;
    const {right,up}=dest.photo;
    const forward=new THREE.Vector3().fromArray(up).cross(new THREE.Vector3().fromArray(right)).normalize();
    this.uniforms.arrivalAxes.value.set(...right,...up,...forward.toArray());
    const passage=this.passage={dest,motion,progress:0};
    const a=this.view.photo.depth,b=dest.photo.depth;
    if(a&&b){
      const delta=new THREE.Vector3().fromArray(dest.pos).sub(new THREE.Vector3().fromArray(this.view.pos));
      if(delta.length()<Math.min(a.radius,b.radius)*.8){
        const u=this.uniforms,x=atob(a.grid),y=atob(b.grid),data=new Uint8Array(64*32*4);
        for(let i=0;i<x.length;i++){data[4*i]=x.charCodeAt(i);data[4*i+1]=y.charCodeAt(i);}
        const map=u.ranges.value=new THREE.DataTexture(data,64,32,THREE.RGBAFormat);
        map.minFilter=map.magFilter=THREE.LinearFilter;map.wrapS=THREE.RepeatWrapping;
        map.needsUpdate=true;u.correctDepth.value=true;
        passage.from=new THREE.Vector3(delta.dot(u.east.value),delta.dot(u.north.value),delta.dot(u.forward.value)).divideScalar(a.radius);
        passage.to=delta.applyMatrix3(u.arrivalAxes.value).divideScalar(b.radius);
      }
    }
    this.usePair();
    this.load(dest,passage);
    return passage;
  }
  endPassage(finish=false){
    if(!this.passage)return;
    this.request?.abort();
    const u=this.uniforms;
    if(finish&&u.arrival.value){
      u.frameImage.value.dispose();
      this.view=this.passage.dest;this.connect(this.view,u.arrival.value);
    }else u.arrival.value?.dispose();
    u.stereoDepth.value?.dispose();u.stereoDepth.value=null;u.hasStereo.value=false;
    u.ranges.value?.dispose();u.ranges.value=null;u.correctDepth.value=false;
    u.arrival.value=null;u.dissolve.value=0;this.passage=null;
    this.engine.dirty=true;
  }
  update(dt,exporting=false){
    const e=this.engine,u=this.uniforms,view=this.atCamera(exporting),p=this.passage;
    if(p){
      if(!exporting&&e.motion===p.motion&&this.available()){
        u.progress.value=p.progress;
        if(p.from){
          u.departureOffset.value.copy(p.from).multiplyScalar(p.progress);
          u.arrivalOffset.value.copy(p.to).multiplyScalar(p.progress-1);
        }
        // A short overlap avoids lingering double edges on nearby objects.
        const x=Math.min(1,Math.max(0,(p.progress-.31)/.38));
        u.dissolve.value=u.arrival.value?x*x*(3-2*x):0;
        u.amount.value=1;e.dirty=true;return;
      }
      this.endPassage(view===p.dest);
    }
    if(view!==this.view){
      this.dropNext();
      this.serial=(this.serial||0)+1;
      this.view=view;this.mesh.visible=false;
      u.frameImage.value?.dispose();u.frameImage.value=null;u.amount.value=0;
      this.request?.abort();
      this.pending=view?this.load(view):null;
      e.dirty=true;
    }
    if(!exporting&&e.motion&&u.amount.value>0){
      u.amount.value=Math.max(0,u.amount.value-dt*7);
      e.dirty=true;
    }
    const show=!!view&&!!u.frameImage.value&&(exporting||!e.motion||u.amount.value>0);
    if(this.mesh.visible!==show){this.mesh.visible=show;e.dirty=true;}
    const target=exporting?1:this.weight*this.opacity;
    if(show&&(exporting||!e.motion)&&u.amount.value!==target){
      u.amount.value=exporting?1:Math.min(target,u.amount.value+dt*4);
      e.dirty=true;
    }
    const state=show&&u.amount.value>0?'photo':'model';
    if(e.stage&&e.stage.dataset.layer!==state)e.stage.dataset.layer=state;
    if(!show)u.amount.value=0;
  }
  async prepare(){
    this.update(0,true);
    await this.pending;
    if(!this.engine.closed)this.update(0,true);
  }
  dispose(){
    this.invalidate();
    this.mesh.geometry.dispose();this.mesh.material.dispose();this.engine.scene.remove(this.mesh);
  }
}
