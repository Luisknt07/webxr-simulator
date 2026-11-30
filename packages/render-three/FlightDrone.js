import * as THREE from 'three';

/** Compact training drone, shared by the local chase view and room presence. */
export function createFlightDrone() {
  const object=new THREE.Group();object.name='Dron de inspección';
  Object.assign(object.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
  const dark=new THREE.MeshStandardMaterial({color:0x293743,roughness:.67,metalness:.25});
  const shell=new THREE.MeshStandardMaterial({color:0x659e9d,roughness:.53,metalness:.23});
  const lens=new THREE.MeshStandardMaterial({color:0x1c3846,roughness:.18,metalness:.43});
  const light=new THREE.MeshBasicMaterial({color:0x6df2c8,toneMapped:false});
  const materials=[dark,shell,lens,light],geometries=new Set(),rotors=[];
  function mesh(parent,geometry,material,x,y,z) {
    geometries.add(geometry);const node=new THREE.Mesh(geometry,material);node.position.set(x,y,z);node.raycast=()=>{};parent.add(node);return node;
  }
  mesh(object,new THREE.BoxBufferGeometry(.158,.057,.238),dark,0,0,0);
  mesh(object,new THREE.BoxBufferGeometry(.132,.022,.18),shell,0,.036,-.01);
  const prop=new THREE.BoxBufferGeometry(.128,.004,.014),motor=new THREE.CylinderBufferGeometry(.024,.025,.031,10),guard=new THREE.TorusBufferGeometry(.073,.0045,5,18);
  for(const x of [-1,1])for(const z of [-1,1]){
    const arm=mesh(object,new THREE.BoxBufferGeometry(.022,.018,.142),dark,x*.073,0,z*.088);
    arm.rotation.y=x*z*.62;
    mesh(object,motor,shell,x*.127,.015,z*.137);
    const ring=mesh(object,guard,dark,x*.127,.035,z*.137);ring.rotation.x=-Math.PI/2;
    const rotor=new THREE.Group();rotor.position.set(x*.127,.038,z*.137);object.add(rotor);
    mesh(rotor,prop,dark,0,0,0);rotors.push({rotor,sign:x*z});
    mesh(object,new THREE.BoxBufferGeometry(.017,.011,.012),light,x*.129,-.004,z*.142);
  }
  mesh(object,new THREE.BoxBufferGeometry(.036,.033,.026),dark,0,-.022,-.116);
  const camera=mesh(object,new THREE.CylinderBufferGeometry(.012,.013,.008,12),lens,0,-.023,-.132);camera.rotation.x=Math.PI/2;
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
