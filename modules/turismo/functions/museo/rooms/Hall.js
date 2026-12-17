import * as THREE from 'three';
import {nativeBehavior, declareNativeBehaviors, queuePortal} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';
import * as panoballs from '../stations/PanoBalls.js';
import * as paintings from '../stations/Paintings.js';
import * as newsticker from '../stations/NewsTicker.js';
import * as xylophone from '../stations/Xylophone.js';
import * as graffiti from '../stations/Graffiti.js';
import * as infopanels from '../stations/InfoPanels.js';
import {separateHallLogo} from '../stations/HallLogo.js';

var
  scene,
  hall,
  teleportFloor,
  doors = [],
  objectMaterials;

function createDoorMaterial(ctx) {
  return new THREE.ShaderMaterial({
    uniforms: {
      time: {value: 0},
      selected: {value: 0},
      tex: {value: ctx.assets['doorfx_tex']}
    },
    vertexShader: ctx.shaders.basic_vert,
    fragmentShader: ctx.shaders.door_frag
  });
}

// In hall.glb the bottom seam is 34.7 mm inside the west wall. Align all
// coincident UV splits with the jamb so sliding along it cannot lift the rig.
function alignWallSeam(wall) {
  const vertices = wall.geometry.attributes.position;
  const corner = new THREE.Vector3(-5.6447, 0, -4.0788).sub(wall.position);
  const point = new THREE.Vector3();
  for (let i = 0; i < vertices.count; i++) {
    if (point.fromBufferAttribute(vertices,i).distanceToSquared(corner) < 1e-6) {
      vertices.setX(i, -5.6794 - wall.position.x);
    }
  }
  vertices.needsUpdate = true;
}

