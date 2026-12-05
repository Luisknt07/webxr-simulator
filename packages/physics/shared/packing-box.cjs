'use strict';

function isClosed(packing) {
  // Older saved cartons only recorded whether the tape had been applied.
  return Boolean(packing && (packing.closed || packing.sealed));
}

function contactBoxes(T, product) {
  const bounds = product.bounds, inner = product.packing.inner;
  if (isClosed(product.packing)) return [bounds.clone()];
  const {min, max} = bounds;
  return [
    new T.Box3(min.clone(), new T.Vector3(max.x, inner.min.y, max.z)),
    new T.Box3(min.clone(), new T.Vector3(inner.min.x, max.y, max.z)),
    new T.Box3(new T.Vector3(inner.max.x, min.y, min.z), max.clone()),
    new T.Box3(min.clone(), new T.Vector3(max.x, max.y, inner.min.z)),
    new T.Box3(new T.Vector3(min.x, min.y, inner.max.z), max.clone())
  ];
}

module.exports = {isClosed, contactBoxes};
