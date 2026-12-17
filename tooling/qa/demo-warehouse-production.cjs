'use strict';
const assert = require('node:assert/strict');
const {randomBytes} = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {startFixture, withBrowser, completeAvatarOnboarding, request} = require('./workspace-production.cjs');
const inspectPackingGuidance = require('./packing-guide-probe.cjs');

const SCENE = '/play?scene=vr-robot-dispatch';
const dock = '[data-warehouse-action="tablet"]';
const tablet = '.st-warehouse-tablet:not([hidden])';
const output = path.resolve(__dirname, '../../data/qa-studio/workspace-production');

// The only 3D transform changed by this test is the inspection camera.
function architecture() {
  const ctx = window.smartTwinViewer?.context || window.context;
  const doc = window.smartTwinViewer?.document || ctx.editor.document;
  const root = doc.getRoot('hall');
  const panes = [], maps = {};
  root.traverseVisible(node => {
    if (!node.isMesh) return;
    const names = [];
    for (let owner = node; owner && owner !== root; owner = owner.parent) names.push(owner.name);
    const name = names.join(' / ');
    for (const material of [].concat(node.material || [])) {
      const urls = ['map','normalMap','roughnessMap','metalnessMap'].map(key => {
        const img = material[key]?.image;
        return img?.width > 0 ? (img.currentSrc || img.src || material[key].name || '') : '';
      });
      for (const group of ['FloorTile01','Wall01']) {
        if (urls.every(url => url.includes(group))) {
          maps[group] = {name, urls:urls.map(url => url.split('/').pop()), edge:material.map.image.width,
            sharedSRM:material.roughnessMap===material.metalnessMap};
        }
      }
      if (/ventana|vidrio|acristal|cristal|clerestor|window/i.test(name) &&
          material.visible !== false && material.transparent && material.opacity > 0 && material.opacity < .94) {
        panes.push({name, center:node.getWorldPosition(ctx.camera.position.clone()).toArray()});
      }
    }
  });
  return {panes, maps};
}

async function click(browser, selector) {
  const point = await browser.call(selector => {
    const el = document.querySelector(selector);
    if (!el || el.disabled) throw Error('Control no disponible: '+selector);
    el.scrollIntoView({block:'center'});
    const rect = el.getBoundingClientRect(), x = rect.x+rect.width/2, y = rect.y+rect.height/2;
    if (!rect.width || !rect.height || !el.contains(document.elementFromPoint(x,y))) throw Error('Control cubierto: '+selector);
    return {x,y};
  }, selector);
  for (const type of ['mousePressed','mouseReleased']) await browser.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
}

async function waitForScene(b, profile) {
  if (profile==='public') {
    await b.until(()=>b.evaluate('!!window.smartTwinViewer && smartTwinViewer.getStats().frameCount > 3'),'No se ejecutó la demostración pública.');
  } else {
    await b.until(()=>b.evaluate('!!window.context?.studio && !context.editor.initializing && !context.editor.loadingProject'),'No se ejecutó la demostración autenticada.');
    await b.evaluate('context.studio.ready');
    await completeAvatarOnboarding(b);
    assert.equal(await b.evaluate('context.editor.currentProject?.publicSceneId || context.editor.currentProject?.librarySceneId'),'vr-robot-dispatch');
  }
}

async function openTablet(b) {
  await b.until(()=>b.call(s=>{const button=document.querySelector(s);return !!button&&!button.disabled&&button.getClientRects().length>0;},dock),'Falta el acceso visible a la tableta.',30000);
  assert.equal(await b.evaluate('!!document.pointerLockElement'),false,'El botón de la barra requiere el cursor libre.');
  assert.equal(await b.call(s=>!!document.querySelector(s),tablet),false,'La tableta ya estaba abierta antes del clic.');
  const equipped=await b.evaluate('!!(window.smartTwinViewer?.context?.demo?.warehouse || window.context?.editor?.demoWarehouse)?.scannerEquipped');
  await click(b, dock);
  await b.until(()=>b.call(s=>!!document.querySelector(s),tablet),'El clic en la barra no abrió la tableta.',12000);
  assert.equal(await b.call(s=>document.querySelector(s)?.getAttribute('aria-pressed'),tablet+' [data-wms-scanner]'),String(equipped),'Abrir la tableta cambió la mano del lector.');
}

async function equipScanner(b) {
  const selector=tablet+' [data-wms-scanner]';
  if(await b.call(s=>document.querySelector(s)?.getAttribute('aria-pressed')==='false',selector))await click(b,selector);
  assert.equal(await b.call(s=>document.querySelector(s)?.getAttribute('aria-pressed'),selector),'true');
}

async function pressKey(b, key, code, windowsVirtualKeyCode) {
  for (const type of ['keyDown','keyUp']) {
    await b.send('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode});
  }
}

const tabletKey=b=>pressKey(b,'8','Digit8',56);

// Locate an actual exposed patch of the scene. The mounted cab has a map and a
// controls HUD over the same canvas, so an unverified coordinate is ambiguous.
async function resumeScene(b) {
  const point=await b.call(()=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    const canvas=ctx.renderer.domElement, rect=canvas.getBoundingClientRect();
    for(const v of [.35,.22,.48,.64,.76]){
      for(const u of [.5,.38,.62,.25,.75,.15,.85]){
        const x=Math.round(rect.left+u*rect.width),y=Math.round(rect.top+v*rect.height);
        if(document.elementFromPoint(x,y)===canvas && document.elementFromPoint(x+36,y+5)===canvas)return {x,y};
      }
    }
    throw Error('La tableta o las barras cubren la zona de interacción de la escena.');
  });
  await b.send('Input.dispatchMouseEvent',{type:'mouseMoved',...point});
  for(const type of ['mousePressed','mouseReleased']){
    await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  }
  await b.until(()=>b.call(s=>{
    const frame=document.querySelector(s);
    return !!frame && !frame.contains(document.activeElement);
  },tablet),'El clic en la escena no cedió el foco mientras la tableta estaba visible.',8000);
  return point;
}

async function returnToTablet(b) {
  await pressKey(b,'Tab','Tab',9);
  await b.until(()=>b.call(s=>!document.pointerLockElement && document.querySelector(s)?.contains(document.activeElement),tablet),
    'Tab no recuperó el cursor y el foco de la tableta abierta.',8000);
}

function cameraPose() {
  const camera=(window.smartTwinViewer?.context || window.context).camera;
  return {eye:camera.getWorldPosition(camera.position.clone()).toArray(),
    view:camera.getWorldDirection(camera.position.clone()).toArray()};
}

async function walkAndReturnToTablet(b, failure) {
  const {eye:start}=await b.call(cameraPose);
  const walkKey={key:'w',code:'KeyW',windowsVirtualKeyCode:87};
  await b.send('Input.dispatchKeyEvent',{type:'keyDown',...walkKey});
  try {
    const distance=await b.until(async()=>{
      const {eye}=await b.call(cameraPose);
      const meters=Math.hypot(eye[0]-start[0],eye[2]-start[2]);
      return meters>.025 && meters;
    },failure,8000);
    // Return to the panel before releasing W. No held key may leak between the two.
    await returnToTablet(b);
    const drift=await b.call(async()=>{
      const ctx=window.smartTwinViewer?.context || window.context, c=ctx.camera;
      const eye=c.getWorldPosition(c.position.clone());
      for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);
      const end=c.getWorldPosition(c.position.clone());
      return Math.hypot(eye.x-end.x,eye.z-end.z);
    });
    assert(drift<.005,'El operario siguió caminando después de devolver el foco a la tableta: '+drift+' m.');
    return distance;
  } finally {
    await b.send('Input.dispatchKeyEvent',{type:'keyUp',...walkKey});
  }
}

