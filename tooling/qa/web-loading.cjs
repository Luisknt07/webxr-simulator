'use strict';
// Reproducible cold visits to the isolated Pages build, with no network cache.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {staticServer,verifyScanner} = require('../../apps/public-viewer/tests/browser.cjs');
const {withBrowser} = require('./workspace-production.cjs');
const {verifyPublic} = require('../deploy/verify-public.cjs');

async function checkPublicControls(b,museum,mobile) {
  const ready = (expr,reason)=>b.until(()=>b.evaluate(expr),reason,16000);
  const click = selector=>b.call(selector=>document.querySelector(selector).click(),selector);
  const visible = await b.call(()=>{
    const visible = node => {
      const r = node.getBoundingClientRect();
      return r.width>0 && r.height>0 && node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    };
    return [...document.querySelectorAll('[data-st-action=edit],[data-st-action=save],[data-st-action=ambience],[data-tour-tool]')]
      .filter(visible).map(node=>node.dataset.stAction||node.dataset.tourTool);
  });
  for (const id of ['edit','save','ambience','flight','controls']) assert(visible.includes(id),id+' no está disponible en '+visible.join(','));
  assert.equal(visible.includes('workshop'),museum);
  await click('[data-tour-tool=flight]');
  await ready('smartTwinViewer.context.desktopFlight && !!smartTwinViewer.context.scene.getObjectByName("Dron de inspección")','El dron no despegó.');
  if (mobile) assert(await b.evaluate('!smartTwinViewer.context.input.flightTouch.hidden'));
  const height = 'smartTwinViewer.context.cameraRig.position.y';
  const y = await b.evaluate(height);
  if (mobile) {
    const up = await b.call(()=>{
      const r=document.querySelector('[data-flight-axis=up]').getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    });
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[up]});
  } else await b.send('Input.dispatchKeyEvent',{type:'keyDown',code:'KeyQ',key:'q'});
  await ready(height+'>'+ (y+.15),'El dron no subió.');
  if (mobile) await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  else await b.send('Input.dispatchKeyEvent',{type:'keyUp',code:'KeyQ',key:'q'});
  await click('[data-tour-tool=flight]');
  await ready('!smartTwinViewer.context.desktopFlight && !smartTwinViewer.context.scene.getObjectByName("Dron de inspección")','El dron no aterrizó.');
  for (const page of ['controls','guide','camera']) {
    await click('[data-tour-tool='+page+']');
    assert(await b.call((page,museum)=>{
      const panel = document.getElementById('viewer-menu-'+page);
      return panel.getClientRects().length>0 && !panel.hidden &&
        (page==='camera' ? panel.querySelectorAll('[data-camera-mode]').length===2 && !!panel.querySelector('.scene-capture-toolbar')
          : !museum || !/montacargas/i.test(panel.innerText));
    },page,museum),'Página incorrecta · '+page);
    await click('#viewer-menu-close');
  }
  const save = async ()=>{
    await click('[data-st-action=save]');
    await ready('!!document.querySelector(".st-scene-saves[open] input:enabled")','No se abrió Guardar.');
  };
  const pose = ()=>b.call(()=>{
    const c=smartTwinViewer.context;
    return [...c.camera.getWorldPosition(c.camera.position.clone()).toArray(),...c.camera.quaternion.toArray()]
      .map(n=>Math.round(n*100));
  });
  if (!museum) {
    await click('#viewer-menu-toggle');
    await click('#menu-sketch');
    await ready('smartTwinViewer.context.workshop.mode==="draw" && !document.querySelector(".st-sketch").hidden','No se abrió Sketch en la Bodega.');
  }
  const location = await pose();
  await b.call(async()=>{
    const ctx=smartTwinViewer.context,w=ctx.workshop,boardId=w.items.find(i=>i.kind==='board').id;
    await w.send('create',{item:{kind:'stroke',boardId,shape:'note',label:'Prueba Sketch',points:[[0,0,0]]}});
  });
  await save();
  const label = (museum?'Sala':'Bodega')+(mobile?' táctil':' escritorio');
  const existing = await b.call(()=>[...document.querySelectorAll('.st-scene-saves li strong')].map(node=>node.textContent));
  assert(existing.every(text=>text.startsWith(museum?'Sala':'Bodega')),'Copias de otro escenario.');
  await b.call(name=>{
    const form=document.querySelector('.st-scene-saves form');
    form.querySelector('input').value=name;
    form.requestSubmit();
  },label);
  await ready('document.querySelector(".st-scene-saves li strong")?.textContent==='+JSON.stringify(label),'No se guardó la copia.');
  await click('.st-scene-saves header button');
  await ready('!smartTwinViewer.context.publicDialogOpen','Bloqueo después de guardar.');
  assert(!await b.evaluate('document.querySelector("[data-tour-tool=video],#menu-video")!==null'));
  await click('#viewer-menu-toggle');
  await click(museum ? '#museum-stations button:nth-child(2)' : '#menu-monitor');
  await checkMonitor(b);
  await b.call(async museum=>{
    const c=smartTwinViewer.context,w=c.workshop;
    if(museum){
      const map=c.editorGraffitiArea.wall.material.map,canvas=map.image,pen=canvas.getContext('2d');
      pen.fillStyle='#fff';pen.fillRect(0,0,canvas.width,canvas.height);map.needsUpdate=true;
    }
    await w.send('clear-board',{id:w.items.find(i=>i.kind==='board').id});
  },museum);
  await save();
  await click('.st-scene-saves li button');
  await ready('!document.querySelector(".st-scene-saves[open]") && !smartTwinViewer.context.publicDialogOpen','No se restauró la copia.');
  assert.deepEqual(await pose(),location,'La copia debe recuperar la cámara del visitante.');
  assert(await b.call(async museum=>{
    const c=smartTwinViewer.context,w=c.workshop;
    if (!w.items.some(i=>i.boardId&&i.shape==='note'&&i.label==='Prueba Sketch')) return false;
    await w.send('clear-board',{id:w.items.find(i=>i.kind==='board').id});
    if(!museum)return true;
    const canvas=c.editorGraffitiArea.wall.material.map.image;
    const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
    for (let i=0;i<data.length;i+=4) if(data[i]>data[i+1]+30) return true;
    return false;
  },museum),'No se restauraron la nota guardada o la pintura del muro.');
  return visible;
}

async function clickSceneControl(b,selector,mobile) {
  const point = await b.call(selector=>{
    const node=document.querySelector(selector);
    const rect=node.getBoundingClientRect(), x=rect.x+rect.width/2, y=rect.y+rect.height/2;
    if (node.disabled) throw Error('Control desactivado: '+selector);
    if (!node.contains(document.elementFromPoint(x,y))) throw Error('Control tapado: '+selector);
    return {x,y};
  },selector);
  await pressPoint(b,point,mobile);
}

async function pressPoint(b,point,mobile) {
  if (mobile) {
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    const at={...point,button:'left',clickCount:1};
    await b.send('Input.dispatchMouseEvent',{type:'mousePressed',...at,buttons:1});
    await b.send('Input.dispatchMouseEvent',{type:'mouseReleased',...at,buttons:0});
  }
}

// Drive the real raycaster, UV mapping, fingertip contact and animation loop.
// Only the session boundary, pose and controller samples are synthetic.
async function checkHeadsetTour(b){
  await b.call(()=>{
    const c=smartTwinViewer.context,nav=c.panoramaTour,panel=nav.xr,xr=c.renderer.xr,ray=c.raycontrol;
    const original={getSession:xr.getSession,getCamera:xr.getCamera,getReferenceSpace:xr.getReferenceSpace};
    const reference={},session=new EventTarget(),hand=new nav.group.constructor();
    const source={handedness:'right',targetRayMode:'tracked-pointer',profiles:['generic-trigger']};
    session.visibilityState='visible';session.inputSources=[source];
    xr.getSession=()=>session;xr.getReferenceSpace=()=>reference;
    xr.getCamera=()=>{c.camera.updateWorldMatrix(true,false);return c.camera;};
    hand.boundingBox=c.desktopController.boundingBox.clone().makeEmpty();
    c.cameraRig.add(hand);c.vrMode=true;
    const data=ray.addController(hand,source);
    function point(key,mode){
      const marker=key==='nextMarker'&&nav.targets.find(m=>m.visible&&m.userData.panoramaAction==='next');
      const target=marker||panel.mesh,v=c.camera.position.clone().set(0,0,0);
      if(!marker){
        const r=panel.regions.find(item=>item.key===key);
        const {image,repeat}=target.material.map;
        v.set((r.x+r.w/2)/image.width-.5,.5-(r.y+r.h/2)/(image.height*repeat.y),0);
      }
      const pos=target.localToWorld(v);
      if(mode==='look'){c.camera.lookAt(pos);c.camera.updateWorldMatrix(true,false);return;}
      const normal=pos.clone().set(0,0,1).transformDirection(target.matrixWorld);
      const local=d=>c.cameraRig.worldToLocal(pos.clone().addScaledVector(normal,d));
      hand.position.copy(local(.14));
      hand.quaternion.setFromUnitVectors(v.clone().set(0,0,-1),normal.clone().negate())
        .premultiply(c.cameraRig.getWorldQuaternion(hand.quaternion.clone()).inverse());
      hand.updateMatrixWorld(true);
      if(mode==='ray'){delete source.hand;delete hand.userData.xrHandContact;}
      else{
        const gap=mode==='touch' ? .005 : .14;
        source.hand=new Map();
        hand.userData.xrHandContact={valid:true,pokeValid:true,indexRadius:.008,indexTip:local(gap),indexDistal:local(gap+.025),wrist:local(gap+.15)};
      }
      ray.execute(c,.016,performance.now()/1000);
      if(mode==='ray'){ray.onSelectStart({target:hand});ray.onSelectEnd({target:hand});}
      if(mode==='touch'&&!data.handTouch?.entry)throw Error('No se detectó el índice.');
    }
    window.__tourQA={nav,panel,point,end(){
      c.vrMode=false;ray.removeController(hand);c.cameraRig.remove(hand);
      Object.assign(xr,original);nav.tick();delete window.__tourQA;
    }};
  });
  const ready=expr=>b.until(()=>b.evaluate(expr),'RV · '+expr,20000);
  const select=async(key,mode='ray')=>{
    if(key!=='nextMarker')await b.until(()=>b.call(id=>{
      const p=__tourQA.panel;
      return p.mesh?.visible&&p.regions.some(r=>r.key===id)&&performance.now()-p.lastPress>250;
    },key),'Sin control RV '+key,8000);
    await b.call((id,action)=>{
      if(action==='touch')__tourQA.point(id,'approach');
      __tourQA.point(id,action);
    },key,mode);
  };
  try{
    await select('map');await ready('__tourQA.panel.page==="map" && __tourQA.panel.regions.some(r=>r.key==="plus")');
    await select('plus','touch');await select('all');await select('close');
    await select('menu');await select('vr');await select('near');await select('size','touch');
    assert(await b.evaluate('__tourQA.nav.settings.distance===.5&&__tourQA.nav.settings.size===1.25'));
    await select('audio');await select('mute');await ready('!__tourQA.nav.soundOn');
    await select('mute');await ready('__tourQA.nav.soundOn');
    await select('guide');await select('dismiss');
    await ready('__tourQA.nav.targets.some(m=>m.visible)');
    await select('nextMarker');await ready('__tourQA.nav.index===1&&__tourQA.nav.ready');
    await select('menu');await select('back');await ready('__tourQA.nav.index===0&&__tourQA.nav.ready');
    await select('menu');await select('vr');await select('gaze');await select('close');
    await ready('__tourQA.nav.targets.some(m=>m.visible)&&!__tourQA.panel.releaseGaze');
    await select('nextMarker','look');await ready('__tourQA.nav.index===1&&__tourQA.nav.ready');
    assert(await b.evaluate('__tourQA.nav.settings.gaze===2'));
    await select('exit');
    await ready('!__tourQA.nav.active&&smartTwinViewer.context.room===0&&!smartTwinViewer.getStats().loading');
    assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
  }finally{await b.evaluate('__tourQA.end()');}
}

