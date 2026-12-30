import museum from '../../../modules/turismo/functions/museo/public-assets.cjs';
import * as THREE from 'three';
import {createHost} from '../../../packages/core/index.js';
import {workspaceModule} from '../../../modules/logistica-industrial/application/workspace.js';
import {bindSceneFeatures} from '../../../packages/voice-assistant/SceneFeatures.js';
import {createVoiceModule} from '../../../packages/voice-assistant/index.js';
import {voicePort} from '../../../modules/logistica-industrial/integrations/VoiceAssistantBridge.js';
import {createAssistantModule} from '../../../packages/assistant-core/module.js';
import {assistantPort} from '../../../modules/logistica-industrial/integrations/AssistantExperience.js';
import ProjectModuleManager from '../../../packages/tools/editor/src/ProjectModuleManager.js';
import {catalog as projectModuleCatalog,defaultFunctions as projectModuleDefaults} from '../../../data/build/workspace-catalog.mjs';

function projectModulesFor(editor){
  const layer=new THREE.Group();layer.name='Contenido de módulos del proyecto';editor.hooks.renderScene.add(layer);
  const manager=new ProjectModuleManager(editor,{catalog:projectModuleCatalog,defaultFunctions:projectModuleDefaults,grants:['platform.scene'],ports:{'platform.scene':Object.freeze({scene:layer,root:layer,renderer:editor.ctx.renderer,camera:editor.ctx.camera,cameraRig:editor.ctx.cameraRig})},onFilterChanged:()=>editor.applyModuleFilter().catch(error=>editor.toast(error.message))});
  manager.graphicsLayer=layer;const dispose=manager.dispose.bind(manager);
  manager.dispose=async()=>{try{await dispose();}finally{if(layer.parent)layer.parent.remove(layer);}};
  return manager;
}
import SmoothPointerLockControls from '../../../packages/render-three/src/SmoothPointerLockControls.js';
import AdaptiveGraphics from '../../../packages/render-three/src/AdaptiveGraphics.js';
import PreparedMaterialTextures from '../../../packages/render-three/src/PreparedMaterialTextures.js';
import MobileNavigation from '../../../packages/render-three/src/MobileNavigation.js';
import {touchRadians} from '../../../packages/render-three/src/TouchSticks.mjs';
import NativeTextureAI from '../../../packages/tools/ai/src/NativeTextureAI.js';
import NativeMaterialAI from '../../../packages/tools/ai/src/NativeMaterialAI.js';
import {updateXRIndicator} from '../../../packages/scene-capture/XRCapture.js';
import XRMirror from '../../../packages/render-three/src/XRMirror.js';
import XRLocomotion from '../../../packages/render-three/src/XRLocomotion.js';
import {createXRGrip, updateXRGrip, disposeXRGrip} from '../../../packages/render-three/src/XRGripTracking.js';

import {VRButton} from '../../../packages/render-three/src/VRButton.js';
import {loadAssets} from '../../../packages/render-three/src/assetManager.js';
import RoomAssets from '../../../packages/render-three/src/RoomAssets.js';
import RoomNavigation from '../../../packages/render-three/src/RoomNavigation.js';
import RoomTransition from '../../../packages/render-three/src/RoomTransition.js';

// ECSY
import { World } from 'ecsy';
import { SDFTextSystem } from '../../../packages/render-three/ecs/systems/SDFTextSystem.js';
import { DebugHelperSystem } from '../../../packages/render-three/ecs/systems/DebugHelperSystem.js';
import { AreaCheckerSystem } from '../../../packages/render-three/ecs/systems/AreaCheckerSystem.js';
import { ControllersSystem } from '../../../packages/render-three/ecs/systems/ControllersSystem.js';
import HierarchySystem from '../../../packages/render-three/ecs/systems/HierarchySystem.js';
import TransformSystem from '../../../packages/render-three/ecs/systems/TransformSystem.js';
import BillboardSystem from '../../../packages/render-three/ecs/systems/BillboardSystem.js';

import SystemsGroup from '../../../packages/render-three/ecs/systems/SystemsGroup.js';

import assets from '../../../modules/turismo/functions/museo/assets.js';

import { Text, Object3D, AreaChecker } from '../../../packages/render-three/ecs/components/index.js';

import RayControl from '../../../packages/render-three/src/RayControl.js';
import Teleport from '../../../packages/render-three/src/Teleport.js';
import SceneEditor from '../../../packages/tools/editor/src/SceneEditor.js';
import {syncWorkspaceDemoWarehouse} from '../../../projects/smarttwin/DemoWarehouseTerminal.js';
import DemoMissions from '../../../projects/smarttwin/DemoMissions.js';
import StudioExperience from '../studio/StudioExperience.js';
import ProjectWorkspaceTabs from '../../../packages/tools/editor/src/ProjectWorkspaceTabs.js';
import SceneCreationDialog from '../../../packages/tools/editor/src/SceneCreationDialog.js';
import SceneGuideChat from '../../../packages/tools/editor/src/SceneGuideChat.js';
import MonitorWidgetTools from '../../../packages/tools/editor/src/MonitorWidgetTools.js';
import SceneEntities from '../../../packages/render-three/world/SceneEntities.js';
import ConveyorViewer from '../../../modules/logistica-industrial/functions/bandas/runtime/ConveyorViewer.js';
import studioSchema from '../../../packages/project-model/shared/studio-document.js';

import ProjectPanoramas from '../../../modules/turismo/functions/museo/ProjectPanoramas.js';
import * as roomHall from '../../../modules/turismo/functions/museo/rooms/Hall.js';
import * as roomPanorama from '../../../modules/turismo/functions/museo/rooms/Panorama.js';
import * as roomPanoramaStereo from '../../../modules/turismo/functions/museo/rooms/PanoramaStereo.js';
import * as roomPhotogrammetryObject from '../../../modules/turismo/functions/museo/rooms/PhotogrammetryObject.js';
import * as roomVertigo from '../../../modules/turismo/functions/museo/rooms/Vertigo.js';
import * as roomSound from '../../../modules/turismo/functions/museo/rooms/Sound.js';

import {shaders} from '../../../packages/render-three/src/shaders.js';

import WebXRPolyfill from 'webxr-polyfill';
const polyfill = new WebXRPolyfill();

var clock = new THREE.Clock();

var scene, parent, renderer, camera, controls, context = {};
var raycontrol, teleport, controllers = [];
var desktopController, desktopControllerData;
let desktopVehicleAtMouseDown = null;
let tabletCanvasPress = null;
var keyboardState = {};
let roomNavigation;
let suspendedRoom;
const keyboardMoveSpeed = 3;
let lastVRCollisionPosition = null;
let lastRenderWorkMs;

function resetCollisionPose() {
  lastVRCollisionPosition = null;
}

function keepRoomOnVREntry(editor, roomId) {
  if (!editor) return false;
  const document = editor.document || {};
  return Boolean(editor.currentProject || studioSchema.hasSceneContent(document, roomId) ||
    (document.studio && document.studio.scenes || []).some(scene => scene.id === roomId));
}

