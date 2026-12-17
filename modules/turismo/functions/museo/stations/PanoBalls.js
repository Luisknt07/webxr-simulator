import * as THREE from 'three';
import {nativeBehavior, declareNativeBehaviors, queuePortal} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';

let panoBalls = [];

// Keep the stereo portal on its own plinth. Stagger the five panorama
// portals around the second plinth's anchor, retaining their original IDs.
const slots = [null, [-.23, 0], [.46, -.44], [0, -.44], [.23, 0], [-.46, -.44]];

export function enter(ctx) {
  ctx.raycontrol.activateState('panoballs');
}

export function setup(ctx, hall) {
  panoBalls = [];
  const panoballsParent = new THREE.Object3D();
  const assets = ctx.assets;

  const panoGeo = new THREE.SphereBufferGeometry(0.15, 30, 20);

  const anchor = hall.getObjectByName('panoball2').position;
  for (let i = 0; i < slots.length; i++) {
    let asset = assets[`pano${i + 1}small`];
    var ball = new THREE.Mesh(
      panoGeo,
      new THREE.ShaderMaterial({
        uniforms: {
          time: {value: 0},
          tex: {value: asset},
          texfx: {value: assets['panoballfx_tex']},
          selected: {value: 0}
        },
        vertexShader: ctx.shaders.panoball_vert,
        fragmentShader: ctx.shaders.panoball_frag,
        side: THREE.BackSide,
      })
    );
    ball.rotation.set(Math.PI, 0, 0);
    ball.name = 'Portal panorámico ' + (i + 1);
    if (slots[i]) ball.position.set(anchor.x + slots[i][0], anchor.y + slots[i][1], anchor.z);
    else ball.position.copy(hall.getObjectByName('panoball1').position);
    ball.userData.floatY = ball.position.y;
    ball.userData.panoId = 4 + i;
    ball.userData.selected = 0;
    declareNativeBehaviors(ball, [{type: 'portal', room: 4 + i, event: 'release', hoverScale: 1}, {type: 'float', amplitude: 0.02, speed: 3}]);

    panoBalls.push(ball);
    panoballsParent.add(ball);
  }

  hall.add(panoballsParent);

  ctx.raycontrol.addState('panoballs', {
    colliderMesh: panoballsParent,
    onHover: (intersection, active, controller) => {
      if (!nativeBehavior(intersection.object, 'portal')) return;
      panoBalls.forEach(panoBall => panoBall.userData.selected = 0);
      intersection.object.userData.selected = 1;
    },
    onHoverLeave: (intersection) => {
      intersection.object.userData.selected = 0;
    },
    onSelectEnd: (intersection) => {
      const config = nativeBehavior(intersection.object, 'portal');
      if (config && config.event === 'release') queuePortal(ctx, config);
      intersection.object.userData.selected = 0;
    },
    onSelectStart: intersection => {
      const config = nativeBehavior(intersection.object, 'portal');
      if (config && config.event !== 'release') queuePortal(ctx, config);
    }
  });
}

export function execute(ctx, delta, time) {
  for (let i = 0; i < panoBalls.length; i++) {
    const ball = panoBalls[i];
    const config = nativeBehavior(ball, 'float');
    ball.position.y = ball.userData.floatY + (config ? Math.cos(i + time * config.speed) * config.amplitude : 0);
  }
}

export function updateUniforms(time) {
  for (let i = 0; i < panoBalls.length; i++) {
    panoBalls[i].material.uniforms.time.value = i + time;
    panoBalls[i].material.uniforms.selected.value +=
      (panoBalls[i].userData.selected - panoBalls[i].material.uniforms.selected.value) * 0.1;
  }
}