// Use real Three stereo rendering and isolated simulated XR hardware in the
// browser fixture. Restore the platform before testing the room controls.
async function installCloudHeadset(b){
  await b.call(()=>{
    const before=Object.getOwnPropertyDescriptor(navigator,'xr'),layer=window.XRWebGLLayer;
    const check=window.qaCloudXR={frames:0,eyes:new Set(),move:0,pitch:0,yaw:0};
    const space=new EventTarget(),controller={targetRaySpace:{},handedness:'left',targetRayMode:'tracked-pointer',gamepad:{axes:[0,0,0,0]}};
    check.controller=controller;
    window.XRWebGLLayer=class {
      constructor(session,gl){this.framebuffer=null;this.gl=gl;}
      getViewport(v){check.eyes.add(v.eye);const width=this.gl.drawingBufferWidth/2;
        return {x:v.eye==='left'?0:width,y:0,width,height:this.gl.drawingBufferHeight};}
    };
    const sim=async()=>{
      const s=check.session=new EventTarget();
      const view=(eye,ipd)=>{
        const a=(check.cant||0)*Math.sign(ipd),c=Math.cos(a),s=Math.sin(a);
        return {eye,projectionMatrix:[1,0,0,0,0,1+a,0,0,s,0,-1.00002,-1,0,0,-.07,0],
          transform:{inverse:{matrix:[c,0,s,0,0,1,0,0,-s,0,c,0,-ipd-check.move,-1.6,0,1]}}};
      };
      const frame={session:s,getViewerPose(){if(check.lost)return null;return {transform:{position:{x:check.move,y:1.6,z:0},orientation:{x:Math.sin(check.pitch/2)*Math.cos(check.yaw/2),y:Math.cos(check.pitch/2)*Math.sin(check.yaw/2),z:-Math.sin(check.pitch/2)*Math.sin(check.yaw/2),w:Math.cos(check.pitch/2)*Math.cos(check.yaw/2)}},
        views:[view('left',-.032),view('right',.032)]};},getPose(){return {transform:{position:{x:0,y:1.4,z:0},orientation:{x:0,y:0,z:0,w:1}}};}};
      Object.assign(s,{inputSources:[controller],frameRate:90,renderState:{},visibilityState:'visible',requestReferenceSpace:async()=>space,
        updateRenderState(o){Object.assign(this.renderState,o);},
        requestAnimationFrame(fn){return requestAnimationFrame(t=>{if(!s.ended){check.frames++;fn(t,frame);}});},
        cancelAnimationFrame(id){cancelAnimationFrame(id);},async end(){if(!s.ended){s.ended=true;s.dispatchEvent(new Event('end'));}}});
      check.emit=type=>s.dispatchEvent(Object.assign(new Event(type),{inputSource:controller}));
      return s;
    };
    check.restore=()=>{if(before)Object.defineProperty(navigator,'xr',before);else delete navigator.xr;
      window.XRWebGLLayer=layer;delete window.qaCloudXR;};
    Object.defineProperty(navigator,'xr',{configurable:true,value:{isSessionSupported:async()=>true,requestSession:sim}});
  });
}

// Keep the viewer off the tracking origin. A yawed rig must not convert
// that fixed offset into a new translation on every WebXR frame.
async function checkCloudTurn(b){
  const result=await b.call(async()=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine,xr=e.xr;
    const q=qaCloudXR,frames=async n=>{while(n--)await new Promise(requestAnimationFrame);};
    const right={handedness:'right',gamepad:{axes:[0,0,0,0]}};
    q.session.inputSources.push(right);
    const original=xr.rig.rotation.y;
    q.move=.09;await frames(3);
    const before=e.camera.position.clone(),drift=()=>before.distanceTo(e.camera.position)*xr.scale;
    q.yaw=.45;await frames(6);
    const turn=drift();
    xr.ui.flight();
    const flight=e.flying;
    right.gamepad.axes=[0,0,.95,-.76];await frames(8);
    const snap=drift(),angle=xr.rig.rotation.y-original;
    right.gamepad.axes=[0,0,0,0];q.yaw=0;await frames(2);
    q.session.visibilityState='visible-blurred';
    q.session.dispatchEvent(new Event('visibilitychange'));
    q.move=.42;q.controller.gamepad.axes[3]=-1;q.emit('select');await frames(3);
    q.session.visibilityState='visible';
    q.session.dispatchEvent(new Event('visibilitychange'));
    await frames(5);
    q.controller.gamepad.axes[3]=0;
    q.session.inputSources.pop();
    const resume=drift();
    xr.ui.flight();
    return {turn,snap,angle,resume,tracked:!!xr.lastHead,flight,landed:e.onFoot};
  });
  assert(result.flight&&result.landed&&result.tracked&&Math.abs(result.angle+Math.PI/6)<1e-6&&
    Math.max(result.turn,result.snap,result.resume)<.0001,'Deriva o giro doble en RV '+JSON.stringify(result));
}

async function checkCloudHeadset(b,click){
  await b.call(()=>{const canvas=document.querySelector('.scan-stage canvas');const gl=canvas.getContext('webgl2')||canvas.getContext('webgl');gl.makeXRCompatible=async()=>{};});
  await click('.scan-xr');
  await b.until(()=>b.evaluate('qaCloudXR.frames>5 && qaCloudXR.eyes.size===2 && document.querySelector(".scan-xr").textContent.includes("Salir")'),'No llegó el estéreo.',12000);
  assert(await b.evaluate('document.querySelector(".st-scan nav button[aria-current=true] span").textContent==="A pie"'));
  await b.call(()=>{qaCloudXR.move=.13;qaCloudXR.controller.gamepad.axes[3]=-.8;qaCloudXR.emit('select');});
  const selected=i=>b.until(()=>b.call(i=>document.querySelector('.st-scan nav button:nth-child('+i+')').getAttribute('aria-current')==='true',i),'No cambia de parada en RV.',5300);
  await selected(1);
  await b.call(()=>{qaCloudXR.controller.gamepad.axes[3]=0;qaCloudXR.emit('squeeze');});await selected(5);
  const entered=await b.evaluate('qaCloudXR.frames');
  await b.until(()=>b.call(n=>qaCloudXR.frames>n+4,entered),'No se estabilizó la vista.');
  await b.call(()=>{qaCloudXR.session.inputSources=[];qaCloudXR.pitch=-.415;qaCloudXR.yaw=-.12;});
  await selected(1);
  await b.call(()=>{qaCloudXR.pitch=0;qaCloudXR.yaw=0;qaCloudXR.controller.hand={};qaCloudXR.session.inputSources=[qaCloudXR.controller];});
  await b.until(()=>b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.xr.rays.has(qaCloudXR.controller)'),'Falta el rayo de mano.');
  await b.call(()=>qaCloudXR.emit('select'));await selected(2);
  await click('.scan-xr');
  await b.until(()=>b.evaluate('qaCloudXR.session.ended&&document.querySelector(".scan-xr").textContent==="RV"'),'No se recuperó el visor plano.');
  await b.call(()=>qaCloudXR.restore());
  await click('.scan-stops');
  await click('.st-scan nav button:first-child');
}

async function checkCloudTour(b,mobile){
  const click=sel=>clickSceneControl(b,sel,mobile);
  assert(await b.evaluate('!performance.getEntriesByType("resource").some(e=>/edificio[.](copc[.]laz|glb)|(parque|terreno|visita-exterior|visita-interior)[.]webp/.test(e.name))'),'Carga prematura del escaneo.');
  await click('#viewer-menu-toggle');
  await b.until(()=>b.evaluate('document.getElementById("menu-cloud").offsetWidth>0'),'No aparece la visita de dron.');
  if(!mobile)await installCloudHeadset(b);
  await click('#menu-cloud');
  await b.until(()=>b.call(()=>{
    if(document.querySelector('.scan-heading small')?.textContent==='No se pudo cargar')
      throw Error(document.querySelector('.scan-message')?.textContent);
    return !!document.querySelector('.st-scan[open] .scan-stage canvas')&&!document.querySelector('.scan-walk-mode')?.disabled;
  }),'No se abrió la nube COPC.',35000);
  await b.until(()=>b.evaluate('document.querySelector(".scan-heading small").textContent.includes("puntos") && !document.querySelector(".scan-heading small").textContent.includes("Refinando")'),'No llegó el detalle de la captura.',50000);
  const n=await b.evaluate('Number(document.querySelector(".scan-heading small").textContent.replace(/[^0-9]/g,""))');
  assert(n>40000&&n<=(mobile?280000:800000));
  await b.until(()=>b.evaluate('document.querySelector(".scan-stage").dataset.appearance==="surface"'),'No se mostró la superficie del edificio.',45000);
  const environment=mode=>b.until(()=>b.call(mode=>document.querySelector('.scan-stage')?.dataset.environment===mode,mode),'No se aplicó el entorno '+mode,30000);
  await environment('park');
  await b.call(()=>{
    const select=document.querySelector('[name=cloud-background]');
    select.value='off';select.dispatchEvent(new Event('change'));
  });
  await environment('off');
  await b.call(()=>{
    const select=document.querySelector('[name=cloud-background]');
    select.value='park';select.dispatchEvent(new Event('change'));
  });
  await environment('park');
  if(await b.evaluate('!document.querySelector(".scan-cinema").hidden')){
    await click('.scan-more');
    await click('.scan-cinema');
    await b.until(()=>b.evaluate('!!document.querySelector(".scan-viewport.cinema") && !document.querySelector(".scan-cinema-exit").hidden'),'No empezó el barrido de cámara.');
    await click('.scan-cinema-exit');
    await b.until(()=>b.evaluate('!document.querySelector(".scan-viewport.cinema")'),'No se pudo interrumpir el barrido.');
  }
  for(const mode of ['smooth','points','auto']){
    await b.call(mode=>{
      const select=document.querySelector('[name=cloud-finish]');
      select.value=mode;select.dispatchEvent(new Event('change'));
    },mode);
    assert.equal(await b.evaluate('document.querySelector(".scan-stage").dataset.appearance'),mode==='auto'?'surface':mode);
  }
  if(!mobile)await checkCloudHeadset(b,click);
  await click('.scan-walk-mode');
  assert(await b.evaluate('!document.querySelector(".scan-walk").hidden'));
  await click('.scan-walk-mode');
  assert(await b.evaluate('document.querySelector(".st-scan nav button[aria-current=true] span").textContent==="A pie"'));
  // The first bookmark is off the scroll strip at narrow widths after going on foot.
  await click('.scan-tools button:first-child');
  assert(await b.evaluate('document.querySelector(".st-scan nav button:first-child").getAttribute("aria-current")==="true"'));
  await click('.st-scan footer .primary');
  await b.until(()=>b.evaluate('document.querySelector(".st-scan nav button:nth-child(2)").getAttribute("aria-current")==="true"'),'No avanzó el recorrido 3D.');
  await click('.scan-close');
  await b.until(()=>b.evaluate('!document.querySelector(".st-scan") && !smartTwinViewer.context.publicDialogOpen'),'No se recuperó la sala.');
  return n;
}

async function checkTransfer(b,mobile,flight){
  const point=await b.call(flight=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
    const r=e.canvas.getBoundingClientRect();
    for(const h of flight?[.32,.43,.5]:[.64,.57,.49])for(const w of [.67,.5,.42,.55,.75]){
      const x=Math.round(r.left+w*r.width),y=Math.round(r.top+h*r.height);
      if(document.elementFromPoint(x,y)!==e.canvas||e.exhibits.hit(x,y)!=null)continue;
      const path=e.pointAt(x,y);
      if(path?.length>.25)return {x,y};
    }
  },flight);
  assert(point,'No hay destino alcanzable.');
  const read=()=>b.call(()=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
    return e.camera.position.clone().multiplyScalar(e.contacts.scale).toArray();
  });
  const start=await read();
  await pressPoint(b,point,mobile);
  assert(await b.evaluate('!document.querySelector(".scan-destination").hidden&&!smartTwinViewer.context.sceneAudio.cloudTour.engine.motion'));
  assert.deepEqual(await read(),start);
  // A single confirmed pair must work on both the touch and mouse paths.
  await pressPoint(b,point,mobile);
  await b.until(()=>b.call(p=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
    return !e.motion&&e.camera.position.clone().multiplyScalar(e.contacts.scale).toArray().some((x,i)=>Math.abs(x-p[i])>.08);
  },start),'No se avanzó con doble clic o doble toque.');
  const end=await read();
  assert(Math.hypot(...end.map((x,i)=>x-start[i]))<=4.001);
  if(!flight)assert(Math.abs(end[1]-start[1])<.0001);
  assert(!await b.evaluate('!!document.querySelector(".scan-floor.expanded")'));
  await clickSceneControl(b,'.scan-tools button:first-child',mobile);
  await b.until(()=>b.evaluate('!smartTwinViewer.context.sceneAudio.cloudTour.engine.motion'),'No se recuperó la vista inicial.',12000);
}

