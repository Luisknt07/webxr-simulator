import * as THREE from 'three';
import schema from '../shared/workshop.cjs';

const V=THREE.Vector3;

// The grab plane is fixed at contact, so a drag can continue past the
// silhouette. Hand contact uses physical tip travel, including depth.
function pointer(w,g){
  if(g.controller.userData?.xrDirectTouch)return w.xrTools.tip(g.controller);
  const ray=w.controllerRay(g.controller);
  if(!ray)return;
  return new THREE.Ray(ray.origin,ray.direction).intersectPlane(g.plane,new V());
}

export function startSculpt(w,controller,hit){
  const ink=w.view.ink,mesh=ink.targets.get(hit.id);
  if(!mesh||ink.comparing)return;
  const scale=new V().setFromMatrixScale(mesh.matrixWorld);
  if(scale.toArray().some(v=>v<1e-6||v>1e6))return;
  const edit=ink.beginSculpt(hit.id);
  if(!edit)return;
  const {tool,width,strength}=w.sculpt;
  const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(w.ctx.camera.getWorldDirection(new V()),hit.world);
  const item={kind:'stroke',brush:'sculpt',surface:hit.id,strokeGroup:crypto.randomUUID(),
    line:'solid',shape:'free',width,points:[],faces:[],
    sculpt:{version:1,model:edit.stamp,tool,strength,scale:scale.toArray()}};
  const g=w.gesture={controller,sculpt:true,edit,item,plane,scale,contact:hit,generation:w.generation};
  g.origin=pointer(w,g)||hit.world;
  if(tool==='grab'||tool==='refine'){
    item.points.push(schema.vector(hit.local));item.faces.push(hit.face);
  }else sampleSculpt(w,g,hit);
}

export function sampleSculpt(w,g,hit){
  const {edit,item}=g;
  if(item.sculpt.tool==='refine')return;
  if(edit.mesh.geometry!==edit.copy||g.finishing)return;
  if(item.sculpt.tool==='grab'){
    const point=pointer(w,g);
    if(!point)return;
    const inverse=new THREE.Matrix3().getInverse(new THREE.Matrix3().setFromMatrix4(edit.mesh.matrixWorld));
    const motion=point.sub(g.origin).applyMatrix3(inverse).multiply(g.scale).clampLength(0,item.width*.5);
    if(g.motion&&g.motion.distanceTo(motion)<.0001)return;
    g.motion=motion;item.sculpt.drag=motion.toArray();
    edit.rollback();edit.preview=new Map();
    if(motion.lengthSq()>1e-8)edit.apply(item,0);
    return;
  }
  hit=hit||w.surfaceHit(g.controller);
  if(!hit||hit.id!==item.surface)return;
  const p=schema.vector(hit.local);
  // Sample distance on the undeformed surface. Holding a brush still must
  // not excavate a hole simply because the collision hit has moved.
  if(g.last&&new V().fromArray(p).sub(g.last).multiply(g.scale).length()<item.width*.16)return;
  g.last=new V().fromArray(p);
  item.points.push(p);item.faces.push(hit.face);
  if(!edit.apply(item,item.points.length-1)){item.points.pop();item.faces.pop();}
}

export function cancelSculpt(w,g){
  g.edit.rollback();g.edit.flush();
  w.view.ink.syncSculpt(w.items);
}

export async function finishSculpt(w,g){
  const {item,edit}=g;
  w.gesture=null;
  const refine=item.sculpt.tool==='refine';
  const valid=edit.mesh.geometry===edit.copy&&(refine?edit.apply(item,0):edit.preview?.size);
  if(!valid){
    cancelSculpt(w,g);
    if(refine)w.studio.message('No se pudo subdividir. Reduce el diámetro o revisa la densidad y los grupos de la malla.');
    else if(item.sculpt.tool!=='grab')w.studio.message('Sin cambios. Prueba Refinar o un diámetro mayor.');
    return;
  }
  // Persist the operation, not a second copy of the entire scan. History
  // joins long gestures by strokeGroup even across transport packets.
  edit.rollback();
  try{
    for(let i=0;i<item.points.length;i+=128){
      if(g.generation!==w.generation)return;
      const part={...item,points:item.points.slice(i,i+128),faces:item.faces.slice(i,i+128)};
      await w.send('create',{item:part,continuation:i>0});
    }
  }catch(error){
    edit.clearPrepared();
    if(g.generation===w.generation){w.view.ink.syncSculpt(w.items);w.studio.message(error.message);}
  }
}