function canStartVR() {
  const editor = context.editor;
  if (context.graphics?.lost || context.renderer?.getContext?.()?.isContextLost?.()) {
    return 'Espera a que el navegador recupere la imagen para entrar en RV.';
  }
  if (context.roomTransition || editor && (editor.loadingProject || editor.busy || editor.importingFiles ||
    editor.pastingObject || editor.creatingScene || editor.pendingEdits || editor.document &&
    (editor.document.loading || editor.document.transaction) || editor.transform && editor.transform.dragging)) {
    if (editor && editor.toast) editor.toast('Espera a que termine la operación actual antes de entrar en VR.');
    return 'Espera a que termine la operación actual antes de entrar en VR.';
  }
  context.xrEntryPending = true;
  if (context.nativeTextureAI) context.nativeTextureAI.suspend('vr-entry');
  return true;
}

function setVRFloorOffset(inVR, referenceSpaceType, reset = false) {
  const previous = reset ? 0 : context.xrLocalFloorOffset || 0;
  const next = inVR && referenceSpaceType === 'local' ? 1.6 : 0;
  context.cameraRig.position.y += next - previous;
  context.xrLocalFloorOffset = next;
}

var listener;

var rooms = [
  roomHall,
  roomSound,
  roomPhotogrammetryObject,
  roomVertigo,
  roomPanoramaStereo,
  roomPanorama,
  roomPanorama,
  roomPanorama,
  roomPanorama,
  roomPanorama,
];

const roomNames = [
  'hall',
  'sound',
  'photogrammetry',
  'vertigo',
  'panoramastereo',
  'panorama1',
  'panorama2',
  'panorama3',
  'panorama4',
  'panorama5',
];

const urlObject = new URL(window.location);
const roomName = urlObject.searchParams.get('room');
context.room = roomNames.indexOf(roomName) !== -1 ? roomNames.indexOf(roomName) : 0;
// console.log(`Current room "${roomNames[context.room]}", ${context.room}`);
const debug = urlObject.searchParams.has('debug');
const handedness = urlObject.searchParams.has('handedness') ? urlObject.searchParams.get('handedness') : "right";

// Target positions when moving from one room to another
const targetPositions = {
  hall: {
    sound: new THREE.Vector3(0, 0, 0),
    photogrammetry: new THREE.Vector3(1, 0, 0),
    vertigo: new THREE.Vector3(0, 0, 0)
  },
  photogrammetry: {
    hall: new THREE.Vector3(-3.6, 0, 2.8)
  },
  sound: {
    hall: new THREE.Vector3(4.4, 0, 4.8)
  },
  vertigo: {
    hall: new THREE.Vector3(-1.8, 0, -5)
  }
};

const desktopPortalSpawns = {
  hall: {
    sound: {x: 0.4, z: 3, yaw: Math.PI},
    photogrammetry: {x: 1.5, z: 0, yaw: Math.PI / 2},
    vertigo: {x: 0, z: 0, yaw: 0},
    panoramastereo: {x: 0, z: 0, yaw: 0},
    panorama1: {x: 0, z: 0, yaw: 0},
    panorama2: {x: 0, z: 0, yaw: 0},
    panorama3: {x: 0, z: 0, yaw: 0},
    panorama4: {x: 0, z: 0, yaw: 0},
    panorama5: {x: 0, z: 0, yaw: 0}
  },
  sound: {
    hall: {x: 4.4, z: 4.8, yaw: 0}
  },
  photogrammetry: {
    hall: {x: -3.6, z: 2.8, yaw: -Math.PI / 2}
  },
  vertigo: {
    hall: {x: -1.8, z: -5, yaw: Math.PI}
  },
  panoramastereo: {
    hall: {x: 0, z: 2, yaw: 0}
  },
  panorama1: {
    hall: {x: 0, z: 2, yaw: 0}
  },
  panorama2: {
    hall: {x: 0, z: 2, yaw: 0}
  },
  panorama3: {
    hall: {x: 0, z: 2, yaw: 0}
  },
  panorama4: {
    hall: {x: 0, z: 2, yaw: 0}
  },
  panorama5: {
    hall: {x: 0, z: 2, yaw: 0}
  }
};

function gotoRoom(request) {
  const room = typeof request === 'number' ? request : request?.room;
  const destination = typeof request === 'object' && request?.destination;
  const roomId = roomNames[room];
  if (!roomId) return Promise.resolve(false);
  if (context.studio && context.studio.room && (room !== context.room || destination === 'original')) {
    if(destination !== 'project' && context.projectPanoramas?.openPortal(room))return Promise.resolve(true);
    context.studio.message('Sal de la sala compartida antes de explorar otro escenario.');
    return Promise.resolve(false);
  }
  const access = context.editor?.accessView;
  if (!access || (destination !== 'original' && access.canVisit(roomId))) {
    const transition = roomNavigation.go(room);
    if (destination !== 'project' || context.editor?.active) return transition;
    const version = context.editor?.projectGeneration;
    return transition.then(entered => {
      if (entered && context.editor?.projectGeneration === version && context.editor?.roomId === roomId)
        context.projectPanoramas?.enterProjectLevel(roomId, request.stopId);
      return entered;
    });
  }
  if (destination === 'project') {
    context.studio?.message('El portal necesita un nivel de destino dentro del proyecto. Configúralo en el Inspector.');
    return Promise.resolve(false);
  }
  return access.visitOriginalRoom(roomId, destination === 'original').then(visited => {
    if (!visited) context.studio?.message('El destino del portal no está disponible en esta sesión.');
    return visited;
  }).catch(error => {
    context.studio?.message(error.message || 'No se pudo abrir el destino del portal.');
    return false;
  });
}

function commitRoomChange(room) {
  if (!suspendedRoom) suspendRoomChange();
  else if (suspendedRoom.entered) rooms[suspendedRoom.enteredRoom].exit(context);
  raycontrol.deactivateAll();

  const prevRoom = roomNames[context.room];
  const nextRoom = roomNames[room];
  const desktopSpawn = desktopPortalSpawns[prevRoom] &&
    desktopPortalSpawns[prevRoom][nextRoom];

  if (!context.vrMode && desktopSpawn) {
    context.camera.position.set(0, 1.6, 0);
    context.camera.rotation.set(0, desktopSpawn.yaw, 0);
    context.cameraRig.position.set(desktopSpawn.x, 0, desktopSpawn.z);
  } else if (targetPositions[prevRoom] && targetPositions[prevRoom][nextRoom]) {
    let deltaPosition = new THREE.Vector3();
    const targetPosition = targetPositions[prevRoom][nextRoom];
    var camera = renderer.xr.getCamera(context.camera);

    deltaPosition.x = camera.position.x - targetPosition.x;
    deltaPosition.z = camera.position.z - targetPosition.z;

    context.cameraRig.position.sub(deltaPosition);
  }

  context.room = room;

  suspendedRoom.entered = true; suspendedRoom.enteredRoom = room;
  rooms[context.room].enter(context);
  if (context.editor) context.editor.afterRoomChange();
  if (context.roomAssets && context.roomAssets.setActiveRoom) context.roomAssets.setActiveRoom(nextRoom, context.editorRoots[nextRoom]);
  resetCollisionPose();
}

