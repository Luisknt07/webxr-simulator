import * as THREE from 'three';
import {nativeBehavior, declareNativeBehaviors} from '../../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';
import ColorWheel from '../lib/ColorWheel';
import {Area, AreaReactor, AreaChecker, Object3D, BoundingBox, ParentObject3D, DebugHelper} from '../../../../../packages/render-three/ecs/components/index';

var colorWheel;

export function enter(ctx) {
  //ctx.raycontrol.activateState('graffiti');
  if (colorWheel) {
    colorWheel.enter();
  }
}

var material, wall, drawContext;

export function setup(ctx, hall) {
  let lastController, lastPosition, nextStamp = 0, desktopCursor = false;
  const brush = new Image(), tint = document.createElement('canvas'), ink = tint.getContext('2d');
  function setColor(rgb) {
    ctx.editorSprayColor = rgb;
    if (brush.width && brush.height) {
      tint.width = brush.width; tint.height = brush.height;
      ink.drawImage(brush,0,0);
      ink.globalCompositeOperation = 'source-in';
      ink.fillStyle = 'rgb(' + [rgb.r,rgb.g,rgb.b].join(',') + ')';
      ink.fillRect(0,0,tint.width,tint.height);
    }
    for (const {spray} of bindings.values()) {
      if (spray) spray.getObjectByName('spraycolor').material.color.setRGB(rgb.r / 255, rgb.g / 255, rgb.b / 255);
    }
  }

  let area = ctx.world.createEntity();
  area.name = 'area';
  area
    .addComponent(BoundingBox)
    //.addComponent(DebugHelper)
    .addComponent(ParentObject3D, {value: hall})
    .addComponent(Area);

    let component = area.getMutableComponent(BoundingBox);
  component.min.set(-5, 0, 4.4);
  component.max.set(3, 3, 7);

  const bindings = new Map();
  const sprayTemplate = ctx.assets['spray_model'].scene;
  const activeInput = data => !(ctx.vrMode && ctx.studioMenuOpen) && data.enabled !== false && Boolean(data.desktop) !== Boolean(ctx.vrMode);
  const refreshState = () => {
    const painting = Array.from(bindings.values()).some(binding => binding.spray && binding.inside && activeInput(binding.data));
    if (painting && ctx.room === 0) ctx.raycontrol.activateState('graffiti');
    else ctx.raycontrol.deactivateState('graffiti');
  };

  function attachSprayCan(controllerData, binding) {
    let controller = controllerData.controller;
    const handedness = controllerData.inputSource.handedness;
    const sound = new THREE.PositionalAudio(ctx.audioListener);
    sound.setLoop(true);
    sound.name = 'spraySound';
    binding.sound = sound;
    controller.add(sound);
    const audioLoader = new THREE.AudioLoader();
    audioLoader.load("modules/turismo/assets/ogg/spray.ogg", buffer => {
      // Decoding can finish after disconnect, hand preference changes or reuse
      // of the same target-ray Group for another XR input source.
      if (binding.detached || bindings.get(controller) !== binding) return;
      sound.setBuffer(buffer);
    });

    const spray = sprayTemplate.clone(true);
    spray.getObjectByName('spraycan').rotation.y += handedness === 'right' ? Math.PI / 2 : -Math.PI / 2;
    spray.name = 'spray';
    spray.visible = false;
    const sprayTex = ctx.assets['spray_tex'];
    spray.getObjectByName('spraycan').material = new THREE.MeshPhongMaterial({map: sprayTex});
    spray.getObjectByName('spraycolor').material = new THREE.MeshLambertMaterial({color: 0xFF0000});
    const color = ctx.editorSprayColor;
    if (color) spray.getObjectByName('spraycolor').material.color.setRGB(color.r / 255, color.g / 255, color.b / 255);
    const grip=!controllerData.desktop&&controller.userData.gripObject;
    if(grip){
      binding.frame=grip.xrToolFrame||grip;
      // The native can is upright on local Y. Its glTF transform is the
      // former pointer offset, shared by the body and the colour ring.
      for(const name of ['spraycan','spraycolor']){
        const part=spray.getObjectByName(name);
        part.position.set(0,0,0);part.quaternion.set(0,0,0,1);
      }
      binding.frame.add(spray);
    }else controller.add(spray);
    binding.spray = spray; binding.sound = sound;
  }

  function attachColorWheel(controllerData) {
    let controller = controllerData.controller;
    colorWheel = new ColorWheel(ctx, controller, setColor);

    colorWheel.enter();
  }

  function stopSound(sound) {
    // r112 allocates a new AudioBufferSourceNode on each play(). Release
    // the previous source before the next stroke replaces the reference.
    if (!sound?.source) return;
    if (sound.isPlaying) sound.stop();
    sound.disconnect();
    sound.source.onended = null;
    sound.source = null;
  }

  function detachController(controllerData) {
    const binding = bindings.get(controllerData.controller); if (!binding || binding.data !== controllerData) return;
    bindings.delete(controllerData.controller);
    binding.reactor.onExiting(binding.checker);
    binding.detached = true;
    binding.checker.remove();
    if (lastController === controllerData.controller) endStroke();
    if (binding.sound) {
      const sound = binding.sound;
      // r112 creates source only in play(); disconnect() assumes it exists.
      // Panner/gain are connected in the constructor and also need releasing
      // when loading never completed or the sound was never played.
      stopSound(sound);
      if (sound.panner) sound.panner.disconnect();
      if (sound.gain) sound.gain.disconnect();
      sound.buffer = null;
      controllerData.controller.remove(sound);
    }
    if (binding.spray) {
      binding.spray.parent?.remove(binding.spray);
      ['spraycan', 'spraycolor'].forEach(name => binding.spray.getObjectByName(name).material.dispose());
    }
    if (binding.wheel) { binding.wheel.dispose(); if (colorWheel === binding.wheel) colorWheel = null; }
    refreshState();
  }

  function attachController(controllerData) {
    const previous = bindings.get(controllerData.controller);
    if (previous) detachController(previous.data);
    const binding = {data: controllerData, inside: false};
    bindings.set(controllerData.controller, binding);
    const checker = ctx.world.createEntity(); binding.checker = checker;
    checker.editorIsActive = () => activeInput(controllerData);
    if (controllerData.desktop || ctx.raycontrol.matchController(controllerData, "primary")) {
      attachSprayCan(controllerData, binding);
      checker
      .addComponent(AreaChecker)
      .addComponent(Object3D, {value: controllerData.controller})
      .addComponent(AreaReactor, {
        onEntering: entity => {
          if (binding.detached) return;
          binding.inside = true;
          const obj3D = controllerData.controller;
          const model = obj3D.getObjectByName('Scene');
          if (model) model.visible = false;
          binding.spray.visible = !controllerData.desktop || !desktopCursor;
          let raycasterContext = controllerData.raycasterContext;
          if(binding.frame){
            const body=binding.spray.getObjectByName('spraycan');
            obj3D.userData.xrSprayGrip={object:binding.spray,handle:body,shape:'cylinder',handleRadius:.032,profile:'pole',held:true};
            if(raycasterContext){
              binding.frame.add(raycasterContext);
              raycasterContext.position.set(0,.098,-.014);
              raycasterContext.quaternion.set(0,0,0,1);
              obj3D.userData.xrToolRay=raycasterContext;
            }
          }else if (!controllerData.desktop && raycasterContext) {
            raycasterContext.rotation.set(-Math.PI / 2, (controllerData.inputSource.handedness === "right" ? 1 : -1) * Math.PI / 2, 0);
            raycasterContext.position.set(0,-0.015,-0.025);
          }
          ctx.raycontrol.setLineStyle('basic', controllerData);
          refreshState();
        },
        onExiting: entity => {
          if (binding.detached) return;
          binding.inside = false;
          const obj3D = controllerData.controller;
          if (lastController === obj3D) endStroke();
          else stopSound(binding.sound);
          const model = obj3D.getObjectByName('Scene');
          if (model) model.visible = true;
          binding.spray.visible = false;
          let raycasterContext = controllerData.raycasterContext;
          if(binding.frame){
            if(obj3D.userData.xrSprayGrip?.object===binding.spray)delete obj3D.userData.xrSprayGrip;
            if(raycasterContext&&obj3D.userData.xrToolRay===raycasterContext){
              delete obj3D.userData.xrToolRay;
              if(ctx.raycontrol.controllers.includes(controllerData))obj3D.add(raycasterContext);
              else raycasterContext.parent?.remove(raycasterContext);
            }
          }
          if (!controllerData.desktop && raycasterContext) {
            raycasterContext.rotation.set(0,0,0);
            raycasterContext.position.set(0,0,0);
          }
          ctx.raycontrol.setLineStyle('advanced', controllerData);
          refreshState();
        }
      });
    } else {
      attachColorWheel(controllerData);
      binding.wheel = colorWheel;
      checker
      .addComponent(AreaChecker)
      .addComponent(Object3D, {value: controllerData.controller})
      .addComponent(AreaReactor, {
        onEntering: entity => {
          if (binding.detached) return;
          binding.inside = true;
          const obj3D = controllerData.controller;
          const model = obj3D.getObjectByName('Scene'); if (model) model.visible = false;
          obj3D.getObjectByName('ColorWheel').visible = true;
        },
        onExiting: entity => {
          if (binding.detached) return;
          binding.inside = false;
          const obj3D = controllerData.controller;
          const model = obj3D.getObjectByName('Scene'); if (model) model.visible = true;
          obj3D.getObjectByName('ColorWheel').visible = false;
        }
      });
    }
    binding.reactor = checker.getComponent(AreaReactor);
  }
  ctx.raycontrol.addEventListener('controllerConnected', attachController);
  ctx.raycontrol.addEventListener('controllerDisconnected', detachController);
  // BrowserInput installs the desktop/touch ray before the hall assets load.
  for (const data of ctx.raycontrol.controllers || []) attachController(data);
  ctx.raycontrol.addEventListener('handednessChanged', () => {
    const connected = Array.from(bindings.values()).map(binding => binding.data);
    connected.forEach(detachController); connected.forEach(attachController);
  });

  let width = 2048;
  let height = 1024;
  brush.onload = () => setColor(ctx.editorSprayColor || {r:18,g:104,b:181});
  brush.src = "modules/turismo/assets/spray_brush.png";

  var drawingCanvas = document.createElement('canvas');

  drawingCanvas.width = width;
  drawingCanvas.height = height;
  drawContext = drawingCanvas.getContext('2d');
  drawContext.clearRect(0, 0, width, height);
  drawContext.fillStyle = '#fff';
  drawContext.fillRect(0, 0, width, height);

  let map = new THREE.CanvasTexture( drawingCanvas );

  material = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    lightMap: ctx.assets['lightmap_tex'],
    map: map
  });

  wall = hall.getObjectByName('graffiti');
  area.editorSurface = wall;
  area.editorScene = ctx.scene;
  area.editorBehaviorType = 'graffiti';
  declareNativeBehaviors(wall, [{type: 'graffiti', distance: 1, brushSize: 0.2, opacity: 1}]);
  wall.material = material;
  wall.updateWorldMatrix(true, false);
  ctx.editorGraffitiArea = {
    entity: area,
    componentType: BoundingBox,
    wall,
    setShared(shared) {
      const next=shared?null:map;
      if(material.map===next)return;
      lastController=lastPosition=null;
      material.map=next;
      material.needsUpdate=true;
    },
    setColor,
    setDesktopCursor(enabled) {
      if (desktopCursor === enabled) return;
      desktopCursor = enabled;
      for (const binding of bindings.values()) {
        if (binding.data.desktop && binding.spray) binding.spray.visible = binding.inside && !enabled;
      }
    },
    canPaint(hit, controller) {
      const config = nativeBehavior(wall, 'graffiti');
      return !!(config && hit?.uv && reach(hit, controller, config) < 1);
    },
    originalWorldMatrix: wall.matrixWorld.clone(),
    originalBox: new THREE.Box3(component.min.clone(), component.max.clone())
  };

  const normal = new THREE.Vector3(), eye = new THREE.Vector3(), normals = new THREE.Matrix3();
  function reach(hit, controller, config) {
    // A pointer pans across the wall from a fixed eye. Oblique rays get
    // longer at the edges even though the artist hasn't stepped away.
    // The desktop tool is still gated by the wall's ECS interaction area.
    if (controller?.userData?.isDesktop && hit.face && hit.point && ctx.camera) {
      normal.copy(hit.face.normal).applyMatrix3(normals.getNormalMatrix(wall.matrixWorld)).normalize();
      ctx.camera.getWorldPosition(eye).sub(hit.point);
      return Math.abs(eye.dot(normal)) / (2.5 * config.distance);
    }
    return hit.distance / config.distance;
  }

  function endStroke() {
    ctx.studio?.workshop?.endWall?.();
    stopSound(lastController?.getObjectByName('spraySound'));
    lastController = lastPosition = null;
  }

  function paint(hit, controller) {
    const config = nativeBehavior(wall, 'graffiti');
    const ratio = config && hit?.uv ? reach(hit, controller, config) : Infinity;
    if (!(ratio < 1) || !brush.width || controller !== lastController) {
      ctx.studio?.workshop?.endWall?.();
      lastPosition = null;
      return;
    }
    const point = new THREE.Vector2(hit.uv.x * width, (1 - hit.uv.y) * height);
    const previous = lastPosition || point;
    const distance = previous.distanceTo(point);
    if (lastPosition && distance < .01) return;
    const desktop = controller?.userData?.isDesktop;
    const settings=ctx.editorGraffitiArea?.sketch;
    const size = Math.max(1.5 / tint.width, THREE.Math.lerp(.001, config.brushSize, ratio)*(settings?.size??1));
    if(ctx.studio?.room){
      const alpha=(desktop?Math.max(.38,1-ratio):1-ratio)*config.opacity*(settings?.opacity??1);
      ctx.studio.workshop?.wallContact(hit,ctx.editorSprayColor||{r:18,g:104,b:181},size,alpha);
      return;
    }
    // Carry unused travel into the next event. Equal paths deposit equal
    // amounts of paint, even on a high polling rate mouse.
    const spacing = Math.max(.5, tint.width * size * .075);
    if (!lastPosition) nextStamp = 0;
    drawContext.globalAlpha = (desktop ? Math.max(.38, 1 - ratio) : 1 - ratio) * config.opacity * (settings?.opacity??1);
    const deposited = nextStamp <= distance;
    for (; nextStamp <= distance; nextStamp += spacing) {
      const t = distance ? nextStamp / distance : 0;
      drawContext.save();
      drawContext.translate(THREE.Math.lerp(previous.x, point.x, t), THREE.Math.lerp(previous.y, point.y, t));
      drawContext.scale(size, size);
      drawContext.rotate(Math.random() * Math.PI * 2);
      drawContext.drawImage(tint, -tint.width/2, -tint.height/2);
      drawContext.restore();
    }
    nextStamp -= distance;
    lastPosition = point;
    if (deposited) material.map.needsUpdate = true;
  }

  ctx.raycontrol.addState('graffiti', {
    colliderMesh: wall,
    captureSelect: true,
    consumeSelect: true,
    lineStyleOnIntersection: 'basic',
    onHover: (intersection, active, controller) => {
      const config = nativeBehavior(wall, 'graffiti');
      if (!config || !intersection.uv) return;
      if (intersection.actualObject?.material && intersection.actualObject.material.map !== material.map) {
        intersection.actualObject.material.map = material.map;
        intersection.actualObject.material.needsUpdate = true;
      }
      if (active && controller === lastController) paint(intersection, controller);
    },
    onHoverLeave: () => {ctx.studio?.workshop?.endWall?.();lastPosition = null;},
    onSelectStart: (intersection, controller) => {
      if (ctx.studio?.room&&!ctx.studio.workshop?.editable) return;
      if (!ctx.editorGraffitiArea.canPaint(intersection, controller)) return;

      endStroke();
      lastController = controller;
      const sound = controller.getObjectByName('spraySound');
      if (sound && sound.buffer) sound.play();

      paint(intersection, controller);
    },
    onSelectEnd: endStroke,
    onSelectCancel: endStroke
  });
}

export function execute(ctx, delta, time) {
  const binding = ctx.editorGraffitiArea;
  if (!binding) return;
  const config = nativeBehavior(wall, 'graffiti');
  const component = binding.entity.getMutableComponent(BoundingBox);
  if (!config || !wall.visible) { component.min.set(Infinity, Infinity, Infinity); component.max.set(-Infinity, -Infinity, -Infinity); return; }
  wall.updateWorldMatrix(true, false);
  const deltaMatrix = wall.matrixWorld.clone().multiply(new THREE.Matrix4().getInverse(binding.originalWorldMatrix));
  const box = binding.originalBox.clone().applyMatrix4(deltaMatrix).expandByScalar(Math.max(0, config.distance - 1));
  component.min.copy(box.min); component.max.copy(box.max);
}
