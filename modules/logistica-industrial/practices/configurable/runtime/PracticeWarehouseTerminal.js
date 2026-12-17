import * as THREE from 'three';
import warehouse from '../PracticeWarehouseData.cjs';
import EquipmentTablet from '../../../functions/equipamiento/runtime/EquipmentTablet.js';
import XRMenuLauncher from '../../../../../packages/navigation-ui/XRMenuLauncher.js';
import {createWarehouseReader} from '../../../functions/almacenamiento/runtime/WarehouseReader.js';
import {scannedPhoto} from './WarehouseProductPhoto.js';
import {addPackingPage, packingControls, pressPackingAction, productActionArea, showPackingAction} from './PackingChallengeTablet.js';
import PackingWorkbench from './PackingWorkbench.js';
import catalog from '../CediProductCatalog.cjs';

const PAGE_ROWS = 7;
const LASER_AIM = 0xff433d, LASER_READY = 0xffbe43, LASER_READ = 0x39f79b;
const BEAM_AXIS = new THREE.Vector3(0,1,0);
const GUN_FORWARD = new THREE.Vector3(0,0,-1);
const SCAN_HINT = 'Apunta a menos de 3,5 m. Ámbar indica etiqueta lista y verde confirma la lectura.';
const attached = (node,root) => {
  for (; node; node = node.parent) {
    if (node.visible === false) return false;
    if (node === root) return true;
  }
  return !root;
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
  if(page.singlePage)return [{name:page.name,lines,part:1,parts:1}];
  const pages=[];
  for(let start=0;start<lines.length;start+=PAGE_ROWS)pages.push({name:page.name,lines:lines.slice(start,start+PAGE_ROWS),part:start/PAGE_ROWS+1,parts:Math.ceil(lines.length/PAGE_ROWS)});
  return pages;
}
function drawCode(ctx,code,width,y) {
  const pattern=warehouse.barcode(code),scale=width/pattern.width;
  ctx.fillStyle='#fff';ctx.fillRect(0,y,width,128);ctx.fillStyle='#101719';
  for(const [x,w] of pattern.bars){
    const left=Math.round(x*scale);
    ctx.fillRect(left,y+7,Math.round((x+w)*scale)-left,80);
  }
  ctx.font='bold 28px monospace';ctx.textAlign='center';ctx.fillText(code,width/2,y+119,width-16);
}

// Project the print in the stock's own frame so that non-uniform bottle
// dimensions, rebuilt prefabs and carried units keep the label on the body.
function labelOnStock(object,stock,material){
  if(!stock.geometry.boundingBox)stock.geometry.computeBoundingBox();
  const bounds=stock.geometry.boundingBox,size=bounds.getSize(new THREE.Vector3());
  const center=bounds.getCenter(new THREE.Vector3()),gap=Math.min(size.x,size.y)*.004;
  let geometry;
  if(stock.material.userData.warehouseLabelSurface==='sleeve'){
    // Six native 15-degree facets match the 24-sided sleeve exactly.
    const radiusX=size.x/2+gap,radiusZ=size.z/2+gap,arc=Math.PI/2;
    const scale=stock.getWorldScale(new THREE.Vector3());
    const height=Math.min(size.y*.82,radiusX*arc*.52*Math.abs(scale.x/scale.y));
    geometry=new THREE.CylinderBufferGeometry(1,1,height,6,1,true,-arc/2,arc);
    geometry.scale(radiusX,1,radiusZ);
    // An aimed ray landing exactly on the shared +Z ridge can miss both
    // triangles at oblique angles. Keep the target inside the adjacent facet.
    const facet=arc/6,anchorX=radiusX*Math.sin(facet)*.35,anchorZ=radiusZ*(1+(Math.cos(facet)-1)*.35);
    geometry.translate(-anchorX,0,-anchorZ);
    center.x+=anchorX;center.z+=anchorZ;
  }else{
    geometry=new THREE.PlaneBufferGeometry(size.x*.985,size.y*.985);
    center.z=bounds.max.z+gap;
  }
  const mesh=helper(new THREE.Mesh(geometry,material));
  const frame=new THREE.Matrix4().getInverse(object.matrixWorld).multiply(stock.matrixWorld);
  frame.multiply(new THREE.Matrix4().makeTranslation(center.x,center.y,center.z));
  frame.decompose(mesh.position,mesh.quaternion,mesh.scale);
  return mesh;
}

