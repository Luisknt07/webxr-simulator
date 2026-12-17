import * as THREE from 'three';
import {createHost, createLocalCatalog} from '../../packages/core/index.js';
import {createBrowserHost} from '../../packages/render-three/BrowserHost.js';
import {mountPublicControls} from './PublicControls.js';
import SelectedSceneDocument from './SelectedSceneDocument.js';
import {demoModule, DEMO_MODULE_ID, DEMO_FUNCTION_ID} from './DemoRuntime.js';
import createIndustrialEnvironment from './IndustrialEnvironment.js';
import IndustrialFinishSystem from '../../modules/logistica-industrial/functions/presentacion/runtime/IndustrialFinishSystem.js';
import industrialPBR from '../../modules/logistica-industrial/functions/presentacion/schema/industrial-pbr.js';
import industrialRendering from '../../packages/render-three/schema/industrial-rendering.js';
import {createVoiceModule} from '../../packages/voice-assistant/index.js';
import {voicePort} from '../../modules/logistica-industrial/integrations/VoiceAssistantBridge.js';
import {DemoRecovery} from './SceneResilience.js';
import XRAccessDialog from './XRAccessDialog.js';
import {setMenuActionLabel} from '../../packages/navigation-ui/ExperienceMenu.js';
import PracticeGuideAvatar from '../../packages/assistant-ui/PracticeGuideAvatar.js';
import XRSceneMenu from '../../packages/navigation-ui/XRSceneMenu.js';
import {mountPublicWorkshop} from './PublicWorkshop.js';
import DemoOperationsPanel from './DemoOperationsPanel.js';
import FacilityLayoutPanel from '../../modules/logistica-industrial/runtime/FacilityLayoutPanel.js';
import FacilityLayoutBoard from '../../modules/logistica-industrial/runtime/FacilityLayoutBoard.js';
import {PUBLIC_SCENE_IDS} from './GalleryData.mjs';

const byId = id => document.getElementById(id);

function pose(ctx, mode) {
  if (!ctx.demo || ctx.demo.driving.id && !ctx.demo.driving.unmount()) return false;
  ctx.input.reset(); ctx.cameraRig.position.set(0, 0, 0); ctx.cameraRig.quaternion.set(0, 0, 0, 1);
  ctx.desktopFlight = false; ctx.desktopFlightAnchor = null;
  if (!ctx.vrMode && ctx.desktopLook) {ctx.desktopLook.unlock(); ctx.desktopLook.reset();}
  const bounds = ctx.demo.simulation.facilityLayout?.mounted?.bounds;
  const within = (axis, value) => bounds ? THREE.Math.clamp(value, bounds.min[axis] + .45, bounds.max[axis] - .45) : value;
  if (ctx.vrMode) {
    // Only the rig changes in XR. The native headset pose remains untouched.
    ctx.cameraRig.position.set(within('x', -6.4), ctx.xrReferenceSpaceType === 'local' ? 1.65 : 0, within('z', -8.6));
  } else if (mode === 'overview') {
    ctx.camera.position.set(within('x', -7.4), within('y', 4.6), within('z', 7.8)); ctx.camera.lookAt(3, 1, -2.8);
  } else {
    ctx.camera.position.set(within('x', -6.4), within('y', 1.65), within('z', -8.6));
    // A narrow portrait camera used to face a blank section of wall.
    if (window.matchMedia('(pointer: coarse)').matches) ctx.camera.lookAt(within('x', -4.5), 1.55, within('z', 2.5));
    else ctx.camera.lookAt(within('x', -8.65), 1.85, within('z', -6.8));
  }
  ctx.cameraRig.updateWorldMatrix(true, true); return true;
}

