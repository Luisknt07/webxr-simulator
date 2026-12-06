import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import Terminal from '../../modules/logistica-industrial/practices/configurable/runtime/PracticeWarehouseTerminal.js';
const require=createRequire(import.meta.url);
const warehouse=require('../../modules/logistica-industrial/practices/configurable/PracticeWarehouseData.cjs');
const operating=require('../../modules/logistica-industrial/practices/configurable/CediOperatingData.cjs');
const native=require('../support/load-practice-scenes.cjs')(),T=native.THREE;
function handoffFixture(vrMode=false){
  const hand=new T.Group(),product={record:{id:'BOTTLE-2'},object:new T.Group()},ctx={vrMode,desktopController:hand};
  const runtime={held:new Map(),products:new Map([[product.object,product]]),manualProducts:{policy:()=>({allowed:true})},
    pickScannedProduct(){throw Error('Unexpected pickup');}};
  const controller={editor:{ctx},options:{},current:()=>true,runtime,manifest:{}};
  const terminal=new Terminal(controller,{});
  terminal.refresh=terminal.mountTools=terminal.reconcile=terminal.syncDesktopPresentation=()=>{};
  terminal.selection={product};terminal.selected={code:'DEM-A74'};terminal.productPhoto={source:'model'};
  terminal.pages=[{name:'Lectura',part:1}];terminal.opened=true;
  return {terminal,product,hand,runtime,ctx,controller};
}
test('opening the tablet shows a pending scan once and resumes equipment tracking with the reader in hand',()=>{
  const {terminal,product}=handoffFixture();
  let follows=0;
  terminal.equipment={follow:true,beginProximity(){this.follow=true;follows++;}};
  terminal.dom.createElement=()=>({});
  terminal.describe=()=>({name:'Botella',sku:'PACK-BOTTLE-2',code:'DEM-A74',units:1});
  terminal.catalogPhoto=()=>null;
  terminal.scannerEquipped=true;
  terminal.toggle();
  terminal.capture(product);
  assert.equal(terminal.toggle(),true);
  assert.equal(terminal.page,0);
  assert.equal(terminal.equipment.follow,false);
  assert.equal(follows,0);
  terminal.toggle();
  assert.equal(terminal.toggle(),true);
  assert.equal(follows,1);
  assert.equal(terminal.equipment.follow,true);
  assert.equal(terminal.scannerEquipped,true);
});
test('scanned unit stays in place on denial, then the tablet stows on a pickup and waits for room custody before confirming packing',()=>{
  const {terminal,product,hand,runtime,ctx,controller}=handoffFixture();
  controller.options.canRecord=()=>false;
  assert(!terminal.canTakeSelection());assert(!terminal.takeSelection());
  controller.options.canRecord=()=>true;
  runtime.pickScannedProduct=target=>{assert.equal(target,product);return {ok:false,message:'Acércate al producto.'};};
  assert(!terminal.takeSelection());assert(terminal.opened);assert.match(terminal.handNotice,/Acércate/);
  let roomState='pending';
  ctx.studio={sharedGrabs:{stateFor:()=>roomState}};
  runtime.pickScannedProduct=target=>({ok:true,pending:true,product:target,message:'Esperando a la sala.'});
  assert(terminal.takeSelection());assert(!terminal.opened);assert.equal(terminal.handTask.stage,'pending');
  assert.equal(terminal.handleDesktopSelect(),true,'A second click while waiting cannot grab a different product.');
  roomState='held';product.heldBy=hand;runtime.held.set(hand,product);terminal.updateHandTask();
  assert.equal(terminal.handTask.stage,'held');assert.equal(terminal.toggle(),false);
  runtime.releaseScannedProduct=()=>{runtime.held.clear();product.heldBy=null;product.packedInto={};roomState='releasing';return {ok:true,message:'Producto colocado en la caja.'};};
  assert(terminal.handleDesktopSelect());assert.equal(terminal.handTask.stage,'settling');assert.doesNotMatch(terminal.handTask.hint,/colocado/);
  assert.equal(terminal.handleDesktopSelect(),false);
  roomState=null;terminal.updateHandTask();assert.equal(terminal.handTask.stage,'done');assert.match(terminal.handTask.hint,/colocado en la caja/);
  assert(terminal.toggle());assert.equal(terminal.selection,null);assert.equal(terminal.productPhoto,null);assert.equal(terminal.handTask,null);
});
test('desktop packing shows the live placement instruction and failed releases in the existing hand controls',()=>{
  const {terminal,runtime,product,hand}=handoffFixture();
  terminal.dom.body={};
  terminal.handPanel={dataset:{}};
  terminal.handStatus={};terminal.releaseButton={};terminal.cartonButton={};terminal.readerButton={};
  const task=terminal.handTask={stage:'held',xr:false,product,code:'DEM-A74',hint:'Producto en mano.'};
  terminal.opened=false;terminal.nextAt=Infinity;
  product.heldBy=hand;runtime.held.set(hand,product);
  runtime.productFeedback={placementHint(object){
    assert.equal(object,product.object);
    return {ready:true,text:'Suelta para colocar dentro'};
  }};
  terminal.update();
  assert.equal(terminal.handPanel.dataset.placement,'ready');
  assert.equal(terminal.handStatus.textContent,'DEM-A74 · Suelta para colocar dentro');
  assert.equal(terminal.releaseButton.hidden,false);
  assert.equal(terminal.cartonButton.hidden,true);
  task.releaseBlocked=true;task.hint='La caja está llena.';
  terminal.showHandControls(task);
  assert.equal(terminal.handStatus.textContent,'DEM-A74 · La caja está llena.');
  task.stage='done';task.hint='Producto colocado en la caja.';
  terminal.showHandControls(task);
  assert.equal(terminal.handPanel.dataset.placement,'');
  assert.equal(terminal.readerButton.hidden,false);
  assert.equal(terminal.cartonButton.hidden,true);
  task.cartonId='PACK-BOX';terminal.showHandControls(task);
  assert.equal(terminal.cartonButton.hidden,false);
});
test('XR handoff keeps the reader usable while the other hand takes a product and the tablet follows custody',()=>{
  const {terminal,product,hand,runtime,ctx}=handoffFixture(true);
  const scannerHand=new T.Group();
  terminal.scannerEquipped=true;terminal.scannerHand=scannerHand;
  ctx.warehouseXR=terminal;terminal.gun={visible:true};terminal.tablet={visible:true};
  terminal.pressScreen({x:.5,y:.8});assert(terminal.opened);
  terminal.pressScreen({x:.5,y:.59});
  assert(!terminal.opened);assert(terminal.gun.visible);assert(!terminal.tablet.visible);
  assert(terminal.usesScannerHand(scannerHand));assert(!terminal.usesScannerHand(hand));
  assert.equal(ctx.warehouseXR,terminal);assert.equal(terminal.handTask.stage,'reach');assert.equal(product.heldBy,undefined);
  hand.userData.sharedRemoteGrab=true;runtime.held.set(hand,product);product.heldBy=hand;
  terminal.updateHandTask();assert.equal(terminal.handTask.stage,'reach');
  delete hand.userData.sharedRemoteGrab;terminal.updateHandTask();assert.equal(terminal.handTask.stage,'held');assert.equal(terminal.toggle(),true);
  runtime.held.clear();product.heldBy=null;terminal.updateHandTask();assert.equal(terminal.handTask.hint,'Producto soltado.');
  assert.equal(terminal.toggle(),false);assert.equal(ctx.warehouseXR,terminal);
  terminal.setScanner(false);assert.equal(ctx.warehouseXR,undefined);
});
test('desktop WMS releases captured look and returns it only to the original view, including the forklift cab',()=>{
  const keyboard=new EventTarget(),calls=[];
  const look={isLocked:true,unlock(){this.isLocked=false;calls.push('unlock');},lock(){this.isLocked=true;calls.push('lock');}};
  const dom={defaultView:keyboard,activeElement:{isConnected:true,focus(){calls.push('focus launcher');}}};
  const ctx={desktopLook:look,drivingVehicle:{},vehicleDriving:{resetInput(){calls.push('reset cab');}}};
  const controller={editor:{ctx},runtime:{},manifest:{},options:{},current:()=>true};
  const terminal=new Terminal(controller,dom);
  const device={hidden:true,focus(){calls.push('focus device');},remove(){},contains:()=>false};
  terminal.ensurePanel=()=>{terminal.panel=device;};
  terminal.mountTools=terminal.reconcile=terminal.refresh=()=>{};
  const press=code=>{const event=new Event('keydown',{cancelable:true});event.code=code;keyboard.dispatchEvent(event);return event.defaultPrevented;};
  assert(press('Digit8'));assert.equal(terminal.opened,true);assert.equal(device.hidden,false);
  assert.deepEqual(calls,['unlock','reset cab','focus device']);
  assert(press('Escape'));assert.equal(device.hidden,true);assert.equal(look.isLocked,true);
  assert.deepEqual(calls.slice(-2),['focus launcher','lock']);
  // A freely moving cursor stays free on foot. Switching to XR also relinquishes desktop focus.
  look.isLocked=false;ctx.drivingVehicle=null;assert(press('Digit8'));ctx.vrMode=true;terminal.syncDesktopPresentation();
  assert.equal(device.hidden,true);assert.equal(press('Digit8'),false);
  ctx.vrMode=false;terminal.syncDesktopPresentation();assert.equal(device.hidden,false);
  assert(press('Digit8'));assert.equal(look.isLocked,false);
  ctx.publicDialogOpen=true;assert.equal(press('Digit8'),false);ctx.publicDialogOpen=false;
  terminal.dispose();assert.equal(press('Digit8'),false);
});
test('a fresh walking key passes through the tablet frame on foot and keeps reading controls and cab input separate',()=>{
  const dom={body:{nodeType:1}},ctx={};
  const terminal=new Terminal({editor:{ctx},current:()=>true},dom);
  const controls=['SELECT','UL','BUTTON'].map(tagName=>({nodeType:1,tagName}));
  const panel=terminal.panel={nodeType:1,focus(){dom.activeElement=this;},blur(){dom.activeElement=dom.body;},
    contains(target){return target===this||controls.includes(target);}};
  terminal.opened=true;terminal.desktopActive=true;panel.focus();
  const press=(code,repeat=false)=>{
    const event={code,repeat,target:dom.activeElement,stopPropagation(){this.stopped=true;}};
    terminal.handlePanelKey(event);
    return !event.stopped;
  };
  for(const code of ['KeyW','KeyA','KeyS','KeyD']){
    assert.equal(press(code),true,code);assert.equal(dom.activeElement,dom.body);assert.equal(terminal.opened,true);
    const tab={target:dom.body,code:'Tab',preventDefault(){this.prevented=true;},stopImmediatePropagation(){}};
    terminal.handleDesktopKey(tab);assert(tab.prevented);assert.equal(dom.activeElement,panel);
    assert.equal(press(code,true),false,'Holding a key while returning with Tab cannot resume walking.');
    assert.equal(dom.activeElement,panel);
  }
  for(const control of controls){
    dom.activeElement=control;assert.equal(press('KeyW'),false);assert.equal(dom.activeElement,control);
  }
  ctx.drivingVehicle='forklift';panel.focus();assert.equal(press('KeyW'),false);
  assert.equal(dom.activeElement,panel);assert.equal(terminal.blocksVehicleInput(),true);
});
test('Code 39 prints standard start/stop, symbol widths and clear margins',()=>{
 const {bars,width}=warehouse.barcode('A');
 assert.equal(bars[0][0],10);assert.equal(width-bars.at(-1)[0]-bars.at(-1)[1],10);
 const sizes=bars.map(b=>b[1]);assert.deepEqual(sizes.slice(0,5),[1,1,3,3,1]);assert.deepEqual(sizes.slice(5,10),[3,1,1,1,3]);
 const book=operating.manifest(operating.defaults(),'CEDI-01'),rows=warehouse.inventory(book);
 assert.equal(rows.reduce((n,r)=>n+r.projected,0),12);assert.equal(rows.reduce((n,r)=>n+r.inbound,0),48);
});
test('a scanner on a scaled authoring anchor is picked and returned by desktop ray or XR grip while the tablet stays stowed',()=>{
  const room=new T.Group(),camera=new T.PerspectiveCamera(65,1,.01,50),right=new T.Group(),left=new T.Group();
  const anchor=new T.Mesh(new T.BoxBufferGeometry(1,1,1),new T.MeshStandardMaterial());
  anchor.scale.set(.24,.02,.18);anchor.position.set(0,.95,-.45);room.add(anchor,right,left,camera);
  const ctx={camera,renderer:{xr:{getSession:()=>({visibilityState:'visible'})}},
    raycontrol:{controllers:[{controller:right,inputSource:{handedness:'right'}},{controller:left,inputSource:{handedness:'left'}}]}};
  const runtime={products:new Map(),held:new Map(),records:new Map([['dock',{object:anchor,components:{warehouseScanner:{}}}]]),
    manualProducts:{pose:hand=>{hand.updateWorldMatrix(true,false);return hand.matrixWorld;}}};
  const terminal=new Terminal({editor:{ctx,document:{getRoot:()=>room}},runtime,manifest:{roomId:'hall'},options:{},current:()=>true},
    {createElement:()=>({getContext:()=>null})});
  terminal.refresh=()=>{};
  terminal.setupDocks();room.updateMatrixWorld(true);
  const dock=terminal.docks[0],size=new T.Box3().setFromObject(dock.view).getSize(new T.Vector3());
  assert(dock.view.visible);assert(size.z>.09&&size.z<.16,'the dock must not scale the scanner');
  assert(!terminal.gun.visible&&!terminal.tablet.visible);
  camera.position.set(0,1.4,0);camera.lookAt(anchor.position);
  assert(terminal.handleDesktopSelect());assert(!terminal.opened&&terminal.scannerEquipped&&!dock.view.visible);
  assert(terminal.handleDesktopSelect());assert(!terminal.opened&&!terminal.scannerEquipped&&dock.view.visible);
  ctx.vrMode=true;assert.equal(ctx.warehouseXR,undefined);
  left.position.copy(anchor.position).y+=.035;
  assert(terminal.tryGrabDock(left));assert(!terminal.opened&&terminal.usesScannerHand(left));assert.equal(ctx.warehouseXR,terminal);
  assert(!terminal.tryGrabDock(right));assert(!dock.view.visible);
  assert(terminal.tryGrabDock(left));assert(dock.view.visible);assert.equal(ctx.warehouseXR,undefined);
  terminal.dispose();anchor.geometry.dispose();anchor.material.dispose();
});
test('loose products have distinct serial labels and live stock follows actual SKU and custody, including mixed pallets',()=>{
 const products=['A','B','C'].map(id=>({object:new T.Object3D(),record:{id:'LOAD-'+id},sourceEntry:{ownerId:'R1',units:2}}));
 const [a,b,c]=products;
 const manifest={practiceId:'CEDI-05',materialRecipe:{stock:products.map(p=>({objectId:p.record.id,sku:'RICE'}))}};
 const runtime={productMetadata:p=>({sku:'RICE',units:p.sourceEntry.units}),records:new Map([['R1',{object:{name:'Reserva'}}],['T1',{object:{name:'Camión'}}]])};
 const observe=()=>products.map(p=>warehouse.describe(runtime,manifest,p));
 assert.notEqual(warehouse.identity(a,manifest).code,warehouse.identity(b,manifest).code);
 b.sourceEntry.ownerId='T1';
 c.object.userData.cediLoad={palletId:'CEDI-OUT-P01',boxes:[{sku:'WATER',boxId:'W1'},{sku:'RICE',boxId:'R1'}]};
 assert.equal(warehouse.identity(c,manifest).code,'CEDI-OUT-P01');
 const expected=[{sku:'RICE',place:'Camión',quantity:2},{sku:'RICE',place:'Reserva',quantity:3},{sku:'WATER',place:'Reserva',quantity:1}];
 assert.deepEqual(warehouse.physicalInventory(observe()),expected);
 const pages=warehouse.terminalPages(manifest,observe(),null,[]);
 assert(pages.find(page=>page.name==='Existencias físicas').lines.includes('RICE · 3 ud · Reserva'));
 a.sourceEntry.ownerId='T1';
 assert.equal(warehouse.physicalInventory(observe()).find(row=>row.sku==='RICE'&&row.place==='Camión').quantity,4);
});
test('real receiving load label reads its eight box identities; a solid object in front blocks the scanner',()=>{
 const f=native.fixture(),dom={createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})};
 const built=native.buildConfigurablePracticeScene(f.document,'hall','CEDI-01',{scene:f.scene,mode:'manual'});
 let terminal;const originalRaycontrol=f.ctx.raycontrol,originalVr=f.ctx.vrMode;
 try{
  f.runtime.start('hall');native.advance(f,.1);
  const controller={editor:{document:f.document,ctx:f.ctx},runtime:f.runtime,manifest:built.manifest,options:{},current:()=>true};
  terminal=new Terminal(controller,dom);terminal.reconcile();assert.equal(terminal.labels.size,6);
  const [p,{root,code}]=[...terminal.labels][0];
  assert.match(code,/^CEDI-IN-P/);const label=root.children[0];
  label.updateWorldMatrix(true,false);const point=label.getWorldPosition(new T.Vector3()),q=label.getWorldQuaternion(new T.Quaternion()),out=new T.Vector3(0,0,1).applyQuaternion(q);
  const camera=new T.PerspectiveCamera(70,1,.01,100);camera.position.copy(point).addScaledVector(out,.12);camera.lookAt(point);f.ctx.camera=camera;
  terminal.opened=true;assert.equal(terminal.handleDesktopSelect(),false);terminal.scannerEquipped=true;
  assert.equal(terminal.handleDesktopSelect(),true);assert.equal(terminal.selected.code,code);assert.equal(terminal.selected.contents.length,8);
  assert.equal(terminal.logs.length,1);assert.equal(terminal.ray.far,3.5);assert.equal(f.runtime.productMetadata(p).units,8);
  const savedMessage=terminal.message,savedSelection=terminal.selected,savedLog=terminal.logs[0];
  const expectNavigationClick=()=>{
    assert.equal(terminal.handleDesktopSelect(),false,'An ordinary canvas press returns to scene controls.');
    assert.equal(terminal.ray.far,3.5);assert.equal(terminal.message,savedMessage);assert.equal(terminal.selected,savedSelection);
    assert.deepEqual(terminal.logs,[savedLog]);
  };
  camera.lookAt(camera.position.clone().add(out));expectNavigationClick();
  camera.lookAt(point);
  // Aim straight at the same cached label after transferring its pallet to
  // a different room, away from any legitimate labels in this warehouse.
  const formerParent=p.object.parent,outside=new T.Group();formerParent.updateWorldMatrix(true,false);
  outside.matrixAutoUpdate=false;outside.matrix.makeTranslation(400,0,0).multiply(formerParent.matrixWorld);outside.add(p.object);
  camera.position.x+=400;camera.lookAt(point.clone().add(new T.Vector3(400,0,0)));expectNavigationClick();
  formerParent.add(p.object);camera.position.x-=400;camera.lookAt(point);
  const blockage=new T.Mesh(new T.BoxBufferGeometry(.25,.25,.025),new T.MeshBasicMaterial());
  blockage.position.copy(point).addScaledVector(out,.05);blockage.quaternion.copy(q);f.root.add(blockage);
  expectNavigationClick();
  assert(terminal.scan());assert.equal(terminal.logs.length,1);assert.match(terminal.message,/fuera de la mira/);
  f.root.remove(blockage);blockage.geometry.dispose();blockage.material.dispose();
  const boxLabels=root.children.find(mesh=>mesh.userData.warehouseBoxes);
  assert.equal(boxLabels.userData.warehouseBoxes.length,8);
  const vertices=boxLabels.geometry.attributes.position;
  const boxCenter=new T.Vector3().fromBufferAttribute(vertices,0).add(new T.Vector3().fromBufferAttribute(vertices,2)).multiplyScalar(.5);
  boxLabels.localToWorld(boxCenter);camera.position.copy(boxCenter).y+=.16;camera.lookAt(boxCenter);
  assert(terminal.scan());assert.equal(terminal.selected.code,code+'-B01');assert.equal(terminal.selected.units,1);
  assert.equal(f.runtime.productMetadata(p).units,8);
  const left=new T.Group(),right=new T.Group();
  f.ctx.vrMode=true;f.ctx.raycontrol={controllers:[{controller:left,inputSource:{handedness:'left'}},{controller:right,inputSource:{handedness:'right'}}]};
  f.ctx.handedness='right';terminal.mountTools();
  assert.equal(terminal.gun.parent,right);assert.equal(terminal.tablet.parent,left);
  right.position.copy(point).addScaledVector(out,.15);
  right.quaternion.setFromUnitVectors(new T.Vector3(0,0,-1),out.clone().negate());
  left.position.set(20,20,20);camera.lookAt(50,50,50);
  assert.equal(terminal.scan(left),false);assert(terminal.scan(right));assert.equal(terminal.selected.code,code);
  f.ctx.handedness='left';terminal.mountTools();
  assert.equal(terminal.gun.parent,left);assert.equal(terminal.tablet.parent,right);
  f.ctx.raycontrol.controllers=f.ctx.raycontrol.controllers.filter(row=>row.controller===right);
  terminal.scannerEquipped=false;terminal.mountTools();assert.equal(terminal.tablet.parent,camera);
 }finally{f.ctx.raycontrol=originalRaycontrol;f.ctx.vrMode=originalVr;terminal?.dispose();if(f.runtime.active)f.runtime.stop();native.releaseGeometry(f);}
});
