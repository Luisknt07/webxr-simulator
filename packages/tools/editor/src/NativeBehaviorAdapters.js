import * as THREE from 'three';
import {Area, BoundingBox} from '../../../render-three/ecs/components/index.js';
import infoMessageCard from '../../../render-three/src/InfoMessageCard.cjs';

// Configuration is JSON; live audio, canvas and controller state stay outside it.
export function nativeBehavior(object, type) {
  const list = object.userData.editorBehaviors || object.userData.editorDefaultBehaviors || [];
  const value = list.find(item => item.type === type);
  return value && value.enabled !== false ? value : null;
}

export function declareNativeBehaviors(object, behaviors, nativeTypes = behaviors.map(value => value.type)) {
  if (!object) return;
  object.userData.editorDefaultBehaviors = behaviors.map(value => Object.assign({enabled: true}, value));
  object.userData.editorNativeBehaviorTypes = nativeTypes;
}

export function queuePortal(context, config) {
  context.goto = config.destination ? {room: config.room, destination: config.destination, ...(config.stopId ? {stopId: config.stopId} : {})} : config.room;
}

function textureOf(object) {
  let map;
  object.traverse(child => {
    if (map || !child.userData.editorVisualOwnerId) return;
    child.traverse(mesh => { if (!map && mesh.material) map = mesh.material.map; });
  });
  if (!map && !object.userData.editorGeometryReplaced) map = object.material && object.material.map;
  if (!map) object.traverse(child => { if (!map && !child.userData.editorGeometryReplaced && child.material) map = child.material.map; });
  return map;
}

export function canvasCard(object, config, camera) {
  return infoMessageCard.mount(object, config, document, camera);
}