async function walkWithTablet(b) {
  assert(await b.call(s=>document.activeElement===document.querySelector(s),tablet),
    'Al abrirse, la carcasa de la tableta debe recibir el foco.');
  const distanceFromTablet=await walkAndReturnToTablet(b,'W no permitió caminar desde la tableta recién abierta sin hacer clic en la escena.');
  const start=await b.call(cameraPose), point=await resumeScene(b);
  const mode=await b.until(()=>b.call(()=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    if(document.pointerLockElement===ctx.renderer.domElement)return 'captured';
    return ctx.input?.pointerLockUnavailable && 'drag';
  }),'La escena no permitió mirar con la tableta abierta.',8000);
  if(mode==='drag')await b.send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});
  try {
    for(const dx of [12,24,36]){
      await b.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:point.x+dx,y:point.y+5,buttons:mode==='drag'?1:0});
    }
  } finally {
    if(mode==='drag')await b.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:point.x+36,y:point.y+5,button:'left',clickCount:1});
  }
  const turned=await b.until(async()=>{
    const {view}=await b.call(cameraPose);
    const difference=Math.hypot(...view.map((v,i)=>v-start.view[i]));
    return difference>.004 && difference;
  },'Mover el ratón con la tableta visible no giró la cámara.',8000);
  const distance=await walkAndReturnToTablet(b,'W no desplazó al operario después de pulsar la escena con la tableta abierta.');
  const select=tablet+' select', before=await b.call(s=>document.querySelector(s).value,select);
  await pressKey(b,'PageDown','PageDown',34);
  await b.until(()=>b.call((s,previous)=>document.querySelector(s)?.value!==previous,select,before),
    'Av Pág no cambió la sección de la tableta.',8000);
  await click(b,tablet+' .st-wms-actions button:first-child');
  assert.equal(await b.call(s=>document.querySelector(s).value,select),before,'El botón Anterior no devolvió la sección inicial.');
  assert.equal(await b.evaluate('!!document.pointerLockElement'),false,'Navegar dentro de la tableta capturó el cursor.');
  return {mode,distanceFromTablet,distance,turned};
}

async function inspectTabletControls(b, profile) {
  const shortcut=await b.call(s=>{
    const button=document.querySelector(s), badge=button && getComputedStyle(button,'::after');
    return button?.getAttribute('aria-keyshortcuts')==='8' && badge.content.includes('8') && badge.display!=='none';
  },dock);
  assert(shortcut,'Falta el atajo visible 8 en el botón de la tableta.');
  let walkingInput;
  await b.send('Page.bringToFront');
  await b.send('Emulation.setFocusEmulationEnabled',{enabled:true});
  if (profile === 'public') {
    await click(b,'#viewer canvas');
    await b.until(()=>b.evaluate('!!document.pointerLockElement || smartTwinViewer.context.input.pointerLockUnavailable'),
      'El simulador no habilitó los controles de vista al pulsar la escena.',8000);
    walkingInput=await b.evaluate("document.pointerLockElement ? 'captured' : 'drag'");
  }
  await tabletKey(b);
  await b.until(()=>b.call(s=>!!document.querySelector(s) && !document.pointerLockElement,tablet),
    'La tecla 8 debe abrir la tableta y liberar el cursor.',8000);
  const layout = await b.call(s=>{
    const frame=document.querySelector(s), screen=frame.querySelector('.st-wms-screen');
    if (!screen) throw Error('Falta la pantalla dentro de la carcasa.');
    const controls=[...frame.querySelectorAll('select,button')];
    const blocked=controls.flatMap(control=>{
      const r=control.getBoundingClientRect();
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(r.width>0 && r.height>0 && control.contains(hit))return [];
      return [{control:control.getAttribute('aria-label')||control.value||control.textContent,over:hit?.className||hit?.tagName}];
    });
    const rect=frame.getBoundingClientRect();
    const guide=document.querySelector('.st-practice-guide:not([hidden])');
    const guideButtons=guide ? [...guide.querySelectorAll('.st-guide-launcher,.st-guide-actions button')].filter(button=>button.getClientRects().length) : [];
    const coveredGuideButtons=guideButtons.filter(button=>{
      const bounds=button.getBoundingClientRect();
      return rect.left<bounds.right && rect.right>bounds.left && rect.top<bounds.bottom && rect.bottom>bounds.top;
    }).map(button=>button.getAttribute('aria-label')||button.textContent);
    return {blocked,coveredGuideButtons,visible:rect.left>=0 && rect.top>=0 && rect.right<=innerWidth+1 && rect.bottom<=innerHeight+1,
      inside:screen.contains(frame.querySelector('select')) && screen.contains(frame.querySelector('ul'))};
  },tablet);
  await b.screenshot('dispatch-tablet-'+profile);
  assert(layout.inside && layout.visible && !layout.blocked.length, 'Pantalla o controles fuera de alcance: '+JSON.stringify(layout));
  assert.deepEqual(layout.coveredGuideButtons,[],'La tableta debe dejar libres los controles de Jarvis.');
  const walking=await walkWithTablet(b);
  await tabletKey(b);
  await b.until(()=>b.call(s=>!document.querySelector(s),tablet),'La segunda pulsación de 8 debe guardar la tableta.',8000);
  if (walking.mode==='captured') {
    // Closing the device requests pointer lock asynchronously. Release it only
    // once the browser has actually restored the same canvas the player used.
    await b.until(()=>b.evaluate('document.pointerLockElement===(window.smartTwinViewer?.context || window.context).renderer.domElement'),
      'Guardar la tableta no devolvió la captura al visor.',8000);
    await b.call(()=>document.exitPointerLock());
    await b.until(()=>b.evaluate('!document.pointerLockElement'),'El visor no liberó el cursor para usar la barra.',8000);
  }
  return {...layout,walkingInput,walking};
}

async function inspectCabTablet(b) {
  // Use the native cab as a fixture; opening and closing the tablet use trusted input.
  await b.call(()=>{
    const demo=smartTwinViewer.context.demo;
    if (!demo.driving.mount(demo.stats().vehicle.id)) throw Error('No se pudo probar la tableta desde la cabina.');
  });
  try {
    await b.until(()=>b.evaluate("document.body.classList.contains('driving') && !document.pointerLockElement"),'La barra no llegó al modo cabina.',8000);
    await tabletKey(b);
    await b.until(()=>b.call(s=>!!document.querySelector(s),tablet),'La tecla 8 no abrió la tableta en cabina.',8000);
    await b.screenshot('dispatch-tablet-cab');
    const lightState=()=>b.evaluate('!!smartTwinViewer.context.demo.driving.state().lights');
    const before=await lightState();
    await pressKey(b,'n','KeyN',78);
    assert.equal(await lightState(),before,'La tableta envió una tecla de consulta al montacargas.');
    await resumeScene(b);
    await pressKey(b,'n','KeyN',78);
    await b.until(async()=>await lightState()!==before,'El clic en la escena no devolvió el mando de luces a la cabina.',8000);
    await pressKey(b,'n','KeyN',78);
    const cabCaptured=await b.evaluate('!!document.pointerLockElement');
    await returnToTablet(b);
    await click(b,tablet+' [data-wms-close]');
    await b.until(()=>b.call(s=>!document.querySelector(s),tablet),'El control de guardar no cerró la tableta en cabina.',8000);
    // Returning from the scene restores the previous look mode when stowed.
    // Release it to test the on-screen access a second time.
    if(cabCaptured){
      await b.until(()=>b.evaluate('!!document.pointerLockElement'),'No se restauró la vista que usaba la cabina.',8000);
      await b.call(()=>document.exitPointerLock());
      await b.until(()=>b.evaluate('!document.pointerLockElement'),'No volvió el cursor para abrir la barra de cabina.',8000);
    }
    await openTablet(b);
    assert(await b.evaluate('!!smartTwinViewer.context.demo.driving.id'),'La tableta hizo bajar al operario.');
    await click(b,tablet+' [data-wms-close]');
  } finally {
    await b.call(()=>smartTwinViewer.context.demo.driving.unmount(true));
    // The driving HUD updates synchronously, but the public toolbar moves from
    // the bottom corner back to the walking dock on its next presentation tick.
    await b.until(()=>b.evaluate("!document.body.classList.contains('driving') && !smartTwinViewer.context.drivingVehicle && !document.pointerLockElement"),
      'Al salir de la cabina no volvió la barra a su posición de caminata con el cursor libre.',8000);
  }
}

