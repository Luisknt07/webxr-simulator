import * as THREE from 'three';
import {developShader} from './ScanDevelop.mjs';
import cloud from '../../project-model/shared/point-cloud.cjs';
import {decodeTourImage,loadPanorama} from './PanoramaTexture.js';

// Directions stay in the visitor's world frame, independent of the Z/Y axis
// of the survey. The same rotation and response drive the sky and the glazing.
export const lightingShader=developShader+`
uniform sampler2D surroundings;
uniform float azimuth;
uniform float reflectivity;
uniform bool hasSky;
vec2 skyCoord(vec3 d){
  return vec2(.5+atan(d.x,-d.z)*.1591549431+azimuth,
              .5+asin(clamp(d.y,-1.,1.))*.3183098862);
}
vec3 skyColor(vec3 d,float blur){
  vec2 uv=skyCoord(d);
  #if __VERSION__ >= 300
    vec2 dx=dFdx(uv),dy=dFdy(uv);
    // Use the short way round at the longitude seam.
    dx.x-=floor(dx.x+.5);dy.x-=floor(dy.x+.5);
    float size=exp2(blur);
    return textureGrad(surroundings,uv,dx*size,dy*size).rgb;
  #else
    return texture2D(surroundings,vec2(fract(uv.x),uv.y),blur);
  #endif
}
uniform sampler2D lawn;
uniform sampler2D paving;
uniform bool park;
uniform bool lot;
uniform float base;
uniform float meters;

vec3 groundColor(vec2 p){
  vec2 uv=mat2(.91,-.415,.415,.91)*p*.245;
  vec2 coarse=mat2(.8,-.6,.6,.8)*p*.043;
  vec3 grass=texture2D(lawn,uv).rgb;
  vec3 broad=texture2D(lawn,coarse).rgb;
  vec3 field=(.74*grass+.26*broad)*vec3(1.11,1.38,1.24);
  field*=.965+.03*sin(p.x*.72+p.y*.041)+.035*cos(p.y*.33);
  if(lot){
    // Continue only the paving of the public example, without inferring
    // property or parking boundaries for an imported project.
    vec2 offset=abs(p-vec2(21.73,-.65))-vec2(6.47,24.4);
    float border=length(max(offset,vec2(0.)))+min(max(offset.x,offset.y),0.)-.34;
    vec3 road=texture2D(paving,p*.075).rgb;
    road=.66*road+.34*texture2D(paving,uv*.38).rgb;
    road*=vec3(.922,.865,.84);
    road=mix(road,vec3(.63,.59,.525),.65*(1.-smoothstep(.09,.15,abs(border))));
    float stripe=min(min(abs(p.y+4.72),abs(p.y-1.98)),min(abs(p.y-8.82),abs(p.y-15.38)));
    float paint=(1.-smoothstep(.038,.087,stripe))*(1.-smoothstep(21.95,22.,p.x));
    road=mix(road,vec3(.84,.82,.75),paint*.82);
    vec2 rear=abs(p-vec2(11.41,-25.75))-vec2(8.66,4.5);
    float rearEdge=length(max(rear,vec2(0.)))+min(max(rear.x,rear.y),0.)-.3;
    float pavingEdge=min(border,rearEdge);
    road=mix(road,vec3(.26,.233,.22),.19*(1.-smoothstep(-27.,-23.,p.y)));
    field=mix(field,road,1.-smoothstep(.04,.22,pavingEdge));
    float footpath=smoothstep(15.7,16.,p.x)*(1.-smoothstep(.766,.823,abs(p.y-22.96)))*(1.-smoothstep(20.57,20.64,p.x));
    vec3 slab=vec3(.73,.71,.67)+.12*(road-.34);
    slab*=.93+.07*smoothstep(.01,.035,abs(fract(p.x*.68)-.5));
    field=mix(field,slab,footpath);
    float shadow=max(abs(p.x+1.35)-17.2,abs(p.y+1.55)-20.5);
    field*=mix(.59,1.,smoothstep(-2.,3.,shadow));
  }
  return field;
}
vec3 backgroundColor(vec3 d,vec3 eye){
  vec3 c;
  if(park&&eye.y>base){
    float t=(base-eye.y)/min(-.001,d.y);
    vec2 p=(eye.xz+t*d.xz)*meters;
    vec3 grass=groundColor(p);
    float distanceToEye=max(0.,t*meters);
    float haze=.36*smoothstep(45.,170.,distanceToEye);
    grass=mix(grass,vec3(.68,.725,.74),haze);
    float depth=min(.12,.17*max(0.,eye.y-base-.063));
    vec3 direction=normalize(d+vec3(0.,depth,0.));
    float blend=smoothstep(.02,.185,-direction.y);
    c=mix(skyColor(direction,0.),grass,blend);
  }else{
    c=skyColor(d,0.);
  }
  return c;
}`;