export function installNativeBehaviorAdapters(ctx) {
  ctx.editorBehaviorAdapters = Object.assign(ctx.editorBehaviorAdapters || {}, {
    painting(context, object, config) {
      const state = context.raycontrol.states.paintings;
      if (!state) return {};
      const delegate = {
        holdSelect: state.holdSelect, captureSelect: state.captureSelect,
        isSelectable: hit => hit.distance <= config.distance
      };
      ['onHover', 'onHoverLeave', 'onSelectStart', 'onSelectEnd', 'onSelectCancel'].forEach(event => {
        if (state[event]) delegate[event] = (hit, ...args) => {
          // An imported replacement can be a group; the UV still comes from the ray hit.
          const previous = object.userData.editorPaintingTexture;
          object.userData.editorPaintingTexture = textureOf(object);
          try { return state[event]({...hit, actualObject: hit.actualObject || hit.object, object}, ...args); }
          finally { object.userData.editorPaintingTexture = previous; }
        };
      });
      return {state: delegate, execute(delta, time) { if (context.room !== 0) context.editorPaintingZoom?.(delta, time); },
        dispose() { if (state.onHoverLeave) state.onHoverLeave({object}); }};
    },
    graffiti(context, object, config) {
      const entity = context.world && context.world.createEntity();
      let bounds;
      if (entity) {
        entity.editorSurface = object; entity.editorScene = context.scene;
        entity.editorBehaviorType = 'graffiti';
        entity.addComponent(BoundingBox).addComponent(Area); bounds = entity.getMutableComponent(BoundingBox);
      }
      const areaBox = new THREE.Box3();
      const syncArea = () => {
        if (!bounds) return;
        let visible = true, attached = false;
        for (let current = object; current; current = current.parent) {
          if (!current.visible) visible = false;
          if (current === context.scene) attached = true;
        }
        if (visible && attached) { object.updateWorldMatrix(true, true); areaBox.setFromObject(object).expandByScalar(config.distance); }
        else areaBox.makeEmpty();
        bounds.min.copy(areaBox.min); bounds.max.copy(areaBox.max);
      };
      syncArea();
      context.editorGraffitiAdapterUsers = (context.editorGraffitiAdapterUsers || 0) + 1;
      const systems = context.systemsGroup && context.systemsGroup.roomHall;
      if (context.room !== 0 && systems) systems.play();
      const canvas = document.createElement('canvas'); canvas.width = 2048; canvas.height = 1024;
      const draw = canvas.getContext('2d'); draw.fillStyle = '#ffffff'; draw.fillRect(0, 0, canvas.width, canvas.height);
      const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding;
      const materials = [];
      object.traverse(mesh => {
        if (!mesh.isMesh || !mesh.material || mesh.userData.editorGeometryReplaced) return;
        materials.push([mesh, mesh.material]);
        mesh.material = new THREE.MeshBasicMaterial({map: texture, side: THREE.DoubleSide});
      });
      let previous = null, lastController = null;
      const stopSpray = () => {
        if(lastController)context.studio?.workshop?.endWall?.();
        const sound = lastController && lastController.getObjectByName && lastController.getObjectByName('spraySound');
        if (sound && sound.isPlaying) sound.stop();
        lastController = null; previous = null;
      };
      const paint = hit => {
        if (!hit.uv || hit.distance > config.distance){context.studio?.workshop?.endWall?.();return;}
        if(context.studio?.room){
          if(lastController)context.studio.workshop?.wallContact(hit,context.editorSprayColor||{r:0,g:0,b:0},
            config.brushSize*Math.max(.01,hit.distance),config.opacity);
          return;
        }
        const point = new THREE.Vector2(hit.uv.x * canvas.width, (1 - hit.uv.y) * canvas.height);
        const color = context.editorSprayColor || {r: 0, g: 0, b: 0};
        draw.strokeStyle = 'rgb(' + [color.r, color.g, color.b].join(',') + ')';
        draw.lineWidth = Math.max(1, config.brushSize * canvas.width * Math.max(0.01, hit.distance) * 0.15);
        draw.lineCap = draw.lineJoin = 'round'; draw.globalAlpha = config.opacity;
        draw.beginPath(); draw.moveTo(previous ? previous.x : point.x, previous ? previous.y : point.y);
        draw.lineTo(point.x + 0.01, point.y); draw.stroke(); previous = point; texture.needsUpdate = true;
      };
      return {
        state: {
          lineStyleOnIntersection: 'basic',
          onSelectStart(hit, controller) {
            if (hit.distance > config.distance||context.studio?.room&&!context.studio.workshop?.editable) return;
            previous = null; lastController = controller;
            const sound = controller && controller.getObjectByName && controller.getObjectByName('spraySound');
            if (sound && sound.buffer && !sound.isPlaying) sound.play();
            paint(hit);
          },
          onHover(hit, active) { if (active) paint(hit); }, onSelectEnd: stopSpray, onHoverLeave: stopSpray
        },
        execute(){
          syncArea();
          const map=context.studio?.room?null:texture;
          for(const [mesh] of materials)if(mesh.material.map!==map){
            mesh.material.map=map;mesh.material.needsUpdate=true;
          }
        },
        dispose() {
          stopSpray();
          if (entity) entity.remove();
          context.editorGraffitiAdapterUsers = Math.max(0, context.editorGraffitiAdapterUsers - 1);
          if (!context.editorGraffitiAdapterUsers && context.room !== 0 && systems) systems.stop();
          materials.forEach(([mesh, material]) => { mesh.material.dispose(); mesh.material = material; }); texture.dispose();
        }
      };
    },
    note(context, object, config, library) {
      const registry = context.editorXylophone;
      if (!registry) return {};
      registry.addNote(object, config, library);
      return {execute(delta, time) { if (context.room !== 0) registry.tick(context, delta, time); }, dispose() { registry.removeNote(object); }};
    },
    grab(context, object, config) {
      const registry = context.editorXylophone;
      if (!registry) return {};
      registry.addStick(object, config);
      const releaseControls = registry.acquireControls();
      return {execute(delta, time) { if (context.room !== 0) registry.tick(context, delta, time); }, dispose() { registry.removeStick(object); releaseControls(); }};
    },
    info(context, object, config) { return infoMessageCard.create(context, object, config, document); },
    billboard(context, object) {
      const position = new THREE.Vector3();
      const quaternion = object.quaternion.clone();
      return {
        execute() {
          const xr = context.renderer?.xr;
          const camera = context.vrMode && xr?.getCamera ? xr.getCamera(context.camera) : context.camera;
          camera.getWorldPosition(position);
          object.lookAt(position);
        },
        dispose() { object.quaternion.copy(quaternion); }
      };
    },
    news(context, object, config, library) {
      let disposed = false, elapsed = config.interval, index = 0, rows = [], card = null;
      const url = library ? library.getURL(config.url) : "modules/turismo/assets/" + config.url;
      fetch(url).then(response => { if (!response.ok) throw new Error('News'); return response.json(); }).then(data => { if (!disposed && Array.isArray(data)) rows = data; }).catch(() => {});
      return {
        execute(delta) {
          elapsed += delta; if (elapsed < config.interval || !rows.length) return; elapsed = 0;
          const row = rows[index++ % rows.length]; if (card) card.dispose();
          card = canvasCard(object, {title: config.hashtag + ' · ' + (row.author || ''), text: row.message || '', color: '#ffffff', fontSize: 0.05});
        },
        dispose() { disposed = true; if (card) card.dispose(); }
      };
    }
  });
}
