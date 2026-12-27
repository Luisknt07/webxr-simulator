import * as THREE from 'three';
import PanoramaNavigation from '../../../../packages/navigation-ui/PanoramaNavigation.js';
import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';

import PanoramaXR from './PanoramaXR.js';

const rad = Math.PI / 180;
const distance = 2.6;
const stateName = 'panorama-tour';
function clampLabel(x){
  const margin=Math.min(19,10500/window.innerWidth);
  return -Math.sign(x)*Math.max(0,margin-(1-Math.abs(x))*50);
}

function marker(action) {
  const canvas=document.createElement('canvas');
  canvas.width=512; canvas.height=320;
  const texture=new THREE.CanvasTexture(canvas);
  texture.minFilter=THREE.LinearFilter;
  texture.generateMipmaps=false;
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,.625),new THREE.MeshBasicMaterial({
    map:texture,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
  }));
  mesh.geometry.translate(0,-52/512,0);
  mesh.name='Recorrido 360° · '+action;
  mesh.userData.panoramaAction=action;
  mesh.userData.editorRuntimeHelper=true;
  mesh.renderOrder=49;
  return mesh;
}

function drawMarker(mesh,label,photo,accent) {
  const {map}=mesh.material, canvas=map.image, pen=canvas.getContext('2d');
  const action=mesh.userData.panoramaAction;
  pen.textBaseline='alphabetic';
  pen.setTransform(1,0,0,1,0,0);pen.clearRect(0,0,512,320);
  pen.lineWidth=6;pen.lineCap='round';pen.lineJoin='round';
  pen.strokeStyle='#e3fff7';pen.fillStyle='#092732';
  pen.shadowBlur=16;pen.shadowColor='#061822aa';pen.shadowOffsetY=5;
  const destination=action==='next'||action==='prev';
  if(photo){
    pen.save();
    pen.beginPath();pen.arc(256,108,92,0,Math.PI*2);
    pen.fillStyle='#092732';pen.fill();pen.lineWidth=9;pen.strokeStyle=accent;pen.stroke();
    pen.clip();pen.shadowBlur=0;
    pen.drawImage(photo,(photo.width-photo.height)/2,0,photo.height,photo.height,164,16,184,184);
    pen.restore();pen.shadowBlur=pen.shadowOffsetY=0;
  }else{
    if(destination){
      pen.save();pen.translate(256,108);pen.scale(1.16,.78);pen.translate(-256,-108);
      pen.beginPath();pen.arc(256,108,99,0,Math.PI*2);
      pen.fillStyle='#0e323cbb';pen.fill();pen.strokeStyle='#abffdc';pen.lineWidth=4;pen.stroke();
    }
    pen.beginPath();pen.arc(256,108,88,0,Math.PI*2);pen.fill();pen.stroke();
    pen.shadowBlur=pen.shadowOffsetY=0;
    pen.beginPath();pen.arc(256,108,73,0,Math.PI*2);
    pen.fillStyle=action==='next'?'#90efd5':'#143f4d';pen.fill();
    pen.lineWidth=15;pen.strokeStyle=action==='next'?'#092732':'#effffa';
    pen.beginPath();
    if(action!=='prev' && action!=='next'){
      pen.fillStyle='#ffdf92';pen.font='bold 104px system-ui';pen.textAlign='center';
      pen.fillText(action==='audio'?'♫':action==='video'?'▶':action==='web'?'↗':action==='image'?'▧':'i',256,142);
    } else {
      pen.translate(256,108);pen.rotate((mesh.userData.point.turn||0)*rad);pen.translate(-256,-108);
      for(const dy of [-17,17]){
        pen.moveTo(217,108+dy+14);pen.lineTo(256,108+dy-14);pen.lineTo(295,108+dy+14);
      }
    }
    pen.stroke();if(destination)pen.restore();pen.setTransform(1,0,0,1,0,0);
  }
  mesh.userData.caption=0;
  if(!label){map.needsUpdate=true;return;}
  pen.font='bold 42px system-ui,sans-serif';pen.textAlign='center';pen.textBaseline='middle';
  const width=Math.min(500,pen.measureText(label).width+56);
  mesh.userData.caption=width/2;
  pen.fillStyle='#08212bed';pen.beginPath();
  if(pen.roundRect)pen.roundRect(256-width/2,220,width,82,39);
  else pen.rect(256-width/2,220,width,82);
  pen.fill();pen.fillStyle='#f4fffc';pen.fillText(label,256,259,width-34);
  map.needsUpdate=true;
}

