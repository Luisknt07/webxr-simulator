import * as THREE from 'three';
import {nativeBehavior, declareNativeBehaviors} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';

const zooms = new WeakMap();
const defaultNormal = new THREE.Vector3(-1, 0, 0), markerNormal = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
const PAINTINGS = ['seurat', 'sorolla', 'bosch', 'degas', 'rembrandt'];
const RATIOS = [1, 1, 0.5, 0.5, 1];
const ZOOMS = [0.4, 0.2, 0.2, 0.4, 0.25];


export function enter(ctx) {
  ctx.raycontrol.activateState('paintings');
}

export function setup(ctx, hall) {
  const zoom = {animation: 0, controller: null};
  zooms.set(ctx, zoom);
  ctx.editorPaintingZoom = (delta, time) => execute(ctx, delta, time);
  for (let i in PAINTINGS) {
    let painting = PAINTINGS[i];
    let mesh = hall.getObjectByName(painting);
    if (!mesh) { continue; }

    let paintingTexture = ctx.assets[`painting_${painting}_tex`];
    mesh.material = new THREE.MeshBasicMaterial({
      map: paintingTexture
    });
    mesh.userData.paintingId = i;
    declareNativeBehaviors(mesh, [{type: 'painting', distance: 3, zoom: ZOOMS[i], ratio: RATIOS[i]}]);
  }

  zoom.widget = new THREE.Mesh(
    new THREE.PlaneGeometry(),
    new THREE.ShaderMaterial({
        uniforms: {
          time: {value: 0},
          tex: {value: null},
          zoomPos: {value: new THREE.Vector2()},
          zoomAmount: {value: 0},
          zoomRatio: {value: 1}
        },
        vertexShader: ctx.shaders.basic_vert,
        fragmentShader: ctx.shaders.zoom_frag,
        transparent: true,
        depthTest: false,
        depthWrite: false
      })
  );
  zoom.widget.geometry.rotateY(-Math.PI / 2);
  zoom.widget.visible = false;

  zoom.icon = new THREE.Mesh(
    new THREE.PlaneGeometry(0.2, 0.2),
    new THREE.MeshBasicMaterial({
      map: ctx.assets['zoomicon_tex'],
      transparent: true
    })
  );
  zoom.icon.geometry.rotateY(-Math.PI / 2);
  zoom.icon.visible = false;

  ctx.scene.add(zoom.icon);
  ctx.scene.add(zoom.widget);

  function hide() {
    zoom.animation = 0;
    zoom.widget.visible = zoom.icon.visible = false;
  }

  function release() {
    zoom.controller = null;
    hide();
  }

  function show(hit, active, controller) {
    const config = nativeBehavior(hit.object, 'painting');
    if (!config || hit.distance > config.distance) return hide();
    const magnify = active && zoom.controller === controller;
    zoom.icon.visible = !magnify;
    zoom.widget.visible = magnify;
    if (!magnify) {
      positionMarker(zoom.icon, hit, .01);
      return;
    }

    const uniforms = zoom.widget.material.uniforms;
    uniforms.tex.value = hit.actualObject?.material?.map || paintingTexture(hit.object);
    uniforms.zoomRatio.value = config.ratio;
    uniforms.zoomAmount.value = config.zoom;
    if (hit.uv) uniforms.zoomPos.value.copy(hit.uv);
    // Keep the original approach animation in front of the viewer at close range.
    positionMarker(zoom.widget, hit, Math.min(.01 + .5 * zoom.animation, hit.distance * .35));
  }

  ctx.raycontrol.addState('paintings', {
    colliderMesh: hall.getObjectByName('paintings'),
    holdSelect: true, captureSelect: true, consumeSelect: true,
    isSelectable: hit => hit.distance <= nativeBehavior(hit.object, 'painting')?.distance,
    onHover: show,
    onHoverLeave: hide,
    onSelectStart(hit, controller) {
      zoom.controller = controller;
      show(hit, true, controller);
    },
    onSelectEnd: release,
    onSelectCancel: release
  });
}

export function execute(ctx, delta, time) {
  const zoom = zooms.get(ctx);
  if (!zoom || zoom.time === time) return;
  zoom.time = time;
  if (zoom.widget.visible) {
    zoom.animation += (1 - zoom.animation) * Math.min(1, delta * 4);
    zoom.widget.material.uniforms.time.value = time;
  }
}

function paintingTexture(object) {
  if (object.userData.editorPaintingTexture) return object.userData.editorPaintingTexture;
  let map = object.material && object.material.map;
  if (!map) object.traverse(child => { if (!map && child.material) map = child.material.map; });
  return map;
}

function positionMarker(marker, hit, distance) {
  const mesh = hit.actualObject || hit.object;
  const normal = hit.face?.normal;
  markerNormal.copy(normal && mesh?.matrixWorld ? normal : defaultNormal);
  if (normal && mesh?.matrixWorld) markerNormal.applyMatrix3(normalMatrix.getNormalMatrix(mesh.matrixWorld)).normalize();
  marker.quaternion.setFromUnitVectors(defaultNormal, markerNormal);
  marker.position.copy(hit.point).addScaledVector(markerNormal, distance);
}
