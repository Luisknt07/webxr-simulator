import * as THREE from 'three';

// The viewer levels the horizon. Account for the original roll when
// inscribing a landscape or portrait viewport in the rectified photo.
export function calibratedLens(view){
  if(!view.lens)return;
  const p=view.photo;
  return [...view.lens,p?Math.atan2(Math.abs(p.right[1]),Math.abs(p.up[1])):0];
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
const fragmentShader=`
varying vec3 ray;
uniform vec3 east,north,forward;
uniform vec2 lens;
uniform sampler2D frameImage;
uniform float amount;
void main(){
  float depth=dot(ray,forward);
  if(depth<=0.)discard;
  vec2 p=vec2(dot(ray,east),dot(ray,north))/(depth*lens);
  float edge=max(abs(p.x),abs(p.y));
  if(edge>=1.)discard;
  vec4 color=texture2D(frameImage,p*.5+.5);
  gl_FragColor=vec4(color.rgb,amount*color.a*(1.-smoothstep(.92,1.,edge)));
}`;

// One calibrated still at a time. Translations, stereo and edits to the
// geometry revert to the trained 3D field. Rotation keeps the original rays.
export class PhotoStops {
  constructor(engine){
    this.engine=engine;this.enabled=true;
    this.uniforms={
      east:{value:new THREE.Vector3()},north:{value:new THREE.Vector3()},forward:{value:new THREE.Vector3()},
      lens:{value:new THREE.Vector2()},frameImage:{value:null},amount:{value:0}
    };
    this.mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:this.uniforms,vertexShader,fragmentShader,depthTest:false,depthWrite:false,transparent:true
    }));
    this.mesh.visible=false;this.mesh.frustumCulled=false;this.mesh.renderOrder=10000;
    engine.scene.add(this.mesh);
  }
  atCamera(){
    const {settings:s,camera,xr,gaussians}=this.engine;
    if(!this.enabled||xr||!gaussians?.mesh.visible||s.up!=='y'||s.cuts.length||
      s.clip.some((x,i)=>x!==(i<3?0:1)))return;
    const {x,y,z}=camera.position;
    return s.views.find(v=>v.photo&&Math.hypot(v.pos[0]-x,v.pos[1]-y,v.pos[2]-z)<.00001);
  }
  async load(view){
    const e=this.engine,u=this.uniforms;
    try{
      const image=new Image();image.decoding='async';
      image.src=e.events.photoURL(view.photo.asset);
      await image.decode();
      if(this.view!==view||e.closed)return;
      let source=image;
      const max=Math.min(e.mobile?4096:8192,e.renderer.capabilities.maxTextureSize);
      const k=max/Math.max(image.naturalWidth,image.naturalHeight);
      if(k<1){
        source=document.createElement('canvas');
        source.width=Math.round(image.naturalWidth*k);source.height=Math.round(image.naturalHeight*k);
        const ctx=source.getContext('2d');ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,0,0,source.width,source.height);
      }
      u.east.value.fromArray(view.photo.right);u.north.value.fromArray(view.photo.up);
      u.forward.value.crossVectors(u.north.value,u.east.value).normalize();
      u.lens.value.fromArray(view.lens);
      const tex=u.frameImage.value=new THREE.Texture(source);
      tex.minFilter=THREE.LinearFilter;tex.generateMipmaps=false;tex.needsUpdate=true;
      e.dirty=true;
    }catch(_){
      if(!e.closed&&this.view===view)e.events.lightingError('No se pudo abrir la fotografía. Se conserva la vista 3D.');
    }
  }
  update(dt,exporting=false){
    const e=this.engine,u=this.uniforms,view=this.atCamera();
    if(view!==this.view){
      this.view=view;this.mesh.visible=false;
      u.frameImage.value?.dispose();u.frameImage.value=null;u.amount.value=0;
      this.pending=view?this.load(view):null;
      e.dirty=true;
    }
    if(!exporting&&e.motion&&u.amount.value>0){
      u.amount.value=Math.max(0,u.amount.value-dt*7);
      e.dirty=true;
    }
    const show=!!view&&!!u.frameImage.value&&(exporting||!e.motion||u.amount.value>0);
    if(this.mesh.visible!==show){this.mesh.visible=show;e.dirty=true;}
    if(show&&(exporting||!e.motion)&&u.amount.value<1){
      u.amount.value=exporting?1:Math.min(1,u.amount.value+dt*4);
      e.dirty=true;
    }
    if(!show)u.amount.value=0;
  }
  async prepare(){
    this.update(0,true);
    await this.pending;
    if(!this.engine.closed)this.update(0,true);
  }
  dispose(){
    this.view=null;this.uniforms.frameImage.value?.dispose();
    this.mesh.geometry.dispose();this.mesh.material.dispose();this.engine.scene.remove(this.mesh);
  }
}
