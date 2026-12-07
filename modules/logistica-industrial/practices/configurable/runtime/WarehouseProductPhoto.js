import * as THREE from 'three';

const WIDTH = 320, HEIGHT = 210;
const background = '#e5ecea';

function cartonFrame(object,box,boxes) {
  const index=box.contactIndex??boxes.findIndex(item=>item.boxId===box.boxId);
  let frame;
  object.traverseVisible(node=>{
    const pair=node.userData.palletCargoContactBoxes?.[index];
    if(!frame&&pair)frame={root:node,bounds:new THREE.Box3(new THREE.Vector3().fromArray(pair[0]),new THREE.Vector3().fromArray(pair[1]))};
  });
  return frame;
}

// A scan takes one small photograph using the active GPU context. The preview
// meshes borrow the actual geometry and materials but never move a live load.
function photograph(renderer,canvas,product,box,boxes,printedLabel) {
  if(!renderer?.readRenderTargetPixels||renderer.getContext().isContextLost())return false;
  const frame=box?cartonFrame(product.object,box,boxes):{root:product.object};
  if(!frame)return false;
  const scene=new THREE.Scene(),root=frame.root;
  product.object.updateWorldMatrix(true,true);
  const inverse=new THREE.Matrix4().getInverse(root.matrixWorld);
  const group=new THREE.Group();scene.add(group);
  function addSurface(node){
    const mesh=node.isInstancedMesh?new THREE.InstancedMesh(node.geometry,node.material,node.count):new THREE.Mesh(node.geometry,node.material);
    if(node.isInstancedMesh)mesh.instanceMatrix=node.instanceMatrix;
    mesh.matrixAutoUpdate=false;mesh.matrix.multiplyMatrices(inverse,node.matrixWorld);group.add(mesh);
  }
  function visit(node){
    const generatedProduct=node===product.object&&node.userData.editorCollisionBody===true;
    if(!node.visible||node.userData.editorHelper||(node.userData.editorRuntimeHelper&&!generatedProduct&&!node.userData.packingBoxLid))return;
    if(node.isMesh&&node.geometry)addSurface(node);
    node.children.forEach(visit);
  }
  visit(root);
  if(!group.children.length)return false;
  // Photograph the same ink as the physical object, without its scan beam or
  // acknowledgement overlay. The carton atlas is clipped by the selected box.
  for(const face of printedLabel?.root.children||[]){
    if(face.visible&&face.isMesh&&(!box||face.userData.warehouseBoxes))addSurface(face);
  }
  const bounds=frame.bounds||new THREE.Box3().setFromObject(group),size=bounds.getSize(new THREE.Vector3()),radius=size.length();
  if(!Number.isFinite(radius)||radius<=0)return false;
  const center=bounds.getCenter(new THREE.Vector3());
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,radius*.01,radius*6);
  camera.position.set(1,.8,1.4).normalize().multiplyScalar(radius*2).add(center);
  camera.lookAt(center);camera.updateMatrixWorld(true);
  const corner=new THREE.Vector3();let halfHeight=0;
  for(let i=0;i<8;i++){
    corner.set(i&1?bounds.max.x:bounds.min.x,i&2?bounds.max.y:bounds.min.y,i&4?bounds.max.z:bounds.min.z).applyMatrix4(camera.matrixWorldInverse);
    halfHeight=Math.max(halfHeight,Math.abs(corner.y),Math.abs(corner.x)*HEIGHT/WIDTH);
  }
  camera.top=halfHeight*1.12;camera.bottom=-camera.top;
  camera.right=camera.top*WIDTH/HEIGHT;camera.left=-camera.right;camera.updateProjectionMatrix();
  scene.background=new THREE.Color(background);
  const key=new THREE.DirectionalLight(0xfff2dd,1.9);key.position.set(2,4,3);
  scene.add(new THREE.HemisphereLight(0xffffff,0xc0cacc,1.6),key);
  // Merged pallets share meshes across cartons. Clip in the same local
  // coordinates that were used to print this particular carton's sticker.
  const clipping=[];
  if(frame.bounds)for(const axis of ['x','y','z']){
    const normal=new THREE.Vector3();normal[axis]=1;
    const clearance=axis==='y'?.003:.0001;
    clipping.push(new THREE.Plane(normal.clone(),-bounds.min[axis]+.0001),new THREE.Plane(normal.negate(),bounds.max[axis]+clearance));
  }
  const oldTarget=renderer.getRenderTarget(),cube=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel();
  const oldClipping=renderer.clippingPlanes,oldXR=renderer.xr.enabled,oldAutoClear=renderer.autoClear,oldShadow=renderer.shadowMap.enabled;
  const oldReset=renderer.info.autoReset,oldInfo={...renderer.info.render};
  const target=new THREE.WebGLRenderTarget(WIDTH,HEIGHT,{minFilter:THREE.LinearFilter,encoding:THREE.sRGBEncoding});
  try{
    renderer.xr.enabled=false;renderer.shadowMap.enabled=false;renderer.autoClear=true;renderer.info.autoReset=false;
    renderer.clippingPlanes=clipping;renderer.setRenderTarget(target);renderer.render(scene,camera);
    const pixels=new Uint8Array(WIDTH*HEIGHT*4);renderer.readRenderTargetPixels(target,0,0,WIDTH,HEIGHT,pixels);
    const drawing=canvas.getContext('2d'),image=drawing.createImageData(WIDTH,HEIGHT),stride=WIDTH*4;
    for(let y=0;y<HEIGHT;y++)image.data.set(pixels.subarray(y*stride,(y+1)*stride),(HEIGHT-y-1)*stride);
    drawing.putImageData(image,0,0);return true;
  }finally{
    renderer.setRenderTarget(oldTarget,cube,mip);renderer.clippingPlanes=oldClipping;renderer.xr.enabled=oldXR;
    renderer.shadowMap.enabled=oldShadow;renderer.autoClear=oldAutoClear;renderer.info.autoReset=oldReset;
    Object.assign(renderer.info.render,oldInfo);target.dispose();scene.dispose();
  }
}

