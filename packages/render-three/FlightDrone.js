import * as THREE from 'three';

/** Compact training drone, shared by the local chase view and room presence. */
export function createFlightDrone() {
  const object=new THREE.Group();object.name='Dron de inspección';
  Object.assign(object.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
  const graphite=new THREE.MeshStandardMaterial({color:0x24303a,roughness:.61,metalness:.32});
  const shell=new THREE.MeshStandardMaterial({color:0xb5c5c7,roughness:.43,metalness:.34});
  const alloy=new THREE.MeshStandardMaterial({color:0x536776,roughness:.35,metalness:.73});
  const lens=new THREE.MeshStandardMaterial({color:0x163548,roughness:.14,metalness:.66});
  const green=new THREE.MeshBasicMaterial({color:0x63f6ab,toneMapped:false});
  const red=new THREE.MeshBasicMaterial({color:0xff654c,toneMapped:false});
  const materials=[graphite,shell,alloy,lens,green,red],geometries=new Set(),rotors=[];
  // Batch fixed parts by finish. Only the four propellers need movable meshes.
  const banks=new Map(),matrix=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3();
  const vector=new THREE.Vector3(),quat=new THREE.Quaternion();
  function part(geometry,material,position,scale=[1,1,1],rotation=[0,0,0]) {
    const bank=banks.get(material)||{positions:[],normals:[]};banks.set(material,bank);
    quat.setFromEuler(new THREE.Euler(...rotation));
    matrix.compose(new THREE.Vector3(...position),quat,new THREE.Vector3(...scale));
    normalMatrix.getNormalMatrix(matrix);
    const {position:p,normal:n}=geometry.attributes,index=geometry.index;
    for(let i=0;i<(index?index.count:p.count);i++){
      const vertex=index?index.getX(i):i;
      vector.fromBufferAttribute(p,vertex).applyMatrix4(matrix);bank.positions.push(vector.x,vector.y,vector.z);
      vector.fromBufferAttribute(n,vertex).applyMatrix3(normalMatrix).normalize();bank.normals.push(vector.x,vector.y,vector.z);
    }
  }
  const oval=new THREE.SphereBufferGeometry(1,18,10),post=new THREE.CylinderBufferGeometry(1,1,1,12);
  const spar=new THREE.BoxBufferGeometry(1,1,1),rim=new THREE.TorusBufferGeometry(.079,.0028,5,28);
  part(oval,graphite,[0,-.004,.003],[.071,.038,.139]);
  part(oval,shell,[0,.014,-.012],[.069,.036,.129]);
  part(oval,graphite,[0,.036,.027],[.045,.017,.071]);
  for(const x of [-1,1]){
    part(spar,alloy,[x*.053,-.052,.012],[.009,.009,.139]);
    for(const z of [-1,1]){
      const mx=x*.133,mz=z*.116,dx=mx-x*.035,dz=mz-z*.051;
      part(spar,graphite,[(mx+x*.035)/2,.001,(mz+z*.051)/2],[.018,.014,Math.hypot(dx,dz)],[0,Math.atan2(dx,dz),0]);
      part(post,alloy,[mx,.013,mz],[.018,.031,.018]);
      part(post,graphite,[mx,.03,mz],[.019,.009,.019]);
      part(rim,graphite,[mx,.037,mz],[1,1,1],[Math.PI/2,0,0]);
      part(oval,z<0?green:red,[mx,-.003,mz],[.009,.005,.009]);
      part(spar,graphite,[x*.05,-.033,z*.037],[.009,.04,.009],[0,0,-x*.16]);
    }
  }
  part(oval,alloy,[0,-.029,-.086],[.035,.028,.031]);
  part(oval,graphite,[0,-.041,-.105],[.029,.024,.028]);
  part(post,lens,[0,-.041,-.131],[.017,.009,.017],[Math.PI/2,0,0]);
  for(const [material,bank] of banks){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(bank.positions,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(bank.normals,3));
    const node=new THREE.Mesh(geometry,material);node.raycast=()=>{};object.add(node);geometries.add(geometry);
  }
  [oval,post,spar,rim].forEach(g=>g.dispose());
  const blade=new THREE.BufferGeometry(),positions=[];
  for(const sign of [-1,1]){
    const corners=[[.004,0,-.003],[.036,.003,-.009],[.074,.001,.003],[.068,.001,.009],[.027,-.002,.004]];
    for(const i of [0,2,1,0,3,2,0,4,3]){const [x,y,z]=corners[i];positions.push(sign*x,y,sign*z);}
  }
  blade.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));blade.computeVertexNormals();geometries.add(blade);
  const carbon=graphite.clone();carbon.side=THREE.DoubleSide;materials.push(carbon);
  for(const x of [-1,1])for(const z of [-1,1]){
    const rotor=new THREE.Mesh(blade,carbon);rotor.position.set(x*.133,.038,z*.116);
    rotor.rotation.y=x*z*.55;rotor.raycast=()=>{};object.add(rotor);rotors.push({rotor,sign:x*z});
  }
  const offset=new THREE.Vector3(),euler=new THREE.Euler(0,0,0,'YXZ');
  return {object,update(quaternion,delta,chase=false){
    euler.setFromQuaternion(quaternion,'YXZ');object.quaternion.setFromEuler(euler.set(Math.max(-.21,Math.min(.21,euler.x*.25)),euler.y,0,'YXZ'));
    offset.set(chase?.065:0,chase?-.24:-.13,chase?-.63:-.20).applyQuaternion(quaternion);
    for(const {rotor,sign}of rotors)rotor.rotation.y+=sign*Math.max(0,Math.min(.08,delta))*43;
    return offset;
  },dispose(){if(object.parent)object.parent.remove(object);geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}};
}

export function createSceneDrone(ctx) {
  let drone=null,lastTime;
  const eyes=new THREE.Vector3(),rotation=new THREE.Quaternion();
  const dispose=()=>{if(drone){drone.dispose();drone=null;}lastTime=undefined;};
  return {update(time){
    if(!ctx.desktopFlight||ctx.vrMode||ctx.drivingVehicle||ctx.roomTransition||ctx.editor?.active){dispose();return;}
    if(!ctx.scene||!ctx.camera)return;
    if(!drone){drone=createFlightDrone();ctx.scene.add(drone.object);}
    ctx.camera.updateWorldMatrix(true,false);
    ctx.camera.getWorldPosition(eyes);ctx.camera.getWorldQuaternion(rotation);
    drone.object.position.copy(eyes).add(drone.update(rotation,lastTime===undefined?1/60:(time-lastTime)/1000,true));
    lastTime=time;
  },dispose};
}
