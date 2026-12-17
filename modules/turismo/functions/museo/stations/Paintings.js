import * as THREE from 'three';
import {nativeBehavior, declareNativeBehaviors} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';

var paintings;
var zoom = {object: null, widget: null, controller: null, animation: 0, icon: null};
const defaultNormal = new THREE.Vector3(-1, 0, 0), markerNormal = new THREE.Vector3(), normalMatrix = new THREE.Matrix3();
const PAINTINGS = ['seurat', 'sorolla', 'bosch', 'degas', 'rembrandt'];
const RATIOS = [1, 1, 0.5, 0.5, 1];
const ZOOMS = [0.4, 0.2, 0.2, 0.4, 0.25];


export function enter(ctx) {
  ctx.raycontrol.activateState('paintings');
}

export function setup(ctx, hall) {
  zoom.object = zoom.painting = zoom.controller = null; zoom.animation = 0;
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

  paintings = hall.getObjectByName('paintings');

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
      //side: THREE.DoubleSide
    })
  );
  zoom.icon.geometry.rotateY(-Math.PI / 2);
  zoom.icon.visible = false;

  ctx.scene.add(zoom.icon);
  ctx.scene.add(zoom.widget);

  ctx.raycontrol.addState('paintings', {
    colliderMesh: hall.getObjectByName('paintings'),
    onHover: (intersection, active, controller) => {
      const config = nativeBehavior(intersection.object, 'painting');
      if (!config || intersection.distance > config.distance) { return; }
      if (active) {
        zoom.painting = intersection.object;
        zoom.controller = controller;
        zoom.widget.material.uniforms.tex.value = intersection.actualObject && intersection.actualObject.material && intersection.actualObject.material.map || paintingTexture(zoom.painting);
        zoom.widget.material.uniforms.zoomRatio.value = config.ratio;
        zoom.widget.visible = true;
        refreshZoomUV(intersection);
      } else {
        zoom.icon.visible = true;
        positionMarker(zoom.icon, intersection, .01);
      }
    },
    onHoverLeave: (intersection) => {
      zoom.painting = null;
      zoom.animation = 0;
      zoom.widget.visible = false;
      zoom.icon.visible = false;
    },
    onSelectStart: (intersection, controller) => {
      const config = nativeBehavior(intersection.object, 'painting');
      if (config && intersection.distance < config.distance) {
        zoom.painting = intersection.object;
        zoom.controller = controller;
        zoom.widget.material.uniforms.tex.value = intersection.actualObject && intersection.actualObject.material && intersection.actualObject.material.map || paintingTexture(zoom.painting);
        zoom.widget.material.uniforms.zoomRatio.value = config.ratio;
        zoom.widget.visible = true;
        zoom.icon.visible = false;
        refreshZoomUV(intersection);
      }
    },
    onSelectEnd: (intersection) => {
      zoom.painting = null;
      zoom.animation = 0;
      zoom.widget.visible = false;
    }
  });
}

export function execute(ctx, delta, time) {
  if (zoom.time === time) return;
  zoom.time = time;
  if (zoom.painting) {
      if (zoom.animation < 1) {
        zoom.animation += (1 - zoom.animation) * delta * 4.0;
      }
    zoom.widget.material.uniforms.time.value = time;
  }
}

var minUV = new THREE.Vector2();
var maxUV = new THREE.Vector2();

function paintingTexture(object) {
  if (object.userData.editorPaintingTexture) return object.userData.editorPaintingTexture;
  let map = object.material && object.material.map;
  if (!map) object.traverse(child => { if (!map && child.material) map = child.material.map; });
  return map;
}

function refreshZoomUV(hit) {
  positionMarker(zoom.widget, hit, .01 + .5 * zoom.animation);

  const uvs = zoom.widget.geometry.faceVertexUvs[0];
  if (hit.uv) zoom.widget.material.uniforms.zoomPos.value.copy(hit.uv);
  const config = nativeBehavior(hit.object, 'painting');
  zoom.widget.material.uniforms.zoomAmount.value = config ? config.zoom : 0;
}

function positionMarker(marker, hit, distance) {
  const mesh = hit.actualObject || hit.object;
  const normal = hit.face?.normal;
  markerNormal.copy(normal && mesh?.matrixWorld ? normal : defaultNormal);
  if (normal && mesh?.matrixWorld) markerNormal.applyMatrix3(normalMatrix.getNormalMatrix(mesh.matrixWorld)).normalize();
  marker.quaternion.setFromUnitVectors(defaultNormal, markerNormal);
  marker.position.copy(hit.point).addScaledVector(markerNormal, distance);
}
