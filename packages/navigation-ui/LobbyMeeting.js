import * as THREE from 'three';
import {seats,occupancy} from '../tools/collaboration/shared/meeting-seats.cjs';
import spatial from '../render-three/src/SpatialPanel.cjs';
import {texture} from './LobbySigns.js';
import {meetingFurniture} from './MeetingFurniture.js';

const up=new THREE.Vector3(0,1,0);
const boardId='surface:board:custom-museum-board';
const screenId='surface:browser:custom-museum-presentation';

export function lobbyMeeting(ctx,root,bind,meet,accent){
  meetingFurniture(root,bind,accent);
  const workshop=()=>ctx.workshop||ctx.studio?.workshop;
  const camera=ctx.camera,rig=ctx.cameraRig;
  let current=null,nextUpdate=0,available='';
  const map=texture(800,336,()=>{});
  const tablet=new THREE.Mesh(spatial.geometry(.69,.29,.026),spatial.material(map,{depthWrite:true,alphaTest:.2}));
  tablet.name='Mesa de trabajo';
  tablet.position.set(-2.42,.937,-.85);
  tablet.rotation.set(-.39,.69,0,'YXZ');
  root.add(tablet);bind(tablet,'sit');
  function showPlaces(count){
    const team=current?.team,stamp=[team,count].join('-');
    if(available===stamp)return;
    available=stamp;
    const g=map.image.getContext('2d');
    spatial.paint(g,800,336,{radius:32,fill:'#102231',stroke:'#b6cecc'});
    g.fillStyle='#f6fffe';g.font='bold 65px Segoe UI, sans-serif';
    g.fillText(team?'Vista de equipo':'Mesa de trabajo',45,98,550);
    g.fillStyle=accent;g.font='bold 49px Segoe UI, sans-serif';
    g.fillText((4-count)+' / 4',624,94,140);
    spatial.round(g,40,147,720,148,28,count?'#9defd9':'#d2dae2');
    g.fillStyle='#102231';g.font='bold 62px Segoe UI, sans-serif';
    g.fillText(team?'Ver pantalla    →':count?'Sentarme    →':'Mesa completa',89,241,610);
    map.needsUpdate=true;
  }
  showPlaces(seats.length);
  function owners(studio,now){
    return occupancy(studio.room?.participants,studio.roomMedia?.received,now);
  }
  // Only change the local view of the installed board. Its shared id, strokes,
  // editor transform, slide deck and presenter stream stay with the room.
  function dock(board){
    board.node.updateWorldMatrix(true,false);
    const frame=board.frame;
    frame.matrixAutoUpdate=false;
    frame.matrix.compose(new THREE.Vector3(-4.79,1.82,-.85),
      new THREE.Quaternion().setFromAxisAngle(up,Math.PI/2),new THREE.Vector3(1.06,1.06,1));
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
      const angle=seat.z>-.85?0:Math.PI;
      tablet.scale.setScalar(.65);
      tablet.position.set(seat.x+(seat.x<-2.42?.412:-.412)*Math.min(1,camera.aspect/.95),.874,-.85);
      tablet.rotation.set(-.65,angle,0,'YXZ');
      orient(angle,-.11);
    }else orient(yaw,pitch);
    if(!current.xr)fit();
    nextUpdate=0;
  }
  function sit(index){
    const w=workshop(),studio=w?.studio;
    if(!studio||current||ctx.drivingVehicle||studio.editor.active||ctx.room||w.gesture)return;
    const board=w.view.nodes.get(boardId),screen=w.view.nodes.get(screenId);
    if(!board?.deck||!board.node.visible)return studio.message('Activa la pizarra de la sala para usar la mesa.');
    const taken=owners(studio,performance.now()),me=studio.client.user?.id;
    const free=i=>!taken[i]||taken[i].id===me;
    if(index==null)index=[1,3,0,2].find(free);
    if(!seats[index])return studio.message('Los cuatro puestos están ocupados.');
    if(!free(index))return studio.message('Este puesto está ocupado. Selecciona otra silla.');
    const seat=seats[index],{x,z}=seat,dx=x+4.79,dz=z+.85;
    const yaw=(Math.atan2(dx,dz-1.3)+Math.atan2(dx,dz+1.3))/2,distance=dx;
    const xr=!!(ctx.vrMode&&ctx.renderer.xr?.isPresenting);
    current={index,seat,board,screen,xr,distance,yaw,pitch:Math.atan2(.408,Math.hypot(dx,dz)),zoom:camera.zoom,flight:ctx.desktopFlight,
      base:rig.position.clone(),orientation:rig.quaternion.clone(),head:camera.position.clone(),
      look:camera.quaternion.clone(),bar:board.bar.mode,shown:screen?.frame.visible};
    ctx.input?.reset?.();ctx.desktopLook?.unlock?.();ctx.desktopFlight=false;
    if(!xr){
      rig.quaternion.set(0,0,0,1);rig.position.set(x,.002,z);
      camera.position.set(0,1.26,0);
    }
    turn(false);
    if(screen)screen.frame.visible=false;
    board.bar.setMode('open');dock(board);
    nextUpdate=0;
    if(!studio.room)studio.message('Elige Sala grupal para trabajar con otras personas.');
  }
  function leave(restore=true){
    if(!current)return;
    const prev=current,{board,screen}=prev;current=null;
    tablet.scale.setScalar(1);tablet.visible=true;tablet.position.set(-2.42,.937,-.85);
    tablet.rotation.set(-.39,.69,0,'YXZ');nextUpdate=0;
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
  }
  function tick(inHall){
    const w=workshop(),studio=w?.studio;
    if(!studio||!inHall)return leave(false);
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
    sit,turn,meet,tick,leave,dispose:()=>leave()};
}
