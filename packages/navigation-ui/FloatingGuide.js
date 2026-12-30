import * as THREE from 'three';
import card from '../render-three/src/InfoMessageCard.cjs';
import spatial from '../render-three/src/SpatialPanel.cjs';

// World-space instructions. A single nearby card faces the reader. The panel
// never captures rays or follows the player across the room.
export function floatingGuide(ctx,root,entries){
  const eye=new THREE.Vector3(),direction=new THREE.Vector3(),offset=new THREE.Vector3();
  const panels=entries.filter(e=>e?.text).map(entry=>{
    const canvas=document.createElement('canvas');
    canvas.width=960;canvas.height=600;
    card.draw(canvas,{messageType:'guide',fontSize:.058,...entry});
    const map=new THREE.CanvasTexture(canvas);
    map.encoding=THREE.sRGBEncoding;map.anisotropy=4;
    const width=entry.width || .93;
    const mesh=new THREE.Mesh(card.geometry(width,width*card.ratio),spatial.material(map,{depthWrite:false,alphaTest:.01}));
    mesh.name='Información · '+entry.title;
    mesh.material.transparent=true;
    mesh.userData.editorNonCollidable=mesh.userData.editorRuntimeHelper=true;
    mesh.visible=false;mesh.position.fromArray(entry.position);
    root.add(mesh);
    return {mesh,range:entry.range||3.4};
  });
  function update(visible=true){
    const camera=ctx.vrMode && ctx.renderer.xr?.isPresenting?ctx.renderer.xr.getCamera(ctx.camera):ctx.camera;
    camera.getWorldPosition(eye);
    camera.getWorldDirection(direction);
    let closest=Infinity,current;
    for(const panel of panels){
      const {mesh,range}=panel;
      mesh.visible=false;
      if(!visible)continue;
      mesh.getWorldPosition(offset).sub(eye);
      const distance=offset.length();
      if(distance<.48 || distance>=range || distance>=closest || offset.dot(direction)<distance*.36)continue;
      current=panel;closest=distance;
    }
    if(!current)return;
    const {mesh,range}=current;
    mesh.lookAt(eye);
    mesh.material.opacity=Math.min(1,(range-closest)/.7,(closest-.48)/.32);
    mesh.visible=true;
  }
  function dispose(){
    for(const {mesh} of panels){
      root.remove(mesh);mesh.material.map.dispose();mesh.material.dispose();mesh.geometry.dispose();
    }
    panels.length=0;
  }
  return {update,dispose};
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
