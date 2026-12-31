import * as THREE from 'three';

// Separate simple, closed walking volumes from the decorative triangle batches.
// The collision world traverses layer 31, but neither hand rays nor cameras do.
export function solid(root,name,x,z,width,height,depth=0,yaw=0){
  const geometry=depth?new THREE.BoxBufferGeometry(width,height,depth):
    new THREE.CylinderBufferGeometry(width,width,height,20);
  const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({colorWrite:false,depthWrite:false}));
  mesh.name='Colisión · '+name;
  mesh.layers.set(31);
  mesh.raycast=()=>{};
  mesh.userData.editorCollisionBody=true;
  mesh.userData.editorBehaviors=[{type:'collision',mode:'solid',enabled:true}];
  mesh.position.set(x,height/2,z);mesh.rotation.y=yaw;
  root.add(mesh);
  return mesh;
}

// The old white posts are part of the indexed hall, including their collision
// triangles. Keep the source intact for the editor and the classic gallery.
const posts=[[-.513,-.97],[1.697,-2.58],[2.107,.291]];
export function removeOriginalStands(hall){
  const changes=[];
  hall.traverse(mesh=>{
    if(mesh.isMesh&&['hall','lightpanels'].includes(mesh.name)&&mesh.geometry.index){
      const change=stripPosts(hall,mesh);
      if(change)changes.push(change);
    }
  });
  return ()=>changes.forEach(restore=>restore());
}

function stripPosts(hall,mesh){
  mesh.updateWorldMatrix(true,false);
  const local=new THREE.Matrix4().getInverse(hall.matrixWorld).multiply(mesh.matrixWorld);
  const point=new THREE.Vector3(),source=mesh.geometry,pos=source.attributes.position;
  const tags=new Int8Array(pos.count);
  for(let i=0;i<pos.count;i++){
    point.fromBufferAttribute(pos,i).applyMatrix4(local);
    if(point.y<-.025||point.y>1.25)continue;
    // The short raised outline of the old mural crosses the new side row.
    if(point.y<.021 && point.z>4.34 && point.z<6.39 && point.x> -5.38 && point.x<2.94){
      tags[i]=4;
      continue;
    }
    tags[i]=1+posts.findIndex(([x,z],j)=>Math.hypot(point.x-x,point.z-z)<(j===1?.64:.24));
  }
  const indices=source.index.array,keep=[];
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(tags[a]&&tags[a]===tags[b]&&tags[a]===tags[c])continue;
    keep.push(a,b,c);
  }
  if(keep.length===indices.length)return;
  const bare=source.clone();
  bare.setIndex(keep);
  const shadows=mesh.material.hidePostShadows;
  if(shadows)shadows.value=true;
  mesh.geometry=bare;
  return ()=>{
    if(shadows)shadows.value=false;
    mesh.geometry=source;
    bare.dispose();
  };
}