async function checkApartment(b,mobile){
  const click=sel=>clickSceneControl(b,sel,mobile);
  assert(await b.evaluate('!performance.getEntriesByType("resource").some(e=>/apartamento[.](laz|glb)/.test(e.name))'),'Se descargó el apartamento antes de abrirlo.');
  if(!mobile)await installCloudHeadset(b);
  await click('#viewer-menu-toggle');
  await b.until(()=>b.evaluate('document.getElementById("menu-apartment").offsetWidth>0'),'Falta el apartamento.');
  await b.evaluate('document.getElementById("menu-apartment").scrollIntoView({block:"nearest"})');
  await click('#menu-apartment');
  await b.until(()=>b.evaluate('document.querySelector(".scan-stage")?.dataset.appearance==="surface" && !document.querySelector(".scan-walk").hidden'),'No se inició el recorrido interior.',45000);
  await b.until(()=>b.evaluate('document.querySelector(".scan-stage").dataset.layer==="photo"'),'Falta la foto anclada del comedor.');
  await checkTransfer(b,mobile,false);
  await click('.scan-flight');
  assert(await b.evaluate('document.querySelector(".scan-stage").dataset.navigation==="flight"&&document.querySelector(".scan-walk [data-code=KeyE]").offsetWidth>0'));
  await checkTransfer(b,mobile,true);
  await click('.scan-walk-mode');
  assert(await b.evaluate('document.querySelector(".scan-stage").dataset.navigation==="walk"&&!document.querySelector(".scan-walk [data-code=KeyE]").offsetWidth'));
  await click('.scan-floor-area');
  const location=await b.call(()=>{
    const r=document.querySelector('.scan-floor canvas').getBoundingClientRect();
    return {x:r.left+r.width*.844,y:r.top+r.height*.408};
  });
  await pressPoint(b,location,mobile);
  await b.until(()=>b.evaluate('document.querySelector(".scan-floor-row span").textContent.includes("4.78")'),'El plano interior no ha calculado la ruta.');
  assert(await b.evaluate('document.querySelector(".st-scan nav button:first-child").getAttribute("aria-current")==="true"'));
  await click('.scan-floor-row button');
  await b.until(()=>b.evaluate('document.querySelector(".st-scan nav button:nth-child(2)").getAttribute("aria-current")==="true"'),'No se aceptó el destino.');
  if(!mobile){
    await toggleNavigationLog(b,false);
    await b.call(()=>{document.querySelector('.scan-stage canvas').getContext('webgl2').makeXRCompatible=async()=>{};});
    await click('.scan-xr');
    await b.until(()=>b.evaluate('qaCloudXR.frames>5 && qaCloudXR.eyes.size===2'),'Falta la vista interior en RV.',12000);
    assert(await b.call(()=>{
      const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
      const {x,y,z}=e.camera.position,[u,v,w]=e.settings.views[1].pos;
      return e.plan.clearance===.26&&Math.hypot(x-u,y-v,z-w)*e.contacts.scale<.05;
    }),'La entrada en RV perdió el destino confirmado en el plano.');
    await checkCloudTurn(b);
    const headset=await b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.recording.report().find(r=>r.mode==="WebXR")');
    assert(headset?.intervals>0&&headset.hz===90&&headset.stereo===headset.samples&&headset.breaks.seguimiento>0,JSON.stringify(headset));
    console.log('RV emulada',headset);
    assert(await b.evaluate('document.querySelector(".st-scan nav button:nth-child(2)").getAttribute("aria-current")==="true"'));
    await b.call(()=>{qaCloudXR.emit('squeeze');});
    await b.until(()=>b.evaluate('document.querySelector(".st-scan nav button:first-child").getAttribute("aria-current")==="true"'),'No volvió al comedor.');
    await click('.scan-xr');
    await b.until(()=>b.evaluate('qaCloudXR.session.ended&&document.querySelector(".scan-xr").textContent==="RV"'),'No se recuperó el plano.');
    await b.call(()=>qaCloudXR.restore());
    await toggleNavigationLog(b,false);
  }
  await click('.scan-close');
  await b.until(()=>b.evaluate('!document.querySelector(".st-scan") && !smartTwinViewer.context.publicDialogOpen'),'No se cerró el apartamento.');
}

async function checkAtelier(b,mobile){
  const click=sel=>clickSceneControl(b,sel,mobile);
  assert(await b.evaluate('!performance.getEntriesByType("resource").some(e=>e.name.includes("atelier.sog"))'),'Descarga prematura de Atelier.');
  if(!mobile)await installCloudHeadset(b);
  await click('#viewer-menu-toggle');
  await b.until(()=>b.evaluate('document.getElementById("menu-atelier").offsetWidth>0'),'Falta Atelier 3DGS.');
  await b.evaluate('document.getElementById("menu-atelier").scrollIntoView({block:"nearest"})');
  await click('#menu-atelier');
  await b.until(()=>b.call(()=>{
    const stage=document.querySelector('.scan-stage');
    if(document.querySelector('.scan-heading small')?.textContent==='No se pudo cargar')
      throw Error(document.querySelector('.scan-message')?.textContent);
    return stage?.dataset.appearance==='gaussian'&&Number(stage.dataset.gaussians)>1000&&!document.querySelector('.scan-walk').hidden;
  }),'No se mostró el interior 3DGS.',45000);
  assert.equal(await b.evaluate('document.querySelectorAll(".st-scan nav button").length'),7);
  await b.call(()=>{
    const button=selector=>document.querySelector(selector).click();
    button('.scan-looks button:nth-child(2)');button('.scan-compare');
  });
  assert(await b.evaluate('document.querySelector("[name=cloud-exposure]").value==="0.28"&&document.querySelector(".scan-compare").getAttribute("aria-pressed")==="true"'));
  await b.call(()=>document.querySelector('.scan-grade-undo').click());
  assert.equal(await b.evaluate('document.querySelector("[name=cloud-exposure]").value'),'0');
  assert.deepEqual(await b.call(()=>Array.from(document.querySelectorAll('.scan-content-list button'),el=>el.dataset.kind)),['image','panorama','video','audio']);
  await b.until(()=>b.evaluate("document.querySelector('.scan-stage').dataset.exhibits==='4'"),'Faltan puntos 3D en la escena.');
  await b.until(()=>b.evaluate("document.querySelector('.scan-stage').dataset.simulation==='butterflies'&&!document.querySelector('.scan-live').hidden"),'Falta la simulación del comedor.');
  await click('.scan-live');
  await click('.scan-live-focus');
  await b.until(()=>b.evaluate("document.querySelector('.scan-stage.tracking')!=null&&document.querySelector('.scan-stage').dataset.exhibits==='0'"),'No se activó el seguimiento.');
  await b.call(()=>{
    const range=document.querySelector('[name=simulation-time]');
    range.value=300;range.dispatchEvent(new Event('input'));
  });
  await click('.scan-live-trace');
  assert(await b.call(()=>{
    const live=smartTwinViewer.context.sceneAudio.cloudTour.engine.simulation;
    return !!live.follow&&live.analysis&&!live.playing&&Math.abs(live.phase-.3)<.001&&
      !document.querySelector('.scan-walk').offsetWidth;
  }));
  await click('.scan-live-play');
  await b.until(()=>b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.simulation.phase>.3'),'No se reanudó la simulación.');
  await click('.scan-reading button');
  await b.until(()=>b.evaluate("!document.querySelector('.scan-stage.tracking')&&document.querySelector('.scan-stage').dataset.exhibits==='4'"),'No volvió la multimedia 3D.');
  for(const [i,kind] of ['image','panorama','video','audio'].entries()){
    const point=await b.call(i=>{
      const media=smartTwinViewer.context.sceneAudio.cloudTour;
      const {sx,sy}=media.exhibits.markers[i].userData;
      const {x,y}=media.engine.canvas.getBoundingClientRect();
      return {x:x+sx,y:y+sy};
    },i);
    await pressPoint(b,point,mobile);
    await b.until(()=>b.call(kind=>{
      const media=smartTwinViewer.context.sceneAudio.cloudTour;
      if(media.cards.dialog.open||media.engine.stage.dataset.playing!==kind)return false;
      if(kind==='panorama')return !!media.sphere;
      if(!media.exhibits.board.visible)return false;
      return kind==='image'?media.cards.dialog.querySelector('img')?.naturalWidth>0:media.cards.players[0]?.currentTime>.1;
    },kind),'No se abrió en el espacio 3D · '+kind);
    if(kind==='video'){
      await click('.scan-inline-play');
      await b.until(()=>b.evaluate("document.querySelector('.st-pano-card video').paused"),'El vídeo en el espacio 3D no se pausó.');
    }
    if(mobile&&kind==='audio'){
      const touch=(type,touchPoints=[])=>b.send('Input.dispatchTouchEvent',{type,touchPoints});
      const p=await b.call(()=>{
        const r=document.querySelector('.scan-stick').getBoundingClientRect();
        return {x:r.left+r.width/2,y:r.top+r.height/2};
      });
      await touch('touchStart',[p]);await touch('touchMove',[{...p,y:p.y-24}]);
      await b.until(()=>b.call(()=>{
        const m=smartTwinViewer.context.sceneAudio.cloudTour;
        return m.engine.stick?.y>0&&m.engine.drive.moving&&!m.cards.players[0]?.paused;
      }),'La audioguía detuvo el movimiento táctil.');
      await touch('touchCancel');
    }
    await click('.scan-inline-close');
    await b.until(()=>b.evaluate("document.querySelector('.scan-stage').dataset.exhibits==='4'&&!document.querySelector('.st-pano-card video,.st-pano-card audio')"),'El cierre dejó medios activos.');
  }
  await click('.scan-info');
  await click('.scan-content-list button');
  await b.until(()=>b.evaluate('document.querySelector(".st-pano-card[open] h2")?.textContent==="Explorar Atelier"'),'Falta la ficha del comedor.');
  await b.until(()=>b.evaluate('document.querySelector(".st-pano-card[open] img")?.naturalWidth>0'),'Falta la fotografía de la parada.');
  await click('.st-pano-card[open] header button');
  await click('.scan-open-photos');
  await b.until(()=>b.evaluate('document.querySelector(".st-card-sphere canvas:not([hidden])")?.width>0'),'Falta el panorama de la casa.');
  await click('.st-pano-card[open] header button');
  for(const type of ['audio','video']){
    await click('.scan-info');
    await click('.scan-content-list [data-kind='+type+']');
    await b.until(()=>b.call(t=>document.querySelector('.st-pano-card[open] '+t)?.currentTime>0,type),'No se pudo reproducir '+type);
    await click('.st-pano-card[open] header button');
  }
  if(mobile){
    const position=await b.call(()=>{
      const stick=document.querySelector('.scan-stick').getBoundingClientRect();
      const menu=document.querySelector('.scan-contents').getBoundingClientRect();
      const tools=document.querySelector('.scan-tools').getBoundingClientRect();
      return [stick.width,menu.top,tools.bottom];
    });
    assert(position[0]>80&&position[1]>position[2],'Palanca oculta o controles solapados.');
  }
  // A valid draw count cannot detect a foreground splat covering the scene.
  // Measure the rendered picture away from menu bars and controls.
  await b.call(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
  const clip=await b.call(()=>({x:Math.floor(innerWidth*.25),y:Math.floor(innerHeight*.27),
    width:Math.floor(innerWidth*.5),height:Math.floor(innerHeight*.39),scale:.5}));
  const shot=await b.send('Page.captureScreenshot',{format:'png',clip});
  const contrast=await b.call(async data=>{
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),x=>x.charCodeAt(0))],{type:'image/png'}));
    const c=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');
    c.drawImage(bitmap,0,0);bitmap.close();
    const rgba=c.getImageData(0,0,c.canvas.width,c.canvas.height).data,values=[];
    for(let i=0;i<rgba.length;i+=16)values.push(.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2]);
    values.sort((a,b)=>a-b);
    return values[Math.floor(values.length*.95)]-values[Math.floor(values.length*.05)];
  },shot.data);
  assert(contrast>65,'La vista inicial de Atelier perdió contraste ('+contrast+').');
  assert(await b.evaluate('Number(document.querySelector(".scan-stage").dataset.gaussians)<661466'));
  for(const mode of ['points','auto']){
    await b.call(mode=>{
      const s=document.querySelector('[name=cloud-finish]');
      s.value=mode;s.dispatchEvent(new Event('change'));
    },mode);
    assert.equal(await b.evaluate('document.querySelector(".scan-stage").dataset.appearance'),mode==='auto'?'gaussian':mode);
  }
  await click('.scan-stops');
  await click('.st-scan nav button:nth-child(2)');
  await b.until(()=>b.evaluate('document.querySelector(".st-scan nav button:nth-child(2)").getAttribute("aria-current")==="true"'),'El plano 3DGS no llega al salón.');
  if(!mobile){
    await b.call(()=>{document.querySelector('.scan-stage canvas').getContext('webgl2').makeXRCompatible=async()=>{};});
    await click('.scan-xr');
    await b.until(()=>b.evaluate('qaCloudXR.frames>5&&qaCloudXR.eyes.size===2&&Number(document.querySelector(".scan-stage").dataset.gaussians)===661466'),'Falta la vista estereoscópica 3DGS.',18000);
    await b.call(()=>{qaCloudXR.cant=.075;qaCloudXR.move=.045;});
    await b.until(()=>b.call(()=>{
      const g=smartTwinViewer.context.sceneAudio.cloudTour.engine.gaussians;
      const r=g.partner;
      if(!r||g.busy||!g.rightAxis||g.axis.dot(g.rightAxis)>.995)return false;
      const a=g.mesh.geometry,b=r.geometry;
      return a.maxInstancedCount===661466&&a.maxInstancedCount===b.maxInstancedCount&&
        g.mesh.layers.mask===2&&r.layers.mask===4&&
        g.mesh.material.uniforms.density.value<r.material.uniforms.density.value&&
        a.attributes.atlasIndex.array.some((n,i)=>n!==b.attributes.atlasIndex.array[i]);
    }),'Falta el orden de transparencia independiente en las cámaras inclinadas.',18000);
    await b.call(()=>{qaCloudXR.lost=true;});
    await b.until(()=>b.evaluate('!smartTwinViewer.context.sceneAudio.cloudTour.engine.xr.tracked'),'No se suspendió el seguimiento.');
    await b.call(()=>{qaCloudXR.lost=false;qaCloudXR.cant=0;});
    await b.until(()=>b.call(()=>{
      const {xr,gaussians:g}=smartTwinViewer.context.sceneAudio.cloudTour.engine;
      return xr.tracked&&g.partner&&!g.busy&&g.axis.dot(g.rightAxis)>.99999&&
        g.order.array.every((n,i)=>n===g.partner.geometry.attributes.atlasIndex.array[i]);
    }),'No se recuperó la vista paralela.',18000);
    await click('.scan-xr');
    await b.until(()=>b.evaluate('qaCloudXR.session.ended&&document.querySelector(".scan-xr").textContent==="RV"'),'No salió del recorrido en RV.');
    assert(await b.call(()=>{
      const g=smartTwinViewer.context.sceneAudio.cloudTour.engine.gaussians;
      return !g.partner&&g.mesh.layers.mask===1;
    }));
    await b.call(()=>qaCloudXR.restore());
  }
  await click('.scan-close');
  await b.until(()=>b.evaluate('!document.querySelector(".st-scan") && !smartTwinViewer.context.publicDialogOpen'),'No se cerró Atelier.');
}

