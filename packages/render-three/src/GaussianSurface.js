import * as THREE from 'three';
import {developShader} from './ScanDevelop.mjs';
import {clipping} from './CloudSurface.js';

// Project the covariance, not a camera-facing disk. The two rows of the
// perspective Jacobian include the off-centre term for oblique surfaces.
// Each XR eye uses its own projection and model-view transform.
const vertexShader=developShader+`
uniform float nearFade;
attribute float atlasIndex;
uniform highp sampler2D atlas;
uniform float density;
uniform vec2 exportFrustum;
uniform bool antialias;
#ifdef SH_TERMS
uniform highp sampler2D harmonics;
vec3 term(int id){
  vec4 q=texelFetch(harmonics,ivec2(id%4096,id/4096),0);
  return (q.rgb*255.-128.)*(4./127.)*q.a*q.a;
}
vec3 radiance(int k,vec3 d){
  #ifdef SOG_FRAME
    d.xy=-d.xy;
  #endif
  float x=d.x,y=d.y,z=d.z;
  vec3 add=.48860251*(-y*term(k)+z*term(k+1)-x*term(k+2));
  #if SH_TERMS >= 8
    float xx=x*x,yy=y*y,zz=z*z;
    add+=1.09254843*(x*y*term(k+3)-y*z*term(k+4)-x*z*term(k+6))
      +.31539157*(2.*zz-xx-yy)*term(k+5)+.54627422*(xx-yy)*term(k+7);
  #endif
  #if SH_TERMS >= 15
    add+=-.59004359*(y*(3.*xx-yy)*term(k+8)+x*(xx-3.*yy)*term(k+14))
      +2.89061144*x*y*z*term(k+9)-.4570458*(4.*zz-xx-yy)*(y*term(k+10)+x*term(k+12))
      +.37317633*z*(2.*zz-3.*xx-3.*yy)*term(k+11)+1.44530572*z*(xx-yy)*term(k+13);
  #endif
  return add;
}
#endif
varying vec4 tint;
varying vec2 local;
${clipping}
void main(){
  gl_Position=vec4(0.,0.,2.,1.);
  int id=int(atlasIndex);
  ivec2 uv=ivec2(3*(id%512),id/512);
  vec4 p=texelFetch(atlas,uv,0);
  if(p.w<.00392||excluded(relativePosition(p.xyz)))return;
  vec3 v=(modelViewMatrix*vec4(p.xyz,1.)).xyz;
  vec4 center=projectionMatrix*vec4(v,1.);
  if(center.w<=0.||abs(center.z)>center.w)return;
  vec4 a=texelFetch(atlas,uv+ivec2(1,0),0);
  vec4 b=texelFetch(atlas,uv+ivec2(2,0),0);
  mat3 cov=mat3(a.x,a.y,a.z,a.y,a.w,b.x,a.z,b.x,b.y);
  float scale=length(modelViewMatrix[0].xyz);
  float f=density/scale;
  mat3 m=mat3(modelViewMatrix)*(f/center.w);
  // Bound only the derivative outside the frustum. An offscreen splat
  // grazing the near plane otherwise projects a veil over portrait views.
  vec2 frustum=1.3/vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
  if(exportFrustum.x>0.)frustum=exportFrustum;
  vec2 slope=clamp(v.xy/center.w,-frustum,frustum);
  vec3 dx=vec3(1.,0.,slope.x)*m;
  vec3 dy=vec3(0.,1.,slope.y)*m;
  float xx=dot(dx,cov*dx),xy=dot(dx,cov*dy),yy=dot(dy,cov*dy);
  float det0=max(0.,xx*yy-xy*xy);
  xx+=.3; yy+=.3;
  float opacity=p.w;
  if(nearFade>0.)opacity*=smoothstep(nearFade*.5,nearFade,center.w/scale);
  if(antialias)opacity*=sqrt(det0/max(.00001,xx*yy-xy*xy));
  if(opacity<.00392)return;
  float avg=.5*(xx+yy),delta=length(vec2(.5*(xx-yy),xy));
  vec2 eigen=max(vec2(.3),vec2(avg+delta,avg-delta));
  vec2 dir=abs(xy)>.000001?normalize(vec2(xy,eigen.x-xx)):(xx>=yy?vec2(1.,0.):vec2(0.,1.));
  vec2 radii=min(sqrt(eigen),vec2(1024.));
  float extentSigma=min(3.33,sqrt(2.*log(255.*opacity)));
  vec2 ndc=vec2(projectionMatrix[0][0],projectionMatrix[1][1])/f;
  if(any(greaterThan(abs(center.xy),center.w*(vec2(1.)+ndc*radii.x*extentSigma))))return;
  local=position.xy*extentSigma;
  vec2 offset=dir*radii.x*local.x+vec2(-dir.y,dir.x)*radii.y*local.y;
  gl_Position=center+vec4(ndc*offset*center.w,0.,0.);
  vec3 rgb=mod(floor(b.z/vec3(1.,256.,65536.)),256.)/255.;
  #ifdef SH_TERMS
    rgb=clamp(rgb+radiance(int(b.w)*SH_TERMS,normalize(v*mat3(modelViewMatrix))),0.,1.);
  #endif
  tint=vec4(develop(rgb),opacity);
}`;