function suspendRoomChange() {
  if (suspendedRoom) {
    // A newer request can arrive after the older destination entered, while
    // its warmup is still covered. Retire that never-revealed room as well.
    if (suspendedRoom.entered) {if (context.editor) context.editor.beforeRoomChange(); rooms[suspendedRoom.enteredRoom].exit(context); suspendedRoom.entered = false; if (raycontrol) raycontrol.deactivateAll();}
    return;
  }
  if (context.editor) context.editor.beforeRoomChange();
  suspendedRoom = {room: context.room, entered: false, floorOffset: context.xrLocalFloorOffset || 0, rigPosition: context.cameraRig.position.clone(), rigQuaternion: context.cameraRig.quaternion.clone(), cameraPosition: context.camera.position.clone(), cameraQuaternion: context.camera.quaternion.clone()};
  rooms[context.room].exit(context); if (raycontrol) raycontrol.deactivateAll();

  if (context.teleport && context.teleport.onHoverLeave) context.teleport.onHoverLeave();
  context.goto = null; clearKeyboardState();
}

async function recoverRoomChange(request) {
  if (!suspendedRoom) return;
  const recovery = suspendedRoom;
  const reenter = !(suspendedRoom.entered && suspendedRoom.enteredRoom === suspendedRoom.room && context.room === suspendedRoom.room);
  if (reenter && suspendedRoom.entered) rooms[suspendedRoom.enteredRoom].exit(context);
  context.room = suspendedRoom.room;
  context.cameraRig.position.copy(suspendedRoom.rigPosition); context.cameraRig.quaternion.copy(suspendedRoom.rigQuaternion);
  context.cameraRig.position.y += (context.xrLocalFloorOffset || 0) - suspendedRoom.floorOffset;
  // Tracked head-local transforms are never saved back into the XR camera.
  if (!context.vrMode) {context.camera.position.copy(suspendedRoom.cameraPosition); context.camera.quaternion.copy(suspendedRoom.cameraQuaternion);}
  if (context.editor) await context.editor.prepareRoom(roomNames[context.room]);
  if (suspendedRoom !== recovery || request && !request.isCurrent()) {if (suspendedRoom === recovery) suspendedRoom.entered = false; return;}
  if (reenter) {suspendedRoom.entered = true; suspendedRoom.enteredRoom = context.room; rooms[context.room].enter(context); if (context.editor) context.editor.afterRoomChange();}
  resetCollisionPose();
  if (context.roomAssets && context.roomAssets.setActiveRoom) context.roomAssets.setActiveRoom(roomNames[context.room], context.editorRoots[roomNames[context.room]]);
  if (request && request.isCurrent() && context.roomTransitionView) {scene.updateMatrixWorld(true); await context.roomTransitionView.warm(scene, context.editor && context.editor.active && !context.vrMode ? context.editor.camera : context.camera, request);}
}

async function prepareCurrentRoom(request) {
  if (context.editor) {await context.editor.prepareRoom(roomNames[context.room], {signal: request.signal, yieldControl: request.yieldControl, assertCurrent: request.assertCurrent}); request.assertCurrent();}
  // A same-room document replacement still needs native ECS/audio re-entry.
  if (suspendedRoom && !suspendedRoom.entered) commitRoomChange(context.room);
  if (context.editor) context.editor.syncNative();
  scene.updateMatrixWorld(true);
  const renderCamera = context.editor && context.editor.active && !context.vrMode ? context.editor.camera : camera;
  await context.roomTransitionView.warm(scene, renderCamera, request);
}

var ecsyWorld;
var systemsGroup = {};

function detectWebXR() {
  if ('xr' in navigator) {
    navigator.xr.isSessionSupported('immersive-vr').then( supported => {
      if (!supported) document.getElementById('no-webxr').classList.remove('hidden');
    } ).catch(() => document.getElementById('no-webxr').classList.remove('hidden'));

  } else {
    document.getElementById('no-webxr').classList.remove('hidden');
  }
}

