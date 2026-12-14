'use strict';

const THREE = require('three');
const depthMargin = 1e-5;
const minArea = .02;

function renderedPanels(renderer, scene, camera) {
  const list = scene && renderer.renderLists?.get(scene, camera);
  if (!list) return [];
  const faces = [];
  // The main camera's render list already excludes hidden and culled panels.
  for (const items of [list.opaque, list.transparent]) {
    for (const item of items) {
      const {geometry, material} = item;
      if (geometry?.userData?.spatialPanelOutline && material.colorWrite && material.opacity > .005) faces.push(item);
    }
  }
  return faces;
}

function clip(polygon, distance) {
  if (!polygon.length) return [];
  const points = [];
  let previous = polygon[polygon.length - 1], before = distance(previous);
  for (const point of polygon) {
    const after = distance(point);
    if (before * after < 0) points.push(previous.clone().lerp(point, before / (before - after)));
    if (after >= 0) points.push(point);
    previous = point;
    before = after;
  }
  return points;
}

function area(polygon) {
  let sum = 0, previous = polygon[polygon.length - 1];
  for (const point of polygon) {
    sum += previous.x * point.y - previous.y * point.x;
    previous = point;
  }
  return sum / 2;
}

function edge(a, b, point) {
  return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
}

function subtractConvex(polygon, cover, orientation) {
  const pieces = [];
  let inside = polygon, previous = cover[cover.length - 1];
  for (const point of cover) {
    if (previous.equals(point)) continue;
    const distance = vertex => orientation * edge(previous, point, vertex);
    const outside = clip(inside, vertex => -distance(vertex));
    if (Math.abs(area(outside)) > minArea) pieces.push(outside);
    inside = clip(inside, distance);
    if (Math.abs(area(inside)) <= minArea) return null;
    previous = point;
  }
  return pieces;
}

// Use the same plane projection as the HTML content. A crossing panel only cuts
// out the part physically between the camera and this screen.
function visibleRegions(panel, bounds, viewClip, eye, faces, width, height) {
  if (!faces.length) return undefined;
  const inverse = new THREE.Matrix4().getInverse(panel.matrixWorld);
  const viewer = eye.clone().applyMatrix4(inverse);
  const faceToScreen = new THREE.Matrix4(), inverseFace = new THREE.Matrix4(), localEye = new THREE.Vector3();
  const m = viewClip.elements;
  const near = p => (m[2] + m[3]) * p.x + (m[6] + m[7]) * p.y + (m[10] + m[11]) * p.z + m[14] + m[15];
  const pixelWidth = width / (bounds.max.x - bounds.min.x), pixelHeight = height / (bounds.max.y - bounds.min.y);
  let regions;
  let clipped = false;

  for (const {object, geometry, material} of faces) {
    if (object === panel) continue;
    faceToScreen.multiplyMatrices(inverse, object.matrixWorld);
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const {min, max} = geometry.boundingBox, e = faceToScreen.elements;
    const nearDepth = e[14] + e[2] * (e[2] < 0 ? min.x : max.x) + e[6] * (e[6] < 0 ? min.y : max.y);
    const farDepth = e[14] + e[2] * (e[2] < 0 ? max.x : min.x) + e[6] * (e[6] < 0 ? max.y : min.y);
    if (nearDepth <= depthMargin || farDepth >= viewer.z - depthMargin) continue;
    if (material.side !== THREE.DoubleSide) {
      const world = object.matrixWorld;
      if (world.determinant() === 0) continue;
      localEye.copy(eye).applyMatrix4(inverseFace.getInverse(world));
      if (material.side === THREE.FrontSide ? localEye.z <= 0 : localEye.z >= 0) continue;
    }
    const outline = geometry.userData.spatialPanelOutline
      .map(({x,y}) => new THREE.Vector3(x,y,0).applyMatrix4(faceToScreen));
    const forward = clip(outline, p => p.z - depthMargin);
    const beforeEye = clip(forward, p => viewer.z - depthMargin - p.z);
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    const cover = clip(beforeEye, near).map(point => {
      const scale = viewer.z / (viewer.z - point.z);
      const x = viewer.x + (point.x - viewer.x) * scale;
      const y = viewer.y + (point.y - viewer.y) * scale;
      const u = (x - bounds.min.x) * pixelWidth, v = (bounds.max.y - y) * pixelHeight;
      left = Math.min(left, u); right = Math.max(right, u);
      top = Math.min(top, v); bottom = Math.max(bottom, v);
      return new THREE.Vector2(u, v);
    });
    if (right <= 0 || bottom <= 0 || left >= width || top >= height) continue;
    const projectedArea = area(cover);
    if (Math.abs(projectedArea) <= minArea) continue;
    regions ??= [[new THREE.Vector2(0,0), new THREE.Vector2(width,0), new THREE.Vector2(width,height), new THREE.Vector2(0,height)]];
    const orientation = Math.sign(projectedArea);
    const rest = [];
    for (const region of regions) {
      const pieces = subtractConvex(region, cover, orientation);
      if (pieces) {
        rest.push(...pieces);
        clipped = true;
      } else rest.push(region);
    }
    regions = rest;
    if (!regions.length) break;
  }
  return clipped ? regions : undefined;
}

function clipPath(regions) {
  if (!regions?.length) return '';
  const coordinates = point => Number(point.x.toFixed(2)) + ' ' + Number(point.y.toFixed(2));
  return 'path("' + regions.map(region => 'M' + region.map(coordinates).join('L') + 'Z').join(' ') + '")';
}

function contains(regions, x, y) {
  const cursor = {x,y};
  return !regions || regions.some(region => region.every((point, index) =>
    edge(point, region[(index + 1) % region.length], cursor) >= -1e-6));
}

module.exports = {renderedPanels, visibleRegions, clipPath, contains};
