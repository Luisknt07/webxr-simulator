import {thumb} from './CloudMotion.mjs';
import * as THREE from 'three';
import {VRButton} from './VRButton.js';
import cloud from '../../project-model/shared/point-cloud.cjs';

const V=THREE.Vector3,Q=THREE.Quaternion,up=new V(0,1,0);
const yaw=q=>new THREE.Euler().setFromQuaternion(q,'YXZ').y;
const axis=v=>Math.abs(v||0)>.2?Math.sign(v)*(Math.min(Math.abs(v),1)-.2)/.8:0;
const width=1.25,height=.217;

// Each scan owns a WebGL context. Enter only from a gesture in its viewer;
// do not borrow the underlying room session, rig, controllers or listeners.
export function mountCloudXR(engine,ui){
  if(!window.isSecureContext||!navigator.xr?.isSessionSupported)return;
  const {renderer}=engine;
  const button=VRButton.createButton(renderer,event=>{
    if(event==='sessionStarted'){
      if(engine.closed){renderer.xr.getSession()?.end().catch(()=>{});return;}
      const visit=new CloudXR(engine,ui);
      visit.start();
    }else engine.xr?.finish();
  },()=>{
    if(engine.closed||!ui.ready())return 'Espera a que se abra la captura.';
    ui.director?.close();
    if(engine.settings.indoor&&!engine.flying&&!engine.stand())return 'Selecciona una posición libre de la planta antes de entrar en RV.';
    return true;
  },
  {enterLabel:'RV',exitLabel:'Salir RV',retryLabel:'Reintentar RV'});
  button.className='scan-xr';
  button.setAttribute('aria-label','Realidad virtual');
  button.removeAttribute('style');
  return button;
}

