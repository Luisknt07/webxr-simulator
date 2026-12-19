import * as THREE from 'three';
import PanoramaNavigation from '../../../../packages/navigation-ui/PanoramaNavigation.js';
import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';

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
    map:texture,transparent:true,depthWrite:false,toneMapped:false
  }));
  mesh.name='Recorrido 360° · '+action;
  mesh.userData.panoramaAction=action;
  mesh.userData.editorRuntimeHelper=true;
  mesh.renderOrder=49;
  return mesh;
}

function drawMarker(mesh,label) {
  const {map}=mesh.material, canvas=map.image, pen=canvas.getContext('2d');
  const action=mesh.userData.panoramaAction;
  pen.setTransform(1,0,0,1,0,0);pen.clearRect(0,0,512,320);
  pen.lineWidth=6;pen.lineCap='round';pen.lineJoin='round';
  pen.strokeStyle='#e3fff7';pen.fillStyle='#092732';
  pen.shadowBlur=16;pen.shadowColor='#061822aa';pen.shadowOffsetY=5;
  pen.beginPath();pen.arc(256,108,88,0,Math.PI*2);pen.fill();pen.stroke();
  pen.shadowBlur=pen.shadowOffsetY=0;
  pen.beginPath();pen.arc(256,108,73,0,Math.PI*2);
  pen.fillStyle=action==='next'?'#90efd5':'#143f4d';pen.fill();
  pen.lineWidth=15;pen.strokeStyle=action==='next'?'#092732':'#effffa';
  pen.beginPath();
  if(action==='exit'){
    pen.moveTo(229,81);pen.lineTo(283,135);pen.moveTo(283,81);pen.lineTo(229,135);
  } else if(action!=='prev' && action!=='next' && action!=='back'){
    pen.fillStyle='#ffdf92';pen.font='bold 104px system-ui';pen.textAlign='center';
    pen.fillText(action==='audio'?'♫':action==='video'?'▶':action==='web'?'↗':action==='image'?'▧':'i',256,142);
  } else {
    const sign=action==='back'?-1:1;
    pen.translate(256,108);pen.rotate((mesh.userData.point.turn||0)*rad);pen.translate(-256,-108);
    for(const dy of [-17,17]){
      pen.moveTo(217,108+dy+sign*14);pen.lineTo(256,108+dy-sign*14);pen.lineTo(295,108+dy+sign*14);
    }
  }
  pen.stroke();pen.setTransform(1,0,0,1,0,0);
  pen.font='bold 42px system-ui,sans-serif';pen.textAlign='center';pen.textBaseline='middle';
  const width=Math.min(500,pen.measureText(label).width+56);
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
    this.targets=[];this.history=[];
    this.direction=new THREE.Vector3();
    this.projected=new THREE.Vector3();
    this.rotation=new THREE.Quaternion();
    this.state=ctx.raycontrol.addState(stateName,{
      panoramaTour:true,controller:'both',raycaster:true,colliderMesh:this.targets,
      consumeSelect:true,captureSelect:true,
      isSelectable:hit=>this.ready&&hit.object.visible&&this.group.visible,
      onHover:hit=>{this.hover=hit.object;},
      onHoverLeave:hit=>{if(this.hover===hit?.object)this.hover=null;},
      onSelectEnd:hit=>{if(hit?.object)this.choose(hit.object);}
    });
    this.fade=new THREE.Mesh(new THREE.SphereBufferGeometry(1,12,8),new THREE.MeshBasicMaterial({
      side:THREE.BackSide,color:0x05161e,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
    }));
    this.fade.renderOrder=20001;this.fade.raycast=()=>{};this.group.add(this.fade);
  }

  get ready(){return this.active&&!this.busy&&!this.blocked();}
  get reduced(){return matchMedia('(prefers-reduced-motion: reduce)').matches;}
  get focused(){return this.active&&!this.blocked()&&!this.ui.chrome;}
  view(){
    const {ctx,direction}=this;
    const camera=ctx.vrMode?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldDirection(direction);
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
  face(point){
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
    this.spin=null;
    const stop=this.stops[this.index];
    this.setZoom(this.homeZoom);
    this.orient({yaw:stop.heading||0,pitch:stop.tilt||0});
  }
  pan(dx,dy,height){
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
    if(this.ready)this.setZoom(THREE.Math.clamp(this.ctx.camera.zoom*factor,this.homeZoom*.85,this.homeZoom*3));
  }
  choose(mesh){
    if(!this.ready)return;
    if(this.ui.cards.point){this.ui.cards.close();return;}
    const action=mesh.userData.panoramaAction;
    if(action==='exit')this.exit();
    else if(action==='back')this.back();
    else this.select(mesh.userData.point);
  }
  select(p){
    if(!p||!this.ready)return;
    if(p.kind==='link')return this.move(p.target,p.arrival,p);
    this.unlock();
    this.ui.cards.open(p);
    if(this.ctx.vrMode&&this.ui.cards.point)this.displayXRCard(p);
  }
  exit(){if(this.ready)this.leave();}
  back(){
    const back=this.history[this.history.length-1];
    if(back)this.move(back.index,back.view,null,true);
  }
  async move(index,arrival,point,back=false){
    if(!this.ready||!this.stops[index]||index===this.index)return;
    const generation=this.generation;
    this.ui.cards.close();this.spin=null;
    this.pending={index,arrival,back,source:{index:this.index,view:this.view()},zoom:this.ctx.camera.zoom,point};
    this.busy=true;this.ui.show(!this.ctx.vrMode,true);
    try{await this.navigate(index);}
    catch(error){if(generation===this.generation)this.notice(error.message||'No se pudo abrir la imagen.');}
    finally{
      if(generation===this.generation){
        if(this.pending){this.orient(this.pending.source.view);this.setZoom(this.pending.zoom);}
        this.busy=false;this.coverAt=0;this.pending=null;
      }
    }
  }
  async cover(){
    if(!this.active||!this.busy||this.reduced)return;
    this.coverAt=performance.now();
    await new Promise(resolve=>setTimeout(resolve,230));
  }
  show(stops,index,parent=this.ctx.scene,sphere=null){
    const stop=stops[index];
    const pending=this.stops===stops&&this.pending?.index===index?this.pending:null;
    if(!this.active)this.homeZoom=this.ctx.camera.zoom;
    if(!pending)this.history=[];
    else if(pending.back)this.history.pop();
    else {this.history.push(pending.source);if(this.history.length>100)this.history.shift();}
    this.pending=null;this.generation++;this.coverAt=0;this.spin=null;
    this.active=true;this.busy=false;this.hover=null;
    this.stops=stops;this.index=index;this.base=0;
    const arrival=pending?.arrival||{yaw:stop.heading||0,pitch:stop.tilt||0};
    if(!this.ctx.vrMode){this.unlock();this.setZoom(this.homeZoom);this.orient(arrival);}
    else if(sphere)this.base=this.view().yaw-arrival.yaw;
    // A longitude in the image and its markers share the same yaw origin.
    if(sphere)sphere.rotation.y=-Math.PI/2-this.base*rad;
    this.points=tour.resolve(stops,index);
    this.ui.set(stops,index,this.points);
    this.reveal=this.reduced?0:performance.now();
    this.resetTargets();
    if(this.group.parent!==parent)parent.add(this.group);
    this.ctx.raycontrol.activateState(stateName);
    this.tick();
  }
  resetTargets(){
    if(this.card&&this.targets.includes(this.card))this.targets.splice(this.targets.indexOf(this.card),1);
    const spots=this.points.slice();
    const stop=this.stops[this.index];
    spots.push({kind:'exit',title:'Salir',yaw:stop.heading||0,pitch:-48});
    if(this.history.length)spots.push({kind:'back',title:'Regresar',yaw:(stop.heading||0)-26,pitch:-48});
    this.spots=spots;
    for(const [i,p] of spots.entries()){
      const action=p.kind==='link' ? (p.target===tour.link(this.index,1,this.stops.length)?'next':'prev') : p.kind;
      let mesh=this.targets[i];
      if(!mesh){mesh=marker(action);this.targets.push(mesh);this.group.add(mesh);}
      mesh.userData.panoramaAction=action;mesh.userData.point=p;mesh.userData.drawn=false;
    }
    for(const mesh of this.targets.slice(spots.length))mesh.visible=false;
  }
  // Use a physical card in headsets. The DOM version stays available on the
  // companion display without covering the headset's ray or stealing focus.
  displayXRCard(point){
    if(!this.card){
      const mesh=this.card=marker('card');mesh.scale.setScalar(1.8);mesh.renderOrder=100;
      mesh.material.depthTest=false;this.group.add(mesh);
      const canvas=mesh.material.map.image;canvas.width=1024;canvas.height=640;
    }
    const card=this.card;
    if(!this.targets.includes(card))this.targets.push(card);
    const view=this.view(),angle=(view.yaw+this.base)*rad,pitch=THREE.Math.clamp(view.pitch,-45,45)*rad;
    card.position.set(2*Math.sin(angle)*Math.cos(pitch),2*Math.sin(pitch),-2*Math.cos(angle)*Math.cos(pitch));
    card.rotation.set(pitch,-angle,0,'YXZ');
    const map=card.material.map,pen=map.image.getContext('2d');
    const article=this.ui.cards.dialog;
    const image=article.querySelector('img'),video=article.querySelector('video');
    const draw=()=>{
      if(this.ui.cards.point!==point)return;
      pen.fillStyle='#0c2733';pen.fillRect(0,0,1024,640);
      pen.fillStyle='#98f2da';pen.font='bold 42px system-ui';pen.fillText(point.title,42,73,920);
      const media=video||image;
      const width=media?520:937;
      pen.fillStyle='white';pen.font='32px system-ui';
      let line='',y=142;
      const content=(point.body||'')+(point.url?' '+point.url:'');
      for(const word of content.split(' ')){
        if(pen.measureText(line+word).width>width&&line){pen.fillText(line,42,y,width);line='';y+=43;}
        if(y>520){line='…';break;}
        line+=word+' ';
      }
      pen.fillText(line,42,y,width);
      if(media&&(media.naturalWidth||media.videoWidth)){
        const w=media.naturalWidth||media.videoWidth,h=media.naturalHeight||media.videoHeight;
        const scale=Math.min(395/w,410/h);
        pen.drawImage(media,780-w*scale/2,320-h*scale/2,w*scale,h*scale);
      }
      pen.fillStyle='#98f2da';pen.fillText('Selecciona la ficha para cerrar',42,596);
      map.needsUpdate=true;
    };
    if(image)image.onload=draw;
    this.videoDraw=video?draw:null;
    draw();
  }
  tick(){
    if(!this.active)return;
    const {ctx,group}=this,vr=ctx.vrMode;
    if(this.lastVR!==vr){
      if(this.lastVR!==undefined)this.ui.cards.close();
      this.lastVR=vr;
    }
    const visible=!this.blocked();
    if(visible&&!ctx.raycontrol.currentStates.includes(this.state))ctx.raycontrol.activateState(stateName);
    this.ui.show(!vr&&visible,this.busy);
    group.visible=visible;
    if(!visible)return;
    const now=performance.now(), progress=this.coverAt?Math.min(1,(now-this.coverAt)/230):0;
    if(!vr&&this.pending?.point&&this.coverAt){
      const {source:{view},point,zoom}=this.pending;
      const ease=progress*progress*(3-2*progress);
      this.orient({yaw:view.yaw+tour.offset(point.yaw-view.yaw)*ease,pitch:view.pitch+(point.pitch-view.pitch)*ease});
      this.setZoom(zoom*(1+.16*ease));
    }
    if(!vr&&this.spin)this.spin(now);
    const camera=vr?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldPosition(group.position);
    const reading=vr&&!!this.ui.cards.point;
    if(this.card)this.card.visible=reading;
    if(reading&&this.videoDraw)this.videoDraw();
    let left,right,viewYaw;
    if(!vr){
      viewYaw=this.view().yaw;
      const a=viewYaw-(this.stops[this.index].heading||0);
      this.ui.compass.style.setProperty('--angle',-a+'deg');
    }
    for(const [i,point] of this.spots.entries()){
      const mesh=this.targets[i];
      mesh.visible=vr&&!reading;
      if(!vr && i>=this.points.length)continue;
      const azimuth=(point.yaw+this.base)*rad,pitch=point.pitch*rad,r=Math.cos(pitch)*distance;
      mesh.position.set(Math.sin(azimuth)*r,Math.sin(pitch)*distance,-Math.cos(azimuth)*r);
      if(vr){
        if(!mesh.userData.drawn){drawMarker(mesh,point.title);mesh.userData.drawn=true;}
        mesh.rotation.set(pitch,-azimuth,0,'YXZ');
        mesh.scale.setScalar(this.hover===mesh ? .82 : .7);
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
            pin.style.setProperty('--label-shift',clampLabel(p.x)+'vw');
          }
          if(y!==pin.py){pin.style.top=y+'%';pin.py=y;}
        }
      }
    }
    if(!vr){this.ui.edge(0,left);this.ui.edge(1,right);}
    group.updateMatrixWorld(true);
    this.fade.material.opacity=this.coverAt?progress:this.reveal?Math.max(0,1-(now-this.reveal)/290):0;
    this.fade.visible=this.fade.material.opacity>0;
  }
  hide(){
    if(!this.active)return;
    this.generation++;this.active=this.busy=false;this.pending=null;
    this.ui.cards.close();this.ui.show(false,false);
    this.ui.chrome=false;
    this.setZoom(this.homeZoom);
    this.ctx.raycontrol.deactivateState(stateName);
    this.group.parent?.remove(this.group);
  }
  dispose(){
    this.hide();this.ui.dispose();
    delete this.ctx.raycontrol.states[stateName];
    for(const mesh of this.group.children){
      mesh.material.map?.dispose();mesh.material.dispose();mesh.geometry.dispose();
    }
  }
}