const vertexShader=`
varying vec3 ray;
varying vec3 eye;
void main(){
  ray=position;
  eye=cameraPosition/length(modelMatrix[0].xyz);
  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*ray,1.);
  gl_Position=clip.xyww;
}`;
const fragmentShader=lightingShader+`
varying vec3 ray;
varying vec3 eye;
void main(){
  gl_FragColor=vec4(develop(backgroundColor(normalize(ray),eye)),1.);
}
`;

export class ScanEnvironment {
  constructor(engine){
    this.engine=engine;this.serial=0;
    const u=this.uniforms={
      surroundings:{value:null},lawn:{value:null},paving:{value:null},hasSky:{value:false},
      ...engine.develop,reflectivity:{value:0},azimuth:{value:0},
      park:{value:false},lot:{value:false},base:{value:0},meters:{value:1}
    };
    const material=new THREE.ShaderMaterial({uniforms:u,vertexShader,fragmentShader,
      side:THREE.BackSide,depthWrite:false});
    this.dome=new THREE.Mesh(new THREE.SphereBufferGeometry(1,40,22),material);
    this.dome.frustumCulled=false;this.dome.renderOrder=100;
    this.dome.visible=false;engine.content.add(this.dome);
  }
  sync(textured){
    const e=this.engine,s=e.settings,u=this.uniforms;
    u.azimuth.value=s.rotation/360;
    u.reflectivity.value=s.reflection;
    if(textured){
      const sample=e.settings.asset===cloud.sample&&e.settings.up==='z';
      u.lot.value=s.background==='park'&&sample;u.park.value=s.background==='park';
      u.meters.value=e.meta.span*e.settings.units;
      u.base.value=sample?(-1.16-e.meta.center[2])/e.meta.span:-e.meta.extent[e.settings.up==='z'?2:1]*.5;
    }
    const key=s.background==='panorama'?'photo-'+s.panorama:s.background;
    if(textured&&key!==this.key){
      ++this.serial;this.key=key;this.freeMaps();
      if(key!=='off')this.load(key,s.panorama);
    }
    u.hasSky.value=this.dome.visible=!!(textured&&u.surroundings.value&&key===this.key);
    e.events.lighting(this.dome.visible?s.background:'off');
  }
  async load(key,id){
    const e=this.engine,u=this.uniforms,park=key==='park';
    const {signal}=this.request=new AbortController();
    const current=this.serial;
    const valid=()=>!e.closed&&this.key===key&&current===this.serial;
    let sky;
    const surfaces=[];
    try{
      const url=park?cloud.park:e.events.panoramaURL(id);
      if(!url)throw Error('Falta la imagen del entorno.');
      sky=await loadPanorama(url,e.renderer,e.settings.detail==='light'?2048:4096,signal);
      if(!valid())return;
      if(park){
        const image=await decodeTourImage(cloud.terrain,signal);
        if(!valid())return;
        // Give each tile its own mip chain. Sampling a packed atlas with fract()
        // caused the coarsest mip to bleed at every tile boundary.
        for(let i=0;i<2;i++){
          const canvas=document.createElement('canvas'),size=image.width;
          canvas.width=canvas.height=size;
          canvas.getContext('2d').drawImage(image,0,i*size,size,size,0,0,size,size);
          const texture=new THREE.CanvasTexture(canvas);
          texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
          texture.anisotropy=Math.min(4,e.renderer.capabilities.getMaxAnisotropy());
          surfaces.push(texture);
        }
      }
      u.surroundings.value=sky;sky=null;
      u.lawn.value=surfaces.shift()||null;u.paving.value=surfaces.shift()||null;
      this.sync(e.surface?.group?.visible);e.dirty=true;
    }catch{
      if(valid())e.events.lightingError('Se conserva la captura. Usa un panorama equirectangular 2:1 para el entorno.');
    }finally{sky?.dispose();surfaces.forEach(t=>t.dispose());}
  }
  freeMaps(){
    this.request?.abort();this.request=null;
    for(const slot of [this.uniforms.surroundings,this.uniforms.lawn,this.uniforms.paving]){
      slot.value?.dispose();slot.value=null;
    }
  }
  dispose(){
    this.key=null;this.freeMaps();
    this.engine.content.remove(this.dome);
    this.dome.geometry.dispose();this.dome.material.dispose();
  }
}