export async function startDemo({configuration, snapshot, notice, openRooms, openEditor, getVoiceUserId, onBrowser}) {
  const sceneId = snapshot?.project?.publicSceneId, worldId = 'public-' + sceneId;
  if (!PUBLIC_SCENE_IDS.includes(sceneId) || snapshot.project.id !== worldId) throw new Error('Este archivo no es una demostración pública autorizada.');
  let ctx, recovery=null;
  function frameFailure(event) {
    if (!ctx || ctx.publicFrameFailure) return;
    if(event.recoverable){ctx.publicPresentationFailure={phase:event.phase,message:event.message};ctx.input.reset();notice('Recuperando la imagen y los controles…');console.error('Public viewer presentation ('+event.phase+'):',event.error||event.message);return;}
    ctx.publicFrameFailure = {phase: event.phase, stage:event.error&&event.error.smartTwinStage||event.phase, message: event.message};
    ctx.lastPublicFrameFailure={...ctx.publicFrameFailure};
    if (ctx.demo) {
      // A partially executed material-flow step must never be retried silently.
      // Keep navigation/rendering alive; restart restores the authored custody.
      ctx.demo.paused = true;
      ctx.demo.driving.resetInput();
    }
    ctx.input.reset();
    byId('drive').disabled = true; byId('pause').disabled = true;
    const recovering=recovery&&recovery.request();
    notice(recovering?'Recuperando la demostración tras un error…':'No se pudo recuperar '+ctx.publicFrameFailure.stage+'. Abre Menú → Reiniciar.');
    clearTimeout(notice.timer);
    byId('viewer-notice').setAttribute('role', 'alert');
    console.error('Public viewer frame (' + event.phase + '):', event.error || event.message);
  }
  const browser = createBrowserHost({container: byId('viewer'), shadows: true, notify: notice,
    inputBlocked: () => !!ctx.publicDialogOpen,
    input: {desktopPointerLock: true, canWalk: () => !ctx.drivingVehicle && !ctx.publicDialogOpen, canInteract: () => !!ctx.demo && !ctx.demo.paused && !ctx.publicDialogOpen,
      consumeSelect:(source,event)=>{
        const terminal=ctx.demo?.warehouse;
        if(!terminal||ctx.publicDialogOpen||ctx.studioMenuOpen||ctx.xrSceneMenu?.opened)return false;
        return source ? terminal.consumeXRSelect(source) : terminal.handleDesktopSelect(event);
      },
      onReset: () => {if (ctx && ctx.demo) ctx.demo.driving.resetInput();}, time: () => ctx.demo ? ctx.demo.simulation.time : 0},
    recoverPresentationErrors: true,
    onFrameError: frameFailure,
    onFrameRecovered: () => {if(ctx){ctx.publicPresentationFailure=null;notice('Imagen recuperada. Puedes continuar.');}},
    onContextLost: () => notice('Se ha interrumpido la imagen. Esperando la recuperación del navegador…'), onContextRestored: () => notice('Imagen recuperada. Puedes volver a entrar en RV.')});
  ctx = browser.context; ctx.room = 0; ctx.roomId = 'hall';
  const retireBrowser = onBrowser(browser);
  const {renderer, scene, camera, cameraRig, graphics, input} = ctx;
  let workshopBrowser;
  let host, documentModel, lighting, operationsPanel,stopped = false, uiElapsed = 0, overview = false;
  const listeners = [];
  const listen = (target, name, handler, options) => {target.addEventListener(name, handler, options); listeners.push(() => target.removeEventListener(name, handler, options));};
  browser.onDispose(async () => {stopped = true;if(recovery)recovery.dispose(); listeners.splice(0).forEach(off => off()); clearTimeout(notice.timer);
    if (host) await host.dispose({force: true}); if (lighting) lighting.dispose(); if (documentModel) documentModel.dispose(); retireBrowser();
    if (window.smartTwinViewer && window.smartTwinViewer.context === ctx) window.smartTwinViewer = null;});
  const dispose = () => browser.dispose();
  const toggleVehicle=()=>{
    if(ctx.demo.paused)ctx.demo.setPaused(false);
    const driving=ctx.demo.driving,vehicle=driving.nearest();closeMenu();let result=false;
    if(driving.id)result=driving.unmount();else if(vehicle)result=driving.boardAndStart(vehicle.id);else notice('Acércate al montacargas y selecciona Subir en el menú.');
    input.reset();return result;
  };
  function focusVideo() {
    const workshop = ctx.workshop;
    const item = workshop?.items.find(row => row.kind === 'browser' && row.type === 'youtube');
    const panel = item && workshop.view.nodes.get(item.id);
    if (!panel || !workshopBrowser || ctx.vrMode || ctx.drivingVehicle) {
      notice('Vuelve al recorrido a pie para ver YouTube.');
      return;
    }
    if (!pose(ctx,'walk')) return;
    overview = false;
    byId('overview').textContent = 'Vista general';
    workshop.setMode('select');
    workshop.view.restoreFrame(panel);
    const screen = panel.node.userData.browserPanel;
    screen.updateWorldMatrix(true,false);
    const center = screen.getWorldPosition(new THREE.Vector3());
    const normal = screen.getWorldDirection(new THREE.Vector3());
    // The equipment row starts just over three metres from this wall.
    // Keep the visitor in the aisle even on narrow portrait screens.
    const eye = center.clone(), world = ctx.collisionWorld;
    let clear = false;
    for (const distance of [camera.aspect < 1 ? 2.8 : 2.2,2,1.8,1.6]) {
      eye.copy(center).addScaledVector(normal,distance);
      eye.y = 1.65;
      if (world && (!world.canOccupyCapsule(eye,{height:1.65,eyeHeight:1.65,radius:.25}) ||
          world.rayBlocked(eye,center))) continue;
      clear = true;
      break;
    }
    if (!clear) {notice('Despeja el pasillo frente al monitor para acercarte.');return;}
    camera.position.copy(eye);
    camera.lookAt(center);
    cameraRig.updateWorldMatrix(true,true);
    workshopBrowser.playYouTube(item.id);
  }
  const controls = mountPublicControls(browser,{
    sceneId, notice, openEditor, overview:()=>overview, progress:()=>ctx.demo?.monitors?.progress,
    beforeMode:()=>{if (overview) byId('overview').click();},
    openVideo:focusVideo, actions:[
      {id:'missions',label:'Misiones',icon:'results',action:()=>ctx.demo?.warehouse?.openMissions(),getState:()=>({hidden:!ctx.demo?.warehouse?.missionTablet,pressed:!!ctx.demo?.warehouse?.opened && ctx.demo.warehouse.missionTablet?.reading==='Misiones de la demo'})},
      {id:'warehouse',label:'Tableta WMS',icon:'tablet',shortcut:'8',action:()=>ctx.demo?.warehouse?.toggle(),getState:()=>({hidden:!ctx.demo?.warehouse,pressed:!!ctx.demo?.warehouse?.opened,title:'Tableta WMS · 8'})},
      {id:'dashboard',label:'Dashboard',icon:'scenes',action:()=>operationsPanel&&operationsPanel.open()}
    ]
  });
  const {closeMenu, openMenu, menuToggle, releaseTourInput} = controls;
  const facilityPanel = new FacilityLayoutPanel({document, runtime: () => ctx.demo?.simulation, notify: notice,
    onOpen: () => { closeMenu(); releaseTourInput(); ctx.publicDialogOpen = true; },
    onClose: () => { ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); releaseTourInput(); menuToggle.focus(); }});
  browser.onDispose(() => facilityPanel.dispose());
  listen(byId('menu-facility'), 'click', () => facilityPanel.open());
  const tourGuide=new PracticeGuideAvatar({context:ctx,document,window,onInteract:releaseTourInput,getTourState:()=>ctx.demo&&!stopped?{
    title:'Demostración industrial',
    lastMessage:ctx.demo.warehouse?.missionTablet?.guideInstruction || (ctx.drivingVehicle?'Usa el volante, las palancas y los pedales. Abre Controles para consultar la guía del montacargas.':ctx.desktopFlight?'Explora en dron con WASD. Q sube y E baja. Pulsa Dron para volver a caminar.':'Abre Misiones para elegir recepción, empaque o despacho. También puedes recorrer la instalación y seleccionar un equipo.')
  }:null});
  browser.onDispose(()=>tourGuide.dispose());
  const xrMenu=ctx.xrSceneMenu=new XRSceneMenu(ctx,{beforeOpen:()=>{closeMenu();if(ctx.voicePanel)ctx.voicePanel.close();},onRooms:openRooms,onBoard:toggleVehicle,onPause:()=>byId('pause').click(),onRestart:()=>byId('restart').click()});
  browser.onDispose(()=>{xrMenu.dispose();if(ctx.xrSceneMenu===xrMenu)delete ctx.xrSceneMenu;});
  ctx.beforeXRInput=()=>xrMenu.tick();browser.onDispose(()=>delete ctx.beforeXRInput);
  try {
    // Only the approved industrial snapshot may load the logistics runtime.
    documentModel = new SelectedSceneDocument(snapshot, scene);
    const finishes = new IndustrialFinishSystem(ctx, documentModel, {
      profiles: industrialPBR.PUBLIC_PROFILES, edges: industrialRendering.EQUIPMENT_EDGES,
      preserveMaps: true, stickers: false
    });
    lighting = createIndustrialEnvironment(scene, documentModel, ctx, finishes);
    ctx.beforeVoicePanelOpen = () => {closeMenu(); ctx.publicDialogOpen = false; input.reset(); ctx.desktopLook.unlock(); if (ctx.demo) ctx.demo.driving.resetInput();};
    host = createHost({catalog: createLocalCatalog([demoModule,createVoiceModule()]), worldId,
      grants: ['platform.scene', 'platform.document','platform.voice'], ports: {'platform.scene': ctx, 'platform.document': documentModel,'platform.voice':voicePort(ctx,{backendAvailable:configuration.backendAvailable===true,getUserId:getVoiceUserId,getDocument:()=>documentModel,getProject:()=>snapshot.project})}});
    await host.activate(DEMO_MODULE_ID, {functions: [DEMO_FUNCTION_ID]});
    await host.activate('shared.assistance', {functions:['assistant.voice']});
    if (stopped) {await host.dispose({force: true}); return;}

    const {workshop, surface} = mountPublicWorkshop(browser, documentModel, {
      notice, close: closeMenu, openRooms, onGuide: () => ctx.vrMode ? xrMenu.open('guide') : openMenu('guide')
    });
    workshopBrowser = surface;
    const facilityBoard = new FacilityLayoutBoard(workshop, () => ctx.demo?.simulation);
    browser.onDispose(() => facilityBoard.dispose());
    workshop.tick();
    pose(ctx, 'walk');
    tourGuide.mount();
    const xrHelp=new XRAccessDialog(ctx);browser.onDispose(()=>xrHelp.dispose());
    browser.mountXR(byId('xr-action'), {className: 'viewer-xr-button', spawn: [4, 0, 8],
      buttonOptions:{enterLabel:'Realidad virtual',exitLabel:'Salir de RV',retryLabel:'Reintentar RV',unavailableLabel:'Realidad virtual'},
      onUnavailable:(details,entry)=>xrHelp.open(details,entry),
      beforeChange: () => ctx.demo.driving.unmount(true),
      afterChange: active => {if (active) pose(ctx, 'walk');else {xrMenu.close();xrMenu.releaseResources();} document.body.classList.toggle('immersive', active);}});
    listen(byId('overview'), 'click', () => {const next = !overview; if (pose(ctx, next ? 'overview' : 'walk')) {overview = next; byId('overview').textContent = overview ? 'Volver a caminar' : 'Vista general';}});
    byId('overview').textContent = 'Vista general';
    listen(byId('drive'), 'click', toggleVehicle);
    operationsPanel=new DemoOperationsPanel({document,window,operations:ctx.demo.operations,notify:notice,onStart:()=>ctx.demo.setPaused(false),onRestart:()=>{ctx.demo.restart();input.reset();notice('Escenario reiniciado. Autoriza las entradas desde recepción.');},onOpen:()=>{closeMenu();releaseTourInput();ctx.demoOperationsOpen=true;ctx.publicDialogOpen=true;},onClose:()=>{ctx.demoOperationsOpen=false;ctx.publicDialogOpen=false;input.reset();ctx.demo.driving.resetInput();}});
    browser.onDispose(()=>operationsPanel.dispose());listen(byId('operations'),'click',()=>operationsPanel.open());
    listen(byId('pause'), 'click', () => {ctx.demo.setPaused(!ctx.demo.paused); input.reset();});
    function restoreDemonstration(automatic=false){
      const vehicleId=automatic&&ctx.demo.driving.id;
      input.reset();ctx.demo.restart();closeMenu();
      if(vehicleId&&ctx.demo.simulation.records.has(vehicleId))ctx.demo.driving.mount(vehicleId);else pose(ctx,overview?'overview':'walk');
      ctx.publicFrameFailure=null;browser.clearFrameError();
      byId('drive').disabled=false;byId('pause').disabled=false;byId('viewer-notice').removeAttribute('role');
    }
    recovery=new DemoRecovery({restart:()=>restoreDemonstration(true),onRecovered:()=>notice('Demostración recuperada. Se restablecieron las cargas y los mandos; el freno queda activado.'),onFailure:error=>{ctx.lastPublicFrameFailure={phase:'recovery',stage:'recuperación',message:error.message};notice('No se pudo recuperar el escenario. Abre Menú → Reiniciar.');console.error('Public demo recovery:',error);}});
    listen(byId('restart'), 'click', () => {
      recovery.reset();input.reset();
      try {
        restoreDemonstration();notice('Escenario reiniciado.');
      } catch (error) {frameFailure({phase:'restart',message:error.message,error});}
    });
    function updateUI() {
      controls.update();tourGuide.update();
      const stats = ctx.demo.stats(), driving = !!ctx.demo.driving.id;
      document.body.classList.toggle('driving', driving); setMenuActionLabel(byId('drive'),driving ? 'Bajar del vehículo · F' : 'Subir y arrancar · F');
      const locked = ctx.desktopLook.isLocked;
      document.body.classList.toggle('look-locked', locked);
      const nearby = !driving && ctx.demo.driving.nearest();
      byId('navigation-hint').textContent = driving ? '' : locked ? nearby ? 'F · Subir al montacargas    Shift · Correr    Esc · Liberar mouse' : 'W A S D · Caminar    Shift · Correr    Esc · Liberar mouse' : input.pointerLockUnavailable ? 'Mantén clic y arrastra · Mirar    W A S D · Caminar    Shift · Correr' : 'Clic en la escena · Mirar    W A S D · Caminar    Shift · Correr';
      setMenuActionLabel(byId('pause'),stats.paused ? 'Continuar' : 'Pausar'); byId('pause').setAttribute('aria-pressed', String(stats.paused));
      const robotProgress = (stats.robots || []).map((robot, index) => 'Robot '+(index+1)+': '+robot.completed+' cajas').join(' · ');
      byId('demo-progress').textContent = ctx.publicFrameFailure ? 'Simulación interrumpida · Menú → Reiniciar.' : stats.paused ? 'Simulación en pausa · puedes seguir explorando.' : stats.vehicle && stats.vehicle.delivered >= 2 ? 'Dos pallets entregados · explora la estantería y consulta el monitor.' : stats.vehicle && stats.vehicle.carrying ? 'Pallet recogido · baja la carga y sigue la ruta hasta su destino.' : stats.belt && stats.belt.packages ? 'Pallet listo en la banda · alinea las horquillas y recoge la carga. '+robotProgress : robotProgress+' · Observa las dos líneas y consulta sus datos en el monitor.';
      byId('reticle').classList.toggle('hovering', !!ctx.desktopControllerData.currentIntersection);
    }
    browser.setFrameHandler({
      before({delta, frame}) {
        const now=performance.now();controls.beforeRender(now);tourGuide.frame(now);
        const presentation=ctx.demo.presentation;
        if(lighting.sync)presentation.run('la iluminación',()=>lighting.sync(delta));
        if((!ctx.publicDialogOpen||ctx.demoOperationsOpen||ctx.facilityAppearanceOpen)&&!ctx.publicFrameFailure&&!ctx.studioMenuOpen){host.step(delta);ctx.demo.present(delta,frame);}
        presentation.run('el taller',()=>{workshop.tick();facilityBoard.tick();facilityPanel.tick();});
        if(operationsPanel)operationsPanel.step(delta);
        presentation.run('la cámara de inspección',()=>ctx.demo.driving.docking.renderBefore(scene,delta));
      },
      after({delta}) {workshopBrowser.tick(); controls.afterRender(); ctx.demo.driving.docking.postRender(); uiElapsed += delta; if (uiElapsed > .2) {uiElapsed = 0; updateUI();}}
    });
    browser.start(); updateUI(); byId('loading').hidden = true; document.body.classList.add('ready');
    window.smartTwinViewer = Object.freeze({
      getStats: () => ({app: 'public-viewer', sceneId, frameCount: browser.stats().frames, primaryRenders: browser.stats().primaryRenders, contextLost: browser.stats().contextLost,
        render: {...renderer.info.render}, memory: {...renderer.info.memory}, graphics: graphics.getStats(), lighting: {...lighting.stats, ceiling: {...lighting.stats.ceiling}, surfaceDetail: {...lighting.stats.surfaceDetail}, equipment: finishes.getStats()}, simulation: ctx.demo.stats(), renderBudget:ctx.demo.simulation.nativeRenderBanks&&ctx.demo.simulation.nativeRenderBanks.getStats(),contextRecovery:{losses:browser.stats().contextLosses,resources:browser.stats().contextResources},
        activeFunctions: [DEMO_FUNCTION_ID,'assistant.voice'], requestsAPI: configuration.backendAvailable === true, immersive: ctx.vrMode,
        frameError: browser.stats().frameError, frameErrors: browser.stats().frameErrors, lastFrameError:browser.stats().lastFrameError,
        lastFailure:ctx.lastPublicFrameFailure||null,recovery:recovery.stats(),displayErrors:ctx.demo.presentation.stats()}),
      dispose,
      // Explicit QA facade: no editor or networking object is constructed.
      context: ctx, host, document: documentModel, THREE
    });
    return window.smartTwinViewer;
  } catch (error) {await dispose(); throw error;}
}
