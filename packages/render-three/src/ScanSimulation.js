import * as T from 'three';
import {actorRig} from './SceneActors.js';
import {createTrack} from './SimulationPath.mjs';
import {frameLens} from './PhotoStops.js';

const V=T.Vector3;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));

// A still scan needs only one colour and depth pass. A depth-preserving
// copy lets moving parts disappear behind real furniture on subsequent
// frames without drawing the building, glass and sky for each rotor tick.
class StillView {
  constructor(w,h){
    const target=this.target=new T.WebGLRenderTarget(w,h,{
      minFilter:T.NearestFilter,magFilter:T.NearestFilter,stencilBuffer:false
    });
    target.texture.generateMipmaps=false;
    target.depthTexture=new T.DepthTexture(w,h,T.UnsignedIntType);
    this.scene=new T.Scene();
    this.quad=new T.Mesh(new T.PlaneBufferGeometry(2,2),new T.ShaderMaterial({
      uniforms:{picture:{value:target.texture},rangeImage:{value:target.depthTexture}},
      depthTest:true,depthFunc:T.AlwaysDepth,depthWrite:true,extensions:{fragDepth:true},
      vertexShader:'varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
      fragmentShader:`varying vec2 st;
        uniform sampler2D picture,rangeImage;
        void main(){
          gl_FragColor=texture2D(picture,st);
          gl_FragDepthEXT=texture2D(rangeImage,st).x;
        }`
    }));
    this.quad.frustumCulled=false;this.scene.add(this.quad);
  }
  store(renderer,scene,camera){
    const before=renderer.getRenderTarget(),gl=renderer.getContext();
    try{
      renderer.setRenderTarget(this.target);
      if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)return false;
      renderer.render(scene,camera);this.valid=true;return true;
    }finally{renderer.setRenderTarget(before);}
  }
  dispose(){
    this.target.dispose();this.quad.material.dispose();this.quad.geometry.dispose();
  }
}

function line(points,segments=false){
  const material=new T.LineBasicMaterial({color:0x6fffe7,transparent:true,opacity:segments?.42:.86,depthWrite:false});
  const geometry=new T.BufferGeometry().setFromPoints(points);
  const mesh=segments?new T.LineSegments(geometry,material):new T.Line(geometry,material);
  mesh.frustumCulled=false;
  return mesh;
}
function releaseLine(mesh){
  if(!mesh)return;
  mesh.parent?.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();
}

// Sample the same free cells that constrain the chassis. The rays are an
// illustration of the occupancy grid, not raw laser measurements.
function fan(segments,pose,plan){
  const attr=segments.geometry.attributes.position,{p,yaw}=pose,s=plan.scale;
  for(let i=0;i<attr.count/2;i++){
    const angle=yaw+(i/(attr.count/2-1)-.5)*2.45;
    const x=Math.sin(angle),z=Math.cos(angle);
    let d=.19;
    for(;d<1.5;d+=.055){
      if(!plan.snap((p.x+x*d)/s,(p.z+z*d)/s,0))break;
    }
    attr.setXYZ(i*2,p.x+x*.17,p.y+.08,p.z+z*.17);
    attr.setXYZ(i*2+1,p.x+x*d,p.y+.042,p.z+z*d);
  }
  attr.needsUpdate=true;
}

// A fan of rays follows the optical axis of the articulated gimbal.
// Sample at a lower frequency than playback, preserving a continuous origin.
function sweep(live,now){
  const {rig,root,rays,returns,engine:e}=live;
  const attr=rays.geometry.attributes.position,dots=returns.geometry.attributes.position;
  root.updateMatrixWorld(true);
  const origin=live.axis.set(0,0,.084).applyMatrix4(rig.lens.matrixWorld).divideScalar(root.scale.x);
  const rotation=rig.lens.getWorldQuaternion(live.look);
  const dir=live.beam;
  const count=dots.count;
  if(!live.nextSweep||now>=live.nextSweep||!live.playing){
    let n=0;
    for(let i=0;i<count;i++){
      dir.set((i/(count-1)-.5)*.65,0,1).normalize().applyQuaternion(rotation);
      const hit=e.contacts.firstEcho(origin,dir);
      if(i===(count-1)/2)live.range=hit;
      if(hit===null)continue;
      dir.multiplyScalar(hit-.12).add(origin);
      dots.setXYZ(n,dir.x,dir.y,dir.z);
      attr.setXYZ(2*n+1,dir.x,dir.y,dir.z);n++;
    }
    live.nextSweep=now+(e.mobile?135:90);
    dots.needsUpdate=true;
    returns.geometry.setDrawRange(0,n);
    rays.geometry.setDrawRange(0,2*n);
  }
  for(let i=0;i<rays.geometry.drawRange.count;i+=2)attr.setXYZ(i,origin.x,origin.y,origin.z);
  attr.needsUpdate=true;
}

