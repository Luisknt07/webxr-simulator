import {cameraStations,track} from '../../scene-capture/SceneWalk.mjs';
import {ScanSimulation} from './ScanSimulation.js';
import {CloudMotion,response,roundCorners,pointRoute,slop,stepDistance} from './CloudMotion.mjs';
import {MotionResolution,developShader,developUniforms,syncDevelop} from './ScanDevelop.mjs';
import {PhotoStops,calibratedLens,frameLens} from './PhotoStops.js';
import {ScanEnvironment} from './ScanEnvironment.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {GaussianSurface} from './GaussianSurface.js';
import {CloudSurface,clipping} from './CloudSurface.js';
import {IndoorPlan} from './IndoorPlan.mjs';
import {CloudContacts,walkBody,flyBody,xrBody,xrFlyBody} from './CloudContacts.mjs';
import cloud from '../../project-model/shared/point-cloud.cjs';

const V=THREE.Vector3;
const vec=a=>new V().fromArray(a);
const clamp=(a,min,max)=>Math.max(min,Math.min(max,a));
const unit=(p,volume)=>p.every((x,i)=>x>=volume[i]&&x<=volume[i+3]);
const vertexShader=clipping+developShader+`
attribute vec3 tint;
uniform float diameter;
uniform float density;
uniform int palette;
uniform int axis;
uniform bool smoothPoints;
varying vec3 ink;
varying float depthSlope;
void main(){
  vec3 p=relativePosition(position);
  vec4 eye=modelViewMatrix*vec4(position,1.);
  gl_Position=excluded(p)?vec4(2.,2.,2.,1.):projectionMatrix*eye;
  float z=max(-eye.z,.0001);
  #ifdef POINT_DEPTH
    float range=min(.43*diameter,.025*z);
    gl_Position.z-=projectionMatrix[3][2]*range/(z+range);
  #endif
  float width=diameter*density/z;
  #if defined(POINT_DEPTH) || defined(POINT_MIX)
    width*=1.55;
  #endif
  gl_PointSize=clamp(width,1.35,smoothPoints?52.:15.);
  depthSlope=smoothPoints?abs(projectionMatrix[3][2])*gl_PointSize/(z*max(1.,density))*.20:0.;
  float h=axis==2?p.z:p.y;
  vec3 ramp=mix(vec3(.08,.26,.57),vec3(.14,.81,.73),smoothstep(.0,.48,h));
  ramp=mix(ramp,vec3(1.,.76,.32),smoothstep(.48,.96,h));
  ink=palette==0?develop(tint):palette==1?ramp:vec3(dot(tint,vec3(.2126,.7152,.0722)));
}`;
const fragmentShader=`
varying vec3 ink;
varying float depthSlope;
void main(){
  vec2 xy=gl_PointCoord*2.-1.;
  float r=dot(xy,xy);
  if(r>1.) discard;
  // Prefer the nearest sample center on overlapping footprints. No painted
  // rims or highlights: the scan already contains the photographed lighting.
  #ifdef SURFACE_DEPTH
    gl_FragDepthEXT=min(1.,gl_FragCoord.z+r*depthSlope);
  #endif
  #ifdef POINT_MIX
    float w=.012+(1.-r)*(1.-r);
    gl_FragColor=vec4(ink*ink*w,w);
  #else
    gl_FragColor=vec4(ink,1.);
  #endif
}`;

// When the camera settles, accumulate nearby samples in linear light. The
// depth prepass rejects surfaces behind the front layer (e.g. through walls).
// A moving camera and a headset only pay for the single-pass shader above.
class PointBlend {
  constructor(uniforms){
    this.buffer=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,
      minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,stencilBuffer:false});
    const base={uniforms,vertexShader,fragmentShader};
    this.depth=new THREE.ShaderMaterial({...base,defines:{POINT_DEPTH:1},colorWrite:false});
    this.color=new THREE.ShaderMaterial({...base,defines:{POINT_MIX:1},depthWrite:false,
      transparent:true,blending:THREE.CustomBlending,blendSrc:THREE.OneFactor,blendDst:THREE.OneFactor});
    this.screen=new THREE.Scene();
    this.plane=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,2),new THREE.ShaderMaterial({
      uniforms:{samples:{value:this.buffer.texture}},depthTest:false,depthWrite:false,
      vertexShader:`varying vec2 st;
        void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}`,
      fragmentShader:`uniform sampler2D samples;
        varying vec2 st;
        void main(){
          vec4 c=texture2D(samples,st);
          if(c.a<.0001)discard;
          gl_FragColor=vec4(sqrt(c.rgb/c.a),1.);
        }`
    }));
    this.plane.frustumCulled=false;this.screen.add(this.plane);
  }
  render({renderer,canvas,scene,camera}){
    this.buffer.setSize(canvas.width,canvas.height);
    const target=renderer.getRenderTarget(),clear=renderer.autoClear,material=scene.overrideMaterial;
    try{
      renderer.setRenderTarget(this.buffer);
      scene.overrideMaterial=this.depth;
      renderer.render(scene,camera);
      renderer.autoClear=false;
      scene.overrideMaterial=this.color;
      renderer.render(scene,camera);
    }finally{
      scene.overrideMaterial=material;renderer.autoClear=clear;renderer.setRenderTarget(target);
    }
    renderer.render(this.screen,camera);
  }
  dispose(){
    this.buffer.dispose();this.depth.dispose();this.color.dispose();
    this.plane.geometry.dispose();this.plane.material.dispose();
  }
}