export function init() {

  window.webxrStartup.phase('Preparando la vista 3D…');

  document.getElementById(handedness + 'hand').classList.add('activehand');

  detectWebXR();

  var w = 100;
  ecsyWorld = new World();
  ecsyWorld
    .registerSystem(SDFTextSystem)
    .registerSystem(AreaCheckerSystem)
    .registerSystem(ControllersSystem)
    .registerSystem(DebugHelperSystem)
    .registerSystem(TransformSystem)
    .registerSystem(BillboardSystem)
    .registerSystem(HierarchySystem);

  systemsGroup['roomHall'] = new SystemsGroup(ecsyWorld, [
    AreaCheckerSystem, ControllersSystem, DebugHelperSystem
  ]);

  renderer = new THREE.WebGLRenderer({antialias: true, logarithmicDepthBuffer: false});
  renderer.gammaFactor = 2.2;
  renderer.outputEncoding = THREE.sRGBEncoding;
  context.graphics = new AdaptiveGraphics(renderer);
  context.graphics.setViewport(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;

  scene = new THREE.Scene();
  // Five centimetres preserve precision for distant signs, floor markings and
  // thin equipment shells. XR temporarily uses its own close-interaction plane.
  camera = new THREE.PerspectiveCamera(80, window.innerWidth / window.innerHeight, 0.05, 10000);
  camera.position.set(0, 1.6, 0);
  listener = new THREE.AudioListener();
  camera.add(listener);

  context.roomAmbience = museum.ambience;

  controls = new SmoothPointerLockControls(camera, renderer.domElement);
  context.desktopLook = controls;

  parent = new THREE.Object3D();
  scene.add(parent);

  renderer.domElement.addEventListener('click', onDesktopCanvasClick);
  renderer.domElement.addEventListener('mousedown', onDesktopSelectStart);
  document.addEventListener('mouseup', onDesktopSelectEnd);
  renderer.domElement.addEventListener('contextmenu', event => event.preventDefault());
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearKeyboardState);

  window.addEventListener('resize', onWindowResize, false);

  for (let i = 0; i < 2; i++) {
    controllers[i] = renderer.xr.getController(i);
    createXRGrip(renderer, controllers[i], i);
    controllers[i].raycaster = new THREE.Raycaster();
    controllers[i].raycaster.near = 0.1;
    controllers[i].addEventListener('selectstart', onSelectStart);
    controllers[i].addEventListener('selectend', onSelectEnd);
  }

  // global lights
  const lightSun = new THREE.DirectionalLight(0xeeffff);
  lightSun.name = 'sun';
  lightSun.position.set(0.2, 1, 0.1);
  const lightFill = new THREE.DirectionalLight(0xfff0ee, 0.3);
  lightFill.name = 'fillLight';
  lightFill.position.set(-0.2, -1, -0.1);

  scene.add(lightSun, lightFill);

  var cameraRig = new THREE.Group();
  cameraRig.add(controls.getObject());
  cameraRig.add(controllers[0]);
  cameraRig.add(controllers[1]);
  controllers.forEach(controller => cameraRig.add(controller.userData.gripObject));
  cameraRig.position.set(0, 0, 2);
  scene.add(cameraRig);

  context.vrMode = false; // in vr
  context.assets = assets;
  context.shaders = shaders;
  context.scene = parent;
  context.renderer = renderer;
  context.camera = camera;
  context.audioListener = listener;
  context.goto = null;
  context.cameraRig = cameraRig;
  context.controllers = controllers;
  context.world = ecsyWorld;
  context.systemsGroup = systemsGroup;
  context.handedness = handedness;
  context.editorRoots = {};
  context.resetCollisionPose = resetCollisionPose;
  context.nativeTextureAI = new NativeTextureAI(context);
  context.preparedMaterials = new PreparedMaterialTextures(context);
  context.materialAI = new NativeMaterialAI(context);
  context.xrMirror = new XRMirror(context, {maxFPS: 15, maxPixels: 4000000});
  context.xrLocomotion = new XRLocomotion(context);

  context.roomAssets = new RoomAssets(renderer, assets, {getLimits: () => context.graphics && context.graphics.getLimits()});
  context.roomTransitionView = new RoomTransition(context);
  watchXRContextRecovery();
  roomNavigation = new RoomNavigation(context, {
    count: rooms.length,
    getVersion: () => context.editor ? context.editor.projectGeneration : 0,
    cover: (request, label) => {
      request.yieldControl = () => context.roomTransitionView.nextFrame(request, 1);
      clearKeyboardState(); if (raycontrol) raycontrol.disable();
      if (context.xrLocomotion) context.xrLocomotion.reset();
      return context.roomTransitionView.cover(request, label);
    },
    suspend: suspendRoomChange,
    prepare: async (room, request) => {
      const options = {signal: request.signal, yieldControl: request.yieldControl, assertCurrent: request.assertCurrent};
      if (context.editor) await context.editor.prepareRoom(roomNames[room], options);
      else await context.roomAssets.prepareRoom(roomNames[room], context.editorRoots[roomNames[room]], options);
      request.assertCurrent();
      if (rooms[room].prepare) await rooms[room].prepare(context);
    },
    commit: commitRoomChange,
    prepareCurrent: prepareCurrentRoom,
    recover: recoverRoomChange,
    finish: async request => {
      await context.roomTransitionView.finish(request); if (!request.isCurrent()) return;
      suspendedRoom = null; clearKeyboardState(); resetCollisionPose();
      if (context.editor && context.editor.clearNavigation) context.editor.clearNavigation();
      if (context.xrLocomotion) context.xrLocomotion.reset();
      if (raycontrol) {if (context.editor && context.editor.active) raycontrol.disable(); else raycontrol.enable();}
    },
    failed: (error, retry) => context.roomTransitionView.fail(error, retry),
    onLoading: () => { if (context.editor) context.editor.toast('Cargando sala…'); },
    onError: error => {
      console.error('No se pudo abrir la sala', error);
      if (context.editor) context.editor.toast('No se pudo abrir la sala: ' + error.message + '. Puedes volver a intentarlo.');
    },
    onSettled: () => { if (context.editor) context.editor.roomSelect.value = context.room; }
  });
  context.roomNavigation = roomNavigation;
  context.withRoomTransition = (work, options) => roomNavigation.runExternal(work, options);

  window.context = context;

  const initialAssets = context.roomAssets.initialAssets();
  const loadTotal = Object.keys(initialAssets).length;

  loadAssets(renderer, "modules/turismo/assets/", initialAssets, () => {
    Object.assign(assets, initialAssets);
    window.webxrStartup.phase('Preparando la experiencia…');
    raycontrol = new RayControl(context, handedness);
    context.raycontrol = raycontrol;

    teleport = new Teleport(context);
    context.teleport = teleport;

    setupControllers();
    roomHall.setup(context);
    roomPanorama.setup(context);
    roomPanoramaStereo.setup(context);
    roomPhotogrammetryObject.setup(context);
    roomVertigo.setup(context);
    roomSound.setup(context);
    setupDesktopPointer();

    // Initial direct links (e.g. ?room=sound) need the same preparation as a
    // portal transition, before enter() starts native timers or playback.
    const prepare = rooms[context.room].prepare ? rooms[context.room].prepare(context) : Promise.resolve();
    Promise.resolve(prepare).then(finishStartup).catch(error => window.webxrStartup.fail(error));
  },

  loadProgress => {
    window.webxrStartup.progress(loadProgress, loadTotal);
  },
  debug, error => window.webxrStartup.fail(error));

  function finishStartup() {
    rooms[context.room].enter(context);

    // Resolve ECS-created text/parents before capturing stable native object IDs.
    ecsyWorld.execute(0, 0);

    document.body.appendChild(renderer.domElement);
    let immersiveSession;
    const resetXRClock = () => clock.getDelta();
    const vrButton = VRButton.createButton(renderer, (status, sessionInfo) => {
      context.xrEntryPending = false;
      context.xrExitPending = false;
      context.nativeTextureAI.resume('vr-entry');
      roomNavigation.cancel();
      context.vrMode = status === 'sessionStarted';
      if (immersiveSession) immersiveSession.removeEventListener('visibilitychange', resetXRClock);
      immersiveSession = context.vrMode ? renderer.xr.getSession() : null;
      if (immersiveSession) immersiveSession.addEventListener('visibilitychange', resetXRClock);
      if (context.vrMode) context.xrContextInterrupted = false;
      resetXRClock();
      context.xrLocomotion.reset();
      if (context.vrMode) context.xrReferenceSpaceType = sessionInfo && sessionInfo.referenceSpaceType || 'local-floor';
      else setVRFloorOffset(false);
      if (context.editor) context.editor.onVRChange(context.vrMode);
      if (desktopControllerData) desktopControllerData.enabled = !context.vrMode;
      document.body.classList.toggle('vr-mode', context.vrMode);
      context.mobileNavigation?.sync();
      if (context.vrMode) {
        controls.unlock();
        clearKeyboardState();
        document.getElementById('keyboard-help').classList.add('hidden');
        // Keep the hall's live simulation and recording when only changing
        // input mode. Other rooms still enter VR through the original hall.
        const keepProjectRoom = keepRoomOnVREntry(context.editor, roomNames[context.room]);
        if (context.room !== 0 && !keepProjectRoom) {
          gotoRoom(0).then(changed => {
            if (changed && context.vrMode) {
              context.cameraRig.position.set(0, 0, 2);
              setVRFloorOffset(true, context.xrReferenceSpaceType, true);
              resetCollisionPose();
            }
          });
        } else { context.cameraRig.position.set(0, 0, 2); if (context.studio) context.studio.applySpawn(true); }
        setVRFloorOffset(true, context.xrReferenceSpaceType);
        context.goto = null;
      } else {
        document.getElementById('keyboard-help').classList.remove('hidden');
      }
      resetCollisionPose();
      if (context.studio) context.studio.onVRChange(context.vrMode);
    }, canStartVR, {preferredFrameRate: 72,enterLabel:'Realidad virtual',exitLabel:'Salir de RV',unavailableLabel:'Realidad virtual'});
    context.vrButton = vrButton;
    vrButton.id = 'VRButton';
    document.body.appendChild(vrButton);
    context.editor = new SceneEditor(context, {
      renderScene: scene,
      gotoRoom,
      unlock: () => controls.unlock(),
      clearKeyboard: clearKeyboardState,
      createProjectModules: projectModulesFor,
      syncDemoWarehouse:syncWorkspaceDemoWarehouse,
      createWarehouseTraining: (operations, results, plans) => {
        const missions = new DemoMissions(operations, results, plans);
        if (Object.keys(missions.availableRoutes()).length) return missions;
      }
    });
    context.editor.ready.then(async () => {
      window.addEventListener('pagehide',()=>{if(context.sceneCapture)context.sceneCapture.dispose();if(context.editor.projectModules)context.editor.projectModules.dispose().catch(()=>{});if(context.editor.contentBrowser)context.editor.contentBrowser.dispose();},{once:true});
      context.editor.entities = new SceneEntities(context.editor);
      if (context.editor.editorEnabled) context.editor.conveyorViewer = new ConveyorViewer(context.editor);
      const studio = new StudioExperience(context.editor, vrButton);
      await studio.ready;
      const features = bindSceneFeatures(context, context.frameworkHost, {
        workspace:true, getRoom:()=>context.editor.roomId, getModel:()=>context.editor.document,
        onChange:() => studio.refreshGuide()
      });
      window.addEventListener('pagehide',()=>features.dispose(),{once:true});
      await features.sync();
      context.projectPanoramas = new ProjectPanoramas(context, {
        go: gotoRoom, unlock: () => { if (controls.isLocked) controls.unlock(); clearKeyboardState(); }
      });
      if (context.editor.industrialAudio.running) context.editor.industrialAudio.start(context.editor.roomId);
      if (context.vrMode) studio.onVRChange(true);
      if (context.editor.editorEnabled) {
        context.editor.sceneCreationDialog = new SceneCreationDialog(context.editor);
        context.editor.monitorWidgets = new MonitorWidgetTools(context.editor);
        context.editor.sceneGuide = new SceneGuideChat(context.editor);
        new ProjectWorkspaceTabs(context.editor);
        const draftId=urlObject.searchParams.get('crear');
        const modularId=urlObject.searchParams.get('modular');
        if(!roomName && (/^[a-f0-9]{32}$/.test(draftId) || modularId && /^[a-zA-Z0-9-]{1,100}$/.test(modularId))){
          const url = new URL(window.location);
          url.searchParams.delete('crear');url.searchParams.delete('modular');
          window.history.replaceState(window.history.state,'',url.href);
          const open=()=>context.editor.studioTools.guard(async()=>{
            const editor=context.editor;
            if(!editor.active || !studio.client.user?.permissions.editor)throw Error('Tu cuenta necesita permiso de edición.');
            if(modularId)return editor.projectLibrary.openModule(modularId);
            const key='smarttwin:create:'+draftId;
            const draft=JSON.parse(sessionStorage.getItem(key));
            sessionStorage.removeItem(key);
            if(!draft || draft.id!==draftId || draft.user!==studio.client.user.id || Date.now()-draft.created>1800000 ||
               typeof draft.name!=='string'|| !draft.name.trim() || draft.name.length>120)
              throw Error('Vuelve al módulo y crea el proyecto con tu cuenta.');
            const saved=await editor.studioTools.newProject(draft.name,{draft});
            if(saved?.id)window.history.replaceState(window.history.state,'','/editor?project='+saved.id);
          });
          if(studio.needsAvatarSetup()){
            const next=studio.avatarNext;
            studio.avatarNext=async()=>{await next?.();void open();};
          }else void open();
        } else if (urlObject.searchParams.get('escaner') === '1' && !roomName) {
          // Consume this one-shot entry before the editor updates its project link.
          const url = new URL(window.location);
          url.searchParams.delete('escaner');
          window.history.replaceState(window.history.state, '', url.href);
          const offer = () => context.editor.studioTools.guard(() => {
            if (!context.editor.active || !context.editor.canEditDocument()) throw Error('Necesitas permiso de edición para iniciar una prueba de cámara.');
            return context.editor.studioTools.newProject('Prueba de cámara 3D', {scanner: true});
          });
          if (studio.needsAvatarSetup()) {
            const next = studio.avatarNext;
            studio.avatarNext = async () => { await next?.(); void offer(); };
          } else void offer();
        }
      }
      setupMobileNavigation();
      renderer.setAnimationLoop(renderWorkspaceFrame);
      window.webxrStartup.complete();
    }).catch(error => window.webxrStartup.fail(error));
  }

}

