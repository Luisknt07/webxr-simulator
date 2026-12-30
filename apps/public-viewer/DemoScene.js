import * as THREE from 'three';
import {createBrowserHost} from '../../packages/render-three/BrowserHost.js';
import {mountPublicControls} from './PublicControls.js';
import SelectedSceneDocument from './SelectedSceneDocument.js';
import {demoModule, DEMO_FUNCTION_ID} from './DemoRuntime.js';
import createIndustrialEnvironment from './IndustrialEnvironment.js';
import IndustrialFinishSystem from '../../modules/logistica-industrial/functions/presentacion/runtime/IndustrialFinishSystem.js';
import industrialPBR from '../../modules/logistica-industrial/functions/presentacion/schema/industrial-pbr.js';
import industrialRendering from '../../packages/render-three/schema/industrial-rendering.js';
import {voicePort} from '../../modules/logistica-industrial/integrations/VoiceAssistantBridge.js';
import {DemoRecovery} from './SceneResilience.js';
import XRAccessDialog from './XRAccessDialog.js';
import {setMenuActionLabel} from '../../packages/navigation-ui/ExperienceMenu.js';
import XRSceneMenu from '../../packages/navigation-ui/XRSceneMenu.js';
import {mountPublicWorkshop} from './PublicWorkshop.js';
import DemoOperationsPanel from './DemoOperationsPanel.js';
import FacilityLayoutPanel from '../../modules/logistica-industrial/runtime/FacilityLayoutPanel.js';
import FacilityLayoutBoard from '../../modules/logistica-industrial/runtime/FacilityLayoutBoard.js';
import {arrivalGuide} from '../../packages/navigation-ui/FloatingGuide.js';
import {publicSceneEntry} from '../../projects/smarttwin/SceneLibraryMetadata.mjs';
import {PUBLIC_SCENE_IDS, studyEntries} from './GalleryData.mjs';

const byId = id => document.getElementById(id);

function pose(ctx, mode) {
  if (!ctx.demo || ctx.demo.driving.id && !ctx.demo.driving.unmount()) return false;
  ctx.input.reset(); ctx.cameraRig.position.set(0, 0, 0); ctx.cameraRig.quaternion.set(0, 0, 0, 1);
  ctx.desktopFlight = false; ctx.desktopFlightAnchor = null;
  if (!ctx.vrMode && ctx.desktopLook) {ctx.desktopLook.unlock(); ctx.desktopLook.reset();}
  const bounds = ctx.demo.simulation.facilityLayout?.mounted?.bounds;
  const within = (axis, value) => bounds ? THREE.Math.clamp(value, bounds.min[axis] + .45, bounds.max[axis] - .45) : value;
  if(ctx.industrialStudy){
    const {spawn,view}=ctx.studyPose;
    const point=mode==='overview' && !ctx.vrMode ? view : spawn;
    const y=ctx.vrMode && ctx.xrReferenceSpaceType!=='local' ? 0 : point.y;
    const camera=ctx.vrMode?ctx.cameraRig:ctx.camera;
    camera.position.set(within('x',point.x),within('y',y),within('z',point.z));
    if(ctx.vrMode)camera.position.y=y;
    else camera.lookAt(0,1,0);
  } else if (ctx.vrMode) {
    // Only the rig changes in XR. The native headset pose remains untouched.
    ctx.cameraRig.position.set(within('x', -6.4), ctx.xrReferenceSpaceType === 'local' ? 1.65 : 0, within('z', -8.6));
    ctx.cameraRig.rotation.y=Math.atan2(-5.9,-10.1);
  } else if (mode === 'overview') {
    ctx.camera.position.set(within('x', -7.4), within('y', 4.6), within('z', 7.8)); ctx.camera.lookAt(3, 1, -2.8);
  } else {
    ctx.camera.position.set(within('x', -6.4), within('y', 1.65), within('z', -8.6));
    ctx.camera.lookAt(within('x', -.5), 1.24, within('z', 1.5));
  }
  ctx.cameraRig.updateWorldMatrix(true, true); return true;
}

