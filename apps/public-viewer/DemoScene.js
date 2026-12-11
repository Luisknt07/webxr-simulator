import * as THREE from 'three';
import {createHost, createLocalCatalog} from '../../packages/core/index.js';
import {createBrowserHost} from '../../packages/render-three/BrowserHost.js';
import {getSceneCameraMode, setDroneFlight} from '../../packages/render-three/SceneCameraMode.js';
import {createSceneDrone} from '../../packages/render-three/FlightDrone.js';
import {SceneCaptureController, SceneCaptureToolbar} from '../../packages/scene-capture/index.js';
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
import {decorateMenuAction,setMenuActionLabel,mountTourShortcuts} from '../../packages/navigation-ui/ExperienceMenu.js';
import {createSceneEditButton,createSceneSaveButton} from '../../packages/navigation-ui/ExperienceHeader.js';
import PracticeGuideAvatar from '../../packages/assistant-ui/PracticeGuideAvatar.js';
import XRSceneMenu from '../../packages/navigation-ui/XRSceneMenu.js';
import RoomWorkshop from '../../packages/tools/collaboration/src/RoomWorkshop.js';
import WorkshopBrowserSurface from '../../packages/tools/collaboration/src/WorkshopBrowserSurface.js';
import DemoOperationsPanel from './DemoOperationsPanel.js';
import FacilityLayoutPanel from '../../modules/logistica-industrial/runtime/FacilityLayoutPanel.js';
import FacilityLayoutBoard from '../../modules/logistica-industrial/runtime/FacilityLayoutBoard.js';

const byId = id => document.getElementById(id);
const PUBLIC_SCENE_ID = 'vr-robot-dispatch';
const VIEWER_WORLD_ID = 'public-' + PUBLIC_SCENE_ID;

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
  } else {ctx.camera.position.set(within('x', -6.4), within('y', 1.65), within('z', -8.6)); ctx.camera.lookAt(within('x', -8.65), 1.85, within('z', -6.8));}
  ctx.cameraRig.updateWorldMatrix(true, true); return true;
}

