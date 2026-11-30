import * as THREE from 'three';

export function createJarvisSceneCompanion(ctx) {
  const object=new THREE.Group();object.name='Jarvis · Guía 3D';
  Object.assign(object.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
  const color=hex=>new THREE.Color(hex).convertSRGBToLinear();
  const ceramic=new THREE.MeshStandardMaterial({color:color('#e9eeea'),roughness:.29,metalness:.17});
  const trim=new THREE.MeshStandardMaterial({color:color('#2b7774'),roughness:.39,metalness:.24});
  const visor=new THREE.MeshStandardMaterial({color:color('#122a33'),roughness:.19,metalness:.21});
  const signal=new THREE.MeshBasicMaterial({color:0x94ffe0,toneMapped:false});
  const materials=[ceramic,trim,visor,signal],geometries=new Set();
  const sphere=new THREE.SphereBufferGeometry(1,20,13),bolt=new THREE.CylinderBufferGeometry(1,1,1,12);
  function attach(parent,geometry,material,position,scale){
    geometries.add(geometry);const mesh=new THREE.Mesh(geometry,material);mesh.position.fromArray(position);mesh.scale.fromArray(scale);mesh.raycast=()=>{};parent.add(mesh);return mesh;
  }
  const float=new THREE.Group();object.add(float);
  attach(float,sphere,ceramic,[0,-.019,0],[.083,.078,.066]);
  attach(float,sphere,trim,[0,-.035,.046],[.053,.046,.029]);
  attach(float,sphere,signal,[0,-.034,.070],[.013,.011,.005]);
  const head=new THREE.Group();head.position.y=.080;float.add(head);
  attach(head,sphere,ceramic,[0,.043,0],[.113,.089,.077]);
  attach(head,sphere,visor,[0,.038,.044],[.096,.067,.051]);
  const eyes=[];
  for(const side of [-1,1]){
    attach(head,bolt,trim,[side*.108,.041,-.006],[.030,.019,.030]).rotation.z=Math.PI/2;
    eyes.push(attach(head,sphere,signal,[side*.034,.043,.091],[.014,.022,.006]));
  }
  const mouth=attach(head,sphere,signal,[0,.012,.090],[.020,.005,.006]);
  const arms=[];
  for(const side of [-1,1]){
    const arm=new THREE.Group();arm.position.set(side*.078,-.014,-.004);float.add(arm);arms.push(arm);
    attach(arm,sphere,trim,[side*.014,-.020,0],[.034,.039,.031]);
    attach(arm,sphere,ceramic,[side*.023,-.059,.014],[.028,.032,.025]);
  }
  attach(float,sphere,trim,[0,-.103,-.008],[.056,.018,.038]);
  attach(float,sphere,signal,[0,-.112,-.003],[.027,.006,.018]);
  ctx.scene.add(object);
  const view=new THREE.Vector3(),rotation=new THREE.Quaternion(),target=new THREE.Vector3(),scale=new THREE.Vector3();
  let painted=false,last;
  return {object,update(time,phase){
    const xr=ctx.vrMode&&ctx.renderer?.xr,cam=xr?.isPresenting?xr.getCamera(ctx.camera):ctx.camera;
    if(!xr?.isPresenting)cam.updateWorldMatrix(true,false);
    cam.matrixWorld.decompose(view,rotation,scale);
    const narrow=ctx.graphics?.hints?.touchPrimary===true;
    target.set(narrow?.22:.46,narrow?-.26:-.22,-1.10).applyQuaternion(rotation).add(view);
    const elapsed=last===undefined?1/60:Math.min(.1,Math.max(0,(time-last)/1000));last=time;
    if(!painted||object.position.distanceToSquared(target)>6){object.position.copy(target);painted=true;}
    else object.position.lerp(target,1-Math.exp(-10*elapsed));
    object.lookAt(view);
    const t=time*.001;float.position.y=Math.sin(t*2.4)*.009;head.rotation.z=Math.sin(t*1.15)*.027;
    const speaking=phase==='speaking',blink=Math.floor(t*2)%11===0&&t%5.5<.13;
    eyes.forEach(eye=>{eye.scale.y=blink?.003:.021;});
    mouth.scale.y=speaking?.008+Math.abs(Math.sin(t*24))*.010:.004;
    arms[0].rotation.z=-.16;arms[1].rotation.z=.17+(speaking?.42+.18*Math.sin(t*7):0);
    signal.color.setHex(phase==='listening'?0x75dfff:phase==='thinking'?0xffd592:phase==='error'?0xffa46f:0x94ffe0);
    object.userData.assistantPhase=phase;
  },hide(){object.visible=false;painted=false;last=undefined;},dispose(){if(object.parent)object.parent.remove(object);geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());}};
}
