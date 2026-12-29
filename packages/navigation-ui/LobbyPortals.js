import * as THREE from 'three';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';
import {caption,dressHall,portalSkin} from './LobbySigns.js';

// Reuse the three original pedestals, the shader spheres and the real doors.
// Never mutate project behaviours or transfer ownership of catalogue textures.
export function mountLobbyPortals(ctx,activate,meet){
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
  let profile=null,enabled=false;
  const active=()=>!!(enabled && !ctx.workshopToolActive && !ctx.publicDialogOpen && !ctx.studioMenuOpen);
  const launch=hit=>{
    const id=keys.get(hit?.object);
    if(active()&&id)id==='meet'?meet?.():activate(id);
  };
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
    whenLocked:true,at:(_,uv,hit)=>hit.object,activate:(_,hit)=>launch(hit)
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
    syncState(name,false);enabled=false;
    for(const undo of restore.splice(0).reverse())undo();
    planes.length=labels.length=0;keys.clear();
    for(const child of [...root.children]){
      root.remove(child);child.geometry.dispose();if(!child.userData.sharedTexture)child.material.map?.dispose();child.material.dispose();
    }
    for(const map of owned.splice(0))map.dispose();
  }
  function set(next,slots){
    clear();profile=next;
    if(!next)return;
    ctx.editorXylophone?.releaseHeld();
    for(const obj of objects){
      if(next.id==='artes' && (obj.name==='paintings'||obj.name==='graffiti'))continue;
      const before=obj.visible;obj.visible=false;restore.push(()=>obj.visible=before);
    }
    const meeting=[];
    dressHall(root,next,slots,meeting,ctx.assets);
    if(meet)for(const sign of meeting){planes.push(sign);keys.set(sign,'meet');}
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
    const mounts=[[-.513,1.55,-.97],[1.697,1.63,-2.58],[2.107,1.55,.291]];
    slots.forEach((item,i)=>{
      const door=doors[i],ball=balls[[1,2,0][i]];
      if(!item){
        if(door){
          const old=door.material;door.material=new THREE.MeshBasicMaterial({color:0x34454e});
          restore.push(()=>{door.material.dispose();door.material=old;});
        }
        return;
      }
      if(door){planes.push(door);keys.set(door,item.id);}
      if(!ball)return;
      const [x,y,z]=mounts[i],map=portalSkin(ctx,next,i);
      if(map)ball.material.uniforms.tex.value=map;
      if(next.id==='industria')owned.push(map);
      ball.name='Portal · '+item.title;
      ball.userData.destination=item.id;ball.position.set(x,y,z);ball.userData.floatY=y;
      ball.scale.setScalar(2.18);planes.push(ball);keys.set(ball,item.id);
      const label=new THREE.Mesh(new THREE.PlaneBufferGeometry(1.04,.236),
        new THREE.MeshBasicMaterial({map:caption(item.title,i,next.accent),toneMapped:false}));
      label.geometry.userData.spatialPanelOutline=[{x:-.52,y:-.118},{x:.52,y:-.118},{x:.52,y:.118},{x:-.52,y:.118}];
      label.position.set(x,y-.499,z);label.name='Destino · '+item.title;
      root.add(label);labels.push(label);planes.push(label);keys.set(label,item.id);
    });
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
    enabled=!!(profile&&visible&&inHall);
    if(inHall){
      for(const id of ['panoballs','doors','paintings','graffiti']){
        const state=ray.states[id];if(!state)continue;
        if(profile && (profile.id!=='artes'||id==='panoballs'||id==='doors')){
          if(ray.currentStates.includes(state)){syncState(id,false);suspended.add(id);}
        }else if(suspended.delete(id) && (id!=='panoballs'||ctx.sceneFeatures?.tour360!==false))syncState(id,true);
      }
    }
    syncState(name,enabled);
    if(!profile)return;
    for(const ball of balls)if(ball && keys.has(ball))ball.visible=enabled;
    if(enabled)ctx.camera.getWorldPosition(camera);
    for(const label of labels){
      label.visible=enabled;
      if(enabled)label.rotation.y=Math.atan2(camera.x-label.position.x,camera.z-label.position.z);
    }
  }
  return {set,show,destination:mesh=>keys.get(mesh),dispose(){
    clear();profile=null;show(false);
    delete ctx.lobbyOccluders;unbind?.();root.parent?.remove(root);delete ray.states[name];
  }};
}