export async function startDemo({configuration, sceneURL, notice, openRooms, openEditor, getVoiceUserId, onBrowser}) {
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
  let host, documentModel, lighting, operationsPanel,stopped = false, uiElapsed = 0, overview = false;
  const abort = new AbortController(), listeners = [];
  const listen = (target, name, handler, options) => {target.addEventListener(name, handler, options); listeners.push(() => target.removeEventListener(name, handler, options));};
  browser.onDispose(async () => {stopped = true;if(recovery)recovery.dispose(); abort.abort(); listeners.splice(0).forEach(off => off()); clearTimeout(notice.timer);
    if (host) await host.dispose({force: true}); if (lighting) lighting.dispose(); if (documentModel) documentModel.dispose(); retireBrowser();
    if (window.smartTwinViewer && window.smartTwinViewer.context === ctx) window.smartTwinViewer = null;});
  const dispose = () => browser.dispose();
  const menu = byId('viewer-menu'), menuToggle = byId('viewer-menu-toggle');
  for(const [id,icon]of [['menu-home','home'],['menu-scenes','scenes'],['menu-guide','guide'],['menu-facility','overview'],['menu-camera','camera'],['menu-overview','overview'],['menu-xr','xr'],['drive','drive'],['pause','pause'],['restart','restart'],['operations','scenes'],['menu-controls','controls'],['menu-voice','sound'],['menu-account','account']])decorateMenuAction(byId(id),icon);
  let menuPage='home';
  const showMenuPage=page=>{
    menuPage=page;
    for(const name of ['home','guide','controls','camera'])byId('viewer-menu-'+name).hidden=name!==page;
    const title=byId('viewer-menu-title');title.textContent=({home:'Menú del recorrido',guide:'Guía del escenario',controls:'Controles y ayuda',camera:'Cámara y navegación'})[page];title.tabIndex=-1;
    menu.scrollTop=0;if(menu.open)title.focus({preventScroll:true});
  };
  const closeMenu = () => {
    if (menu.open) menu.close();
    // The dialog's close event is queued. Release its input gate before a
    // menu action tries to mount the forklift in the same click handler.
    ctx.publicDialogOpen = false; input.reset(); menuToggle.setAttribute('aria-expanded', 'false');
  };
  const openMenu=(page='home')=>{
    if (ctx.vrMode) return;
    ctx.publicDialogOpen = true; input.reset(); ctx.desktopLook.unlock();
    showMenuPage(page);menuToggle.setAttribute('aria-expanded', 'true');if(!menu.open)menu.showModal();
  };
  listen(menuToggle, 'click', () => openMenu());
  for(const page of ['guide','controls','camera'])listen(byId('menu-'+page),'click',()=>showMenuPage(page));
  for(const back of menu.querySelectorAll('.st-menu-back'))listen(back,'click',()=>{const page=menuPage;showMenuPage('home');byId('menu-'+page).focus();});
  listen(byId('viewer-menu-close'), 'click', closeMenu);
  listen(byId('menu-home'),'click',()=>{closeMenu();byId('home-link').click();});
  listen(byId('menu-voice'),'click',()=>{closeMenu();const launcher=document.querySelector('[data-voice-assistant-toggle]');if(launcher)launcher.click();});
  listen(byId('menu-overview'),'click',()=>{closeMenu();byId('overview').click();});
  listen(byId('menu-xr'),'click',()=>{closeMenu();const xr=byId('xr-action').querySelector('button');if(xr)xr.click();});
  listen(byId('menu-account'),'click',()=>{closeMenu();byId('workspace-link').click();});
  listen(menu,'click',event=>{if(event.target!==menu)return;const r=menu.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeMenu();});
  listen(menu, 'close', () => {if(menu.open)return;ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); input.reset(); menuToggle.setAttribute('aria-expanded', 'false');});
  browser.onDispose(closeMenu);
  const releaseTourInput=()=>{input.reset();ctx.desktopLook.unlock();if(ctx.demo)ctx.demo.driving.resetInput();};
  const openScenarios = () => { closeMenu(); releaseTourInput(); byId('back-scenes').click(); };
  listen(byId('menu-scenes'), 'click', openScenarios);
  const facilityPanel = new FacilityLayoutPanel({document, runtime: () => ctx.demo?.simulation, notify: notice,
    onOpen: () => { closeMenu(); releaseTourInput(); ctx.publicDialogOpen = true; },
    onClose: () => { ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); releaseTourInput(); menuToggle.focus(); }});
  browser.onDispose(() => facilityPanel.dispose());
  listen(byId('menu-facility'), 'click', () => facilityPanel.open());
  const headerActions = document.querySelector('.viewer-header .header-actions');
  const sceneEditButton = createSceneEditButton(headerActions, () => {
    releaseTourInput();
    openEditor(PUBLIC_SCENE_ID);
  });
  browser.onDispose(() => sceneEditButton.remove());
  const sceneSaveButton=createSceneSaveButton(headerActions,()=>{
    releaseTourInput();
    ctx.demo?.monitors?.progress.openPanel();
  });
  browser.onDispose(()=>sceneSaveButton.remove());
  const toggleVehicle=()=>{
    if(ctx.demo.paused)ctx.demo.setPaused(false);
    const driving=ctx.demo.driving,vehicle=driving.nearest();closeMenu();let result=false;
    if(driving.id)result=driving.unmount();else if(vehicle)result=driving.boardAndStart(vehicle.id);else notice('Acércate al montacargas y pulsa F para subir.');
    input.reset();return result;
  };
  const shortcuts=mountTourShortcuts({document,actions:[
    {id:'scenes',label:'Escenarios',icon:'scenes',action:openScenarios},
    {id:'overview',label:'Vista',icon:'overview',action:()=>byId('overview').click(),getState:()=>({pressed:overview})},
    {id:'flight',label:'Dron',icon:'move',action:()=>byId('viewer-menu-camera').querySelector('[data-camera-mode='+(ctx.desktopFlight?'walk':'drone')+']').click(),getState:()=>{const state=getSceneCameraMode(ctx);return{pressed:state.mode==='drone',disabled:state.blocked,title:state.reason||'Alternar caminar / vuelo dron'};}},
    {id:'controls',label:'Controles',icon:'controls',action:()=>openMenu('controls')},
    {id:'missions',label:'Misiones',icon:'results',action:()=>ctx.demo?.warehouse?.openMissions(),getState:()=>({hidden:!ctx.demo?.warehouse?.missionTablet,pressed:!!ctx.demo?.warehouse?.opened && ctx.demo.warehouse.missionTablet?.reading==='Misiones de la demo'})},
    {id:'warehouse',label:'Tableta WMS',icon:'tablet',shortcut:'8',action:()=>ctx.demo?.warehouse?.toggle(),getState:()=>({hidden:!ctx.demo?.warehouse,pressed:!!ctx.demo?.warehouse?.opened,title:'Tableta WMS · 8'})},
    {id:'dashboard',label:'Dashboard',icon:'scenes',action:()=>operationsPanel&&operationsPanel.open()},
    {id:'guide',label:'Ayuda',icon:'guide',action:()=>openMenu('guide')},
    {id:'camera',label:'Cámara',icon:'camera',action:()=>openMenu('camera')}
  ],onInteract:releaseTourInput});
  shortcuts.root.querySelector('[data-tour-tool="warehouse"]').dataset.warehouseAction='tablet';
  browser.onDispose(()=>shortcuts.dispose());
  const tourGuide=new PracticeGuideAvatar({context:ctx,document,window,onInteract:releaseTourInput,getTourState:()=>ctx.demo&&!stopped?{
    title:'Demostración industrial',
    lastMessage:ctx.demo.warehouse?.missionTablet?.guideInstruction || (ctx.drivingVehicle?'Usa el volante, las palancas y los pedales. Abre Controles para consultar la guía del montacargas.':ctx.desktopFlight?'Explora en dron con WASD. Q sube y E baja. Pulsa Dron para volver a caminar.':'Abre Misiones para elegir recepción, empaque o despacho. También puedes recorrer la instalación y seleccionar un equipo.')
  }:null});
  browser.onDispose(()=>tourGuide.dispose());
  const sceneDrone=createSceneDrone(ctx);browser.onDispose(()=>sceneDrone.dispose());
  const xrMenu=ctx.xrSceneMenu=new XRSceneMenu(ctx,{beforeOpen:()=>{closeMenu();if(ctx.voicePanel)ctx.voicePanel.close();},onRooms:openRooms,onBoard:toggleVehicle,onPause:()=>byId('pause').click(),onRestart:()=>byId('restart').click()});
  browser.onDispose(()=>{xrMenu.dispose();if(ctx.xrSceneMenu===xrMenu)delete ctx.xrSceneMenu;});
  ctx.beforeXRInput=()=>xrMenu.tick();browser.onDispose(()=>delete ctx.beforeXRInput);
  try {
    const response = await fetch(new URL(sceneURL, document.baseURI).href, {signal: abort.signal, credentials: 'omit'});
    if (!response.ok) throw new Error('No se pudo cargar la demostración (' + response.status + ').');
    const snapshot = await response.json(); if (stopped) return;
    // The public app is deliberately a single curated example, not an arbitrary
    // project loader or a URL-selectable project gallery.
    if (!snapshot.project || snapshot.project.id !== VIEWER_WORLD_ID) throw new Error('Este archivo no es la demostración pública autorizada.');
    documentModel = new SelectedSceneDocument(snapshot, scene);
    const finishes = new IndustrialFinishSystem(ctx, documentModel, {
      profiles: industrialPBR.PUBLIC_PROFILES, edges: industrialRendering.EQUIPMENT_EDGES,
      preserveMaps: true, stickers: false
    });
    lighting = createIndustrialEnvironment(scene, documentModel, ctx, finishes);
    ctx.beforeVoicePanelOpen = () => {closeMenu(); ctx.publicDialogOpen = false; input.reset(); ctx.desktopLook.unlock(); if (ctx.demo) ctx.demo.driving.resetInput();};
    host = createHost({catalog: createLocalCatalog([demoModule,createVoiceModule()]), worldId: VIEWER_WORLD_ID,
      grants: ['platform.scene', 'platform.document','platform.voice'], ports: {'platform.scene': ctx, 'platform.document': documentModel,'platform.voice':voicePort(ctx,{backendAvailable:configuration.backendAvailable===true,getUserId:getVoiceUserId,getDocument:()=>documentModel,getProject:()=>snapshot.project})}});
    await host.activate(DEMO_MODULE_ID, {functions: [DEMO_FUNCTION_ID]});
    await host.activate('shared.assistance', {functions:['assistant.voice']});
    if (stopped) {await host.dispose({force: true}); return;}

    const workshopHost = {
      ctx, client: {user: null}, message: notice, close: closeMenu, beforeImmersiveMenuOpen: () => input.reset(),
      editor: {document: documentModel, roomId: documentModel.roomId, root: documentModel.root, active: false,
        hooks: {unlock: () => ctx.desktopLook.unlock(), clearKeyboard: () => input.reset()}}
    };
    const workshop = ctx.workshop = workshopHost.workshop = new RoomWorkshop(workshopHost, {
      guideLabel: 'Guía', onGuide: () => ctx.vrMode ? xrMenu.open('guide') : openMenu('guide'), onRequestRoom: openRooms
    });
    const facilityBoard = new FacilityLayoutBoard(workshop, () => ctx.demo?.simulation);
    const workshopBrowser = new WorkshopBrowserSurface(workshopHost);
    workshop.onOpenBrowser = item => {
      const panel = workshop.view.nodes.get(item.id)?.node.userData.browserPanel;
      if (panel) camera.lookAt(panel.getWorldPosition(new THREE.Vector3()));
      workshopBrowser.open(item);
    };
    workshop.onCloseBrowser = () => workshopBrowser.close();
    browser.onDispose(() => {facilityBoard.dispose(); workshop.dispose(); delete ctx.workshop;});
    listen(window, 'keydown', event => {
      if (event.code === 'Escape' && !ctx.vrMode && workshop.mode !== 'select') workshop.setMode('select');
    });
    workshop.tick();
    pose(ctx, 'walk');
    tourGuide.mount();
    const tools = document.createElement('div'); tools.className = 'st-menu-camera-tools'; tools.setAttribute('aria-label', 'Cámara y captura del escenario');
    const modes = document.createElement('div'); modes.className = 'public-camera-modes'; modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'Modo de navegación'); tools.appendChild(modes);
    const releaseInput = () => {input.reset(); ctx.desktopLook.unlock(); ctx.demo.driving.resetInput();};
    const modeButtons = ['walk', 'drone'].map(mode => {
      const button = document.createElement('button'); button.type = 'button'; button.dataset.cameraMode = mode; button.textContent = mode === 'drone' ? 'Dron / vuelo' : 'Caminar';
      listen(button, 'click', () => {
        if (getSceneCameraMode(ctx).blocked) {notice(getSceneCameraMode(ctx).reason); return;}
        releaseInput();
        if (overview) {pose(ctx, 'walk'); overview = false; byId('overview').textContent = 'Vista general';}
        if (setDroneFlight(ctx, mode === 'drone', {clearInput: releaseInput, message: notice})) notice(mode === 'drone' ? 'Dron: WASD para desplazarte · Q subir · E bajar · Ctrl acelerar. En móvil usa Subir y Bajar.' : 'Caminar: recorre los pasillos con WASD o el mando táctil.');
        updateUI();
      }); modes.appendChild(button); return button;
    });
    for (const name of ['pointerdown', 'keydown', 'keyup']) listen(modes, name, event => {event.stopPropagation(); if (name === 'pointerdown') releaseInput();});
    const mediaHost = document.createElement('div'); mediaHost.className = 'public-scene-media'; tools.appendChild(mediaHost); byId('viewer-menu-camera').appendChild(tools);
    const capture = ctx.sceneCapture = new SceneCaptureController({getCanvas: () => renderer.domElement, document, window,
      getContext: () => ({active: !stopped && !ctx.publicFrameFailure, xr: !!ctx.vrMode, identity: VIEWER_WORLD_ID}), label: () => 'SmartTwin-demostracion-industrial'});
    const captureToolbar = new SceneCaptureToolbar({controller: capture, document, window, onInteract: releaseInput}); captureToolbar.mount(mediaHost);
    browser.onDispose(() => {captureToolbar.dispose(); capture.dispose(); tools.remove(); if (ctx.sceneCapture === capture) ctx.sceneCapture = null;});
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
      sceneEditButton.hidden = false;
      sceneSaveButton.hidden = !ctx.demo?.monitors?.progress;
      shortcuts.update();tourGuide.update();
      const stats = ctx.demo.stats(), driving = !!ctx.demo.driving.id;
      const cameraMode = getSceneCameraMode(ctx); tools.dataset.mode = cameraMode.mode;
      modeButtons.forEach(button => {button.disabled = cameraMode.blocked; button.setAttribute('aria-pressed', String(button.dataset.cameraMode === cameraMode.mode)); button.title = cameraMode.reason || (button.dataset.cameraMode === 'drone' ? 'Vuela por la instalación · Q subir · E bajar' : 'Volver a un apoyo peatonal libre');});
      document.body.classList.toggle('driving', driving); setMenuActionLabel(byId('drive'),driving ? 'Bajar del vehículo · F' : 'Subir y arrancar · F');
      setMenuActionLabel(byId('menu-overview'),overview?'Volver a caminar':'Vista general');byId('menu-overview').setAttribute('aria-pressed',String(overview));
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
        const now=performance.now();sceneDrone.update(now);tourGuide.frame(now);
        const presentation=ctx.demo.presentation;
        if(lighting.sync)presentation.run('la iluminación',()=>lighting.sync(delta));
        if((!ctx.publicDialogOpen||ctx.demoOperationsOpen||ctx.facilityAppearanceOpen)&&!ctx.publicFrameFailure&&!ctx.studioMenuOpen){host.step(delta);ctx.demo.present(delta,frame);}
        presentation.run('el taller',()=>{workshop.tick();workshopBrowser.tick();facilityBoard.tick();facilityPanel.tick();});
        if(operationsPanel)operationsPanel.step(delta);
        presentation.run('la cámara de inspección',()=>ctx.demo.driving.docking.renderBefore(scene,delta));
      },
      after({delta}) {capture.afterRender(); ctx.demo.driving.docking.postRender(); uiElapsed += delta; if (uiElapsed > .2) {uiElapsed = 0; updateUI();}}
    });
    browser.start(); updateUI(); byId('loading').hidden = true; document.body.classList.add('ready');
    window.smartTwinViewer = Object.freeze({
      getStats: () => ({app: 'public-viewer', sceneId: 'vr-robot-dispatch', frameCount: browser.stats().frames, primaryRenders: browser.stats().primaryRenders, contextLost: browser.stats().contextLost,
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