async function checkPhotoWalk(b,mobile){
  const click=sel=>clickSceneControl(b,sel,mobile);
  const reached=id=>b.until(()=>b.call(id=>{
    const t=smartTwinViewer.context.panoramaTour, picture=t.sphere?.material?.map?.image;
    return t.ready&&t.stops[t.index]?.id===id&&picture?.width>=2048&&picture.width===2*picture.height&&
      !!document.querySelector('.st-pano-pin[data-kind=link]:not([hidden])');
  },id),'Falta la imagen o el acceso de '+id,35000);
  await click('#viewer-menu-toggle');
  await b.until(()=>b.evaluate('document.getElementById("menu-photos").offsetWidth>0'),'Falta la visita fotográfica.');
  await b.evaluate('document.getElementById("menu-photos").click()');
  await reached('plaza');
  await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-pin[data-photo][data-kind=link]:not([hidden])")'),'No se generó la miniatura del interior.');
  for(const id of ['nave','plaza']){
    await click('.st-pano-pin[data-kind=link]:not([hidden])');
    await reached(id);
  }
  await click('.st-pano [aria-label="Salir del recorrido"]');
  await b.until(()=>b.evaluate('!smartTwinViewer.context.panoramaTour.active && !smartTwinViewer.context.room'),'No volvió de la plaza.');
}

async function checkPanoramaTour(b,mobile) {
  const click=selector=>clickSceneControl(b,selector,mobile);
  const reached=room=>b.until(()=>b.call(id=>{
    const c=smartTwinViewer.context, tour=c.panoramaTour;
    if(c.room!==id || smartTwinViewer.getStats().loading)return false;
    return id===0 ? !tour.active && tour.ui.root.hidden : tour.ready && tour.index===id-4 && !tour.ui.root.hidden && !tour.ui.next.disabled;
  },room),'No se completó el recorrido a la sala '+room,45000);
  await click('#viewer-menu-toggle');
  await b.until(()=>b.evaluate('document.getElementById("menu-panorama").offsetWidth>0'),'Falta la entrada al recorrido.');
  await b.evaluate('document.getElementById("menu-panorama").click()');
  await reached(4);
  await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-pin[data-access=portal][data-photo]:not([hidden])")'),'Falta la portada del portal.');
  assert(await b.call(()=>Array.from(document.querySelectorAll('.st-pano-stage canvas')).every(canvas=>{
    const pin=canvas.parentNode,rect=canvas.getBoundingClientRect(),label=pin.querySelector('span');
    return pin.dataset.access==='portal' && rect.width<=76 && rect.height<=76 &&
      getComputedStyle(pin).getPropertyValue('--tour-accent').trim()==='#8bf5d2' &&
      (pin.hidden || (rect.width>=44 && getComputedStyle(label).opacity==='1' && label.getBoundingClientRect().top>rect.bottom));
  })),'El portal debe mostrar la miniatura con borde menta y el nombre debajo.');
  const originalYaw=await b.evaluate('smartTwinViewer.context.panoramaTour.view().yaw');
  await click('.st-pano-rotate');
  await b.until(()=>b.call(yaw=>Math.abs(smartTwinViewer.context.panoramaTour.view().yaw-yaw)>.75,originalYaw),'La autorrotación no cambia el rumbo.');
  await click('.st-pano-rotate');
  assert.equal(await b.evaluate('smartTwinViewer.context.panoramaTour.rotationSpeed'),0);
  await click('.st-pano-actions [aria-label="Vista inicial"]');
  const pin=()=>b.call(()=>{
    const node=document.querySelector('.st-pano-pin[data-kind=link]:not([hidden])'),r=node.getBoundingClientRect();
    return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};
  });
  assert(await b.evaluate('document.querySelectorAll(".st-pano-pin[data-kind=link]").length>=2'));
  const point=await pin();
  if(mobile){
    await b.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
    await b.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x-45,y:point.y}]});
    await b.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    assert(await b.evaluate('smartTwinViewer.context.room===4 && smartTwinViewer.context.panoramaTour.ready'),'Arrastrar no debe activar una flecha.');
    await b.until(async()=>Math.abs((await pin()).x-point.x)>10,'No se pudo girar la vista táctil.');
  }
  await pressPoint(b,await pin(),mobile);
  await reached(5);
  await click('.st-atlas-mini');
  const mapReady=expr=>b.until(()=>b.evaluate('(()=>{const loc=smartTwinViewer.context.panoramaTour.ui.location;return '+expr+'})()'),'Mapa · '+expr,11000);
  await mapReady('loc.view?.dialog.open && loc.map.selected.geo && !loc.tracking');
  if(mobile){
    // Override first so even an interactive local run never requests a real fix.
    const fix=(latitude,longitude,accuracy)=>b.send('Emulation.setGeolocationOverride',{latitude,longitude,accuracy});
    await fix(51.37571,6.7381,9);
    await b.send('Browser.grantPermissions',{origin:await b.evaluate('location.origin'),permissions:['geolocation']});
    try{
      await click('.st-atlas-dialog .st-atlas-row .primary');
      await mapReady('loc.map.fix?.accuracy===9 && loc.closest.textContent.includes("Tiger")');
      await fix(44.51603,-92.94652,5);
      await mapReady('loc.map.fix?.accuracy===5 && loc.closest.textContent.includes("Byllesby")');
      assert(await b.evaluate('smartTwinViewer.context.room===5'),'El GPS no debe cambiar la vista sin confirmación.');
      await click('.st-atlas-dialog .st-atlas-row .primary');
      await mapReady('!loc.tracking && !loc.map.fix');
    }finally{
      await b.send('Browser.resetPermissions');
      await b.send('Emulation.clearGeolocationOverride');
    }
  }
  await click('.st-atlas-dialog header>button');
  await mapReady('!loc.view');
  await click('.st-pano-guide');
  await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-card[open] p")'),'No se abrió la audioguía.');
  await click('.st-pano-card header button');
  await click('.st-pano-actions button');
  await reached(4);
  await click('.st-pano-current');
  await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-slide[data-photo]")'),'Faltan las miniaturas de la galería.');
  await b.evaluate('document.querySelector(".st-pano-list button:last-child").scrollIntoView({block:"nearest",inline:"nearest"})');
  await click('.st-pano-list button:last-child');
  await reached(9);
  await click('.st-pano-next');
  await reached(4);
  await click('.st-pano [aria-label="Salir del recorrido"]');
  await reached(0);
  await click('#viewer-menu-toggle');
  await b.evaluate('document.querySelector("#menu-interior").click()');
  const interior=i=>b.until(()=>b.call(index=>{
    const ctx=smartTwinViewer.context,nav=ctx.panoramaTour;
    if(!nav.ready||ctx.room!==0||nav.index!==index)return false;
    const stop=nav.stops[index],p=ctx.camera.getWorldPosition(ctx.camera.position.clone());
    return Math.hypot(p.x-stop.x,p.z-stop.z)<.03 &&
      ctx.collisionWorld.canOccupyCapsule(p,{eyeHeight:1.65,height:1.65,radius:.26});
  },i),'Parada interior incorrecta '+i,9000);
  await interior(0);
  assert(await b.evaluate('!!document.querySelector(".st-pano-pin[data-access=step]:not([hidden])")&&!document.querySelector(".st-pano-pin[data-kind=link] canvas")'),'El recorrido interior debe señalar pasos sin fotografías.');
  await pressPoint(b,await pin(),mobile);await interior(1);
  await click('.st-pano-next');await interior(2);
  if(mobile){
    await click('.st-pano-edge:not([hidden])');
    await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-pin[data-kind=link]:not([hidden])")'),'No giró hacia la salida.');
  }
  await click('.st-pano [aria-label="Salir del recorrido"]');
  await reached(0);
  if(!mobile){
    await click('#viewer-menu-toggle');await click('#menu-panorama');await reached(4);
    await checkHeadsetTour(b);await reached(0);
  }
  assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
}

async function checkMonitor(b) {
  await b.until(()=>b.evaluate('!!document.querySelector(".studio-station-browser:not([inert]) iframe")'),'No se mostró el reproductor del monitor.',12000);
  const monitor=await b.call(async ()=>{
    const ctx=smartTwinViewer.context,w=ctx.workshop,item=w.items.find(i=>i.kind==='browser'&&i.type!=='presentation');
    const entry=w.view.nodes.get(item.id),panel=entry.node.userData.browserPanel;
    const frame=document.querySelector('.studio-station-browser:not([inert]) iframe');
    const screen=frame.closest('.studio-station-browser');
    let blocked=false;
    try {await w.setAddress(item.id,'https://example.test/');} catch(error) {blocked=/desactivada/.test(error.message);}
    const eye=ctx.camera.getWorldPosition(ctx.camera.position.clone());
    if(!panel.geometry.boundingBox)panel.geometry.computeBoundingBox();
    const {min,max}=panel.geometry.boundingBox;
    const corners=[min,max].map(p=>panel.localToWorld(p.clone()).project(ctx.camera));
    return {sceneId:smartTwinViewer.getStats().sceneId,type:item.type,blocked,
      clear:ctx.collisionWorld.canOccupyCapsule(eye,{radius:.25,height:1.65,eyeHeight:1.65}),
      within:corners.every(p=>Math.abs(p.x)<=1 && Math.abs(p.y)<=1 && Math.abs(p.z)<=1),
      src:frame.src,full:frame.clientWidth===screen.clientWidth && frame.clientHeight===screen.clientHeight && frame.clientHeight>0,
      extraControls:!!screen.querySelector('a,button,input'),
      hasAddress:w.canSetAddress(item)||!!entry.address||!!document.querySelector('.studio-monitor-address')};
  });
  assert(monitor.within && monitor.clear,'El monitor debe verse desde un punto despejado. '+JSON.stringify(monitor));
  const {defaultMonitor}=require('../../packages/project-model/shared/demo-workshop-panels.cjs');
  const {webSource}=require('../../packages/tools/collaboration/shared/workshop.cjs');
  const {PUBLIC_DEMO}=require('../../projects/smarttwin/public-scenes.js');
  const url=monitor.sceneId===PUBLIC_DEMO.id ? PUBLIC_DEMO.monitorUrl : defaultMonitor.startUrl;
  assert.equal(monitor.src,webSource(url).embed);
  assert(monitor.full && !monitor.extraControls && monitor.blocked && !monitor.hasAddress && monitor.type==='youtube',JSON.stringify(monitor));
}

async function checkAmbient(b,room,expected) {
  await b.until(()=>b.call((room,expected)=>{
    const audio=smartTwinViewer.context.sceneAudio;
    const background=[...audio.voices.values()].filter(v=>v.id.startsWith('loop:ambient:'));
    const voice=background[0];
    return audio.roomId===room && audio.context?.state==='running' && background.length===1 &&
      !audio.muted && !audio.ambienceMuted && document.querySelector('[data-st-action=ambience]')?.getAttribute('aria-pressed')==='true' &&
      document.getElementById('menu-sound').getAttribute('aria-pressed')==='true' &&
      voice.id==='loop:ambient:'+room && voice.signature===expected && voice.source.loop &&
      voice.source.buffer.duration>0 && voice.gain.gain.value>0 && audio.master.gain.value>0;
  },room,expected),'No se oye el ambiente de '+room+' · '+expected,20000);
}