const fragmentShader=`
varying vec4 tint;
varying vec2 local;
void main(){
  float alpha=tint.a*exp(-.5*dot(local,local));
  if(alpha<.00392)discard;
  gl_FragColor=vec4(tint.rgb,min(.999,alpha));
}`;

export class GaussianSurface {
  constructor(engine,data,count,palette){
    this.engine=engine;
    const geometry=new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
    geometry.setIndex([0,1,2,0,2,3]);
    const order=this.order=new THREE.InstancedBufferAttribute(new Float32Array(count),1);
    order.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('atlasIndex',order);
    geometry.maxInstancedCount=0;
    const atlas=this.atlas=new THREE.DataTexture(data,1536,data.length/6144,THREE.RGBAFormat,THREE.FloatType);
    atlas.needsUpdate=true;
    const defines={},uniforms={...engine.uniforms,atlas:{value:atlas},antialias:{value:engine.meta.antialias}};
    if(palette&&engine.renderer.capabilities.maxTextureSize>=4096){
      const {pixels,terms}=palette;
      const texture=this.harmonics=new THREE.DataTexture(new Uint8Array(pixels.buffer),4096,pixels.length/16384,THREE.RGBAFormat);
      texture.needsUpdate=true;uniforms.harmonics={value:texture};
      defines.SH_TERMS=terms;
      if(engine.meta.format==='SOG')defines.SOG_FRAME=1;
    }
    const material=new THREE.ShaderMaterial({vertexShader,fragmentShader,transparent:true,depthWrite:false,defines,uniforms});
    this.mesh=new THREE.Mesh(geometry,material);
    this.mesh.frustumCulled=false;
    engine.world.add(this.mesh);
    this.axis=new THREE.Vector3();
    this.next=new THREE.Vector3();
    this.lastEye=new THREE.Vector3();
    this.eye=new THREE.Vector3();
    this.rotation=new THREE.Quaternion();
  }
  update(viewCamera){
    const {world,worker,contacts,xr}=this.engine;
    const camera=viewCamera||this.engine.camera;
    if(!worker||!this.mesh.visible||this.busy)return;
    camera.getWorldDirection(this.next).negate().applyQuaternion(this.rotation.copy(world.quaternion).inverse());
    this.eye.copy(camera.position).applyQuaternion(this.rotation);
    // Desktop uses the diagonal of the real, zoomed frustum. Keep both
    // asymmetric headset frusta, including any device-specific field of view.
    const tan=xr?0:Math.hypot(camera.aspect,1)*Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    const pad=Math.min(.015,.16/contacts.scale);
    if(this.axis.dot(this.next)>.999999&&this.tan===tan&&
      (xr||this.eye.distanceToSquared(this.lastEye)<pad*pad*.25))return;
    this.tan=tan;this.axis.copy(this.next);this.lastEye.copy(this.eye);
    const view=xr?null:[...this.eye.toArray(),tan*1.18+.12,pad];
    const buffer=this.spare;
    this.spare=null;this.busy=true;
    worker.postMessage({type:'sort',axis:this.axis.toArray(),buffer,view},buffer?[buffer]:[]);
  }
  sorted(indices){
    this.busy=false;
    this.spare=this.order.array.buffer;
    this.order.array=new Float32Array(indices.buffer);
    if(indices.length){
      this.order.updateRange.count=indices.length;
      this.order.needsUpdate=true;
    }
    this.mesh.geometry.maxInstancedCount=indices.length;
    this.engine.dirty=true;
  }
  dispose(){
    this.mesh.geometry.dispose();this.mesh.material.dispose();this.atlas.dispose();this.harmonics?.dispose();
    this.engine.world.remove(this.mesh);
  }
}