class CloudXR {
  constructor(engine,ui){
    this.engine=engine;this.ui=ui;
    this.rig=new THREE.Group();
    this.eye=new THREE.PerspectiveCamera();
    this.rig.add(this.eye);
    this.session=engine.renderer.xr.getSession();
    this.pointed=new Map();this.rays=new Set();
    this.select=e=>{
      if(!this.tracked||e.inputSource?.targetRayMode==='tracked-pointer'&&!this.rays.has(e.inputSource))return;
      const index=this.pointed.get(e.inputSource);
      if(index!=null){this.dwellFired=true;this.activate(index);}
      else if(!this.ui.media?.cards.point)this.ui.step(1);
    };
    this.previous=()=>{
      if(!this.tracked)return;
      if(this.ui.media?.cards.point)this.ui.media.close();
      else this.ui.step(-1);
    };
    this.trackingReset=()=>{
      this.eyes=null;this.engine.gaussians?.axis.setScalar(0);
      this.tracked=false;this.lastHead=null;this.dwell=null;this.dwellFired=false;
      this.pointed.clear();this.rays.clear();this.engine.drive.reset();
      this.engine.recording?.pause('seguimiento');this.waitForNeutral=true;
    };
  }
  start(){
    const e=this.engine,xr=e.renderer.xr;
    // A named stop can still be in transit when the headset opens. Resolve
    // it against the headset clearance before the first proximity update.
    const destination=e.motion?.destination;
    this.ui.media?.close();this.ui.enterWalk();e.xr=this;this.ui.stop();e.motion=null;e.clearMovement();e.control.enabled=false;
    e.bodySize(true);
    if(e.onFoot&&e.plan)e.stand();
    this.scale=e.contacts.scale;
    this.desktopFov=e.camera.fov;
    e.camera.fov=122;e.camera.zoom=1;e.camera.aspect=1.35;e.camera.updateProjectionMatrix();
    // Points and saved views are normalized. Head, IPD and controller poses
    // remain in metres, with an unscaled camera rig for the stereo renderer.
    e.content.scale.setScalar(this.scale);
    e.limit=Math.min(e.baseLimit,cloud.budget(e.settings.detail,true));
    e.scene.add(this.rig);this.makePanel();
    this.session.updateRenderState({depthNear:.035,depthFar:Math.max(200,this.scale*32)});
    this.session.addEventListener('visibilitychange',this.trackingReset);
    this.session.addEventListener('select',this.select);
    this.session.addEventListener('squeeze',this.previous);
    this.space=xr.getReferenceSpace();
    this.space.addEventListener?.('reset',this.trackingReset);
    if(!destination||!e.onFoot||!e.navigate(destination))this.jump(e.pose());
    xr.enabled=true;
    xr.setAnimationLoop((time,frame)=>{
      if(!frame||e.closed||e.xr!==this)return;
      try{e.tick(time,frame);}
      catch(error){
        this.ui.error(error.message);this.exit();
      }
    });
  }
  jump(view){
    const e=this.engine;
    e.camera.position.fromArray(view.pos);
    this.heading=Math.atan2(view.pos[0]-view.target[0],view.pos[2]-view.target[2]);
    this.distance=Math.max(.01,e.camera.position.distanceTo(new V().fromArray(view.target)));
    e.drive.reset();this.lastHead=null;this.recenter=true;this.panelYaw=null;
    e.dirty=e.replan=true;
  }
  makePanel(){
    const canvas=document.createElement('canvas');canvas.width=1152;canvas.height=200;
    this.g=canvas.getContext('2d');
    const map=new THREE.CanvasTexture(canvas);map.minFilter=THREE.LinearFilter;map.generateMipmaps=false;
    this.panel=new THREE.Mesh(new THREE.PlaneBufferGeometry(width,height),
      new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false}));
    this.panel.renderOrder=1001;
    this.cursor=new THREE.Mesh(new THREE.CircleBufferGeometry(.009,20),
      new THREE.MeshBasicMaterial({color:0xffbd54,transparent:true,depthTest:false,depthWrite:false}));
    this.cursor.renderOrder=1002;this.panel.add(this.cursor);this.engine.scene.add(this.panel);
  }
  actions(){
    const extra=this.ui.media?.xrActions()||[];
    this.extraCount=0;
    if(this.ui.media?.cards.point)return [...extra,['Salir RV',()=>this.exit()]];
    const options=[['Inicio',()=>this.ui.home()]];
    if(this.engine.settings.views.length>1)options.push(['‹ Anterior',()=>this.ui.step(-1)],['Siguiente ›',()=>this.ui.step(1)]);
    const group=this.ui.group;
    if(group?.roomId&&(group.guide||group.host))extra.push([group.host?(group.leading?'Dejar guía':'Guiar'):(group.following?'Explorar':'Seguir'),()=>group.toggle()]);
    if(group?.hasCard())extra.push(['Ver ficha',()=>group.openCard()]);
    extra.unshift([this.engine.flying?'Caminar':'Volar',()=>{if(!this.ui.flight())this.engine.nextNotice=performance.now()+1800;}]);
    const sim=this.engine.simulation;
    if(sim?.track&&!sim.hidden){
      const button=[sim.playing?'Pausar':'Animar',()=>{group?.release();sim.toggle();}];
      if(extra.length<4)extra.unshift(button);else options.push(button);
    }
    // Keep the gaze targets for previous/next stationary as media change.
    this.extraCount=extra.length;
    options.push(['Salir RV',()=>this.exit()],...extra);
    return options;
  }
  activate(i){
    if(i<0)this.ui.media?.show(-i-1,true);
    else this.actions()[i]?.[1]();
  }
  target(origin,dir,count){
    const menu=this.ray(origin.clone(),dir.clone(),count);
    if(menu!=null||this.ui.media?.cards.point)return menu;
    const marker=this.engine.exhibits?.ray(origin,dir);
    if(marker!=null)return -1-marker;
  }
  drawPanel(items,focus,now){
    const caption=now<this.engine.nextNotice?'Paso bloqueado':this.ui.name();
    const key=JSON.stringify([caption,items.map(i=>i[0]),focus]);
    if(this.painted===key)return;
    this.painted=key;
    const g=this.g,n=items.length-this.extraCount,available=1152-236*this.extraCount;
    g.clearRect(0,0,1152,200);g.fillStyle='#071e2dec';g.fillRect(0,0,1152,200);
    g.font='bold 40px sans-serif';g.fillStyle='#ffffff';g.textAlign='center';g.fillText(caption,available/2,54,available-36);
    items.forEach(([label],i)=>{
      const above=i>=n,w=above?236:1152/n,x=above?available+236*(i-n):i*w;
      g.fillStyle=i===focus?'#95fadc':'#1f4757';g.fillRect(x+7,above?6:80,w-14,above?66:110);
      g.fillStyle=i===focus?'#092b30':'#ffffff';g.font='bold 35px sans-serif';
      g.fillText(label,x+w/2,above?50:148,w-30);
    });
    this.panel.material.map.needsUpdate=true;
  }
  ray(origin,dir,count){
    const inv=this.panel.quaternion.clone().inverse();
    origin.sub(this.panel.position).applyQuaternion(inv);
    dir.applyQuaternion(inv);
    if(dir.z>=-.001||origin.z<=0)return;
    origin.addScaledVector(dir,-origin.z/dir.z);
    const x=origin.x/width+.5,y=.5-origin.y/height;
    if(x<0||x>=1)return;
    const n=count-this.extraCount;
    let index;
    if(y>=.4&&y<=.95)index=Math.floor(x*n);
    else if(y>=.03&&y<=.36&&x*1152>=1152-236*this.extraCount)
      index=count-Math.ceil((1-x)*1152/236);
    else return;
    this.cursor.position.set(origin.x,origin.y,.003);this.cursor.visible=true;
    return index;
  }
  inputs(frame,orientation,now){
    const {panel,rig}=this;
    const items=this.actions();
    this.pointed.clear();this.rays.clear();this.cursor.visible=false;
    // Leave the menu stationary for head-only pointing. Reanchor only when
    // the user turns away, teleports, or explicitly turns with a stick.
    const heading=yaw(orientation);
    if(this.panelYaw==null||Math.cos(heading-this.panelYaw)<.42)this.panelYaw=heading;
    panel.quaternion.setFromEuler(new THREE.Euler(-.37,this.panelYaw,0,'YXZ'));
    panel.position.set(0,0,-1.38).applyQuaternion(panel.quaternion).add(this.head);
    this.engine.exhibits?.update(now);
    let focus,tracked=false;
    for(const source of this.session.inputSources){
      if(!source.targetRaySpace||source.targetRayMode==='gaze')continue;
      const pose=frame.getPose(source.targetRaySpace,this.space);
      if(!pose)continue;
      this.rays.add(source);
      const origin=new V().copy(pose.transform.position).applyQuaternion(rig.quaternion).add(rig.position);
      const dir=new V(0,0,-1).applyQuaternion(pose.transform.orientation).applyQuaternion(rig.quaternion);
      const hit=this.target(origin,dir,items.length);
      tracked=true;
      if(hit!=null){this.pointed.set(source,hit);focus=hit;}
    }
    if(!tracked){
      const index=this.target(this.head,new V(0,0,-1).applyQuaternion(orientation),items.length);
      if(index!=null){
        focus=index;
        for(const source of this.session.inputSources)this.pointed.set(source,index);
        if(this.dwell!==index){this.dwell=index;this.since=now;}
        const ratio=this.dwellFired?0:Math.max(0,(now-this.since)/1400);
        this.cursor.scale.setScalar(1+ratio);
        if(ratio>=1){this.dwellFired=true;this.activate(index);}
      }
    }
    if(tracked||focus==null){this.dwell=null;this.dwellFired=false;this.cursor.scale.setScalar(1);}
    this.engine.exhibits?.highlight(focus<0?-1-focus:undefined);
    this.drawPanel(items,focus,now);
    this.ui.media?.drawXR(panel,now,this);
  }
  step(frame,dt,now){
    const visible=!this.session.visibilityState||this.session.visibilityState==='visible';
    const pose=visible&&frame.getViewerPose(this.space);
    if(!pose?.views?.length){this.trackingReset();return false;}
    // A jump clears the physical delta, but does not disconnect a controller.
    this.tracked=true;
    const e=this.engine,rig=this.rig,raw=new V().copy(pose.transform.position);
    const local=new Q().copy(pose.transform.orientation);
    if(this.recenter){
      this.recenter=false;rig.rotation.y=this.heading-yaw(local);
    }
    let side=0,forward=0,turn=0,rise=0;
    for(const input of this.session.inputSources){
      const axes=input.gamepad?.axes;
      if(!axes||axes.length<2)continue;
      const x=axis(axes[axes.length-2]),y=axis(axes[axes.length-1]);
      if(input.handedness==='right'){turn=x;rise=-y;}
      else{const stick=thumb(axes[axes.length-2],-axes[axes.length-1],.16);side=stick.x;forward=stick.y;}
    }
    // The right stick controls one axis per gesture. A diagonal snap
    // must never change altitude, even as the thumb returns to centre.
    if(this.ui.media?.cards.point)this.waitForNeutral=true;
    else if(!side&&!forward&&!turn&&!rise)this.waitForNeutral=false;
    if(this.waitForNeutral){
      side=forward=turn=rise=0;e.drive.reset();
    }
    if(Math.max(Math.abs(turn),Math.abs(rise))<.25)this.latch=false;
    if(Math.abs(turn)>.6&&Math.abs(turn)>Math.abs(rise)&&!this.latch){
      this.latch=true;this.panelYaw=null;rig.rotation.y-=Math.sign(turn)*Math.PI/6;
    }
    if(this.latch||Math.abs(turn)>=Math.abs(rise)||!e.flying)rise=0;
    const orientation=rig.quaternion.clone().multiply(local);
    if(this.lastHead){
      const physical=raw.clone().sub(this.lastHead).applyQuaternion(rig.quaternion);
      if(physical.lengthSq()<1&&physical.lengthSq()>1e-12)e.travel(physical.divideScalar(this.scale),true);
    }
    this.lastHead=raw;
    if(forward||side||rise||e.drive.moving){
      if(forward||side||rise)e.interrupt();
      const stride=new V(side,rise,-forward).clampLength(0,1).applyAxisAngle(up,yaw(orientation));
      e.travel(e.drive.step(stride.multiplyScalar((e.settings.indoor?.speed||1.65)/this.scale),dt,true));
    }
    this.head=e.camera.position.clone().multiplyScalar(this.scale);
    // lastHead stays in tracking space. Rotating it in place would feed
    // the snap turn back as a physical step on every subsequent frame.
    rig.position.copy(raw).applyQuaternion(rig.quaternion).negate().add(this.head);
    e.camera.quaternion.copy(orientation);
    e.control.target.set(0,0,-this.distance).applyQuaternion(orientation).add(e.camera.position);
    this.inputs(frame,orientation,now);
    const layer=this.session.renderState.baseLayer;
    this.eyes=Array.from(pose.views,v=>{
      const m=v.transform.inverse.matrix;
      const axis=new V(m[2],m[6],m[10]).applyQuaternion(rig.quaternion).normalize();
      return {axis:axis.toArray(),density:layer.getViewport(v).height*v.projectionMatrix[5]*.5*this.scale};
    });
    this.density=this.eyes[0].density;
    e.replan=true;
    return true;
  }
  exit(){
    if(this.exiting)return;
    this.exiting=true;
    this.session.end().catch(()=>{this.exiting=false;});
  }
  finish(){
    const e=this.engine;
    if(e.xr!==this)return;
    this.ui.media?.close();this.ui.media?.releaseBoard();
    e.xr=null;e.gaussians?.stereo(null);e.clearMovement();
    this.session.removeEventListener('visibilitychange',this.trackingReset);
    this.session.removeEventListener('select',this.select);
    this.session.removeEventListener('squeeze',this.previous);
    this.space.removeEventListener?.('reset',this.trackingReset);
    e.renderer.xr.setAnimationLoop(null);e.renderer.xr.enabled=false;
    e.scene.remove(this.panel);e.scene.remove(this.rig);
    this.panel.material.map.dispose();
    for(const part of [this.panel,this.cursor]){part.geometry.dispose();part.material.dispose();}
    e.limit=e.baseLimit;e.content.scale.setScalar(1);
    e.camera.fov=this.desktopFov;e.control.enabled=!e.walking;
    if(!e.closed)requestAnimationFrame(()=>{
      if(e.closed||e.xr)return;
      e.bodySize(false);
      if(e.settings.indoor&&e.onFoot)e.stand();
      e.size();e.control.update();e.dirty=e.replan=true;
    });
  }
}
