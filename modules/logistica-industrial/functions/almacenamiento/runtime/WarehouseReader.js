import * as THREE from 'three';

/** Portable barcode reader, in metres. The optical axis points along -Z. */
export function createWarehouseReader(){
  const reader=new THREE.Group();reader.name='Lector óptico WMS';
  const part=(name,geometry,color,position,parent=reader)=>{
    const mesh=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:.63,metalness:.14}));
    mesh.name=name;mesh.position.fromArray(position);parent.add(mesh);return mesh;
  };
  const box=(name,size,color,position,parent)=>part(name,new THREE.BoxBufferGeometry(...size),color,position,parent);
  const shell=new THREE.Shape();
  shell.moveTo(-.024,-.014);shell.lineTo(-.018,-.022);shell.lineTo(.018,-.022);
  shell.lineTo(.024,-.014);shell.lineTo(.023,.014);shell.lineTo(.014,.022);
  shell.lineTo(-.014,.022);shell.lineTo(-.023,.014);shell.closePath();
  part('Carcasa',new THREE.ExtrudeBufferGeometry(shell,{depth:.084,bevelEnabled:true,bevelSize:.003,bevelThickness:.004,bevelSegments:1}),0x243b40,[0,.019,-.12]);
  const grip=box('Empuñadura',[.031,.074,.032],0x252e33,[0,-.032,-.056]);grip.rotation.x=-.28;
  reader.handle=grip;
  reader.trigger=box('Gatillo',[.025,.015,.013],0xf0a13e,[0,.016,-.018],grip);
  box('Visor óptico',[.034,.018,.005],0x12272b,[0,.018,-.125]);
  reader.emitter=box('Emisor',[.026,.004,.002],0xe85b48,[0,.019,-.129]);
  box('Indicador',[.012,.002,.008],0x55ceaa,[0,.044,-.050]);
  return reader;
}
