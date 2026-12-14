'use strict';

const THREE = require('three');

// These exact poses were written relative to the two stock supports by older builds.
const legacyLoads = new Map([
  ['custom-public-30', {sku:'DEMO-STOCK-01', source:'custom-public-29', position:[-2.22,-.695,0]}],
  ['custom-public-31', {sku:'DEMO-STOCK-02', source:'custom-public-29', position:[2.22,-.695,0]}],
  ['custom-public-32', {sku:'DEMO-STOCK-03', source:'custom-public-29', position:[-.78,.555,0]}],
  ['custom-public-33', {sku:'DEMO-STOCK-04', source:'custom-public-29', position:[.78,1.805,0]}],
  ['custom-public-63', {sku:'REC-01-P02', source:'custom-public-42', position:[0,-.995,0]}],
  ['custom-public-64', {sku:'REC-01-P01', source:'custom-public-42', position:[0,-.995,1.15]}]
]);
const same = (actual, expected) => Array.isArray(actual) && actual.length === expected.length &&
  expected.every((value, index) => Math.abs(actual[index] - value) < 1e-6);
const unit = [1,1,1], upright = [0,0,0,1];

function repairDocument(document) {
  const hall = document?.rooms?.hall, repairs = new Map();
  if (!Array.isArray(hall?.additions)) return {document, repairs};
  if (!hall.additions.some(row => legacyLoads.has(row.id))) return {document, repairs};
  const records = new Map(hall.additions.map(row => [row.id, row]));
  const additions = hall.additions.map(row => {
    const legacy = legacyLoads.get(row.id);
    if (!legacy || !same(row.position, legacy.position) || !same(row.scale, unit) || !same(row.quaternion, upright)) return row;
    const product = row.behaviors?.find(value => value.type === 'product');
    const source = records.get(legacy.source);
    if (product?.sku !== legacy.sku || product.sourceId !== legacy.source ||
        !source?.behaviors?.some(value => value.type === 'palletQueue') || !same(source.scale, unit) ||
        !same(source.quaternion, upright) || !Array.isArray(source.position) ||
        source.position.length !== 3 || !source.position.every(Number.isFinite)) return row;
    const position = source.position.map((value, index) => value + row.position[index]);
    repairs.set(row.id, {...legacy, authored: position});
    return {...row, position};
  });
  return {document: repairs.size ? {...document, rooms: {...document.rooms, hall: {...hall, additions}}} : document, repairs};
}

function restorePlacements(runtime, repairs) {
  if (!repairs?.size || runtime?.roomId !== 'hall') return 0;
  const storage = runtime.palletQueueRuntime;
  let count = 0;
  for (const [id, repair] of repairs) {
    const record = runtime.records.get(id), source = runtime.records.get(repair.source);
    const object = record?.object, product = runtime.products.get(object);
    // Recover only untouched loads from the damaged snapshot. A load already
    // moved, held or assigned by a participant keeps its current placement.
    if (!product || !record.parent || !source?.components.palletQueue || object.parent !== record.parent || !object.visible ||
        !same(record.position.toArray(), repair.authored) || !same(object.position.toArray(), repair.position) ||
        !same(object.scale.toArray(), unit) || !same(object.quaternion.toArray(), upright) ||
        product.heldBy || product.robotOwnerId || product.robotReservedBy || product.vehicleOwnerId || product.vehicleReservedBy ||
        product.processorOwnerId || product.sourceEntry?.ownerId || product.item?.beltId || product.item?.palletOwnerId ||
        product.packedInto || product.freeMotion) continue;

    record.parent.updateWorldMatrix(true, false);
    const authored = new THREE.Matrix4().compose(record.position, record.quaternion, record.scale)
      .premultiply(record.parent.matrixWorld);
    const center = product.bounds.clone().applyMatrix4(authored).getCenter(new THREE.Vector3());
    const placement = storage.placement(source, product, [], center);
    if (!placement || !same(placement.matrix.elements, authored.elements)) continue;
    const entry = runtime.sourceRuntime.entryForProduct(source, product);
    if (storage.receive(source, entry, true, placement)) count++;
  }
  if (count) runtime.refreshVariables();
  return count;
}

module.exports = (_THREE, simulation) => simulation.palletQueueRuntime.seedAuthoredStock(true);
module.exports.repairDocument = repairDocument;
module.exports.restorePlacements = restorePlacements;