export class ScanSimulation {
  constructor(engine){
    this.engine=engine;
    this.layer=new T.Scene();
    this.root=new T.Group();
    this.layer.add(this.root);
    const key=new T.DirectionalLight(0xffedd7,.65);
    key.position.set(4,9,3);
    this.root.add(key,new T.HemisphereLight(0xecfaff,0x9f9d95,.56));
    this.elapsed=0;this.playing=false;this.drawAt=0;
    this.axis=new V();this.beam=new V();this.eye=new V();this.look=new T.Quaternion();
    this.frustum=new T.Frustum();this.matrix=new T.Matrix4();this.bounds=new T.Sphere();
  }
  get config(){return this.engine.settings.simulation;}
  get phase(){return this.track?this.elapsed/this.track.duration:0;}
  configure(force=false){
    const e=this.engine,s=this.config,scale=e.contacts.scale;
    if(!e.meta)return;
    const plan=s?.actor==='robot'?e.plan:null;
    const key=s?JSON.stringify([scale,s.actor,s.path,s.path.length?null:e.settings.views.map(v=>[v.pos,v.target])]):'off';
    if(!force&&this.key===key&&plan===this.plan)return;
    this.unfocus();this.key=key;this.plan=plan;
    this.removeObjects();this.error='';
    e.dirty=true;this.elapsed=0;this.drawAt=0;
    this.playing=!!s?.play&&!e.drive.reduced;
    if(!s)return;
    try{
      const track=createTrack(e.settings,scale,e.plan);
      this.track=track;
      this.rig=actorRig(s.actor);this.root.add(this.rig.group);
      this.path=line(track.trace.map(p=>new V(p.x,p.y+(plan?.03:0),p.z)));
      this.path.visible=!!this.analysis;this.root.add(this.path);
      if(plan||this.rig.lens){
        this.rays=line(Array.from({length:42},()=>new V()),true);
        this.rays.visible=!!this.analysis;this.root.add(this.rays);
      }
      if(this.rig.lens){
        const geometry=new T.BufferGeometry().setFromPoints(Array.from({length:21},()=>new V()));
        const material=new T.PointsMaterial({size:4,sizeAttenuation:false,color:0xf9cd65});
        this.returns=new T.Points(geometry,material);
        this.returns.frustumCulled=false;this.returns.visible=!!this.analysis;
        this.root.add(this.returns);
      }
      this.pose=track.sample(0);this.rig.animate(this.pose,0);
      e.stage.dataset.simulation=s.actor;
    }catch(err){
      this.removeObjects();this.error=err.message;this.playing=false;
    }
  }
  toggle(){
    if(!this.track)return;
    this.playing=!this.playing;this.refresh();
  }
  seek(fraction){
    if(!this.track)return;
    this.elapsed=clamp(fraction,0,.999999)*this.track.duration;
    this.playing=false;this.refresh();
  }
  refresh(){
    this.drawAt=0;this.engine.dirty=true;
  }
  displayTrace(visible){
    this.analysis=visible;
    if(this.path)this.path.visible=visible;
    if(this.rays)this.rays.visible=visible;
    if(this.returns)this.returns.visible=visible;
    this.nextSweep=this.range=null;
    this.refresh();
  }
  focus(){
    const e=this.engine;
    if(this.follow){this.unfocus();return;}
    if(!this.track||e.xr||e.dome)return;
    e.interrupt();e.clearMovement();
    this.follow={pose:e.pose(),distance:e.camera.position.distanceTo(e.control.target)};
    e.stage.classList.add('tracking');
    this.refresh();
  }
  unfocus(){
    const e=this.engine,old=this.follow;
    if(!old)return;
    this.follow=null;e.stage.classList.remove('tracking');
    e.control.target.fromArray(old.pose.target);
    e.camera.position.fromArray(old.pose.pos);
    frameLens(e.camera,e.lens);e.control.update();e.dirty=e.replan=true;
  }
  // Optical tracking from the visitor's own location. Never drive a headset.
  aim(dt){
    const e=this.engine,{camera,control}=e,{actor}=this.config;
    const delta=this.axis.copy(this.pose.p).divideScalar(e.contacts.scale).sub(camera.position);
    if(e.xr||delta.length()*e.contacts.scale<.28){this.unfocus();return;}
    // Frame the subject against the shorter side. Preserve the span of
    // the pair in portrait and take changes of orientation into account.
    const span=actor==='drone'?3.4:actor==='robot'?1.48:.8;
    const target=delta.length()*e.contacts.scale*Math.min(1,camera.aspect)/span;
    const zoom=clamp(target,e.lens?1:clamp(camera.aspect/.98,.36,1),6);
    const f=e.drive.reduced?1:1-Math.exp(-dt*7.5);
    const look=this.look.setFromRotationMatrix(this.matrix.lookAt(camera.position,delta.add(camera.position),camera.up));
    if(camera.quaternion.angleTo(look)<.00005&&Math.abs(zoom-camera.zoom)<.0002)return;
    camera.quaternion.slerp(look,f);
    control.target.set(0,0,-this.follow.distance).applyQuaternion(camera.quaternion).add(camera.position);
    camera.zoom+=(zoom-camera.zoom)*f;camera.updateProjectionMatrix();
    e.dirty=e.replan=true;
  }
  tick(dt,now,frame){
    const e=this.engine;
    if(!this.track||!e.drawn)return false;
    const s=this.config;
    const suspended=this.hidden||(!frame&&document.hidden)||!!e.dome||!!e.exhibits?.media.cards.point||!!e.exhibits?.media.placing;
    this.eye.copy(e.camera.position).multiplyScalar(e.contacts.scale);
    this.yielding=!!this.plan&&Math.hypot(this.eye.x-this.pose.p.x,this.eye.z-this.pose.p.z)<.58&&
      this.eye.y>this.pose.p.y&&this.eye.y-this.pose.p.y<2.1;
    const running=this.playing&&!suspended&&!this.yielding;
    if(running)this.elapsed=(this.elapsed+dt*(this.guideRate??s.rate))%this.track.duration;
    if(!frame&&!e.dirty&&!this.follow&&this.drawAt&&(!running||now<this.drawAt)&&this.suspended===suspended)return false;
    this.suspended=suspended;
    this.pose=this.track.sample(this.elapsed);
    if(this.follow)this.aim(dt);
    const previous=this.visible;
    this.bounds.center.copy(this.pose.p).divideScalar(e.contacts.scale);
    this.bounds.radius=(s.actor==='drone'?.73:.53)/e.contacts.scale;
    e.camera.updateMatrixWorld();
    this.frustum.setFromMatrix(this.matrix.multiplyMatrices(e.camera.projectionMatrix,e.camera.matrixWorldInverse));
    const inView=this.frustum.intersectsSphere(this.bounds);
    const near=this.eye.distanceTo(this.pose.p);
    // Opaque actors write depth before transparent Gaussian splats. A floor
    // occupancy test here would also hide flight above a table or a chair.
    this.visible=!suspended&&(inView||this.analysis||frame)&&near>.2;
    if(!this.visible&&!previous){this.drawAt=now+110;return false;}
    this.root.scale.setScalar(frame?1:1/e.contacts.scale);
    this.rig.animate(this.pose,this.elapsed);
    if(this.rays?.visible){
      if(this.plan)fan(this.rays,this.pose,this.plan);
      else sweep(this,now);
    }
    this.drawAt=now+1000/(e.mobile?24:30)-2;
    return !!previous||this.visible;
  }
  render(frame,cover,now){
    const e=this.engine,{renderer,camera,scene,canvas}=e;
    const textured=!!e.surface?.group?.visible;
    const moving=this.visible;
    const direct=moving&&(frame||!textured&&!e.photoStops?.mesh.visible);
    const hide=cover&&!(moving&&textured);
    const base=()=>renderer.render(scene,frame?e.xr.eye:camera);
    if(this.still&&(frame||this.still.target.width!==canvas.width||this.still.target.height!==canvas.height||!moving)){
      this.freeStill();
    }
    if(e.dirty)this.changed=now;
    if(this.still&&e.dirty)this.still.valid=false;
    if(hide)e.content.visible=false;
    try{
      if(!moving||direct){
        if(direct)scene.add(this.root);
        base();
        return;
      }
      const cache=!this.failed&&renderer.capabilities.isWebGL2&&this.playing&&!this.follow&&
        !e.motion&&now-this.changed>120&&canvas.width*canvas.height<=(e.mobile?1400000:3200000);
      if(cache){
        this.still||=new StillView(canvas.width,canvas.height);
        if(!this.still.valid&&!this.still.store(renderer,scene,camera)){
          this.failed=true;this.freeStill();
        }
      }
      if(cache&&this.still?.valid)renderer.render(this.still.scene,camera);
      else base();
      const clear=renderer.autoClear;
      try{renderer.autoClear=false;renderer.render(this.layer,camera);}
      finally{renderer.autoClear=clear;}
    }finally{
      if(direct)this.layer.add(this.root);
      if(hide)e.content.visible=true;
    }
  }
  freeStill(){this.still?.dispose();this.still=null;}
  removeObjects(){
    this.freeStill();
    releaseLine(this.path);releaseLine(this.rays);releaseLine(this.returns);
    this.returns=this.range=this.nextSweep=null;
    this.rig?.dispose();this.track=this.pose=this.path=this.rays=this.rig=null;
    this.visible=this.follow=false;
    delete this.engine.stage.dataset.simulation;
  }
  dispose(){
    this.removeObjects();this.root.parent?.remove(this.root);
  }
}