async function checkSoundControls(b,museum,mobile) {
  await b.send('Input.dispatchKeyEvent',{type:'keyDown',code:'ShiftLeft',key:'Shift'});
  await b.send('Input.dispatchKeyEvent',{type:'keyUp',code:'ShiftLeft',key:'Shift'});
  await clickSceneControl(b,'#viewer-menu-toggle',mobile);
  await b.until(()=>b.evaluate('document.getElementById("viewer-menu").open'),'No se abrió el menú de sonido.',10000);
  const sound = museum ? 'ogg/forest.ogg' : 'procedural:warehouse:loop';
  await checkAmbient(b,'hall',sound);
  await b.call(()=>{
    const control=document.getElementById('scene-volume');
    control.value='42'; control.dispatchEvent(new Event('input',{bubbles:true}));
  });
  assert.equal(await b.evaluate('smartTwinViewer.context.sceneAudio.volume'),.42);
  await b.evaluate('document.getElementById("menu-sound").click()');
  assert(await b.evaluate('smartTwinViewer.context.sceneAudio.muted && smartTwinViewer.context.sceneAudio.voices.size===0'));
  await b.evaluate('document.getElementById("menu-sound").click()');
  await b.evaluate('document.getElementById("viewer-menu-close").click()');
  await checkAmbient(b,'hall',sound);
  const button='[data-st-action=ambience]';
  await clickSceneControl(b,button,mobile);
  await b.until(()=>b.call(selector=>{
    const audio=smartTwinViewer.context.sceneAudio;
    return audio.ambienceMuted && !audio.muted && audio.volume===.42 &&
      document.querySelector(selector).getAttribute('aria-pressed')==='false' &&
      ![...audio.voices.keys()].some(id=>id.startsWith('loop:ambient:'));
  },button),'El icono debe silenciar solamente el ambiente.',6000);
  await clickSceneControl(b,button,mobile);
  await checkAmbient(b,'hall',sound);
  assert.equal(await b.call(s=>document.querySelector(s).getAttribute('aria-pressed'),button),'true');
}

async function checkJarvis(b,museum) {
  const status=await b.call(()=>{
    const c=smartTwinViewer.context;
    const accessible=selector=>{
      const button=document.querySelector(selector),r=button?.getBoundingClientRect();
      return !!r?.width && button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    };
    return {guides:document.querySelectorAll('[data-practice-guide-avatar]:not([hidden])').length,
      tools:['.st-guide-launcher','[data-guide-action=voice]','[data-guide-action=mic]','[data-guide-action=chat]'].every(accessible),
      menu:!document.getElementById('menu-voice').hidden,listening:c.voiceAssistant?.state().listening};
  });
  assert.deepEqual(status,{guides:1,tools:true,menu:true,listening:false});
  const click=selector=>b.call(s=>document.querySelector(s).click(),selector);
  await click('.st-guide-launcher');
  await b.until(()=>b.evaluate('!!smartTwinViewer.context.scene.getObjectByName("Jarvis · Guía 3D")?.visible'),'Jarvis no apareció en 3D.',6000);
  await click('[data-guide-action=chat]');
  const result=await b.call(museum=>{
    const c=smartTwinViewer.context, panel=c.voicePanel, field=panel.questionInput;
    field.value=museum?'¿Cómo uso la pizarra?':'Controles';
    field.form.requestSubmit();
    const result={opened:panel.opened,walking:c.input.walkAllowed(),text:panel.caption.textContent,
      controls:c.voiceAssistant.snapshot().controls};
    c.voiceAssistant.disable();
    return result;
  },museum);
  assert(result.opened && !result.walking);
  if (museum) assert.match(result.text,/Taller.*Pizarra/);
  else {
    assert.equal(result.text,result.controls);
    assert.match(result.text,/freno/i);
  }
  await click('.voice-assistant-close');
  await click('#viewer-menu-toggle');
  await click('#menu-voice');
  assert(await b.evaluate('smartTwinViewer.context.voicePanelOpen && !document.getElementById("viewer-menu").open'));
  await click('.voice-assistant-close');
  assert(await b.evaluate('smartTwinViewer.context.input.walkAllowed()'));
}

async function checkHallTools(b,mobile) {
  const controls = await b.call(()=>{
    const ctx = smartTwinViewer.context, signs = [], active = [];
    const tool=document.querySelector('[data-tour-tool="workshop"]'),rect=tool.getBoundingClientRect();
    ctx.editorRoots.hall.traverse(node=>{
      if(node.userData.editorDefaultBehaviors?.some(item=>item.type==='info')) signs.push(node.name);
      if(node.name.startsWith('Mensaje · ')&&node.visible) active.push(node.name);
    });
    return {visible:tool.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),signs: new Set(signs).size,active,panels:ctx.workshop.items.map(i=>i.kind),spray:!!ctx.desktopController.getObjectByName('spray')};
  });
  assert(controls.visible,'No se ve el acceso al taller.');
  assert.equal(controls.signs,16);
  assert(controls.active.includes('Mensaje · Sala principal') && controls.spray);
  assert.deepEqual(controls.panels,['board','browser']);
  assert(!await b.evaluate('!!document.querySelector(".studio-station-browser iframe")'),'YouTube se cargó antes de llegar al taller.');
  // Visit each section. Checking metadata alone would miss the original
  // regression where the authored signs existed but no cards were rendered.
  const rendered = await b.call(async ()=>{
    const ctx=smartTwinViewer.context,seen=new Set();
    for (const [x,z] of [[-3.6,-5.5],[.55,-2.3],[5.5,-5],[6.7,.2],[6,3.9],[2,5.4],[-3.6,3.6],[-3.5,-.9],[1.35,-4.95]]) {
      ctx.cameraRig.position.set(x,.002,z);
      ctx.cameraRig.updateWorldMatrix(true,true);
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      ctx.editorRoots.hall.traverse(node=>{
        if (!node.name.startsWith('Mensaje · ') || !node.visible || !node.material.map?.image?.width) return;
        seen.add(node.parent.name);
      });
    }
    return [...seen];
  });
  assert.equal(rendered.length,controls.signs,'Monitores visibles '+rendered.join(', '));
  const go = async label=>{
    await b.call(name=>{
      document.querySelector('[data-tour-tool="workshop"]').click();
      Array.from(document.querySelectorAll('.museum-menu button')).find(button=>button.textContent===name).click();
    },label);
    await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    assert(await b.call(()=>{
      const c=smartTwinViewer.context,eye=c.camera.getWorldPosition(c.camera.position.clone());
      return c.collisionWorld.canOccupyCapsule(eye,{radius:.25,height:1.65,eyeHeight:1.65});
    }),label+' sin espacio para el visitante');
  };
  const point = (name,dx=0,dy=0) => b.call((name,dx,dy)=>{
    const ctx=smartTwinViewer.context, camera=ctx.camera;
    let x=.5+dx,y=.5+dy;
    if(name) {
      const obj = [...ctx.workshop.view.nodes.values()].flatMap(e=>e.planes||[]).find(o=>name==='board'?o.userData.workshopBoard:o.userData.workshopAction===name);
      const ndc=obj.localToWorld(camera.position.clone().set(dx,dy,0)).project(camera);
      x=(ndc.x+1)/2;y=(1-ndc.y)/2;
    }
    const rect=ctx.renderer.domElement.getBoundingClientRect();
    return {x:Math.round(rect.left+x*rect.width),y:Math.round(rect.top+y*rect.height)};
  },name,dx,dy);
  const press = async points=>{
    const touch = (type,points)=>b.send('Input.dispatchTouchEvent',{type,touchPoints:points});
    const mouse = (type,point,buttons)=>b.send('Input.dispatchMouseEvent',{type,...point,buttons,button:'left',clickCount:1});
    if(mobile) await touch('touchStart',[points[0]]);
    else await mouse('mousePressed',points[0],1);
    for(const p of points.slice(1)) {
      if(mobile) await touch('touchMove',[p]);
      else await mouse('mouseMoved',p,1);
      await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))');
    }
    if(mobile) await touch('touchEnd',[]);
    else await mouse('mouseReleased',points.at(-1),0);
  };
  const checkCursor=(kind,target='#viewer canvas')=>b.until(()=>b.call((kind,selector)=>{
    const cursor=document.querySelector('.sk-tool-cursor:not([hidden])');
    const canvas=document.querySelector(selector);
    return cursor?.dataset.tool===(kind||smartTwinViewer.context.workshop.brush)&&
      getComputedStyle(canvas).cursor==='none'&&getComputedStyle(document.querySelector('#reticle')).visibility==='hidden';
  },kind,target),'Falta el útil de Sketch en '+target,6000);
  await go('Pizarra');
  const strokes = 'smartTwinViewer.context.workshop.items.filter(i=>i.kind==="stroke"&&i.boardId)';
  await press([await point('board',-.48,.08),await point('board',-.2,-.13),await point('board',.38,.26)]);
  await b.until(()=>b.evaluate(strokes+'.some(s=>s.points.length>=2)'),'Falta el trazo sobre la pizarra.');
  await checkCursor(null);
  await press([await point('undo-stroke')]);
  await b.until(()=>b.evaluate(strokes+'.length===0'),'No se deshizo el trazo.');
  const sketchClick=sel=>b.call(sel=>document.querySelector(sel).click(),sel);
  await sketchClick('.sk-zoom');
  await sketchClick('.sk-sheet-actions [aria-label="Acercar"]');
  const spot=(x,y)=>b.call((x,y)=>{
    const r=document.querySelector('.sk-paper canvas').getBoundingClientRect();
    return {x:Math.round(r.x+x*r.width),y:Math.round(r.y+y*r.height)};
  },x,y);
  await press([await spot(.42,.4),await spot(.6,.6)]);
  await b.until(()=>b.evaluate(strokes+'.some(s=>Math.abs(s.points[0][0]+.192)<.005)'),'Desvío al ampliar la pizarra.');
  await checkCursor(null,'.sk-paper canvas');
  await sketchClick('.sk-sheet-actions [aria-label="Deshacer"]');
  await sketchClick('.sk-sheet-actions [aria-label="Cerrar vista ampliada"]');
  await sketchClick('.sk-launch');
  await sketchClick('.sk-tabs button:nth-child(2)');
  await sketchClick('[data-sketch=spray]');
  await sketchClick('[data-sketch=ellipse]');
  await sketchClick('.sk-head button');
  await press([await point('board',-.28,.18),await point('board',.21,-.17)]);
  await checkCursor('spray');
  const space='smartTwinViewer.context.workshop.items.filter(i=>i.kind==="stroke"&&!i.boardId)';
  await b.until(()=>b.evaluate(space+'.some(s=>s.shape==="ellipse"&&s.brush==="spray"&&s.points.length===33)'),'El aerosol 3D no siguió al puntero delante de la pizarra.');
  await press([await point('undo-stroke')]);
  await b.until(()=>b.evaluate(space+'.length===0 && '+strokes+'.length===0'),'No se deshicieron los dibujos de Sketch.');
  await sketchClick('#viewer-menu-toggle');
  await sketchClick('#menu-measure');
  const measures='smartTwinViewer.context.workshop.captureMeasures()';
  const confirm='.st-meter .meter-confirm',cancel='.st-meter .meter-cancel';
  const measure=async points=>{
    const snapshot=()=>b.evaluate('JSON.stringify([smartTwinViewer.context.workshop.points,'+measures+'])');
    const before=await snapshot();
    await press(points);
    await b.until(()=>b.evaluate('!!smartTwinViewer.context.workshop.meter.choice'),'Falta la vista previa del metro.');
    assert.equal(await snapshot(),before,'El gesto guardó una posición antes de confirmarla.');
    await sketchClick(confirm);
  };
  await press([await point('board',-.43,.14),await point('board',.22,.23)]);
  assert(await b.evaluate('smartTwinViewer.context.workshop.points.length===0 && '+measures+'.length===0'),'Arrastrar creó un tramo sin confirmarlo.');
  await sketchClick(cancel);
  assert(await b.evaluate('!smartTwinViewer.context.workshop.meter.choice'),'Cancelar dejó una posición pendiente.');
  await measure([await point('board',-.5,.05)]);
  await measure([await point('board',.5,.05)]);
  await b.until(()=>b.evaluate(measures+'.some(m=>Math.abs(m.metrics.length-1)<.01)'),'El metro no midió un metro en la pizarra.');
  const undoMeasure=()=>sketchClick('.st-meter .meter-options + .meter-options button:last-child');
  const checkPath=(n,length)=>b.until(()=>b.evaluate(measures+'.length===1 && '+measures+
    '.some(m=>m.points.length==='+n+'&&Math.abs(m.metrics.length-'+length+')<.022)'),'No coincide el recorrido de '+n+' puntos.');
  await measure([await point('board',.5,-.28)]);
  await checkPath(3,1.33);
  await measure([await point('board',.5,.05),await point('board',.22,.05)]);
  await checkPath(3,.72+Math.hypot(.28,.33));
  await undoMeasure();await checkPath(3,1.33);
  await measure([await point('board',0,.05)]);await checkPath(4,1.33);
  await undoMeasure();await checkPath(3,1.33);
  await undoMeasure();await checkPath(2,1);
  await sketchClick('.st-meter .meter-new');
  await sketchClick('.st-meter .meter-options button:nth-child(3)');
  await measure([await point('board',.28,-.04)]);
  await b.until(()=>b.evaluate(measures+'.some(m=>m.dimension&&Math.abs(m.metrics.dimensions[0]-2.4)<.0001&&Math.abs(m.metrics.dimensions[1]-1.4)<.0001)'),'El metro midió la pared detrás de la pizarra.');
  await sketchClick('.st-meter .meter-options + .meter-options button:last-child');
  await b.until(()=>b.evaluate(measures+'.length===1'),'No se deshizo la última cota.');
  await sketchClick('.st-meter .meter-options + .meter-options button:last-child');
  await b.until(()=>b.evaluate(measures+'.length===0'),'No se deshizo la distancia.');
  await sketchClick('.meter-bar [aria-label="Cerrar metro"]');
  await sketchClick('#viewer-menu-toggle');
  await sketchClick('#menu-bench');
  await b.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  await press([await point('tape')]);
  await checkCursor('tape');
  const samples=await b.call(()=>{
    const c=smartTwinViewer.context;
    const bench=[...c.workshop.view.nodes.values()].find(e=>e.bench).bench;
    const eye=bench.root.localToWorld(c.camera.position.clone().set(0,1.65,0));
    if(c.collisionWorld.canOccupyCapsule(eye,{radius:.25,height:1.65,eyeHeight:1.65}))return [];
    return bench.targets.filter(o=>o.userData.workshopSample).map(o=>{
      const p=o.getWorldPosition(eye).project(c.camera);
      return {x:Math.round((1+p.x)*innerWidth/2),y:Math.round((1-p.y)*innerHeight/2)};
    });
  });
  assert.equal(samples.length,2,'Se necesitan dos piezas y una mesa sólida.');
  await sketchClick('.st-meter .meter-options button:nth-child(3)');
  for(const [index,expected] of [[0,'30,15,20'],[1,'16,16,16']]){
    await measure([samples[index]]);
    await b.until(()=>b.evaluate(measures+'.at(-1)?.metrics.dimensions.map(n=>Math.round(n*100)).join()').then(v=>v===expected),'La cota de la muestra no coincide.',6000);
    await sketchClick('.st-meter .meter-options + .meter-options button:last-child');
    await b.until(()=>b.evaluate(measures+'.length===0'),'No se pudo retirar la cota de la mesa.');
  }
  for(let pass=0;pass<3;pass++){
    if(pass){
      await press([await point('tape')]);
      await b.until(()=>b.evaluate('smartTwinViewer.context.workshop.mode==="distance"'),'No se pudo retomar el metro.',6000);
    }
    await press([await point('return-tape')]);
    await b.until(()=>b.evaluate('smartTwinViewer.context.workshop.mode==="select"'),'No se pudo devolver el metro.',6000);
  }
  await go('Monitor web');
  await checkMonitor(b);
  await go('Pintar muro');
  await b.until(()=>b.evaluate('!document.querySelector(".museum-paint").hidden'),'No se activó el aerosol.');
  await b.evaluate('document.querySelector(\'.museum-paint button[aria-label="Coral"]\').click()');
  await sketchClick('.museum-paint .sk-wall');
  const wallSettings=await b.call(()=>{
    const inputs=document.querySelectorAll('.sk-panel .sk-range input');
    for(const [i,value] of [26,90].entries()){
      inputs[i].value=value;
      inputs[i].dispatchEvent(new Event('input'));
    }
    return smartTwinViewer.context.editorGraffitiArea.sketch;
  });
  assert.deepEqual(wallSettings,{size:1.3,opacity:.9},'La paleta no ajustó el aerosol del muro.');
  await sketchClick('.sk-head button');
  const version='smartTwinViewer.context.editorGraffitiArea.wall.material.map.version';
  const before=await b.evaluate(version);
  await press([await point(null,-.09,.05),await point(null,0,-.05),await point(null,.09,.05)]);
  assert(await b.evaluate(version)>before,'No se pintó el muro.');
  assert(await b.call(()=>{
    const canvas=smartTwinViewer.context.editorGraffitiArea.wall.material.map.image;
    const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
    for(let i=0;i<data.length;i+=4) if(data[i]>data[i+1]+30)return true;
    return false;
  }),'Color del aerosol incorrecto.');
  await go('Xilófono');
  await press([await point(null)]);
  assert(await b.evaluate('!!smartTwinViewer.context.desktopController.userData.grabbing'),'No se agarró la baqueta.');
  await b.evaluate('document.getElementById("overview").click()');
  await b.until(()=>b.evaluate('document.querySelector(".museum-paint").hidden && !smartTwinViewer.context.workshopToolActive && !smartTwinViewer.context.desktopController.userData.grabbing'),'Una herramienta siguió activa.');
  return controls;
}