function onKeyDown(event) {
  if ((context.voicePanelOpen || context.assistantPanelOpen || context.externalDevicePanelOpen || context.practiceReadingPanelOpen || context.facilityLayoutOpen) || context.editor && context.editor.active || context.drivingVehicle) return;
  const target = event.target;
  if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || '')) {
    return;
  }

  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].indexOf(event.code) !== -1 || !context.desktopFlight && ['ShiftLeft', 'ShiftRight'].includes(event.code) || context.desktopFlight && ['KeyQ', 'KeyE', 'ControlLeft', 'ControlRight'].includes(event.code)) {
    event.preventDefault();
    keyboardState[event.code] = true;
    return;
  }

  if (!debug || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;

  if (event.code === 'KeyN') {
    gotoRoom((context.room + 1) % rooms.length);
  } else if (/^Digit[0-9]$/.test(event.code)) {
    const room = Number(event.code.slice(5));
    if (room < rooms.length) gotoRoom(room);
  }
}

function onKeyUp(event) {
  keyboardState[event.code] = false;
}

function clearKeyboardState() {
  keyboardState = {};
  if (controls && controls.reset) controls.reset();
  if (context.mobileNavigation) context.mobileNavigation.reset();
  // A mouse release outside the window must not leave a pushbutton held down.
  // The immersive session retains its own controller lifecycle.
  if (!context.vrMode && raycontrol && desktopControllerData && raycontrol.cancelSelect) raycontrol.cancelSelect(desktopControllerData);
}

function setupDesktopPointer() {
  desktopController = new THREE.Group();
  desktopController.userData.isDesktop = true;
  desktopController.position.set(0.2, -0.2, -0.45);
  desktopController.userData.grabbing = null;
  desktopController.boundingBox = new THREE.Box3();
  const raycasterContext = new THREE.Group();
  raycasterContext.name = 'raycasterContext';
  // Keep the virtual hand offset for grabbing, but aim interactions through the
  // centered reticle rather than along a parallel ray beside the camera.
  raycasterContext.position.copy(desktopController.position).negate();
  raycasterContext.visible = false;
  desktopController.add(raycasterContext);
  camera.add(desktopController);
  desktopControllerData = raycontrol.addController(
    desktopController,
    {handedness: raycontrol.primary},
    raycasterContext
  );
  context.desktopController = desktopController;
  context.desktopControllerData = desktopControllerData;
}

