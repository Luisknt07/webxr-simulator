'use strict';
const THREE = require('three');
const {hitHandle} = require('./SpatialPanelGrip.cjs');
const routers = new WeakMap();

module.exports = function bindDesktopPanelPointer(ctx, entries, valid, buttons) {
  const canvas = ctx.renderer?.domElement;
  const doc = canvas?.ownerDocument;
  const win = doc?.defaultView;
  if (!win || !ctx.camera) return null;
  let register = routers.get(canvas);
  if (!register) {
    register = createRouter(ctx, canvas, doc, win);
    routers.set(canvas, register);
  }
  return register({entries, valid, buttons});
};

// A canvas press has one frontmost surface, even when panels belong to
// different tools. Keep one virtual pointer for dragging under pointer lock.
function createRouter(ctx, canvas, doc, win) {
  const sources = new Set();
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let drag = null, consumeClick = false;
  function consume(event) {
    event.stopImmediatePropagation();
    if (event.cancelable) event.preventDefault();
  }
  function aim(event, initial) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    if (doc.pointerLockElement === canvas) {
      if (initial) ndc.set(0,0);
      else if (event.type === 'pointermove') {
        ndc.x += 2 * (event.movementX || 0) / rect.width;
        ndc.y -= 2 * (event.movementY || 0) / rect.height;
        if (drag?.stroke) ndc.clampScalar(-1,1);
      }
    } else ndc.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    const camera = ctx.camera;
    camera.updateWorldMatrix(true,false);
    raycaster.setFromCamera(ndc,camera);
    return true;
  }
  function hitOn(entry) {
    const visible = entry.planes.filter(plane => {
      for (let object = plane; object; object = object.parent) if (!object.visible) return false;
      plane.updateWorldMatrix(true,false);
      return true;
    });
    return raycaster.intersectObjects(visible,false)[0];
  }
  function nearestPanel() {
    let nearest = null;
    for (const source of sources) {
      for (const entry of source.entries.values()) {
        if (!entry.active) continue;
        const hit = hitOn(entry);
        if (hit && (!nearest || hit.distance < nearest.hit.distance)) nearest = {source, entry, hit};
      }
    }
    return nearest;
  }
  function beginSpace(event,controller,locked) {
    // In space the pen follows the pointer ray, independently of the camera.
    for (const source of sources) {
      const stroke=source.buttons?.space?.(raycaster.ray,event);
      if(!stroke)continue;
      drag={source,controller,id:event.pointerId,locked,stroke,space:true};
      consumeClick=true;consume(event);
      if(!locked)canvas.setPointerCapture?.(event.pointerId);
      break;
    }
  }
  // Notify tool overlays before a panel consumes the event. Coalesced
  // points still drive the stroke, only the newest sample moves the tool.
  function sample(event,position){
    if(event)for(const source of sources)source.buttons?.sample?.(event,position);
  }
  function down(event) {
    sample(event);
    if (drag) return;
    consumeClick = false;
    if (event.target !== canvas || ctx.vrMode || ctx.renderer.xr?.isPresenting) return;
    if (event.button===2 || event.button===0) {
      // In navigation mode an ordinary drag can cross a board or sculpture.
      // Resolve the camera first, before any stroke, grip or panel action.
      for(const source of sources){
        if(event.button===0 && !event.altKey && !source.buttons?.primaryLook?.())continue;
        if(!source.buttons?.canLook?.())continue;
        drag={source,id:event.pointerId,locked:doc.pointerLockElement===canvas,look:true,x:event.clientX,y:event.clientY};
        consumeClick=true;consume(event);
        if(!drag.locked)canvas.setPointerCapture?.(drag.id);
        return;
      }
      if(event.button===2 || event.altKey)return;
    }
    if (event.button !== 0 || !aim(event,true)) return;
    const controller = ctx.desktopController || ctx.camera;
    const target = nearestPanel();
    const locked = doc.pointerLockElement === canvas;
    if (!target || !target.source.valid(target.entry,target.hit,controller)) {
      return beginSpace(event,controller,locked);
    }
    const {source, entry, hit} = target;
    if (entry.grip?.gesture) return;
    const {buttons} = source;
    const stroke = (!locked || buttons?.whenLocked) && buttons?.stroke?.(entry,hit,controller,event);
    let button;
    if (!stroke && entry.grip && hitHandle(hit)) {
      controller.userData.spatialPanelRay = raycaster.ray;
      if (!entry.grip.begin(hit,controller,ctx.camera)) {
        delete controller.userData.spatialPanelRay;
        return;
      }
    } else if (!stroke) {
      if (locked && !buttons?.whenLocked) return;
      button = buttons?.at?.(entry,hit.uv,hit);
      if (!button) return beginSpace(event,controller,locked);
    }
    drag = {source,entry,controller,id:event.pointerId,locked,button,stroke};
    consumeClick = true;
    consume(event);
    if (!doc.pointerLockElement) canvas.setPointerCapture?.(drag.id);
  }
  function move(event) {
    // Locked events have stationary clientX/Y. Draw the tip at the same
    // virtual position that was used to intersect the writing surface.
    const virtual=drag?.locked && drag.stroke && drag.id===event.pointerId;
    if(!virtual)sample(event);
    if(!drag){
      if(event.target===canvas && !ctx.vrMode && !doc.pointerLockElement && ctx.workshopToolActive && aim(event,false)){
        for(const source of sources)source.buttons?.hoverRay?.(raycaster.ray);
      }
      return;
    }
    if(drag.id!==event.pointerId)return;
    consume(event);
    if(drag.look){
      const x=drag.locked?event.movementX:event.clientX-drag.x,y=drag.locked?event.movementY:event.clientY-drag.y;
      drag.x=event.clientX;drag.y=event.clientY;
      if(!ctx.vrMode && drag.source.buttons.canLook())drag.source.buttons.look(x,y,event.pointerType==='touch');
      return;
    }
    if (drag.button) return;
    if(!drag.stroke){if(aim(event,false))drag.entry.grip.update();return;}
    let samples=event.getCoalescedEvents?.();
    if(drag.locked && samples?.length){
      // Process relative deltas once. Some browsers expose only the total.
      let x=0,y=0;
      for(const p of samples){x+=p.movementX;y+=p.movementY;}
      if(samples.length>64 || x!==event.movementX || y!==event.movementY)samples=null;
    }
    for(const point of samples?.length ? samples.slice(-64) : [event]){
      if(!aim(point,false))continue;
      drag.stroke.move(drag.space?raycaster.ray:drag.entry.active?hitOn(drag.entry):null,point);
    }
    if(virtual)sample(event,ndc);
  }
  function end(event) {
    if(event?.type!=='lostpointercapture')sample(event);
    if (!drag || (event?.pointerId != null && drag.id !== event.pointerId)) return;
    const {source,entry,controller,id,button,stroke,space,look} = drag;
    drag = null;
    const released = event?.type === 'pointerup';
    if (released) consume(event);
    if (look) {
      if(canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
      return;
    }
    if (stroke) {
      if (released && (space || entry.active) && aim(event,false)) stroke.move(space?raycaster.ray:hitOn(entry),event);
      stroke.end(!released || (!space && !entry.active));
    } else if (button) {
      if (released && entry.active && aim(event,false)) {
        const target = nearestPanel();
        if (target?.source === source && target.entry === entry) {
          const {hit} = target, {buttons, valid} = source;
          if (valid(entry,hit,controller) && buttons.at(entry,hit.uv,hit) === button) buttons.activate(entry,hit,controller);
        }
      }
    } else {
      if (released && aim(event,false)) entry.grip.update();
      entry.grip.end(controller,!released);
      delete controller.userData.spatialPanelRay;
    }
    if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  function mouse(event) {
    if (drag || (consumeClick && event.target === canvas && (event.type === 'mouseup' || event.type === 'click'))) {
      consume(event);
      if (event.type === 'click') consumeClick = false;
    }
  }
  function wheel(event) {
    if (!drag || drag.button || drag.stroke || drag.look) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.getBoundingClientRect().height : 1;
    if (drag.entry.grip.wheel(event.deltaY * unit)) consume(event);
  }
  function lockChange() {
    if (drag?.locked && doc.pointerLockElement !== canvas) end();
  }
  const handlers = {pointerout:sample,pointerdown:down,pointermove:move,pointerup:end,pointercancel:end,lostpointercapture:end,blur:end,
    mousedown:mouse,mousemove:mouse,mouseup:mouse,click:mouse};
  for (const [name,fn] of Object.entries(handlers)) win.addEventListener(name,fn,true);
  win.addEventListener('wheel',wheel,{capture:true,passive:false});
  doc.addEventListener?.('pointerlockchange',lockChange);
  return source => {
    sources.add(source);
    return () => {
      if (!sources.delete(source)) return;
      if (drag?.source === source) end();
      if (sources.size) return;
      routers.delete(canvas);
      win.removeEventListener('wheel',wheel,true);
      doc.removeEventListener?.('pointerlockchange',lockChange);
      for (const [name,fn] of Object.entries(handlers)) win.removeEventListener(name,fn,true);
    };
  };
}