async function checkHall(b, mobile) {
  const audit = await b.call(() => {
    const ctx = smartTwinViewer.context, world = ctx.collisionWorld;
    const eye = ctx.camera.getWorldPosition(ctx.camera.position.clone());
    const options = {radius:.25,height:1.65,eyeHeight:1.65};
    const point = (x,z) => eye.clone().set(x,1.652,z);
    world.beginFrame();
    try {
      const spawn = world.canOccupyCapsule(eye,options);
      const exhibits = world.entries.filter(e=>/^(Portal panorámico |xnote|xylostick)/.test(e.object.name));
      const portals = exhibits.filter(e=>e.object.userData.panoId != null);
      const separated = portals.length===6 && portals.every(({object:a},i)=>portals.slice(i+1).every(({object:b})=>{
        const gap = a.position.distanceTo(b.position) - a.geometry.boundingSphere.radius - b.geometry.boundingSphere.radius;
        return gap > .04; // Combined travel of the two floating portals.
      }));
      const unsafe = exhibits.filter(e=>{
        const centre = e.box.getCenter(eye.clone());
        return ctx.teleport.validDestination(point(centre.x,centre.z),1.65);
      }).map(e=>e.object.name);
      const walk = (x,z,a,d) => world.moveWalkingCapsule(point(x,z),point(a,d),options);
      const west=walk(-3.4,1.95,-8,1.95), aisle=walk(.65,2,.65,-4.8);
      const walls = [west.x,walk(6,-2,10,-2).x,walk(-1.85,-5,-1.85,-9).z,walk(0,4,0,9).z];
      return {spawn,separated,exhibits:exhibits.length,unsafe,walls,westHeight:west.y,aisle:aisle.z,
        instrument:walk(.2,-2.58,3,-2.58).x,orbs:walk(-.51,1,-.51,-2).z,
        outside:ctx.teleport.validDestination(point(-4.8,-5.05),1.65),
        blocked:world.rayBlocked(point(2.11,1.2),point(2.11,-.25).setY(.04)),
        gap:world.rayBlocked(point(2.11,1.2),point(2.11,-1).setY(.04))};
    } finally {world.endFrame();}
  });
  assert(audit.spawn && audit.separated && !audit.outside && audit.blocked && !audit.gap,JSON.stringify(audit));
  assert.equal(audit.exhibits,23);assert.deepEqual(audit.unsafe,[]);
  const [west,east,back,front] = audit.walls;
  assert(west < -5 && west > -5.5 && east > 7.5 && east < 8.1 && back < -6.6 && back > -7.1 && front > 6.2 && front < 6.55);
  assert(Math.abs(audit.westHeight-1.652)<.005 && Math.abs(audit.aisle+4.8)<.01);
  assert(audit.instrument>1.1 && audit.instrument<1.45 && audit.orbs>-.7 && audit.orbs<-.45);
  // Exercise real keyboard/touch dispatch against the single portal stand.
  const pad = await b.call(()=>{
    const c=smartTwinViewer.context, r=c.input.movePad.getBoundingClientRect();
    c.cameraRig.position.set(2.107,.002,1.55);c.camera.rotation.set(0,0,0);
    c.cameraRig.updateWorldMatrix(true,true);
    return {x:r.left+r.width/2,y:r.top+r.height/2};
  });
  const touch = (type,points) => b.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  const key = type => b.send('Input.dispatchKeyEvent',{type,key:'w',code:'KeyW',windowsVirtualKeyCode:87});
  try {
    if(mobile){
      assert(pad.x>0&&pad.y>0);
      await touch('touchStart',[pad]);await touch('touchMove',[{x:pad.x,y:pad.y-72}]);
    } else await key('keyDown');
    await b.until(()=>b.evaluate('smartTwinViewer.context.cameraRig.position.z < .71'),'No llegó al pedestal.',12000);
    await b.evaluate('new Promise(resolve=>setTimeout(resolve,400))');
    const z=await b.evaluate('smartTwinViewer.context.cameraRig.position.z');
    assert(z>.65 && z<.71,'The visitor crossed the panorama pedestal at z='+z);
  } catch (error) {
    console.error(await b.call(()=>{
      const ctx=smartTwinViewer.context;
      return {position:ctx.cameraRig.position.toArray(),allowed:ctx.input.walkAllowed(),keys:[...ctx.input.keys],
        axes:ctx.input.axes,focus:document.activeElement?.id,dialog:ctx.publicDialogOpen,
        pointer:!!document.pointerLockElement,frame:smartTwinViewer.getStats().frameError};
    }));
    throw error;
  } finally {
    if(mobile)await touch('touchEnd',[]);else await key('keyUp');
    await b.evaluate('document.getElementById("overview").click()');
  }
  return audit;
}

// Compare verified builds on the same HTTPS server settings. Sample both the
// first usable view and the end of refinement, including requests from workers.
async function measureTour(b,fixture,slug) {
  await b.send('Page.navigate',{url:'about:blank'});
  await b.until(()=>b.evaluate('location.href==="about:blank"'),'No se reinició la visita.');
  const start=fixture.requests.length;
  await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/?recorrido='+slug+'#demostracion'});
  await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'No se inició el visor.');
  const metrics=await b.call(async()=>{
    const result={};
    while(performance.now()<60000){
      await new Promise(requestAnimationFrame);
      const e=window.smartTwinViewer?.context?.sceneAudio?.cloudTour?.engine;
      if(!e)continue;
      result.openMs??=Math.round(performance.now());
      if(e.meta)result.metaMs??=Math.round(performance.now());
      if(e.drawn)result.pointsMs??=Math.round(performance.now());
      const image=e.surface?.ready||e.gaussians?.mesh.visible&&Number(e.stage.dataset.gaussians)>1000;
      if(!e.drawn||!image||e.stage.dataset.exhibits!=='4'||document.querySelector('.scan-flight').disabled)continue;
      return {...result,readyMs:Math.round(performance.now()),mode:e.stage.dataset.appearance,
        hallCanvases:document.querySelectorAll('#viewer canvas').length,
        surface:performance.getEntriesByType('resource').filter(r=>/\/clouds\/[^/]+\.glb/.test(r.name))
          .map(r=>({start:Math.round(r.startTime),end:Math.round(r.responseEnd)}))};
    }
    throw Error('Tiempo agotado al abrir el modelo. '+JSON.stringify(result));
  });
  const requests=fixture.requests.slice(start);
  metrics.requests=requests.length;
  metrics.requestedBytes=requests.reduce((n,r)=>n+(r.bytes||0),0);
  metrics.hallRequests=requests.filter(r=>r.path.includes('/turismo/assets/')&&!r.path.includes('/clouds/')&&!r.path.endsWith('.ogg')).length;
  metrics.final=await b.call(async()=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
    while(performance.now()<90000){
      await new Promise(requestAnimationFrame);
      if(!e.pending&&!e.replan&&e.renderer.getPixelRatio()===e.baseRatio&&
         (e.settings.background!=='park'||e.stage.dataset.environment==='park'))
        return {ms:Math.round(performance.now()),drawn:e.drawn,size:[e.canvas.width,e.canvas.height],camera:e.camera.position.toArray()};
    }
    throw Error('No se completó el refinamiento.');
  });
  return metrics;
}

async function checkVisitorControls(b){
  const click=selector=>clickSceneControl(b,selector,true);
  const touch=(type,touchPoints=[])=>b.send('Input.dispatchTouchEvent',{type,touchPoints});
  const pose=()=>b.call(async()=>{
    const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
    for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
    return {p:e.camera.position.clone().multiplyScalar(e.contacts.scale).toArray(),
      q:e.camera.quaternion.toArray(),stick:!!e.stick,press:!!e.pointer,travel:!!e.motion,
      preview:!document.querySelector('.scan-destination').hidden};
  });
  for(const [width,height] of [[320,568],[844,390],[390,844]]){
    await b.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});
    await pose();
    const failures=await b.call(()=>{
      const bad=[];
      for(const selector of ['.scan-walk-mode','.scan-flight','.scan-close','.scan-more','.scan-stops',
        '.scan-info','.scan-audio','.scan-stick','.scan-floor-area','.st-scan footer .primary','.scan-open-photos']){
        const el=document.querySelector(selector),r=el.getBoundingClientRect();
        if(r.width<43||r.height<43||r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight||
          !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))bad.push(selector);
      }
      return bad;
    });
    assert.deepEqual(failures,[],'Controles pequeños o tapados a '+width+' px '+failures);
    await click('.scan-more');
    assert(await b.evaluate('document.querySelector(".scan-choices").offsetWidth>0'));
    await click('.scan-more');
    await click('.scan-stops');
    assert(await b.evaluate('!!document.querySelector(".st-scan nav button[aria-current=true]").offsetWidth'));
    await click('.scan-stops');
    assert(await b.evaluate('document.querySelector(".st-scan nav").hidden&&!document.querySelector(".scan-floor canvas").offsetWidth'));
  }
  const start=await pose();
  const [pad,look]=await b.call(()=>{
    const r=document.querySelector('.scan-stick').getBoundingClientRect();
    return [{id:1,x:Math.round(r.x+r.width*.7),y:Math.round(r.y+r.height*.65)},
      {id:2,x:Math.round(innerWidth*.71),y:Math.round(innerHeight*.63)}];
  });
  await touch('touchStart',[pad]);
  const rest=await pose();
  assert.deepEqual(rest.p,start.p,'El apoyo inicial del pulgar inició la marcha.');
  assert(!rest.stick);
  await touch('touchStart',[pad,look]);
  const rotate={...look,x:look.x-58};
  await touch('touchMove',[pad,rotate]);
  const turned=await pose();
  assert.deepEqual(turned.p,start.p,'El giro táctil movió la cámara.');
  assert.notDeepEqual(turned.q,start.q);
  await touch('touchMove',[{...pad,y:pad.y-34},{...rotate,x:rotate.x-32}]);
  const moving=await pose();
  assert(moving.press&&moving.stick&&!moving.travel&&!moving.preview);
  assert.notDeepEqual(moving.p,start.p,'No se puede avanzar y mirar con dos pulgares.');
  assert.notDeepEqual(moving.q,turned.q);
  await touch('touchCancel');
  const cancelled=await pose();
  assert(!cancelled.press&&!cancelled.stick&&!cancelled.travel&&!cancelled.preview);
  assert.deepEqual((await pose()).p,cancelled.p);
  await click('.scan-tools button:first-child');
  await b.until(()=>b.evaluate('!smartTwinViewer.context.sceneAudio.cloudTour.engine.motion'),'No volvió al inicio tras girar.');
}

