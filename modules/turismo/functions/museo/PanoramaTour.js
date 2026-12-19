import * as THREE from 'three';
import bindDesktopPanelPointer from '../../../../packages/render-three/src/DesktopPanelPointer.cjs';
import PanoramaNavigation from '../../../../packages/navigation-ui/PanoramaNavigation.js';
import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';

const rad = Math.PI / 180;
const distance = 2.6;
const stateName = 'panorama-tour';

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
  pen.clearRect(0,0,512,320);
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
  } else {
    const sign=action==='next'?1:-1;
    for(const dy of [-17,17]){
      pen.moveTo(217,108+dy+sign*14);pen.lineTo(256,108+dy-sign*14);pen.lineTo(295,108+dy+sign*14);
    }
  }
  pen.stroke();
  pen.font='bold 42px system-ui,sans-serif';pen.textAlign='center';pen.textBaseline='middle';
  const width=Math.min(500,pen.measureText(label).width+56);
  pen.fillStyle='#08212bed';pen.beginPath();
  if(pen.roundRect)pen.roundRect(256-width/2,220,width,82,39);
  else pen.rect(256-width/2,220,width,82);
  pen.fill();pen.fillStyle='#f4fffc';pen.fillText(label,256,259,width-34);
  map.needsUpdate=true;
}

export default class PanoramaTour {
  constructor(ctx,{navigate,exit,unlock,blocked,notice}) {
    this.ctx=ctx;this.navigate=navigate;this.leave=exit;this.blocked=blocked;this.notice=notice;
    this.active=false;this.busy=false;this.generation=0;

    this.group=new THREE.Group();
    this.group.name='Recorrido panorámico';
    Object.assign(this.group.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
    this.ui=new PanoramaNavigation({unlock,move:i=>this.move(i),exit:()=>this.exit()});
    this.targets=[];
    this.direction=new THREE.Vector3();
    this.state=ctx.raycontrol.addState(stateName,{
      panoramaTour:true,controller:'both',raycaster:true,colliderMesh:this.targets,
      consumeSelect:true,captureSelect:true,
      isSelectable:hit=>this.ready && hit.object.visible && this.group.visible,
      onHover:hit=>{this.hover=hit.object;},
      onHoverLeave:hit=>{if(this.hover===hit?.object)this.hover=null;},
      onSelectEnd:hit=>this.choose(hit.object)
    });
    this.entry={planes:this.targets,active:false};
    this.unbind=bindDesktopPanelPointer(ctx,[this.entry],()=>this.ready,{
      whenLocked:true,
      stroke:(entry,hit,controller,start)=>{
        let valid=true;
        return {
          move:(next,e)=>{
            if(next?.object!==hit.object || Math.hypot(e.clientX-start.clientX,e.clientY-start.clientY)>12)valid=false;
          },
          end:cancelled=>{if(valid&&!cancelled)this.choose(hit.object);}
        };
      }
    });
  }

  get ready(){return this.active && !this.busy && !this.blocked();}
  choose(mesh) {
    if(!this.ready)return;
    const action=mesh.userData.panoramaAction;
    if(action==='exit')this.exit();
    else this.move(tour.link(this.index,action==='next'?1:-1,this.stops.length));
  }
  exit() {
    if(this.ready)this.leave();
  }
  async move(index) {
    if(!this.ready || !this.stops[index] || index===this.index)return;
    const generation=this.generation;
    this.busy=true;this.ui.show(!this.ctx.vrMode,true);
    try {await this.navigate(index);}
    catch(error){if(generation===this.generation)this.notice(error.message || 'No se pudo abrir la imagen.');}
    finally {if(generation===this.generation){this.busy=false;this.coverAt=0;}}
  }
  bearing() {
    const {ctx,direction}=this;
    const camera=ctx.vrMode?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldDirection(direction);
    return Math.atan2(direction.x,-direction.z);
  }
  async cover() {
    if(!this.active || !this.busy || matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    this.coverAt=performance.now();
    await new Promise(resolve=>setTimeout(resolve,140));
  }
  show(stops,index,parent=this.ctx.scene,heading=this.bearing()) {
    this.coverAt=0;
    this.generation++;
    this.active=true;this.busy=false;this.hover=null;
    this.stops=stops;this.index=index;this.heading=heading;
    this.ui.set(stops,index);
    if(!this.targets.length){
      for(const action of ['prev','next','exit']){
        const mesh=marker(action);
        this.targets.push(mesh);this.group.add(mesh);
      }
      ['Anterior','Siguiente','Salir'].forEach((label,i)=>drawMarker(this.targets[i],label));
      this.fade=new THREE.Mesh(new THREE.SphereBufferGeometry(1,12,8),new THREE.MeshBasicMaterial({
        side:THREE.BackSide,color:0x05161e,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
      }));
      this.fade.renderOrder=20001;this.fade.raycast=()=>{};this.group.add(this.fade);
    }
    this.reveal=matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : performance.now();
    const [prev,next,exit]=this.targets;
    const stop=stops[index], a=tour.offset((stop.yaw??12)-(stop.heading??0));
    next.userData.angles=[a,stop.pitch??-10];
    prev.userData.angles=[a<0?12:-12,-10];
    // A custom hotspot can coincide with the usual headset exit position.
    exit.userData.angles=[Math.abs(a)<20 && Math.abs(next.userData.angles[1]+30)<16 ? (a<0?25:-25) : 0,-30];
    if(this.group.parent!==parent)parent.add(this.group);
    this.ctx.raycontrol.activateState(stateName);
    this.tick();
  }
  tick() {
    if(!this.active)return;
    const {ctx,group}=this,vr=ctx.vrMode;
    const visible=!this.blocked();
    if(visible && !ctx.raycontrol.currentStates.includes(this.state))ctx.raycontrol.activateState(stateName);
    this.ui.show(!vr && visible,this.busy);
    group.visible=visible;
    this.entry.active=visible&&!this.busy;
    if(!visible)return;
    const camera=vr?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldPosition(group.position);
    const scale=vr ? .72 : Math.min(.88,2*distance*Math.tan(camera.fov*rad/2)*Math.min(.2,camera.aspect*.37)/camera.zoom);
    for(const mesh of this.targets){
      const [yaw,pitch]=mesh.userData.angles;
      mesh.visible=vr || mesh.userData.panoramaAction!=='exit';
      if(!mesh.visible)continue;
      const azimuth=yaw*rad+this.heading, horizontal=Math.cos(pitch*rad)*distance;
      mesh.position.set(Math.sin(azimuth)*horizontal,Math.sin(pitch*rad)*distance,-Math.cos(azimuth)*horizontal);
      mesh.rotation.set(pitch*rad,-azimuth,0,'YXZ');
      mesh.scale.setScalar(scale*(this.hover===mesh?1.08:1));
    }
    group.updateMatrixWorld(true);
    const now=performance.now();
    this.fade.material.opacity=this.coverAt ? Math.min(1,(now-this.coverAt)/140) :
      this.reveal ? Math.max(0,1-(now-this.reveal)/280) : 0;
    this.fade.visible=this.fade.material.opacity>0;
  }
  hide() {
    if(!this.active)return;
    this.generation++;this.active=this.busy=this.entry.active=false;
    this.ui.show(false,false);
    this.ctx.raycontrol.deactivateState(stateName);
    this.group.parent?.remove(this.group);
  }
  dispose() {
    this.hide();this.unbind?.();this.ui.dispose();
    delete this.ctx.raycontrol.states[stateName];
    for(const mesh of this.group.children){
      mesh.material.map?.dispose();mesh.material.dispose();mesh.geometry.dispose();
    }
  }
}