export default class PanoramaTour {
  constructor(ctx,{navigate,exit,unlock,blocked,notice}){
    Object.assign(this,{ctx,navigate,leave:exit,unlock,blocked,notice});
    this.active=false;this.busy=false;this.generation=0;
    this.group=new THREE.Group();
    this.group.name='Recorrido panorámico';
    Object.assign(this.group.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
    this.ui=new PanoramaNavigation(this,unlock);
    this.xr=new PanoramaXR(this);
    this.preferences={};
    this.hovered=new Map();this.focusedMarkers=new Set();
    this.ambientMix=1;
    this.targets=[];this.history=[];
    this.direction=new THREE.Vector3();
    this.projected=new THREE.Vector3();
    this.rotation=new THREE.Quaternion();
    this.state=ctx.raycontrol.addState(stateName,{
      panoramaTour:true,controller:'both',raycaster:true,colliderMesh:this.targets,
      consumeSelect:true,captureSelect:true,
      vrOnly:true,isSelectable:hit=>this.markerHit(hit),
      onHover:(hit,down,c)=>this.hovered.set(c,hit.object),
      onHoverLeave:(hit,down,c)=>{if(this.hovered.get(c)===hit?.object)this.hovered.delete(c);},
      onSelectStart:(hit,controller)=>{this.press={mesh:hit?.object,controller,generation:this.generation};this.xr.cancelGaze();},
      onSelectCancel:()=>{this.press=null;},
      onSelectEnd:(hit,controller)=>{
        const press=this.press;
        if(press?.controller!==controller||!press)return;
        this.press=null;
        if(press.mesh===this.hovered.get(controller)&&press.generation===this.generation&&this.markerHit(hit))this.choose(hit.object);
      }
    });
    this.fade=new THREE.Mesh(new THREE.SphereBufferGeometry(1,12,8),new THREE.MeshBasicMaterial({
      side:THREE.BackSide,color:0x05161e,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
    }));
    this.fade.renderOrder=20001;this.fade.raycast=()=>{};this.group.add(this.fade);
  }

  get mixer(){return this.ctx.sceneAudio||this.ctx.editor?.industrialAudio;}
  get soundOn(){
    const m=this.mixer;
    return !!(m?.hasAmbience && m.activated && m.context?.state==='running' && !m.muted && !m.ambienceMuted && m.volume && this.ambientMix);
  }
  toggleSound(){
    const m=this.mixer;
    if(!m?.hasAmbience)return;
    if(!this.soundOn){
      if(!m.volume)m.setVolume(.5);
      if(!this.ambientMix)this.ambientMix=1;
      if(m.muted||!m.activated||m.context?.state!=='running')m.activate();
      if(!m.ambienceMuted)return;
    }
    m.toggleAmbience();
  }
  get suspended(){
    const {ctx}=this;
    if(!ctx.vrMode)return false;
    const visibility=ctx.renderer.xr.getSession?.()?.visibilityState;
    return !!(ctx.studioMenuOpen||ctx.xrExitPending||visibility&&visibility!=='visible');
  }
  get ready(){return this.active&&!this.busy&&!this.suspended&&!this.blocked();}
  get reduced(){return matchMedia('(prefers-reduced-motion: reduce)').matches;}
  get focused(){return this.active&&!this.blocked()&&(this.ctx.vrMode||!this.ui.chrome);}
  alignXR(view){
    // Only adjust longitude. A photo can rotate around the eye. In the live
    // building pivot the rig about the tracked head, never pitch the horizon.
    const delta=tour.offset(this.view().yaw-view.yaw);
    if(this.sphere){
      this.base=tour.offset(this.base+delta);
      this.sphere.rotation.y=(this.sphere.userData.gallery?0:-Math.PI/2)-this.base*rad;
    }else if(Math.abs(delta)>.05)this.ctx.xrLocomotion?.yawBy(delta*rad);
  }
  markerHit(hit){
    if(!this.ready||!this.ctx.vrMode||this.xr.expanded||!hit?.object.visible||!this.group.visible||!hit.uv)return false;
    const x=(hit.uv.x-.5)*512,y=(1-hit.uv.y)*320;
    return x*x+(y-108)**2<108**2 || (y>212&&y<312&&Math.abs(x)<hit.object.userData.caption);
  }
  view(){
    const {ctx,direction}=this;
    const camera=ctx.vrMode?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    if(ctx.vrMode)direction.set(0,0,-1).transformDirection(camera.matrixWorld);
    else camera.getWorldDirection(direction);
    return {yaw:tour.offset(Math.atan2(direction.x,-direction.z)/rad-this.base),pitch:Math.asin(THREE.Math.clamp(direction.y,-1,1))/rad};
  }
  orient({yaw,pitch}){
    if(this.ctx.vrMode)return;
    const camera=this.ctx.camera;
    const orientation=new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch*rad,-(yaw+this.base)*rad,0,'YXZ'));
    if(camera.parent)orientation.premultiply(camera.parent.getWorldQuaternion(this.rotation).inverse());
    camera.quaternion.copy(orientation);
    camera.updateWorldMatrix(true,false);
  }
  pauseRotation(delay=4000){
    this.resumeAt=performance.now()+delay;
    this.rotationAt=0;
  }
  toggleRotation(){
    this.rotationOverride=!this.rotationSpeed;
    this.rotationSpeed=this.rotationOverride?(this.look.rotation||6):0;
    this.spin=null;
    this.pauseRotation(0);this.ui.syncRotation();
  }
  rotate(now){
    if(!this.rotationSpeed)return;
    const {ui}=this;
    if(this.ctx.vrMode||document.hidden||this.busy||this.spin||ui.chrome||ui.pointers.size||
       !ui.drawer.hidden||ui.cards.point||ui.location.view?.dialog.open||this.ctx.projectPanoramas?.group?.following){
      this.rotationAt=0;
      return;
    }
    const elapsed=this.rotationAt?Math.min(100,now-this.rotationAt):0;
    this.rotationAt=now;
    if(now<=this.resumeAt||!elapsed)return;
    const angle=this.rotationSpeed*elapsed*.001*Math.min(1,(now-this.resumeAt)/600);
    const view=this.view();
    this.orient({yaw:tour.offset(view.yaw+angle),pitch:view.pitch});
  }
  face(point){
    this.pauseRotation();
    if(!point||!this.ready||this.ctx.vrMode)return;
    const from=this.view(),start=performance.now();
    const turn=tour.offset(point.yaw-from.yaw);
    const duration=this.reduced?0:Math.min(690,220+Math.abs(turn)*3);
    this.spin=now=>{
      const t=duration?Math.min(1,(now-start)/duration):1;
      const f=t*t*(3-2*t);
      this.orient({yaw:from.yaw+turn*f,pitch:from.pitch+(point.pitch-from.pitch)*f});
      if(t===1)this.spin=null;
    };
  }
  resetView(){
    this.pauseRotation();
    this.spin=null;
    const stop=this.stops[this.index];
    this.setZoom(this.homeZoom);
    const target={yaw:stop.heading||0,pitch:stop.tilt||0};
    if(this.ctx.vrMode)this.alignXR(target);
    else this.orient(target);
  }
  pan(dx,dy,height){
    this.pauseRotation();
    if(!this.ready||this.ctx.vrMode)return;
    this.spin=null;
    const view=this.view(),camera=this.ctx.camera;
    const factor=2*Math.tan(camera.fov*rad/2)/height/camera.zoom/rad;
    this.orient({yaw:view.yaw-dx*factor,pitch:THREE.Math.clamp(view.pitch+dy*factor,-86,86)});
  }
  setZoom(zoom){
    const c=this.ctx.camera;
    if(this.ctx.vrMode||!zoom||zoom===c.zoom)return;
    c.zoom=zoom;c.updateProjectionMatrix();
  }
  zoom(factor){
    this.pauseRotation();
    if(this.ready)this.setZoom(THREE.Math.clamp(this.ctx.camera.zoom*factor,this.homeZoom*.85,this.homeZoom*3));
  }
  choose(mesh){
    if(this.ready&&!this.xr.expanded)this.select(mesh.userData.point);
  }
  select(p){
    if(!p||!this.ready)return;
    if(p.enterLevel)return p.enterLevel();
    if(p.kind==='link')return this.move(p.target,p.arrival,p);
    this.unlock();
    this.ui.cards.open(p);
    if(this.ctx.vrMode&&this.ui.cards.point)this.xr.open('card');
  }
  exit(){if(this.ready)this.leave();}
  back(){
    const back=this.history[this.history.length-1];
    if(back)this.move(back.index,back.view,null,true);
  }
  async move(index,arrival,point,back=false,remote=false){
    if(!this.ready||!this.stops[index]||index===this.index)return;
    if(!remote)this.ctx.projectPanoramas?.stopFollowing();
    const generation=this.generation;
    this.xr.reset();this.ui.cards.close();this.spin=null;
    this.pending={index,arrival,back,source:{index:this.index,view:this.view()},zoom:this.ctx.camera.zoom,point};
    this.busy=true;this.ui.show(!this.ctx.vrMode,true);
    try{await this.navigate(index);}
    catch(error){if(generation===this.generation)this.notice(error.message||'No se pudo abrir la imagen.');}
    finally{
      if(generation===this.generation){
        if(this.pending){this.orient(this.pending.source.view);this.setZoom(this.pending.zoom);}
        this.clearBlend();this.busy=false;this.coverAt=0;this.pending=null;
      }
    }
  }
  // Copy a single finished frame, before the browser clears the WebGL buffer.
  // The camera and destination panorama keep their own projection. No readback
  // or simulated head movement in XR. Fall back to a short fade if suspended.
  capture(){
    const scene=this.group.parent;
    if(!scene?.isScene||this.ctx.vrMode||this.reduced||this.ui.root.hidden)return;
    this.clearBlend();
    const prior=scene.onAfterRender,nav=this;
    const restore=()=>{
      if(scene.onAfterRender===capture)scene.onAfterRender=prior;
      nav.restoreFrame=null;
    };
    function capture(renderer,root,camera){
      prior.call(this,renderer,root,camera);
      if(camera!==nav.ctx.camera||renderer.getRenderTarget())return;
      restore();
      const source=renderer.domElement,frame=document.createElement('canvas');
      const scale=Math.min(1,1440/source.width,960/source.height);
      if(!source.width||!source.height)return;
      frame.width=Math.round(source.width*scale);frame.height=Math.round(source.height*scale);
      try{frame.getContext('2d',{alpha:false}).drawImage(source,0,0,frame.width,frame.height);}
      catch{return;}
      const pin=nav.ui.pins[nav.points.indexOf(nav.pending?.point)];
      if(pin&&!pin.hidden)frame.style.transformOrigin=pin.style.left+' '+pin.style.top;
      frame.className='st-pano-blend';
      nav.ui.root.prepend(frame);nav.blend=frame;
    }
    this.restoreFrame=restore;
    scene.onAfterRender=capture;
  }
  clearBlend(){
    this.restoreFrame?.();
    this.blend?.remove();this.blend=null;
  }
  async cover(){
    if(!this.active||!this.busy||this.reduced)return;
    this.capture();
    this.coverAt=performance.now();
    await new Promise(resolve=>setTimeout(resolve,this.ctx.vrMode?230:185));
    this.restoreFrame?.();
  }
  show(stops,index,parent=this.ctx.scene,sphere=null){
    const stop=stops[index];
    const pending=this.stops===stops&&this.pending?.index===index?this.pending:null;
    if(!this.active)this.homeZoom=this.ctx.camera.zoom;
    if(!pending)this.history=[];
    else if(pending.back)this.history.pop();
    else {this.history.push(pending.source);if(this.history.length>100)this.history.shift();}
    this.pending=null;this.generation++;this.coverAt=0;this.spin=null;
    const previousBase=this.base;
    this.active=true;this.busy=false;this.hovered.clear();
    this.stops=stops;this.index=index;this.base=0;this.sphere=sphere;
    this.background=tour.audioTrack(stop.ambience);
    this.look=tour.appearance(stop.appearance);
    if(!pending)this.rotationOverride=undefined;
    this.rotationSpeed=this.rotationOverride===undefined?(this.reduced?0:this.look.rotation||0):
      this.rotationOverride?(this.look.rotation||6):0;
    this.pauseRotation(1200);
    this.settings={...tour.immersive(stop.xr),...this.preferences};
    if(sphere&&this.ctx.vrMode&&pending&&this.settings.keepHeading&&!pending.arrival)this.base=previousBase;
    this.xr.reset();this.press=null;
    this.lastVR=!!this.ctx.vrMode;
    const arrival=pending?.arrival||{yaw:stop.heading||0,pitch:stop.tilt||0};
    if(!this.ctx.vrMode){this.unlock();this.setZoom(this.homeZoom);this.orient(arrival);}
    else if(!this.settings.keepHeading||pending?.arrival)this.alignXR(arrival);
    // A longitude in the image and its markers share the same yaw origin.
    if(sphere)sphere.rotation.y=(sphere.userData.gallery?0:-Math.PI/2)-this.base*rad;
    this.points=tour.resolve(stops,index);
    if(sphere && (!sphere.userData.gallery || stop.gallery))this.ctx.projectPanoramas?.addLevelPins?.(this.points,stop.heading||0);
    this.ui.set(stops,index,this.points);
    if(!pending||this.ctx.vrMode||this.reduced)this.clearBlend();
    this.reveal=this.reduced?0:performance.now();
    this.resetTargets();
    if(this.group.parent!==parent)parent.add(this.group);
    this.ctx.raycontrol.activateState(stateName);
    this.tick();
  }
  resetTargets(){
    const spots=this.points;
    this.spots=spots;
    for(const [i,p] of spots.entries()){
      const action=p.enterLevel ? 'next' : p.kind==='link' ? (p.target===tour.link(this.index,1,this.stops.length)?'next':'prev') : p.kind;
      let mesh=this.targets[i];
      if(!mesh){mesh=marker(action);this.targets.push(mesh);this.group.add(mesh);}
      mesh.userData.panoramaAction=action;mesh.userData.point=p;mesh.userData.drawn=false;
    }
    for(const mesh of this.targets.slice(spots.length))mesh.visible=false;
  }
  tick(){
    if(!this.active)return;
    const {ctx,group}=this,vr=!!ctx.vrMode;
    if(this.lastVR!==vr){
      this.xr.reset();this.ui.cards.close();
      if(vr&&!this.settings.keepHeading)this.alignXR({yaw:this.stops[this.index].heading||0});
      if(!vr)this.resetView();
      this.lastVR=vr;
    }
    const visible=!this.suspended&&!this.blocked();
    if(visible&&!ctx.raycontrol.currentStates.includes(this.state))ctx.raycontrol.activateState(stateName);
    this.ui.show(!vr&&visible,this.busy);
    group.visible=visible;
    if(!visible){
      this.rotationAt=0;
      if(this.xr.mesh?.visible){this.xr.reset();this.ui.cards.close();}
      return;
    }
    this.ui.cards.syncSound(this.mixer);
    const now=performance.now(), progress=this.coverAt?Math.min(1,(now-this.coverAt)/230):0;
    if(!vr&&this.pending?.point&&this.coverAt){
      const {source:{view},point,zoom}=this.pending;
      const ease=progress*progress*(3-2*progress);
      this.orient({yaw:view.yaw+tour.offset(point.yaw-view.yaw)*ease,pitch:view.pitch+(point.pitch-view.pitch)*ease});
      this.setZoom(zoom*(1+.16*ease));
    }
    if(!vr&&this.spin)this.spin(now);
    this.rotate(now);
    const camera=vr?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    if(vr)group.position.setFromMatrixPosition(camera.matrixWorld);
    else camera.getWorldPosition(group.position);
    let left,right,viewYaw;
    if(!vr){
      viewYaw=this.view().yaw;
      const a=viewYaw-(this.stops[this.index].heading||0);
      this.ui.compass.style.setProperty('--angle',-a+'deg');
    }
    const {focusedMarkers}=this;focusedMarkers.clear();
    if(vr)for(const marker of this.hovered.values())focusedMarkers.add(marker);
    for(const [i,point] of this.spots.entries()){
      const mesh=this.targets[i];
      mesh.visible=vr&&!this.xr.expanded;
      const azimuth=(point.yaw+this.base)*rad,pitch=point.pitch*rad,r=Math.cos(pitch)*distance;
      mesh.position.set(Math.sin(azimuth)*r,Math.sin(pitch)*distance,-Math.cos(azimuth)*r);
      if(vr){
        if(!mesh.visible)continue;
        const focused=focusedMarkers.has(mesh)||this.xr.aim===mesh;
        const label=this.settings.labels==='always'||(focused&&this.settings.labels==='focus')?point.title:'';
        const pin=this.ui.pins[i];
        if(!pin.tourCover)this.ui.previews.request(pin);
        const key=(pin.tourCover?'photo':'icon')+label;
        if(mesh.userData.drawn!==key){drawMarker(mesh,label,pin.tourCover,this.look.accent);mesh.userData.drawn=key;}
        mesh.rotation.set(pitch,-azimuth,0,'YXZ');
        mesh.scale.setScalar((focused ? .82 : .7)*this.settings.size);
      }else{
        const p=this.projected.copy(mesh.position).add(group.position).project(camera);
        const pin=this.ui.pins[i];
        const hidden=p.z>1||p.z<0||Math.abs(p.x)>.96||Math.abs(p.y)>.94;
        if(hidden&&point.kind==='link'){
          const angle=tour.offset(point.yaw-viewYaw);
          if(angle<0&&(!left||angle>tour.offset(left.yaw-viewYaw)))left=point;
          if(angle>=0&&(!right||angle<tour.offset(right.yaw-viewYaw)))right=point;
        }
        if(pin.hidden!==hidden)pin.hidden=hidden;
        if(!hidden){
          const x=((1+p.x)*50).toFixed(3),y=((1-p.y)*50).toFixed(3);
          if(x!==pin.px){
            pin.style.left=x+'%';pin.px=x;
            // Follow the bearing of the projected step, unless the author
            // set a specific heading for a doorway, return or staircase.
            if(pin.dataset.access==='step'&&point.turn===undefined)
              pin.style.setProperty('--turn',Math.round(tour.offset(point.yaw-viewYaw))+'deg');
            const side=p.x>.36?'left':p.x<-.36?'right':'center';
            if(pin.dataset.side!==side)pin.dataset.side=side;
            pin.style.setProperty('--label-shift',clampLabel(p.x)+'vw');
          }
          if(y!==pin.py){pin.style.top=y+'%';pin.py=y;}
        }
      }
    }
    if(!vr){this.ui.edge(0,left);this.ui.edge(1,right);}
    group.updateMatrixWorld(true);
    if(vr)this.xr.tick(camera,now);
    if(vr&&this.blend)this.clearBlend();
    const out=this.reveal?Math.max(0,1-(now-this.reveal)/(this.blend?410:290)):0;
    this.fade.material.opacity=this.blend?0:this.coverAt?progress:out;
    if(this.blend&&!this.coverAt){
      this.blend.style.opacity=String(out*out*(3-2*out));
      if(!out)this.clearBlend();
    }
    this.fade.visible=this.fade.material.opacity>0;
  }
  hide(){
    if(!this.active)return;
    this.clearBlend();
    this.generation++;this.active=this.busy=false;this.pending=null;
    this.background=this.sphere=null;this.ambientMix=1;this.preferences={};
    this.press=null;this.hovered.clear();
    this.xr.reset();this.ui.location.hide();this.ui.cards.close();this.ui.show(false,false);
    this.rotationSpeed=this.rotationAt=0;
    this.ui.chrome=false;this.ui.previews.reset(true);
    this.setZoom(this.homeZoom);
    this.ctx.raycontrol.deactivateState(stateName);
    this.group.parent?.remove(this.group);
  }
  dispose(){
    this.hide();this.xr.dispose();this.ui.dispose();
    delete this.ctx.raycontrol.states[stateName];
    for(const mesh of this.group.children){
      mesh.material.map?.dispose();mesh.material.dispose();mesh.geometry.dispose();
    }
  }
}