async function toggleNavigationLog(b,mobile=true){
  const click=selector=>clickSceneControl(b,selector,mobile);
  await click('.scan-more');await click('.scan-settings');
  if(!await b.evaluate('document.querySelector(".scan-diagnostics").open'))await click('.scan-diagnostics summary');
  await b.call(()=>document.querySelector('.scan-diagnostics button').scrollIntoView({block:'nearest'}));
  await click('.scan-diagnostics button');
  await click('.scan-panel>header button');
}

// Optional sustained run on the same emulated phone. Exercise all stops,
// the panorama modal, and the return trip with real input and rendering.
async function checkSustainedWalk(b){
  const click=selector=>clickSceneControl(b,selector,true);
  const idle=()=>b.until(()=>b.evaluate('!smartTwinViewer.context.sceneAudio.cloudTour.engine.motion'),'Tramo sin terminar.',25000);
  const started=Date.now(),duration=600000;
  let laps=0;
  do{
    assert(Date.now()-started<duration+150000,'El reloj de la visita no avanza.');
    const count=await b.evaluate('document.querySelectorAll(".st-scan nav button").length');
    for(let i=1;i<count;i++){
      await click('[aria-label="Parada siguiente"]');await idle();
      assert.equal(await b.evaluate('document.querySelector(".st-scan nav button[aria-current=true] b").textContent*1'),i+1);
    }
    await click('.scan-open-photos');
    await b.until(()=>b.evaluate('!!document.querySelector(".st-pano-card[open]")'),'Falta el panorama.');
    await click('.st-pano-card[open] header button');
    await click('.scan-tools button:first-child');await idle();
    assert(await b.evaluate('document.querySelector(".st-scan nav button:first-child").getAttribute("aria-current")==="true"'));
    assert.equal(await b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.renderer.getContext().getError()'),0);
    laps++;
  }while(await b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.recording.report()[0].elapsedMs')<duration);
  return laps;
}

async function checkTourLifecycle(b,fixture){
  // Close from a live view and verify disposal before the hall is allocated.
  const keep=()=>b.call(()=>{
    const audio=smartTwinViewer.context.sceneAudio,engine=audio.cloudTour.engine;
    window.checkReleased=()=>audio.disposed&&!audio.cloudTour&&!audio.voices.size&&!audio.loading.size&&
      engine.closed&&!engine.canvas.isConnected&&!engine.tiles.size&&(!engine.surface||!engine.surface.maps);
  });
  await keep();
  await clickSceneControl(b,'.scan-close',false);
  await b.until(()=>b.evaluate('window.smartTwinViewer?.getStats().frameCount>2'),'No se recuperó la sala.',45000);
  assert(await b.evaluate('checkReleased() && !location.search.includes("recorrido=") && smartTwinViewer.getStats().roomId==="hall" && document.querySelectorAll("#viewer canvas").length===1 && !document.querySelector(".st-scan")'));

  await b.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await b.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
  const mobile=await measureTour(b,fixture,'apartamento');
  assert.equal(mobile.hallCanvases,0);
  await b.until(()=>b.evaluate('document.querySelector(".scan-stage").dataset.layer==="photo"'),'No se cargó la fotografía interior.');
  await checkVisitorControls(b);
  await toggleNavigationLog(b);
  await checkTransfer(b,true,false);
  if(process.argv.includes('--endurance'))mobile.laps=await checkSustainedWalk(b);
  await clickSceneControl(b,'.scan-flight',true);
  await checkTransfer(b,true,true);
  mobile.navigation=await b.evaluate('smartTwinViewer.context.sceneAudio.cloudTour.engine.recording.report()');
  assert(mobile.navigation[0].intervals>0&&mobile.navigation[0].p95Ms>0);
  assert.equal(mobile.navigation[0].budgetMs,33.3);
  assert(Object.values(mobile.navigation[0].renders).some(n=>n>0));
  await toggleNavigationLog(b);
  assert(await b.evaluate('!document.querySelector(".scan-diagnostics button:last-child").hidden&&!smartTwinViewer.context.sceneAudio.cloudTour.engine.recording'));
  console.log('navegación',mobile.laps||0,mobile.navigation);
  await b.until(()=>b.evaluate('smartTwinViewer.context.sceneAudio.activated'),'No se activó el mezclador.');
  await clickSceneControl(b,'.scan-info + button',true);
  await b.until(()=>b.evaluate('smartTwinViewer.context.sceneAudio.ambienceMuted'),'No se silenció el recorrido.');
  await keep();
  await b.evaluate('location.hash="inicio"');
  await b.until(()=>b.evaluate('!window.smartTwinViewer&&checkReleased()&&!document.querySelector(".st-scan")&&!document.getElementById("welcome").hidden'),'La visita no se liberó al salir.');
  assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),0);

  // Abort in the same task that opens the dialog, before the first point tile.
  await b.send('Page.addScriptToEvaluateOnNewDocument',{source:'const observer=new MutationObserver(()=>{if(document.querySelector(".st-scan[open]")){observer.disconnect();location.hash="inicio";}});observer.observe(document,{subtree:true,childList:true});'});
  await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/?recorrido=edificio#demostracion'});
  await b.until(()=>b.evaluate('location.hash==="#inicio"&&!!window.smartTwinGallery&&!window.smartTwinViewer&&!document.querySelector(".st-scan")&&!location.search.includes("recorrido=")'),'Se inició la sala tras cancelar el enlace.',18000);
  assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),0);
  return mobile;
}

async function runTours() {
  const {directory,manifest}=verifyPublic();
  const output=path.resolve(__dirname,'../../data/qa-studio');
  fs.mkdirSync(output,{recursive:true});
  const report={bundle:manifest.bundleSha256,exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],visits:[]};
  const baseline=process.argv.find(a=>a.startsWith('--baseline='))?.slice(11);
  const builds=[{name:'current',directory}];
  if(baseline){
    const prior=verifyPublic({root:path.resolve(baseline)});
    report.baseline=prior.manifest.bundleSha256;
    builds.unshift({name:'baseline',directory:prior.directory});
  }
  const repeats=baseline?5:1;
  try{
    for(const build of builds)build.fixture=await staticServer(build.directory,{ranges:true});
    const options={certificate:require('./test-tls.cjs')(),chromeArgs:['--mute-audio'],renderBackend:process.platform==='win32'?'d3d11':'swiftshader'};
    await withBrowser(options,report,async b=>{
      await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
      await b.send('Network.setCacheDisabled',{cacheDisabled:true});
      await b.send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
      for(let round=1;round<=repeats;round++){
        for(const slug of ['edificio','apartamento','atelier']){
          for(const {name,fixture} of round%2?builds:[...builds].reverse()){
            const entry={name,slug,round};
            report.visits.push(entry);
            Object.assign(entry,await measureTour(b,fixture,slug));
            if(round===1){
              await b.call(()=>{
                const sim=smartTwinViewer.context.sceneAudio.cloudTour.engine.simulation;
                if(sim.playing)sim.toggle();
                sim.seek(0);
              });
              await b.screenshot('tour-'+name+'-'+slug);
            }
            // Time only the actual desktop transfer after the cold load.
            const log=await b.evaluate('!!document.querySelector(".scan-diagnostics")');
            if(log)await toggleNavigationLog(b,false);
            entry.trip=await b.call(async()=>{
              const e=smartTwinViewer.context.sceneAudio.cloudTour.engine;
              const start=e.camera.position.clone(),time=performance.now();
              document.querySelector('.scan-stops')?.click();
              document.querySelector('.st-scan nav button:nth-child(2)').click();
              let firstMoveMs=null,minWidth=e.canvas.width;
              while(e.motion&&performance.now()-time<16000){
                await new Promise(requestAnimationFrame);
                minWidth=Math.min(minWidth,e.canvas.width);
                if(firstMoveMs===null&&!start.equals(e.camera.position))firstMoveMs=Math.round(performance.now()-time);
              }
              const ms=Math.round(performance.now()-time),navigation=e.recording?.report();
              while(e.renderer.getPixelRatio()!==e.baseRatio&&performance.now()-time-ms<2000)await new Promise(requestAnimationFrame);
              return {firstMoveMs,ms,finished:!e.motion&&!start.equals(e.camera.position),minWidth,finalWidth:e.canvas.width,
                navigation,gl:e.renderer.getContext().getError()};
            });
            if(round===1)await b.screenshot('tour-'+name+'-'+slug+'-second');
            console.log(name,slug,round,entry.readyMs,entry.final.ms,entry.requestedBytes,entry.hallRequests);
            assert(entry.trip.finished&&entry.trip.gl===0,'No terminó el primer trayecto.');
            if(name==='current'){
              assert.equal(entry.trip.finalWidth,entry.final.size[0],'La cámara quieta debe recuperar su resolución.');
              assert.equal(entry.hallCanvases,0);
              assert.equal(entry.hallRequests,0);
            }
          }
        }
      }
      if(!baseline)report.mobile=await checkTourLifecycle(b,builds[0].fixture);
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);
    for(const {fixture} of builds)assert.deepEqual(fixture.requests.filter(r=>r.status>=400),[]);
  }finally{
    await Promise.all(builds.map(build=>build.fixture?.close()));
    fs.writeFileSync(path.join(output,(baseline?'tour-compare-':'tour-loading-')+report.bundle.slice(0,12)+'.json'),JSON.stringify(report,null,2));
  }
}

// Serve verified trees on a single temporary origin. A rollback across
// different ports would silently use two separate IndexedDB databases.
async function checkRollback(previousRoot){
  const current=verifyPublic(),previous=verifyPublic({root:path.resolve(previousRoot)});
  const unavailableDepth=process.argv.includes('--no-depth-model');
  const fixture=await staticServer(current.directory,{previous:previous.directory,unavailableDepth});
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],visits:[]};
  const options={certificate:require('./test-tls.cjs')(),chromeArgs:['--mute-audio'],renderBackend:process.platform==='win32'?'d3d11':'swiftshader'};
  try{
    await withBrowser(options,report,async b=>{
      await b.send('Network.setCacheDisabled',{cacheDisabled:false});
      await b.send('Emulation.setDeviceMetricsOverride',{width:360,height:800,deviceScaleFactor:1,mobile:true});
      await b.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:5});
      for(const build of [current,previous,current]){
        await b.send('Page.navigate',{url:'about:blank'});
        await b.until(()=>b.evaluate('location.href==="about:blank"'),'No se cerró la visita anterior.');
        fixture.usePrevious(build===previous);
        const start=fixture.requests.length;
        await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/'});
        await b.until(()=>b.evaluate('!!window.smartTwinGallery&&!document.getElementById("welcome").hidden'),'Falta el inicio anónimo.');
        const bundle=build.manifest.bundleSha256;
        assert(await b.call(tag=>Array.from(document.scripts).some(s=>s.src.endsWith('viewer.js?v='+tag)),bundle.slice(0,16)));
        if(!report.visits.length){
          const scan=await verifyScanner(b,fixture);
          report.preview=scan.text;
          report.depthFailures=scan.requests.filter(r=>r.simulatedDepthFailure&&r.status===503).length;
          if(unavailableDepth)assert(report.depthFailures>0,'El navegador omitió la IA. Repite en un equipo compatible para probar su caída.');
        }
        await b.call(()=>document.querySelector('#explore-scanner').click());
        await b.until(()=>b.evaluate('document.querySelectorAll(".scan-track button").length===1'),'No se recuperó la última ruta sintética.',18000);
        const state=await b.call(()=>({
          routes:document.querySelector('[name=scan-route]').options.length,
          cameraOff:document.querySelector('.st-scanner video').srcObject===null
        }));
        assert(state.routes>=3&&state.cameraOff);
        if(report.visits.length)assert.equal(state.routes,report.visits[0].routes);
        await b.call(()=>document.querySelector('[name=scan-close]').click());
        await b.until(()=>b.evaluate('location.hash==="#inicio"&&!document.querySelector(".st-scanner")'),'El escáner no se liberó.');
        const fromCache=!fixture.requests.slice(start).some(r=>r.path.endsWith('/viewer.js'));
        report.visits.push({bundle,...state,fromCache});
      }
      assert(report.visits[2].fromCache,'No se reutilizó el visor con versión en caché.');
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.failedRequests,[]);
    assert(fixture.requests.every(row=>row.method==='GET'&&(row.status<400||
      unavailableDepth&&row.simulatedDepthFailure&&row.status===503)));
    console.log('Reversión local',report.visits,report.preview,'Fallos de IA simulados',report.depthFailures);
  }finally{
    await fixture.close();
    const output=path.resolve(__dirname,'../../data/qa-studio');
    fs.mkdirSync(output,{recursive:true});
    fs.writeFileSync(path.join(output,'tour-rollback-'+current.manifest.bundleSha256.slice(0,12)+(unavailableDepth?'-sin-ia':'')+'.json'),JSON.stringify(report,null,2));
  }
}

