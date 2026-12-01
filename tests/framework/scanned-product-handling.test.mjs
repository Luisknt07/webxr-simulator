import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const fixture = require('../support/public-demo-fixture.cjs');

test('a scanned bottle stays physical from desktop pickup through placement in the workbench box', () => {
  const f = fixture({manual:true});
  const {runtime, ctx, THREE, built} = f;
  try {
    const hand = ctx.desktopController = new THREE.Group();
    const camera = ctx.camera = new THREE.PerspectiveCamera(65, 16 / 9, .03, 100);
    f.scene.add(camera);
    camera.add(hand);
    hand.userData.isDesktop = true;
    const bottle = runtime.products.get(built.packingUnits[1]);
    const other = runtime.products.get(built.packingUnits[0]);
    const box = runtime.products.get(built.packingBox);
    const center = p => p.bounds.getCenter(new THREE.Vector3()).applyMatrix4(p.object.matrixWorld);
    function aim(point, offset) {
      camera.position.copy(point).add(offset);
      camera.lookAt(point);
      f.scene.updateMatrixWorld(true);
    }
    aim(center(bottle), new THREE.Vector3(0, 3, 1));
    assert.equal(runtime.pickScannedProduct(bottle).ok, false);
    aim(center(bottle), new THREE.Vector3(0, .85, .45));
    const obstacle = new THREE.Mesh(new THREE.BoxBufferGeometry(.5, .05, .5), new THREE.MeshBasicMaterial());
    obstacle.position.copy(camera.position).lerp(center(bottle), .5);
    f.root.add(obstacle);
    f.scene.updateMatrixWorld(true);
    assert.equal(runtime.pickScannedProduct(bottle).ok, false, 'A solid shelf between hand and bottle blocks pickup.');
    f.root.remove(obstacle);
    obstacle.geometry.dispose();
    obstacle.material.dispose();
    const stale = {...bottle};
    assert.equal(runtime.pickScannedProduct(stale).ok, false, 'A removed wrapper cannot take a replacement with the same SKU.');
    const result = runtime.pickScannedProduct(bottle);
    assert.equal(result.ok, true, result.message);
    assert.equal(result.pending, false);
    assert.equal(runtime.held.get(hand), bottle);
    assert.equal(other.heldBy, null);

    // Move across the bench at head height and aim down into the real mouth.
    runtime.updateHeldProducts();
    const opening = box.packing.inner.getCenter(new THREE.Vector3());
    opening.y = box.packing.inner.max.y;
    box.object.localToWorld(opening);
    aim(opening, new THREE.Vector3(0, .90, .20));
    runtime.updateHeldProducts();
    const limit = box.packing.limit;
    box.packing.limit = 0;
    assert.equal(runtime.releaseScannedProduct().ok, false, 'The box is full.');
    assert.equal(runtime.held.get(hand), bottle, 'Retain the bottle for another destination.');
    box.packing.limit = limit;
    const placed = runtime.releaseScannedProduct();
    assert.equal(placed.ok, true, placed.message);
    assert.equal(bottle.packedInto, box);
    assert.equal(box.packing.items.size, 1);
    assert.equal(runtime.held.has(hand), false);
    assert.equal(runtime.releaseScannedProduct().ok, false);
    assert.equal(box.packing.items.size, 1);
    assert.equal(runtime.productMetadata(box).units, 1);

    // Reserve only the scanner hand, even while the WMS display is open.
    ctx.vrMode = true;
    const xr = new THREE.Group(), grip = new THREE.Group();
    f.scene.add(xr, grip);
    xr.position.copy(center(other));
    grip.position.copy(xr.position);
    xr.userData.gripObject = grip;
    const contact = xr.userData.xrHandContact = {valid:true, grasping:true, pinching:true};
    ctx.raycontrol.controllers = [{controller:xr,inputSource:{hand:{}},enabled:true}];
    ctx.warehouseXR = runtime.warehouseTerminal = {opened:true,usesScannerHand:hand=>hand===xr,tryGrabDock:()=>false};
    assert.equal(runtime.manualProducts.request(other, xr, 'pinch'), false);
    runtime.manualProducts.resetHandActivation();
    runtime.warehouseTerminal.usesScannerHand=()=>false;
    runtime.manualProducts.poll();
    assert.equal(runtime.manualProducts.request(other, xr, 'pinch'), false);
    contact.grasping = contact.pinching = false;
    runtime.manualProducts.poll();
    contact.pinching = true;
    assert.equal(runtime.manualProducts.request(other, xr, 'pinch'), true);
    assert.equal(runtime.held.get(xr), other);

    ctx.vrMode = false;
    const pallet = runtime.products.get(built.incomingStock[0]);
    runtime.manualProducts.expose(pallet);
    const member = pallet.sourceEntry.members.find(entry => runtime.manualProducts.accessible(pallet, entry.product));
    const label = {entryId:member.id};
    const unitObject = member.product.object;
    aim(center(member.product), new THREE.Vector3(0, .70, .05));
    const count = pallet.sourceEntry.units;
    assert.equal(runtime.pickScannedProduct(pallet, {entryId:'unknown'}).ok, false);
    const originalPickup = runtime.pickupProduct;
    runtime.pickupProduct = () => true; // Waiting for a room lease.
    assert.equal(runtime.pickScannedProduct(pallet, label).pending, true);
    assert.equal(pallet.sourceEntry.units, count);
    runtime.pickupProduct = originalPickup;
    const carton = runtime.pickScannedProduct(pallet, label);
    assert.equal(carton.ok, true, carton.message);
    assert.equal(runtime.held.get(hand).object, unitObject);
    assert.equal(pallet.sourceEntry.units, count - 1);
  } finally {
    f.close();
  }
});
