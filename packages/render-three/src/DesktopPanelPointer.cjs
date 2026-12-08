'use strict';
const THREE = require('three');
const {handle} = require('./SpatialPanelGrip.cjs');

// Desktop look uses pointer lock. Keep a virtual pointer during a drag so
// the panel moves under the mouse while the camera remains still.
module.exports = function bindDesktopPanelPointer(ctx, entries, valid) {
  const canvas = ctx.renderer?.domElement;
  const doc = canvas?.ownerDocument;
  const win = doc?.defaultView;
  if (!win || !ctx.camera) return null;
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
        ndc.x += 2 * event.movementX / rect.width;
        ndc.y -= 2 * event.movementY / rect.height;
      }
    } else ndc.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    ctx.camera.updateWorldMatrix(true,false);
    raycaster.setFromCamera(ndc,ctx.camera);
    return true;
  }
  function down(event) {
    if (drag) return;
    consumeClick = false;
    if (event.button !== 0 || event.target !== canvas || ctx.vrMode || ctx.renderer.xr?.isPresenting || !aim(event,true)) return;
    const controller = ctx.desktopController || ctx.camera;
    let nearest = null, selected = null;
    for (const entry of entries.values()) {
      if (!entry.active || entry.grip.gesture) continue;
      entry.frame.updateWorldMatrix(true,true);
      const hit = raycaster.intersectObjects(entry.planes,false)[0];
      if (hit && (!nearest || hit.distance < nearest.distance) && valid(entry,hit,controller)) {
        nearest = hit;
        selected = entry;
      }
    }
    if (!selected || !handle(nearest.uv)) return;
    controller.userData.spatialPanelRay = raycaster.ray;
    if (!selected.grip.begin(nearest,controller,ctx.camera)) {
      delete controller.userData.spatialPanelRay;
      return;
    }
    drag = {entry:selected,controller,id:event.pointerId,locked:doc.pointerLockElement === canvas};
    consumeClick = true;
    consume(event);
    if (!doc.pointerLockElement) canvas.setPointerCapture?.(drag.id);
  }
  function move(event) {
    if (!drag || drag.id !== event.pointerId) return;
    consume(event);
    if (aim(event,false)) drag.entry.grip.update();
  }
  function end(event) {
    if (!drag || (event?.pointerId != null && drag.id !== event.pointerId)) return;
    const {entry,controller,id} = drag;
    drag = null;
    if (event?.type === 'pointerup') { aim(event,false); consume(event); }
    entry.grip.end(controller,event?.type !== 'pointerup');
    delete controller.userData.spatialPanelRay;
    if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }
  function mouse(event) {
    if (drag || (consumeClick && event.target === canvas && (event.type === 'mouseup' || event.type === 'click'))) {
      consume(event);
      if (event.type === 'click') consumeClick = false;
    }
  }
  function wheel(event) {
    if (!drag) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.getBoundingClientRect().height : 1;
    if (drag.entry.grip.wheel(event.deltaY * unit)) consume(event);
  }
  function lockChange() {
    if (drag?.locked && doc.pointerLockElement !== canvas) end();
  }
  const handlers = {pointerdown:down,pointermove:move,pointerup:end,pointercancel:end,lostpointercapture:end,blur:end,
    mousedown:mouse,mousemove:mouse,mouseup:mouse,click:mouse};
  for (const [name,fn] of Object.entries(handlers)) win.addEventListener(name,fn,true);
  win.addEventListener('wheel',wheel,{capture:true,passive:false});
  doc.addEventListener?.('pointerlockchange',lockChange);
  return () => {
    end();
    win.removeEventListener('wheel',wheel,true);
    doc.removeEventListener?.('pointerlockchange',lockChange);
    for (const [name,fn] of Object.entries(handlers)) win.removeEventListener(name,fn,true);
  };
};