import {warehouseReturn} from './HallModules.js';

export async function startDemo({configuration, snapshot, notice, openRooms, openEditor, getVoiceUserId, onBrowser, warehouseFromLobby, travel}) {
  const sceneId = snapshot?.project?.publicSceneId, worldId = 'public-' + sceneId;
  const study = studyEntries(configuration).find(row=>row.id===sceneId);
  if ((!study && !PUBLIC_SCENE_IDS.includes(sceneId)) || snapshot.project.id !== worldId) throw new Error('Este archivo no es una demostración pública autorizada.');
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
  ctx.industrialStudy=study;
  const retireBrowser = onBrowser(browser);
  const {renderer, scene, camera, cameraRig, graphics, input} = ctx;
  let host, documentModel, lighting, operationsPanel,stopped = false, uiElapsed = 0, overview = false;
  const listeners = [];
  const listen = (target, name, handler, options) => {target.addEventListener(name, handler, options); listeners.push(() => target.removeEventListener(name, handler, options));};
  browser.onDispose(async () => {stopped = true;if(recovery)recovery.dispose(); listeners.splice(0).forEach(off => off()); clearTimeout(notice.timer);
    if (lighting) lighting.dispose(); if (documentModel) documentModel.dispose(); retireBrowser();
    if (window.smartTwinViewer && window.smartTwinViewer.context === ctx) window.smartTwinViewer = null;});
  const dispose = () => browser.dispose();
  const toggleVehicle=()=>{
    if(ctx.demo.paused)ctx.demo.setPaused(false);
    const driving=ctx.demo.driving,vehicle=driving.nearest();closeMenu();let result=false;
    if(driving.id)result=driving.unmount();else if(vehicle)result=driving.boardAndStart(vehicle.id);else notice('Acércate al montacargas y selecciona Subir en el menú.');
    input.reset();return result;
  };
  function focusMonitor(kind='browser') {
    const workshop = ctx.workshop,board=kind==='board';
    if(study && workshop && !ctx.drivingVehicle && !workshop.items.some(row=>row.kind===kind)){
      documentModel.addStudyPanel(kind,ctx.studyPose.spawn);
      const editor=workshop.studio.editor;
      editor.changeVersion=(editor.changeVersion||0)+1;
      workshop.syncProjectSurfaces();
    }
    const item = workshop?.items.find(row => row.kind === kind && row.type !== 'presentation');
    const panel = item && workshop.view.nodes.get(item.id);
    if (!panel || ctx.vrMode || ctx.drivingVehicle) {
      notice(board?'Vuelve al recorrido a pie para ir a la pizarra.':'Vuelve al recorrido a pie para ir al monitor.');
      return;
    }
    if (!pose(ctx,'walk')) return;
    overview = false;
    byId('overview').textContent = 'Vista general';
    workshop.setMode('select');
    workshop.view.restoreFrame(panel);
    panel.bar?.setMode('open');
    const screen = board ? panel.planes.find(face=>face.userData.workshopBoard) : panel.node.userData.browserPanel;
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
    if (!clear) {notice('Despeja el pasillo frente al panel para acercarte.');return;}
    camera.position.copy(eye);
    camera.lookAt(center);
    cameraRig.updateWorldMatrix(true,true);
    ctx.resetCollisionPose?.();
    if(board)workshop.stationAction('draw',item.id);
    return panel;
  }
  const controls = mountPublicControls(browser,{
    sceneId, notice, openEditor, overview:()=>overview, progress:()=>ctx.demo?.monitors?.progress,
    beforeMode:()=>{if (overview) byId('overview').click();},
    openMonitor:focusMonitor, actions:[
      {id:'missions',label:'Misiones',icon:'results',action:()=>ctx.demo?.warehouse?.openMissions(),getState:()=>({hidden:!ctx.demo?.warehouse?.missionTablet,pressed:!!ctx.demo?.warehouse?.opened && ctx.demo.warehouse.missionTablet?.reading==='Misiones de la demo'})},
      {id:'warehouse',label:'Tableta WMS',icon:'tablet',shortcut:'8',action:()=>ctx.demo?.warehouse?.toggle(),getState:()=>({hidden:!ctx.demo?.warehouse,pressed:!!ctx.demo?.warehouse?.opened,title:'Tableta WMS · 8'})},
      {id:'dashboard',label:'Dashboard',icon:'scenes',action:()=>operationsPanel&&operationsPanel.open(),getState:()=>({hidden:!!study})}
    ]
  });
  const {closeMenu, openMenu, menuToggle, releaseTourInput} = controls;
  const facilityPanel = new FacilityLayoutPanel({document, runtime: () => ctx.demo?.simulation, notify: notice,
    onOpen: () => { closeMenu(); releaseTourInput(); ctx.publicDialogOpen = true; },
    onClose: () => { ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); releaseTourInput(); menuToggle.focus(); }});
  browser.onDispose(() => facilityPanel.dispose());
  listen(byId('menu-facility'), 'click', () => facilityPanel.open());
  const xrMenu=ctx.xrSceneMenu=new XRSceneMenu(ctx,{beforeOpen:()=>{closeMenu();if(ctx.voicePanel)ctx.voicePanel.close();},onRooms:openRooms,onBoard:toggleVehicle,onPause:()=>byId('pause').click(),onRestart:()=>byId('restart').click()});
  browser.onDispose(()=>{xrMenu.dispose();if(ctx.xrSceneMenu===xrMenu)delete ctx.xrSceneMenu;});
  ctx.beforeXRInput=()=>xrMenu.tick();browser.onDispose(()=>delete ctx.beforeXRInput);
  try {
    documentModel = new SelectedSceneDocument(snapshot, scene);
    if(study){
      ctx.roomId=documentModel.roomId;
      const {spawns,entities}=documentModel.studio;
      const marker=row=>documentModel.getObject(row?.objectId)?.position.clone();
      const spawn=marker(spawns?.[0]) || new THREE.Vector3(0,0,8);
      spawn.y=1.65;
      ctx.studyPose={spawn,view:marker(entities?.find(row=>row.type==='camera')) || spawn};
    }
    const finishes = new IndustrialFinishSystem(ctx, documentModel, {
      profiles: industrialPBR.PUBLIC_PROFILES, edges: industrialRendering.EQUIPMENT_EDGES,
      preserveMaps: true, stickers: false
    });
    lighting = createIndustrialEnvironment(scene, documentModel, ctx, finishes);
    host = await controls.connectScene({
      model:documentModel, sceneModule:demoModule, functionId:DEMO_FUNCTION_ID,
      voice:voicePort(ctx,{backendAvailable:configuration.backendAvailable===true,getUserId:getVoiceUserId,
        getDocument:()=>documentModel,getProject:()=>snapshot.project}),
      getTourState:()=>ctx.demo&&!stopped?{
        title:'Demostración industrial',
        lastMessage:ctx.demo.warehouse?.missionTablet?.guideInstruction || (ctx.drivingVehicle?'Usa el volante, las palancas y los pedales. Abre Controles para consultar la guía del montacargas.':ctx.desktopFlight?'Explora en dron con WASD. Q sube y E baja. Pulsa Dron para volver a caminar.':'Abre Misiones para elegir recepción, empaque o despacho. También puedes recorrer la instalación y seleccionar un equipo.')
      }:null
    });
    if (!host || stopped) return;

    const {workshop, surface: workshopBrowser} = mountPublicWorkshop(browser, documentModel, {
      notice, project:study?snapshot.project:undefined, close: closeMenu, openRooms, onGuide: () => ctx.vrMode ? xrMenu.open('guide') : openMenu('guide')
    });
    const facilityBoard = new FacilityLayoutBoard(workshop, () => ctx.demo?.simulation);
    browser.onDispose(() => facilityBoard.dispose());
    controls.syncTools();
    workshop.tick();
    pose(ctx, 'walk');
    const details=study && publicSceneEntry({...study,included:true},true);
    const arrival=arrivalGuide(ctx,scene,study?.name||'Bodega Industrial',
      study ? details.objective||details.description :
        'Observa cómo se clasifica la carga. Sigue las bandas hasta el robot y usa el montacargas para llevar los pallets a la estantería.');
    browser.onDispose(()=>arrival.dispose());
    const updateReturn=warehouseFromLobby?warehouseReturn(browser,travel):null;
    if(study){
      const back=document.createElement('a');
      back.href='#proyectos/industria';back.className='study-back';back.textContent='← Proyectos';
      document.body.append(back);
      browser.onDispose(()=>back.remove());
    }
    if(updateReturn)ctx.returnToLobby=()=>travel('original-hall','industria');
    const xrHelp=new XRAccessDialog(ctx);browser.onDispose(()=>xrHelp.dispose());
    browser.mountXR(byId('xr-action'), {className: 'viewer-xr-button', spawn: [4, 0, 8],
      buttonOptions:{enterLabel:'Realidad virtual',exitLabel:'Salir de RV',retryLabel:'Reintentar RV',unavailableLabel:'Realidad virtual'},
      onUnavailable:(details,entry)=>xrHelp.open(details,entry),
      beforeChange: () => ctx.demo.driving.unmount(true),
      afterChange: active => {if (active) pose(ctx, 'walk');else {xrMenu.close();xrMenu.releaseResources();} document.body.classList.toggle('immersive', active);}});
    listen(byId('overview'), 'click', () => {const next = !overview; if (pose(ctx, next ? 'overview' : 'walk')) {overview = next; byId('overview').textContent = overview ? 'Volver a caminar' : 'Vista general';}});
    byId('overview').textContent = 'Vista general';
    listen(byId('drive'), 'click', toggleVehicle);
    const hasVehicle=!!ctx.demo.stats().vehicle;
    byId('operations').hidden=!!study;
    byId('drive').hidden=!hasVehicle;
    if(!study){
      operationsPanel=new DemoOperationsPanel({document,window,operations:ctx.demo.operations,notify:notice,onStart:()=>ctx.demo.setPaused(false),onRestart:()=>{ctx.demo.restart();input.reset();notice('Escenario reiniciado. Autoriza las entradas desde recepción.');},onOpen:()=>{closeMenu();releaseTourInput();ctx.demoOperationsOpen=true;ctx.publicDialogOpen=true;},onClose:()=>{ctx.demoOperationsOpen=false;ctx.publicDialogOpen=false;input.reset();ctx.demo.driving.resetInput();}});
      browser.onDispose(()=>operationsPanel.dispose());listen(byId('operations'),'click',()=>operationsPanel.open());
    }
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
      controls.update();
      updateReturn?.();
      const stats = ctx.demo.stats(), driving = !!ctx.demo.driving.id;
      document.body.classList.toggle('driving', driving); setMenuActionLabel(byId('drive'),driving ? 'Bajar del vehículo · F' : 'Subir y arrancar · F');
      const locked = ctx.desktopLook.isLocked;
      document.body.classList.toggle('look-locked', locked);
      const nearby = !driving && ctx.demo.driving.nearest();
      byId('navigation-hint').textContent = driving ? '' : locked ? nearby ? 'F · Subir al montacargas    Shift · Correr    Esc · Liberar mouse' : 'W A S D · Caminar    Shift · Correr    Esc · Liberar mouse' : input.pointerLockUnavailable ? 'Mantén clic y arrastra · Mirar    W A S D · Caminar    Shift · Correr' : 'Clic en la escena · Mirar    W A S D · Caminar    Shift · Correr';
      setMenuActionLabel(byId('pause'),stats.paused ? 'Continuar' : 'Pausar'); byId('pause').setAttribute('aria-pressed', String(stats.paused));
      const robotProgress = (stats.robots || []).map((robot, index) => 'Robot '+(index+1)+': '+robot.completed+' cajas').join(' · ');
      byId('demo-progress').textContent = ctx.publicFrameFailure ? 'Simulación interrumpida · Menú → Reiniciar.' : stats.paused ? 'Simulación en pausa · puedes seguir explorando.' : study ? study.name+' · '+stats.products+' en proceso' : stats.vehicle && stats.vehicle.delivered >= 2 ? 'Dos pallets entregados · explora la estantería y consulta el monitor.' : stats.vehicle && stats.vehicle.carrying ? 'Pallet recogido · baja la carga y sigue la ruta hasta su destino.' : stats.belt && stats.belt.packages ? 'Pallet listo en la banda · alinea las horquillas y recoge la carga. '+robotProgress : robotProgress+' · Observa las dos líneas y consulta sus datos en el monitor.';
      byId('reticle').classList.toggle('hovering', !!ctx.desktopControllerData.currentIntersection);
    }
    browser.setFrameHandler({
      before({delta, frame}) {
        controls.beforeRender(performance.now());
        const presentation=ctx.demo.presentation;
        if(lighting.sync)presentation.run('la iluminación',()=>lighting.sync(delta));
        if((!ctx.publicDialogOpen||ctx.demoOperationsOpen||ctx.facilityAppearanceOpen)&&!ctx.publicFrameFailure&&!ctx.studioMenuOpen){host.step(delta);ctx.demo.present(delta,frame);}
        presentation.run('el taller',()=>{workshop.tick();facilityBoard.tick();facilityPanel.tick();});
        if(operationsPanel)operationsPanel.step(delta);
        presentation.run('la cámara de inspección',()=>ctx.demo.driving.docking.renderBefore(scene,delta));
      },
      after({delta}) {arrival.update(!ctx.drivingVehicle&&!ctx.publicDialogOpen&&!ctx.workshopToolActive);workshopBrowser.tick(); controls.afterRender(delta); ctx.demo.driving.docking.postRender(); uiElapsed += delta; if (uiElapsed > .2) {uiElapsed = 0; updateUI();}}
    });
    browser.start(); updateUI(); byId('loading').hidden = true; document.body.classList.add('ready');
    window.smartTwinViewer = Object.freeze({
      getStats: () => ({app: 'public-viewer', sceneId, frameCount: browser.stats().frames, primaryRenders: browser.stats().primaryRenders, contextLost: browser.stats().contextLost,
        render: {...renderer.info.render}, memory: {...renderer.info.memory}, graphics: graphics.getStats(), lighting: {...lighting.stats, ceiling: {...lighting.stats.ceiling}, surfaceDetail: {...lighting.stats.surfaceDetail}, equipment: finishes.getStats()}, simulation: ctx.demo.stats(), renderBudget:ctx.demo.simulation.nativeRenderBanks&&ctx.demo.simulation.nativeRenderBanks.getStats(),contextRecovery:{losses:browser.stats().contextLosses,resources:browser.stats().contextResources},
        activeFunctions: ctx.voiceAssistant ? [DEMO_FUNCTION_ID,'assistant.voice'] : [DEMO_FUNCTION_ID], requestsAPI: configuration.backendAvailable === true, immersive: ctx.vrMode,
        frameError: browser.stats().frameError, frameErrors: browser.stats().frameErrors, lastFrameError:browser.stats().lastFrameError,
        lastFailure:ctx.lastPublicFrameFailure||null,recovery:recovery.stats(),displayErrors:ctx.demo.presentation.stats()}),
      dispose,
      // Explicit QA facade: no editor or networking object is constructed.
      context: ctx, host, document: documentModel, THREE
    });
    return window.smartTwinViewer;
  } catch (error) {await dispose(); throw error;}
}
