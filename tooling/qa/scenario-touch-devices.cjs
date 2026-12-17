'use strict';
// Production scene and trusted Chrome touch events. Viewport/touch emulation
// exercises the actual app; it does not certify Safari or physical mobile GPUs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash,randomBytes}=require('node:crypto');
const {startFixture,withBrowser,completeAvatarOnboarding,request}=require('./workspace-production.cjs');
const ROOT=path.resolve(__dirname,'../..'),OUT=path.join(ROOT,'data/qa-studio/scenario-touch-devices');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function run(expected){
 const actual=createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/public-viewer/viewer.js'))).digest('hex');
 assert.equal(actual,expected);fs.mkdirSync(OUT,{recursive:true});
 const fixture=await startFixture('Disposable-Touch-'+randomBytes(16).toString('hex'),{voice:{enabled:false,key:''}});fixture.renderBackend='d3d11';
 const reports=[];
 try{for(const profile of [{id:'phone',width:390,height:844},{id:'tablet',width:768,height:1024}]){
  const report={profile,hash:expected,physicalDeviceTest:false,engine:'Chrome',exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[]};reports.push(report);
  await withBrowser(fixture,report,async b=>{
   const touch=(type,points=[])=>b.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(p=>({...p,id:p.id||1,radiusX:3,radiusY:3,force:1}))});
   const point=selector=>b.call(selector=>{
    const node=document.querySelector(selector);if(!node||node.disabled)throw Error('Unavailable touch control: '+selector);
    node.scrollIntoView({block:'nearest',inline:'nearest'});const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
    if(!r.width||!r.height||!(node===hit||node.contains(hit)))throw Error('Covered touch control: '+selector+' '+JSON.stringify({x,y,hit:hit?.outerHTML.slice(0,180)}));
    return{x,y};
   },selector);
   const tap=async selector=>{await touch('touchStart',[await point(selector)]);await touch('touchEnd');};
   const shot=async name=>{const png=await b.send('Page.captureScreenshot',{format:'png'}),file=path.join(OUT,profile.id+'-'+name+'.png');fs.writeFileSync(file,Buffer.from(png.data,'base64'));report.screenshots.push(file);};
   const state=()=>b.call(()=>{
    const c=smartTwinViewer.context,d=c.demo.driving,v=d.record()?.components.vehicle,rect=node=>{const r=node.getBoundingClientRect();return{x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    return{viewport:[innerWidth,innerHeight],coarse:matchMedia('(pointer:coarse)').matches,bodyWidth:document.documentElement.scrollWidth,frames:smartTwinViewer.getStats().frameCount,error:smartTwinViewer.getStats().frameError,pointers:c.input.pointers.size,axes:{...c.input.axes},touches:d.touches.size,input:v?.input,distance:v?.distance,speed:v?.actualSpeed,parking:v?.parkingBrake,driver:!!d.id,dialog:c.publicDialogOpen,camera:c.camera.getWorldPosition(new smartTwinViewer.THREE.Vector3()).toArray(),hud:d.hud&&!d.hud.hidden?rect(d.hud):null,map:d.docking.element&&!d.docking.element.hidden?rect(d.docking.element):null,webgl:c.renderer.getContext().getError()};
   });
   await b.send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'});
   await b.send('Emulation.setDeviceMetricsOverride',{width:profile.width,height:profile.height,deviceScaleFactor:2,mobile:true});await b.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
   // Observe before the vehicle's capture listener consumes driving keys.
   await b.send('Page.addScriptToEvaluateOnNewDocument',{source:"window.__trustedSceneKeys=[];window.addEventListener('keydown',event=>__trustedSceneKeys.push(event.isTrusted),true);"});
   await b.send('Page.navigate',{url:fixture.origin+'/'});await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Welcome unavailable.');await tap('#explore-warehouse');
   await b.until(()=>b.evaluate('!!window.smartTwinViewer?.context.demo&&smartTwinViewer.getStats().frameCount>10'),'Scene unavailable.',90000);
   await b.call(()=>{window.__trustedSceneTouches=[];document.addEventListener('pointerdown',e=>{if(e.pointerType==='touch')__trustedSceneTouches.push(e.isTrusted);},true);});
   report.initial=await state();assert(report.initial.coarse);assert(report.initial.bodyWidth<=profile.width+1);await shot('walking');
   await point('.xr-browser-touch .touch-pad:nth-child(2)');await point('.xr-browser-touch .touch-use');
   const pad=await point('.xr-browser-touch .touch-pad');await touch('touchStart',[pad]);await touch('touchMove',[{x:pad.x,y:pad.y-35}]);
   await b.until(()=>b.call(before=>{const p=smartTwinViewer.context.camera.getWorldPosition(new smartTwinViewer.THREE.Vector3()).toArray();return Math.hypot(...p.map((v,i)=>v-before[i]))>.05;},report.initial.camera),'Touch walking did not move the real camera.');
   report.walking=await state();await touch('touchEnd');report.released=await state();assert.equal(report.released.pointers,0);assert.equal(report.released.axes.y,0);
   report.gestures=[];
   const sizes=[[profile.height,profile.width],...(profile.id==='phone'?[[320,568],[640,360]]:[]),[profile.width,profile.height]];
   for(const [width,height] of sizes){
    await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await delay(280);
    const left=await point('.touch-move'),right=await point('.touch-look');
    await point('.touch-use');await point('.st-tour-more');
    await tap('[data-tour-tool=warehouse]');
    await b.until(()=>b.evaluate('!!document.querySelector(".st-warehouse-tablet:not([hidden])")'),'WMS did not open');
    const withTablet=await point('.touch-move');await point('.touch-use');await point('.touch-look');
    assert(Math.abs(left.x-withTablet.x)<1&&Math.abs(left.y-withTablet.y)<1,'WMS shifted the movement stick');
    await tap('[data-tour-tool=warehouse]');
    await b.until(()=>b.evaluate('!document.querySelector(".st-warehouse-tablet:not([hidden])")'),'WMS did not close');
    const camera=()=>b.evaluate('smartTwinViewer.context.camera.quaternion.toArray()');
    const before=await camera(),forward={...left,y:left.y-36},finger={...right,id:2};
    await touch('touchStart',[left]);await touch('touchStart',[left,finger]);
    await touch('touchMove',[forward,{...finger,x:finger.x-48}]);
    await b.until(()=>b.evaluate('smartTwinViewer.context.input.pointers.size===2 && smartTwinViewer.context.input.axes.y>.25'),'Two-thumb input was lost');
    const after=await camera();assert(Math.hypot(...after.map((x,i)=>x-before[i]))>.05,'Right thumb did not turn the camera');
    await touch('touchCancel');const clean=await state();assert.equal(clean.pointers,0);assert.equal(clean.axes.y,0);
    const area={x:Math.round(width*.68),y:Math.round(height*.47)};
    assert(await b.call(({x,y})=>document.elementFromPoint(x,y)===smartTwinViewer.context.renderer.domElement,area),'Free-look area is covered');
    await touch('touchStart',[area]);await touch('touchMove',[{...area,x:area.x+50}]);await touch('touchEnd');
    const swiped=await camera();assert(Math.hypot(...swiped.map((x,i)=>x-after[i]))>.05,'Swipe on the scene failed');
    const settled=await state();assert.equal(settled.pointers,0);assert.equal(settled.webgl,0);assert.equal(settled.error,null);
    report.gestures.push({width,height,dual:true,swipe:true,clean:true,tablet:true});
    if(profile.id==='phone')await shot('walking-'+width);
   }
   await tap('.st-tour-more');await point('[data-tour-tool=guide]');await tap('.st-tour-more');
   await tap('[data-tour-tool=flight]');await b.until(()=>b.evaluate('smartTwinViewer.context.desktopFlight&&!smartTwinViewer.context.input.flightTouch.hidden'),'Drone did not start');
   const lift=await point('[data-flight-axis=up]');await point('[data-flight-axis=down]');
   const altitude=(await state()).camera[1];await touch('touchStart',[lift]);
   await b.until(()=>b.call(previous=>smartTwinViewer.context.camera.getWorldPosition(new smartTwinViewer.THREE.Vector3()).y>previous+.05,altitude),'Touch lift did not raise the drone');
   await touch('touchEnd');assert.equal((await state()).axes.z,0);
   await tap('[data-tour-tool=flight]');await b.until(()=>b.evaluate('!smartTwinViewer.context.desktopFlight'),'Drone did not land');
   await tap('[data-tour-tool="dashboard"]');
   report.dashboard=await b.call(()=>{const p=document.querySelector('.demo-operations'),r=p.getBoundingClientRect();return{open:p.open,x:r.x,right:r.right,y:r.y,bottom:r.bottom,width:p.clientWidth,scrollWidth:p.scrollWidth,kpis:p.querySelectorAll('.demo-operations-kpis strong').length,frames:smartTwinViewer.getStats().frameCount};});
   assert(report.dashboard.open);assert.equal(report.dashboard.kpis,12);assert(report.dashboard.right<=profile.width+1&&report.dashboard.x>=-1);assert(report.dashboard.scrollWidth<=report.dashboard.width+2,'Dashboard must not scroll horizontally.');await shot('dashboard');
   await b.call(()=>{const input=document.querySelector('[data-receiving=quantity]');input.value=2;input.dispatchEvent(new Event('input',{bubbles:true}));});await tap('[data-receiving=prepare]');await tap('[data-receiving=authorize]');
   report.order=await b.call(()=>{const order=smartTwinViewer.context.demo.operations.orders.at(-1);return{quantity:order.quantity,authorized:order.authorized};});assert.equal(report.order.quantity,2);assert(report.order.authorized);
   await b.until(()=>b.call(before=>smartTwinViewer.getStats().frameCount>before+2,report.dashboard.frames),'Dashboard froze the renderer.');await tap('.demo-operations-header button');assert(!(await state()).dialog);
   await tap('[data-tour-tool="controls"]');report.help=await b.call(()=>{const help=document.querySelector('#viewer-menu-controls .viewer-help');return{open:document.querySelector('#viewer-menu').open,visible:getComputedStyle(help).display!=='none'&&help.getBoundingClientRect().height>100,text:help.innerText};});assert(report.help.open&&report.help.visible&&report.help.text.includes('horquillas'));await shot('help');await tap('#viewer-menu-close');assert(!(await state()).dialog);
   // Only the entry fixture uses an application API. Driving and braking below
   // use the real visible buttons and native RAF/fixed-step vehicle physics.
   await b.call(()=>{const d=smartTwinViewer.context.demo.driving,r=[...d.simulation.records.values()].find(r=>r.components.vehicle);if(!d.boardAndStart(r.id))throw Error('Boarding failed.');});await delay(250);report.cab=await state();assert(report.cab.driver&&!report.cab.parking);await shot('cab');
   for(const [width,height]of [[profile.width,profile.height],[profile.height,profile.width],...(profile.id==='phone'?[[640,360],[568,320],[320,568]]:[])]){
    await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:2,mobile:true});await delay(300);
    const cab=await state(),notice=await b.evaluate('document.querySelector(".viewer-notice").getBoundingClientRect().toJSON()');
    assert(notice.bottom<=cab.hud.y || notice.x>=cab.hud.right,'Driving instructions overlap the controls at '+width);
    if(width<=720 && width>height){
     assert(cab.map.x-cab.hud.right>=width*.15,'The compact map blocks the driving view');
     const mapHeight=()=>b.evaluate('document.querySelector(".vehicle-navigation-display .vehicle-docking-plan canvas").getBoundingClientRect().height');
     const compactHeight=await mapHeight();
     await tap('[data-vehicle-navigation-expand]');
     await point('[data-vehicle-rear-view-toggle]');await point('[data-vehicle-fork-camera-toggle]');
     assert(await mapHeight()>compactHeight,'Expanding the map did not enlarge its image');
     await tap('[data-vehicle-navigation-expand]');
     await b.until(()=>b.evaluate('document.querySelector(".vehicle-navigation-display").dataset.expanded==="false"'),'Map did not close');
    }
    for(const action of ['driveForward','driveReverse','steerLeft','steerRight','brake'])await point('[data-vehicle-action="'+action+'"]');
    const before=await state(),button=await point('[data-vehicle-action="driveForward"]');await touch('touchStart',[button]);
    await b.until(()=>b.call(distance=>{const v=smartTwinViewer.context.demo.driving.record().components.vehicle;return v.input.throttle>0&&v.distance>distance+.02;},before.distance),'Touch throttle did not move the vehicle.');
    const steer={...await point('[data-vehicle-action="steerLeft"]'),id:2};
    await touch('touchStart',[button,steer]);
    await b.until(()=>b.evaluate('smartTwinViewer.context.demo.driving.touches.size===2 && smartTwinViewer.context.demo.driving.record().components.vehicle.input.steer<0'),'Could not steer under power');
    const moving=await state();await touch('touchCancel');await b.until(()=>b.evaluate('smartTwinViewer.context.demo.driving.record().components.vehicle.input.throttle===0 && smartTwinViewer.context.demo.driving.record().components.vehicle.input.steer===0'),'Cancelled touch left the vehicle active.');
    await touch('touchStart',[await point('[data-vehicle-action="brake"]')]);await b.until(()=>b.evaluate('Math.abs(smartTwinViewer.context.demo.driving.record().components.vehicle.actualSpeed)<.01'),'Touch brake did not stop the vehicle.');await touch('touchEnd');
    const stopped=await state();assert.equal(stopped.touches,0);assert.equal(stopped.webgl,0);assert.equal(stopped.error,null);assert(stopped.bodyWidth<=width+1);
    if(!report.driving)report.driving=[];report.driving.push({moving,stopped});await shot('cab-'+width);
   }
   if(profile.id==='phone'){
    // A narrow desktop window must retain accessible controls too; switching
    // to a fine pointer also exercises the CSS outside coarse-touch media.
    await b.send('Emulation.setTouchEmulationEnabled',{enabled:false});report.desktop=[];
    const key=(code,name,vk,down=true)=>b.send('Input.dispatchKeyEvent',{type:down?'keyDown':'keyUp',code,key:name,windowsVirtualKeyCode:vk,nativeVirtualKeyCode:vk});
    for(const [width,height]of [[640,360],[1280,720]]){
     await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});await delay(300);
     for(const action of ['driveForward','driveReverse','steerLeft','steerRight','brake'])await point('[data-vehicle-action="'+action+'"]');
     const before=await state();assert.equal(before.coarse,false);await key('KeyW','w',87);
     await b.until(()=>b.call(distance=>{const v=smartTwinViewer.context.demo.driving.record().components.vehicle;return v.input.throttle>0&&v.distance>distance+.02;},before.distance),'Desktop keyboard failed after changing pointer/orientation.');
     await key('KeyW','w',87,false);await key('Space',' ',32);await b.until(()=>b.evaluate('Math.abs(smartTwinViewer.context.demo.driving.record().components.vehicle.actualSpeed)<.01'),'Desktop brake failed.');await key('Space',' ',32,false);
     const stopped=await state();assert.equal(stopped.error,null);assert.equal(stopped.webgl,0);report.desktop.push(stopped);await shot('desktop-'+width);
    }
    report.keyboardTrusted=await b.evaluate('__trustedSceneKeys');assert(report.keyboardTrusted.length>2&&report.keyboardTrusted.every(Boolean));
   }
   report.trusted=await b.evaluate('__trustedSceneTouches');assert(report.trusted.length>8&&report.trusted.every(Boolean));
   assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);report.passed=true;
  });
 }}catch(error){reports.at(-1).failure=error.stack;throw error;}finally{fs.writeFileSync(path.join(OUT,'report.json'),JSON.stringify(reports,null,2));await fixture.close();console.log(JSON.stringify(reports.map(r=>({profile:r.profile.id,passed:!!r.passed,failure:r.failure}))));}
 return reports;
}

