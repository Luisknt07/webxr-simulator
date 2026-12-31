import * as THREE from 'three';

// A metre-scale fixture for the two demonstration boards. The bench belongs to
// the installation, not the movable panel frame. The tape is the same object
// used by the tray, the XR grip and the desktop picking surface.
const V=THREE.Vector3;
const samples=[[-.338,[.30,.15,.20],'#0c9e98'],[.018,[.16,.16,.16],'#d96a35']];

// Bake grain, contact shading and a true 100 cm calibration rule into a
// single canvas. The front edge has a 5 cm margin at either end.
function worktop(view,material){
  const canvas=view.canvas(1024,512),d=canvas.getContext('2d');
  if(!d?.createLinearGradient)return material;
  d.fillStyle='#d3b08a';d.fillRect(0,0,1024,512);
  for(let y=0;y<512;y+=2){
    d.strokeStyle=y%8?'#88542812':'#ffedbd38';d.lineWidth=1;
    d.beginPath();d.moveTo(0,y);
    d.bezierCurveTo(320,y+7*Math.sin(y*.08),720,y-4*Math.cos(y*.06),1024,y);
    d.stroke();
  }
  const sx=1024/1.1,sy=512/.58;
  for(const [x,[width,,depth]] of samples){
    d.shadowColor='#27160596';d.shadowBlur=18;d.shadowOffsetY=4;
    d.fillStyle='#66452d';d.fillRect(512+(x-width/2)*sx,256-(.038+depth/2)*sy,width*sx,depth*sy);
  }
  d.shadowColor='transparent';d.shadowBlur=0;d.shadowOffsetY=0;
  d.fillStyle='#183944';d.fillRect(0,469,1024,43);
  d.font='bold 17px Arial';d.textAlign='center';
  for(let i=0;i<=100;i++){
    const x=512+(i-50)*sx/100;
    d.fillStyle=i%10?'#b3d3cc':'#ffd263';
    d.fillRect(x-1,470,2,i%10===0?18:i%5===0?12:7);
    if(i%10===0)d.fillText(i===100?'100 cm':String(i),x,507);
  }
  material.map=view.texture(canvas);return material;
}
export function createBench(view,node,tape,planes){
  const root=new THREE.Group(),targets=[],box=new THREE.BoxBufferGeometry(1,1,1);
  root.name='Mesa de medición';
  node.add(root);
  const finish=(hex,metalness=0)=>new THREE.MeshStandardMaterial({
    color:new THREE.Color(hex).convertSRGBToLinear(),roughness:.58,metalness
  });
  const steel=finish('#284857',.45),trim=finish('#38b5aa',.25);
  function part(name,size,x,y,z,material,solid=false){
    const mesh=new THREE.Mesh(box,material);
    mesh.name=name;mesh.scale.fromArray(size);mesh.position.set(x,y,z);
    root.add(mesh);
    if(solid){
      mesh.userData.editorCollisionBody=true;
      mesh.userData.workshopBenchPart=true;
      targets.push(mesh);
    }
    return mesh;
  }
  const top=part('Encimera',[1.1,.052,.58],0,.874,0,worktop(view,finish('#ffffff')),true);
  top.geometry=box.clone();
  const {normal,uv}=top.geometry.attributes;
  for(let i=0;i<uv.count;i++)if(normal.getY(i)<.99)uv.setXY(i,.05,.55);
  part('Bastidor',[1.06,.105,.55],0,.7955,0,steel,true);
  part('Canto',[1.1,.012,.003],0,.854,.2915,trim);
  for(const x of [-.482,.482])for(const z of [-.216,.216]){
    part('Pata',[.052,.743,.052],x,.3715,z,steel,true);
    part('Pie nivelador',[.064,.022,.064],x,.011,z,trim);
  }
  // Each reference block has its own measurable extent, separate from its
  // label and support. Labels are derived from the same sizes as the meshes.
  for(const [x,size,color] of samples){
    const text=size.map(n=>Math.round(n*100)).join(' × ')+' cm';
    const sample=part('Muestra · '+text,size,x,.9+size[1]/2,-.038,finish(color),true);
    sample.userData.workshopSample=true;
    const label=view.label(text,.322,.085,512,undefined,.095);
    label.position.set(x,.795,.278);
    root.add(label);
  }
  const plate=view.label('Mesa de medición',.61,.092,512,undefined,.073);
  plate.position.set(-.16,.901,.163);plate.rotation.x=-Math.PI/2;root.add(plate);
  const pad=part('Base del metro',[.266,.014,.236],.352,.907,.115,steel);
  const lip=part('Indicador del metro',[.266,.015,.014],.352,.9075,.24,finish('#ffbd42'));
  const take=view.label('Tomar metro',.304,.085,512,undefined,.105);
  take.position.set(.351,.795,.278);root.add(take);
  for(const o of [pad,lip,take]){o.userData.workshopAction='tape';planes.push(o);}
  const back=view.label('Devolver',.304,.085,512,undefined,.12);
  back.position.copy(take.position);
  back.userData.workshopAction='return-tape';back.visible=false;
  root.add(back);planes.push(back);
  root.add(tape);
  tape.position.set(.30,.9555,.115);
  return {root,targets,tape,pad,lip,take,back};
}

export function placeBench(bench,position,rotation,scale,side,mount){
  const normal=new V(0,0,1).applyQuaternion(rotation);
  const yaw=mount?.yaw??Math.atan2(normal.x,normal.z);
  const q=new THREE.Quaternion().setFromAxisAngle(new V(0,1,0),yaw);
  const floor=mount?new V().fromArray(mount.position):new V(side*(1.2*Math.abs(scale.x)+.68),0,.53).applyQuaternion(q).add(position);
  floor.y=0;
  const root=bench.root;
  root.userData.inLobbyBay=!!mount;
  // Keep the samples calibrated even if the owner is rescaled in the editor.
  root.matrixAutoUpdate=false;
  root.matrix.compose(floor,q,new V(1,1,1)).premultiply(new THREE.Matrix4().getInverse(
    new THREE.Matrix4().compose(position,rotation,scale)));
  root.matrixWorldNeedsUpdate=true;
}

export function showBench(bench,usingTape,enabled=true){
  const {tape,pad,lip,take,back}=bench;
  tape.visible=take.visible=enabled&&!usingTape;
  back.visible=enabled&&usingTape;
  pad.userData.workshopAction=lip.userData.workshopAction=usingTape?'return-tape':'tape';
}
