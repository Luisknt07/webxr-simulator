'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash,randomBytes}=require('node:crypto');
const {startFixture,withBrowser}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/natural-forklift-operation');
async function run(expected){
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/public-viewer/viewer.js'))).digest('hex'),expected);fs.mkdirSync(OUT,{recursive:true});const reports=[];
 for(const quest of [false,true]){
 const report={hash:expected,questProfile:quest,physicalHeadsetTest:false,exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]},fixture=await startFixture('Disposable-Natural-Forks-'+randomBytes(16).toString('hex'),{voice:{enabled:false,key:''}});fixture.renderBackend='d3d11';
 try{await withBrowser(fixture,report,async b=>{
  const shot=async name=>{const result=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,(quest?'quest-':'desktop-')+name+'.png');fs.writeFileSync(file,Buffer.from(result.data,'base64'));report.screenshots.push(file);};
  if(quest)await b.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 12; Quest 3) AppleWebKit/537.36 OculusBrowser/40.0 Chrome/136.0 Mobile VR Safari/537.36'});
  await b.send('Page.navigate',{url:fixture.origin+'/'});
  await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Welcome unavailable.');
  report.welcome=await b.call(()=>({canvases:document.querySelectorAll('canvas').length,scene:!!window.smartTwinViewer,
   sceneRequests:performance.getEntriesByType('resource').map(entry=>new URL(entry.name).pathname).filter(name=>/\/(?:demo-scene\.js|vr-robot-dispatch\.json)$/.test(name))}));
  assert.deepEqual(report.welcome,{canvases:0,scene:false,sceneRequests:[]});
  await b.evaluate('document.querySelector("#explore-warehouse").click()');
  await b.until(()=>b.evaluate('!!window.smartTwinViewer?.context.demo?.interactions'),'Demo unavailable.',90000);
  assert(report.responses.some(row=>row.url===fixture.origin+'/demo-scene.js'&&row.status===200));
  report.lighting=await b.call(()=>smartTwinViewer.getStats().lighting);
  assert(report.lighting.reflectionReady && report.lighting.reflectionBuilds===1);
  assert(report.lighting.shadowMaps<=1 && report.lighting.shadowMapSize<=2048);
  assert(report.lighting.surfaceDetail.contactBytes<=86*1024);
  if(!quest)assert(report.lighting.surfaceDetail.contactFootprints>0);
  report.setup=await b.call(quest=>{
   const a=smartTwinViewer,T=a.THREE,c=a.context,d=c.demo,s=d.simulation,dr=d.driving,r=[...s.records.values()].find(row=>row.components.vehicle),v=r.components.vehicle;c.renderer.setAnimationLoop(null);
   if(quest){const session=new EventTarget();session.visibilityState='visible';session.inputSources=[];session.frameRate=72;c.renderer.xr.getSession=()=>session;c.renderer.xr.getCamera=()=>c.camera;c.vrMode=true;}
   const started=dr.boardAndStart(r.id),p=[...s.products.values()].find(row=>row.item?.palletOwnerId&&!row.packing),mass=s.productMetadata(p).mass,entry=s.sourceRuntime.entryForProduct(r,p),owner=s.records.get(p.item.palletOwnerId),stockBefore=owner.components.palletQueue.queue.length,guide=dr.holographicGuide;guide.update(true);const target=guide.targets.find(t=>t.product===p);if(!target)throw Error('Missing original stock pallet.');guide.setTarget(target.id);
   const dock=s.vehicleRuntime.pickupDock(r,{yaw:Math.PI},p);if(!dock)throw Error('No physical pocket dock.');r.object.position.copy(dock.position);r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);c.scene.updateMatrixWorld(true);s.vehicleRuntime.applyPose(r,{...v.pose,lift:Math.max(0,dock.toolY-v.originWorld.y-v.config.forkBaseHeight)},false);c.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);dr.follow();guide.update(true);dr.docking.update(true);
   const render=c.renderer.render,renders=[];c.renderer.render=function(scene,camera){const offscreen=!!this.getRenderTarget(),start=performance.now();const result=render.apply(this,arguments);renders.push({offscreen,world:scene===c.scene,ms:performance.now()-start,calls:this.info.render.calls});return result;};
   window.__naturalFork={a,T,c,d,s,dr,r,v,p,entry,owner,mass,stockBefore,renders,tick(seconds,input={}){for(let i=0;i<Math.ceil(seconds*60);i++){c.scene.updateMatrixWorld(true);s.vehicleRuntime.setInput(r,input);s.execute(1/60);}d.present(1/60);guide.update(true);dr.docking.lastUpdate=-Infinity;dr.docking.update(true);},render(){c.scene.updateMatrixWorld(true);dr.docking.renderBefore(c.scene,.25);c.renderer.render(c.scene,c.camera);dr.docking.postRender();}};
   if(quest){c.camera.lookAt(dr.docking.forkCamera.plane.getWorldPosition(new T.Vector3()));c.camera.updateMatrixWorld(true);}__naturalFork.render();return{started,natural:v.config.naturalHandling,buttons:[...document.querySelectorAll('[data-vehicle-action]')].filter(b=>!b.hidden).map(b=>b.dataset.vehicleAction).filter(id=>['pickup','release','depositIntent'].includes(id)),worldActions:dr.worldPanel.actions.map(row=>row[0]),cameraSupported:dr.docking.cameraSupported,mode:dr.docking.mode,feedHidden:dr.docking.feed.hidden,planHidden:dr.docking.plan.hidden,inspection:dr.options.facilityView.inspectionStats,headset:c.vrMode};
  },quest);assert(report.setup.started&&report.setup.natural&&report.setup.cameraSupported);assert.equal(await b.call(()=>[...document.querySelectorAll('[data-vehicle-action]')].filter(button=>!button.hidden&&['pickup','release','depositIntent'].includes(button.dataset.vehicleAction)).length),0);assert(!report.setup.worldActions.some(id=>['pickup','release','depositIntent'].includes(id)));assert.equal(report.setup.mode,'inspection');assert(!report.setup.feedHidden&&!report.setup.planHidden);assert(report.setup.inspection.meshes>2);await shot('camera-and-plan');
  report.pickup=await b.call(()=>{const q=__naturalFork;q.tick(.65,{lift:1});q.render();return{taken:q.v.entry?.product===q.p,entry:q.v.entry?.id,original:q.entry.id,mass:q.s.productMetadata(q.p).mass,before:q.stockBefore,after:q.owner.components.palletQueue.queue.length,contact:q.v.loadContact,position:q.p.object.getWorldPosition(new q.T.Vector3()).toArray(),warning:q.v.warning};});assert(report.pickup.taken);assert.equal(report.pickup.entry,report.pickup.original);assert.equal(report.pickup.after,report.pickup.before-1);assert.equal(report.pickup.mass,33);await shot('original-pallet-supported');
  report.views=await b.call(()=>{const q=__naturalFork,out=[];for(let i=0;i<3;i++){q.dr.docking.forkCamera.toggleMode();q.dr.docking.update(true);q.render();out.push({mode:q.dr.docking.forkCamera.mode,frame:q.dr.docking.forkCamera.hasCurrentFrame(),meshes:q.dr.options.facilityView.inspectionStats.meshes});}return out;});assert(report.views.every(row=>row.frame));assert.deepEqual(report.views.map(row=>row.mode).sort(),['entry','isometric','tips']);
  report.deposit=await b.call(()=>{
   const q=__naturalFork,{T,s,dr,r,v,p}=q;dr.holographicGuide.update(true);const target=dr.holographicGuide.targets.find(t=>t.allowed&&t.record?.components.palletQueue?.rack&&t.matrix.elements[13]>1.4);if(!target)throw Error('No free native upper rack slot.');dr.holographicGuide.setTarget(target.id);const dock=s.vehicleRuntime.dropDock(r,{},target.destination);if(!dock)throw Error('No physical receiving dock.');r.object.position.copy(dock.position);r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);q.c.scene.updateMatrixWorld(true);s.vehicleRuntime.applyPose(r,{...v.pose,lift:dock.toolY-v.originWorld.y-v.config.forkBaseHeight+.025,tilt:0},false);q.c.scene.updateMatrixWorld(true);s.vehicleRuntime.carry(r,false);s.invalidateCollision(r.object);v.loadDynamics=null;dr.follow();q.tick(.7,{lift:-1});q.render();const owner=s.records.get(p.item.palletOwnerId);return{released:!v.entry,sameEntry:p.sourceEntry===q.entry,stock:!!owner?.components.palletQueue.queue.includes(q.entry),slot:p.item.palletIndex,mass:s.productMetadata(p).mass,delivered:v.delivered,warning:v.warning};
  });assert(report.deposit.released&&report.deposit.sameEntry&&report.deposit.stock);assert.equal(report.deposit.mass,33);assert.equal(report.deposit.delivered,1);await shot('pallet-on-rack-without-button');
  report.truckContact=await b.call(quest=>{
   const q=__naturalFork,{T,s,r,v,dr}=q,api=s.vehicleRuntime,stock=[...s.products.values()].filter(p=>/^REC-01-P/.test(p.record?.components.product?.config.sku||'')),p=stock.find(p=>p.record.components.product.config.sku==='REC-01-P01'),starts=stock.map(p=>p.object.getWorldPosition(new T.Vector3())),owner=s.records.get(p.item.palletOwnerId),entries=stock.map(p=>p.sourceEntry);
   const dock=api.pickupDock(r,{yaw:Math.PI},p);r.object.position.copy(dock.position).add(new T.Vector3(.25,0,1.25));r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);v.actualSpeed=0;v.longitudinalAcceleration=0;v.loadDynamics=null;api.applyPose(r,{...v.pose,lift:0,tilt:0},false);q.c.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
   const hz=quest?72:60;let peak=0;for(let i=0;i<hz*6;i++){q.c.scene.updateMatrixWorld(true);api.setInput(r,{throttle:1});s.execute(1/hz);stock.forEach((p,n)=>{peak=Math.max(peak,p.object.getWorldPosition(new T.Vector3()).distanceTo(starts[n]));});}
   dr.follow();dr.docking.update(true);q.render();return{hz,peak,blocked:v.blocked,stock:owner.components.palletQueue.queue.length,originals:stock.every((p,n)=>p.sourceEntry===entries[n]&&p.item.palletOwnerId===owner.id&&s.productMetadata(p).mass===33&&!p.freeMotion),units:stock.map(p=>p.sourceEntry.units),lost:v.lostLoads||0};
  },quest);assert(report.truckContact.blocked&&report.truckContact.originals);assert.equal(report.truckContact.stock,2);assert.equal(report.truckContact.lost,0);assert(report.truckContact.peak<.01);assert.deepEqual(report.truckContact.units,[4,4]);await shot('truck-contact-stable');
  report.truckPickup=await b.call(quest=>{
   const {T,s,r,v,c,dr}=__naturalFork,api=s.vehicleRuntime,hz=quest?72:60;
   const bySku=sku=>[...s.products.values()].find(p=>p.record?.components.product?.config.sku===sku);
   const pallet=bySku('REC-01-P01'),other=bySku('REC-01-P02'),owner=s.records.get(pallet.item.palletOwnerId),entry=pallet.sourceEntry;
   const stockEntry=other.sourceEntry,stockPosition=other.object.getWorldPosition(new T.Vector3()),start=pallet.object.getWorldPosition(new T.Vector3());
   const dock=api.pickupDock(r,{yaw:Math.PI},pallet),forks=api.rig(r).forks;
   r.object.position.copy(dock.position).add(new T.Vector3(0,0,1.40));
   r.object.quaternion.setFromAxisAngle(new T.Vector3(0,1,0),dock.yaw);
   v.actualSpeed=v.longitudinalAcceleration=v.steering=0;v.blocked=false;
   api.applyPose(r,{...v.pose,lift:dock.toolY+.055-v.originWorld.y-v.config.forkBaseHeight,tilt:0,sideShift:0},false);
   c.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);
   const tick=input=>{api.setInput(r,input);s.execute(1/hz);};
   const forkHeight=()=>forks.getWorldPosition(new T.Vector3()).y;
   for(let frame=0;frame<hz*6&&!v.blocked;frame++)tick({throttle:.34});
   const contact=api.getDockingState(r),blocked=v.blocked;
   const stockShift=pallet.object.getWorldPosition(new T.Vector3()).distanceTo(start);
   for(let frame=0;frame<hz*2&&forkHeight()>dock.toolY-.012;frame++)tick({brake:1,lift:-.28});
   const height=forkHeight();
   let depth=0;
   for(let frame=0;frame<hz*7;frame++){
    tick({throttle:.32});
    const data=api.dockingMetrics(r,pallet);depth=data.insertion.actualM;
    if(v.blocked||data.insertion.supported&&depth>.55)break;
   }
   for(let frame=0;frame<hz;frame++)tick({brake:1});
   for(let frame=0;frame<hz;frame++)tick({lift:1});
   const pickup=v.entry===entry&&entry.product===pallet,origin=r.object.position.clone();
   for(let frame=0;frame<hz*8;frame++)tick({throttle:-.38});
   dr.follow();dr.docking.update(true);__naturalFork.render();
   return {blocked,action:contact.heightAction,insertionAtContact:contact.insertion.actualM,stockShift,height,depth,pickup,
    stillCarried:v.entry===entry,backedOut:r.object.position.distanceTo(origin),otherIntact:other.sourceEntry===stockEntry&&owner.components.palletQueue.queue.includes(stockEntry),
    otherShift:other.object.getWorldPosition(new T.Vector3()).distanceTo(stockPosition),stockCount:owner.components.palletQueue.queue.length};
  },quest);
  assert(report.truckPickup.blocked);assert.equal(report.truckPickup.action,'lower');assert.equal(report.truckPickup.insertionAtContact,0);
  assert(report.truckPickup.stockShift<.001&&report.truckPickup.depth>.52);
  assert(report.truckPickup.pickup&&report.truckPickup.stillCarried&&report.truckPickup.backedOut>1);
  assert(report.truckPickup.otherIntact&&report.truckPickup.otherShift<.001);assert.equal(report.truckPickup.stockCount,1);
  await shot('truck-pallet-recovered-and-carried');
  report.health=await b.call(()=>{const q=__naturalFork,camera=q.dr.docking.forkCamera.getStats();return{frameError:q.a.getStats().frameError,webgl:q.c.renderer.getContext().getError(),camera,inspection:q.dr.options.facilityView.inspectionStats,worldPasses:q.renders.filter(row=>row.offscreen&&row.world).length,auxiliary:q.renders.filter(row=>row.offscreen&&!row.world).length,mainRenders:q.renders.filter(row=>!row.offscreen).length};});assert.equal(report.health.frameError,null);assert.equal(report.health.webgl,0);assert.equal(report.health.worldPasses,0);assert(report.health.auxiliary>0);assert(report.health.camera.estimatedGpuBytes<=12*1024*1024);assert.equal(report.health.camera.samples,0);
 });assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,quest?'quest-report.json':'desktop-report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({quest,passed:!!report.passed,path:OUT}));reports.push(report);}
 }return reports;
}
module.exports={run};if(require.main===module)run(process.argv[2]).catch(error=>{console.error(error);process.exitCode=1;});
