import * as T from 'three';
import {roomKit,canvasMap,V} from './RoomKit.js';
import {anatomyStudio} from './AnatomyStudio.js';
import {previewOrgan} from './OrganModel.js';
import {organs} from './functions/anatomia/catalog.js';
import {hospitalRoom} from './Hospital.js';

const X=36;
function release(group){
  const garbage=new Set();
  group.traverse(m=>{
    if(m.geometry)garbage.add(m.geometry);
    if(m.material){
      garbage.add(m.material);
      if(m.material.map)garbage.add(m.material.map);
    }
  });
  for(const entry of garbage)entry.dispose();
}
function drawPanel(face,model,compact){
  const map=face.material.map,g=map.image.getContext('2d'),W=1280,H=(compact?460:260)+(model.rows.length>3?64:0);
  const buttons=face.userData.controls=[];
  if(map.image.height!==H)map.image.height=H;
  g.clearRect(0,0,W,H);
  function rect(x,y,w,h,r,fill){
    g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();
  }
  rect(1,1,W-2,H-2,34,'#0a1f2afa');g.lineWidth=2;g.strokeStyle='#799ba7';g.stroke();
  const {title,description,rows}=model;
  function label(text,x,y,max,size,tint,center=false){
    g.textAlign=center?'center':'left';g.textBaseline='middle';
    g.fillStyle=tint;g.font='600 '+size+'px Segoe UI, sans-serif';g.fillText(text,x,y,max);
  }
  const top=compact?178:94;
  label(title,30,compact?38:28,W-260,compact?48:32,'#7fe8d9');
  if(compact){
    let line='',y=95;
    g.font='600 38px Segoe UI, sans-serif';
    for(const word of description.split(' ')){
      if(y===95&&g.measureText(line+word).width>W-50){
        label(line,30,y,W-60,38,'#f3faff');y+=46;line='';
      }
      line+=word+' ';
    }
    label(line,30,y,W-60,38,'#f3faff');
  }else label(description,30,67,W-60,26,'#f3faff');
  function button([id,text,on],x,y,w,h){
    buttons.push({x,y,w,h,id});
    rect(x,y,w,h,16,on?'#85e8d8':'#213e50');
    label(text,x+w/2,y+h/2,w-22,compact?43:30,on?'#072b31':'#f3fbff',true);
  }
  button(['exit','← Sala'],W-210,12,182,compact?60:40);
  const step=(H-top-12)/rows.length;
  rows.forEach((row,j)=>{
    const w=(W-40)/row.length;
    row.forEach((b,i)=>button(b,26+i*w,top+j*step,w-12,step-6));
  });
  map.needsUpdate=true;
}
export function createWing(ctx,parent,bind,detach,activate,activities,mounts){
  const previews=new AbortController();
  for(const [i,id] of ['cuerpo','corazon'].entries()){
    const piece=parent.children.find(m=>m.userData.exhibitId===id);
    if(!piece)continue;
    previewOrgan(piece,organs[i===0?1:0],mounts[i].yaw,previews.signal).catch(error=>{
      if(!previews.signal.aborted)console.warn('Vista previa de salud',error);
    });
  }
  let anchor,room,kit,app,face,abort,route,compact,last,ready,error;
  const point=V(),rot=new T.Quaternion();
  function changed(teleport=true){
    ctx.collisionWorld?.invalidate();if(teleport)ctx.teleport?.refreshSurfaces?.();
  }
  function close(){
    if(!room)return;
    abort.abort();
    for(const m of kit.bindings.keys())detach(m);
    parent.remove(room);release(room);
    room=kit=app=face=route=null;changed();
  }
  function viewpoint(){
    const hospital=route==='hospital';
    return {id:'clinic',position:[X,hospital?.888:1.53,0],distance:hospital?3.65:3.1,yaw:hospital?.605:0};
  }
  function place(target=viewpoint()){
    anchor=target;
    const {position:[cx,y,cz],distance:d,yaw}=target;
    const x=cx+Math.sin(yaw)*d,z=cz+Math.cos(yaw)*d;
    const rig=ctx.cameraRig;
    ctx.input?.reset();ctx.resetCollisionPose?.();
    rig.quaternion.set(0,0,0,1);rig.updateWorldMatrix(true,true);
    if(ctx.vrMode){
      const e=ctx.renderer.xr.getCamera(ctx.camera).matrixWorld.elements;
      rig.rotation.y=yaw-Math.atan2(e[8],e[10]);rig.updateWorldMatrix(true,true);
      const eye=ctx.teleport.headPosition();
      rig.position.x+=x-eye.x;rig.position.z+=z-eye.z;
      rig.position.y=ctx.xrReferenceSpaceType==='local'?1.65:0;
    }else{
      rig.position.set(x,.002,z);ctx.camera.position.set(0,1.65,0);
      ctx.camera.rotation.set(Math.atan2(y-1.65,d),yaw,0,'YXZ');
    }
    rig.updateWorldMatrix(true,true);
  }
  function refresh(){
    if(!face)return;
    drawPanel(face,ready?app.panel():{
      title:error?'Modelo no disponible':'Preparando la sala',
      description:error?'Comprueba la conexión e inténtalo de nuevo.':'Cargando geometría y materiales 3D…',
      rows:error?[[['retry','Reintentar']]]:[]
    },compact);
  }
  function open(id){
    close();
    route=id;anchor=viewpoint();ready=error=false;last=performance.now();compact=null;
    room=new T.Group();room.position.x=X;room.name='Ala clínica';parent.add(room);
    kit=roomKit(room,bind);abort=new AbortController();
    const {signal}=abort;
    const map=canvasMap(1280,260);
    map.generateMipmaps=false;map.minFilter=T.LinearFilter;map.anisotropy=1;
    face=kit.pick(kit.panel(room,map,0,0,0,1,1,true),'panel');
    face.name='Consola clínica';face.renderOrder=950;
    face.material.depthTest=false;
    const options={signal,refresh,place,invalidate:changed,can:id=>activities.some(a=>a.id===id)};
    kit.shell(id==='hospital');
    const build=id==='hospital'?hospitalRoom:anatomyStudio;
    Promise.resolve(build(kit,options,id)).then(instance=>{
      if(signal.aborted)return;
      app=instance;ready=true;room.userData.ready=true;
      tick();changed();refresh();
    }).catch(e=>{if(!signal.aborted){console.error(e);error=true;refresh();}});
    tick();changed();
  }
  function tick(){
    if(!room)return;
    const now=performance.now(),dt=Math.min(.1,(now-last)/1000);last=now;
    const {camera,vrMode}=ctx;
    const mobile=!vrMode&&camera.aspect<1.08;
    if(mobile!==compact){compact=mobile;refresh();}
    if(vrMode){
      // Fixed world panel within reach of both controller rays. Never lock to the headset.
      const {yaw,distance,position}=anchor;
      face.position.set(position[0]-X+Math.sin(yaw)*(distance-1.07),.975,position[2]+Math.cos(yaw)*(distance-1.07));
      face.rotation.set(-.44,yaw,0,'YXZ');face.material.depthTest=true;
      face.scale.set(1.44,1.44*face.material.map.image.height/1280,1);
    }else{
      const d=.72,h=2*d*Math.tan(camera.fov*Math.PI/360)/camera.zoom;
      const w=h*Math.min(compact?.95*camera.aspect:Math.min(.66*camera.aspect,.99),1.12);
      const ph=w*face.material.map.image.height/1280;
      point.set(0,-h*(compact?.235:.42)+ph/2,-d);
      camera.localToWorld(point);face.position.copy(room.worldToLocal(point));
      camera.getWorldQuaternion(rot);face.quaternion.copy(rot);
      face.scale.set(w,ph,1);face.material.depthTest=false;
    }
    app?.tick(dt,compact,vrMode);
    room.updateMatrixWorld(true);
  }
  function action({object,uv}){
    const key=kit?.bindings.get(object);
    if(key!=='panel')return key;
    if(!uv)return;
    const {width,height}=face.material.map.image;
    const a=uv.x*width,b=(1-uv.y)*height;
    return face.userData.controls.find(({x,y,w,h})=>a>=x&&a<=x+w&&b>=y&&b<=y+h)?.id;
  }
  function perform(id){
    if(!room)return;
    if(id==='exit'){
      if(ctx.hallModules)return activate('lobby');
      close();place({position:[0,1.5,0],distance:4.4,yaw:0});return;
    }
    if(id==='retry')return open(route);
    if(id.startsWith('visit:'))return activate(id.slice(6));
    app?.perform(id);refresh();
  }
  function drag(hit,event){
    const id=action(hit),owner=app;
    if(!id?.startsWith('part:')||!owner?.rotate)return;
    let x=event.clientX,y=event.clientY,travel=0;
    return {move(_,e){
      if(owner!==app)return;
      const locked=!!document.pointerLockElement;
      const dx=locked?e.movementX:e.clientX-x,dy=locked?e.movementY:e.clientY-y;
      x=e.clientX;y=e.clientY;travel+=Math.abs(dx)+Math.abs(dy);
      if(travel>4)owner.rotate(dx*.011,dy*.011);
    },end(cancel){if(owner===app&&!cancel&&travel<=4)perform(id);}};
  }
  return {open,close,place,viewpoint,tick,action,perform,drag,dispose(){previews.abort();close();}};
}