async function photographDispatchDoor(b, profile) {
  const image=await b.call(()=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    const {camera,renderer}=ctx, previous=camera.position.clone(), rotation=camera.quaternion.clone();
    const original=renderer.getRenderTarget();
    try {
      const eye=previous.clone().set(10.5,1.7,5.5);
      camera.position.copy(camera.parent ? camera.parent.worldToLocal(eye) : eye);
      camera.lookAt(12.4,3.25,10);
      camera.updateWorldMatrix(true,false);
      renderer.setRenderTarget(null);
      renderer.render(ctx.scene,camera);
      return renderer.domElement.toDataURL('image/png');
    } finally {
      camera.position.copy(previous);camera.quaternion.copy(rotation);camera.updateWorldMatrix(true,false);
      renderer.setRenderTarget(original);
    }
  });
  const filename=path.join(output,'dispatch-door-'+profile+'.png');
  fs.writeFileSync(filename,Buffer.from(image.split(',')[1],'base64'));
  return filename;
}

async function scanProduct(b,{carton=false,beamScreenshot=false,code='REC-01-P01',eyeAbove=0}={}) {
  await equipScanner(b);
  const scan=await b.call(async (carton,beamScreenshot,code,eyeAbove) => {
    const ctx=window.smartTwinViewer?.context || window.context;
    const terminal=ctx.editor?.demoWarehouse || ctx.demo.warehouse, camera=ctx.camera;
    const [product,label]=[...terminal.labels].find(([,label])=>label.code===code) || [];
    if(!product)throw Error('No hay ninguna etiqueta física.');
    const mesh=label.root.children.find(child=>!!child.userData.warehouseBoxes===carton);
    if(!mesh)throw Error('Falta la etiqueta de '+(carton?'caja':'pallet')+' de recepción.');
    const point=mesh.getWorldPosition(camera.position.clone());
    let direction=camera.position.clone().set(0,0,1).applyQuaternion(mesh.getWorldQuaternion(camera.quaternion.clone()));
    if(carton){
      const vertices=mesh.geometry.attributes.position;
      point.fromBufferAttribute(vertices,0).add(camera.position.clone().fromBufferAttribute(vertices,2)).multiplyScalar(.5);
      mesh.localToWorld(point);direction=camera.position.clone().set(0,1,0);
    }
    const origin=point.clone().addScaledVector(direction,.65), previous=camera.position.clone(), rotation=camera.quaternion.clone();
    origin.y+=eyeAbove;
    if(camera.parent)camera.parent.worldToLocal(origin);
    const expected=carton?mesh.userData.warehouseBoxes[0].boxId:label.code;
    let image;
    try {
      const deadline=performance.now()+4000;
      for(;;){
        camera.position.copy(origin);camera.lookAt(point);camera.updateWorldMatrix(true,false);
        terminal.update();
        if(terminal.gun.visible&&terminal.laser.visible&&terminal.laser.material.color.getHex()===0xffbe43)break;
        if(performance.now()>deadline){
          const names=[];for(let node=terminal.aimResult?.hit?.object;node;node=node.parent)if(node.name)names.push(node.name);
          throw Error('El láser no señaló '+expected+' · contacto: '+(names.slice(0,4).join(' / ')||'sin contacto'));
        }
        await new Promise(requestAnimationFrame);
      }
      terminal.panel.querySelector('[data-wms-scan]').click();
      if(!terminal.laser.visible||terminal.laser.material.color.getHex()!==0x39f79b)throw Error('Falta la confirmación verde al leer '+expected);
      if(terminal.readFlash?.parent!==mesh)throw Error('El destello no apareció en la etiqueta '+expected);
      if(beamScreenshot){
        ctx.renderer.render(ctx.scene,camera);
        image=ctx.renderer.domElement.toDataURL('image/png');
      }
    } finally {
      camera.position.copy(previous);camera.quaternion.copy(rotation);camera.updateWorldMatrix(true,false);
    }
    return {expected,selected:terminal.selected?.code,sku:terminal.selected?.sku,units:terminal.selected?.units,
      labels:terminal.labels.size,logs:terminal.logs.length,image};
  },carton,beamScreenshot,code,eyeAbove);
  if(scan.image){
    scan.screenshot=path.join(output,'dispatch-scanner-hit.png');
    fs.writeFileSync(scan.screenshot,Buffer.from(scan.image.split(',')[1],'base64'));delete scan.image;
  }
  return scan;
}

async function inspectProductCard(b,scan) {
  return b.until(()=>b.call(async({expected,sku})=>{
    const card=document.querySelector('.st-warehouse-tablet:not([hidden]) .st-wms-product-card');
    if(!card||card.dataset.code!==expected||card.dataset.sku!==sku||!card.innerText.includes(sku)||!card.getClientRects().length)return false;
    const photo=card.querySelector('canvas');
    if(!photo||!['catalog','model'].includes(photo.dataset.source))return false;
    const bounds=photo.getBoundingClientRect(),pixel=document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    if(bounds.width<=0||bounds.height<=0||!card.contains(pixel))return false;
    // Read the rendered pixels, so an empty portrait carrying a valid identifier cannot pass.
    const sample=document.createElement('canvas');sample.width=48;sample.height=32;
    const ctx=sample.getContext('2d');ctx.drawImage(photo,0,0,48,32);
    const rgba=ctx.getImageData(0,0,48,32).data,colors=new Set();
    for(let i=0;i<rgba.length;i+=4)if(rgba[i+3]>32)colors.add((rgba[i]<<16)|(rgba[i+1]<<8)|rgba[i+2]);
    if(colors.size<=8)return false;
    const digest=await crypto.subtle.digest('SHA-256',rgba);
    const sha256=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
    return {code:expected,sku,source:photo.dataset.source,pixelColors:colors.size,sha256};
  },scan),'Falta la ficha visible con la imagen y la referencia de '+scan.expected,12000);
}

async function inspectCatalogReceipt(b,report){
  const sku='demo-carton-natural';
  const lot=await b.call(sku=>{
    const op=smartTwinViewer.context.demo.warehouse.operations;
    if(op.receptionBelt().components.conveyor.running)op.holdReceiving();
    const order=op.createOrder(sku,1);op.authorize(order.id);return order.id;
  },sku);
  const code=await b.until(()=>b.call(lot=>{
    const terminal=smartTwinViewer.context.demo.warehouse;
    for(const [product,label] of terminal.labels){
      if(terminal.operations.bindings.get(product.sourceEntry?.id)===lot)return label.code;
    }
    return false;
  },lot),'La caja admitida no recibió su etiqueta física.',20000);
  const item=await scanProduct(b,{code});
  assert.equal(item.selected,code);assert.equal(item.sku,sku);assert.equal(item.units,1);
  const card=await inspectProductCard(b,item);assert.equal(card.source,'catalog');
  const asset='/modules/logistica-industrial/assets/wms/'+sku+'.webp';
  assert(report.responses.some(r=>new URL(r.url).pathname===asset&&r.status===200),'No se descargó la foto de catálogo que corresponde al SKU.');
  assert.match(await b.evaluate('document.querySelector(".st-wms-product-card canvas").getAttribute("aria-label")'),/cartón kraft/i);
  await b.screenshot('dispatch-catalog-product');
  return {lot,card,asset};
}

