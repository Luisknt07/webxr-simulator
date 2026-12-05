'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash,randomBytes}=require('node:crypto');
const {startFixture,withBrowser}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/natural-product-manipulation');
async function run(expected){
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/public-viewer/viewer.js'))).digest('hex'),expected);fs.mkdirSync(OUT,{recursive:true});
 const report={hash:expected,physicalHeadsetTest:false,exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]},fixture=await startFixture('Disposable-Manual-Cargo-'+randomBytes(16).toString('hex'),{voice:{enabled:false,key:''}});fixture.renderBackend='d3d11';
 try{await withBrowser(fixture,report,async b=>{
  const shot=async name=>{const result=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,name+'.png');fs.writeFileSync(file,Buffer.from(result.data,'base64'));report.screenshots.push(file);};
  await b.send('Page.navigate',{url:fixture.origin+'/'});await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Welcome unavailable.');await b.evaluate('document.querySelector("#explore-demo").click()');await b.until(()=>b.evaluate('!!window.smartTwinViewer?.context.demo?.interactions'),'Scenario unavailable.',90000);
  report.setup=await b.call(()=>{
   const a=smartTwinViewer,T=a.THREE,c=a.context,d=c.demo,s=d.simulation;c.renderer.setAnimationLoop(null);c.cameraRig.position.set(0,0,0);c.cameraRig.quaternion.set(0,0,0,1);c.scene.updateMatrixWorld(true);
   const session=new EventTarget();session.visibilityState='visible';session.inputSources=[];session.frameRate=72;c.renderer.xr.getSession=()=>session;c.renderer.xr.getCamera=()=>c.camera;c.vrMode=true;c.desktopControllerData.enabled=false;c.raycontrol.syncXRSession(session);
   const hands=c.input.controllers.map((controller,index)=>{const source={handedness:index?'right':'left',targetRayMode:'tracked-pointer',gamepad:{mapping:'xr-standard',axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false,value:0}))}};controller.visible=true;controller.dispatchEvent({type:'connected',data:source});return{controller,source,grip:controller.userData.gripObject};});
   const products=[...s.products.values()],box=products.find(p=>p.packing),bottles=products.filter(p=>s.productMetadata(p).sku.startsWith('PACK-BOTTLE-')),heavy=products.find(p=>s.productMetadata(p).sku==='PACK-TWO-HANDS');
   window.__manualQA={a,T,c,d,s,hands,box,bottles,heavy,pose(i,point,quaternion=new T.Quaternion()){const h=hands[i];h.controller.position.copy(point);h.controller.quaternion.copy(quaternion);h.controller.matrix.compose(point,quaternion,new T.Vector3(1,1,1));h.grip.visible=true;h.grip.matrix.compose(point,quaternion,new T.Vector3(1,1,1));h.grip.matrix.decompose(h.grip.position,h.grip.quaternion,h.grip.scale);c.scene.updateMatrixWorld(true);},down(i){hands[i].source.gamepad.buttons[1]={pressed:true,value:1};hands[i].controller.dispatchEvent({type:'squeezestart'});},up(i){hands[i].source.gamepad.buttons[1]={pressed:false,value:0};hands[i].controller.dispatchEvent({type:'squeezeend'});},tick(seconds=.1){for(let i=0;i<seconds*60;i++){c.scene.updateMatrixWorld(true);c.raycontrol.execute(c,1/60,s.time);d.step(1/60);}d.present(1/60);},view(position,target){c.camera.position.fromArray(position);c.camera.lookAt(...target);c.camera.updateMatrixWorld(true);for(const h of hands)h.grip.xrInputVisual.update(h.source,null,null,h.controller,1/30);c.scene.updateMatrixWorld(true);c.renderer.render(c.scene,c.camera);}};
   __manualQA.pose(0,new T.Vector3(-1,1.4,-6));__manualQA.pose(1,new T.Vector3(1.5,1.4,-6));__manualQA.view([.2,1.9,-4.7],[.1,1,-6.8]);
   return{bottles:bottles.length,capacity:s.manualProducts.capacity(box,bottles[0]),mass:s.productMetadata(box).mass,products:s.products.size};
  });assert.equal(report.setup.bottles,12);assert.equal(report.setup.capacity,12);await shot('native-packing-workbench');
  report.twoHands=await b.call(()=>{
   const q=__manualQA,{T,s,heavy:p}=q,box=p.bounds.clone().applyMatrix4(p.object.matrixWorld),mid=box.getCenter(new T.Vector3()),left=new T.Vector3(box.min.x-.015,mid.y,mid.z),right=new T.Vector3(box.max.x+.015,mid.y,mid.z);q.pose(0,left);q.pose(1,right);q.hands[0].controller.lookAt(0,3,4);q.hands[1].controller.lookAt(0,3,4);q.down(0);const pending=!p.heldBy;q.down(1);const held=p.directGrips?.size===2,scale=p.object.getWorldScale(new T.Vector3());q.pose(0,left.clone().add(new T.Vector3(0,.45,0)));q.pose(1,right.clone().add(new T.Vector3(0,.45,0)));q.tick(.25);
   const yaw=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),Math.PI/3),raised=mid.clone().add(new T.Vector3(0,.45,0));q.pose(0,left.clone().sub(mid).applyQuaternion(yaw).add(raised),yaw);q.pose(1,right.clone().sub(mid).applyQuaternion(yaw).add(raised),yaw);q.tick(.25);q.view([.2,1.9,-4.7],[0,1.25,-6.8]);
   return{pending,held,rotation:p.object.getWorldQuaternion(new T.Quaternion()).angleTo(new T.Quaternion()),scaleError:scale.distanceTo(p.object.getWorldScale(new T.Vector3())),handMeshes:q.hands.map(h=>!!h.grip.xrInputVisual.skin?.root.visible),height:p.object.getWorldPosition(new T.Vector3()).y};
  });assert(report.twoHands.pending&&report.twoHands.held);assert(report.twoHands.rotation>.8);assert(report.twoHands.scaleError<1e-6);assert(report.twoHands.handMeshes.every(Boolean));await shot('native-two-hand-box-grip');
  report.release=await b.call(()=>{const q=__manualQA,p=q.heavy,y=p.object.position.y;q.up(0);q.up(1);q.tick(1/60);const first=p.object.position.y;q.tick(1.5);return{released:!p.heldBy,initial:y,first,final:p.object.position.y,free:!!p.freeMotion};});assert(report.release.released&&report.release.first>report.release.initial-.02&&report.release.final<report.release.initial-.2);
  report.insert=await b.call(()=>{
   const q=__manualQA,{T,s,box,bottles}=q,p=bottles[0],original=p.object;q.pose(1,new T.Vector3(2,1.4,-6));q.pose(0,p.bounds.getCenter(new T.Vector3()).applyMatrix4(p.object.matrixWorld));q.down(0);const held=p.heldBy===q.hands[0].controller;q.pose(0,q.hands[0].controller.position.clone().add(new T.Vector3(0,.45,0)));q.tick(.25);q.pose(0,box.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.36,0)));q.tick(.3);q.up(0);const packed=p.packedInto===box,units=s.productMetadata(box).units;q.pose(0,p.bounds.getCenter(new T.Vector3()).applyMatrix4(p.object.matrixWorld));q.down(0);const recovered=p.heldBy===q.hands[0].controller&&!p.packedInto&&p.object===original;
   q.pose(0,q.hands[0].controller.position.clone().add(new T.Vector3(0,.4,0)));q.tick(.2);q.pose(0,new T.Vector3(-.6,1.35,-6.7));q.tick(.3);q.up(0);q.tick(.5);return{held,packed,units,recovered,remaining:s.productMetadata(box).units};
  });assert(report.insert.held&&report.insert.packed&&report.insert.recovered);assert.equal(report.insert.units,1);assert.equal(report.insert.remaining,0);
  report.fill=await b.call(()=>{
   const q=__manualQA,{T,s,box,bottles}=q,originals=bottles.map(p=>p.object.uuid);for(const p of bottles){s.manualProducts.free.delete(p);s.manualProducts.sleeping.delete(p);s.setProductMatrix(p,new T.Matrix4().compose(box.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.26,0)),new T.Quaternion(),p.scale));const plan=s.manualProducts.packPlan(p);if(!plan)throw Error('No native packing seat.');s.manualProducts.pack(p,plan);}
   const extra=[...s.products.values()].find(p=>s.productMetadata(p).sku==='PACK-PART-1'),extraMatrix=extra.object.matrixWorld.clone();s.setProductMatrix(extra,extraMatrix.clone().setPosition(box.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.26,0))));const overflow=!!s.manualProducts.packPlan(extra);s.setProductMatrix(extra,extraMatrix);q.pose(0,new T.Vector3(-.1,1.45,-6));q.pose(1,new T.Vector3(1.5,1.45,-6));q.tick(.1);
   const center=box.bounds.getCenter(new T.Vector3()).applyMatrix4(box.object.matrixWorld);
   q.view(center.clone().add(new T.Vector3(.55,.8,.24)).toArray(),center.toArray());
   return{units:s.productMetadata(box).units,mass:s.productMetadata(box).mass,originals,packed:[...box.packing.items.keys()].map(p=>p.object.uuid),overflow,population:s.products.size};
  });assert.equal(report.fill.units,12);assert(Math.abs(report.fill.mass-4.9)<1e-7);assert.deepEqual(report.fill.packed,report.fill.originals);assert.equal(report.fill.overflow,false);assert.equal(report.fill.population,report.setup.products);await shot('twelve-original-bottles-packed');
  report.sealing=await b.call(()=>{
   const q=__manualQA,{T,c,d,s,box,bottles}=q,terminal=d.warehouse;
   c.vrMode=false;c.desktopControllerData.enabled=true;
   if(!terminal.opened)terminal.toggle(false);
   terminal.setScanner(true);terminal.reconcile();
   let found=false;
   const sight=[];
   for(const mesh of terminal.labels.get(box).root.children){
    if(mesh.userData.warehouseBoxes)continue;
    const point=mesh.getWorldPosition(new T.Vector3());
    const normal=new T.Vector3(0,0,1).applyQuaternion(mesh.getWorldQuaternion(new T.Quaternion()));
    for(const elevation of [.4,.18,0]){
     const eye=point.clone().addScaledVector(normal,.58);eye.y+=elevation;
     c.camera.position.copy(c.camera.parent?c.camera.parent.worldToLocal(eye):eye);
     c.camera.lookAt(point);c.camera.updateWorldMatrix(true,true);
     terminal.setRay();
     const reading=terminal.readTarget();
     if(reading?.product===box){found=true;break;}
     sight.push({origin:terminal.ray.ray.origin.toArray(),point:point.toArray(),blockedBy:reading?.hit.object.name,product:reading?.product?.record?.id});
    }
    if(found)break;
   }
   if(!found)throw Error('No se pudo apuntar a la etiqueta de la caja: '+JSON.stringify(sight));
   terminal.panel.querySelector('[data-wms-scan]').click();
   if(terminal.selection?.product!==box)throw Error('La lectura no seleccionó la caja.');
   terminal.setScanner(false);
   const openPhoto=terminal.productPhoto.canvas.toDataURL();
   const act=action=>{
    const button=terminal.panel.querySelector('[data-wms-packing-action="'+action+'"]');
    if(!button)throw Error('Botón de embalaje ausente: '+action);
    const bounds=button.getBoundingClientRect(),visible=terminal.list.getBoundingClientRect();
    if(!bounds.height||bounds.top<visible.top-1||bounds.bottom>visible.bottom+1)throw Error('La acción queda fuera de la pantalla de la tableta: '+action);
    button.click();
   };
   act('closePackingBox');q.tick(.8);
   const lid=s.packingChallenge.lids.get(box.object);
   const folded=box.packing.closed&&!box.packing.sealed&&lid.fold===1&&!lid.strip.visible;
   act('tapePackingBox');q.tick(.65);terminal.refresh();
   const center=box.bounds.getCenter(new T.Vector3()).applyMatrix4(box.object.matrixWorld);
   q.view(center.clone().add(new T.Vector3(.58,.57,.68)).toArray(),center.toArray());
   return {folded,taped:box.packing.sealed&&lid.strip.visible,photoUpdated:terminal.productPhoto.source==='model'&&terminal.productPhoto.canvas.toDataURL()!==openPhoto,locked:!s.manualProducts.policy(bottles[0]).allowed,count:box.packing.items.size};
  });
  assert.deepEqual(report.sealing,{folded:true,taped:true,photoUpdated:true,locked:true,count:12});await shot('taped-carton-ready');
  report.reopening=await b.call(()=>{
   const q=__manualQA,{T,c,d,s,box,bottles}=q,terminal=d.warehouse;
   c.vrMode=true;c.desktopControllerData.enabled=false;terminal.mountTools();terminal.lastSignature='';terminal.refresh();
   const tap=x=>terminal.pressScreen({x:x/900,y:1-405/580});
   tap(80);q.tick(.65);
   const untaped=!box.packing.sealed&&box.packing.closed;
   tap(680);q.tick(.8);terminal.toggle(false);
   const lid=s.packingChallenge.lids.get(box.object),p=bottles[0];
   const opened=!box.packing.closed&&lid.fold===0&&!lid.strip.visible;
   const original=p.object,center=p.bounds.getCenter(new T.Vector3()).applyMatrix4(p.object.matrixWorld);
   q.pose(0,center);q.down(0);
   const recovered=s.held.get(q.hands[0].controller)===p&&p.object===original&&box.packing.items.size===11;
   q.pose(0,center.clone().add(new T.Vector3(0,.4,0)));q.tick(.2);
   q.pose(0,box.object.getWorldPosition(new T.Vector3()).add(new T.Vector3(0,.36,0)));q.tick(.3);q.up(0);
   q.pose(0,new T.Vector3(-.1,1.45,-6));q.tick(.1);
   const middle=box.bounds.getCenter(new T.Vector3()).applyMatrix4(box.object.matrixWorld);
   q.view(middle.clone().add(new T.Vector3(.42,.95,.18)).toArray(),middle.toArray());
   return {untaped,opened,recovered,repacked:p.packedInto===box,count:box.packing.items.size};
  });
  assert.deepEqual(report.reopening,{untaped:true,opened:true,recovered:true,repacked:true,count:12});await shot('reopened-carton');
  report.carryFilled=await b.call(()=>{const q=__manualQA,{T,s,box,bottles}=q,bounds=box.bounds.clone().applyMatrix4(box.object.matrixWorld),point=bounds.getCenter(new T.Vector3());point.x=bounds.min.x-.015;q.pose(0,point);q.down(0);const held=box.heldBy===q.hands[0].controller,before=bottles[0].object.getWorldPosition(new T.Vector3());q.pose(0,point.add(new T.Vector3(0,.3,0)));q.tick(.25);const lift=bottles[0].object.getWorldPosition(new T.Vector3()).y-before.y;q.up(0);q.tick(1.5);return{held,lift,units:s.productMetadata(box).units,mass:s.productMetadata(box).mass,allInside:bottles.every(p=>p.packedInto===box)};});assert(report.carryFilled.held&&report.carryFilled.lift>.25&&report.carryFilled.allInside);assert.equal(report.carryFilled.units,12);assert(Math.abs(report.carryFilled.mass-4.9)<1e-7);
  report.pallet=await b.call(()=>{const q=__manualQA,{s,T}=q,p=[...s.products.values()].find(p=>p.item?.palletOwnerId&&!p.packing);q.pose(0,p.bounds.getCenter(new T.Vector3()).applyMatrix4(p.object.matrixWorld));q.down(0);const blocked=!p.heldBy;q.up(0);s.manualProducts.expose(p);const mass=s.productMetadata(p).mass,member=p.sourceEntry.members.find(m=>s.manualProducts.accessible(p,m.product||m.archivedProduct)),original=member.product||member.archivedProduct,identity=original.object.uuid,bounds=original.bounds.clone().applyMatrix4(original.object.matrixWorld),center=bounds.getCenter(new T.Vector3()),two=s.manualProducts.policy(original).two;q.pose(0,center.clone().add(new T.Vector3(two?-.15:0,0,0)));q.down(0);if(two){q.pose(1,center.clone().add(new T.Vector3(.15,0,0)));q.down(1);}return{blocked,two,directGrip:s.held.get(q.hands[0].controller)?.object===original.object,identity,actual:member.product.object.uuid,units:s.productMetadata(p).units,massBefore:mass,massAfter:s.productMetadata(p).mass+s.productMetadata(member.product).mass};});assert(report.pallet.blocked&&report.pallet.directGrip);assert.equal(report.pallet.identity,report.pallet.actual);assert.equal(report.pallet.units,3);assert.equal(report.pallet.massBefore,report.pallet.massAfter);
  report.health=await b.call(()=>({error:smartTwinViewer.getStats().frameError,webgl:smartTwinViewer.context.renderer.getContext().getError(),products:smartTwinViewer.context.demo.simulation.products.size}));assert.equal(report.health.error,null);assert.equal(report.health.webgl,0);
 });assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(fixture.errors,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));}
}
module.exports={run};if(require.main===module)run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
