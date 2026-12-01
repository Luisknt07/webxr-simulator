'use strict';

// This probe runs inside the production browser after normal pickup, before release.
module.exports = function inspectPackingGuidance() {
  const ctx = window.smartTwinViewer?.context || window.context;
  const terminal = ctx.editor?.demoWarehouse || ctx.demo.warehouse, runtime = terminal.runtime;
  const bottle = [...runtime.products.values()].find(p => p.record?.components.product?.config.sku === 'PACK-BOTTLE-2');
  const box = [...runtime.products.values()].find(p => p.record?.components.product?.config.sku === 'PACK-BOX');
  const feedback = runtime.productFeedback, entry = feedback.bindings.get(bottle.object);
  if (!bottle.heldBy || entry?.placement?.target !== box.object || !entry.destination?.visible) {
    const boxId=box.record.id,challenge=runtime.packingChallenge;
    const target=entry?.placement?.target;
    const candidates=[...runtime.products.values()].filter(product=>product.packing).map(product=>({
      sku:product.record?.components.product?.config.sku,allowed:challenge.allowsUnit(product,bottle),
      near:runtime.manualProducts.packPlan(bottle,1.6,product)?.distance
    }));
    throw Error('La guía de destino debe estar activa mientras se lleva la botella a la caja. '+JSON.stringify({
      boxId,held:!!bottle.heldBy,guideTarget:target?.userData?.editorId,kind:entry?.placement?.kind,
      destinationVisible:!!entry?.destination?.visible,phase:challenge.attempt?.phase,
      bottleId:bottle.record.id,registered:challenge.attempt?.scanned, candidates
    }));
  }
  const camera = ctx.camera, canvas = ctx.renderer.domElement.getBoundingClientRect();
  ctx.scene.updateMatrixWorld(true);
  const vector = () => camera.position.clone();
  function projectedRect(points) {
    const projected = points.map(point => point.project(camera));
    if (projected.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.z < -1 || p.z > 1)) {
      throw Error('La cámara de prueba perdió la mesa de embalaje.');
    }
    const xs = projected.map(p => canvas.left + (1 + p.x) * canvas.width / 2);
    const ys = projected.map(p => canvas.top + (1 - p.y) * canvas.height / 2);
    return {left:Math.min(...xs), right:Math.max(...xs), top:Math.min(...ys), bottom:Math.max(...ys)};
  }
  function productRect(product, bounds, mouthOnly) {
    const points = [];
    for (const x of [bounds.min.x, bounds.max.x]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        for (const y of mouthOnly ? [bounds.max.y] : [bounds.min.y, bounds.max.y]) {
          points.push(product.object.localToWorld(vector().set(x,y,z)));
        }
      }
    }
    return projectedRect(points);
  }
  const opening = productRect(box, box.packing.inner, true);
  const unit = productRect(bottle, bottle.bounds, false);
  for (const target of [opening, unit]) {
    if (target.left < canvas.left || target.right > canvas.right || target.top < canvas.top || target.bottom > canvas.bottom) {
      throw Error('La toma de prueba debe mostrar la botella y toda la abertura de la caja.');
    }
  }
  const x = canvas.left + canvas.width / 2, y = canvas.top + canvas.height / 2;
  const sight = {left:x-12, right:x+12, top:y-12, bottom:y+12};
  const instructions = [];
  const labels = [];
  const hint = feedback.placementHint(bottle.object);
  let displayed = '';
  feedback.root.traverseVisible(node => { if (node.name === 'Instrucción de colocación' && node.isSprite) labels.push(node); });
  if (ctx.vrMode) {
    if (labels.length !== 1) throw Error('Debe haber una sola indicación visible dentro del visor.');
    displayed = feedback.xrHint?.text || '';
    const sprite = labels[0], center = sprite.getWorldPosition(vector()), scale = sprite.getWorldScale(vector());
    const right = vector().setFromMatrixColumn(camera.matrixWorld,0).normalize();
    const up = vector().setFromMatrixColumn(camera.matrixWorld,1).normalize();
    const points = [];
    for (const u of [0,1]) for (const v of [0,1]) {
      points.push(center.clone().addScaledVector(right,(u-sprite.center.x)*scale.x).addScaledVector(up,(v-sprite.center.y)*scale.y));
    }
    instructions.push(projectedRect(points));
  } else {
    if (labels.length) throw Error('Hay una instrucción 3D flotando sobre el puesto de embalaje en escritorio.');
    for (const panel of document.querySelectorAll('.st-wms-hand-controls,.st-product-placement')) {
      if (!panel.getClientRects().length) continue;
      displayed = (panel.querySelector('[role=status],strong') || panel).textContent;
      instructions.push(panel.getBoundingClientRect());
    }
    if (instructions.length !== 1) throw Error('El escritorio debe mostrar una sola indicación de colocación.');
    if (document.querySelector('.studio-context')?.getClientRects().length) throw Error('El aviso genérico de interacción sigue visible durante el embalaje.');
  }
  for (const note of instructions) {
    if (note.left < canvas.left-1 || note.top < canvas.top-1 || note.right > canvas.right+1 || note.bottom > canvas.bottom+1) {
      throw Error('La indicación se recorta en el borde de la vista.');
    }
    for (const [name, rect] of Object.entries({abertura:opening, botella:unit, mira:sight})) {
      if (rect.left < note.right && rect.right > note.left && rect.top < note.bottom && rect.bottom > note.top) {
        throw Error('El aviso de colocación se superpone a '+name+'.');
      }
    }
  }
  const note = instructions[0];
  const coordinates = rect => [rect.left,rect.top,rect.right,rect.bottom].map(Math.round);
  const physics = {holder:bottle.heldBy.name || bottle.heldBy.type, remote:!!bottle.heldBy.userData.sharedRemoteGrab,
    localGrip:runtime.held.get(bottle.heldBy)===bottle, taskProduct:terminal.handTask?.product===bottle,
    canPack:runtime.manualProducts.packPlan(bottle)?.parent===box, snapped:!!entry.placement.snapped, hint:hint?.text, displayed};
  return {instruction:coordinates(note), opening:coordinates(opening), bottle:coordinates(unit), reticle:coordinates(sight), physics};
};
