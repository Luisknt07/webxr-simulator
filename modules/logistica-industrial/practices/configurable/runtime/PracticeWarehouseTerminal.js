import * as THREE from 'three';
import warehouse from '../PracticeWarehouseData.cjs';

const PAGE_ROWS = 7;
const attached = node => {
  for (; node; node = node.parent) if (node.visible === false) return false;
  return true;
};
function sheet(dom,width,height) {
  const canvas = dom.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext('2d');
  if (!ctx) return null;
  const texture=new THREE.CanvasTexture(canvas);
  texture.encoding=THREE.sRGBEncoding;
  texture.generateMipmaps=THREE.Math.isPowerOfTwo(width)&&THREE.Math.isPowerOfTwo(height);
  texture.minFilter=texture.generateMipmaps?THREE.LinearMipMapLinearFilter:THREE.LinearFilter;
  return {ctx,texture,canvas};
}
function helper(node) {
  Object.assign(node.userData,{editorRuntimeHelper:true,editorHelper:true,editorNonCollidable:true});
  return node;
}
function disposeTree(root) {
  if(!root)return;
  if(root.parent)root.parent.remove(root);
  const geometry=new Set(),materials=new Set();
  root.traverse(node=>{if(node.geometry)geometry.add(node.geometry);if(node.material)materials.add(node.material);});
  materials.forEach(m=>{if(m.map)m.map.dispose();m.dispose();});geometry.forEach(g=>g.dispose());
}
function addBox(parent,w,h,d,color,x,y,z) {
  const mesh=helper(new THREE.Mesh(new THREE.BoxBufferGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness:.63,metalness:.16})));
  mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
function sectionRows(page) {
  const lines=page.lines.length?page.lines:['Sin registros.'];
  const pages=[];
  for(let start=0;start<lines.length;start+=PAGE_ROWS)pages.push({name:page.name,lines:lines.slice(start,start+PAGE_ROWS),part:start/PAGE_ROWS+1,parts:Math.ceil(lines.length/PAGE_ROWS)});
  return pages;
}
function drawCode(ctx,code,width,y) {
  const pattern=warehouse.barcode(code),scale=Math.floor(width/pattern.width);
  const left=Math.floor((width-pattern.width*scale)/2);
  ctx.fillStyle='#fff';ctx.fillRect(0,y,width,128);ctx.fillStyle='#111';
  for(const [x,w] of pattern.bars)ctx.fillRect(left+x*scale,y+6,w*scale,85);
  ctx.font='bold 23px monospace';ctx.textAlign='center';ctx.fillText(code,width/2,y+119,width-12);
}

