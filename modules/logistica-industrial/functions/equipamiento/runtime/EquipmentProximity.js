import * as THREE from 'three';

const reach=3, releaseDistance=3.6, switchMargin=.35;

// Use equipment surfaces rather than the location of an editor pivot. Mesh boxes
// also work for the original meshes whose draw calls are batched by the renderer.
export default class EquipmentProximity {
  constructor(){
    this.parts=new WeakMap();
    this.ray=new THREE.Ray();
    this.position=new THREE.Vector3();
    this.hit=new THREE.Vector3();
    this.box=new THREE.Box3();
  }
  surfaces(root){
    let parts=this.parts.get(root);
    if(parts)return parts;
    parts=[];
    const visit=node=>{
      const data=node.userData;
      if(!node.visible||data.editorHelper||data.editorRuntimeHelper||data.editorGeometryReplaced||
          data.industrialSensorVolume||data.editorDecal||data.industrialProduct)return;
      if(node.isMesh&&node.geometry){
        const geometry=node.geometry;
        if(!geometry.boundingBox)geometry.computeBoundingBox();
        if(geometry.boundingBox&&!geometry.boundingBox.isEmpty()){
          let bounds=geometry.boundingBox;
          if(node.isInstancedMesh){
            bounds=new THREE.Box3();
            const instance=new THREE.Matrix4();
            for(let i=0;i<node.count;i++){
              node.getMatrixAt(i,instance);
              bounds.union(this.box.copy(geometry.boundingBox).applyMatrix4(instance));
            }
          }
          parts.push({node,bounds});
        }
      }
      node.children.forEach(visit);
    };
    visit(root);
    this.parts.set(root,parts);
    return parts;
  }
  nearest(records,head,wrist,current){
    this.ray.origin.setFromMatrixPosition(head.matrixWorld);
    this.ray.direction.set(0,0,-1).transformDirection(head.matrixWorld);
    if(wrist)wrist.getWorldPosition(this.position);
    else this.position.copy(this.ray.origin);
    let aimed=null,aimDepth=Infinity,aimIsZone=false,nearest=null,best=Infinity,prior=Infinity;
    let floorZone=null,floorDistance=Infinity;
    for(const record of records){
      const root=record.object;
      let parent=root;
      while(parent&&parent.visible)parent=parent.parent;
      if(parent)continue;
      root.updateWorldMatrix(true,true);
      let distance=Infinity,depth=Infinity;
      const parts=this.surfaces(root);
      for(const {node,bounds} of parts){
        if(!node.visible)continue;
        const box=this.box.copy(bounds).applyMatrix4(node.matrixWorld);
        const gap=box.distanceToPoint(this.position);
        distance=Math.min(distance,gap);
        if(gap>reach||!this.ray.intersectBox(box,this.hit)||this.hit.distanceTo(this.position)>reach)continue;
        depth=Math.min(depth,box.containsPoint(this.ray.origin)?0:this.hit.distanceTo(this.ray.origin));
      }
      if(!parts.length)distance=this.hit.setFromMatrixPosition(root.matrixWorld).distanceTo(this.position);
      const queue=record.components.palletQueue,isZone=!!queue&&!queue.rack;
      if(Number.isFinite(depth)&&(!aimed||aimIsZone&&!isZone||aimIsZone===isZone&&depth<aimDepth)){
        aimed=record.id;aimDepth=depth;aimIsZone=isZone;
      }
      if(isZone){
        if(distance<=reach&&distance<floorDistance){floorZone=record.id;floorDistance=distance;}
      }else{
        if(record.id===current)prior=distance;
        if(distance<=reach&&distance<best){nearest=record.id;best=distance;}
      }
    }
    if(aimed)return aimed;
    if(prior<=releaseDistance&&best+switchMargin>=prior)return current;
    return nearest||floorZone;
  }
}
