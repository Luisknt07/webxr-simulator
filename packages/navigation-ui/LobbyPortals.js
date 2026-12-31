import {createWing} from '../../modules/salud/ClinicalWing.js';
import {createLab} from '../../modules/salud/HealthLab.js';
import {portalLayout} from '../../modules/lobbies.js';
import {stationCards,originalGuide} from './StationCards.js';
import {floatingGuide} from './FloatingGuide.js';
import * as THREE from 'three';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';
import {caption,dressHall,dressStudio,jamb,portalSkin,sealRecess} from './LobbySigns.js';
import {lobbyGallery,rearWall} from './LobbyGallery.js';
import {adaptHall} from './LobbyBodies.js';
import {exhibitMounts,studioWall,eastExtension,routeDoors} from './LobbyLayout.js';
import {lobbyMeeting} from './LobbyMeeting.js';
import {lobbyConsole} from './LobbyConsole.js';
import spatial from '../render-three/src/SpatialPanel.cjs';

// Reuse the shader spheres and the real doors on the modular hall layout.
// Never mutate project behaviours or transfer ownership of catalogue textures.
export function mountLobbyPortals(ctx,activate,meet,publicView=false,placeStations){
  const hall=ctx.editorRoots.hall,ray=ctx.raycontrol,root=new THREE.Group();
  root.name='Estaciones del módulo';
  root.userData.editorRuntimeHelper=root.userData.editorNonCollidable=true;
  const balls=[],objects=[],doors=['doorC','doorB','doorA'].map(id=>hall.getObjectByName(id));
  hall.traverse(node=>{
    if(node.userData.panoId!==undefined)balls[node.userData.panoId-4]=node;
    if(/^(infopanel\d+|foxr|mozillamr|newsticker|screen|paintings|graffiti|xylophone|xylostick-(right|left))$/.test(node.name))objects.push(node);
  });
  hall.add(root);
  const planes=[],labels=[],restore=[],owned=[],suspended=new Set();
  const name='module-portals',keys=new Map();
  let lab,wing,profile=null,enabled=false,guide,sign,hints,meeting,exhibits,benchBody;
  function bind(mesh,id){
    planes.push(mesh);keys.set(mesh,id);
  }
  function detach(mesh){
    const index=planes.indexOf(mesh);
    if(index!==-1)planes.splice(index,1);
    keys.delete(mesh);
  }
  function addLabel(item,i,mount){
    const {x,z,radius,yaw}=mount;
    const index=profile.gallery?profile.gallery.order.indexOf(item.id):i;
    const label=new THREE.Mesh(spatial.geometry(.775,.179,.038),
      spatial.material(caption(item.title,index,profile.accent,item.id.startsWith('sample-')),{depthWrite:true,alphaTest:.1}));
    label.userData.mount={x,z,yaw,r:radius+.06};
    label.name='Destino · '+item.title;
    root.add(label);labels.push(label);bind(label,item.id);
  }
  const active=()=>!!(enabled && (!meeting?.seat||meeting.team) && !ctx.workshopToolActive && !ctx.publicDialogOpen && !ctx.studioMenuOpen);
  function action(hit){
    if(!hit?.object?.visible)return null;
    const id=keys.get(hit.object);
    if(id==='clinic')return wing?.action(hit);
    if(id==='health-panel'||id==='health-part')return lab?.action(hit);
    if(meeting?.team)return id==='sit'?'watch':null;
    return guide && hit?.object===guide.face ? guide.button(hit.uv):id;
  }
  const launch=hit=>{
    const id=action(hit);
    if(!active()||!id)return;
    if(keys.get(hit.object)==='clinic')wing?.perform(id);
    else if(keys.get(hit.object)?.startsWith('health-'))lab?.perform(id);
    else if(id.startsWith('page-'))guide.select(id);
    else if(id.startsWith('sample-'))hints?.inspect(id);
    else if(id==='watch')meeting.turn(false);
    else if(id==='sit')meeting.sit();
    else if(id.startsWith('seat-'))meeting.sit(Number(id.slice(5)));
    else if(id==='meet')meet?.();
    else activate(id);
  };
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
    stroke:(_,hit,controller,event)=>keys.get(hit.object)==='clinic'?wing?.drag(hit,event):keys.get(hit.object)==='health-part'&&lab?.drag(hit,event),
    whenLocked:true,at:(_,uv,hit)=>action(hit),activate:(_,hit)=>launch(hit)
  });
  ray.addState(name,{colliderMesh:planes,controller:'both',handTouchable:true,isSelectable:active,
    onHover:hit=>{if(hit.object.userData.panoId!=null)hit.object.userData.selected=1;},
    onHoverLeave:hit=>{if(hit.object.userData.panoId!=null)hit.object.userData.selected=0;},
    onSelectEnd:launch
  });
  function syncState(id,on){
    const state=ray.states[id];if(!state)return;
    if(on!==ray.currentStates.includes(state))on?ray.activateState(id):ray.deactivateState(id);
  }
  function clear(){
    (ctx.workshop||ctx.studio?.workshop)?.localPresentation?.stop();
    syncState(name,false);enabled=false;
    wing?.dispose();wing=null;
    lab?.dispose();lab=null;
    hints?.dispose();hints=null;
    if(meeting){meeting.dispose();meeting=null;delete ctx.lobbyMeeting;}
    for(const undo of restore.splice(0).reverse())undo();
    planes.length=labels.length=0;keys.clear();guide=sign=exhibits=benchBody=null;
    const maps=new Set(owned.splice(0));
    for(const child of [...root.children]){
      root.remove(child);child.geometry.dispose();
      if(!child.userData.sharedTexture && child.material.map)maps.add(child.material.map);
      child.material.dispose();
    }
    for(const map of maps)map.dispose();
    ctx.collisionWorld?.invalidate();
  }
  function set(source,slots,empty=false,extra=[]){
    clear();
    const layout=source&&!empty?portalLayout(slots,extra):null;
    if(layout)routeDoors(layout,source);
    const wall=layout&&(!source.museum||source.reception)?studioWall(layout.doors[0],source.museum):null;
    placeStations?.(wall);
    const next=wall?{...source,studioWall:wall}:source;
    profile=next;
    if(!next){
      if(!empty)hints=originalGuide(ctx,hall,meet);
      return;
    }
    ctx.editorXylophone?.releaseHeld();
    const mural=!empty && next.id==='artes' && ctx.hallModules?.allows?.('mural')!==false;
    for(const obj of objects){
      if(next.museum && (obj.name==='paintings'||next.instruments&&obj.name.startsWith('xylo')))continue;
      if(!empty && next.id==='artes' && (obj.name==='paintings'||obj.name==='graffiti' && mural))continue;
      const before=obj.visible;obj.visible=false;restore.push(()=>obj.visible=before);
    }
    if(empty){
      rearWall(root);
      for(const node of [...balls,...doors]){
        if(!node)continue;
        const before=node.visible;
        node.visible=false;
        restore.push(()=>node.visible=before);
      }
      return;
    }
    const mounts=exhibitMounts(layout.doors,layout.bubbles,next.gallery?.wideRear);
    const sampleTitle=i=>next.exhibits?.[i]?.[0];
    const targets=next.models||slots.map((slot,i)=>!layout.bubbles[i] &&
      (layout.doors.includes(slot) || ['board','measure','web','health','clinical'].includes(slot?.tool)) ? slot : undefined);
    const model={targets,westDoor:layout.doors[1],rearDoor:layout.doors[2],hasSample:i=>!!sampleTitle(i),bind(mesh,i){
      const link=targets[i],title=sampleTitle(i)||link.title;
      // A teaching model opens its own notes. Only a miniature of a real
      // destination (e.g. Abu Simbel) is itself a travel shortcut.
      const id=sampleTitle(i)?'sample-'+i:link.id;
      mesh.name='Maqueta · '+title;
      mesh.userData.exhibitId=id;
      bind(mesh,id);addLabel({title,id},i,mounts[i]);
    }};
    const defaults=slots.every((item,i)=>item?.id===next.stations[i]);
    const welcome=defaults?next.welcome:'Consulta el atril para conocer las actividades disponibles. Acércate a cada estación para leer su explicación.';
    if(next.museum && wall)dressStudio(root,next);
    if(!next.museum){
      exhibits=mounts.flatMap(({x,z,yaw,bubble},i)=>{
        const title=bubble?layout.bubbles[i].title:sampleTitle(i)||targets[i]?.title;
        return title?[{id:'exhibit-'+i,title,position:[x,1.32,z],yaw,distance:1.97}]:[];
      });
      const art=objects.find(obj=>obj.name==='paintings');
      if(art&&next.id==='artes'){
        const before=art.position.clone();
        art.position.x+=eastExtension;
        restore.push(()=>art.position.copy(before));
      }
      guide=lobbyConsole(root,next,slots);
      sign=dressHall(root,next,ctx.assets,guide.face,mounts,publicView,model);
      benchBody=root.children.find(m=>m.userData.lobbyBench);
      restore.push(adaptHall(hall));
      ctx.collisionWorld?.invalidate();
      const center=root.children.filter(m=>m.userData.lobbyCenter);
      meeting=ctx.lobbyMeeting=lobbyMeeting(ctx,root,bind,meet,next.accent,detach,clear=>{
        for(const mesh of center)mesh.visible=!clear;
      });
      if(meet){planes.push(sign);keys.set(sign,'meet');}
      planes.push(guide.face);keys.set(guide.face,'guide');
    }
    for(const ball of balls){
      if(!ball)continue;
      const {visible,name}=ball,y=ball.userData.floatY,position=ball.position.clone(),scale=ball.scale.clone();
      const tex=ball.material.uniforms.tex,original=tex.value;
      ball.visible=false;
      restore.push(()=>{
        ball.visible=visible;ball.position.copy(position);ball.name=name;ball.scale.copy(scale);
        ball.userData.floatY=y;ball.userData.selected=0;tex.value=original;
        delete ball.userData.destination;
      });
    }
    const describeDoor=lobbyGallery(root,next,publicView,bind,!mural,meet);
    if(next.id==='salud'&&!empty){
      const tracks=next.activities.filter(s=>s.tool==='health');
      if(tracks.length)lab=createLab(ctx,root,tracks,bind,detach);
      wing=createWing(ctx,root,bind,detach,activate,next.activities,mounts);
    }
    const cards=stationCards(ctx,next,slots,mounts,activate,meet,welcome,targets);
    const destination=item=>({title:item.title,text:item.guide||next.guide[item.id],
      label:item.tool==='museum'?'Visitar sala':'Entrar',run:()=>activate(item.id)});
    let veneer;
    doors.forEach((door,i)=>{
      if(!door)return;
      const item=layout.doors[i];
      if(!item){
        if(!(i===0 && next.studioWall || i===2 && next.gallery?.wideRear))veneer=sealRecess(root,i,veneer,next.gallery,!next.museum&&i===1?mounts:null);
        const before=door.visible;
        door.visible=false;
        restore.push(()=>door.visible=before);
        return;
      }
      const explained=describeDoor(item,i);
      const badge=jamb(root,i,item.title,next.accent,explained);
      bind(door,item.id);bind(badge,item.id);
      // A linked project without a catalogue image still needs a guide.
      if(!explained)cards.push({...destination(item),range:3.6,
        position:[[-3.03,2.16,-6.84],[-5.3,1.98,4.6],[4.41,1.98,6.36]][i]});
    });
    layout.bubbles.forEach((item,i)=>{
      const ball=balls[[1,2,0][i]];
      if(!item||!ball)return;
      const {x,y,z}=mounts[i],map=portalSkin(ctx,next,i);
      cards.push({...destination(item),enabled:()=>!meeting?.expanded,position:[x,2.18,z],range:2.6,folded:true,width:.92,foldedWidth:.86});
      if(map)ball.material.uniforms.tex.value=map;
      if(!['artes','turismo'].includes(next.id))owned.push(map);
      ball.name='Portal · '+item.title;
      ball.userData.destination=item.id;ball.position.set(x,y,z);ball.userData.floatY=y;
      ball.scale.setScalar(1.98);planes.push(ball);keys.set(ball,item.id);
      addLabel(item,i,mounts[i]);
    });
    hints=floatingGuide(ctx,root,cards);
  }
  // The web monitor is an HTML layer. Give its existing clipper a silhouette
  // for each foreground sphere, so a live iframe cannot swallow a portal click.
  const camera=new THREE.Vector3(),center=new THREE.Vector3();
  const circle=Array.from({length:24},(_,i)=>({x:Math.cos(i*Math.PI/12),y:Math.sin(i*Math.PI/12)}));
  const geometry={boundingBox:new THREE.Box3(new THREE.Vector3(-1,-1,0),new THREE.Vector3(1,1,0)),
    userData:{spatialPanelOutline:circle}};
  const clips=balls.map(()=>({object:{matrixWorld:new THREE.Matrix4()},geometry,material:{side:THREE.DoubleSide}}));
  const unit=new THREE.Vector3();
  ctx.lobbyOccluders=eye=>{
    const visible=[];
    if(!enabled)return visible;
    balls.forEach((ball,i)=>{
      if(!ball.visible||!keys.has(ball))return;
      ball.getWorldPosition(center);
      const r=ball.geometry.parameters.radius*ball.scale.x,dist=center.distanceTo(eye);
      if(dist<=r)return;
      const extent=r/Math.sqrt(1-r*r/(dist*dist));
      clips[i].object.matrixWorld.identity().lookAt(eye,center,ball.up)
        .scale(unit.setScalar(extent)).setPosition(center);
      visible.push(clips[i]);
    });
    return visible;
  };
  function show(visible,inHall=!ctx.room){
    enabled=!!(profile&&(guide||profile.museum)&&visible&&inHall);
    if(inHall){
      for(const id of ['panoballs','doors','paintings','graffiti']){
        const state=ray.states[id];if(!state)continue;
        if(profile && !(profile.museum && id==='paintings') && (!guide||profile.id!=='artes'||id==='panoballs'||id==='doors'||id==='graffiti' && ctx.hallModules?.allows?.('mural')===false)){
          if(ray.currentStates.includes(state)){syncState(id,false);suspended.add(id);}
        }else if(suspended.delete(id) && (id!=='panoballs'||ctx.sceneFeatures?.tour360!==false))syncState(id,true);
      }
    }
    syncState(name,enabled);
    if(enabled){lab?.resize();wing?.tick();}
    meeting?.tick(inHall);
    if(benchBody&&inHall){
      const w=ctx.workshop||ctx.studio?.workshop;
      const bench=w?.view?.nodes.get('surface:board:custom-museum-board')?.bench;
      const present=!!(bench?.root.visible && bench.root.parent.visible &&
        bench.root.userData.inLobbyBay);
      if(benchBody.visible!==present){benchBody.visible=present;ctx.collisionWorld?.invalidate();}
    }
    hints?.update(!meeting?.seat && visible && inHall && !ctx.watchingMonitor && !ctx.voicePanelOpen && !ctx.drivingVehicle);
    if(!profile||!sign)return;
    for(const ball of balls)if(ball)ball.visible=enabled && !meeting?.expanded && keys.has(ball);
    if(inHall){
      (ctx.vrMode&&ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera).getWorldPosition(camera);
      sign.material.opacity=THREE.Math.clamp((8.6-camera.distanceTo(sign.position))/1.4,0,1);
      sign.visible=!meeting?.seat && sign.material.opacity>.01;
    }
    for(const label of labels){
      label.visible=enabled && !meeting?.expanded;
      if(enabled){
        const {x,z,r,yaw}=label.userData.mount;
        label.rotation.set(-.25,yaw,0,'YXZ');
        label.position.set(x+Math.sin(yaw)*r,.81,z+Math.cos(yaw)*r);
      }
    }
  }
  return {set,show,get wing(){return wing;},get lab(){return lab;},get exhibits(){return meeting?.expanded?null:exhibits;},destination:mesh=>keys.get(mesh),dispose(){
    clear();profile=null;placeStations?.(null);show(false);
    delete ctx.lobbyOccluders;unbind?.();root.parent?.remove(root);delete ray.states[name];
  }};
}