async function inspectStationPanels(b) {
  return b.call(async () => {
    const ctx=smartTwinViewer.context, {monitors,operations,warehouse}=ctx.demo;
    const entries=[...monitors.entries.values()];
    const packing=entries.find(entry=>entry.config.stationView==='packing');
    const receiving=entries.find(entry=>entry.config.stationView==='receiving');
    if(!packing||!receiving)throw Error('Faltan los monitores de recepción y empaque.');
    const camera=ctx.camera, face=packing.plane, originalPosition=camera.position.clone(), originalRotation=camera.quaternion.clone();
    const otherPosition=receiving.frame.position.clone(), otherScale=receiving.frame.scale.clone();
    face.updateWorldMatrix(true,false);
    const vector=(x,y,z)=>camera.position.clone().set(x,y,z);
    const normal=vector(0,0,1).transformDirection(face.matrixWorld);
    const facePoint=(u,v)=>{face.updateWorldMatrix(true,false);return face.localToWorld(vector((u-.5)*.98,(v-.5)*.98,0));};
    const center=facePoint(.5,.5), eye=center.clone().addScaledVector(normal,1.5);
    const pointer=new camera.constructor(),ray=new warehouse.ray.constructor();
    pointer.userData={isDesktop:true};
    function pointAt(world){
      pointer.position.copy(world).addScaledVector(normal,.35);pointer.lookAt(world);pointer.updateWorldMatrix(true,false);
      ray.set(pointer.position,normal.clone().negate());
      const hit=ray.intersectObject(face,false)[0];
      if(!hit||!packing.state.isSelectable(hit,pointer)){
        const runtime=monitors.simulation,origin=runtime.interactionOrigin(pointer);
        throw Error('El monitor de empaque no acepta el puntero '+JSON.stringify({distance:hit?.distance,uv:hit?.uv,front:face.worldToLocal(origin.clone()).z,running:runtime.running,owner:packing.owner.visible,visible:face.visible,active:packing.active,editing:packing.editing,input:ctx.raycontrol.enabled,valid:hit&&runtime.validInteraction(packing.owner,hit,pointer,true)}));
      }
      return hit;
    }
    function button(operation){
      const region=packing.regions.find(item=>item.operation===operation&&!item.disabled);
      if(!region)throw Error('Falta el control de empaque '+operation);
      const hit=pointAt(facePoint((region.x+region.width/2)/1024,1-(region.y+region.height/2)/576));
      packing.state.onSelectStart(hit,pointer);packing.state.onSelectEnd(hit,pointer);
    }
    try{
      camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);camera.lookAt(center);camera.updateWorldMatrix(true,false);
      for(let i=0;i<24;i++){await new Promise(requestAnimationFrame);if(packing.active&&packing.regions.some(r=>r.operation==='prepare'))break;}
      const anchor=facePoint(0,0),corner=facePoint(1,1),hit=pointAt(facePoint(.983,.971));
      packing.state.onSelectStart(hit,pointer);
      if(packing.grip.gesture?.grip.kind!=='resize')throw Error('La esquina no inició el escalado.');
      pointer.position.add(corner.clone().sub(anchor).multiplyScalar(.2));
      packing.state.onSelectEnd(hit,pointer);
      const scale=packing.frame.scale.x;
      if(Math.abs(scale-1.2)>.015||facePoint(0,0).distanceTo(anchor)>.004)throw Error('El escalado desplazó la esquina opuesta.');
      const start=facePoint(.5,.95),barHit=pointAt(start);
      packing.state.onSelectStart(barHit,pointer);pointer.position.y+=.12;packing.state.onSelectEnd(barHit,pointer);
      if(Math.abs(facePoint(.5,.95).y-start.y-.12)>.004)throw Error('La barra no arrastró el panel.');
      button('provider:PR-02');button('prepare');
      const orders=operations.packingChallenge.supplyStatus().purchases;
      const last=orders[orders.length-1];
      if(last?.supplierId!=='PR-02'||!receiving.frame.position.equals(otherPosition)||!receiving.frame.scale.equals(otherScale))
        throw Error('Falló la compra en el panel trasladado o se movió la recepción.');
      return {count:entries.length,scale,order:last.id,supplier:last.supplier};
    }finally{
      camera.position.copy(originalPosition);camera.quaternion.copy(originalRotation);camera.updateWorldMatrix(true,false);
    }
  });
}

async function inspectPackingSupply(b) {
  const section='.demo-operations[open] [data-section="packing-supply"]',sku='QA-REPUESTO';
  await click(b,'#viewer-menu-toggle');
  await click(b,'#operations');
  await click(b,section+' summary');
  await b.call((section,sku)=>{
    const fields=document.querySelector(section+' details form').elements;
    fields.model.value='PACK-SENSOR';fields.model.dispatchEvent(new Event('change'));
    fields.sku.value=sku;fields.productName.value='Repuesto rectangular';
  },section,sku);
  await click(b,section+' details button[type="submit"]');
  assert.equal(await b.call(s=>document.querySelector(s+' [name="sku"]').value,section),sku);
  await click(b,section+' > form button[type="submit"]');
  assert.match(await b.call(s=>document.querySelector(s+' .demo-load-info').textContent,section),/1 \/ 24/);
  await click(b,'.demo-operations[open] header button');
  await openTablet(b);
  const code=await b.until(()=>b.call(sku=>{
    const terminal=smartTwinViewer.context.demo.warehouse;
    terminal.reconcile();
    return [...terminal.labels].find(([p])=>p.sourceEntry?.spec.id===sku)?.[1].code;
  },sku),'El repuesto de la bandeja no tiene etiqueta física.',15000);
  const reading=await scanProduct(b,{code,eyeAbove:.45});
  assert.equal(reading.selected,code);assert.equal(reading.sku,sku);assert.equal(reading.units,1);
  const card=await inspectProductCard(b,reading);
  const purchase=await b.call(code=>{
    const term=smartTwinViewer.context.demo.warehouse;
    const product=[...term.labels].find(([,label])=>label.code===code)?.[0];
    const row=term.describe(product);
    return {order:row.orders,lot:row.lot,brand:row.purchase?.brand,supplier:row.purchase?.supplier};
  },code);
  assert.match(purchase.order,/^OC-/);assert.match(purchase.lot,/^LT-/);
  assert.ok(purchase.brand && purchase.supplier);
  await click(b,tablet+' [data-wms-close]');
  return {code,sku,card,purchase,panels:await inspectStationPanels(b)};
}

// Look through a clear bay between two mullions. A glass mesh placed in
// front of an intact wall is detected by the short ray across the envelope.
async function inspectWindow(b, profile) {
  const result = await b.call(() => {
    const ctx=window.smartTwinViewer?.context || window.context;
    const terminal=ctx.editor?.demoWarehouse || ctx.demo.warehouse;
    const root=terminal.controller.editor.document.getRoot('hall'), camera=ctx.camera;
    let pane;
    const solids=[];
    root.updateWorldMatrix(true,true);
    root.traverseVisible(node => {
      if (!node.isMesh) return;
      let name = '';
      for (let parent=node;parent&&parent!==root;parent=parent.parent) name+=' '+parent.name;
      if (/vidrio del ventanal/i.test(name)) pane=node;
      else if (!node.userData.editorHelper && [].concat(node.material||[]).some(m=>m.visible!==false && (!m.transparent || m.opacity>.9))) solids.push(node);
    });
    if (!pane) throw Error('Falta el vidrio de la fachada.');
    pane.geometry.computeBoundingBox();
    const bounds=pane.geometry.boundingBox, target=bounds.getCenter(camera.position.clone());
    target.z+=(bounds.max.z-bounds.min.z)*.09;pane.localToWorld(target);
    const side=Math.sign(target.x);
    const origin=target.clone();origin.x-=side*.32;
    const ray=new terminal.ray.constructor(origin,camera.position.clone().set(side,0,0),0,.64);
    const blocking=ray.intersectObjects(solids,false).map(hit=>hit.object.name || hit.object.parent?.name);
    const previous=camera.position.clone(), rotation=camera.quaternion.clone(), original=ctx.renderer.getRenderTarget();
    let image;
    try {
      const eye=target.clone();eye.x-=side*7.5;eye.z+=2;eye.y=1.8;
      const aim=target.clone();aim.y-=1.4;
      camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);camera.lookAt(aim);camera.updateWorldMatrix(true,false);
      ctx.renderer.setRenderTarget(null);ctx.renderer.render(ctx.scene,camera);image=ctx.renderer.domElement.toDataURL('image/png');
    } finally {
      camera.position.copy(previous);camera.quaternion.copy(rotation);camera.updateWorldMatrix(true,false);ctx.renderer.setRenderTarget(original);
    }
    return {blocking,image};
  });
  assert.deepEqual(result.blocking,[],'Una malla opaca cierra la abertura del ventanal.');
  const filename=path.join(output,'dispatch-clerestory-'+profile+'.png');
  fs.writeFileSync(filename, Buffer.from(result.image.split(',')[1],'base64'));
  return filename;
}