// The authenticated player adds a second toolbar. Test actual hit targets,
// then deliver text in both directions with no media server configured.
async function runRooms(expected){
 const actual=createHash('sha256').update(fs.readFileSync(path.join(ROOT,'artifacts/workspace/bundle.js'))).digest('hex');
 assert.equal(actual,expected);fs.mkdirSync(OUT,{recursive:true});
 const password='Disposable-Group-'+randomBytes(16).toString('hex');
 const fixture=await startFixture(password,{voice:{enabled:false,key:''},roomMedia:{}});
 fixture.renderBackend='d3d11';
 const report={hash:actual,physicalDeviceTest:false,exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],sizes:[]};
 try{
  await withBrowser(fixture,report,async b=>{
   const metrics=(width,height)=>b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
   await b.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
   await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});await metrics(390,844);
   await b.send('Page.navigate',{url:fixture.origin+'/play?scene=vr-robot-dispatch'});
   await b.until(()=>b.evaluate('!!document.getElementById("login")'),'Room login unavailable');
   await b.call(pass=>{const f=document.getElementById('login');f.elements.username.value='qa_production_owner';f.elements.password.value=pass;f.requestSubmit();},password);
   await b.until(()=>b.evaluate('!!window.context?.studio&&!context.editor.initializing&&!context.editor.loadingProject'),'Player unavailable');
   await b.evaluate('context.studio.ready');await completeAvatarOnboarding(b);
   const room=await b.call(async()=>{const s=context.studio;await s.createSharedRoom();s.close();return{id:s.room.id,code:s.room.code};});
   const account=await request(fixture.origin,'/api/studio/register','POST',{username:'mobile_guest',password,displayName:'Invitada'});
   assert.equal(account.status,201);
   const cookie=account.headers['set-cookie'][0].split(';')[0];
   const join=await request(fixture.origin,'/api/studio/rooms/join','POST',{code:room.code},cookie);assert.equal(join.status,200);
   const base='/api/studio/rooms/'+room.id;
   assert.equal((await request(fixture.origin,base+'/chat','POST',{text:'¿Me ves en la sala?',nonce:'touch-1'},cookie)).status,200);
   await b.until(()=>b.evaluate('context.studio.roomMedia.unread===1'),'Room notification missing',10000);
   assert.equal(await b.evaluate('context.studio.roomMedia.status'),'unconfigured');
   let chat;
   for(const [width,height]of [[320,568],[640,360],[844,390],[768,1024],[390,844]]){
    await metrics(width,height);await delay(500);
    chat=await b.call(()=>{
     const nodes=[...document.querySelectorAll('.mobile-navigation-pad,.mobile-navigation-actions button,.equipment-study-trigger,.studio-session-dock button')];
     let point,pads=0;
     for(const node of nodes){
      if(!node.offsetWidth||node.disabled)continue;
      const r=node.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
      if(!node.contains(document.elementFromPoint(x,y)))throw Error('Room controls overlap at '+innerWidth+': '+node.textContent);
      if(node.classList.contains('mobile-navigation-pad'))pads++;
      if(node.dataset.sessionAction==='chat')point={x,y};
     }
     if(pads!==2||!point)throw Error('Incomplete group navigation');
     return point;
    });
    report.sizes.push([width,height]);await b.screenshot('group-mobile-'+width);
   }
   const touch=async point=>{
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   };
   for(const raised of [true,false]){
    await touch(await b.call(()=>{
     const r=document.querySelector('[data-session-action="hand"]').getBoundingClientRect();
     return{x:r.x+r.width/2,y:r.y+r.height/2};
    }));
    await b.until(()=>b.call(raised=>{const s=context.studio;return s.roomMedia.voiceState().requests.includes(s.client.user.id)===raised;},raised),'Hand signal did not change on tap',5000);
    const other=await request(fixture.origin,base,'GET',undefined,cookie);
    assert.deepEqual(other.json.room.voice.requests,raised?[other.json.room.hostId]:[]);
   }
   await touch(chat);
   await b.until(()=>b.evaluate('!!document.querySelector(".studio-room-chat")&&!context.studio.roomMedia.unread'),'Chat did not open on tap',5000);
   await touch(await b.call(()=>{
    const form=document.querySelector('.studio-room-media form');form.querySelector('input').value='Sí, te veo';
    const r=form.querySelector('button[type="submit"]').getBoundingClientRect();
    return{x:r.x+r.width/2,y:r.y+r.height/2};
   }));
   await b.until(()=>b.evaluate('context.studio.roomMedia.chat.length===2'),'Reply not acknowledged',10000);
   const received=await request(fixture.origin,base+'?chatAfter=','GET',undefined,cookie);
   assert.equal(received.json.room.chat.at(-1).text,'Sí, te veo');await b.screenshot('group-mobile-chat');
   await b.call(()=>context.studio.leaveRoom());
  });
  assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(fixture.errors,[]);
  report.passed=true;console.log('Room touch controls and chat passed',report.sizes);
 }finally{fs.writeFileSync(path.join(OUT,'rooms.json'),JSON.stringify(report,null,2));await fixture.close();}
 return report;
}
module.exports={run,runRooms};
if(require.main===module)(process.argv[2]==='--rooms'?runRooms(process.argv[3]):run(process.argv[2])).catch(error=>{console.error(error);process.exitCode=1;});
