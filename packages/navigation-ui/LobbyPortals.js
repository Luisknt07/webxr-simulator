import {portalLayout} from '../../modules/lobbies.js';
import {floatingGuide} from './FloatingGuide.js';
import * as THREE from 'three';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';
import {caption,dressHall,jamb,portalSkin,sealRecess} from './LobbySigns.js';
import {lobbyConsole} from './LobbyConsole.js';
import spatial from '../render-three/src/SpatialPanel.cjs';

// Reuse the three original pedestals, the shader spheres and the real doors.
// Never mutate project behaviours or transfer ownership of catalogue textures.
export function mountLobbyPortals(ctx,activate,meet,publicView=false){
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
  let profile=null,enabled=false,guide,sign,hints;
  const active=()=>!!(enabled && !ctx.workshopToolActive && !ctx.publicDialogOpen && !ctx.studioMenuOpen);
  const action=hit=>guide && hit?.object===guide.face ? guide.button(hit.uv):keys.get(hit?.object);
  const launch=hit=>{
    const id=action(hit);
    if(!active()||!id)return;
    if(id.startsWith('page-'))guide.select(id);
    else if(id==='meet')meet?.();
    else activate(id);
  };
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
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
    syncState(name,false);enabled=false;
    hints?.dispose();hints=null;
    for(const undo of restore.splice(0).reverse())undo();
    planes.length=labels.length=0;keys.clear();guide=sign=null;
    const maps=new Set(owned.splice(0));
    for(const child of [...root.children]){
      root.remove(child);child.geometry.dispose();
      if(!child.userData.sharedTexture && child.material.map)maps.add(child.material.map);
      child.material.dispose();
    }
    for(const map of maps)map.dispose();
  }
  function set(next,slots,empty=false,extra=[]){
    clear();profile=next;
    if(!next)return;
    ctx.editorXylophone?.releaseHeld();
    for(const obj of objects){
      if(next.museum && (obj.name==='paintings'||next.instruments&&obj.name.startsWith('xylo')))continue;
      if(!empty && next.id==='artes' && (obj.name==='paintings'||obj.name==='graffiti' && ctx.hallModules?.allows?.('mural')!==false))continue;
      const before=obj.visible;obj.visible=false;restore.push(()=>obj.visible=before);
    }
    if(empty){
      for(const node of [...balls,...doors]){
        if(!node)continue;
        const before=node.visible;
        node.visible=false;
        restore.push(()=>node.visible=before);
      }
      return;
    }
    const layout=portalLayout(slots,extra);
    const mounts=[[-.513,1.48,-.97],[1.697,1.48,-2.58],[2.107,1.48,.291]].map((point,i)=>[...point,!!layout.bubbles[i]]);
    const defaults=slots.every((item,i)=>item?.id===next.stations[i]);
    const welcome=defaults?next.welcome:'Consulta el atril para conocer las actividades disponibles. Acércate a cada estación para leer su explicación.';
    if(!next.museum){
      guide=lobbyConsole(root,next,slots);
      sign=dressHall(root,next,ctx.assets,guide.face,mounts,publicView);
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
    const cards=[{title:next.heading,text:welcome,messageType:'welcome',position:[2.32,1.45,2.25],range:3.85}];
    const stations={web:[.98,1.5,-6.75],board:[-3.37,1.46,-4.49],measure:[-3.38,1.14,-3.32]};
    for(const item of slots){
      if(item && stations[item.tool])cards.push({title:item.title,text:next.guide[item.id],position:stations[item.tool],range:2.75});
    }
    let veneer;
    doors.forEach((door,i)=>{
      if(!door)return;
      const item=layout.doors[i];
      if(!item){
        veneer=sealRecess(root,i,veneer);
        const before=door.visible;
        door.visible=false;
        restore.push(()=>door.visible=before);
        return;
      }
      const badge=jamb(root,i,item.title,next.accent);
      planes.push(door,badge);keys.set(door,item.id);keys.set(badge,item.id);
      cards.push({title:item.title,text:item.guide||next.guide[item.id],range:3.6,
        position:[[-2.85,2.11,-6.84],[-5.3,1.98,4.6],[4.41,1.98,6.36]][i]});
    });
    layout.bubbles.forEach((item,i)=>{
      const ball=balls[[1,2,0][i]];
      if(!item||!ball)return;
      const [x,y,z]=mounts[i],map=portalSkin(ctx,next,i);
      cards.push({title:item.title,text:next.guide[item.id],position:[x+.72,1.68,z],range:2.1});
      if(map)ball.material.uniforms.tex.value=map;
      if(!['artes','turismo'].includes(next.id))owned.push(map);
      ball.name='Portal · '+item.title;
      ball.userData.destination=item.id;ball.position.set(x,y,z);ball.userData.floatY=y;
      ball.scale.setScalar(1.98);planes.push(ball);keys.set(ball,item.id);
      const label=new THREE.Mesh(spatial.geometry(.775,.179,.038),
        spatial.material(caption(item.title,i,next.accent),{depthWrite:true,alphaTest:.1}));
      label.userData.mount={x,z,r:i===1?.68:.42};
      label.name='Destino · '+item.title;
      root.add(label);labels.push(label);planes.push(label);keys.set(label,item.id);
    });
    if(next.id==='industria'){
      const models=[
        ['Carga paletizada','Agrupa las cajas sobre el pallet sin que sobresalgan. Coloca las más pesadas en la base.'],
        ['Estantería','Los largueros naranjas soportan los pallets. Identifica el pasillo y la altura de cada ubicación.'],
        ['Transportador','Los rodillos mueven las cajas hacia la clasificación. Compara la anchura de la banda con la base del embalaje.']
      ];
      mounts.forEach(([x,,z],i)=>cards.push({title:models[i][0],text:models[i][1],position:[x,1.99,z],range:2.45,width:.82}));
    }
    if(!next.museum)hints=floatingGuide(ctx,root,cards);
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
    hints?.update(active());
    if(!profile||!sign)return;
    for(const ball of balls)if(ball)ball.visible=enabled && keys.has(ball);
    if(inHall){
      (ctx.vrMode&&ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera).getWorldPosition(camera);
      sign.material.opacity=THREE.Math.clamp((5.8-camera.distanceTo(sign.position))/1.3,0,1);
      sign.visible=sign.material.opacity>.01;
    }
    for(const label of labels){
      label.visible=enabled;
      if(enabled){
        const {x,z,r}=label.userData.mount;
        const yaw=Math.atan2(camera.x-x,camera.z-z);
        label.rotation.set(-.25,yaw,0,'YXZ');
        label.position.set(x+Math.sin(yaw)*r,.81,z+Math.cos(yaw)*r);
      }
    }
  }
  return {set,show,destination:mesh=>keys.get(mesh),dispose(){
    clear();profile=null;show(false);
    delete ctx.lobbyOccluders;unbind?.();root.parent?.remove(root);delete ray.states[name];
  }};
}