export function setup(ctx) {
  doors = [];
  const assets = ctx.assets;
  scene = new THREE.Object3D();

  // setup hall model

  const hallLightmapTex = assets['lightmap_tex'];
  const skyTex = assets['sky_tex'];
  const cloudsTex = assets['clouds_tex'];
  const foxrTex = assets['foxr_tex'];
  const newstickerTex = assets['newsticker_tex'];
  const mozillamrTex = assets['mozillamr_tex'];

  const hallMaterial = new THREE.MeshBasicMaterial({map: hallLightmapTex});

  objectMaterials = {
    'hall': hallMaterial,
    'screen': new THREE.MeshBasicMaterial({map: newstickerTex}),
    'xylophone': hallMaterial,
    'xylostick-left': hallMaterial,
    'xylostick-right': hallMaterial,
    'xylostickball-left': hallMaterial.clone(),
    'xylostickball-right': hallMaterial.clone(),
    'lightpanels': new THREE.MeshBasicMaterial(),
    'doorA': createDoorMaterial(ctx),
    'doorB': createDoorMaterial(ctx),
    'doorC': createDoorMaterial(ctx),
    'doorD': createDoorMaterial(ctx),
    'sky': new THREE.MeshBasicMaterial({map: skyTex}),
    'clouds': new THREE.MeshBasicMaterial({map: cloudsTex, transparent: true}),
    'foxr': new THREE.MeshBasicMaterial({map: foxrTex, transparent: true}),
    'mozillamr': new THREE.MeshBasicMaterial({map: mozillamrTex, transparent: true}),
  };

  hall = assets['hall_model'].scene;
  hall.traverse(o => {
    if (o.name == 'teleport') {
      teleportFloor = o;
      o.material.visible = false;
      declareNativeBehaviors(o, [{type: 'teleport'}]);
      return;
    } else if (o.name.startsWith('door')) {
      doors.push(o);
      const room = {doorA: 1, doorB: 2, doorC: 3, doorD: 4}[o.name];
      if (room !== undefined) declareNativeBehaviors(o, [{type: 'portal', room, event: 'press', hoverScale: 5}]);
    }

    if (o.type == 'Mesh' && objectMaterials[o.name]) {
      o.material = objectMaterials[o.name];
    }
  });

  alignWallSeam(hall.getObjectByName('hall'));
  separateHallLogo(hall);
  paintings.setup(ctx, hall);
  xylophone.setup(ctx, hall);
  graffiti.setup(ctx, hall);
  newsticker.setup(ctx, hall);
  panoballs.setup(ctx, hall);
  infopanels.setup(hall);

  ctx.raycontrol.addState('teleport', {
    vrOnly: true,
    colliderMesh: teleportFloor,
    isSelectable: (hit, controller) => !ctx.collisionWorld || !controller ||
      !ctx.collisionWorld.rayBlocked(controller.getWorldPosition(new THREE.Vector3()), hit.point, {ignore:[teleportFloor, controller]}),
    onHover: (intersection, active) => {
      if (!nativeBehavior(teleportFloor, 'teleport')) return;
      ctx.teleport.onHover(intersection.point, active);
    },
    onHoverLeave: () => {
      ctx.teleport.onHoverLeave();
    },
    onSelectStart: (intersection, e) => {
      if (!nativeBehavior(teleportFloor, 'teleport')) return;
      ctx.teleport.onSelectStart(e);
    },
    onSelectEnd: (intersection) => {
      if (!nativeBehavior(teleportFloor, 'teleport')) return;
      ctx.teleport.onSelectEnd(intersection.point);
    }
  });

  ctx.raycontrol.addState('doors', {
    colliderMesh: doors,
    onHover: (intersection, active) => {
      const config = nativeBehavior(intersection.object, 'portal');
      if (!config) return;
      const scale = intersection.object.scale;
      scale.z = Math.min(scale.z + 0.05 * (config.hoverScale + 0.5 - scale.z), config.hoverScale);
    },
    onHoverLeave: (intersection) => {
    },
    onSelectStart: (intersection) => {
      const config = nativeBehavior(intersection.object, 'portal');
      if (config && config.event !== 'release') queuePortal(ctx, config);
    },
    onSelectEnd: intersection => {
      const config = nativeBehavior(intersection.object, 'portal');
      if (config && config.event === 'release') queuePortal(ctx, config);
    }
  });

  scene.add(hall);
  ctx.editorRoots.hall = scene;
}

export function enter(ctx) {
  ctx.systemsGroup['roomHall'].play();
  ctx.renderer.setClearColor( 0xC0DFFB );
  ctx.scene.add(scene);

  xylophone.enter(ctx);
  graffiti.enter(ctx);
  ctx.raycontrol.activateState('doors');
  ctx.raycontrol.activateState('teleport');
  paintings.enter(ctx);
  panoballs.enter(ctx);
}

export function exit(ctx) {
  ctx.systemsGroup['roomHall'].stop();
  ctx.scene.remove(scene);

  ctx.raycontrol.deactivateState('doors');
  ctx.raycontrol.deactivateState('teleport');

  xylophone.exit(ctx);
}

export function execute(ctx, delta, time) {
  panoballs.execute(ctx, delta, time);
  paintings.execute(ctx, delta, time);
  xylophone.execute(ctx, delta, time);
  graffiti.execute(ctx, delta, time);
  newsticker.execute(ctx, delta, time);
  updateUniforms(time);

  for (var i = 0; i < doors.length; i++) {
    if (doors[i].scale.z > 1) {
      doors[i].scale.z = Math.max(doors[i].scale.z - delta * doors[i].scale.z, 1);
    }
  }

}

function updateUniforms(time) {
  objectMaterials.doorA.uniforms.time.value = time;
  objectMaterials.doorB.uniforms.time.value = time;
  objectMaterials.doorC.uniforms.time.value = time;
  objectMaterials.doorD.uniforms.time.value = time;
  objectMaterials.doorD.uniforms.selected.value = 1; //test
  panoballs.updateUniforms(time);
}