function onDesktopCanvasClick(event) {
  const handledByTablet = tabletCanvasPress === 'terminal';
  tabletCanvasPress = null;
  if (event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents) return;
  if (handledByTablet || context.voicePanelOpen || context.assistantPanelOpen || context.externalDevicePanelOpen) return;
  // Selecting the operator zone can mount a truck during mousedown. Keep the
  // cursor that mount just released so this same click cannot hide its HUD.
  // A later canvas press made from inside the cockpit can capture look again.
  if (context.drivingVehicle && context.drivingVehicle !== desktopVehicleAtMouseDown) return;
  if (event.button === 0 && !context.vrMode && !(context.editor && context.editor.active) && !controls.isLocked) controls.lock();
}

function onDesktopSelectStart(event) {
  if (event.button === 0) tabletCanvasPress = null;
  if ((context.voicePanelOpen || context.assistantPanelOpen || context.externalDevicePanelOpen)) return;
  desktopVehicleAtMouseDown = context.drivingVehicle || null;
  if (context.vrMode || (context.editor && context.editor.active) || !desktopControllerData) return;
  if (event.button === 2) {
    event.preventDefault();
    desktopController.dispatchEvent({type: 'griptoggle'});
    return;
  }
  if (event.button !== 0) return;
  const terminal = context.editor?.practiceController?.warehouse || context.editor?.demoWarehouse;
  const resumeLook = terminal?.opened && event.target === renderer.domElement && !terminal.sceneHasDesktopFocus(event.target);
  if (terminal?.handleDesktopSelect(event)) {tabletCanvasPress = 'terminal'; return;}
  // The click that returns focus to the scene cannot also operate a machine.
  if (resumeLook) {tabletCanvasPress = 'look'; return;}
  raycontrol.onSelectStart({target: desktopController});
}

function onDesktopSelectEnd(event) {
  if (event.button === 0 && tabletCanvasPress) return;
  if (context.vrMode || (context.editor && context.editor.active) || !desktopControllerData) return;
  if (event.button !== 0) return;
  raycontrol.onSelectEnd({target: desktopController});
}

function setupMobileNavigation() {
  const mouseEvent = () => ({button: 0, preventDefault() {}});
  context.mobileNavigation = new MobileNavigation(context, {
    onInteractStart: () => onDesktopSelectStart(mouseEvent()),
    onInteractEnd: () => onDesktopSelectEnd(mouseEvent()),
    onInteractCancel: () => raycontrol.cancelSelect(desktopControllerData),
    onGrabToggle: () => {
      if (!desktopControllerData || !desktopControllerData.enabled || desktopControllerData.active || raycontrol.enabled === false) return;
      const simulation = context.editor && context.editor.simulation;
      const pointedProduct = simulation && raycontrol.selectionEntries(desktopControllerData).some(entry => {
        const product = entry.state && simulation.products.get(entry.state.colliderMesh);
        return product && product.stateEntry && product.stateEntry.state === entry.state;
      });
      if (simulation && (simulation.held.has(desktopController) || pointedProduct)) {
        // Industrial desktop loads toggle through the trigger, with its normal
        // reach/obstruction checks and consumed release. Native sticks use grip.
        onDesktopSelectStart(mouseEvent());
        onDesktopSelectEnd(mouseEvent());
      } else onDesktopSelectStart({button: 2, preventDefault() {}});
    },
    onRelease: () => {
      const simulation = context.editor && context.editor.simulation;
      if (simulation) simulation.releaseHeldProducts(desktopController);
      if (context.editorXylophone && context.editorXylophone.releaseHeld) context.editorXylophone.releaseHeld(desktopController);
    },
    onDistance: deltaY => {
      const simulation = context.editor && context.editor.simulation;
      if (simulation) simulation.handleProductWheel({deltaY, deltaMode: 0, preventDefault() {}, stopPropagation() {}});
    },
    onFlightToggle: () => context.studio.setDesktopFlight(!context.desktopFlight)
  });
}

function updateKeyboardMovement(delta) {
  if (context.vrMode || (context.editor && context.editor.active)) return;
  const mobile = context.mobileNavigation ? context.mobileNavigation.consume() : {forward: 0, right: 0, vertical: 0};
  if (controls.addLookDelta && (mobile.lookX || mobile.lookY)) controls.addLookDelta(mobile.lookX || 0, mobile.lookY || 0, touchRadians(window));
  if (controls.update) controls.update(delta);
  if (context.drivingVehicle || context.projectPanoramas?.view || context.panoramaTour?.focused) return;
  if (context.studioLocomotion === 'teleport' && !context.desktopFlight) return;

  context.cameraRig.updateMatrixWorld(true);
  const previous = camera.getWorldPosition(new THREE.Vector3());

  const forward = Number(Boolean(keyboardState.KeyW || keyboardState.ArrowUp)) -
    Number(Boolean(keyboardState.KeyS || keyboardState.ArrowDown)) + mobile.forward;
  const right = Number(Boolean(keyboardState.KeyD || keyboardState.ArrowRight)) -
    Number(Boolean(keyboardState.KeyA || keyboardState.ArrowLeft)) + mobile.right;
  if(context.lobbyMeeting?.seat){
    if(!forward&&!right&&!context.desktopFlight)return;
    context.lobbyMeeting.leave(false);
    return;
  }
  if (context.desktopFlight) {
    const vertical = Number(Boolean(keyboardState.KeyQ)) - Number(Boolean(keyboardState.KeyE)) + mobile.vertical;
    const direction = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(forward);
    const lateral = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));
    direction.addScaledVector(lateral, right); direction.y += vertical;
    const boost = keyboardState.ControlLeft || keyboardState.ControlRight ? 3 : 1;
    const strength = Math.min(1, direction.length());
    const desired = previous.clone().add(direction.normalize().multiplyScalar(strength * keyboardMoveSpeed * boost * Math.max(0, Math.min(delta || 0, .1))));
    const resolved = context.collisionWorld ? context.collisionWorld.moveSphere(previous, desired, .25) : desired;
    camera.position.copy(camera.parent ? camera.parent.worldToLocal(resolved.clone()) : resolved); context.cameraRig.updateMatrixWorld(true); return;
  }
  const run = context.mobileNavigation?.running || keyboardState.ShiftLeft || keyboardState.ShiftRight ? 2 : 1;
  const distance = keyboardMoveSpeed * run * (Number.isFinite(delta) ? Math.max(0, Math.min(delta, 0.1)) : 0) /
    Math.max(1, Math.hypot(forward, right));
  controls.moveForward(forward * distance);
  controls.moveRight(right * distance);

  if (context.collisionWorld) {
    context.cameraRig.updateMatrixWorld(true);
    const desired = camera.getWorldPosition(new THREE.Vector3());
    const world = context.collisionWorld;
    const resolved = (world.moveWalkingCapsule || world.moveCapsule).call(world, previous, desired,
      {radius: 0.25, height: 1.6, eyeHeight: 1.6});
    camera.position.copy(camera.parent ? camera.parent.worldToLocal(resolved.clone()) : resolved);
    context.cameraRig.updateMatrixWorld(true);
  }
}