export function equipmentPhoto(terminal,object){
  const canvas=terminal.dom.createElement('canvas');canvas.width=WIDTH;canvas.height=HEIGHT;
  return photograph(terminal.ctx.renderer,canvas,{object}) ? canvas : null;
}

export function scannedPhoto(terminal,product,box,row){
  const dom=terminal.dom,canvas=dom.createElement('canvas');canvas.width=WIDTH;canvas.height=HEIGHT;
  const photo={canvas,source:'pending',caption:'Cargando imagen'};
  function display(source,caption){
    photo.source=source;photo.caption=caption;
    if(canvas.dataset)canvas.dataset.source=source;
    canvas.setAttribute?.('role','img');canvas.setAttribute?.('aria-label',caption+' · '+row.name);
  }
  const model=()=>{
    let ok=false;
    try{ok=photograph(terminal.ctx.renderer,canvas,product,box,box?terminal.identity(product).boxes:[],terminal.labels.get(product));}catch{/* A lost context still permits a textual reading. */}
    display(ok?'model':'unavailable',ok?'Vista del modelo escaneado':'Imagen no disponible');
  };
  const image=terminal.catalogPhoto(row,box);
  if(!image){model();return photo;}
  const img=dom.createElement('img');
  photo.cancel=()=>{img.onload=null;img.onerror=null;};
  const settled=()=>{
    photo.cancel();
    if(terminal.opened&&terminal.productPhoto===photo&&terminal.controller.current())terminal.refresh();
  };
  img.onload=()=>{
    if(terminal.productPhoto!==photo)return;
    const drawing=canvas.getContext('2d'),scale=Math.min(WIDTH/img.naturalWidth,HEIGHT/img.naturalHeight);
    drawing.fillStyle='#fff';drawing.fillRect(0,0,WIDTH,HEIGHT);
    const w=img.naturalWidth*scale,h=img.naturalHeight*scale;
    drawing.drawImage(img,(WIDTH-w)/2,(HEIGHT-h)/2,w,h);
    display('catalog',image.kind==='ai-illustration'?'Foto ilustrativa del catálogo · IA':'Foto de referencia del catálogo');
    canvas.setAttribute?.('aria-label',image.alt||row.name);settled();
  };
  img.onerror=()=>{if(terminal.productPhoto===photo){model();settled();}};
  img.src=image.src;
  return photo;
}
