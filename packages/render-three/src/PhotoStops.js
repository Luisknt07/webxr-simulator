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
void main(){
  float depth=dot(ray,forward);
  if(sphere){
    vec2 uv=stationUV(vec3(dot(ray,east),dot(ray,north),depth),departureOffset,vec2(1.,0.));
    vec3 rgb=texture2D(frameImage,uv).rgb;
    if(dissolve>0.)rgb=mix(rgb,texture2D(arrival,stationUV(arrivalAxes*ray,arrivalOffset,vec2(0.,1.))).rgb,dissolve);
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
    this.engine=engine;this.enabled=engine.settings.enhance!==false;this.opacity=1;
    this.uniforms={...engine.develop,
      east:{value:new THREE.Vector3()},north:{value:new THREE.Vector3()},forward:{value:new THREE.Vector3()},
      ranges:{value:null},correctDepth:{value:false},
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
  }
  async load(view,passage){
    const e=this.engine;
    const serial=this.serial;
    const current=()=>!e.closed&&this.serial===serial&&(passage?this.passage===passage:this.view===view);
    try{
      const {signal}=this.request=new AbortController();
      const image=await decodeTourImage(e.events.photoURL(view.photo.asset),signal);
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
      if(passage){this.uniforms.arrival.value=tex;e.dirty=true;}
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
    u.ranges.value?.dispose();u.ranges.value=null;u.correctDepth.value=false;
    u.arrival.value=null;u.dissolve.value=0;this.passage=null;
    this.engine.dirty=true;
  }
  update(dt,exporting=false){
    const e=this.engine,u=this.uniforms,view=this.atCamera(exporting),p=this.passage;
    if(p){
      if(!exporting&&e.motion===p.motion&&this.available()){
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