async function trace(b, code) {
  await b.call(() => {
    const el=document.querySelector('.st-warehouse-tablet select');
    const option=[...el.options].find(o=>o.textContent==='Trazabilidad');
    if (!option)throw Error('Falta la sección Trazabilidad.');
    el.value=option.value;el.dispatchEvent(new Event('change'));
  });
  await b.until(()=>b.call(code=>document.querySelector('.st-warehouse-tablet ul')?.textContent.includes(code),code),'Trazabilidad no contiene el código registrado.');
}

async function startBenchChallenge(b) {
  await b.call(() => {
    const select=document.querySelector('.st-warehouse-tablet select');
    const page=[...select.options].find(option=>option.textContent==='Reto de empaque');
    if(!page)throw Error('Falta el reto de la mesa en la tableta.');
    select.value=page.value;select.dispatchEvent(new Event('change'));
  });
  await click(b,tablet+' [data-wms-packing-action]');
  await b.until(()=>b.call(s=>document.querySelector(s+' ul')?.textContent.includes('En curso'),tablet),'No arrancó el cronómetro de la estación.');
}

async function scanBenchProduct(b, sku) {
  await equipScanner(b);
  const identity=await b.call(sku=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    const terminal=ctx.editor?.demoWarehouse || ctx.demo.warehouse, camera=ctx.camera;
    terminal.reconcile();
    const entry=[...terminal.labels].find(([p])=>p.record?.components.product?.config.sku===sku);
    if(!entry)throw Error('Falta el producto de la mesa: '+sku);
    const [product,label]=entry;
    for(const face of label.root.children){
      const target=face.getWorldPosition(camera.position.clone());
      const normal=camera.position.clone().set(0,0,1).applyQuaternion(face.getWorldQuaternion(camera.quaternion.clone()));
      const eye=target.clone().addScaledVector(normal,.32);eye.y+=.54;
      camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);
      camera.lookAt(target);camera.updateWorldMatrix(true,true);
      terminal.setRay();if(terminal.readTarget()?.product===product)return {id:product.record.id,code:label.code};
    }
    throw Error('Ninguna etiqueta accesible en '+sku);
  },sku);
  await click(b,tablet+' [data-wms-scan]');
  await b.until(()=>b.call(code=>document.querySelector('.st-wms-product-card')?.dataset.code===code,identity.code),'La ficha pertenece a otro producto.',8000);
  return identity;
}

async function verifySharedCarton(participant, host) {
  const {id}=await scanBenchProduct(participant,'PACK-BOX');
  for(const [action,fold,tape] of [
    ['closePackingBox',1,0],['tapePackingBox',1,1],['untapePackingBox',1,0],['openPackingBox',0,0]
  ]){
    const selector=tablet+' [data-wms-packing-action="'+action+'"]';
    await participant.until(()=>participant.call(s=>!!document.querySelector(s),selector),'Falta el control '+action);
    await click(participant,selector);
    for(const client of [host,participant]){
      await client.until(()=>client.call((id,fold,tape)=>{
        const challenge=window.context.editor.demoWarehouse.runtime.packingChallenge;
        const product=challenge.product(id),lid=challenge.lids.get(product?.object);
        return lid?.fold===fold && lid.tape===tape && !!product.packing.closed===!!fold && !!product.packing.sealed===!!tape;
      },id,fold,tape),'La sala no sincronizó '+action,15000);
    }
  }
}

// Only move the viewpoint in code; the operator scans, takes and releases
// the unit through the normal controls.
async function packScannedBottle(b, peer) {
  if(peer)await verifySharedCarton(b,peer);
  await startBenchChallenge(b);
  const identity=await scanBenchProduct(b,'PACK-BOTTLE-2');
  await click(b,tablet+' [data-wms-take]');
  const state=(browser)=>browser.call(id=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    const r=(ctx.editor?.demoWarehouse || ctx.demo.warehouse).runtime;
    const p=[...r.products.values()].find(p=>p.record?.id===id);
    return p && {held:!!p.heldBy,packed:p.packedInto?.record?.components.product?.config.sku,
      count:p.packedInto?.packing.items.size,member:p.packedInto?.packing.items.has(p)};
  },identity.id);
  await b.until(async()=>(await state(b))?.held,'El control de la ficha no tomó la unidad escaneada.',12000);
  if(peer)await peer.until(async()=>(await state(peer))?.held,'El segundo usuario no vio el agarre de la misma botella.',15000);
  await b.call(async id=>{
    const ctx=window.smartTwinViewer?.context || window.context;
    const r=(ctx.editor?.demoWarehouse || ctx.demo.warehouse).runtime,camera=ctx.camera;
    const product=[...r.products.values()].find(p=>p.record?.id===id);
    const box=[...r.products.values()].find(p=>p.record?.components.product?.config.sku==='PACK-BOX');
    const rim=box.bounds.clone().applyMatrix4(box.object.matrixWorld);
    const at=product.bounds.clone().applyMatrix4(product.object.matrixWorld).getCenter(camera.position.clone());
    const end=rim.getCenter(at.clone());end.y=rim.max.y+.12;
    const high=Math.max(rim.max.y+.48,at.y+.35);
    const forward=camera.getWorldDirection(at.clone()),eye=camera.getWorldPosition(at.clone());
    const depth=ctx.desktopController.getWorldPosition(at.clone()).sub(eye).dot(forward)+product.holdDistance;
    const start=eye.addScaledVector(forward,depth);
    for(const target of [at.clone().setY(high),end.clone().setY(high),end]){
      for(let frame=1;frame<=18;frame++){
        const eye=start.clone().lerp(target,frame/18).addScaledVector(forward,-depth);
        camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);
        camera.updateWorldMatrix(true,true);
        await new Promise(requestAnimationFrame);
      }
      start.copy(target);
    }
    // Make the same final adjustment an operator would make looking down. A
    // network-authoritative grip can settle at a different depth from the ray.
    end.y=rim.max.y+.04;
    const until=performance.now()+1800;
    while(performance.now()<until){
      await new Promise(requestAnimationFrame);
      const center=product.bounds.getCenter(at.clone()).applyMatrix4(product.object.matrixWorld);
      const correction=end.clone().sub(center);
      if(correction.length()<.012)continue;
      const eye=camera.getWorldPosition(at.clone()).add(correction.clampLength(0,.025));
      camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);
      camera.updateWorldMatrix(true,true);
    }
  },identity.id);
  await b.evaluate('window.qaPackingGuidance=('+inspectPackingGuidance.toString()+'); true');
  const guide=await b.call(async()=>{
    let sample;
    const phases={};
    const deadline=performance.now()+1200;
    do {
      await new Promise(requestAnimationFrame);
      sample=window.qaPackingGuidance();
      const p=sample.physics, state=[p.canPack,p.snapped,p.displayed.includes(p.hint)].join('/');
      phases[state]=(phases[state]||0)+1;
    } while(performance.now()<deadline);
    delete window.qaPackingGuidance;
    return {...sample,phases};
  });
  console.log(JSON.stringify({placement:guide.physics,phases:guide.phases,room:!!peer}));
  await b.screenshot('dispatch-packing-ready'+(peer?'-shared':''));
  if(peer){
    await click(b,'[data-wms-release]');
  }else{
    const point=await b.call(()=>{
      const ctx=window.smartTwinViewer?.context || window.context,canvas=ctx.renderer.domElement;
      const rect=canvas.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
      if(document.elementFromPoint(x,y)!==canvas)throw Error('La interfaz cubre el punto de entrega.');
      return {x,y};
    });
    for(const type of ['mousePressed','mouseReleased'])
      await b.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
  }
  for(const browser of peer?[b,peer]:[b]){
    await browser.until(async()=>{
      const p=await state(browser);
      return p && !p.held && p.packed==='PACK-BOX' && p.count===1 && p.member;
    },'La caja no recibió exactamente la botella escaneada.',15000);
  }
  await b.until(()=>b.evaluate("!!document.querySelector('[data-wms-reader]')?.getClientRects().length"),'Falta el control para volver a escanear después de soltar.');
  if(peer && !await b.evaluate('!!document.pointerLockElement')){
    await click(b,'[data-wms-reader]');
  }else{
    await b.until(()=>b.evaluate("!!document.querySelector('[data-wms-carton]')?.getClientRects().length"),'Falta el acceso a la caja que recibió la botella.');
    if(await b.evaluate('!!document.pointerLockElement'))await tabletKey(b);
    else await click(b,'[data-wms-carton]');
    await b.until(()=>b.call(s=>document.querySelector(s+' [data-wms-packing-row] strong')?.textContent==='Abierta · 1 unidad de 3 para el reto'&&
      document.querySelector(s+' .st-wms-product-card')?.dataset.sku==='PACK-BOX',tablet),'La tableta no abrió la ficha de la caja que recibió el producto.');
    await equipScanner(b);
  }
  await b.until(()=>b.call(s=>!!document.querySelector(s+' [data-wms-scan]'),tablet),'El lector no volvió a estar disponible después del depósito.');
  assert(guide.physics.localGrip && guide.physics.taskProduct && !guide.physics.remote);
  // A room participant may remain above the opening until the assisted release.
  // Both clients must observe the actual delivery, and every settled HUD sample
  // must reflect whether the product fits at the participant's current height.
  assert(Object.keys(guide.phases).every(phase=>phase==='true/true/true'||phase==='false/false/true'),
    'La franja debe coincidir con la física del producto: '+JSON.stringify(guide.phases));
  if(!peer)assert(guide.phases['true/true/true'],'La botella local debe alcanzar una posición válida de entrega.');
  return {...identity,container:'PACK-BOX',units:1,peerVerified:!!peer,sharedCartonCycle:!!peer,readerReady:true,guide};
}