// All carton stickers on a load share a single mesh, atlas and draw call.
// The native cargo bounds carry the box order used by the operating book.
function cartonLabels(dom,product,boxes,anisotropy) {
  if(!boxes.length||boxes.length>64)return null;
  let owner;
  product.object.traverseVisible(node=>{const bounds=node.userData.palletCargoContactBoxes;if(!owner&&bounds&&(bounds.length===boxes.length||boxes.every(box=>Number.isInteger(box.contactIndex)&&bounds[box.contactIndex])))owner=node;});
  if(!owner)return null;
  const codes=boxes.map(box=>box.boxId);
  if(codes.some(code=>!/^[A-Z0-9. $/+%-]{1,96}$/.test(code)))return null;
  const width=THREE.Math.ceilPowerOfTwo(Math.max(...codes.map(code=>warehouse.barcode(code).width*2)));
  const height=THREE.Math.ceilPowerOfTwo(boxes.length)*128,surface=sheet(dom,width,height);if(!surface)return null;
  surface.texture.anisotropy=anisotropy;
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
    this.page=0;this.nextAt=0;this.opened=false;this.scannerEquipped=false;this.unreadScan=false;
    this.docks=[];this.dockPoint=new THREE.Vector3();this.ray=new THREE.Raycaster();this.ray.far=3.5;
    if(this.runtime){
      this.runtime.warehouseTerminal=this;
      if(this.runtime.productionAnalytics&&this.runtime.document?.additions)this.equipment=new EquipmentTablet(this);
    }
    this.rayNDC=new THREE.Vector2();this.laserTarget=new THREE.Vector3();this.nextAimAt=0;
    this.emitterRay=new THREE.Raycaster();this.gunAim=new THREE.Vector3();
    this.onAimMove=event=>{
      if((this.scannerEquipped||this.workbench?.equipped)&&!this.ctx.vrMode&&!this.dom.pointerLockElement){
        this.aimPointer={clientX:event.clientX,clientY:event.clientY};
        if(this.workbench?.dragging)this.workbench.desktopRoll(event);
      }
    };
    this.onAimLeave=()=>{
      this.aimPointer=null;
      if(this.workbench?.dragging&&!this.dom.pointerLockElement)this.workbench.cancelStroke();
    };
    this.aimCanvas=this.ctx.renderer?.domElement;
    this.aimCanvas?.addEventListener?.('pointermove',this.onAimMove,{passive:true});
    this.aimCanvas?.addEventListener?.('pointerleave',this.onAimLeave);
    this.message='Puedes tomar el lector de la mesa o activarlo aquí.';
    this.onDesktopKey=event=>this.handleDesktopKey(event);
    dom.defaultView?.addEventListener('keydown',this.onDesktopKey,{capture:true});
  }
  identity(product){return warehouse.identity(product,this.manifest);}
  catalogPhoto(row,box){
    if(!box&&row.physicalItems.length>1)return null;
    const profile=this.manifest.operatingData?.products.find(p=>p.sku===row.sku);
    return catalog.profileFor(profile)?.image;
  }
  describe(product,box){return box?warehouse.describeBox(this.runtime,this.manifest,product,box):warehouse.describe(this.runtime,this.manifest,product);}
  sections(rows,selected){return warehouse.terminalPages(this.manifest,rows,selected,this.logs,this.controller.workflow?.state,this.previous);}
  addLabel(product,code) {
    const bounds=product.bounds;if(!bounds||bounds.isEmpty()||!product.object.parent)return;
    const pattern=warehouse.barcode(code),surface=sheet(this.dom,THREE.Math.ceilPowerOfTwo(Math.max(512,pattern.width*2)),128);if(!surface)return;
    const {ctx,canvas,texture}=surface;drawCode(ctx,code,canvas.width,0);
    texture.anisotropy=Math.min(4,this.ctx.renderer?.capabilities?.getMaxAnisotropy?.()||1);
    const root=helper(new THREE.Group());root.name='Etiqueta Code 39 · '+code;
    const object=product.object,center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());
    const material=new THREE.MeshBasicMaterial({map:texture,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1});
    // Locate the surface of the actual box, not the pallet runners underneath.
    object.updateWorldMatrix(true,true);
    const surfaces=[];object.traverseVisible(node=>{if(node.isMesh&&!node.userData.editorHelper)surfaces.push(node);});
    const stock=surfaces.filter(node=>node.material?.userData?.warehouseLabelSurface);
    const source=object.userData.sourceProduct||product.record?.components?.product?.config;
    const individual=source?.loadMode!=='pallet'&&!this.identity(product).boxes.length&&!object.userData.forkPockets;
    const printStock=individual&&stock.length===1?stock[0]:null;
    if(printStock)root.add(labelOnStock(object,printStock,material));
    const ends=printStock?(printStock.material.userData.warehouseLabelSurface==='sleeve'?[]:[-1]):[-1,1];
    // A row of open packing cartons can hide both end labels. The same code
    // on a side remains reachable below the flaps and the ends of the tape.
    const faces=product.packing?[['z',ends],['x',[-1,1]]]:[['z',ends]];
    for(const [axis,signs] of faces){
      const across=axis==='z'?'x':'z';
      const width=Math.min(.33,size[across]*.68),height=Math.min(width*.42,size.y*.46);
      let geometry;
      for(const sign of signs){
        const origin=center.clone();
        origin[across]+=.07*size[across];
        origin.y+=size.y*(product.packing?-.06:.13);
        origin[axis]+=sign*(size[axis]+.1);
        const target=origin.clone();target[axis]-=sign;object.localToWorld(origin);object.localToWorld(target);
        const hit=new THREE.Raycaster(origin,target.sub(origin).normalize()).intersectObjects(surfaces,false)[0];
        if(!hit)continue;
        if(!geometry)geometry=new THREE.PlaneBufferGeometry(width,height);
        const label=helper(new THREE.Mesh(geometry,material));label.position.copy(object.worldToLocal(hit.point.clone()));
        label.position[axis]+=sign*.002;
        label.rotation.y=axis==='x'?sign*Math.PI/2:(sign===1?0:Math.PI);
        root.add(label);
      }
    }
    if(!root.children.length){material.dispose();texture.dispose();return;}
    const cartons=cartonLabels(this.dom,product,this.identity(product).boxes,texture.anisotropy);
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
  removeLabel(product){
    const label=this.labels.get(product);
    if(label){
      if(this.readFlash?.parent?.parent===label.root)this.clearReadFlash();
      disposeTree(label.root);this.labels.delete(product);
    }
  }
  xrAvailable() {
    const ctx=this.ctx, session=ctx.renderer?.xr?.getSession?.();
    return !!(ctx.vrMode && session && (!session.visibilityState||session.visibilityState==='visible') &&
      !ctx.studioMenuOpen&&!ctx.publicDialogOpen&&!ctx.voicePanelOpen&&!ctx.assistantPanelOpen&&
      !ctx.externalDevicePanelOpen&&!ctx.xrEntryPending&&!ctx.xrExitPending&&!ctx.roomTransition&&this.controller.current());
  }
  updateXRAccess() {
    const ctx=this.ctx, session=ctx.vrMode&&ctx.renderer?.xr?.getSession?.();
    if(this.xrSession!==session && this.xrLauncher)this.releaseXRAccess();
    if(!session||!ctx.raycontrol?.addState)return;
    this.xrSession=session;
    if(!this.xrLauncher){
      this.xrLauncher=new XRMenuLauncher(ctx,{
        open:()=>this.toggle(), isOpen:()=>this.opened&&!!this.tabletHand, enabled:()=>this.xrAvailable(),
        label:()=>this.opened?'Guardar WMS':this.handTask?.stage==='done'?(this.handTask.cartonId&&!this.unreadScan?'Preparar caja':'Escanear otro'):
          this.handTask?.stage==='held'?'Producto en mano':'Tableta WMS',
        hint:()=>this.handTask?.xr?({reach:'Toca el producto y usa Agarre',held:'Suelta dentro de la caja',settling:'Esperando a la sala…',
          done:this.handTask.hint}[this.handTask.stage]||'Apunta, pulsa o toca'):'Apunta, pulsa o toca',
        wristSide:()=>(this.equippedSide||ctx.handedness||'right')==='right'?'left':'right',
        bodyOffset:{x:.29,y:-.22,z:.46}
      });
    }
    this.xrLauncher.update();
    if(this.opened||this.scannerEquipped)ctx.warehouseXR=this;
    else if(ctx.warehouseXR===this)delete ctx.warehouseXR;
    if(!this.opened||!this.screen)return;
    const ray=ctx.raycontrol,name=this.xrLauncher.name+'-screen';
    if(!this.screenState){
      this.screenState={xrMenu:true,handTouchable:true,vrOnly:true,controller:'both',raycaster:true,
        captureSelect:true,consumeSelect:true,colliderMesh:this.screen,
        isSelectable:(hit,c)=>!!(this.opened&&this.xrAvailable()&&this.tablet.visible&&hit?.uv&&hit.distance<2&&(c?.controller||c)!==this.tabletHand),
        onSelectStart:hit=>this.pressScreen(hit.uv)};
    }
    if(!ray.states[name])ray.addState(name,this.screenState,true);else ray.activateState(name);
  }
  pressScreen(uv) {
    if(!this.opened||!uv)return;
    const x=uv.x*900,y=(1-uv.y)*580,rect=productActionArea;
    if(this.equipment?.press(this.pages?.[this.page],x,y))return;
    if(this.runtime.packingChallenge && pressPackingAction(this,x,y))return;
    if(this.pages?.[this.page]?.name==='Lectura'&&this.pages[this.page].part===1&&this.productPhoto&&
      x>=rect.x&&x<=rect.x+rect.width&&y>=rect.y&&y<=rect.y+rect.height&&this.canTakeSelection()){
      this.takeSelection();return;
    }
    if(uv.y>.16)return;
    if(uv.x<.25)this.step(-1);
    else if(uv.x<.5)this.setScanner(!this.scannerEquipped);
    else if(uv.x<.75)this.toggle();
    else this.step(1);
  }
  consumeXRSelect(source) {
    if(!this.xrAvailable())return false;
    const data=this.ctx.raycontrol.controllers.find(input=>input.controller===source);
    if(!data||data.enabled===false||data.currentIntersection?.state.xrMenu||!source.visible||
      source.userData.xrTouchActive||source.userData.xrRaySuppressed||
      data.inputSource?.hand&&!source.userData.xrHandContact?.valid)return false;
    if(this.selectDock(source)||this.workbench?.select(source))return true;
    if(!this.usesScannerHand(source))return false;
    // A poke was already handled by RayControl. Ignore a coincident pinch
    // and stale target rays after hand tracking or a grip disappears.
    this.scan(source);
    return true;
  }
  releaseXRAccess() {
    if(this.ctx.warehouseXR===this)delete this.ctx.warehouseXR;
    if(this.xrLauncher){
      const ray=this.ctx.raycontrol,name=this.xrLauncher.name+'-screen';
      if(this.screenState&&ray.states[name]===this.screenState){ray.deactivateState(name);delete ray.states[name];}
      this.xrLauncher.dispose();
    }
    this.xrLauncher=null;this.screenState=null;this.xrSession=null;this.setScannerHand(null);this.tabletHand=null;
  }
  setupTools() {
    if(this.gun)return;
    const gun=this.gun=createWarehouseReader();gun.traverse(helper);gun.visible=false;
    const light=new THREE.MeshBasicMaterial({color:LASER_AIM,toneMapped:false,transparent:true,opacity:.9,depthWrite:false});
    const beam=new THREE.CylinderBufferGeometry(.0026,.0026,1,6,1,true);
    beam.translate(0,.5,0);
    this.laser=helper(new THREE.Mesh(beam,light));
    this.laser.name='Haz del lector WMS';this.laser.position.copy(gun.emitter.position).z-=.003;this.laser.visible=false;gun.add(this.laser);
    this.laserSpot=helper(new THREE.Mesh(new THREE.SphereBufferGeometry(.008,8,6),light));
    this.laserSpot.name='Punto de lectura';this.laserSpot.visible=false;gun.add(this.laserSpot);
    this.tablet=helper(new THREE.Group());this.tablet.name='Terminal WMS';this.tablet.visible=false;
    addBox(this.tablet,.274,.183,.014,0x152e36,0,0,0);
    this.screenSurface=sheet(this.dom,900,580);
    if(this.screenSurface){
      this.screen=helper(new THREE.Mesh(new THREE.PlaneBufferGeometry(.26,.168),new THREE.MeshBasicMaterial({map:this.screenSurface.texture,toneMapped:false})));
      this.screen.position.z=.0078;this.tablet.add(this.screen);
    }
  }
  setupDocks() {
    if(this.docksReady)return;
    this.docksReady=true;
    const doc=this.controller.editor.document,room=this.manifest.roomId;
    const anchors=[...(this.runtime?.records?.values()||[])]
      .filter(r=>r.components?.warehouseScanner).map(r=>r.object);
    if(!anchors.length&&doc?.getBehaviors){
      for(const obj of doc.getObjects(room))if(doc.getBehaviors(obj).some(c=>c.type==='warehouseScanner'&&c.enabled!==false))anchors.push(obj);
    }
    const root=doc?.getRoot?.(room);
    if(!root||!anchors.length)return;
    this.setupTools();
    for(const anchor of anchors){
      // Keep the portable reader at its manufactured size even on a scaled CAD base.
      const view=helper(new THREE.Group());view.name='Lector WMS en su base';
      for(const part of this.gun.children)if(part!==this.laser&&part!==this.laserSpot)view.add(part.clone());
      root.add(view);
      const dock={anchor,view};this.docks.push(dock);
      this.positionDock(dock);
    }
  }
  positionDock({anchor,view}) {
    const parent=view.parent;
    anchor.getWorldPosition(view.position);parent.worldToLocal(view.position);
    parent.getWorldQuaternion(view.quaternion).inverse();
    view.quaternion.multiply(anchor.getWorldQuaternion(this.dockRotation||(this.dockRotation=new THREE.Quaternion())));
    view.translateY(.037);view.rotateZ(-Math.PI/2);view.translateZ(.075);
    view.visible=attached(anchor,parent)&&!(this.scannerEquipped&&this.activeDock?.anchor===anchor);
  }
  usesScannerHand(source) {
    return !!(this.scannerEquipped&&source&&source===this.scannerHand);
  }
  setScannerHand(hand) {
    const old=this.scannerHand;
    if(old===hand)return;
    if(this.gun&&old?.userData.xrHeldObject?.object===this.gun)delete old.userData.xrHeldObject;
    this.scannerHand=hand;
    this.aimResult=this.confirmedRead=null;this.nextAimAt=0;
    if(hand)hand.userData.xrHeldObject={object:this.gun,handle:this.gun.handle,profile:'trigger',held:true};
  }
  readerAvailable(source) {
    const {gripObject,grabbing,xrHeldObject,vehicleCabGrip}=source.userData;
    return !grabbing&&!vehicleCabGrip&&(!xrHeldObject||xrHeldObject.object===this.gun)&&
      (gripObject?gripObject.visible:source.visible)&&!this.runtime?.held?.has(source)&&!this.workbench?.ownsHand(source);
  }
  usesToolHand(source) { return this.usesScannerHand(source)||!!this.workbench?.ownsHand(source); }
  pickDock(dock,source) {
    if(this.ctx.drivingVehicle||this.runtime?.held?.has(source||this.ctx.desktopController))return false;
    if(this.scannerEquipped){
      if(dock!==this.activeDock||source&&!this.usesScannerHand(source))return false;
      this.setScanner(false);return true;
    }
    this.activeDock=dock;
    return this.setScanner(true,source);
  }
  tryGrabDock(source) {
    if(!this.xrAvailable()||!source||!this.readerAvailable(source))return false;
    if(this.workbench?.tryGrab(source))return true;
    if(!this.docks.length)return false;
    const pose=this.runtime.manualProducts?.pose(source,source.userData.xrHandContact?.grasping?'grasp':'pinch');if(!pose)return false;
    const point=this.dockPoint.setFromMatrixPosition(pose);
    for(const dock of this.docks){
      const center=dock.anchor.getWorldPosition(this.gunAim);
      if(attached(dock.anchor,dock.view.parent)&&center.distanceToSquared(point)<.12*.12&&
        !this.ctx.collisionWorld?.rayBlocked?.(point,center,{ignore:[dock.anchor,source]})&&this.pickDock(dock,source))return true;
    }
    return false;
  }
  selectDock(source,event) {
    if(!this.docks.length||this.ctx.drivingVehicle)return false;
    this.setRay(source,event);
    let target=null,nearest=source?1.1:2.1;
    for(const dock of this.docks){
      if(!attached(dock.anchor,dock.view.parent))continue;
      const meshes=dock.view.visible?[dock.view,dock.anchor]:[dock.anchor];
      const hit=this.ray.intersectObjects(meshes,true)[0];
      if(hit&&hit.distance<nearest&&!this.ctx.collisionWorld?.rayBlocked?.(this.ray.ray.origin,hit.point,{ignore:[dock.anchor,dock.view,source].filter(Boolean)})){
        nearest=hit.distance;target=dock;
      }
    }
    return !!target&&this.pickDock(target,source);
  }
  setScanner(equipped,source=null) {
    if(!this.controller.current())return false;
    if(equipped&&this.ctx.vrMode&&!source){
      const available=this.ctx.raycontrol?.controllers?.filter(row=>!row.desktop&&row.enabled!==false&&this.readerAvailable(row.controller)&&
        row.inputSource?.handedness&&(!row.inputSource.hand||row.controller.userData.xrHandContact?.valid))||[];
      source=(available.find(row=>row.inputSource.handedness===(this.ctx.handedness||'right'))||available[0])?.controller;
      if(!source){this.runtime?.notify?.('Libera una mano y vuelve a activar el lector.');return false;}
    }
    if(equipped&&(!this.ctx.vrMode&&this.runtime?.held?.has(this.ctx.desktopController)||source&&!this.readerAvailable(source)))return false;
    if(equipped&&!this.ctx.vrMode&&this.workbench?.equipped)this.workbench.park();
    this.scannerEquipped=equipped;
    this.equippedSide=source?this.ctx.raycontrol?.controllers?.find(row=>row.controller===source)?.inputSource?.handedness:null;
    if(equipped){
      if(this.equipment)this.equipment.follow=false;
      this.activeDock=this.activeDock||this.docks[0]||null;
      this.message=SCAN_HINT;this.mountTools();this.reconcile();
      if(this.ctx.vrMode)this.ctx.warehouseXR=this;
    }else{
      if(this.scannerHand)this.runtime?.manualProducts?.resetHandActivation?.(this.scannerHand);
      this.setScannerHand(null);
      if(this.gun)this.gun.visible=false;
      if(this.laser)this.laser.visible=this.laserSpot.visible=false;
      this.aimPointer=null;this.aimResult=null;this.confirmedRead=null;this.nextAimAt=0;
      if(!this.opened&&this.ctx.warehouseXR===this)delete this.ctx.warehouseXR;
      this.message='Lector guardado. Puedes consultar la tableta.';
    }
    for(const dock of this.docks)this.positionDock(dock);
    this.lastSignature='';this.refresh();
    this.runtime?.notify?.(equipped?'Lector listo. Apunta y pulsa para leer. Abre Tableta WMS para ver la ficha.':'Lector guardado.');
    return equipped;
  }
  mountTools() {
    const camera=this.ctx.camera;if(!camera)return;
    this.setupTools();
    const sources=this.ctx.raycontrol&&this.ctx.raycontrol.controllers||[];
    const primary=this.equippedSide||this.ctx.handedness||'right';
    const hand=side=>sources.find(row=>!row.desktop&&row.enabled!==false&&(row.controller.userData.gripObject?.visible??row.controller.visible)&&row.inputSource?.handedness===side&&
      (!row.inputSource.hand||row.controller.userData.xrHandContact?.valid))?.controller;
    const secondary=primary==='right'?'left':'right';
    const usable=side=>{const c=hand(side);return c&&this.readerAvailable(c)?c:null;};
    const right=this.ctx.vrMode&&(usable(primary)||!this.equippedSide&&usable(secondary)),other=this.ctx.vrMode&&hand(secondary);
    // The wrist display follows tracking without claiming the hand for cargo.
    const left=other&&hand(primary)&&(!this.scannerEquipped||other!==right)?other:null;
    const available=!this.ctx.vrMode||!this.ctx.renderer?.xr?.getSession||this.xrAvailable();
    this.setScannerHand(this.scannerEquipped&&available&&right||null);
    this.tabletHand=left||null;
    const mount=(object,parent,position,rotation)=>{
      if(object.parent!==parent){parent.add(object);object.position.fromArray(position);object.rotation.set(...rotation);}
      object.visible=true;
    };
    if(this.scannerHand){
      const grip=right.userData.gripObject,frame=grip?.xrToolFrame||grip||right;
      if(this.gun.parent!==frame){
        frame.add(this.gun);
        this.gun.position.copy(this.gun.handle.position).negate();
        this.gun.quaternion.set(0,0,0,1);
      }
      this.gun.visible=true;
      const trigger=sources.find(row=>row.controller===right)?.inputSource?.gamepad?.buttons?.[0];
      const pressure=right.userData.xrHandContact?.pinching?1:trigger?.value??Number(!!trigger?.pressed);
      this.gun.trigger.position.z=-.018+.003*Math.max(0,Math.min(1,pressure));
    }else if(this.scannerEquipped&&!this.ctx.vrMode){
      mount(this.gun,camera,[.19,-.14,-.32],[0,0,-.12]);
      this.gun.trigger.position.z=-.018;
    }else this.gun.visible=false;
    if(this.ctx.vrMode&&this.opened)mount(this.tablet,left&&left.userData.gripObject&&left.userData.gripObject.visible?left.userData.gripObject:left||camera,left?[0,.08,-.075]:[-.20,-.19,-.47],left?[-.5,0,0]:[-.15,.16,0]);
    else this.tablet.visible=false;
    if(this.ctx.vrMode&&this.ctx.renderer?.xr?.getSession){
      this.tablet.visible=this.opened&&available&&!!(hand(primary)||hand(secondary)||sources.some(s=>s.inputSource?.hand&&s.controller.userData.xrHandContact?.pokeValid));
      if(left&&this.tablet.visible){
        const eyeCamera=this.ctx.renderer.xr.getCamera?.(camera)||camera;
        this.xrEye=this.xrEye||new THREE.Vector3();
        const wrist=left.userData.xrHandContact?.wrist,space=left.userData.gripObject?.parent||left.parent;
        if(wrist&&space){
          this.wristPoint=this.wristPoint||new THREE.Vector3();
          this.wristPoint.copy(wrist);space.localToWorld(this.wristPoint);
          this.tablet.parent.worldToLocal(this.wristPoint);this.wristPoint.y+=.075;
          this.tablet.position.copy(this.wristPoint);
        }
        this.tablet.lookAt(this.xrEye.setFromMatrixPosition(eyeCamera.matrixWorld));
      }
    }
  }
  toggle(followNearby=true, {showCarton=true}={}) {
    if(!this.controller.current())return false;
    if(!this.ctx.vrMode&&!this.opened&&this.runtime?.held?.size){
      for(const hand of this.runtime.held.keys())if(!hand.userData.sharedRemoteGrab){
        this.runtime.notify?.('Suelta la carga para volver a usar el lector.');return false;
      }
    }
    let carton;
    if(!this.opened&&this.handTask){
      this.updateHandTask();
      if(!this.ctx.vrMode&&['held','pending','settling'].includes(this.handTask?.stage)){
        this.runtime.notify?.(this.handTask.hint);return false;
      }
      if(!this.ctx.vrMode||this.handTask?.stage==='done'){
        if(showCarton&&!this.unreadScan&&this.handTask?.stage==='done'&&this.handTask.cartonId){
          carton=this.runtime.packingChallenge?.product(this.handTask.cartonId);
        }
        this.clearHandTask();
        if(!this.unreadScan){
          this.productPhoto?.cancel?.();this.productPhoto=null;this.selection=null;
          this.selected=null;this.page=0;
        }
      }
    }
    this.opened=!this.opened;this.lastSignature='';
    if(this.opened){
      if(carton){
        this.selectProductCard(carton);
        this.message='Caja de embalaje seleccionada.';
      }else if(followNearby&&!this.handTask){
        if(this.unreadScan&&this.selection){
          if(this.equipment)this.equipment.follow=false;
          this.page=0;
        }else if(this.equipment){
          this.equipment.beginProximity();
        }
        this.unreadScan=false;
      }
      if(this.ctx.vrMode)this.ctx.warehouseXR=this;
      this.mountTools();this.reconcile();this.syncDesktopPresentation();this.load();this.refresh();
    }else{
      if(!this.scannerEquipped&&this.ctx.warehouseXR===this)delete this.ctx.warehouseXR;
      if(this.tablet)this.tablet.visible=false;
      this.hideDesktopPanel(true);
    }
    const btn=this.controller.panel?.dockButtons?.warehouse;if(btn)btn.setAttribute('aria-pressed',String(this.opened));
    return this.opened;
  }
  desktopBlocked(){
    const ctx=this.ctx;
    return ctx.vrMode||ctx.editor?.active||ctx.studioMenuOpen||ctx.publicDialogOpen||ctx.studio?.drawer?.hidden===false||
      ctx.assistantPanelOpen||ctx.externalDevicePanelOpen||ctx.voicePanelOpen;
  }
  ownsDesktopFocus(target=this.dom.activeElement){
    return !!(this.desktopActive&&target?.nodeType&&this.panel?.contains(target));
  }
  sceneHasDesktopFocus(target){
    if(!this.desktopActive||this.ctx.vrMode)return false;
    return !!(this.ctx.desktopLook?.isLocked||this.dom.pointerLockElement||
      this.desktopSceneActive&&(target===this.dom.body||target===this.dom.documentElement||target===this.ctx.renderer?.domElement));
  }
  blocksVehicleInput(){
    return this.ctx.vrMode?this.opened||this.scannerEquipped:this.opened&&this.ownsDesktopFocus();
  }
  leaveDesktopControls(){
    // The canvas need not be focusable. Following keys should target the scene.
    if(this.ownsDesktopFocus())this.dom.activeElement.blur();
    this.desktopSceneActive=true;this.previousFocus=null;this.restoreLook=false;
  }
  handlePanelKey(event){
    if(event.target===this.panel&&this.desktopActive&&this.opened&&!this.ctx.drivingVehicle&&
      /^Key[WASD]$/.test(event.code)&&!event.repeat&&!event.isComposing&&!event.defaultPrevented&&
      !event.ctrlKey&&!event.altKey&&!event.metaKey&&!this.desktopBlocked()&&!this.ctx.practiceReadingPanelOpen&&this.controller.current()){
      // Allow this original keydown to bubble to the same walking controller
      // that will receive its keyup. Child controls keep their native keys.
      this.leaveDesktopControls();
      return;
    }
    event.stopPropagation();
  }
  handleDesktopKey(event){
    if(event.defaultPrevented||event.repeat||event.altKey||event.ctrlKey||event.metaKey||this.desktopBlocked()||!this.controller.current())return;
    const target=event.target,inside=this.ownsDesktopFocus(target);
    if(!inside&&(target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName)))return;
    if(event.code==='Escape'&&this.workbench?.equipped&&!this.ctx.vrMode){
      this.workbench.park();
    }else if(event.code==='Digit8'||event.key==='8'&&event.code==='Numpad8'){
      if(!this.opened&&this.ctx.practiceReadingPanelOpen)this.controller.panel?.closePanels?.('warehouse');
      this.toggle();
    }else if(this.opened&&(event.code==='Tab'||event.code==='Escape')&&this.sceneHasDesktopFocus(target)){
      this.takeDesktopControls();this.panel.focus({preventScroll:true});
    }else if(this.opened&&event.code==='Escape')this.toggle();
    else if(inside&&(event.code==='PageUp'||event.code==='PageDown'))this.step(event.code==='PageUp'?-1:1);
    else return;
    event.preventDefault();event.stopImmediatePropagation();
  }
  syncDesktopPresentation(){
    if(this.ctx.vrMode){if(this.desktopActive)this.hideDesktopPanel(false);return;}
    if(this.desktopActive)return;
    this.ensurePanel();
    if(!this.panel)return;
    this.desktopActive=true;
    this.previousFocus=this.dom.activeElement;
    this.panel.hidden=false;this.lastSignature='';
    this.takeDesktopControls();
    this.panel.focus({preventScroll:true});
  }
  takeDesktopControls(){
    this.desktopSceneActive=false;
    this.openedVehicle=this.ctx.drivingVehicle;
    const look=this.ctx.desktopLook;
    this.restoreLook=!!(look?.isLocked||this.dom.pointerLockElement);
    if(this.restoreLook){if(look?.unlock)look.unlock();else this.dom.exitPointerLock?.();}
    const hooks=this.controller.editor.hooks||this.ctx.editor?.hooks;
    hooks?.clearKeyboard?.();
    this.ctx.input?.reset?.();
    this.ctx.vehicleDriving?.resetInput?.();
    this.ctx.mobileNavigation?.reset?.('warehouse');
  }
  hideDesktopPanel(resumeLook){
    if(this.panel)this.panel.hidden=true;
    if(!this.desktopActive)return;
    this.desktopActive=false;this.desktopSceneActive=false;
    const focus=this.previousFocus,restore=this.restoreLook&&resumeLook&&!this.desktopBlocked()&&this.openedVehicle===this.ctx.drivingVehicle;
    this.restoreLook=false;this.previousFocus=null;this.openedVehicle=null;
    if(resumeLook&&focus?.isConnected)focus.focus?.({preventScroll:true});
    if(restore&&!this.ctx.desktopLook?.isLocked&&!this.dom.pointerLockElement)this.ctx.desktopLook?.lock?.();
  }
  ensurePanel() {
    if(this.panel||!this.dom.body)return;
    const panel=this.panel=this.dom.createElement('section');panel.className='st-warehouse-tablet';panel.hidden=true;
    panel.tabIndex=-1;panel.setAttribute('aria-label','Tableta WMS');
    panel.addEventListener('focusin',event=>{
      if(this.desktopActive&&this.desktopSceneActive&&!this.ownsDesktopFocus(event.relatedTarget))this.takeDesktopControls();
    });
    panel.addEventListener('focusout',event=>{
      if(this.desktopActive&&event.relatedTarget&&!this.ownsDesktopFocus(event.relatedTarget)){
        this.desktopSceneActive=true;this.previousFocus=null;this.restoreLook=false;
      }
    });
    const add=(tag,text,parent=panel)=>{const node=this.dom.createElement(tag);node.textContent=text;parent.appendChild(node);return node;};
    const screen=add('div','');screen.className='st-wms-screen';
    const head=add('header','',screen);head.className='st-wms-toolbar st-wms-head';
    add('strong','Tableta WMS',head);
    const button=(name,action,parent)=>{const b=add('button',name,parent);b.type='button';b.addEventListener('click',action);return b;};
    this.scannerButton=button('Activar lector',()=>this.setScanner(!this.scannerEquipped),head);
    if(this.equipment)button('Equipos',()=>this.equipment.open(),head).setAttribute('data-wms-equipment','');
    this.scannerButton.setAttribute('data-wms-scanner','');
    const close=button('Guardar tableta',()=>this.toggle(),head);
    close.setAttribute('data-wms-close','');close.setAttribute('aria-keyshortcuts','Escape 8');close.title='Guardar tableta (8 o Esc)';
    const navigation=add('div','',screen);navigation.className='st-wms-navigation';
    const label=add('label','Consultar',navigation);
    this.section=add('select','',label);this.section.setAttribute('aria-label','Sección de la tableta');
    this.section.addEventListener('change',()=>{this.page=Number(this.section.value);if(this.equipment)this.equipment.follow=this.pages[this.page]?.name==='Equipo cercano';this.refresh();});
    this.pageNumber=add('span','',navigation);this.pageNumber.className='st-wms-pagination';
    this.list=add('ul','',screen);this.list.tabIndex=0;this.list.setAttribute('aria-label','Datos de almacén');
    const help=add('p','',screen);help.className='st-wms-status';
    this.status=add('span','',help);this.status.setAttribute('role','status');
    add('br','',help);
    add('span','Clic en la escena para mirar, WASD para moverte y Tab para volver a la tableta.',help);
    const footer=add('div','',screen);footer.className='st-wms-toolbar st-wms-actions';
    const previous=button('Anterior',()=>this.step(-1),footer);previous.title='Página anterior (Re Pág)';
    const scan=this.scanButton=button('Leer al centro',()=>this.scan(),footer);
    scan.setAttribute('data-wms-scan','');scan.title='Escanear la etiqueta en el centro de la escena';
    const next=button('Siguiente',()=>this.step(1),footer);next.title='Página siguiente (Av Pág)';
    panel.addEventListener('keydown',event=>this.handlePanelKey(event));
    for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','wheel','keyup'])
      panel.addEventListener(type,event=>event.stopPropagation());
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
  step(by){if(!this.pages?.length)return;this.page=(this.page+by+this.pages.length)%this.pages.length;if(this.equipment)this.equipment.follow=this.pages[this.page]?.name==='Equipo cercano';this.refresh();}
  canOperate(){return this.ctx.studio?.room?.role!=='observer'&&this.controller.options.canRecord?.()!==false;}
  canTakeSelection(){
    if(!this.selection||this.ctx.drivingVehicle||!this.runtime.pickScannedProduct||!this.canOperate())return false;
    let {product,box}=this.selection;
    if(this.runtime.products.get(product.object)!==product){
      // Synchronization can rebuild records between reading a sticker and pressing its button.
      // Rebind only by the same physical actor/entry, never by a shared SKU.
      const actor=product.record?.id,entry=product.sourceEntry?.id;
      product=this.runtime.products.get(product.object)||[...this.runtime.products.values()].find(p=>
        actor&&p.record?.id===actor||entry&&p.sourceEntry?.id===entry);
      if(!product)return false;
      const identity=this.identity(product);
      if(box){box=identity.boxes.find(b=>b.boxId===this.selected.code);if(!box)return false;}
      else if(identity.code!==this.selected.code)return false;
      this.selection={product,box};
    }
    if(product.heldBy)return false;
    if(box){
      const {entryId,boxId}=box;
      return !!(entryId&&product.record?.components.product?.config.manualUnpacking||
        product.sourceEntry?.members?.some(m=>entryId&&m.id===entryId||boxId&&m.spec?.operationState?.boxId===boxId));
    }
    return !!this.runtime.manualProducts.policy(product).allowed;
  }
  takeSelection(fromScene=false){
    if(!this.opened&&!fromScene||!this.controller.current()||!this.canTakeSelection())return false;
    const {product,box}=this.selection,xr=!!this.ctx.vrMode;
    const result=xr?null:this.runtime.pickScannedProduct(product,box);
    if(result&&!result.ok){this.handNotice=result.message;this.leaveDesktopControls();this.refresh();return false;}
    if(!xr&&this.scannerEquipped)this.setScanner(false);
    if(!fromScene)this.toggle();
    const task=this.handTask={product:result?.product||(!box&&product),entryId:box?.entryId,boxId:box?.boxId,code:this.selected.code,
      stage:xr?'reach':result.pending?'pending':'held',xr,resumeReader:fromScene&&!xr};
    task.hint=xr?'Toca la unidad escaneada y mantén el agarre. Suéltala dentro de la caja.':result.message;
    this.runtime.notify?.(task.hint);
    this.updateHandTask();return true;
  }
  releaseSelection(){
    const task=this.handTask;
    if(!task||task.xr||this.ctx.drivingVehicle)return false;
    const held=this.runtime.held.get(this.ctx.desktopController);
    if(!held||held!==task.product)return false;
    const result=this.runtime.releaseScannedProduct();
    task.hint=result.message;
    task.releaseBlocked=!result.ok;
    if(result.ok)task.stage='settling';
    this.updateHandTask();return true;
  }
  clearHandTask(){
    this.handTask=null;this.handNotice='';
    if(this.handPanel)this.handPanel.hidden=true;
  }
  updateHandTask(){
    const task=this.handTask;
    if(!task)return;
    if(task.xr!==!!this.ctx.vrMode){this.clearHandTask();return;}
    if(task.stage==='reach'||task.stage==='pending'){
      for(const [hand,held] of this.runtime.held){
        if(!hand.userData.sharedRemoteGrab&&(held===task.product||held.object===task.product?.object||
          task.entryId&&held.sourceEntry?.id===task.entryId||task.boxId&&held.sourceEntry?.spec?.operationState?.boxId===task.boxId)){
          task.product=held;break;
        }
      }
    }
    const roomState=task.product&&this.ctx.studio?.sharedGrabs?.stateFor(task.product);
    const local=task.product?.heldBy&&this.runtime.held.get(task.product.heldBy)===task.product&&!task.product.heldBy.userData.sharedRemoteGrab;
    if(local){
      if(task.stage!=='held')task.hint=task.xr?'Lleva el producto hasta la abertura de la caja y abre la mano.':'Lleva el producto hasta la abertura de la caja y haz clic para soltarlo.';
      task.stage='held';
    }else if(task.stage==='pending'&&roomState!=='pending'){
      task.stage='done';task.hint='La sala no confirmó el agarre. Puedes volver al lector.';
    }else if(task.stage==='held'||task.stage==='settling'){
      if(roomState==='releasing'){task.stage='settling';task.hint='Consultando la colocación en la sala…';}
      else{
        // A room checkpoint may have replaced the local representation of a detached carton.
        const id=task.product.sourceEntry?.id;
        const live=this.runtime.products.get(task.product.object)||
          id&&[...this.runtime.products.values()].find(p=>p.sourceEntry?.id===id);
        task.cartonId=this.runtime.packingChallenge?.idOf(live?.packedInto);
        task.stage='done';task.hint=live?.packedInto?'Producto colocado en la caja.':live?'Producto soltado.':'Consulta la ubicación actual en la tableta.';
        this.handNotice=task.hint;this.runtime.notify?.(task.hint);
      }
    }
    if(task.resumeReader&&task.stage==='done'){
      this.clearHandTask();this.setScanner(true);return;
    }
    if(!task.xr)this.showHandControls(task);
  }
  showHandControls(task){
    if(!this.dom.body)return;
    if(!this.handPanel){
      const panel=this.handPanel=this.dom.createElement('aside');panel.className='st-wms-hand-controls';
      panel.setAttribute('aria-label','Manipulación del producto');
      this.handStatus=this.dom.createElement('span');this.handStatus.setAttribute('role','status');panel.appendChild(this.handStatus);
      const button=(label,attr,action)=>{const b=this.dom.createElement('button');b.type='button';b.textContent=label;
        b.setAttribute(attr,'');b.addEventListener('click',action);panel.appendChild(b);return b;};
      this.releaseButton=button('Soltar producto','data-wms-release',()=>this.releaseSelection());
      this.cartonButton=button('Preparar caja','data-wms-carton',()=>this.toggle(false));
      this.readerButton=button('Escanear otro','data-wms-reader',()=>{if(this.toggle(false,{showCarton:false}))this.setScanner(true);});
      for(const type of ['pointerdown','pointerup','mousedown','mouseup','click'])panel.addEventListener(type,e=>e.stopPropagation());
      this.dom.body.appendChild(panel);
    }
    const hidden=!!(this.ctx.drivingVehicle||this.desktopBlocked()||this.ctx.practiceReadingPanelOpen);
    if(this.handPanel.hidden!==hidden)this.handPanel.hidden=hidden;
    const guide=task.stage==='held'&&this.runtime.productFeedback?.placementHint(task.product?.object);
    const placement=guide?(task.releaseBlocked?'blocked':guide.ready?'ready':'aiming'):'';
    if(this.handPanel.dataset.placement!==placement)this.handPanel.dataset.placement=placement;
    const report=task.code+' · '+(guide&&!task.releaseBlocked?guide.text:task.hint);
    if(this.handStatus.textContent!==report)this.handStatus.textContent=report;
    const hideRelease=task.stage!=='held',hideReader=task.stage!=='done';
    if(this.releaseButton.hidden!==hideRelease)this.releaseButton.hidden=hideRelease;
    this.cartonButton.hidden=hideReader||!task.cartonId;
    if(this.readerButton.hidden!==hideReader)this.readerButton.hidden=hideReader;
  }
  showProductCard(row,photo,canTake){
    const card=this.dom.createElement('li');card.className='st-wms-product-card';
    card.dataset.code=row.code;card.dataset.sku=row.sku;
    const figure=this.dom.createElement('figure');
    if(photo.source==='catalog'||photo.source==='model')figure.appendChild(photo.canvas);
    const caption=this.dom.createElement('figcaption');caption.textContent=photo.caption;figure.appendChild(caption);
    const summary=this.dom.createElement('div');
    const name=this.dom.createElement('strong');name.textContent=row.name;
    const reference=this.dom.createElement('span');reference.textContent='Referencia SKU · '+row.sku;
    const code=this.dom.createElement('span');code.textContent='Etiqueta · '+row.code;
    summary.append(name,reference,code);
    if(canTake){
      const take=this.dom.createElement('button');take.type='button';take.textContent='Tomar producto';
      take.setAttribute('data-wms-take','');take.addEventListener('click',()=>this.takeSelection());summary.appendChild(take);
    }
    card.append(figure,summary);this.list.appendChild(card);
  }
  refresh() {
    if(!this.opened)return;
    const rows=Array.from(this.runtime.products.values())
      .filter(p=>p.object.parent&&!p.packedInto&&!p.palletAssemblyOwner)
      .map(p=>this.describe(p));
    const selected=this.selection?.box&&this.labels.has(this.selection.product)?
      this.describe(this.selection.product,this.selection.box):rows.find(row=>row.code===this.selected?.code)||this.selected;
    const packing=this.runtime.packingChallenge?.status();
    const groups=this.sections(rows,selected);
    const previous=this.pages?.[this.page];
    const showNearby=this.equipment?.observe();
    if(this.equipment)groups.push(...this.equipment.pages());
    this.pages=(packing?.available ? addPackingPage(groups,packing) : groups).flatMap(sectionRows);
    if(showNearby)this.page=this.pages.findIndex(p=>p.name==='Equipo cercano');
    else if(previous){
      const first=this.pages.findIndex(p=>p.name===previous.name);
      if(first>=0)this.page=first+Math.min(previous.part||1,this.pages[first].parts)-1;
    }
    this.page=Math.max(0,Math.min(this.page,this.pages.length-1));const page=this.pages[this.page];
    const title=page.name+(page.parts>1?' · '+page.part+'/'+page.parts:'');
    const sections=this.pages.map((p,i)=>p.part===1?[i,p.name]:null).filter(Boolean);
    const reading=page.name==='Lectura'&&page.part===1&&selected;
    if(reading&&this.selection&&this.productPhoto?.source==='model'){
      const {product,box}=this.selection,state=this.cartonPhotoState(product,box);
      if(state!=null&&state!==this.productPhotoState)this.updateProductPhoto(product,box,selected,state);
    }
    const photo=reading&&this.productPhoto;
    let card=selected;
    if(photo&&this.manifest.operatingData&&!this.selection?.box&&selected.physicalItems.length>1){
      card={...selected,name:'Carga mixta',sku:selected.physicalItems.map(([sku,quantity])=>sku+' × '+quantity).join(' · ')};
    }
    const boxControls=this.packingButtons=packingControls(this,page,packing);
    const canTake=photo&&this.canTakeSelection(),notice=this.equipment?.statusFor(page)||this.handNotice||this.message;
    const photoKey=photo&&[card.code,card.sku,photo.source,canTake,this.productPhotoState];
    const actionLabels=this.equipment?.controls(page).map(action=>action.label);
    const equipmentTarget=actionLabels?.length?this.equipment.focus:null;
    const modelKey=this.equipment?.visuals(page).map(card=>[card.key,card.label]);
    const nearbyCard=page.name==='Equipo cercano'&&modelKey?.length;
    const signature=JSON.stringify([page,sections,notice,this.ctx.vrMode,photoKey,this.scannerEquipped,boxControls,equipmentTarget,actionLabels,modelKey]);if(signature===this.lastSignature)return;this.lastSignature=signature;
    if(this.panel&&!this.ctx.vrMode){
      this.scannerButton.textContent=this.scannerEquipped?'Guardar lector':'Activar lector';
      this.scannerButton.setAttribute('aria-pressed',String(this.scannerEquipped));
      this.scanButton.disabled=!this.scannerEquipped;
      this.pageNumber.textContent='Página '+(this.page+1)+' de '+this.pages.length;
      const sectionKey=JSON.stringify(sections);
      if(sectionKey!==this.sectionKey){
        this.section.textContent='';
        for(const [i,name] of sections){const option=this.dom.createElement('option');option.value=String(i);option.textContent=name;this.section.appendChild(option);}
        this.sectionKey=sectionKey;
      }
      this.section.value=String(this.page-page.part+1);
      const contentKey=JSON.stringify([this.page,page.lines,photoKey,boxControls,equipmentTarget,actionLabels,modelKey]);
      if(contentKey!==this.contentKey){
        const equipmentView=actionLabels?.length?this.equipment.mode:null;
        const packingTarget=boxControls?.id;
        const sameContent=this.contentPage===this.page&&this.contentPackingTarget===packingTarget&&
          this.contentEquipmentView===equipmentView&&this.contentEquipmentTarget===equipmentTarget;
        const scrollTop=sameContent?this.list.scrollTop:0;
        this.list.textContent='';this.list.setAttribute('aria-label',title);
        showPackingAction(this,boxControls);
        if(photo)this.showProductCard(card,photo,canTake);
        const lines=modelKey?.length&&!nearbyCard?[]:photo?page.lines.slice(2):page.lines;
        for(const line of lines){const li=this.dom.createElement('li');li.textContent=line;this.list.appendChild(li);}
        this.equipment?.renderDOM(page);
        this.list.scrollTop=scrollTop;this.contentPage=this.page;this.contentPackingTarget=packingTarget;
        this.contentEquipmentView=equipmentView;this.contentEquipmentTarget=equipmentTarget;this.contentKey=contentKey;
      }
      this.status.textContent=notice;
    }
    if(!this.screenSurface||!this.ctx.vrMode)return;
    const {ctx,texture}=this.screenSurface;
    ctx.fillStyle='#10282f';ctx.fillRect(0,0,900,580);ctx.fillStyle='#7ae1bd';ctx.font='bold 34px sans-serif';ctx.fillText('WMS   /   '+title,24,53,this.equipment?675:850);
    if(photo){
      if(photo.source==='catalog'||photo.source==='model')ctx.drawImage(photo.canvas,24,77,230,151);
      ctx.fillStyle='#b5cbc9';ctx.font='19px sans-serif';ctx.fillText(photo.caption,24,251,234);
      ctx.fillStyle='#edf6f5';ctx.font='bold 31px sans-serif';ctx.fillText(card.name,280,118,594);
      ctx.font='25px sans-serif';ctx.fillText('Referencia SKU · '+card.sku,280,166,594);
      ctx.fillText('Etiqueta · '+card.code,280,207,594);
      if(canTake){
        const r=productActionArea;ctx.fillStyle='#79dcc0';ctx.fillRect(r.x,r.y,r.width,r.height);
        ctx.fillStyle='#0f302d';ctx.font='bold 25px sans-serif';ctx.fillText('Tomar con la mano libre',r.x+12,r.y+32,r.width-24);
      }
      ctx.fillStyle='#edf6f5';
      ctx.font='23px sans-serif';page.lines.slice(2,boxControls?4:undefined).forEach((line,i)=>ctx.fillText(line,24,289+i*36,850));
    }else if(nearbyCard||(!modelKey?.length&&actionLabels?.length)){
      const x=nearbyCard?461:24;
      ctx.fillStyle='#edf6f5';ctx.font='23px sans-serif';page.lines.forEach((line,i)=>ctx.fillText(line,x,89+i*28,874-x));
    }else if(!modelKey?.length){
      ctx.fillStyle='#edf6f5';ctx.font='27px sans-serif';page.lines.slice(0,boxControls?5:undefined).forEach((line,i)=>ctx.fillText(line,24,111+i*47,850));
    }
    this.equipment?.draw(ctx,page);
    ctx.fillStyle='#b5cbc9';ctx.font='22px sans-serif';ctx.fillText(notice,24,468,850);
    ctx.fillStyle='#214a50';ctx.fillRect(0,490,900,90);ctx.fillStyle='#fff';ctx.font='bold 28px sans-serif';
    if(this.scannerEquipped){ctx.fillStyle='#276951';ctx.fillRect(225,490,225,90);ctx.fillStyle='#fff';}
    ['‹ Anterior',this.scannerEquipped?'Guardar lector':'Activar lector','Cerrar tableta','Siguiente ›'].forEach((s,i)=>ctx.fillText(s,12+i*225,549,202));texture.needsUpdate=true;
    showPackingAction(this,boxControls);
  }
  setRay(source,evt) {
    if(source){
      source.updateWorldMatrix(true,false);this.ray.ray.origin.setFromMatrixPosition(source.matrixWorld);
      this.ray.ray.direction.set(0,0,-1).transformDirection(source.matrixWorld);
    }else{
      const xy=this.rayNDC.set(0,0),canvas=this.ctx.renderer?.domElement;
      if(evt&&Number.isFinite(evt.clientX)&&canvas&&!this.dom.pointerLockElement){
        const rect=canvas.getBoundingClientRect();xy.set(2*(evt.clientX-rect.left)/rect.width-1,1-2*(evt.clientY-rect.top)/rect.height);
      }
      this.ctx.camera.updateWorldMatrix(true,false);this.ray.setFromCamera(xy,this.ctx.camera);
    }
  }
  handleDesktopSelect(event){
    if(this.desktopBlocked()||!this.controller.current())return false;
    if(this.handTask?.stage==='pending'||this.releaseSelection())return true;
    if(this.selectDock(null,event)||this.scannerEquipped&&this.scan(null,event,true)||this.workbench?.select(null,event))return true;
    if(this.opened)this.leaveDesktopControls();
    return false;
  }
  takeReadUnit(result){
    const attempt=this.runtime?.packingChallenge?.attempt;
    const selected=this.selection?.product;
    if(attempt?.phase!=='running'||!selected||selected.packedInto||this.selection.box||
        !attempt.scanned.includes(this.runtime.packingChallenge.idOf(selected)))return false;
    if(result?.product)return result.product===selected&&!result.box&&this.takeSelection(true);
    // After a successful read, the whole bottle is a handle. Keep the same
    // reach and line-of-sight checks used by the ordinary desktop grip.
    const body=result?.hit||this.ray.intersectObject(selected.object,true).find(hit=>
      !hit.object.userData.editorRuntimeHelper&&attached(hit.object,selected.object));
    if(!body||!attached(body.object,selected.object)||
        this.ctx.collisionWorld?.rayBlocked?.(this.ray.ray.origin,body.point,{ignore:[selected.object,this.ctx.desktopController]}))return false;
    return this.takeSelection(true);
  }
  aimReader(source) {
    // The menu ray can point elsewhere. Read through the physical aperture.
    if(!source?.userData.gripObject)return true;
    if(!this.gun.visible||!source.userData.gripObject.visible||source!==this.scannerHand)return false;
    this.gun.updateWorldMatrix(true,false);
    this.ray.ray.origin.copy(this.laser.position).applyMatrix4(this.gun.matrixWorld);
    this.ray.ray.direction.copy(GUN_FORWARD).transformDirection(this.gun.matrixWorld);
    return true;
  }
  scan(source,evt,onlyIfLabel=false) {
    if(!this.scannerEquipped||!this.controller.current())return false;
    if(source&&this.ctx.vrMode&&source!==this.scannerHand)return false;
    this.setRay(source,evt);
    if(source&&this.screen&&this.tablet.visible){
      this.screen.updateWorldMatrix(true,false);const touch=this.ray.intersectObject(this.screen)[0];
      if(touch){this.pressScreen(touch.uv);return true;}
    }
    if(!this.aimReader(source))return false;
    const result=this.readTarget(),now=Date.now();
    this.aimResult=result;this.nextAimAt=now+100;
    if(onlyIfLabel&&!source&&this.takeReadUnit(result))return true;
    if(!result?.product&&onlyIfLabel){this.drawLaser(now);return false;}
    if(result?.product)this.capture(result.product,result.box);
    else this.message='Etiqueta fuera de la mira. Acércate a una cara etiquetada de la carga.';
    this.refresh();
    // Preparing a new product thumbnail can take a frame on a busy GPU.
    // Keep the confirmation visible after the card is ready to display.
    const shownAt=Date.now();
    if(result?.product){
      this.confirmedRead={...result,until:shownAt+450};
      this.startReadFlash(result,shownAt);
    }
    this.drawLaser(shownAt);return true;
  }
  startReadFlash({hit},now){
    const face=hit.object;
    if(!this.readFlash){
      const material=new THREE.ShaderMaterial({
        uniforms:{progress:{value:0},rows:{value:1},row:{value:0}},
        vertexShader:'varying vec2 surfaceUV; void main(){surfaceUV=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader:`
          uniform float progress, rows, row;
          varying vec2 surfaceUV;
          void main(){
            float y=(1.0-surfaceUV.y)*rows-row;
            if(y<0.0||y>1.0)discard;
            float sweep=1.0-smoothstep(0.0,0.16,abs(y-mix(-0.1,1.1,progress)));
            gl_FragColor=vec4(mix(vec3(0.10,0.96,0.59),vec3(0.85,1.0,0.91),sweep),
              (0.34+0.58*sweep)*(1.0-progress));
          }`,
        transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-3,polygonOffsetUnits:-2
      });
      this.readFlash=helper(new THREE.Mesh(face.geometry,material));
      this.readFlash.name='Destello de lectura';this.readFlash.raycast=()=>{};
      this.readFlash.renderOrder=1;
    }
    // Reuse the hit face itself, including the curvature or carton atlas UVs.
    const flash=this.readFlash,uniforms=flash.material.uniforms;
    flash.geometry=face.geometry;
    uniforms.rows.value=face.userData.warehouseBoxes?face.material.map.image.height/128:1;
    uniforms.row.value=face.userData.warehouseBoxes?Math.floor(hit.faceIndex/2):0;
    uniforms.progress.value=0;face.add(flash);
    this.flashStartedAt=now;
  }
  clearReadFlash(){
    const flash=this.readFlash;
    if(flash?.parent)flash.parent.remove(flash);
    if(flash)flash.geometry=null;
  }
  updateReadFlash(now){
    if(!this.readFlash?.parent)return;
    const progress=(now-this.flashStartedAt)/300;
    if(progress>=1)this.clearReadFlash();
    else this.readFlash.material.uniforms.progress.value=Math.max(0,progress);
  }
  readTarget(){
    const root=this.controller.editor.document.getRoot(this.manifest.roomId),labelOwners=new Map();
    for(const [p,label] of this.labels){
      if(!root||!attached(label.root,root))continue;
      label.root.updateWorldMatrix(true,true);
      for(const mesh of label.root.children)if(mesh.visible)labelOwners.set(mesh,p);
    }
    const hit=this.ray.intersectObjects([...labelOwners.keys()],false)[0];
    if(!hit)return null;
    // Only check the room geometry when a label is actually under the ray.
    // The red aiming beam is depth-tested against the rendered scene on misses.
    const meshes=[];
    root.updateWorldMatrix(true,true);
    root.traverseVisible(n=>{if(n.isMesh&&!n.userData.editorHelper&&!n.userData.editorRuntimeHelper&&n.material?.visible!==false)meshes.push(n);});
    const nearestBlocker=ray=>ray.intersectObjects(meshes,false).find(h=>{
      const material=Array.isArray(h.object.material)?h.object.material[h.face?.materialIndex]:h.object.material;
      return h.distance<ray.far-.00001&&material?.visible!==false&&!(material?.transparent&&material.opacity<.2);
    });
    const far=this.ray.far;this.ray.far=hit.distance;
    try{
      const blocked=nearestBlocker(this.ray);
      if(blocked)return {hit:blocked};
    }finally{this.ray.far=far;}
    // In desktop view the scanner is to one side of the camera. A rack post
    // can hide a sticker from its aperture even when the central sight sees it.
    if(this.laser&&this.gun.visible&&!this.ctx.vrMode){
      this.aimDesktopGun(hit.point);
      const optical=this.emitterRay;
      this.gun.localToWorld(optical.ray.origin.copy(this.laser.position));
      optical.ray.direction.subVectors(hit.point,optical.ray.origin);
      optical.far=optical.ray.direction.length();optical.ray.direction.normalize();
      const blocked=nearestBlocker(optical);if(blocked)return {hit:blocked};
    }
    return {hit,localPoint:hit.object.worldToLocal(hit.point.clone()),product:labelOwners.get(hit.object),
      box:hit.object.userData.warehouseBoxes?.[Math.floor(hit.faceIndex/2)]};
  }
  aimDesktopGun(point){
    const gun=this.gun,aim=gun.parent.worldToLocal(this.gunAim.copy(point));
    // Draw the hand back when looking closely at a carton so the aperture
    // remains on the operator's side of the sticker.
    gun.position.z=Math.max(-.32,Math.min(-.025,aim.z+.23));
    gun.quaternion.setFromUnitVectors(GUN_FORWARD,aim.sub(gun.position).normalize());gun.rotateZ(-.12);
    gun.updateWorldMatrix(true,false);
  }
  drawLaser(now){
    if(!this.laser||!this.gun.visible)return;
    const result=this.aimResult,read=this.confirmedRead;
    const confirmed=result?.product&&read?.product===result.product&&read.box===result.box&&now<read.until;
    this.laser.material.color.setHex(confirmed?LASER_READ:result?.product?LASER_READY:LASER_AIM);
    if(result?.product){
      const contact=confirmed&&!this.ctx.vrMode?read:result;
      contact.hit.object.updateWorldMatrix(true,false);
      contact.hit.object.localToWorld(this.laserTarget.copy(contact.localPoint));
    }else if(result)this.laserTarget.copy(result.hit.point);
    else this.ray.ray.at(this.ray.far,this.laserTarget);
    if(!this.ctx.vrMode)this.aimDesktopGun(this.laserTarget);
    this.gun.updateWorldMatrix(true,false);this.gun.worldToLocal(this.laserTarget);
    // Between label tests a moving wrist must not bend the beam back toward
    // the last barcode. A trigger press always performs a fresh test.
    if(this.scannerHand?.userData.gripObject){
      const origin=this.laser.position;
      if(this.laserTarget.z>=origin.z||Math.hypot(this.laserTarget.x-origin.x,this.laserTarget.y-origin.y)>.006){
        this.laserTarget.copy(origin).z-=this.ray.far;
        this.laser.material.color.setHex(LASER_AIM);
        this.laserSpot.visible=false;
      }else this.laserSpot.visible=!!result?.product;
      this.laserTarget.x=origin.x;this.laserTarget.y=origin.y;
    }else this.laserSpot.visible=!!result?.product;
    this.laserSpot.position.copy(this.laserTarget);
    this.laserSpot.scale.setScalar(confirmed?1.65:1);
    const direction=this.laserTarget.sub(this.laser.position),length=direction.length();
    this.laser.visible=length>.001;
    if(this.laser.visible){
      this.laser.quaternion.setFromUnitVectors(BEAM_AXIS,direction.divideScalar(length));
      this.laser.scale.set(1,length,1);
    }
  }
  updateLaser(now){
    if(!this.laser)return;
    const source=this.scannerHand;
    const input=this.ctx.vrMode&&this.ctx.raycontrol?.controllers?.find(row=>row.controller===source);
    if(!this.gun.visible||(this.ctx.vrMode?(!source||source.userData.xrTouchActive||source.userData.xrRaySuppressed||
      input?.currentIntersection?.state.xrMenu):this.desktopBlocked())){
      this.laser.visible=this.laserSpot.visible=false;this.nextAimAt=0;return;
    }
    this.setRay(source,this.aimPointer);
    if(!this.aimReader(source)){this.laser.visible=this.laserSpot.visible=false;return;}
    if(now>=this.nextAimAt){
      this.aimResult=this.readTarget();this.nextAimAt=now+(source?50:100);
    }
    this.drawLaser(now);
  }
  cartonPhotoState(product,box) {
    if(box||!product.packing)return null;
    const challenge=this.runtime.packingChallenge,lid=challenge?.lids?.get(product.object);
    if(!lid||challenge.movingLids.has(lid))return null;
    return [lid.closed,lid.sealed,product.packing.items.size].join('/');
  }
  updateProductPhoto(product,box,row,state) {
    this.productPhoto?.cancel?.();
    this.productPhoto=scannedPhoto(this,product,box,row);
    this.productPhotoState=state;
  }
  selectProductCard(product,box) {
    this.handNotice='';
    if(this.equipment)this.equipment.follow=false;
    this.selection={product,box};
    const row=this.selected=this.describe(product,box);this.page=0;
    this.updateProductPhoto(product,box,row,this.cartonPhotoState(product,box));
    this.contentKey=null;this.lastSignature='';this.pages=null;
    return row;
  }
  capture(product,box) {
    this.unreadScan=!this.opened;
    const row=this.selectProductCard(product,box);
    if(!this.canOperate()){
      this.message='Consulta de observador. El historial muestra las lecturas registradas en la sala.';return;
    }
    if(!box)this.runtime.packingChallenge?.registerScan(product);
    const palletId=product.record?.id||product.object?.userData.editorId;
    if(this.manifest.practiceId==='CEDI-01'&&this.manifest.palletIds?.includes(palletId))
      this.controller.panel?.selectScannedPallet?.(palletId);
    const eventId=typeof crypto!=='undefined'&&crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    const event={eventId,code:row.code,sku:row.sku,place:row.place,quality:row.quality,lot:row.lot,units:row.units,time:this.runtime.time};
    this.tagScan?.(event,product,box);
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
    this.setupDocks();
    this.updateXRAccess();
    const now=Date.now();
    const challenge=this.runtime.packingChallenge;
    if(this.workbench&&this.workbench.station!==challenge?.station)this.releaseWorkbench();
    if(!this.workbench&&challenge?.attempt&&challenge.boxes.size){
      const root=this.controller.editor.document?.getRoot?.(this.manifest.roomId);
      if(root)this.workbench=new PackingWorkbench(this,root,sheet);
    }
    if(this.workbench)this.workbench.update(now);
    this.updateReadFlash(now);
    if(this.opened||this.scannerEquipped)this.mountTools();
    if(this.opened)this.syncDesktopPresentation();
    if(this.scannerEquipped)this.updateLaser(now);
    if(this.handTask)this.updateHandTask();
    if(now<this.nextAt)return;this.nextAt=now+500;
    this.equipment?.tick();
    for(const dock of this.docks)this.positionDock(dock);
    this.reconcile();if(this.opened)this.refresh();
    if(this.pending.size&&now>=(this.retryAt||0))this.flush();
  }
  releaseWorkbench(){
    if(this.workbench){this.workbench.dispose();disposeTree(this.workbench.view.group);this.workbench=null;}
  }
  dispose(){
    this.releaseWorkbench();
    this.clearReadFlash();this.readFlash?.material.dispose();this.readFlash=null;
    this.productPhoto?.cancel?.();this.productPhoto=null;
    this.releaseXRAccess();
    this.dom.defaultView?.removeEventListener('keydown',this.onDesktopKey,{capture:true});
    this.aimCanvas?.removeEventListener?.('pointermove',this.onAimMove);
    this.aimCanvas?.removeEventListener?.('pointerleave',this.onAimLeave);
    this.hideDesktopPanel(false);
    if(this.runtime?.warehouseTerminal===this)delete this.runtime.warehouseTerminal;
    for(const {view} of this.docks)view.parent?.remove(view);
    this.handPanel?.remove();this.handTask=null;
    for(const {root} of this.labels.values())disposeTree(root);
    this.labels.clear();disposeTree(this.tablet);disposeTree(this.gun);if(this.panel)this.panel.remove();
  }
}
