'use strict';
// Real compiled cockpit and native pallet custody; disposable local data only.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{randomBytes}=require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding}=require('./workspace-production.cjs');
 const OUT=path.resolve(__dirname,'../../data/qa-studio/forklift-comfort');
async function run(){
 fs.mkdirSync(OUT,{recursive:true});const password='Fork-comfort-'+randomBytes(16).toString('hex'),fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
 fixture.renderBackend='d3d11';fixture.chromeArgs=['--mute-audio'];const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],physicalHeadset:false,fixedSimulationClock:true,measuresWallClockFPS:false};
 try{await withBrowser(fixture,report,async b=>{
  const shot=async name=>{const result=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,name+'.png');fs.writeFileSync(file,Buffer.from(result.data,'base64'));report.screenshots.push(file);};
  const key=async(code,pressed=true)=>b.send('Input.dispatchKeyEvent',{type:pressed?'keyDown':'keyUp',code,key:code==='Space'?' ':code.slice(3).toLowerCase(),windowsVirtualKeyCode:code==='Space'?32:code.charCodeAt(3)});
  await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});await b.send('Page.navigate',{url:fixture.origin+'/play?scene=vr-robot-dispatch'});
  await b.until(()=>b.evaluate('!!document.querySelector("#login")'),'Login unavailable.');
  await b.call(password=>{const form=document.querySelector('#login');form.elements.username.value='qa_production_owner';form.elements.password.value=password;form.requestSubmit();},password);
  await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Compiled scene unavailable.',90000);await b.evaluate('context.studio.ready');await completeAvatarOnboarding(b);
  report.profile=await b.call(()=>{const c=context,d=c.editor.vehicleDriving,s=c.editor.lineMonitors.simulation,r=[...s.records.values()].find(r=>r.components.vehicle);c.studio.close();if(!d.boardAndStart(r.id))throw Error('Cannot board actual public forklift.');document.activeElement.blur();window.__comfort={c,d,s,r,v:r.components.vehicle,api:s.vehicleRuntime};const v=r.components.vehicle;return{spread:v.config.forkSpread,liftSpeed:v.config.liftSpeed,speed:v.config.speed,reverseSpeed:v.config.reverseSpeed,acceleration:v.config.acceleration,jerk:v.config.accelerationJerk};});
  assert.equal(report.profile.spread,.48);assert.equal(report.profile.liftSpeed,.5);assert.equal(report.profile.speed,.95);assert.equal(report.profile.reverseSpeed,.6);assert.equal(report.profile.acceleration,.35);assert.equal(report.profile.jerk,.25);
  // Headless GPU scheduling is not a headset benchmark. Keep the real key
  // events and production adapter, with a repeatable 60 Hz simulation clock.
  await b.call(()=>{const q=__comfort;q.c.renderer.setAnimationLoop(null);q.d.beforeStep();q.advance=seconds=>{q.trace=[];for(let i=0;i<Math.round(seconds*60);i++){q.c.scene.updateMatrixWorld(true);if(i%12===0)q.d.docking.snapshot=q.api.getDockingState(q.r);q.d.beforeStep();q.s.execute(1/60);q.trace.push({time:q.s.time,speed:q.v.actualSpeed,acceleration:q.v.longitudinalAcceleration});}q.d.follow();q.d.docking.update(true);q.c.renderer.render(q.c.scene,q.c.camera);};});
  const sample=()=>b.call(()=>{const q=__comfort;return{time:q.s.time,lift:q.v.pose.lift,speed:q.v.actualSpeed,distance:q.v.distance,acceleration:q.v.longitudinalAcceleration,blocked:q.v.blocked,input:q.v.input,warning:q.v.warning};});
  const advance=seconds=>b.call(seconds=>__comfort.advance(seconds),seconds);
  const before=await sample();await key('KeyQ');await advance(2);const after=await sample();await key('KeyQ',false);report.desktopLift={before,after,metres:after.lift-before.lift,seconds:after.time-before.time};
  assert(Math.abs(report.desktopLift.metres-1)<.03,'Trusted held Q raises the real mast one metre in two simulation seconds.');await shot('desktop-raised-wide-forks');
  await key('KeyE');await advance(2.6);await key('KeyE',false);
  await key('KeyW');await advance(8);await key('KeyW',false);report.desktopDrive=await b.call(()=>{const q=__comfort;return{trace:q.trace,position:q.r.object.position.toArray(),distance:q.v.distance,blocked:q.v.blocked};});
  assert(report.desktopDrive.distance>.3&&!report.desktopDrive.blocked);assert(report.desktopDrive.trace.every(p=>p.speed<=.95001&&p.acceleration<=.35001));
  const cruise=report.desktopDrive.trace.at(-1);assert(cruise.speed>.94&&Math.abs(cruise.acceleration)<.002,'Actual cruise arrives with almost zero acceleration.');
  for(let i=1;i<report.desktopDrive.trace.length;i++){const previous=report.desktopDrive.trace[i-1],current=report.desktopDrive.trace[i];assert(Math.abs(current.acceleration-previous.acceleration)/(current.time-previous.time)<=.25001,'Compiled take-up and cruise entry must not snap acceleration.');}
  const initialTime=report.desktopDrive.trace[0].time;
  const firstSecond=report.desktopDrive.trace.filter(p=>p.time-initialTime<1);assert(firstSecond.every(p=>p.speed<.105),'Actual held W has the new gentle initial response.');
  await key('Space');await advance(1.2);await key('Space',false);assert(Math.abs((await sample()).speed)<.01);
  await key('KeyS');await advance(1.8);await key('KeyS',false);report.desktopReverse=await sample();report.reverseTrace=await b.call(()=>__comfort.trace);assert(report.desktopReverse.speed<-.05&&report.desktopReverse.speed>=-.60001);
  const reverseTime=report.reverseTrace[0].time,reverseStart=report.reverseTrace.filter(p=>p.time-reverseTime<1);assert(reverseStart.every(p=>Math.abs(p.speed)<.105),'Actual held S has the same gentle take-up.');
  for(let i=0;i<Math.min(firstSecond.length,reverseStart.length);i++)assert(Math.abs(firstSecond[i].speed+reverseStart[i].speed)<.002,'D/R initial response is symmetric.');
  await key('Space');await advance(1.2);await key('Space',false);await shot('desktop-driving');
  // Inspect the same native rig, with all study transforms confined to its copy.
  report.study=await b.call(()=>{const q=__comfort,view=q.c.editor.equipmentStudy;q.d.unmount(true);const before=q.r.object.matrixWorld.toArray();if(!view.open(q.r.object))throw Error('Native equipment study unavailable.');view.setMode('2d');view.render();q.study=view;return{parts:view.parts.map(p=>p.name),meshes:view.previewMeshes.length,before};});await shot('study-assembled');
  report.study.isolated=await b.call(()=>{const v=__comfort.study,index=v.parts.findIndex(p=>/horquilla/i.test(p.name));if(index<0)throw Error('Missing native fork component.');v.selectedPart=index;v.isolated=true;v.applySelection();v.frame();v.render();return v.previewMeshes.filter(p=>p.mesh.visible).length;});await shot('study-forks-isolated');
  report.study.exploded=await b.call(()=>{const v=__comfort.study;v.isolated=false;v.applySelection();v.explode.value='65';v.explode.dispatchEvent(new Event('input',{bubbles:true}));v.frame();v.render();return{value:v.explode.value,finite:v.previewMeshes.every(p=>p.mesh.matrix.elements.every(Number.isFinite))};});await shot('study-exploded');
  await b.call(()=>{const q=__comfort;q.study.close();q.r.object.updateWorldMatrix(true,true);});
  // Headset input sources and a 72 Hz simulation use the production adapter.
  report.xr=await b.call(()=>{
   const q=__comfort,{c,d,s,r,v,api}=q,T=c.camera.position.constructor,Group=c.cameraRig.constructor;c.renderer.setAnimationLoop(null);
   const session=new EventTarget();session.visibilityState='visible';session.inputSources=[];c.renderer.xr.getSession=()=>session;c.renderer.xr.getCamera=()=>c.camera;c.vrMode=true;
   const controllers=['left','right'].map(handedness=>{const controller=new Group(),grip=new Group();c.cameraRig.add(controller,grip);grip.position.set(8,8,8);return{controller,grip,enabled:true,inputSource:{handedness,gripSpace:{},targetRayMode:'tracked-pointer',gamepad:{mapping:'xr-standard',axes:[0,0,0,0],buttons:Array.from({length:6},()=>({pressed:false,value:0}))}}};});c.raycontrol.controllers.push(...controllers);
   d.boardAndStart(r.id);d.beforeStep();
   const product=[...s.products.values()].find(p=>p.record?.components.product?.config.sku==='DEMO-STOCK-03'),dock=api.pickupDock(r,{yaw:Math.PI},product);
   if(!dock)throw Error('Missing real upper shelf pallet.');const forward=new T(Math.sin(dock.yaw),0,Math.cos(dock.yaw));
   // Raise in front of the rack, then drive in. Raising fully inserted forks
   // from floor level would correctly hit the intervening structural beams.
   r.object.position.copy(dock.position).addScaledVector(forward,-(v.config.forkLength+.35));r.object.quaternion.setFromAxisAngle(new T(0,1,0),dock.yaw);v.actualSpeed=0;api.applyPose(r,{...v.pose,lift:0,tilt:0},false);c.scene.updateMatrixWorld(true);s.invalidateCollision(r.object);d.follow();
   const head=c.camera.quaternion.clone(),right=controllers[1],left=controllers[0];let seconds=0,fullRateFrames=0,frames=0;
   const tick=()=>{c.xrPoseSequence=(c.xrPoseSequence||0)+1;if(frames++%14===0)d.docking.snapshot=api.getDockingState(r);d.beforeStep();if(d.docking.snapshot.errors?.verticalM<-.1&&v.input.lift>.99)fullRateFrames++;s.execute(1/72);c.scene.updateMatrixWorld(true);seconds+=1/72;};
   right.inputSource.gamepad.axes=[0,0,0,-1];const wanted=dock.toolY-v.originWorld.y-v.config.forkBaseHeight-.02;
   for(let i=0;i<72*5&&v.pose.lift<wanted;i++)tick();const raiseSeconds=seconds;right.inputSource.gamepad.axes=[0,0,0,0];
   right.inputSource.gamepad.buttons[0]={pressed:true,value:.6};let peakSpeed=0;
   for(let i=0;i<72*15&&dock.position.clone().sub(r.object.position).dot(forward)>.08;i++){tick();peakSpeed=Math.max(peakSpeed,v.actualSpeed);}
   const approachSeconds=seconds-raiseSeconds;right.inputSource.gamepad.buttons[0]={pressed:false,value:0};left.inputSource.gamepad.buttons[0]={pressed:true,value:1};for(let i=0;i<72;i++)tick();left.inputSource.gamepad.buttons[0]={pressed:false,value:0};
   right.inputSource.gamepad.axes=[0,0,0,-1];for(let i=0;i<72*2&&!v.entry;i++)tick();
   const taken=!!v.entry&&v.entry.product===product;right.inputSource.gamepad.axes=[0,0,0,0];d.beforeStep();d.follow();d.docking.update(true);c.renderer.render(c.scene,c.camera);
   return{taken,seconds,raiseSeconds,approachSeconds,peakSpeed,fullRateFrames,headUnchanged:c.camera.quaternion.angleTo(head)<1e-7,mass:taken?s.productMetadata(product).mass:null,spread:v.config.forkSpread,lift:v.pose.lift,warning:v.warning,webgl:c.renderer.getContext().getError()};
  });
  assert(report.xr.taken&&report.xr.raiseSeconds<4.5&&report.xr.fullRateFrames>100&&report.xr.headUnchanged,JSON.stringify(report.xr));assert.equal(report.xr.mass,33);assert.equal(report.xr.webgl,0);assert(report.study.isolated<report.study.meshes&&report.study.exploded.finite);await shot('xr-upper-pallet-supported');
 });assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);assert.deepEqual(fixture.errors,[]);report.passed=true;
 }catch(error){report.failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(report,null,2));await fixture.close();console.log(JSON.stringify({passed:!!report.passed,path:OUT}));}
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});module.exports={run};
