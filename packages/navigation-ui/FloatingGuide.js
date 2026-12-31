import * as THREE from 'three';
import card from '../render-three/src/InfoMessageCard.cjs';
import spatial from '../render-three/src/SpatialPanel.cjs';
import bindDesktopPanelPointer from '../render-three/src/DesktopPanelPointer.cjs';

let serial=0;

// Only one sheet is readable at a time. Reuse its texture across stations,
// including when the visitor changes the text size or folds a sheet away.
export function floatingGuide(ctx,root,entries){
  const eye=new THREE.Vector3(),direction=new THREE.Vector3(),offset=new THREE.Vector3();
  const canvas=document.createElement('canvas'),body=document.createElement('canvas');
  canvas.width=body.width=960;canvas.height=704;body.height=584;
  const g=canvas.getContext('2d'),map=new THREE.CanvasTexture(canvas);
  map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
  const geo=spatial.geometry(1,704/960,.04);
  const material=spatial.material(map,{alphaTest:.01});
  const panels=entries.filter(e=>e?.text).map(entry=>{
    const mesh=new THREE.Mesh(geo,material);
    mesh.name='Información · '+entry.title;
    mesh.userData.editorNonCollidable=mesh.userData.editorRuntimeHelper=true;
    mesh.visible=false;mesh.position.fromArray(entry.position);
    root.add(mesh);
    return {mesh,entry,range:entry.range||3.4,folded:!!entry.folded,large:false};
  });
  let current,painted,selected;
  const actions=[],planes=[],ray=ctx.raycontrol,key='floating-guide-'+(++serial);
  function draw(panel){
    const {entry,mesh,large,folded}=panel;
    painted=panel;
    actions.length=0;
    // The visible button rectangles are also the hit regions for both rays.
    const w=960,h=folded?194:704;
    if(canvas.height!==h)canvas.height=h;
    spatial.paint(g,w,h,{radius:38,fill:'#142538',stroke:'#91cad7'});
    const button=(x,y,width,height,text,run,primary=false)=>{
      spatial.round(g,x,y,width,height,18,primary?'#97ecda':'#304760');
      g.fillStyle=primary?'#092738':'#f3ffff';
      g.textAlign='center';g.textBaseline='middle';g.font=folded && entry.foldedWidth?'650 65px system-ui':'650 42px system-ui';
      g.fillText(text,x+width/2,y+height/2,width-28);
      actions.push({x,y,width,height,run,text});
    };
    const fold=()=>{
      if(panel.entry.sample){selected=null;return;}
      panel.folded=!panel.folded;draw(panel);
    };
    if(folded)button(12,12,936,170,'+   '+entry.title,fold);
    else{
      card.draw(body,{messageType:'guide',fontSize:.058,...entry,backgroundOpacity:1});
      g.drawImage(body,0,0);
      button(807,18,115,82,'−',fold);
      button(36,584,388,93,large?'Reducir':'Ampliar',()=>{panel.large=!large;draw(panel);});
      button(444,584,480,93,entry.label||'Minimizar',entry.run||fold,!!entry.run);
    }
    mesh.userData.guideActions=actions.map(a=>a.text);
    map.needsUpdate=true;
  }
  function at(hit){
    if(!current || hit?.object!==current.mesh || !hit.uv)return;
    const x=hit.uv.x*canvas.width,y=(1-hit.uv.y)*canvas.height;
    return actions.find(a=>x>=a.x&&x<=a.x+a.width&&y>=a.y&&y<=a.y+a.height) || actions[1];
  }
  const active=()=>!!current&&current.mesh.visible&&!ctx.publicDialogOpen&&!ctx.studioMenuOpen&&!ctx.workshopToolActive;
  const select=hit=>{if(active())at(hit)?.run();};
  const unbind=bindDesktopPanelPointer(ctx,[{planes,get active(){return active();}}],active,{
    whenLocked:true,at:(_,uv,hit)=>at(hit),activate:(_,hit)=>select(hit)
  });
  ray.addState(key,{colliderMesh:planes,controller:'both',handTouchable:true,isSelectable:active,onSelectEnd:select});
  function update(visible=true){
    const camera=ctx.vrMode && ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(direction);
    let best=Infinity,next,distance;
    if(current)current.mesh.visible=false;
    if(visible&&!ctx.publicDialogOpen&&!ctx.studioMenuOpen&&!ctx.workshopToolActive){
      for(const panel of panels){
        const {mesh,entry}=panel;
        // The plinth has a permanent nameplate. Its information sheet is
        // opt-in and stays legible when selected from across the aisle.
        if(entry.sample && panel!==selected)continue;
        const range=entry.sample?18:panel.range;
        if(entry.enabled && !entry.enabled())continue;
        // The portrait entrance is lower, below the reticle and above both joysticks.
        if(entry.portrait)mesh.position.fromArray(!ctx.vrMode && ctx.camera.aspect<.86?entry.portrait:entry.position);
        mesh.getWorldPosition(offset).sub(eye);
        const d=offset.length(),alignment=offset.dot(direction)/d;
        if(d<.56 || d>=range || alignment<.58){
          if(panel===selected)selected=null;
          continue;
        }
        if(panel===selected){next=panel;distance=d;break;}
        const score=d/range+(1-alignment)*1.85-(current===panel ? .075 : 0);
        if(score<best){next=panel;best=score;distance=d;}
      }
    }
    current=next;
    planes.length=0;
    if(current){
      const {mesh,entry,folded,large}=current;
      const range=entry.sample?18:current.range;
      if(painted!==current)draw(current);
      mesh.lookAt(eye);
      const fit=ctx.vrMode?1:Math.min(1,ctx.camera.aspect*1.25);
      const base=Math.max(entry.width||1.05,entry.sample?distance*.33:0);
      const width=Math.min(folded?(entry.foldedWidth||base*.64):large?base*1.38:base,distance*fit*(large?1.17:.88));
      mesh.scale.set(width,folded?width*194/704:width,1);
      mesh.material.opacity=Math.min(1,(range-distance)/.32,(distance-.56)/.24);
      mesh.visible=mesh.material.opacity>.08;
      if(mesh.visible)planes.push(mesh);
    }
    const enabled=active();
    if(ray.currentStates.includes(ray.states[key])!==enabled)enabled?ray.activateState(key):ray.deactivateState(key);
  }
  function dispose(){
    current=null;planes.length=0;
    if(ray.currentStates.includes(ray.states[key]))ray.deactivateState(key);
    delete ray.states[key];unbind?.();
    for(const {mesh} of panels)root.remove(mesh);
    map.dispose();material.dispose();geo.dispose();
  }
  function inspect(id){
    const panel=panels.find(p=>p.entry.sample===id);
    if(!panel)return;
    panel.folded=false;selected=panel;painted=null;
    update();
  }
  return {update,dispose,inspect};
}

export function arrivalGuide(ctx,root,title,text){
  const forward=ctx.camera.getWorldDirection(new THREE.Vector3());
  forward.y=0;
  if(forward.lengthSq()<.01)forward.set(0,0,-1);
  forward.normalize();
  const point=ctx.camera.getWorldPosition(new THREE.Vector3())
    .addScaledVector(forward,2.05).add(new THREE.Vector3(forward.z*.96,-.21,-forward.x*.96));
  return floatingGuide(ctx,root,[{title,text,position:root.worldToLocal(point).toArray(),messageType:'welcome',range:3.6}]);
}
