import * as THREE from 'three';
import {layoutFor,occupancy} from '../tools/collaboration/shared/meeting-seats.cjs';
import spatial from '../render-three/src/SpatialPanel.cjs';
import {texture} from './LobbySigns.js';
import {meetingFurniture} from './MeetingFurniture.js';

const up=new THREE.Vector3(0,1,0);
const boardId='surface:board:custom-museum-board';
const screenId='surface:browser:custom-museum-presentation';

export function lobbyMeeting(ctx,root,bind,meet,accent,detach=()=>{},clearCenter=()=>{}){
  let layout=layoutFor(),seats=layout.seats,pending=false,lastRevision=-1,disposed=false;
  let presenting=false,follow=false,lastSpeaker='',nextLook=0;
  const parts=[];
  const furniture={add(mesh){
    parts.push(mesh);root.add(mesh);
  }};
  function removeFurniture(){
    const maps=new Set();
    for(const mesh of parts.splice(0)){
      root.remove(mesh);detach(mesh);
      mesh.geometry.dispose();
      if(mesh.material.map)maps.add(mesh.material.map);
      mesh.material.dispose();
    }
    chairs.length=0;
    for(const map of maps)map.dispose();
  }
  let chairs=meetingFurniture(furniture,bind,accent,layout);
  const workshop=()=>ctx.workshop||ctx.studio?.workshop;
  const camera=ctx.camera,rig=ctx.cameraRig;
  let current=null,nextUpdate=0,available='';
  const map=texture(800,336,()=>{});
  const tablet=new THREE.Mesh(spatial.geometry(.69,.29,.026),spatial.material(map,{depthWrite:true,alphaTest:.2}));
  tablet.name='Mesa de trabajo';
  tablet.position.set(-2.42,.937,-.85);
  tablet.rotation.set(-.39,.69,0,'YXZ');
  root.add(tablet);bind(tablet,'sit');
  function resetTablet(){
    tablet.scale.setScalar(1);tablet.visible=true;
    const t=layout.tables[0];
    tablet.position.set(t.x,.937,t.z);
    tablet.rotation.set(-.39,.69,0,'YXZ');
  }
  function showPlaces(count){
    const team=current?.team,stamp=[team,count,seats.length].join('-');
    if(available===stamp)return;
    available=stamp;
    const g=map.image.getContext('2d');
    spatial.paint(g,800,336,{radius:32,fill:'#102231',stroke:'#b6cecc'});
    g.fillStyle='#f6fffe';g.font='bold 65px Segoe UI, sans-serif';
    g.fillText(team?'Vista de equipo':'Mesa de trabajo',45,98,550);
    g.fillStyle=accent;g.font='bold 49px Segoe UI, sans-serif';
    g.fillText((seats.length-count)+' / '+seats.length,624,94,140);
    spatial.round(g,40,147,720,148,28,team||count?'#9defd9':'#d2dae2');
    g.fillStyle='#102231';g.font='bold 62px Segoe UI, sans-serif';
    g.fillText(team?'Ver pantalla    →':count?'Sentarme    →':'Mesa completa',89,241,610);
    map.needsUpdate=true;
  }
  showPlaces(seats.length);
  function owners(studio,now){
    const plan=studio.room?.meeting;
    if(!plan)return occupancy(studio.room?.participants,studio.roomMedia?.received,now,seats);
    const taken=[];
    for(const [id,i] of Object.entries(plan.indices))if(i>=0)taken[i]={id};
    return taken;
  }
  // Only change the local view of the installed board. Its shared id, strokes,
  // editor transform, slide deck and presenter stream stay with the room.
  function dock(board,personal=current.personal){
    board.node.updateWorldMatrix(true,false);
    const frame=board.frame;
    frame.matrixAutoUpdate=false;
    const {seat,yaw}=current;
    const size=personal ? .42 : 1.06;
    const center=personal?new THREE.Vector3(seat.x-.89*Math.sin(yaw),1.42,seat.z-.89*Math.cos(yaw)):
      new THREE.Vector3(-4.79,1.82,-.85);
    frame.matrix.compose(center,new THREE.Quaternion().setFromAxisAngle(up,personal?yaw:Math.PI/2),
      new THREE.Vector3(size,size,personal?size:1));
    frame.matrix.premultiply(new THREE.Matrix4().getInverse(board.node.matrixWorld));
    frame.matrixWorldNeedsUpdate=true;
    frame.updateMatrixWorld(true);
  }
  function fit(){
    const {distance,zoom}=current;
    const angle=Math.tan(camera.fov*Math.PI/360);
    // Leave space for Studio's call toolbar below the palette on near seats.
    const vertical=current.board.deck.view.studio.room?.id ? .59 : .71;
    const next=current.team ? Math.min(zoom,angle*camera.aspect/.42)
      : Math.min(zoom,distance*angle*Math.min(vertical,camera.aspect/2.02));
    if(Math.abs(next-camera.zoom)>.0001){camera.zoom=next;camera.updateProjectionMatrix();}
  }
  function orient(yaw,pitch){
    if(current.xr){
      const matrix=ctx.renderer.xr.getCamera(camera).matrixWorld,e=matrix.elements;
      const delta=yaw-Math.atan2(e[8],e[10]);
      // Pivot about the actual tracked head, even away from the tracking origin.
      const offset=new THREE.Vector3().setFromMatrixPosition(matrix).sub(rig.position).applyAxisAngle(up,delta);
      rig.rotation.y+=delta;
      rig.position.set(current.seat.x,1.26,current.seat.z).sub(offset);
    }else{
      camera.rotation.set(pitch,yaw,0,'YXZ');
    }
    current.anchor=rig.position.clone();
    rig.updateWorldMatrix(true,true);ctx.resetCollisionPose?.();
  }
  function turn(team){
    if(!current)return;
    const {seat,yaw,pitch}=current;
    current.team=team;
    tablet.visible=team;
    if(team){
      const angle=seat.yaw===Math.PI/2?seat.yaw:seat.z>-.85?0:Math.PI;
      tablet.scale.setScalar(.65);
      tablet.position.set(seat.x+(seat.x<-2.42?.412:-.412)*Math.min(1,camera.aspect/.95),.874,-.85);
      if(seats.length>4)tablet.position.set(seat.x-.84*Math.sin(angle),.886,seat.z-.84*Math.cos(angle));
      tablet.rotation.set(-.65,angle,0,'YXZ');
      if(current.personal)dock(current.board,false);
      orient(angle,-.11);
    }else{
      if(current.personal)dock(current.board);
      orient(yaw,pitch);
    }
    lastSpeaker='';
    if(!current.xr)fit();
    nextUpdate=0;
  }
  // Commands are serialised on the server. A delayed response may arrive
  // after a newer membership poll or after the user has left the room.
  async function request(action,options={}){
    const studio=workshop()?.studio,room=studio?.room;
    if(!room?.meeting||pending||disposed)return;
    pending=true;
    try{
      const {meeting}=await studio.client.request('POST','/rooms/'+encodeURIComponent(room.id)+'/meeting',{action,...options});
      if(disposed||studio.room?.id!==room.id)return;
      if(meeting.revision>=studio.room.meeting.revision)studio.room.meeting=meeting;
    }catch(error){
      if(!disposed)studio.message(error.message);
    }finally{
      pending=false;
      if(!disposed&&studio.room?.id===room.id)reconcile(studio);
    }
  }
  function standClear(){
    const world=ctx.collisionWorld;
    if(!world?.canOccupyCapsule||ctx.room||ctx.desktopFlight)return;
    const eye=(ctx.vrMode&&ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(camera):camera).getWorldPosition(new THREE.Vector3());
    const test=eye.clone();test.y=1.67;
    const fits=()=>world.canOccupyCapsule(test,{radius:.25,height:1.65,eyeHeight:1.65});
    if(fits())return;
    for(let r=.34;r<7;r+=.32)for(let i=0;i<16;i++){
      test.x=eye.x+r*Math.sin(i*Math.PI/8);test.z=eye.z+r*Math.cos(i*Math.PI/8);
      if(!fits())continue;
      rig.position.x+=test.x-eye.x;rig.position.z+=test.z-eye.z;
      rig.updateWorldMatrix(true,true);ctx.resetCollisionPose?.();return;
    }
  }
  function reconcile(studio){
    const plan=studio.room?.meeting;
    if(!plan||pending||lastRevision===plan.revision)return;
    const next=layoutFor(plan.count,plan.mode),me=studio.client.user?.id,index=plan.indices[me];
    const changed=next.format!==layout.format||next.seats.length!==seats.length;
    if(next.clear!==layout.clear){
      clearCenter(next.clear);ctx.collisionWorld?.invalidate();
      if(!changed){
        layout=next;seats=layout.seats;
        if(!current)standClear();
      }
    }
    if(changed){
      leave(true,false);
      removeFurniture();
      layout=next;seats=layout.seats;
      chairs=meetingFurniture(furniture,bind,accent,layout);
      resetTablet();ctx.collisionWorld?.invalidate();nextUpdate=0;
      standClear();
    }
    if(current&&current.index!==index){leave(true,false);if(!(index>=0))standClear();}
    if(index>=0&&!current){
      sit(index,true);
      if(!current)return; // Wait for the board and scene to finish loading.
    }
    if(plan.presenter===me&&!presenting){
      const head=(ctx.vrMode&&ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(camera):camera).getWorldPosition(new THREE.Vector3());
      rig.position.x+=-4.22-head.x;rig.position.z+=.61-head.z;
      if(!ctx.vrMode)camera.rotation.set(0,-1.3,0,'YXZ');
      rig.updateWorldMatrix(true,true);ctx.resetCollisionPose?.();standClear();
    }
    presenting=plan.presenter===me;
    lastRevision=plan.revision;
  }
  function sit(index,confirmed=false){
    const w=workshop(),studio=w?.studio;
    if(!studio||current||ctx.drivingVehicle||studio.editor.active||ctx.room||w.gesture)return;
    const board=w.view.nodes.get(boardId),screen=w.view.nodes.get(screenId);
    if(!board?.deck||!board.node.visible)return studio.message('Activa la pizarra de la sala para usar la mesa.');
    const taken=owners(studio,performance.now()),me=studio.client.user?.id;
    const free=i=>!taken[i]||taken[i].id===me;
    if(index==null)index=(seats.length===4?[1,3,0,2]:seats.map((s,i)=>i)).find(free);
    if(!seats[index])return studio.message('Todos los puestos están ocupados.');
    if(!free(index))return studio.message('Este puesto está ocupado. Selecciona otra silla.');
    if(!confirmed&&studio.room?.meeting)return request('sit',{index});
    chairs[index].visible=false;
    ctx.collisionWorld?.invalidate(root);
    const seat=seats[index],{x,z}=seat,dx=x+4.79,dz=z+.85;
    const yaw=(Math.atan2(dx,dz-1.3)+Math.atan2(dx,dz+1.3))/2,distance=dx;
    const xr=!!(ctx.vrMode&&ctx.renderer.xr?.isPresenting);
    current={index,seat,board,screen,xr,distance,yaw,pitch:Math.atan2(.408,Math.hypot(dx,dz)),zoom:camera.zoom,flight:ctx.desktopFlight,
      base:rig.position.clone(),orientation:rig.quaternion.clone(),head:camera.position.clone(),
      look:camera.quaternion.clone(),bar:board.bar.mode,shown:screen?.frame.visible};
    if(seats.length>4){
      current.personal=true;current.yaw=seat.yaw;current.distance=2.20;current.pitch=.14;
    }
    ctx.input?.reset?.();ctx.desktopLook?.unlock?.();ctx.desktopFlight=false;
    if(!xr){
      rig.quaternion.set(0,0,0,1);rig.position.set(x,.002,z);
      camera.position.set(0,1.26,0);
    }
    turn(false);
    if(screen)screen.frame.visible=false;
    board.bar.setMode('open');if(!current.personal)dock(board);
    nextUpdate=0;
    if(!studio.room)studio.message('Elige Sala grupal para trabajar con otras personas.');
  }
  function leave(restore=true,notify=true){
    if(!current)return;
    const prev=current,{board,screen}=prev;current=null;
    resetTablet();nextUpdate=0;
    chairs[prev.index].visible=true;
    ctx.collisionWorld?.invalidate(root);
    if(screen)screen.frame.visible=prev.shown;
    board.frame.matrixAutoUpdate=true;
    board.frame.updateMatrix();board.frame.updateWorldMatrix(true,true);
    board.bar.setMode(prev.bar);
    const w=workshop();
    if(w?.selectedId===boardId&&w.mode!=='select')w.setMode('select');
    camera.zoom=prev.zoom;camera.updateProjectionMatrix();
    if(restore){
      rig.position.copy(prev.base);rig.quaternion.copy(prev.orientation);
      if(!prev.xr){camera.position.copy(prev.head);camera.quaternion.copy(prev.look);}
      ctx.desktopFlight=prev.flight;
    }else if(!ctx.vrMode&&!prev.xr)camera.position.y=prev.head.y;
    rig.updateWorldMatrix(true,true);ctx.resetCollisionPose?.();
    if(restore&&notify)standClear();
    if(notify)return request('stand');
  }
  function followVoice(studio,now){
    if(!follow||!current.team||current.xr||now<nextLook)return;
    const id=Array.from(studio.roomMedia?.speakers||[]).find(id=>id!==studio.client.user?.id);
    const speaker=seats[studio.room?.meeting?.indices[id]];
    if(!speaker||lastSpeaker===id)return;
    const yaw=Math.atan2(current.seat.x-speaker.x,current.seat.z-speaker.z);
    orient(yaw,-.08);
    tablet.position.set(current.seat.x-.84*Math.sin(yaw),.886,current.seat.z-.84*Math.cos(yaw));
    tablet.rotation.set(-.65,yaw,0,'YXZ');
    lastSpeaker=id;nextLook=now+1400;
  }
  function tick(inHall){
    const w=workshop(),studio=w?.studio;
    if(!studio||!inHall)return leave(false);
    if(!studio.editor.active&&!w.gesture)reconcile(studio);
    if(current){
      const {xr,anchor,board}=current;
      if(xr!==!!(ctx.vrMode&&ctx.renderer.xr?.isPresenting))return leave(false);
      if(studio.editor.active||w.view.nodes.get(boardId)!==board||!board.node.visible)return leave();
      if(Math.hypot(rig.position.x-anchor.x,rig.position.z-anchor.z)>.12)return leave(false);
      if(!xr){
        if(Math.hypot(camera.position.x,camera.position.z)>.12)return leave(false);
        camera.position.y=1.26;fit();
      }
    }
    const now=performance.now();if(now<nextUpdate)return;
    nextUpdate=now+250;
    const taken=owners(studio,now);
    showPlaces(seats.filter((s,i)=>!taken[i]&&current?.index!==i).length);
    if(!current)return;
    followVoice(studio,now);
    const owner=taken[current.index];
    if(owner&&owner.id<studio.client.user?.id){
      leave();studio.message('Otro participante ocupó este puesto. Elige otra silla.');return;
    }
    const deck=current.board.deck,stream=deck.presentation?.element;
    if(stream!==current.stream){
      current.stream=stream;
      if(stream&&!deck.active&&w.mode==='select')deck.act('screen');
    }
  }
  return {get seat(){return current?.seat;},get team(){return current?.team;},
    get expanded(){return layout.clear;},get layout(){return layout;},get presenting(){return presenting;},
    get following(){return follow;},toggleFollow(){follow=!follow;if(current)turn(true);},
    change:()=>request('change'),present:()=>request(presenting?'stand':'present'),
    configure:(mode,limit)=>request('configure',{mode,limit}),
    sit,turn,meet,tick,leave,dispose(){disposed=true;leave(true,false);removeFurniture();}};
}