function constrainVRCamera() {
  lastVRCollisionPosition = context.xrLocomotion.constrainHead(lastVRCollisionPosition);
}

function setupControllers() {
  for (let i = 0;i < 2; i++) {
    let controller = controllers[i];
    controller.boundingBox = new THREE.Box3();
    controller.userData.grabbing = null;
    controller.addEventListener( 'connected', function ( event ) {
      // Visuals belong to gripSpace, not targetRaySpace. The shared local
      // fallback works even when museum GLB assets are not part of the profile.
      const data = raycontrol.addController(this, event.data); data.grip = this.userData.gripObject;
    } );
    controller.addEventListener( 'disconnected', function () {
      delete this.userData.warehouseTrigger;
      if (this.userData.controllerModel) this.remove(this.userData.controllerModel);
      delete this.userData.controllerModel;
      updateXRGrip(renderer, this, null, null);
      if (this.userData.gripObject) this.userData.gripObject.visible = false;
      if (context.editorXylophone && context.editorXylophone.releaseHeld) context.editorXylophone.releaseHeld(this);
      raycontrol.removeController(this);
    });
  }
}

function syncXRControllers(frame, delta) {
  if (!context.vrMode || !renderer.xr.getSession) return;
  const session = renderer.xr.getSession();
  if (!session || !session.inputSources) return;
  context.xrPoseSequence=(context.xrPoseSequence||0)+1;
  // Three r112 maps target-ray Groups by the current inputSources index. If
  // the first hand disconnects, the remaining hand moves to index zero without
  // receiving a connected event. Reconcile the app registry with that same map.
  controllers.forEach((controller, index) => {
    const source = session.inputSources[index];
    updateXRGrip(renderer, controller, source, frame, delta);
    const previous = raycontrol.controllers.find(entry => entry.controller === controller);
    if (previous && previous.inputSource === source) return;
    if (previous) controller.dispatchEvent({type: 'disconnected', data: previous.inputSource});
    if (source) controller.dispatchEvent({type: 'connected', data: source});
  });
}

// @FIXME Hack for Oculus Browser issue
var selectStartSkip = {};
var selectEndSkip = {};
var OculusBrowser = navigator.userAgent.indexOf("OculusBrowser") !== -1 &&
  parseInt(navigator.userAgent.match(/OculusBrowser\/([0-9]+)./)[1]) < 8;

// <@FIXME

function onSelectStart(ev) {
  if (context.vrMode) {
    const data = raycontrol.controllers.find(entry => entry.controller === ev.target);
    if (context.studioMenuOpen || data && data.currentIntersection && data.currentIntersection.state.xrMenu) ev.target.userData.studioMenuTrigger = true;
    else {const terminal=context.editor?.practiceController?.warehouse||context.editor?.demoWarehouse;
      if(terminal?.consumeXRSelect(ev.target)){ev.target.userData.warehouseTrigger=true;return;}}
  }
  // @FIXME Hack for Oculus Browser issue
  if (OculusBrowser) {
    const controller = ev.target;
    if (!selectStartSkip[controller]) {
      selectStartSkip[controller] = true;
      return;
    }
    selectStartSkip[controller] = false;
  }
  // <@FIXME

  const trigger = ev.target.getObjectByName('trigger');
  if (trigger) trigger.rotation.x = -0.3;
  raycontrol.onSelectStart(ev);
}

function onSelectEnd(ev) {
  if(ev.target.userData.warehouseTrigger){delete ev.target.userData.warehouseTrigger;return;}
  // @FIXME Hack for Oculus Browser issue
  if (OculusBrowser) {
    const controller = ev.target;
    if (!selectEndSkip[controller]) {
      selectEndSkip[controller] = true;
      return;
    }
    selectEndSkip[controller] = false;
  }
  // <@FIXME

  const trigger = ev.target.getObjectByName('trigger');
  if (trigger) trigger.rotation.x = 0;
  raycontrol.onSelectEnd(ev);
  if (ev.target.userData.studioMenuTrigger) Promise.resolve().then(() => { delete ev.target.userData.studioMenuTrigger; });
}