// Coordinates are centered in double precision in the worker. Each tile is
// in the same frame so navigation, clipping and camera bookmarks agree.
export class Photogrammetry {
  constructor(stage,settings,source,events){
    this.settings=settings;this.events=events;this.stage=stage;
    this.mobile=matchMedia('(pointer:coarse)').matches||innerWidth<760;
    this.limit=cloud.budget(settings.detail,this.mobile);
    this.tiles=new Map();this.drawn=0;this.resident=0;
    const canvas=this.canvas=document.createElement('canvas');
    const options={antialias:!!events.surfaceURL&&!this.mobile,alpha:true,powerPreference:'high-performance'};
    const context=canvas.getContext('webgl2',options);
    const renderer=this.renderer=new THREE.WebGLRenderer({...options,canvas,context});
    this.canBlend=settings.detail!=='light'&&!!context?.getExtension('EXT_color_buffer_float');
    stage.appendChild(canvas);
    this.onContextLost=()=>{this.contextLost=true;this.recording?.pause('contexto');};
    this.onContextRestored=()=>{this.contextLost=false;this.dirty=this.replan=true;};
    canvas.addEventListener('webglcontextlost',this.onContextLost);
    canvas.addEventListener('webglcontextrestored',this.onContextRestored);
    canvas.tabIndex=0;canvas.setAttribute('aria-label','Captura 3D. Arrastra para girar y haz doble clic para acercarte.');
    this.scene=new THREE.Scene();
    this.resolution=new MotionResolution();this.develop=developUniforms();
    if(events.photoURL&&(events.edit||settings.views.some(v=>v.photo)))this.photoStops=new PhotoStops(this);
    this.content=new THREE.Group();this.scene.add(this.content);
    this.world=new THREE.Group();this.content.add(this.world);
    this.points=new THREE.Group();this.world.add(this.points);
    this.surfaceURL=events.surfaceURL;
    if(this.surfaceURL)this.environment=new ScanEnvironment(this);
    this.contacts=new CloudContacts();this.outlines=[];
    this.baseLimit=this.limit;
    this.camera=new THREE.PerspectiveCamera(52,1,.00025,50);
    this.camera.position.set(.74,.71,.93);
    const control=this.control=new OrbitControls(this.camera,canvas);
    control.enableKeys=false;control.screenSpacePanning=true;
    control.minDistance=.001;control.maxDistance=10;control.zoomSpeed=1.4;
    control.addEventListener('change',()=>{this.dirty=true;this.replan=true;this.lastMove=performance.now();});
    this.drive=new CloudMotion(matchMedia('(prefers-reduced-motion: reduce)').matches);
    control.rotateSpeed=.61;control.zoomSpeed=1.06;this.bindWalk();
    this.uniforms={...this.develop,exportFrustum:{value:new THREE.Vector2()},smoothPoints:{value:true},extent:{value:new V(1,1,1)},diameter:{value:1},density:{value:1},palette:{value:0},axis:{value:2},
      hasObjectMask:{value:false},objectMask:{value:null},maskSpace:{value:new THREE.Matrix4()},
      boxHalf:{value:new V()},boxCenter:{value:new V()},boxAngle:{value:new THREE.Vector2()},
      low:{value:new V()},high:{value:new V(1,1,1)},count:{value:0},cuts:{value:Array.from({length:16},()=>new V())}};
    const depth=renderer.capabilities.isWebGL2||!!renderer.getContext().getExtension('EXT_frag_depth');
    this.material=new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms:this.uniforms,
      defines:depth?{SURFACE_DEPTH:1}:{},extensions:{fragDepth:depth}});
    this.keys=new Set();
    this.simulation=new ScanSimulation(this);
    this.resize=new ResizeObserver(()=>this.size());this.resize.observe(stage);
    this.size();this.update();
    this.tick=this.tick.bind(this);
    this.raf=requestAnimationFrame(this.tick);
    this.startReader(source);
  }
  startReader(source,retry=false){
    const url=new URL('point-cloud-worker.js?v=6',document.baseURI);
    if(retry)url.searchParams.set('retry','1');
    const reader=this.worker=new Worker(url.href);
    reader.onmessage=({data})=>{
      if(this.worker!==reader)return;
      try{this.receive(data);}catch(e){this.events.error(e.message);}
    };
    reader.onerror=e=>{
      if(this.closed||this.worker!==reader)return;
      reader.terminate();this.worker=null;
      // Only retry a failed script fetch, never restart a partially loaded scan.
      if(!retry&&!this.meta&&!e.message){
        e.preventDefault();
        this.readerRetry=setTimeout(()=>{
          if(!this.closed)this.startReader(source,true);
        },450);
      }else this.events.error(e.message||'No arrancó el lector de nubes. Cierra la vista y comprueba la conexión.');
    };
    // Subsampling a learned field like an ordinary cloud leaves visible holes.
    // Keep complete room-sized models even on touch screens, with a hard cap.
    const splatLimit=this.settings.detail==='light'?280000:this.mobile?800000:1600000;
    reader.postMessage({type:'open',...source,limit:this.limit,splatLimit});
  }
  size(){
    const w=this.stage.clientWidth,h=this.stage.clientHeight;
    if(!w||!h||this.xr)return;
    this.camera.aspect=w/h;
    this.applyLens();
    this.resolution.reset();
    const cap=this.settings.detail==='light'?1300000:this.mobile?2300000:5600000;
    this.baseRatio=Math.min(this.mobile?1.25:1.6,devicePixelRatio||1,Math.sqrt(cap/(w*h)));
    this.renderer.setPixelRatio(this.baseRatio);
    this.stage.dataset.resolution='100';
    this.renderer.setSize(w,h,false);
    this.dirty=this.replan=true;
  }
  updateGrade(original=false){
    syncDevelop(this.develop,this.settings,this.meta?.span*this.settings.units,original);
    this.dirty=true;
  }
  update(){
    this.updateGrade();
    const s=this.settings,u=this.uniforms;
    this.world.rotation.x=s.up==='z'?-Math.PI/2:0;
    u.palette.value=['rgb','height','gray'].indexOf(s.style);
    u.axis.value=s.up==='z'?2:1;
    u.low.value.fromArray(s.clip);u.high.value.fromArray(s.clip,3);
    u.count.value=s.cuts.length;
    s.cuts.forEach((v,i)=>{u.cuts.value[i*2].fromArray(v);u.cuts.value[i*2+1].fromArray(v,3);});
    const useTexture=s.finish==='auto'&&s.style==='rgb'&&!!this.surfaceURL;
    if(useTexture&&!this.surface&&(this.meta||cloud.example(s.asset)))
      this.surface=new CloudSurface(this,this.surfaceURL);
    if(this.meta&&useTexture)this.surface.load();
    const textured=useTexture&&!!this.surface?.ready;
    if(this.surface?.ready)this.surface.group.visible=textured;
    this.environment?.sync(textured);
    const splat=!textured&&s.finish==='auto'&&s.style==='rgb'&&!!this.gaussians;
    if(this.gaussians)this.gaussians.mesh.visible=splat;
    this.points.visible=!textured&&!splat;u.smoothPoints.value=s.finish!=='points';
    if((textured||splat)&&this.blend){this.blend.dispose();this.blend=null;}
    this.events.appearance(textured?'surface':splat?'gaussian':s.finish==='points'?'points':'smooth');
    if(this.meta){
      this.contacts.configure(this.meta,s);
      const signature=JSON.stringify([s.indoor,s.up,s.units,s.collisions,s.barriers,s.clip,s.cuts]);
      if(this.planSignature!==signature){
        this.planSignature=signature;
        this.updatePlan();
      }
      this.simulation.configure();
      if(this.events.edit)this.previewBarriers();
    }
    this.dirty=this.replan=true;
  }
  updateObjectMask(mask){
    const u=this.uniforms;
    u.hasObjectMask.value=!!mask?.enabled;
    if(!mask?.enabled)return;
    const side=cloud.maskSide;
    if(!u.objectMask.value){
      const pixels=new Uint8Array(side**3*4);
      const tex=new THREE.DataTexture(pixels,side,side*side,THREE.RGBAFormat,THREE.UnsignedByteType);
      tex.minFilter=tex.magFilter=THREE.NearestFilter;
      tex.generateMipmaps=false;
      u.objectMask.value=tex;
    }
    if(this.maskKey!==mask.bits){
      const cells=cloud.maskCells(mask),map=u.objectMask.value;
      for(let i=0;i<cells.length;i++)map.image.data[i*4]=cells[i];
      map.needsUpdate=true;this.maskKey=mask.bits;
    }
    const [w,h,d]=mask.size;
    const [x,y,z]=mask.center;
    const local=new THREE.Matrix4().makeRotationY(-mask.yaw*Math.PI/180)
      .multiply(new THREE.Matrix4().makeTranslation(-x,-y,-z));
    u.maskSpace.value.makeScale(1/w,1/h,1/d).multiply(local);
  }
  inspectVolume(item,isolate=false){
    if(!this.events.edit)return;
    let helper=this.selectionBox;
    if(item&&!helper){
      helper=this.selectionBox=new THREE.Box3Helper(new THREE.Box3(),0x6bf5d6);
      helper.material.depthTest=false;helper.material.depthWrite=false;helper.material.transparent=true;
      helper.renderOrder=9999;this.world.add(helper);
    }
    this.selection=item;
    this.updateObjectMask(isolate&&item?.mask);
    this.onlySelection=isolate&&item?cloud.volumeFilter(item):null;
    const {boxHalf,boxCenter,boxAngle}=this.uniforms;
    boxHalf.value.setScalar(0);
    if(helper)helper.visible=!!item?.visible;
    if(item){
      const angle=item.yaw*Math.PI/180;
      helper.box.setFromCenterAndSize(vec(item.center),vec(item.size));
      helper.rotation.y=angle;
      if(isolate){
        boxCenter.value.fromArray(item.center);
        boxAngle.value.set(Math.cos(angle),Math.sin(angle));
        boxHalf.value.fromArray(item.size).multiplyScalar(.5);
      }
    }
    this.dirty=true;
  }
  focusVolume(item){
    const target=vec(item.center).applyQuaternion(this.world.quaternion);
    const distance=Math.hypot(...item.size)*1.35/Math.min(1,this.camera.aspect);
    const pos=new V(.46,.32,1).normalize().multiplyScalar(distance).add(target);
    this.fly({pos:pos.toArray(),target:target.toArray()});
  }
  previewBarriers(){
    const boxes=this.contacts.boxes;
    while(this.outlines.length>boxes.length){
      const helper=this.outlines.pop();
      this.content.remove(helper);helper.geometry.dispose();helper.material.dispose();
    }
    boxes.forEach((b,i)=>{
      const helper=this.outlines[i]||new THREE.Box3Helper(new THREE.Box3(),0xffb34f);
      helper.box.min.fromArray(b);helper.box.max.fromArray(b,3);
      if(!this.outlines[i]){this.outlines.push(helper);this.content.add(helper);}
      helper.visible=this.settings.collisions;
    });
  }
  receive(data){
    if(this.closed)return;
    if(data.type==='error'){
      if(!this.meta)this.surface?.dispose();
      return this.events.error(data.message);
    }
    if(data.type==='sorted'){
      this.gaussians?.sorted(data.order,data.other);
      this.stage.dataset.gaussians=String(data.order.length);
      return;
    }
    if(data.type==='progress')return this.events.progress(data.value);
    if(data.type==='meta'){
      this.meta=data;
      this.uniforms.extent.value.fromArray(data.extent);
      this.update();
      this.events.meta(data);
      this.reset(false);
      return;
    }
    // Consume a completed block on the next frame. The camera's 75 ms
    // debounce should not be charged once per block in a stationary visit.
    this.pending=null;
    this.lastPlan=0;
    if(data.type==='hierarchy'){
      if(data.key)this.tiles.delete(data.key);
      for(const node of data.entries){
        const [depth,...xyz]=node.id.split('-').map(Number);
        if(xyz.length!==3||depth<0||depth>30||xyz.some(x=>x<0||x>=2**depth))throw Error('Nodo COPC inválido.');
        const {cube,center,span}=this.meta;
        const side=(cube[3]-cube[0])/2**depth;
        const p=xyz.map((x,i)=>(cube[i]+side*(x+.5)-center[i])/span);
        const bounds=new THREE.Box3().setFromCenterAndSize(vec(p),new V().setScalar(side/span));
        const box=this.uniforms.extent.value.clone().multiplyScalar(.500001);
        bounds.intersect(new THREE.Box3(box.clone().negate(),box));
        if(!bounds.isEmpty())this.tiles.set(node.id,{...node,depth,bounds});
      }
    }else if(data.type==='points'){
      const {position,color,id}=data;
      if(id==='file')this.tiles.set(id,{id,count:position.length/3,depth:0});
      const entry=this.tiles.get(id);
      if(!entry||entry.mesh)return;
      const geometry=new THREE.BufferGeometry();
      geometry.setAttribute('position',new THREE.BufferAttribute(position,3));
      geometry.setAttribute('tint',new THREE.BufferAttribute(color,3,true));
      const mesh=new THREE.Points(geometry,this.material);
      mesh.visible=false; // The tile planner supplies the finite draw range.
      entry.samples=position.length/3;this.resident+=entry.samples;
      this.points.add(mesh);entry.mesh=mesh;entry.last=performance.now();
      this.contacts.attach(id,data.splat?.contacts||position);
      if(id==='file'&&this.viewRoute){
        // Metadata arrives before the field needed to estimate scene depth.
        this.viewRoute=this.recordedPath(this.settings.views);
        this.applyLens();
      }
      if(data.splat){
        // SOG is spatially ordered. Taking the first N centers loses whole
        // rooms in point inspection mode and during mobile picking.
        entry.splat=true;
        if(!this.settings.views.length&&data.splat.contacts.length>=12){
          this.overview=this.frameCapture(data.splat.contacts);
          this.reset(false);
        }
        const {atlas}=data.splat,cap=this.renderer.capabilities;
        if(cap.isWebGL2&&cap.maxTextureSize>=Math.max(1536,atlas.length/6144)){
          this.gaussians=new GaussianSurface(this,atlas,entry.samples,data.splat.palette);
          this.update();
        }else this.events.surfaceError('La vista 3DGS requiere WebGL 2 y una textura compatible.');
      }
      if(this.settings.indoor){
        if(!this.plan||id==='file')this.updatePlan();else this.refinePlan();
      }
      if(id==='file'&&!this.gaussians){this.worker.terminate();this.worker=null;}
    }
    this.dirty=this.replan=true;
  }
  planTiles(now){
    this.replan=false;this.lastPlan=now;
    const {camera,world}=this;
    camera.updateMatrixWorld();world.updateMatrix();
    // Plan in normalized capture space even when the XR stage uses metres.
    const matrix=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(world.matrix);
    const frustum=new THREE.Frustum().setFromMatrix(matrix);
    const focus=this.control.target.clone().applyQuaternion(world.quaternion.clone().inverse());
    const clip=this.settings.clip,extent=this.uniforms.extent.value;
    const low=vec(clip).addScalar(-.5).multiply(extent),high=vec(clip.slice(3)).addScalar(-.5).multiply(extent);
    const volume=new THREE.Box3(low,high).expandByScalar(.00001);
    const visible=[];
    for(const tile of this.tiles.values()){
      if(tile.mesh)tile.mesh.visible=false;
      if(tile.bounds&&tile.depth>0&&(!tile.bounds.intersectsBox(volume)||!frustum.intersectsBox(tile.bounds)))continue;
      tile.score=tile.depth+(tile.bounds?Math.min(.99,tile.bounds.distanceToPoint(focus)):0);
      visible.push(tile);
    }
    visible.sort((a,b)=>a.score-b.score);
    let remaining=this.limit,request=null,loaded=0;
    for(const tile of visible){
      if(tile.page){if(remaining&&!request)request=tile;continue;}
      if(!remaining)break;
      const selected=Math.min(tile.samples||tile.count,remaining);
      if(!tile.mesh){request||=tile;}
      else{
        tile.mesh.visible=true;
        const geometry=tile.mesh.geometry;
        if(tile.splat&&geometry.drawRange.count!==selected){
          let index=null;
          if(selected<tile.samples){
            const samples=new Uint32Array(selected);
            for(let j=0;j<selected;j++)samples[j]=Math.floor(j*tile.samples/selected);
            index=new THREE.BufferAttribute(samples,1);
          }
          geometry.setIndex(index);
        }
        geometry.setDrawRange(0,selected);
        tile.last=now;loaded+=selected;
      }
      remaining-=selected;
    }
    if(!this.pending&&request&&this.worker){
      this.pending=request.id;this.worker.postMessage({id:request.id});
    }
    if(this.resident>this.limit*1.45){
      const stale=Array.from(this.tiles.values()).filter(t=>t.mesh&&!t.mesh.visible).sort((a,b)=>a.last-b.last);
      for(const t of stale){
        if(this.resident<=this.limit*1.2)break;
        this.resident-=t.samples;this.points.remove(t.mesh);t.mesh.geometry.dispose();t.mesh=null;
        this.contacts.detach(t.id);
      }
    }
    if(this.contacts.prune(camera.position))this.refinePlan();
    this.drawn=loaded;
    const scale=Math.sqrt(Math.max(.001,extent.x*extent.y+extent.y*extent.z+extent.z*extent.x));
    this.spacing=clamp(1.86*scale/Math.sqrt(Math.max(1,loaded)),.0002,.025);
    this.events.status(this.gaussians?.mesh.visible?this.resident:loaded,!!this.pending);
    this.dirty=true;
  }
  updatePlan(){
    const {meta,settings,contacts}=this;
    clearTimeout(this.planTimer);this.planTimer=null;
    this.plan=null;
    if(settings.indoor&&meta&&contacts.tiles.size){
      this.plan=new IndoorPlan(meta,contacts,settings,this.xr?xrBody.radius:walkBody.radius);
      if(this.onFoot&&!this.xr)this.stand();
    }
    this.dirty=true;
    this.simulation.configure();
    this.events.plan?.(this.plan);
  }
  refinePlan(){
    if(!this.settings.indoor||this.planTimer)return;
    this.planTimer=setTimeout(()=>{this.planTimer=null;if(!this.closed)this.updatePlan();},400);
  }
  // The reference floor is fixed per level. Never move across an unsupported
  // area to find a new one, even if the floor on another storey is visible.
  stand(){
    const plan=this.plan,p=this.camera.position;
    if(!plan)return false;
    const spot=plan.snap(p.x,p.z,.48);
    if(!spot)return false;
    this.control.target.add(vec([spot.x-p.x,spot.y-p.y,spot.z-p.z]));
    p.copy(spot);this.control.update();this.dirty=this.replan=true;
    return true;
  }
  navigate(dest,finish){
    const plan=this.plan;
    const end=plan?.snap(dest.pos[0],dest.pos[2],.36);
    const route=end&&plan.route(this.camera.position,end);
    if(!route)return false;
    const target=vec(dest.target).sub(vec(dest.pos));
    if(this.xr){
      this.xr.jump({pos:[end.x,end.y,end.z],target:target.add(end).toArray()});
      finish?.();return true;
    }
    this.walkRoute(route,target,finish);
    if(this.motion)this.motion.destination=dest;
    return true;
  }
  walkRoute(route,aim,finish){
    const {camera,control,plan}=this;
    const {points,times,length}=roundCorners(route,plan);
    this.clearMovement();
    const yaw=d=>Math.atan2(d.x,-d.z);
    const turn=(a,b,t)=>a+t*Math.atan2(Math.sin(b-a),Math.cos(b-a));
    const start=camera.getWorldDirection(new V());
    const direction=aim||new V().subVectors(points.at(-1),points.at(-2));
    const begin=yaw(start),end=direction.lengthSq()>1e-9?yaw(direction):begin;
    const pitch=Math.asin(clamp(start.y,-1,1)),tilt=aim?Math.asin(clamp(aim.clone().normalize().y,-1,1)):0;
    const look=aim?.length()||Math.max(.05,control.target.distanceTo(camera.position));
    const began=performance.now(),seconds=.84+length/(this.settings.indoor.speed*this.drive.speed);
    const sample=(d,out)=>{
      let i=1;
      while(i<times.length-1&&times[i]<d)i++;
      return out.copy(points[i-1]).lerp(points[i],clamp((d-times[i-1])/Math.max(1e-9,times[i]-times[i-1]),0,1));
    };
    const a=new V(),b=new V(),heading=new V();
    const smooth=t=>t*t*(3-2*t);
    this.motion=now=>{
      const t=clamp((now-began)*.001/seconds,0,1);
      const ramp=Math.min(.7/seconds,.26);
      const ease=u=>u<ramp?u*u/(2*ramp):u-ramp/2;
      const d=length*(t<.5?ease(t)/(1-ramp):1-ease(1-t)/(1-ramp));
      sample(d,b);
      if(this.plan!==plan&&!this.plan?.clear(camera.position,b)){
        this.interrupt();this.events.blocked();return;
      }
      camera.position.copy(b);
      const ahead=sample(d+.82,b).sub(sample(d-.28,a));
      let angle=turn(begin,end,smooth(t));
      if(length>1.3){
        angle=turn(begin,yaw(ahead),smooth(Math.min(1,t*seconds/.83)));
        angle=turn(end,angle,smooth(Math.min(1,(1-t)*seconds/1.05)));
      }
      const v=pitch+(tilt-pitch)*smooth(t);
      heading.set(Math.sin(angle)*Math.cos(v),Math.sin(v),-Math.cos(angle)*Math.cos(v));
      control.target.copy(camera.position).addScaledVector(heading,look);
      control.update();this.dirty=this.replan=true;
      if(t===1){this.motion=null;finish?.();}
    };
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)this.motion(began+(seconds+1)*1000);
  }
  applyLens(){
    if(!this.viewRoute){frameLens(this.camera,this.lens);return;}
    // Keep framing separate from the physical lens saved by pose().
    const {camera}=this;
    camera.fov=360/Math.PI*Math.atan(1/this.viewRoute.framing(camera.aspect));
    camera.zoom=1;
    camera.updateProjectionMatrix();
  }
  lensAt(a,b,t,route){
    this.viewRoute=route;
    if(!a&&!b&&!this.lens)return;
    if(a&&b&&t<1)this.lens=a.map((x,i)=>x+(b[i]-x)*t);
    else this.lens=b;
    this.applyLens();
    this.dirty=true;
  }
  pose(){
    return {...(this.lens?{lens:this.lens.slice(0,2)}:{}),pos:this.camera.position.toArray(),target:this.control.target.toArray()};
  }
  frameCapture(xyz){
    // Choose a useful first orbit for imports with distant low-density outliers.
    // Leave the precise frame untouched for coordinates, bookmarks and cuts.
    const axes=[[],[],[]],step=3*Math.ceil(xyz.length/24576);
    for(let i=0;i<xyz.length;i+=step)for(let j=0;j<3;j++)axes[j].push(xyz[i+j]);
    const mid=new V();
    let size=0;
    axes.forEach((axis,i)=>{
      axis.sort((a,b)=>a-b);
      const end=axis.length-1,lo=axis[Math.floor(end*.01)],hi=axis[Math.ceil(end*.99)];
      mid.setComponent(i,(lo+hi)/2);size=Math.max(size,hi-lo);
    });
    mid.applyQuaternion(this.world.quaternion);
    return {target:mid.toArray(),pos:new V(.77,.63,.98).multiplyScalar(size||1).add(mid).toArray()};
  }
  reset(smooth=true){
    this.fly(this.settings.views[0]||this.overview||{pos:[.77,.63,.98],target:[0,0,0]},smooth);
  }
  recordedPath(views){
    const positions=this.tiles.get('file')?.mesh?.geometry.attributes.position.array;
    const key=JSON.stringify(views.map(v=>[v.pos,v.target,v.photo?.up,v.lens,v.cameraPath]));
    if(this.pathCache?.key!==key||this.pathCache.positions!==positions){
      this.pathCache={positions,key,route:track(cameraStations(views,positions))};
    }
    return this.pathCache.route;
  }
  // Stay inside the registered camera path. Studio's orbit and free flight
  // remain independent, as do panoramic depth transitions and tracked XR.
  recordedRide(views,from,to,finish){
    const route=this.recordedPath(views),a=route.times[from],b=route.times[to];
    const duration=Math.abs(b-a),continuous=!!finish;
    if(!continuous&&(duration>3600||[...route.breaks].some(i=>Math.min(from,to)<i&&i<=Math.max(from,to))))return false;
    const {camera,control}=this;
    const waitUntil=performance.now()+(this.photoStops?.mesh.visible?155:0);
    const radii=views.map(v=>vec(v.target).distanceTo(vec(v.pos)));
    let elapsed=0,last=waitUntil,index;
    this.motion=now=>{
      if(now<waitUntil)return;
      elapsed+=clamp(now-last,0,56);last=now;
      const u=Math.min(1,elapsed/(continuous?duration:Math.max(420,duration*1.14)));
      const f=continuous?u:u*u*(3-2*u);
      const t=u===1?to:route.atTime(a+(b-a)*f);
      const {offset,basis}=route.sample(t);
      const i=Math.round(t);
      if(index!==i){
        index=i;
        this.lensAt(null,calibratedLens(views[i]),1,route);
      }
      camera.position.fromArray(offset);
      const left=Math.floor(t),radius=radii[left]+(radii[Math.ceil(t)]-radii[left])*(t-left);
      control.target.set(-basis[0][2],-basis[1][2],-basis[2][2]).multiplyScalar(radius).add(camera.position);
      control.update();
      if(u===1){this.motion=null;finish?.();}
    };
    return true;
  }
  fly(dest,smooth=true){
    this.motion=null;this.clearMovement();
    if(this.xr){this.xr.jump(dest);return;}
    const endLens=calibratedLens(dest);
    const views=this.settings.views;
    const stop=dest.lens?views.indexOf(dest):-1;
    const guided=stop>=0&&views.length>1&&views.every(v=>v.lens&&!v.photo?.sphere);
    if(!smooth||matchMedia('(prefers-reduced-motion: reduce)').matches){
      this.lensAt(null,endLens,1,guided?this.recordedPath(views):null);
      this.camera.position.fromArray(dest.pos);this.control.target.fromArray(dest.target);
      this.control.update();this.dirty=this.replan=true;return;
    }
    if(guided){
      const heading=this.camera.getWorldDirection(new V());
      const start=views.findIndex(v=>this.camera.position.distanceToSquared(vec(v.pos))<1e-10&&
        heading.dot(vec(v.target).sub(vec(v.pos)).normalize())>.99999);
      if(start>=0&&start!==stop&&this.recordedRide(views,start,stop))return;
      // An off-route eye, a cut, or a far-away stop has no verified corridor.
      this.fly(dest,false);return;
    }
    // Travel between calibrated camera centres. An orbit would put the viewer
    // behind walls when the target changes between consecutive photographs.
    if(dest.lens||dest.photo?.sphere){
      const {camera,control,photoStops}=this,began=performance.now();
      let start=began+(photoStops?.mesh.visible?155:0);
      const a=camera.position.clone(),b=vec(dest.pos),target=vec(dest.target);
      const q=camera.quaternion.clone(),r=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(b,target,camera.up));
      const near=a.distanceTo(control.target),far=b.distanceTo(target),lens=this.lens;
      const duration=740+440*(1-Math.abs(q.dot(r)));
      this.motion=now=>{
        if(passage&&passage===photoStops.passage&&!photoStops.uniforms.arrival.value){
          if(now-began<900){start=Math.max(now,start);return;}
          photoStops.endPassage();start=now+155;
        }
        const t=clamp((now-start)/duration,0,1),f=t*t*(3-2*t);
        if(passage)passage.progress=f;
        this.lensAt(lens,endLens,f);
        camera.position.copy(a).lerp(b,f);
        camera.quaternion.copy(q).slerp(r,f);
        control.target.set(0,0,-1).applyQuaternion(camera.quaternion).multiplyScalar(near+(far-near)*f).add(camera.position);
        control.update();
        if(t===1)this.motion=null;
      };
      const passage=photoStops?.beginPassage(dest,this.motion);
      return;
    }
    // Interpolate around the subject instead of cutting through its centre.
    const start=performance.now()+(this.photoStops?.mesh.visible?155:0);
    const a=this.control.target.clone(),b=vec(dest.target);
    const from=new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(a));
    const to=new THREE.Spherical().setFromVector3(vec(dest.pos).sub(b));
    const turn=Math.atan2(Math.sin(to.theta-from.theta),Math.cos(to.theta-from.theta));
    const duration=950+Math.abs(turn)*460,lens=this.lens;
    this.motion=now=>{
      const t=clamp((now-start)/duration,0,1),f=t*t*(3-2*t);
      this.lensAt(lens,endLens,f);
      const r=from.radius*(1-f)+to.radius*f+Math.sin(f*Math.PI)*Math.min(from.radius,to.radius)*.08;
      this.control.target.copy(a).lerp(b,f);
      this.camera.position.setFromSphericalCoords(r,from.phi+(to.phi-from.phi)*f,from.theta+turn*f).add(this.control.target);
      this.control.update();
      if(t===1)this.motion=null;
    };
  }
  sweep(views,finish){
    if(this.xr||views.length<2)return;
    this.fly(views[0],false);
    if(views.every(v=>v.lens&&!v.photo?.sphere)){
      this.recordedRide(views,0,views.length-1,finish);
      return;
    }
    const path=field=>new THREE.CatmullRomCurve3(views.map(v=>vec(v[field])),false,'centripetal');
    const eye=path('pos'),aim=path('target'),focus=new V();
    // Pace the move by distance and change of heading, even if the
    // photographer lingered in one room and then took larger steps.
    const lenses=views.map(calibratedLens),calibrated=lenses.some(Boolean);
    const samples=(views.length-1)*12,pace=[0];
    if(calibrated){
      let prior=eye.getPoint(0),heading=aim.getPoint(0).sub(prior).normalize();
      for(let i=1;i<=samples;i++){
        const point=eye.getPoint(i/samples),next=aim.getPoint(i/samples).sub(point).normalize();
        pace.push(pace[i-1]+Math.max(.00001,point.distanceTo(prior)+.06*heading.angleTo(next)));
        prior=point;heading=next;
      }
    }
    const start=performance.now()+(this.photoStops?.mesh.visible?155:0),duration=(views.length-1)*4050;
    this.motion=now=>{
      const t=clamp((now-start)/duration,0,1);
      let f=t*t*(3-2*t);
      if(calibrated){
        const elapsed=f*pace[samples];
        let i=1;
        while(i<samples&&pace[i]<elapsed)i++;
        f=(i-1+(elapsed-pace[i-1])/(pace[i]-pace[i-1]))/samples;
        const index=f*(views.length-1),a=Math.min(views.length-2,Math.floor(index));
        this.lensAt(lenses[a],lenses[a+1],index-a);
      }
      eye.getPoint(f,this.camera.position);
      aim.getPoint(f,focus);
      if(this.camera.position.distanceToSquared(focus)>1e-9)this.control.target.copy(focus);
      this.control.update();
      if(t===1){this.motion=null;finish();}
    };
  }
  follow(dest,dt){
    if(this.xr)return;
    this.clearMovement();this.motion=null;
    const end=vec(dest.pos),target=vec(dest.target);
    if(this.camera.position.distanceToSquared(end)+this.control.target.distanceToSquared(target)<1e-12)return;
    const blend=1-Math.exp(-12*dt);
    if(this.settings.indoor&&!this.flying){
      const spot=this.plan?.snap(end.x,end.z);
      if(!spot)return;
      target.sub(end).add(spot);end.copy(spot);
      if(!this.plan.clear(this.camera.position,end)){
        this.camera.position.copy(end);this.control.target.copy(target);
      }
    }
    this.camera.position.lerp(end,blend);this.control.target.lerp(target,blend);
    this.control.update();this.dirty=this.replan=true;
  }
  interrupt(){
    this.simulation.unfocus();this.motion=null;this.events.interrupt();
  }
  // Repaint the map when switching to the tracked body in a headset.
  bodySize(immersive){
    const radius=immersive?xrBody.radius:walkBody.radius;
    if(!this.plan||this.plan.clearance===radius)return;
    this.plan.setClearance(radius);
    this.events.plan?.(this.plan);
  }
  pointAt(x,y){
    if(!this.walking||this.xr||this.dome||!this.drawn||this.exporting||this.drive.transfer==='off')return;
    if(this.onFoot&&this.settings.indoor&&!this.plan)return;
    const box=this.canvas.getBoundingClientRect(),p=this.camera.position;
    this.camera.updateMatrixWorld();
    const ray=new V((x-box.left)*2/box.width-1,1-(y-box.top)*2/box.height,.5)
      .unproject(this.camera).sub(p).normalize();
    const route=pointRoute(p,ray,this.contacts,this.plan,this.flying,this.body,
      this.drive.range,this.settings.indoor?.eye||1.6);
    if(route)route.ray=ray;
    return route;
  }
  get transferring(){return !!this.motion?.manual;}
  transfer(route){
    if(!route||!this.walking||this.xr||this.dome||this.exporting)return;
    this.interrupt();this.clearMovement();
    const {camera,control,contacts,drive,flying}=this;
    const {points,times,length,ray}=route,plan=this.onFoot&&this.plan;
    const p=camera.position,forward=camera.getWorldDirection(new V());
    const distance=control.target.distanceTo(p);
    const yaw=d=>Math.atan2(d.x,-d.z),pitch=d=>Math.asin(clamp(d.y,-1,1));
    const a=yaw(forward),b=pitch(forward),turn=yaw(ray)-a;
    const pan=clamp(Math.atan2(Math.sin(turn),Math.cos(turn)),-.52,.52);
    const tilt=flying?clamp(pitch(ray)-b,-.36,.36):0;
    const began=performance.now(),duration=(285+Math.min(1120,185*length))/drive.speed;
    const next=new V(),direction=new V();
    let i=1;
    const advance=now=>{
      const t=clamp((now-began)/duration,0,1),d=stepDistance(t)*length;
      while(i<points.length-1&&times[i]<d)i++;
      next.copy(points[i-1]).lerp(points[i],clamp((d-times[i-1])/Math.max(1e-9,times[i]-times[i-1]),0,1));
      // Tiles may arrive during a transfer. Recheck new geometry before
      // advancing, including the case of a single reduced-motion frame.
      if(plan?this.plan!==plan&&!this.plan?.clear(p,next):
          contacts.reach(p,next.clone().sub(p),this.body)<1){
        this.interrupt();this.events.blocked();return;
      }
      const blend=t*t*(3-2*t),h=a+pan*blend,v=clamp(b+tilt*blend,-1.54,1.54);
      direction.set(Math.sin(h)*Math.cos(v),Math.sin(v),-Math.cos(h)*Math.cos(v));
      p.copy(next);control.target.copy(p).addScaledVector(direction,distance);
      control.update();this.dirty=this.replan=true;
      if(t===1)this.motion=null;
    };
    advance.manual=true;
    this.motion=advance;
    if(drive.reduced||drive.transfer==='instant')advance(began+duration+1);
  }
  surfaceAt(x,y){
    if(this.xr||!this.meta)return;
    const group=this.surface?.group;
    if(group?.visible){
      const rect=this.canvas.getBoundingClientRect(),ray=new THREE.Raycaster();
      ray.setFromCamera({x:2*(x-rect.left)/rect.width-1,y:1-2*(y-rect.top)/rect.height},this.camera);
      const {clip,cuts}=this.settings;
      const match=ray.intersectObjects(group.children).find(hit=>{
        const p=this.world.worldToLocal(hit.point.clone()).toArray();
        const xyz=p.map((v,j)=>v/Math.max(1e-8,this.meta.extent[j])+.5);
        return (!this.onlySelection||this.onlySelection(...p))&&unit(xyz,clip)&&!cuts.some(box=>unit(xyz,box));
      });
      if(match)return match.point;
    }
    const rect=this.canvas.getBoundingClientRect();
    const tx=x-rect.x,ty=y-rect.y;
    let best=Infinity,hit;
    const p=new V(),q=new V();
    const {clip,cuts}=this.settings;
    const inverse=this.uniforms.extent.value.toArray().map(e=>1/Math.max(e,1e-8));
    for(const {mesh} of this.tiles.values()){
      if(!mesh?.visible)continue;
      const attr=mesh.geometry.getAttribute('position');
      const count=Math.min(mesh.geometry.drawRange.count,mesh.geometry.index?.count??attr.count);
      for(let i=0;i<count;i+=Math.max(1,Math.floor(this.drawn/250000))){
        p.fromBufferAttribute(attr,mesh.geometry.index?.getX(i)??i);
        if(this.onlySelection&&!this.onlySelection(p.x,p.y,p.z))continue;
        q.copy(p).applyMatrix4(this.world.matrixWorld).project(this.camera);
        if(q.z>1||q.z< -1)continue;
        const dx=(q.x+1)*.5*rect.width-tx,dy=(1-q.y)*.5*rect.height-ty;
        const distance=dx*dx+dy*dy;
        if(distance>225)continue;
        const xyz=p.toArray().map((v,j)=>clamp(v*inverse[j]+.5,0,1));
        if(!unit(xyz,clip)||cuts.some(box=>unit(xyz,box)))continue;
        p.applyMatrix4(this.world.matrixWorld);
        const score=distance+p.distanceTo(this.camera.position)*350;
        if(score<best){hit=p.clone();best=score;}
      }
    }
    return hit;
  }
  focusAt(x,y){
    if(this.xr||this.walking)return;
    const hit=this.surfaceAt(x,y);
    if(hit){
      this.interrupt();
      this.fly({pos:this.camera.position.clone().lerp(hit,.52).toArray(),target:hit.toArray()});
    }
  }
  get body(){
    return this.flying?(this.xr?xrFlyBody:flyBody):(this.xr?xrBody:walkBody);
  }
  get onFoot(){return !!(this.walking||this.xr)&&!this.flying;}
  walkMode(active,flying=false){
    this.interrupt();this.walking=active;this.flying=active&&flying;this.control.enabled=!active;
    this.stage.dataset.navigation=this.flying?'flight':active?'walk':'orbit';
    this.clearMovement();this.pointer=null;
  }
  bindWalk(){
    const {canvas,control,drive}=this;
    // OrbitControls also updates from DOM events. Consume angular deltas on
    // the frame clock so a high polling rate mouse doesn't amplify inertia.
    control.addEventListener('start',()=>{
      this.interrupt();
      if(!drive.reduced){
        control.enableDamping=true;control.dampingFactor=0;
        this.orbitEnd=Infinity;
      }
    });
    control.addEventListener('end',()=>{this.orbitEnd=performance.now()+360;});
    canvas.addEventListener('pointerdown',e=>{
      if((!this.walking&&!this.dome)||this.pointer||e.button!==0||this.exporting||this.xr)return;
      this.interrupt();
      if(!this.stick&&!this.keys.size)drive.reset();
      canvas.setPointerCapture(e.pointerId);
      this.pointer={id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    canvas.addEventListener('pointermove',e=>{
      const p=this.pointer;
      if(!p||p.id!==e.pointerId)return;
      let dx=e.clientX-p.x,dy=e.clientY-p.y;
      if(!p.dragging){
        const d=Math.hypot(dx,dy),dead=slop(e.pointerType);
        if(d<=dead)return;
        dx*=1-dead/d;dy*=1-dead/d;p.dragging=true;
      }
      drive.look(dx,dy,canvas.clientWidth,canvas.clientHeight,e.pointerType==='touch');
      p.x=e.clientX;p.y=e.clientY;
    });
    const release=e=>{if(this.pointer?.id===e.pointerId)this.pointer=null;};
    for(const name of ['lostpointercapture','pointerup','pointercancel'])canvas.addEventListener(name,release);
    canvas.addEventListener('wheel',e=>{
      if(this.xr||this.exporting||this.dome)return;
      e.preventDefault();e.stopImmediatePropagation();this.interrupt();
      drive.scroll(e.deltaY,e.deltaMode);this.events.look?.();
    },{passive:false,capture:true});
  }
  clearMovement(){
    this.simulation.unfocus();
    this.keys.clear();this.drive.reset();this.pointer=null;
    if(this.control.enableDamping){
      // Discard OrbitControls' remaining internal delta before a jump or a
      // change of mode, without moving either the eye or the target.
      const p=this.camera.position.clone(),t=this.control.target.clone();
      this.control.enableDamping=false;this.control.update();
      this.camera.position.copy(p);this.control.target.copy(t);this.control.update();
    }
    if(this.stick){this.stick=null;this.events.releaseStick?.();}
  }
  move(dt,now){
    const {keys,camera,control,drive}=this;
    if(control.enableDamping){
      if(now>=this.orbitEnd)control.enableDamping=false;
      control.dampingFactor=response(dt,.048);control.update();control.dampingFactor=0;
    }
    if(drive.yaw||drive.pitch){
      const angles=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ');
      angles.y+=drive.take('yaw',dt);
      angles.x=clamp(angles.x+drive.take('pitch',dt),-1.54,1.54);
      const distance=camera.position.distanceTo(control.target);
      camera.quaternion.setFromEuler(angles);
      control.target.copy(camera.position).addScaledVector(camera.getWorldDirection(new V()),distance);
      this.dirty=this.replan=true;
    }
    if(this.dome)return;
    const wheel=drive.take('wheel',dt);
    if(!this.walking&&wheel){
      camera.position.sub(control.target).multiplyScalar(Math.exp(-wheel*.105))
        .clampLength(control.minDistance,control.maxDistance).add(control.target);
      this.dirty=this.replan=true;
    }
    if(!keys.size&&!this.stick&&!drive.moving&&!(this.walking&&wheel))return;
    const axis=(a,b)=>Number(keys.has(a))-Number(keys.has(b));
    const indoor=this.onFoot&&this.settings.indoor;
    const stride=indoor?indoor.speed/this.contacts.scale:Math.min(2/(this.contacts.scale||25),.28);
    const speed=stride*((keys.has('ShiftLeft')||keys.has('ShiftRight'))&&!indoor?2.6:1);
    const f=camera.getWorldDirection(new V());
    if(!this.flying){f.y=0;f.normalize();}
    const right=f.clone().cross(camera.up).normalize();
    const desired=f.clone().multiplyScalar(axis('KeyW','KeyS')+(this.stick?.y||0))
      .addScaledVector(right,axis('KeyD','KeyA')+(this.stick?.x||0));
    if(!this.onFoot)desired.y+=axis('KeyE','KeyQ');
    const delta=drive.step(desired.clampLength(0,1).multiplyScalar(speed),dt);
    if(this.walking&&wheel)delta.addScaledVector(f,wheel*stride*.09*drive.speed);
    if(delta.lengthSq())this.travel(delta);
  }
  travel(delta,physical=false){
    const start=this.camera.position;
    const indoor=this.settings.indoor&&this.onFoot;
    if(indoor&&!this.plan)return;
    const dy=delta.y;
    const blocked=indoor?this.plan.slide(start,delta):this.contacts.slide(start,delta,this.body);
    if(indoor&&physical)delta.y=dy;
    if(blocked&&performance.now()>(this.nextNotice||0)){
      this.nextNotice=performance.now()+1800;
      this.events.blocked();
    }
    const point=start.clone().add(delta);
    if(point.length()>12&&point.length()>start.length())return;
    start.add(delta);this.control.target.add(delta);
    this.dirty=this.replan=true;
  }
  tick(now,frame){
    if(this.closed)return;
    if(!frame)this.raf=requestAnimationFrame(this.tick);
    if(!!this.xr!==!!frame)return;
    if(this.exporting||this.contextLost){this.recording?.pause(this.contextLost?'contexto':'exportacion');return;}
    const dt=clamp((now-(this.last||now))/1000,0,.065);
    this.last=now;
    this.events.frame?.(dt);
    if(this.closed)return;
    if(frame&&!this.xr.step(frame,dt,now))return;
    if(this.recording){
      if(!frame&&document.hidden)this.recording.pause('fondo');
      else this.recording.sample(now,frame?'WebXR':'Pantalla',this.xr?.session?.frameRate,this.xr?.eyes?.length);
    }
    this.motion?.(now);
    if(!frame&&(this.keys.size||this.stick||this.drive.active||this.control.enableDamping))this.move(dt,now);
    if(this.replan&&this.meta&&!this.xr?.ui.media?.sphere&&now-(this.lastPlan||0)>75)this.planTiles(now);
    this.photoStops?.update(dt);
    const active=this.simulation.tick(dt,now,!!frame);
    if(!frame)this.exhibits?.update(now);
    if(!frame&&this.baseRatio){
      const field=this.gaussians?.mesh.visible;
      const moving=this.motion||this.drive.active||now-this.lastMove<130;
      // Worker replies may redraw a stationary field. Always restore the
      // native view after motion, even when sorting or actors are still active.
      const adaptive=this.settings.detail!=='high'&&!this.photoStops?.coversViewport&&(!field||moving);
      const scale=this.resolution.sample(now,this.dirty,adaptive,field?(this.mobile?33.3:16.7):0);
      const ratio=this.baseRatio*scale;
      if(Math.abs(this.renderer.getPixelRatio()-ratio)>.001){
        this.renderer.setPixelRatio(ratio);
        this.stage.dataset.resolution=String(Math.round(100*scale));
        this.dirty=true;
      }
    }
    if(this.dirty||frame||active){
      this.uniforms.density.value=this.xr?this.xr.density:this.canvas.height*this.camera.zoom*.5/Math.tan(this.camera.fov*Math.PI/360);
      this.uniforms.diameter.value=(this.spacing||.002)*this.settings.size;
      // A full panorama covers the viewport. Skip sorting and shading the
      // underlying scan, and never let the delayed point mix erase a photo.
      const cover=this.photoStops?.coversViewport||!!this.exhibits?.media.sphere;
      if(this.world.visible&&(!cover||!this.stage.dataset.gaussians))this.gaussians?.update();
      this.simulation.render(frame,cover,now);
      this.recording?.rendered(cover?'panorama':this.stage.dataset.layer==='photo'?'foto':
        this.stage.dataset.gaussians?'gaussianas':this.surface?.ready&&this.surface.group.visible?'malla':'puntos');
      if(!frame){this.exhibits?.render();this.events.rendered?.(this.canvas);}
      this.dirty=false;
      this.refineAt=!this.simulation.visible&&!cover&&!frame&&!this.photoStops?.mesh.visible&&this.canBlend&&this.world.visible&&this.points.visible&&this.uniforms.smoothPoints.value&&
        this.drawn&&!this.selectionBox?.visible&&!this.outlines.some(box=>box.visible)&&this.canvas.width*this.canvas.height<4000000?now+180:0;
    }else if(this.refineAt&&now>=this.refineAt){
      this.refineAt=0;
      this.blend||=new PointBlend(this.uniforms);
      this.blend.render(this);this.exhibits?.render();this.events.rendered?.(this.canvas);
    }
  }
  dispose(){
    this.closed=true;this.simulation.dispose();this.photoStops?.dispose();this.gaussians?.dispose();this.surface?.dispose();this.environment?.dispose();this.blend?.dispose();
    if(this.xr){this.xr.exit();this.xr.finish();}
    clearTimeout(this.planTimer);clearTimeout(this.readerRetry);cancelAnimationFrame(this.raf);this.worker?.terminate();this.resize.disconnect();
    this.uniforms.objectMask.value?.dispose();
    this.selectionBox?.geometry.dispose();this.selectionBox?.material.dispose();
    this.control.dispose();this.material.dispose();
    for(const tile of this.tiles.values())tile.mesh?.geometry.dispose();
    this.contacts.tiles.clear();this.contacts.boxes=[];this.previewBarriers();
    this.canvas.removeEventListener('webglcontextlost',this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored',this.onContextRestored);
    this.recording=null;
    this.tiles.clear();this.renderer.dispose();this.renderer.forceContextLoss();this.canvas.remove();
  }
}