const missionDock='[data-tour-tool="missions"]';
const terminalRef='(window.smartTwinViewer?.context?.demo?.warehouse || window.context?.editor?.demoWarehouse)';
async function configureMission(b) {
  await b.until(()=>b.call(s=>!!document.querySelector(s)?.getClientRects().length,missionDock),'Falta el acceso a Misiones.');
  await click(b,missionDock);
  await click(b,'[data-demo-action="map"]');
  await b.until(()=>b.evaluate(`/REC-01.*A01.*Tu posición/.test(document.querySelector('.st-demo-mission-controls canvas')?.getAttribute('aria-label'))`),'El plano no ubica el muelle, la estantería y al usuario.');
  await click(b,'[data-demo-action="missions"]');
  await click(b,'[data-demo-action="plan"]');
  await b.until(()=>b.evaluate('document.querySelectorAll("[data-demo-slot]").length===12'),'Falta el plano de posiciones del rack.');
  assert(await b.evaluate('document.querySelector(\'[data-demo-slot="0"]\').disabled'),'La celda inicial de DEMO-STOCK-01 se ofrece como libre.');
  await click(b,'[data-demo-slot="4"]');
  await click(b,'[data-demo-action="save"]');
  await click(b,'[data-demo-action="start"]');
  await b.until(()=>b.evaluate(terminalRef+'.operations.missions.active?.plan.layout==="custom"'),'No arrancó el plan personalizado.');
  assert.deepEqual(await b.evaluate(terminalRef+'.operations.missions.active.plan.slots'),[4,6]);
  return await b.evaluate(terminalRef+'.operations.missions.active.id');
}
async function stopMission(b) {
  await click(b,missionDock);
  await click(b,'[data-demo-action="stop"]');
  await click(b,'[data-demo-action="finish"]');
  await b.until(()=>b.evaluate('document.querySelector(".st-demo-results tbody tr")?.textContent.includes("Interrumpido")'),'Falta el resultado del intento.');
}
async function restartMissionTurn(b,attempt) {
  const sequence=await b.evaluate(terminalRef+'.runtime.runSequence');
  await click(b,'[data-demo-action="new-turn"]');
  await click(b,'[data-demo-action="restart"]');
  await b.until(()=>b.evaluate(terminalRef+'?.runtime.runSequence>'+sequence+' && '+terminalRef+'?.controller.current()'),'No arrancó el siguiente turno.',45000);
  await click(b,missionDock);
  await click(b,'[data-demo-action="recall"]');
  assert.deepEqual(await b.evaluate(terminalRef+'.missionTablet.plan.slots'),[4,6]);
  assert.equal(await b.evaluate(terminalRef+'.operations.missions.results.at(-1).id'),attempt);
}
async function replaceVehicleInChat(b,profile) {
  const workspace=profile==='workspace';
  const panel=workspace?'[data-assistant-workspace]':'[data-voice-assistant-panel]';
  const input=panel+(workspace?' textarea':' .voice-assistant-question input');
  const send=panel+(workspace?' [data-assistant-send]':' .voice-assistant-question button');
  const answer=panel+(workspace?' .assistant-ui-message-assistant:last-child p':' .voice-assistant-caption');
  const turns=[
    ['Puedes cambiar al del montacarril que está actualmente a un transpaleta manual.','Sustitución preparada'],
    ['Confirmar cambio','Cambio aplicado']
  ];
  for(const [query,expected] of turns){
    const opened=await b.call(selector=>!!document.querySelector(selector+':not([hidden])'),panel);
    if(!opened)await click(b,'.st-practice-guide:not([hidden]) [data-guide-action="chat"]');
    await click(b,input);
    await b.call(selector=>document.querySelector(selector).select(),input);
    await b.send('Input.insertText',{text:query});
    await click(b,send);
    await b.until(()=>b.call((selector,expected)=>{
      const reply=document.querySelector(selector)?.textContent||'';
      return reply.includes(expected)&&/transpaleta manual/i.test(reply);
    },answer,expected),'Jarvis no mostró «'+expected+'» para la transpaleta en el chat.',45000);
  }
  if(await b.call(selector=>!!document.querySelector(selector+':not([hidden])'),panel))
    await click(b,panel+(workspace?' [aria-label="Cerrar el asistente"]':' [data-voice-action="close"]'));
}
async function openNearEquipment(b,id) {
  await click(b,tablet+' [data-wms-close]');
  await b.call(id=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const terminal=ctx.demo?.warehouse||ctx.editor.demoWarehouse;
    const record=terminal.runtime.records.get(id),camera=ctx.camera;
    const center=record.object.getWorldPosition(camera.position.clone());
    const eye=center.clone();eye.x-=1.8;eye.y+=1.5;eye.z+=1.25;
    const aim=center.clone();
    aim.y+=record.components.vehicle?.config.variant==='pallet-truck-manual' ? .28 : .85;
    camera.position.copy(camera.parent?camera.parent.worldToLocal(eye):eye);
    camera.lookAt(aim);camera.updateWorldMatrix(true,false);
  },id);
  await openTablet(b);
  await b.until(()=>b.call((id,s)=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const t=ctx.demo?.warehouse||ctx.editor.demoWarehouse;
    return t.equipment.focus===id&&t.pages[t.page]?.name==='Equipo cercano'&&
      !!document.querySelector(s+' [data-equipment-model] canvas');
  },id,tablet),'La ficha con la imagen del equipo apuntado no apareció al abrir la tableta.',18000);
}
async function applyEquipmentDesign(b,profile) {
  const result=await b.call(()=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const t=ctx.demo?.warehouse||ctx.editor.demoWarehouse;
    const robot=t.equipment.units().find(r=>r.components.robot);
    return {id:robot.id,prior:robot.components.robot.config.variant};
  });
  assert.notEqual(result.prior,'palletizer');
  await openNearEquipment(b,result.id);
  assert.ok(await b.call(s=>document.querySelector(s+' ul').textContent.includes('Alcance nominal del brazo'),tablet),'El alcance del robot debe aparecer al abrir su ficha.');
  await click(b,tablet+' [data-equipment-action="Ver propiedades"]');
  assert.ok(await b.call(s=>/alcance/i.test(document.querySelector(s+' ul').textContent),tablet),'La ficha debe incluir el alcance del robot.');
  await click(b,tablet+' [data-equipment-action="Volver al equipo"]');
  await click(b,tablet+' [data-equipment-replacement="equipment.robot.four-axis-palletizer"]');
  const images=await b.call(()=>Array.from(document.querySelectorAll('.st-warehouse-tablet:not([hidden]) [data-equipment-model]'),card=>{
    const canvas=card.querySelector('canvas');
    if(!canvas)return null;
    const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    const colors=new Set();
    for(let i=0;i<pixels.length;i+=16)colors.add(pixels[i]*65536+pixels[i+1]*256+pixels[i+2]);
    return {id:card.dataset.equipmentModel,colors:colors.size};
  }));
  assert.deepEqual(images.map(row=>row?.id),['equipment.robot.articulated','equipment.robot.four-axis-palletizer']);
  assert.ok(images.every(row=>row.colors>20),'Las vistas previas deben mostrar los modelos renderizados.');
  await click(b,tablet+' [data-equipment-action="Confirmar cambio"]');
  await b.until(()=>b.call(id=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const t=ctx.demo?.warehouse||ctx.editor?.demoWarehouse;
    return t?.controller.current()&&t.opened&&t.equipment.focus===id&&t.runtime.records.get(id)?.components.robot.config.variant==='palletizer';
  },result.id),'El turno no mostró el paletizador instalado en la tableta.',45000);
  for(const action of ['Biblioteca','Guardar diseño','Volver'])await click(b,tablet+' [data-equipment-action="'+action+'"]');
  const vehicleId=await b.call(()=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const t=ctx.demo?.warehouse||ctx.editor.demoWarehouse;
    return t.equipment.units().find(r=>r.components.vehicle).id;
  });
  await replaceVehicleInChat(b,profile);
  await b.until(()=>b.call(id=>{
    const ctx=window.smartTwinViewer?.context||window.context;
    const t=ctx.demo?.warehouse||ctx.editor?.demoWarehouse;
    const record=t?.runtime.records.get(id);
    return t?.controller.current()&&record?.components.vehicle.config.variant==='pallet-truck-manual'&&record.object.name==='Transpaleta manual';
  },vehicleId),'La instrucción de Jarvis no instaló la transpaleta en el puesto original.',45000);
  return {...result,vehicleId};
}
async function changeVehicleOnTablet(b,id,model,variant) {
  const action=label=>tablet+' [data-equipment-action="'+label+'"]';
  await b.until(()=>b.call(id=>{
    const t=window.smartTwinViewer.context.demo.warehouse;
    return t.opened&&t.equipment.focus===id&&t.controller.current();
  },id),'La tableta no volvió al puesto del vehículo.',45000);
  await openNearEquipment(b,id);
  await click(b,tablet+' [data-equipment-replacement="'+model+'"]');
  await click(b,action('Confirmar cambio'));
  await b.until(()=>b.call((id,variant)=>{
    const t=window.smartTwinViewer.context.demo.warehouse;
    return t.controller.current()&&t.runtime.records.get(id)?.components.vehicle.config.variant===variant;
  },id,variant),'El vehículo seleccionado en la tableta no apareció en la escena.',45000);
}
async function sharedScope(b, fixture, password,report,missionsOnly=false,equipmentOnly=false) {
  await click(b,tablet+' [data-wms-close]');
  await click(b,'.studio-rooms');
  await b.until(()=>b.evaluate('!!document.querySelector("[data-room-create]")'),'Falta el control para crear sala.');
  await click(b,'[data-room-create]');
  await completeAvatarOnboarding(b);
  await b.until(()=>b.evaluate('!!context.studio.room && !context.editor.loadingProject && !context.studio.busy'),'La sala no abrió la demo.');
  const room=await b.evaluate('({id:context.studio.room.id,code:context.studio.room.code})');
  await click(b,'.studio-drawer [aria-label="Cerrar panel"]');
  await openTablet(b);
  await b.until(()=>b.evaluate('context.editor.demoWarehouse.loaded'),'No cargó el registro compartido.');
  assert.equal(await b.evaluate('context.editor.demoWarehouse.logs.length'),0,'Lectura personal filtrada a una sala nueva.');
  const base='/api/studio/';
  let scanChecks={};
  if(!equipmentOnly){
    const captured=await scanProduct(b);
    assert.equal(captured.selected,captured.expected);
    await b.until(()=>b.evaluate('context.editor.demoWarehouse.pending.size===0'),'La lectura del grupo no terminó de guardarse.');
    const username='qa_observador_demo';
    assert.equal((await request(fixture.origin,base+'register','POST',{username,displayName:'Observador QA',password})).status,201);
    const login=await request(fixture.origin,base+'login','POST',{username,password});
    const cookie=login.headers['set-cookie'][0].split(';')[0], id=login.json.user.id;
    const endpoint=base+'practices/demo-scans/'+encodeURIComponent(room.id);
    const enrolled=await request(fixture.origin,base+'rooms/join','POST',{code:room.code,role:'observer'},cookie,id);
    assert.equal(enrolled.status,200);assert.equal(enrolled.json.room.role,'observer');
    const observed=await request(fixture.origin,endpoint,'GET',undefined,cookie,id);
    assert.equal(observed.status,200);assert.deepEqual(observed.json.scans.map(s=>s.code),[captured.expected]);
    const denied=await request(fixture.origin,endpoint,'POST',observed.json.scans[0],cookie,id);assert.equal(denied.status,403);
    const own=await request(fixture.origin,base+'practices/demo-scans','GET',undefined,cookie,id);assert.deepEqual(own.json.scans,[]);
    scanChecks={hostScanned:captured.selected,observerRead:true,observerWrite:denied.status,personalReads:own.json.scans.length};
  }
  const attempt=missionsOnly?await configureMission(b):null;
  if(attempt)await click(b,tablet+' [data-wms-close]');
  const participant='qa_embalaje_demo';
  assert.equal((await request(fixture.origin,base+'register','POST',{username:participant,displayName:'Operaria de embalaje',password})).status,201);
  const packing=await withBrowser(fixture,report,async guest=>{
    await guest.send('Page.navigate',{url:fixture.origin+SCENE+'&room='+room.code});
    await guest.until(()=>guest.evaluate('!!document.querySelector("#login")'),'Falta el inicio de sesión del participante.');
    await guest.call((user,password)=>{const form=document.querySelector('#login');form.elements.username.value=user;form.elements.password.value=password;form.requestSubmit();},participant,password);
    await guest.until(()=>guest.evaluate('!!window.context?.studio && !context.editor.loadingProject'),'El participante no abrió la instalación.');
    await guest.evaluate('context.studio.ready');await completeAvatarOnboarding(guest);
    await guest.until(()=>guest.call(id=>context.studio.room?.id===id && !!context.editor.demoWarehouse?.controller.current(),room.id),'El participante no llegó a la mesa compartida.');
    assert.equal(await guest.evaluate('context.studio.room.role'),'participant');
    await guest.call(()=>context.studio.close());
    await openTablet(guest);
    if(equipmentOnly){
      const changed=await applyEquipmentDesign(b,'workspace');
      await guest.until(()=>guest.call(id=>context.editor.demoWarehouse?.runtime.records.get(id)?.components.robot.config.variant==='palletizer',changed.id),'El participante no recibió el paletizador del anfitrión.',45000);
      await guest.until(()=>guest.call(id=>context.editor.demoWarehouse?.runtime.records.get(id)?.components.vehicle.config.variant==='pallet-truck-manual',changed.vehicleId),'El participante no recibió la transpaleta del anfitrión.',45000);
      assert.equal(await guest.evaluate(terminalRef+'.equipment.editable'),false);
      await guest.until(()=>guest.call(id=>context.editor.demoWarehouse?.equipment.saved.some(plan=>plan.edits.some(e=>e.id===id && e.model==='equipment.robot.four-axis-palletizer')),changed.id),'El participante no recibió el diseño guardado por el anfitrión.',45000);
      return {changed,sharedDesign:true,sharedLibrary:true};
    }
    if(attempt){
      await guest.until(()=>guest.call(id=>context.editor.demoWarehouse.operations.missions.active?.id===id,attempt),'El invitado no recibió la misión del anfitrión.',45000);
      await click(guest,missionDock);
      assert.equal(await guest.evaluate('!!document.querySelector("[data-demo-action=stop]")'),false);
      const scan=await scanProduct(guest);
      await b.until(()=>b.call(code=>context.editor.demoWarehouse.operations.missions.active?.scanned.includes(code),scan.expected),'La lectura del participante no llegó al anfitrión con la tableta guardada.',45000);
      assert.equal(await b.evaluate(terminalRef+'.operations.missions.quantity()'),0);
      await stopMission(b);
      await guest.until(()=>guest.call(id=>context.editor.demoWarehouse.operations.missions.results.some(r=>r.id===id&&r.outcome==='stopped'),attempt),'El resultado no llegó al invitado.',45000);
      await restartMissionTurn(b,attempt);
      return {attempt,participantScan:scan.selected,sharedResult:true,repeated:true};
    }
    return packScannedBottle(guest,b);
  });
  return {...scanChecks,packing};
}