function onWindowResize() {
  if (context.editor) { context.editor.resize(); return; }
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  if (context.graphics) context.graphics.setViewport(window.innerWidth, window.innerHeight, window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function watchXRContextRecovery() {
  let interrupted = false;
  renderer.domElement.addEventListener('webglcontextlost', () => {
    if (interrupted || !context.vrMode && !renderer.xr.isPresenting) return;
    interrupted = true;
    context.xrContextInterrupted = true;
    context.roomTransitionView.exitVR();
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    if (!interrupted) return;
    interrupted = false;
    // An XR layer created on the lost context cannot be used after recovery.
    renderer.setFramebuffer(null);
    renderer.setRenderTarget(null);
    lastRenderWorkMs = undefined;
    clock.getDelta();
    context.editor?.toast('Imagen recuperada. Puedes volver a entrar en RV.');
  });
}

function renderWorkspaceFrame(time, frame) {
  try { animate(time, frame); }
  catch (error) {
    if (!context.vrMode && !renderer.xr.isPresenting) throw error;
    if (context.graphics?.lost || renderer.getContext().isContextLost()) return;
    const transition = context.roomTransitionView;
    try {
      if (!transition.active) {
        console.warn('Se interrumpió un fotograma de RV.', error);
        clearKeyboardState();
        context.xrLocomotion.reset();
        transition.showFrameError();
      }
      if (transition.render(renderer, camera) === false) transition.exitVR();
    } catch (_) { transition.exitVR(); }
  }
}

function animate(time, frame) {
  var delta = clock.getDelta();
  var elapsedTime = clock.elapsedTime;

  // WebGL can be lost before its DOM event reaches Three's internal listener.
  // Avoid environment/PMREM/shader work in that gap: r112's compile diagnostics
  // otherwise throw on null logs and stop its animation callback permanently.
  // Keep sampling the clock so recovery does not advance a large catch-up step.
  const gl = renderer.getContext && renderer.getContext();
  if (gl && gl.isContextLost && gl.isContextLost() || context.graphics && context.graphics.lost ||
    context.vrMode && context.xrContextInterrupted) return;
  if (context.vrMode && renderer.xr?.getSession?.()?.visibilityState === 'hidden') return;

  // r112 does not expose the session-init promise. Button state also clears
  // this gate after a denied/failed start, without deferring the user gesture.
  if (context.xrEntryPending && context.vrButton && !context.vrButton.disabled) {
    context.xrEntryPending = false;
    context.nativeTextureAI.resume('vr-entry');
  }
  if (context.materialAI) context.materialAI.tick();

  // A hidden desktop tab has no visible work. Keep the XR session running when
  // the headset owns presentation, even if the companion tab is hidden.
  if (document.hidden && !context.vrMode) {
    if (context.graphics) context.graphics.tick(0, {hidden: true});
    return;
  }
  const renderStarted = performance.now();
  const editor = context.editor;
  if (context.graphics) context.graphics.tick(delta, {
    xr: context.vrMode,
    camera,
    loading: Boolean(context.roomTransition || editor && (editor.initializing || editor.loadingProject || editor.busy || editor.document && editor.document.loading)),
    workMs: lastRenderWorkMs
  });
  if (!context.vrMode && context.mobileNavigation) context.mobileNavigation.sync();
  const collisionWorld = context.collisionWorld;
  if (context.roomTransitionView && context.roomTransitionView.active) {
    context.studio?.syncSceneCapture?.();
    if (!context.vrMode) context.studio?.workshopBrowserSurface?.tick();
    syncXRControllers(frame, delta);
    if (context.roomTransitionView.render(renderer, camera, delta) === false && context.vrMode) context.roomTransitionView.exitVR();
    return;
  }
  if (context.roomTransitionView) context.roomTransitionView.presented();
  if (collisionWorld) collisionWorld.beginFrame();
  try {
    context.syncSceneFeatures?.();
    context.projectPanoramas?.sync();
    // The full-screen scan has its own renderer. Keep project changes in sync without drawing the room behind it.
    if (!context.vrMode && document.body?.classList?.contains?.('st-scan-active')) {
      if (context.studio?.room) context.studio.roomMedia?.tick();
      return;
    }
    if (context.studio) context.studio.tick(frame);
    if (context.editor && context.editor.entities) context.editor.entities.tick(delta);
    if (context.editor && context.editor.conveyorViewer) context.editor.conveyorViewer.tick(delta);
    if (context.frameworkHost) context.frameworkHost.step(delta);
    if(context.editor&&context.editor.projectModules){const modules=context.editor.projectModules;modules.sync({viewer:!context.editor.active}).catch(()=>{});if(modules.graphicsLayer)modules.graphicsLayer.visible=!modules.busy&&!context.editor.loadingProject&&!context.roomTransition;modules.step(delta);}
    if ((context.voicePanelOpen || context.assistantPanelOpen || context.externalDevicePanelOpen || context.practiceReadingPanelOpen)) clearKeyboardState();
    if (context.editor && context.editor.active && !context.vrMode) {
      context.studio?.workshopBrowserSurface?.tick();
      context.editor.render(delta);
      return;
    }

    if (!context.facilityLayoutOpen) updateKeyboardMovement(delta);
    syncXRControllers(frame, delta);
    if (context.studio && context.studio.immersiveMenu) context.studio.immersiveMenu.tick(delta);
    if (context.xrLocomotion) context.xrLocomotion.tick(delta);
    ecsyWorld.execute(delta, elapsedTime);
    scene.updateMatrixWorld(true);

    // update controller bounding boxes
    for (let i = 0; i < controllers.length; i++) {
      const grip = controllers[i].userData.gripObject;
      if (grip && grip.visible) controllers[i].boundingBox.setFromCenterAndSize(grip.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(.10, .10, .10));
      else controllers[i].boundingBox.makeEmpty();
    }
    if (!context.vrMode && desktopController) desktopController.boundingBox.setFromObject(desktopController);

    context.projectPanoramas?.tick();
    context.raycontrol.execute(context, delta, elapsedTime);
    if (!context.vrMode) document.getElementById('desktop-reticle').classList.toggle(
      'hovering', Boolean(desktopControllerData && desktopControllerData.currentIntersection)
    );
    rooms[context.room].execute(context, delta, elapsedTime);
    // Native ECS/controller interactions may have moved colliders since walking.
    // All following simulation queries reuse this snapshot and targeted updates.
    if (collisionWorld) collisionWorld.invalidate();
    if (context.editor) context.editor.execute(delta, elapsedTime, frame);
    constrainVRCamera();
    // Hands and the moving cab share the final camera-rig transform for this frame.
    if (context.studio) context.studio.updateLocalDriver();
    const docking = context.vehicleDriving && context.vehicleDriving.docking;
    if (docking && docking.renderBefore) docking.renderBefore(scene, delta);
    const view = context.projectPanoramas?.view || scene;
    if (context.vrMode || context.recordingDot || context.xrMirror?.captureActive) updateXRIndicator(context);
    renderer.render(view, camera);
    if (!context.vrMode) context.studio?.workshopBrowserSurface?.tick();
    if(!context.vrMode && context.sceneCapture)context.sceneCapture.afterRender();
    if (context.xrMirror && context.xrMirror.postRender(view, camera, delta) && context.vrMode)
      context.sceneCapture?.afterRender(undefined,true);
    if (docking && docking.postRender) docking.postRender();
    if (context.goto !== null) {
      gotoRoom(context.goto);
      context.goto = null;
    }
  } finally {
    if (collisionWorld) collisionWorld.endFrame();
    // CPU submission time is only headroom for an upgrade trial, not GPU timing.
    lastRenderWorkMs = performance.now() - renderStarted;
  }
}

window.onload = async () => {
  const world = {
    start() { init(); },
    context() { return context; },
    capture() { return context.studio ? context.studio.captureExecution() : null; },
    dispose() { clearKeyboardState(); context.projectPanoramas?.dispose(); if(context.sceneCapture)context.sceneCapture.dispose();if(context.studio)context.studio.sceneCaptureDisposed=true;if (renderer) renderer.setAnimationLoop(null); if (context.editor && context.editor.simulation) context.editor.simulation.stop(); controllers.forEach(disposeXRGrip); if (raycontrol) raycontrol.dispose(); }
  };
  context.beforeVoicePanelOpen = () => {if (context.studio) {context.studio.close(); if (context.studio.immersiveMenu) context.studio.immersiveMenu.close();} clearKeyboardState(); if (context.vehicleDriving) context.vehicleDriving.resetInput(); if (controls && controls.unlock) controls.unlock();};
  context.beforeAssistantPanelOpen=context.beforeVoicePanelOpen;
  const framework = createHost({catalog:[workspaceModule,createVoiceModule(),createAssistantModule()],worldId:'world.smarttwin',grants:['domain.industrial-world','platform.voice','platform.assistant'],ports:{'domain.industrial-world':world,'platform.voice':voicePort(context,{backendAvailable:true}),'platform.assistant':assistantPort(context)}});
  try {
    context.frameworkHost=framework;
    await framework.activate('sector.logistics-industrial',{functions:['logistics.workspace']});
    window.addEventListener('pagehide',()=>{framework.dispose({force:true}).catch(()=>{});},{once:true});
  } catch (error) { await framework.dispose({force:true}).catch(()=>{}); window.webxrStartup.fail(error); }
};