async function run() {
  const rollback=process.argv.find(a=>a.startsWith('--rollback='))?.slice(11);
  if(rollback)return checkRollback(rollback);
  if(process.argv.includes('--tours'))return runTours();
  const {directory,manifest} = verifyPublic();
  const fixture = await staticServer(directory);
  fixture.certificate = require('./test-tls.cjs')();
  fixture.chromeArgs=['--mute-audio'];
  fixture.renderBackend = process.platform === 'win32' ? 'd3d11' : 'swiftshader';
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],bundle:manifest.bundleSha256,visits:[]};
  const output=path.resolve(__dirname,'../../data/qa-studio');
  fs.mkdirSync(path.join(output,'workspace-production'),{recursive:true});
  try {
    await withBrowser(fixture,report,async b=>{
      await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
      await b.send('Network.setCacheDisabled',{cacheDisabled:true});
      await b.send('Network.setBlockedURLs',{urls:['https://code.cdn.mozilla.net/*','https://fonts.googleapis.com/*','https://fonts.gstatic.com/*']});
      for (const [screen,mobile] of [['inicio',false],['demostracion',false],['demostracion',true],['demostracion/vr-robot-dispatch',false],['demostracion/vr-robot-dispatch',true]]) {
        await b.send('Page.navigate',{url:'about:blank'});
        await b.until(()=>b.evaluate('location.href==="about:blank"'),'No se restableció el navegador.');
        await b.send('Emulation.setDeviceMetricsOverride',{width:mobile?390:1440,height:mobile?844:900,deviceScaleFactor:mobile?2:1,mobile});
        await b.send('Emulation.setTouchEmulationEnabled',{enabled:mobile,maxTouchPoints:mobile?5:1});
        await b.send('Page.navigate',{url:fixture.origin+'/webxr-simulator/#'+screen});
        const ready=screen==='inicio' ? 'window.smartTwinGallery?.getStats().screen==="welcome" && document.readyState==="complete"' : 'window.smartTwinViewer?.getStats().primaryRenders>=12';
        await b.until(()=>b.evaluate(ready),'No se completó la visita a '+screen);
        await b.evaluate('new Promise(done=>setTimeout(done,1000))');
        const result=await b.call(()=>{
          const items=[...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')].filter(row=>row.name.startsWith(location.origin+'/')).map(row=>({
            name:new URL(row.name).pathname.replace(/^\/webxr-simulator\//,''),bytes:row.decodedBodySize,start:Math.round(row.startTime),end:Math.round(row.responseEnd)
          }));
          const v=window.smartTwinViewer, stats=v?.getStats();
          return {items,bytes:items.reduce((total,item)=>total+item.bytes,0),requests:items.length,panels:v?.context.workshop?.projectSurfaces.size,
            sceneId:stats?.sceneId,width:innerWidth,draws:stats?.render?.calls,triangles:stats?.render?.triangles,frameError:stats?.frameError,gl:v?.context.renderer.getContext().getError()};
        });
        const {items,...metrics}=result;
        report.visits.push({screen,mobile,...result});
        console.log(screen,mobile?'mobile':'desktop',JSON.stringify(metrics));
        assert.equal(items.filter(item=>item.name.endsWith('.css')).length,3);
        if(screen==='inicio') {
          assert(!items.some(item=>/demo-(?:scene|shared)\.js|museum-scene\.js|(?:original-hall|vr-robot-dispatch)\.json/.test(item.name)));
          assert(items.some(item=>item.name==='cover.jpg'));
          assert.deepEqual(await b.call(()=>Array.from(document.querySelectorAll('#welcome .tour-picks a'),a=>a.dataset.tour)),['edificio','apartamento','atelier']);
          assert(!items.some(item=>item.name.includes('/clouds/tours/')&&!item.name.endsWith('.webp')),'El inicio anticipó una descarga multimedia.');
        }
        else {
          const museum=screen==='demostracion';
          assert.equal(result.sceneId,museum?'original-hall':'vr-robot-dispatch');
          if (!museum) assert.equal(result.panels,4);
          assert.equal(result.frameError,null);assert.equal(result.gl,0);
          assert(items.some(item=>item.name==='demo-shared.js'));
          assert(!items.some(item=>item.name===(museum?'demo-scene.js':'museum-scene.js')));
          assert.equal(await b.evaluate('document.querySelectorAll("#viewer canvas").length'),1);
          assert(!items.some(item=>item.name==='cover.jpg'));
          assert.deepEqual(items.filter(item=>item.name.startsWith('projects/smarttwin/scenes/')).map(item=>item.name),['projects/smarttwin/scenes/'+result.sceneId+'.json']);
          await checkSoundControls(b,museum,mobile);
          await checkJarvis(b,museum);
          if (museum) {
            report.visits.at(-1).tools = await checkHallTools(b,mobile);
            report.visits.at(-1).collisions = await checkHall(b,mobile);
          }
          report.visits.at(-1).shortcuts = await checkPublicControls(b,museum,mobile);
          if (museum) {
            report.visits.at(-1).cloudPoints=await checkCloudTour(b,mobile);
            await checkApartment(b,mobile);
            await checkAtelier(b,mobile);
            await checkPhotoWalk(b,mobile);
            await checkPanoramaTour(b,mobile);
          }
          if (museum && !mobile) {
            for (const [index,room] of [[1,'sound'],[2,'photogrammetry'],[3,'vertigo'],[4,'panoramastereo'],[5,'panorama1'],[6,'panorama2'],[7,'panorama3'],[8,'panorama4'],[9,'panorama5']]) {
              if (room==='photogrammetry') {
                await clickSceneControl(b,'[data-st-action=ambience]',false);
                await b.until(()=>b.evaluate('smartTwinViewer.context.sceneAudio.ambienceMuted'),'No se silenció la sala antes de ir al Ángel.');
              }
              await b.call(id=>{smartTwinViewer.context.goto=id;},index);
              await b.until(()=>b.call(id=>smartTwinViewer.getStats().roomId===id,room),'No se abrió '+room,45000);
              assert(await b.call(()=>{
                const c=smartTwinViewer.context, w=c.collisionWorld, eye=c.camera.getWorldPosition(c.camera.position.clone());
                const workshop=c.workshop;
                return !workshop.blocked && workshop.view.group.visible && workshop.studio.editor.roomId===c.roomId &&
                  workshop.studio.editor.root===c.editorRoots[c.roomId] && !workshop.items.some(item=>item.kind==='browser') &&
                  w.roomId===c.roomId &&
                  w.root===c.editorRoots[c.roomId] && w.canOccupyCapsule(eye,{eyeHeight:1.65,height:1.65,radius:.25});
              }),'Invalid room collision mesh or blocked arrival in '+room);
              const sound=['forest','birds','chopin','wind','forest','birds','birds','forest','wind','birds'][index];
              await checkAmbient(b,room,'ogg/'+sound+'.ogg');
              assert(await b.call(room=>{
                const c=smartTwinViewer.context, snapshot=c.voiceAssistant.snapshot();
                return snapshot.roomId===room && snapshot.guidance.text &&
                  (room!=='photogrammetry'||snapshot.content.includes('Ángel')) &&
                  !c.voiceAssistant.state().transcript && !c.voicePanel.questionInput.value &&
                  document.querySelectorAll('[data-practice-guide-avatar]').length===1;
              },room),'Jarvis no actualizó su guía al entrar en '+room);
              assert(await b.call(async room=>{
                const c=smartTwinViewer.context,w=c.workshop;
                const start=selector=>{
                  document.querySelector('[data-tour-tool="workshop"]').click();
                  const button=document.querySelector(selector);
                  if(!button?.getClientRects().length || button.disabled) return false;
                  button.click();
                  return c.roomId===room && !c.publicDialogOpen;
                };
                if(!start('#menu-sketch-3d') || w.mode!=='pen3d' ||
                   w.items.some(i=>i.label==='Solo en sonido'))return false;
                if(!start('[data-station=board]') || w.mode!=='draw' || !w.canDrawBoard(w.selectedId))return false;
                if(room==='sound'){
                  await w.send('create',{item:{kind:'stroke',boardId:w.selectedId,shape:'note',label:'Solo en sonido',points:[[0,0,0]]}});
                  document.getElementById('viewer-menu-toggle').click();
                  document.querySelector('#workshop-preferences [name=sketch]').click();
                  if(!document.getElementById('menu-sketch-3d').hidden || w.mode!=='select')return false;
                  document.getElementById('viewer-menu-close').click();
                }
                return start('#menu-measure') && w.mode==='distance' && !w.meter.choice && w.contextKey.endsWith(':'+room);
              },room),'El taller cambió de nivel o mezcló contenido en '+room);
              if (room==='photogrammetry') await b.evaluate('document.getElementById("menu-sound").click()');
              await b.evaluate('document.querySelector("[data-tour-tool=overview]").click()');
              await b.until(()=>b.evaluate('smartTwinViewer.getStats().roomId==="hall"'),'No se pudo volver al museo.');
              await b.until(()=>b.call(()=>{
                const c=smartTwinViewer.context;
                let welcome=0;
                c.editorRoots.hall.traverse(o=>{if(o.name==='Mensaje · Sala principal' && o.visible)welcome++;});
                return welcome === 1 && !c.workshop.blocked && c.workshop.projectSurfaces.size === 2 &&
                  c.workshop.sketchEnabled && c.workshop.mode==='select' && !c.workshop.items.some(i=>i.label==='Solo en sonido');
              }),'Missing or duplicated hall panels after returning from '+room,6000);
              if (room==='photogrammetry') await checkAmbient(b,'hall','ogg/forest.ogg');
              assert.equal(await b.evaluate('smartTwinViewer.getStats().frameErrors'),0);
            }
            await b.evaluate('smartTwinViewer.context.goto=1');
            await b.until(()=>b.evaluate('smartTwinViewer.getStats().roomId==="sound"'),'No se volvió a sonido.');
            assert(await b.call(async()=>{
              const w=smartTwinViewer.context.workshop;
              if(w.sketchEnabled || !w.meterEnabled)return false;
              document.getElementById('viewer-menu-toggle').click();
              document.querySelector('#workshop-preferences [name=sketch]').click();
              document.getElementById('viewer-menu-close').click();
              const notes=w.items.filter(i=>i.label==='Solo en sonido');
              if(notes.length!==1)return false;
              await w.send('delete',{id:notes[0].id});
              return w.sketchEnabled;
            }),'La preferencia o la nota no sobrevivieron al cambio de sala.');
            await b.evaluate('smartTwinViewer.context.goto=0');
            await b.until(()=>b.evaluate('smartTwinViewer.getStats().roomId==="hall"'),'No se volvió a la Sala principal.');
          }
          assert(await b.call(async()=>{
            const viewer=smartTwinViewer,audio=viewer.context.sceneAudio;
            // Leave muted. The following visit uses this same browser profile.
            if (!audio.ambienceMuted) audio.toggleAmbience();
            await viewer.dispose();
            return audio.disposed && audio.voices.size===0 && audio.loading.size===0 &&
              !viewer.context.voiceAssistant && !viewer.context.voicePanel &&
              !document.querySelector('[data-practice-guide-avatar],[data-voice-assistant-panel],[data-voice-assistant-toggle]');
          }),'El audio o Jarvis siguieron activos al salir.');
        }
      }
    });
    assert.deepEqual(report.exceptions,[]);assert.deepEqual(report.consoleErrors,[]);
    assert.deepEqual(fixture.requests.filter(item=>item.status>=400),[]);
  } finally {
    await fixture.close();
    fs.writeFileSync(path.join(output,'web-loading-'+manifest.bundleSha256.slice(0,12)+'.json'),JSON.stringify(report,null,2));
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