// All carton stickers on a load share a single mesh, atlas and draw call.
// The native cargo bounds carry the box order used by the operating book.
function cartonLabels(dom,product,boxes) {
  if(!boxes.length||boxes.length>64)return null;
  let owner;
  product.object.traverseVisible(node=>{const bounds=node.userData.palletCargoContactBoxes;if(!owner&&bounds&&(bounds.length===boxes.length||boxes.every(box=>Number.isInteger(box.contactIndex)&&bounds[box.contactIndex])))owner=node;});
  if(!owner)return null;
  const codes=boxes.map(box=>box.boxId);
  if(codes.some(code=>!/^[A-Z0-9. $/+%-]{1,96}$/.test(code)))return null;
  const width=THREE.Math.ceilPowerOfTwo(Math.max(...codes.map(code=>warehouse.barcode(code).width*2)));
  const height=THREE.Math.ceilPowerOfTwo(boxes.length)*128,surface=sheet(dom,width,height);if(!surface)return null;
  const transform=new THREE.Matrix4().getInverse(product.object.matrixWorld).multiply(owner.matrixWorld);
  const positions=[],uv=[],indices=[];
  for(const [i,box] of boxes.entries()){
    const pair=owner.userData.palletCargoContactBoxes[box.contactIndex??i];
    drawCode(surface.ctx,codes[i],width,128*i);
    const [min,max]=pair,x=(min[0]+max[0])/2,z=(min[2]+max[2])/2;
    const w=Math.min((max[0]-min[0])*.72,.22),d=Math.min(w*.42,(max[2]-min[2])*.65);
    for(const [dx,dz] of [[-1,1],[1,1],[1,-1],[-1,-1]]){
      const vertex=new THREE.Vector3(x+dx*w/2,max[1]+.002,z+dz*d/2).applyMatrix4(transform);positions.push(vertex.x,vertex.y,vertex.z);
    }
    const top=1-(i*128+.5)/height,bottom=1-((i+1)*128-.5)/height;
    uv.push(0,bottom,1,bottom,1,top,0,top);const n=i*4;indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  const geom=new THREE.BufferGeometry();geom.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geom.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geom.setIndex(indices);
  const mesh=helper(new THREE.Mesh(geom,new THREE.MeshBasicMaterial({map:surface.texture,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1})));
  mesh.name='Etiquetas de las cajas';mesh.userData.warehouseBoxes=boxes;return mesh;
}

/** Reads the existing custody records. Labels and hand tools are disposable
 * visual children and cannot create stock, move a load or satisfy a guard. */
export default class PracticeWarehouseTerminal {
  constructor(controller,dom) {
    this.controller=controller;this.ctx=controller.editor.ctx;this.runtime=controller.runtime;
    this.manifest=controller.manifest;this.dom=dom;this.labels=new Map();this.logs=[];this.pending=new Map();
    this.page=0;this.nextAt=0;this.opened=false;this.ray=new THREE.Raycaster();this.ray.far=3.5;
    this.message='Apunta al código de una carga a menos de 3,5 m.';
  }
  identity(product){return warehouse.identity(product,this.manifest);}
  describe(product,box){return box?warehouse.describeBox(this.runtime,this.manifest,product,box):warehouse.describe(this.runtime,this.manifest,product);}
  sections(rows,selected){return warehouse.terminalPages(this.manifest,rows,selected,this.logs,this.controller.workflow?.state,this.previous);}
  addLabel(product,code) {
    const bounds=product.bounds;if(!bounds||bounds.isEmpty()||!product.object.parent)return;
    const pattern=warehouse.barcode(code),surface=sheet(this.dom,THREE.Math.ceilPowerOfTwo(Math.max(256,pattern.width*2)),128);if(!surface)return;
    const {ctx,canvas,texture}=surface;drawCode(ctx,code,canvas.width,0);
    const root=helper(new THREE.Group());root.name='Etiqueta Code 39 · '+code;
    const object=product.object,center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    const w=Math.min(.33,size.x*.68),h=Math.min(w*.42,size.y*.46),g=new THREE.PlaneBufferGeometry(w,h);
    const material=new THREE.MeshBasicMaterial({map:texture,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1});
    // Locate the surface of the actual box, not the pallet runners underneath.
    object.updateWorldMatrix(true,true);
    const surfaces=[];object.traverseVisible(node=>{if(node.isMesh&&!node.userData.editorHelper)surfaces.push(node);});
    for(const sign of [-1,1]){
      const origin=new THREE.Vector3(center.x+.07*size.x,center.y+.13*size.y,center.z+sign*(size.z+.1));
      const target=origin.clone();target.z-=sign;object.localToWorld(origin);object.localToWorld(target);
      const hit=new THREE.Raycaster(origin,target.sub(origin).normalize()).intersectObjects(surfaces,false)[0];
      if(!hit)continue;
      const label=helper(new THREE.Mesh(g,material));label.position.copy(object.worldToLocal(hit.point.clone()));
      label.position.z+=sign*.002;label.rotation.y=sign===1?0:Math.PI;root.add(label);
    }
    if(!root.children.length){g.dispose();material.dispose();texture.dispose();return;}
    const cartons=cartonLabels(this.dom,product,this.identity(product).boxes);
    if(cartons)root.add(cartons);
    object.add(root);this.labels.set(product,{root,code});
  }
  reconcile() {
    for(const product of this.labels.keys())if(!this.runtime.products.has(product.object)||!product.object.parent)this.removeLabel(product);
    for(const product of this.runtime.products.values()){
      if(this.labels.has(product)||!product.object.parent||!attached(product.object))continue;
      this.addLabel(product,this.identity(product).code);
    }
  }
  removeLabel(product){const label=this.labels.get(product);if(label){disposeTree(label.root);this.labels.delete(product);}}
  setupTools() {
    if(this.gun)return;
    const gun=this.gun=helper(new THREE.Group());gun.name='Lector óptico WMS';
    const shell=new THREE.Shape();
    shell.moveTo(-.024,-.014);shell.lineTo(-.018,-.022);shell.lineTo(.018,-.022);
    shell.lineTo(.024,-.014);shell.lineTo(.023,.014);shell.lineTo(.014,.022);
    shell.lineTo(-.014,.022);shell.lineTo(-.023,.014);shell.closePath();
    const housing=helper(new THREE.Mesh(new THREE.ExtrudeBufferGeometry(shell,{depth:.084,bevelEnabled:true,bevelSize:.003,bevelThickness:.004,bevelSegments:1}),
      new THREE.MeshStandardMaterial({color:0x243b40,roughness:.66,metalness:.14})));
    housing.position.set(0,.019,-.12);gun.add(housing);
    const grip=addBox(gun,.031,.074,.032,0x252e33,0,-.032,-.056);grip.rotation.x=-.28;
    addBox(grip,.025,.015,.013,0xf0a13e,0,.016,-.018);
    addBox(gun,.034,.018,.005,0x12272b,0,.018,-.125);
    addBox(gun,.026,.004,.002,0xe85b48,0,.019,-.129);
    addBox(gun,.012,.002,.008,0x55ceaa,0,.044,-.050);
    this.tablet=helper(new THREE.Group());this.tablet.name='Terminal WMS';
    addBox(this.tablet,.274,.183,.014,0x152e36,0,0,0);
    this.screenSurface=sheet(this.dom,900,580);
    if(this.screenSurface){
      this.screen=helper(new THREE.Mesh(new THREE.PlaneBufferGeometry(.26,.168),new THREE.MeshBasicMaterial({map:this.screenSurface.texture,toneMapped:false})));
      this.screen.position.z=.0078;this.tablet.add(this.screen);
    }
  }
  mountTools() {
    const camera=this.ctx.camera;if(!camera)return;
    this.setupTools();
    const sources=this.ctx.raycontrol&&this.ctx.raycontrol.controllers||[];
    const primary=this.ctx.handedness||'right';
    const hand=side=>sources.find(row=>!row.desktop&&row.controller.visible&&row.inputSource&&row.inputSource.handedness===side)?.controller;
    const secondary=primary==='right'?'left':'right';
    const right=this.ctx.vrMode&&(hand(primary)||hand(secondary)),other=this.ctx.vrMode&&hand(secondary);
    const left=other!==right&&other;
    this.scannerHand=right||null;
    const mount=(object,parent,position,rotation)=>{
      if(object.parent!==parent){parent.add(object);object.position.fromArray(position);object.rotation.set(...rotation);}
      object.visible=true;
    };
    mount(this.gun,right||camera,right?[0,0,-.012]:[.19,-.14,-.32],right?[0,0,0]:[0,0,-.12]);
    if(this.ctx.vrMode)mount(this.tablet,left&&left.userData.gripObject&&left.userData.gripObject.visible?left.userData.gripObject:left||camera,left?[0,.08,-.075]:[-.15,-.15,-.45],left?[-.5,0,0]:[-.15,.16,0]);
    else this.tablet.visible=false;
  }
  toggle() {
    if(!this.controller.current())return false;
    this.opened=!this.opened;this.lastSignature='';
    if(this.opened){this.mountTools();this.reconcile();this.ensurePanel();this.load();this.refresh();}
    else{if(this.gun)this.gun.visible=false;if(this.tablet)this.tablet.visible=false;if(this.panel)this.panel.hidden=true;}
    const btn=this.controller.panel?.dockButtons?.warehouse;if(btn)btn.setAttribute('aria-pressed',String(this.opened));
    return this.opened;
  }
  ensurePanel() {
    if(this.panel||!this.dom.body)return;
    const panel=this.panel=this.dom.createElement('section');panel.className='st-warehouse-tablet';panel.setAttribute('aria-label','Tableta WMS');
    const add=(tag,text,parent=panel)=>{const node=this.dom.createElement(tag);node.textContent=text;parent.appendChild(node);return node;};
    const head=add('div','');head.className='st-wms-toolbar';add('strong','Tableta WMS',head);
    const button=(name,action,parent)=>{const b=add('button',name,parent);b.type='button';b.addEventListener('click',action);return b;};
    button('Guardar equipo',()=>this.toggle(),head);
    this.section=add('select','');this.section.setAttribute('aria-label','Sección de la tableta');
    this.section.addEventListener('change',()=>{this.page=Number(this.section.value);this.refresh();});
    this.heading=add('h3','');this.list=add('ul','');this.status=add('p','');this.status.setAttribute('role','status');
    const footer=add('div','');footer.className='st-wms-toolbar';button('Anterior',()=>this.step(-1),footer);button('Leer al centro',()=>this.scan(),footer);button('Siguiente',()=>this.step(1),footer);
    this.dom.body.appendChild(panel);
  }
  async load(){
    if(this.loaded||this.loading||!this.controller.options.onWarehouseScans)return;
    this.loading=true;const known=new Set(this.logs.map(row=>row.eventId));
    try{const result=await this.controller.options.onWarehouseScans();if(!this.controller.current())return;
      const local=this.logs.filter(row=>this.pending.has(row.eventId)||!known.has(row.eventId));
      const found=new Map((result.scans||[]).concat(local).map(row=>[row.eventId,row]));this.logs=[...found.values()].slice(-128);this.previous=result.previous||[];this.loaded=true;
    }catch{if(this.controller.current())this.message='No se pudo consultar el historial guardado.';}
    finally{this.loading=false;}
  }
  step(by){this.page=(this.page+by+this.pages.length)%this.pages.length;this.refresh();}
  refresh() {
    if(!this.opened)return;
    const rows=Array.from(this.runtime.products.values())
      .filter(p=>p.object.parent&&!p.packedInto&&!p.palletAssemblyOwner)
      .map(p=>this.describe(p));
    const selected=this.selection?.box&&this.labels.has(this.selection.product)?
      this.describe(this.selection.product,this.selection.box):rows.find(row=>row.code===this.selected?.code)||this.selected;
    this.pages=this.sections(rows,selected).flatMap(sectionRows);
    this.page=Math.min(this.page,this.pages.length-1);const page=this.pages[this.page];
    const title=page.name+(page.parts>1?' · '+page.part+'/'+page.parts:'');
    const sections=this.pages.map((p,i)=>p.part===1?[i,p.name]:null).filter(Boolean);
    const signature=JSON.stringify([page,sections,this.message,this.ctx.vrMode]);if(signature===this.lastSignature)return;this.lastSignature=signature;
    if(this.panel){
      this.panel.hidden=!!this.ctx.vrMode;this.heading.textContent=title;this.list.textContent='';
      const sectionKey=JSON.stringify(sections);
      if(sectionKey!==this.sectionKey){
        this.section.textContent='';
        for(const [i,name] of sections){const option=this.dom.createElement('option');option.value=String(i);option.textContent=name;this.section.appendChild(option);}
        this.sectionKey=sectionKey;
      }
      this.section.value=String(this.page-page.part+1);
      for(const line of page.lines){const li=this.dom.createElement('li');li.textContent=line;this.list.appendChild(li);}
      this.status.textContent=this.message;
    }
    if(!this.screenSurface||!this.ctx.vrMode)return;
    const {ctx,texture}=this.screenSurface;
    ctx.fillStyle='#10282f';ctx.fillRect(0,0,900,580);ctx.fillStyle='#7ae1bd';ctx.font='bold 34px sans-serif';ctx.fillText('WMS   /   '+title,24,53,850);
    ctx.fillStyle='#edf6f5';ctx.font='27px sans-serif';page.lines.forEach((line,i)=>ctx.fillText(line,24,111+i*47,850));
    ctx.fillStyle='#b5cbc9';ctx.font='22px sans-serif';ctx.fillText(this.message,24,468,850);
    ctx.fillStyle='#214a50';ctx.fillRect(0,490,900,90);ctx.fillStyle='#fff';ctx.font='bold 28px sans-serif';
    ['‹ Anterior','Guardar equipo','Siguiente ›'].forEach((s,i)=>ctx.fillText(s,30+i*300,549,262));texture.needsUpdate=true;
  }
  setRay(source,evt) {
    if(source){
      source.updateWorldMatrix(true,false);this.ray.ray.origin.setFromMatrixPosition(source.matrixWorld);
      this.ray.ray.direction.set(0,0,-1).transformDirection(source.matrixWorld);
    }else{
      const xy=new THREE.Vector2(),canvas=this.ctx.renderer?.domElement;
      if(evt&&Number.isFinite(evt.clientX)&&canvas&&!this.dom.pointerLockElement){
        const rect=canvas.getBoundingClientRect();xy.set(2*(evt.clientX-rect.left)/rect.width-1,1-2*(evt.clientY-rect.top)/rect.height);
      }
      this.ctx.camera.updateWorldMatrix(true,false);this.ray.setFromCamera(xy,this.ctx.camera);
    }
  }
  scan(source,evt) {
    if(!this.opened||!this.controller.current())return false;
    if(source&&this.scannerHand&&source!==this.scannerHand)return false;
    this.setRay(source,evt);
    if(source&&this.screen&&this.tablet.visible){
      this.screen.updateWorldMatrix(true,false);const touch=this.ray.intersectObject(this.screen)[0];
      if(touch){if(touch.uv.y<.16){if(touch.uv.x<1/3)this.step(-1);else if(touch.uv.x>2/3)this.step(1);else this.toggle();}return true;}
    }
    const root=this.controller.editor.document.getRoot(this.manifest.roomId),meshes=[];
    const labelOwners=new Map();
    for(const [p,label] of this.labels)for(const mesh of label.root.children)labelOwners.set(mesh,p);
    root.updateWorldMatrix(true,true);
    root.traverseVisible(n=>{if(n.isMesh&&(labelOwners.has(n)||!n.userData.editorHelper&&!n.userData.editorRuntimeHelper)&&n.material?.visible!==false)meshes.push(n);});
    const hit=this.ray.intersectObjects(meshes,false).find(h=>!(h.object.material?.transparent&&h.object.material.opacity<.2));
    const product=hit&&labelOwners.get(hit.object);
    if(product)this.capture(product,hit.object.userData.warehouseBoxes?.[Math.floor(hit.faceIndex/2)]);else this.message='Etiqueta fuera de la mira. Acércate a una cara etiquetada de la carga.';
    this.refresh();return true;
  }
  capture(product,box) {
    this.selection={product,box};
    const row=this.selected=this.describe(product,box);this.page=0;
    if(this.controller.options.canRecord&&!this.controller.options.canRecord()){
      this.message='Consulta de observador. El historial muestra las lecturas registradas en la sala.';return;
    }
    const eventId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const event={eventId,code:row.code,sku:row.sku,place:row.place,quality:row.quality,lot:row.lot,units:row.units,time:this.runtime.time};
    this.logs.push(event);if(this.logs.length>128)this.logs.shift();
    if(this.controller.options.onWarehouseScans){this.pending.set(eventId,event);this.message='Lectura registrada en el equipo. Guardando…';this.flush();}
    else this.message='Lectura en el historial local de esta ejecución.';
  }
  async flush() {
    if(this.writing||!this.pending.size)return;this.writing=true;
    try{
      for(const [id,event] of this.pending){const result=await this.controller.options.onWarehouseScans(event);if(!this.controller.current())return;
        if(result?.scan){const i=this.logs.findIndex(row=>row.eventId===id);if(i>=0)this.logs[i]=result.scan;}
        this.pending.delete(id);}
      this.message=this.controller.options.savedMessage||'Lectura guardada en el historial de tu intento.';
    }catch{if(this.controller.current())this.message='Lectura pendiente de conexión. Se reintentará mientras la sesión siga abierta.';}
    finally{this.writing=false;this.retryAt=Date.now()+5000;}
  }
  update() {
    if(this.opened)this.mountTools();
    const now=Date.now();if(now<this.nextAt)return;this.nextAt=now+500;
    this.reconcile();if(this.opened)this.refresh();
    if(this.pending.size&&now>=(this.retryAt||0))this.flush();
  }
  dispose(){for(const {root} of this.labels.values())disposeTree(root);this.labels.clear();disposeTree(this.tablet);disposeTree(this.gun);if(this.panel)this.panel.remove();}
}