async function run() {
  const only=process.argv.find(arg=>arg.startsWith('--profile='))?.slice(10);
  if (only) assert(['public','workspace'].includes(only));
  fs.mkdirSync(output,{recursive:true});
  const password='Demostracion-QA-'+randomBytes(16).toString('hex');
  const fixture=await startFixture(password,{httpLoopback:true,voice:{enabled:false,key:''}});
  fixture.renderBackend=process.env.STUDIO_QA_ANGLE || 'd3d11';
  const report={exceptions:[],consoleErrors:[],failedRequests:[],responses:[],screenshots:[],profiles:{},errors:[]};
  try {
    const guest=await request(fixture.origin,SCENE);
    assert.equal(guest.status,302);assert.match(guest.headers.location,/^\/login\?next=/);
    for (const profile of only?[only]:['public','workspace']) {
      await withBrowser(fixture,report,async b=>{
        const url=fixture.origin+(profile==='public' ? '/' : SCENE);
        await b.send('Page.navigate',{url});
        if (profile==='public') {
          await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Falta la portada pública.');
          await click(b,'#explore-warehouse');
        } else {
          await b.until(()=>b.evaluate('!!document.querySelector("#login")'),'Falta el inicio de sesión.');
          await b.call(pwd=>{const form=document.querySelector('#login');form.elements.username.value='qa_production_owner';form.elements.password.value=pwd;form.requestSubmit();},password);
        }
        await waitForScene(b,profile);
        if(process.argv.includes('--supplies-only')&&profile==='public'){
          const result=await inspectPackingSupply(b);
          report.profiles[profile]=result;console.log(JSON.stringify({profile,...result}));return;
        }
        if(process.argv.includes('--equipment-only')){
          await openTablet(b);
          const result=profile==='public'?await applyEquipmentDesign(b,profile):await sharedScope(b,fixture,password,report,false,true);
          if(profile==='public'){
            await changeVehicleOnTablet(b,result.vehicleId,'equipment.vehicle.counterbalance','forklift-electric-4w');
            await changeVehicleOnTablet(b,result.vehicleId,'equipment.vehicle.pallet-truck-manual','pallet-truck-manual');
            result.tabletRoundTrip=true;
          }
          report.profiles[profile]=result;console.log(JSON.stringify({profile,...result}));return;
        }
        if(process.argv.includes('--missions-only')){
          let result;
          if(profile==='public'){
            const attempt=await configureMission(b);
            assert.equal(await b.evaluate(terminalRef+'.scannerEquipped'),false);
            const scan=await scanProduct(b);
            assert.equal(await b.evaluate(terminalRef+'.operations.missions.active.scanned.length'),1);
            assert.equal(await b.evaluate(terminalRef+'.operations.missions.quantity()'),0);
            await stopMission(b);
            const saved=await b.evaluate('JSON.parse(localStorage.getItem('+terminalRef+'.missionTablet.cacheKey))');
            assert.equal(saved.results.at(-1).id,attempt);assert.equal(saved.plans.at(-1).layout,'custom');
            await restartMissionTurn(b,attempt);
            result={attempt,scan:scan.selected,planSaved:true,resultSaved:true,repeated:true};
          }else{
            await openTablet(b);result=await sharedScope(b,fixture,password,report,true);
          }
          report.profiles[profile]=result;console.log(JSON.stringify({profile,...result}));return;
        }
        if(process.argv.includes('--packing-only')){
          await openTablet(b);
          const result=profile==='public'?await packScannedBottle(b):await sharedScope(b,fixture,password,report);
          report.profiles[profile]=result;
          console.log(JSON.stringify({profile,...result}));return;
        }
        const readArchitecture=()=>b.call(architecture);
        const state=report.profiles[profile]={};
        await b.until(async()=>{
          const a=state.architecture=await readArchitecture();
          return a.panes.length>=2 && a.maps.FloorTile01 && a.maps.Wall01;
        },'Faltan ventanas visibles o materiales D/N/SRM en '+profile,45000);
        for (const [asset, material] of Object.entries(state.architecture.maps)) {
          assert.deepEqual(material.urls,['D','N','SRM','SRM'].map(channel=>asset+'-'+channel+'-'+material.edge+'.webp'));
          assert([512,1024].includes(material.edge));assert(material.sharedSRM,'SRM duplicado innecesariamente.');
        }
        await b.screenshot('dispatch-architecture-'+profile);
        report.screenshots.push(await photographDispatchDoor(b,profile));
        state.tabletControls=await inspectTabletControls(b,profile);
        if (profile === 'public') await inspectCabTablet(b);
        await openTablet(b);
        report.screenshots.push(await inspectWindow(b,profile));
        const scan=state.scan=await scanProduct(b,{beamScreenshot:profile==='public'});
        assert.equal(scan.selected,scan.expected);assert(scan.units>0);assert(scan.labels>=2);assert.equal(scan.logs,1);
        state.palletCard=await inspectProductCard(b,scan);
        if(scan.screenshot)report.screenshots.push(scan.screenshot);
        try {
          const carton=state.carton=await scanProduct(b,{carton:true});
          assert.equal(carton.selected,carton.expected);assert.equal(carton.units,1);assert.equal(carton.logs,2);
          state.cartonCard=await inspectProductCard(b,carton);
          if(state.palletCard.source==='model'&&state.cartonCard.source==='model'){
            assert.notEqual(state.cartonCard.sha256,state.palletCard.sha256,'La caja conserva la fotografía del pallet completo.');
          }
          await b.screenshot('dispatch-product-card-'+profile);
        } catch(error) {report.errors.push(profile+': '+error.message);}
        const last=state.carton?.selected||scan.selected;
        await b.until(()=>b.evaluate('(window.smartTwinViewer?.context?.demo?.warehouse || window.context?.editor?.demoWarehouse)?.pending.size===0'),'No se confirmó la lectura.');
        await trace(b,scan.selected);await b.screenshot('dispatch-trace-'+profile);
        await click(b,tablet+' [data-wms-close]');
        await openTablet(b);await trace(b,last);
        const navigationStart=await b.evaluate('performance.timeOrigin');
        await b.send('Page.reload',{ignoreCache:true});
        await b.until(()=>b.call(previous=>performance.timeOrigin!==previous&&document.readyState==='complete',navigationStart),'La página de demostración no terminó de recargarse.');
        if(profile==='public' && !await b.evaluate('!!window.smartTwinViewer')) {
          await b.until(()=>b.evaluate('!!window.smartTwinGallery'),'Falta la portada después de recargar.');
          const selector=await b.evaluate("document.querySelector('#gallery')?.getClientRects().length ? '#scene-grid .scene-open' : '#explore-warehouse'");
          await click(b,selector);
        }
        await waitForScene(b,profile);
        await openTablet(b);await trace(b,last);
        state.historyReloaded=true;
        if(profile==='public'){
          state.catalogReceipt=await inspectCatalogReceipt(b,report);
          state.packing=await packScannedBottle(b);
        }
        if(profile==='workspace')state.room=await sharedScope(b,fixture,password,report);
        console.log(JSON.stringify({profile,scanned:scan.selected,labels:scan.labels,panes:state.architecture.panes.length,maps:Object.keys(state.architecture.maps),historyAfterReload:true}));
      });
    }
    const missingTextures=report.responses.filter(row=>/\/(FloorTile01|Wall01)-/.test(row.url)&&row.status>=400);
    assert.deepEqual(missingTextures,[]);assert.deepEqual(report.exceptions,[]);assert.deepEqual(fixture.errors,[]);assert.deepEqual(report.errors,[]);
  } catch(error) {
    report.failure=error.stack;throw error;
  } finally {
    fs.writeFileSync(path.join(output,'dispatch-demo-report'+(only?'-'+only:'')+'.json'),JSON.stringify(report,null,2));
    await fixture.close();
  }
}
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});
