'use strict';
// Actual compiled scene/controls/physics; only XR poses and session boundary
// are supplied by the fixture. No vehicle or cargo pose is assigned.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{createHash,randomBytes}=require('node:crypto');
const {startFixture,withBrowser}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/forklift-wheel-routes');
async function run(expected){
 assert.equal(createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/public-viewer/viewer.js'))).digest('hex'),expected);fs.mkdirSync(OUT,{recursive:true});
 const report={hash:expected,physicalHeadsetTest:false,vehiclePoseAssignments:false,exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]},fixture=await startFixture('Disposable-Wheel-Routes-'+randomBytes(16).toString('hex'),{voice:{enabled:false,key:''}});fixture.renderBackend='d3d11';
 try{await withBrowser(fixture,report,async b=>{
  const shot=async name=>{const png=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,name+'.png');fs.writeFileSync(file,Buffer.from(png.data,'base64'));report.screenshots.push(file);};
  await b.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 12; Quest 3) AppleWebKit/537.36 OculusBrowser/40.0 Chrome/136.0 Mobile VR Safari/537.36'});
  await b.send('Page.navigate',{url:fixture.origin+'/'});await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Welcome unavailable.');await b.evaluate('document.querySelector("#explore-warehouse").click()');await b.until(()=>b.evaluate('!!window.smartTwinViewer?.context.demo&&smartTwinViewer.getStats().frameCount>10'),'Scenario unavailable.',90000);
  report.setup=await b.call(()=>{
   const a=smartTwinViewer,T=a.THREE,c=a.context,d=c.demo,dr=d.driving;c.renderer.setAnimationLoop(null);
   const session=new EventTarget();session.visibilityState='visible';session.frameRate=72;session.inputSources=[];c.renderer.xr.getSession=()=>session;c.renderer.xr.getReferenceSpace=()=>session;c.renderer.xr.getCamera=()=>c.camera;c.vrMode=true;document.body.classList.add('immersive');c.input.xrChanged(true);
   const hands=c.input.controllers.map((controller,i)=>{const source={handedness:i?'right':'left',targetRayMode:'tracked-pointer',gripSpace:{},gamepad:{mapping:'xr-standard',axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false,value:0}))}};session.inputSources.push(source);controller.dispatchEvent({type:'connected',data:source});controller.matrixAutoUpdate=false;return{controller,source,grip:controller.userData.gripObject,matrix:new T.Matrix4()};});
   const vehicle=[...d.simulation.records.values()].find(r=>r.components.vehicle);if(!dr.boardAndStart(vehicle.id))throw Error('Boarding failed.');
   const floor=[...a.document.additions.values()].find(row=>row.object.userData.editorDescriptor?.type==='industrialFloor').object,plan=floor.userData.editorDescriptor;
   window.__wheelQA={a,T,c,d,dr,vehicle,hands,session,wheel:dr.cab.controls.find(row=>row.kind==='wheel'),
    pose(i,point,rotation=new T.Quaternion()){const parent=c.cameraRig;parent.updateWorldMatrix(true,false);hands[i].matrix.compose(point,rotation,new T.Vector3(1,1,1)).premultiply(new T.Matrix4().getInverse(parent.matrixWorld));},
    rim(angle){const w=this.wheel;dr.cab.frame(w);return new T.Vector3(Math.cos(angle)*w.descriptor.radius,Math.sin(angle)*w.descriptor.radius,0).add(w.origin).applyMatrix4(w.frame);},
    button(i,index,value){hands[i].source.gamepad.buttons[index]={pressed:value>.1,value};},
    frame(count=1){for(let n=0;n<count;n++){for(const h of hands){h.controller.visible=h.grip.visible=true;h.controller.matrix.copy(h.matrix);h.controller.matrix.decompose(h.controller.position,h.controller.quaternion,h.controller.scale);h.grip.matrixAutoUpdate=false;h.grip.matrix.copy(h.matrix);h.grip.matrix.decompose(h.grip.position,h.grip.quaternion,h.grip.scale);}c.scene.updateMatrixWorld(true);c.input.step(1/60,{getPose:space=>{const h=hands.find(h=>h.source.gripSpace===space);return h?{transform:{matrix:h.matrix.elements}}:null;}});d.step(1/60);d.present(1/60);}c.scene.updateMatrixWorld(true);c.renderer.render(c.scene,c.camera);},
    snapshot(){const v=vehicle.components.vehicle;return{speed:v.actualSpeed,distance:v.distance,input:{...v.input},direction:dr.xrDriveDirection,wheelValue:this.wheel.value,angle:this.wheel.object.quaternion.toArray(),owners:[...dr.cab.hands.values()].filter(h=>h.control===this.wheel).map(h=>h.source.handedness),cameraPosition:c.camera.position.toArray(),cameraQuaternion:c.camera.quaternion.toArray(),webgl:c.renderer.getContext().getError(),frameError:a.getStats().frameError};}};
   const down=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2);__wheelQA.pose(0,dr.seat.getWorldPosition(new T.Vector3()).add(new T.Vector3(-1,.3,0)),down);__wheelQA.pose(1,dr.seat.getWorldPosition(new T.Vector3()).add(new T.Vector3(1,.3,0)),down);c.camera.lookAt(__wheelQA.wheel.object.getWorldPosition(new T.Vector3()));__wheelQA.frame(2);
   return{home:vehicle.object.position.toArray(),lanes:plan.vehicleLanes.length,arrows:plan.vehicleArrows.length,stops:plan.vehicleStops.length,routes:plan.texts.filter(t=>/^R[123] /.test(t)),natural:vehicle.components.vehicle.config.naturalHandling};
  });assert.deepEqual(report.setup.home,[12.4,0,2.4]);assert.equal(report.setup.lanes,4);assert.equal(report.setup.routes.length,3);
  report.panel=await b.call(()=>{
   const q=__wheelQA, {dr,T,hands}=q;
   function press(i,action){
    const region=dr.worldPanel.regions.find(row=>row.action===action),plane=dr.worldPanel.plane;
    plane.updateWorldMatrix(true,false);
    const point=plane.localToWorld(new T.Vector3(((region.x+region.w/2)/1024-.5)*.82,(.5-(region.y+region.h/2)/640)*.512,0));
    const origin=dr.seat.localToWorld(new T.Vector3(i?-.22:.20,-.27,.28));
    const rotation=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().lookAt(origin,point,new T.Vector3(0,1,0)));
    q.pose(i,origin,rotation);q.frame(2);
    const {controller}=hands[i], data=q.c.input.ray.controllers.find(row=>row.controller===controller), hit=data.currentIntersection;
    if(hit?.state!==dr.worldState.state)throw Error('Panel did not receive the ray for '+action+' '+JSON.stringify({state:hit?.state?.name,object:hit?.intersection?.object?.name,available:dr.worldState.state.isSelectable(null,controller),origin:origin.toArray(),point:point.toArray(),suppressed:controller.userData.xrRaySuppressed,controllerVisible:controller.visible,gripVisible:hands[i].grip.visible}));
    q.button(i,0,1); controller.dispatchEvent({type:'selectstart'});
    if(!data.selectionCapture?.some(entry=>entry.state===dr.worldState.state))throw Error('The control failed to capture the trigger for '+action);
   }
   function release(i,trigger=true){
    hands[i].controller.dispatchEvent({type:'selectend'});if(trigger)q.button(i,0,0);q.frame(2);
   }
   window.__wheelQA.pressPanel=press;window.__wheelQA.releasePanel=release;
   press(1,'gearReverse');q.frame(8);
   const during=q.snapshot();release(1,false);
   const heldAfterRelease=q.snapshot();q.button(1,0,0);q.frame(2);
   const target=dr.worldPanel.plane.getWorldPosition(new T.Vector3());q.c.camera.lookAt(target);q.frame();
   return {during,heldAfterRelease};
  });
  assert.equal(report.panel.during.direction,-1);assert.equal(report.panel.during.input.throttle,0);assert.equal(report.panel.heldAfterRelease.input.throttle,0);
  await shot('cabina-reversa-seleccionada');
  report.panel.operation=await b.call(()=>{
   const q=__wheelQA,{dr,T,hands}=q,vehicle=q.vehicle.components.vehicle,down=new T.Quaternion().setFromAxisAngle(new T.Vector3(1,0,0),-Math.PI/2);
   const away=i=>q.pose(i,dr.seat.localToWorld(new T.Vector3(i?-.22:.2,-.21,.25)),down);
   away(1);q.frame(2);q.button(1,0,.65);hands[1].controller.dispatchEvent({type:'selectstart'});q.frame(40);
   const backwards=q.snapshot();q.button(1,0,0);hands[1].controller.dispatchEvent({type:'selectend'});q.button(0,0,1);q.frame(90);q.button(0,0,0);q.frame(2);
   q.pressPanel(0,'controls');q.releasePanel(0);const open=dr.worldPage;
   const lightBefore=vehicle.lights;q.pressPanel(1,'lights');q.releasePanel(1);const lights=vehicle.lights!==lightBefore;
   q.pressPanel(1,'gearForward');q.releasePanel(1);const forward=dr.xrDriveDirection;
   q.pressPanel(0,'controls');q.releasePanel(0);const closed=dr.worldPage;
   q.c.camera.lookAt(q.wheel.object.getWorldPosition(new T.Vector3()));q.frame();
   return{backwards,open,lights,forward,closed};
  });
  assert(report.panel.operation.backwards.speed<-.02&&report.panel.operation.backwards.input.throttle<-.45);
  assert.deepEqual([report.panel.operation.open,report.panel.operation.lights,report.panel.operation.forward,report.panel.operation.closed],['controls',true,1,'cab']);
  report.hands=[];
  for(const index of [0,1]){
   const held=await b.call(index=>{const q=__wheelQA;for(const h of q.hands)for(let i=0;i<6;i++)h.source.gamepad.buttons[i]={pressed:false,value:0};q.pose(1-index,q.dr.seat.getWorldPosition(new q.T.Vector3()).add(new q.T.Vector3(index?-1:1,.3,0)),new q.T.Quaternion().setFromAxisAngle(new q.T.Vector3(1,0,0),-Math.PI/2));q.frame(2);q.pose(index,q.rim(.3));q.button(index,1,1);q.frame();const before=q.wheel.object.quaternion.clone(),grip=q.hands[index].grip.getWorldQuaternion(new q.T.Quaternion()),axis=new q.T.Vector3(0,0,1).transformDirection(q.wheel.frame);q.pose(index,q.rim(.3),new q.T.Quaternion().setFromAxisAngle(axis,.35).multiply(grip));q.frame();return{...q.snapshot(),changed:q.wheel.object.quaternion.angleTo(before)};},index);
   assert.deepEqual(held.owners,[index?'right':'left']);assert(held.changed>.25);await shot(index?'right-hand-wheel':'left-hand-wheel');
   const moving=await b.call(()=>{const q=__wheelQA;q.button(1,0,.65);q.hands[1].controller.dispatchEvent({type:'selectstart'});q.frame(40);return q.snapshot();});assert(moving.input.throttle>.45&&moving.speed>0&&moving.distance>0);assert.deepEqual(moving.owners,[index?'right':'left']);assert.deepEqual(moving.cameraPosition,held.cameraPosition);assert.deepEqual(moving.cameraQuaternion,held.cameraQuaternion);
   const reverse=await b.call(()=>{const q=__wheelQA;q.button(1,0,0);q.hands[1].controller.dispatchEvent({type:'selectend'});q.button(0,0,1);q.frame(90);q.button(1,4,1);q.frame();const selected=q.dr.xrDriveDirection;q.frame(2);const heldOnce=selected===q.dr.xrDriveDirection;q.button(1,4,0);q.button(0,0,0);q.button(1,0,.65);q.frame(40);const reverse=q.snapshot();q.button(1,4,1);q.frame();const refused=q.dr.xrDriveDirection===selected;q.button(1,4,0);q.button(1,0,0);q.hands[1].controller.dispatchEvent({type:'selectend'});q.button(0,0,1);q.frame(90);q.button(0,0,0);q.button(1,4,1);q.frame();q.button(1,4,0);q.frame();return{...reverse,heldOnce,refused};});assert.equal(reverse.direction,-1);assert(reverse.input.throttle<-.45&&reverse.speed<0);assert(reverse.heldOnce&&reverse.refused);assert.equal(reverse.webgl,0);assert.equal(reverse.frameError,null);report.hands.push({index,held,moving,reverse});await shot(index?'right-hand-reverse':'left-hand-reverse');
  }
  report.overview=await b.call(()=>{const q=__wheelQA;q.dr.unmount(true);q.c.vrMode=false;q.c.input.xrChanged(false);document.body.classList.remove('immersive');q.c.cameraRig.position.set(0,0,0);q.c.cameraRig.quaternion.set(0,0,0,1);q.c.camera.position.set(-7.4,4.5,7.8);q.c.camera.lookAt(3,1,-2.8);q.c.scene.updateMatrixWorld(true);q.c.renderer.render(q.c.scene,q.c.camera);return{webgl:q.c.renderer.getContext().getError(),frameError:q.a.getStats().frameError,memory:{...q.c.renderer.info.memory}};});await shot('marked-industrial-routes');assert.equal(report.overview.webgl,0);assert.equal(report.overview.frameError,null);
 });assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));}
 return report;
}
module.exports={run};if(require.main===module)run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});
