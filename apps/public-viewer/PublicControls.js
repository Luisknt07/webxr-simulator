import {createHost, createLocalCatalog} from '../../packages/core/index.js';
import {bindSceneFeatures} from '../../packages/voice-assistant/SceneFeatures.js';
import {createVoiceModule} from '../../packages/voice-assistant/index.js';
import PracticeGuideAvatar from '../../packages/assistant-ui/PracticeGuideAvatar.js';
import {AudioListener} from 'three';
import IndustrialAudioSystem from '../../modules/logistica-industrial/functions/presentacion/runtime/IndustrialAudioSystem.js';
import museumAssets from '../../modules/turismo/functions/museo/public-assets.cjs';
import {getSceneCameraMode, setDroneFlight} from '../../packages/render-three/SceneCameraMode.js';
import {createSceneDrone} from '../../packages/render-three/FlightDrone.js';
import {publicXRFrame,releasePublicMirror} from '../../packages/scene-capture/XRCapture.js';
import PublicCapture from './PublicCapture.js';
import {decorateMenuAction,setMenuActionLabel,mountTourShortcuts} from '../../packages/navigation-ui/ExperienceMenu.js';
import {createSceneEditButton,createSceneSaveButton,createSceneAmbienceButton} from '../../packages/navigation-ui/ExperienceHeader.js';

const byId = id => document.getElementById(id);

// A scene supplies its own checkpoints, destinations and domain-specific actions.
// Camera movement, the save dialog, header and device controls have one lifecycle.
export function mountPublicControls(browser, {
  sceneId, notice, openEditor, openMonitor, progress, actions = [], stations = [], visit, roomTitle, openTour, openInterior, openCloud, openPhotos,
  overview = () => false, beforeMode, blocked = () => ''
}) {
  const ctx = browser.context, {renderer, input} = ctx;
  const events = new AbortController();
  const listen = (node, type, fn) => node.addEventListener(type, fn, {signal:events.signal});
  const releaseTourInput = () => {input.reset();ctx.desktopLook.unlock();ctx.demo?.driving.resetInput();};
  const museum = stations.length > 0;
  // The simulation and the native rooms share the same listener and mixer.
  // Audio is activated by the first interaction if autoplay is restricted.
  if (!ctx.audioListener) {
    ctx.audioListener = new AudioListener();
    ctx.camera.add(ctx.audioListener);
  }
  ctx.roomAmbience = museumAssets.ambience;
  const sound = byId('menu-sound'), volume = byId('scene-volume');
  function connectAudio(model) {
    const audio = ctx.sceneAudio = new IndustrialAudioSystem(ctx,model,ctx.demo?.simulation,null,notice);
    audio.onChange = () => {
      sound.setAttribute('aria-pressed',String(!audio.muted));
      sound.textContent = audio.muted ? 'Activar sonido' : 'Silenciar sonido';
      volume.value = String(Math.round(audio.volume*100));
      ambience.update();
    };
    listen(sound,'click',()=>{
      if (audio.muted) audio.activate();
      else audio.setMuted(true);
      audio.onChange();
    });
    listen(volume,'input',()=>{
      audio.setVolume(Number(volume.value)/100);
      if (audio.muted && audio.volume) audio.activate();
    });
    audio.start(ctx.roomId);
  }
  function updateAudio() {
    const audio = ctx.sceneAudio;
    if (!audio) return;
    if (audio.roomId !== ctx.roomId) audio.start(ctx.roomId);
    audio.sync(ctx.roomId,0,ctx.demo?.paused);
    ambience.update();
  }
  // Both tours own one assistant. Only a scene with a simulation needs
  // the document and scene capabilities in addition to voice.
  let guide, features;
  async function connectScene({model, voice, getTourState, sceneModule, functionId}) {
    const modules = [createVoiceModule()];
    const ports = {'platform.voice':voice};
    if (sceneModule) {
      modules.unshift(sceneModule);
      ports['platform.scene'] = ctx;
      ports['platform.document'] = model;
    }
    const host = createHost({catalog:createLocalCatalog(modules), worldId:'public-'+sceneId, grants:Object.keys(ports), ports});
    ctx.beforeVoicePanelOpen = () => {closeMenu();releaseTourInput();};
    let disposed = false;
    browser.onDispose(async () => {
      disposed = true;
      delete ctx.beforeVoicePanelOpen;
      features?.dispose();
      guide?.dispose();
      await host.dispose({force:true});
    });
    if (sceneModule) await host.activate(sceneModule.id, {functions:[functionId]});
    if (disposed) return null;
    connectAudio(model);
    features = bindSceneFeatures(ctx,host,{
      getRoom:()=>ctx.roomId, getModel:()=>model,
      onChange(next) {
        byId('menu-voice').hidden = !next.conversation;
        guide?.dispose();
        guide = null;
        if (next.jarvis) {
          guide = new PracticeGuideAvatar({context:ctx,document,window,onInteract:releaseTourInput,getTourState});
          guide.mount();
        }
      }
    });
    await features.sync();
    if (disposed) return null;
    return host;
  }
  const menu = byId('viewer-menu'), menuToggle = byId('viewer-menu-toggle');
  for(const [id,icon]of [['menu-bench','overview'],['menu-measure','edit'],['menu-sketch-3d','edit'],['menu-sketch','edit'],['menu-monitor','screen'],['menu-home','home'],['menu-cloud','overview'],['menu-atelier','home'],['menu-apartment','home'],['menu-photos','camera'],['menu-panorama','overview'],['menu-scenes','scenes'],['menu-guide','guide'],['menu-facility','overview'],['menu-camera','camera'],['menu-overview','overview'],['menu-xr','xr'],['drive','drive'],['pause','pause'],['restart','restart'],['operations','scenes'],['menu-controls','controls'],['menu-voice','sound'],['menu-account','account']])if(!byId(id).classList.contains('st-menu-action'))decorateMenuAction(byId(id),icon);
  let menuPage='home';
  const showMenuPage=page=>{
    menuPage=page;
    for(const name of ['home','guide','controls','camera'])byId('viewer-menu-'+name).hidden=name!==page;
    const title=byId('viewer-menu-title');title.textContent=({home:'Menú del recorrido',guide:'Guía del escenario',controls:'Controles y ayuda',camera:'Cámara y navegación'})[page];title.tabIndex=-1;
    menu.scrollTop=0;if(menu.open)title.focus({preventScroll:true});
  };
  const closeMenu = () => {
    if (menu.open) menu.close();
    // Release the input gate synchronously before running a scene action.
    ctx.publicDialogOpen = false; input.reset(); menuToggle.setAttribute('aria-expanded', 'false');
  };
  const openMenu=(page='home')=>{
    if (ctx.vrMode) return;
    ctx.publicDialogOpen = true; input.reset(); ctx.desktopLook.unlock();
    syncTools();
    showMenuPage(page);menuToggle.setAttribute('aria-expanded', 'true');if(!menu.open)menu.showModal();
  };
  listen(menuToggle, 'click', () => openMenu());
  for(const page of ['guide','controls','camera'])listen(byId('menu-'+page),'click',()=>showMenuPage(page));
  for(const back of menu.querySelectorAll('.st-menu-back'))listen(back,'click',()=>{const page=menuPage;showMenuPage('home');byId('menu-'+page).focus();});
  listen(byId('viewer-menu-close'), 'click', closeMenu);
  listen(byId('menu-home'),'click',()=>{closeMenu();byId('home-link').click();});
  listen(byId('menu-voice'),'click',()=>ctx.voicePanel?.open());
  listen(byId('menu-overview'),'click',()=>{closeMenu();byId('overview').click();});
  listen(byId('menu-xr'),'click',()=>{closeMenu();const xr=byId('xr-action').querySelector('button');if(xr)xr.click();});
  listen(byId('menu-account'),'click',()=>{closeMenu();byId('workspace-link').click();});
  listen(menu,'click',event=>{if(event.target!==menu)return;const r=menu.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeMenu();});
  listen(menu, 'close', () => {if(menu.open)return;ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); input.reset(); menuToggle.setAttribute('aria-expanded', 'false');});
  browser.onDispose(closeMenu);

  const openScenarios = () => { closeMenu(); releaseTourInput(); byId('back-scenes').click(); };
  listen(byId('menu-scenes'), 'click', openScenarios);
  for (const node of menu.querySelectorAll('[data-warehouse-only]')) node.hidden = museum;
  for (const node of menu.querySelectorAll('[data-museum-only]')) node.hidden = !museum;
  if (museum) listen(byId('menu-photos'),'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    if(ctx.sceneFeatures?.tour360!==false)openPhotos();
  });
  if (museum) for(const [id,tour] of [['menu-cloud','edificio'],['menu-atelier','atelier'],['menu-apartment','apartamento']])listen(byId(id),'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    if(ctx.sceneFeatures?.tour360!==false)openCloud(tour);
  });
  if (museum) listen(byId('menu-interior'),'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    if(ctx.sceneFeatures?.tour360!==false)openInterior();
  });
  if (museum) listen(byId('menu-panorama'),'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    if(ctx.sceneFeatures?.tour360!==false)openTour();
  });
  const destinations = byId('museum-stations');
  for (const station of stations) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = station.label;
    button.dataset.station = station.id;
    listen(button, 'click', () => {if (station.id === 'web' || station.id === 'presentation') focusMonitor(station.id);else {closeMenu();visit(station);}});
    destinations.appendChild(button);
  }
  const pen3d = byId('menu-sketch-3d'), measure = byId('menu-measure');
  const artwork=document.createElement('button');
  artwork.type='button';artwork.id='menu-artwork';artwork.textContent='Lienzos y esculturas';
  decorateMenuAction(artwork,'edit');
  if (museum) destinations.append(pen3d,artwork,measure);
  else pen3d.after(artwork);
  browser.onDispose(()=>artwork.remove());
  listen(artwork,'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    const w=ctx.workshop;
    if(!w?.editable||!w.sketchEnabled||ctx.drivingVehicle)return;
    w.setMode('pen3d');w.sketchPanel?.showArt();
  });
  const preferences = new Map();
  const toggles = [...byId('workshop-preferences').querySelectorAll('input')];
  const preferenceKey = () => 'smarttwin-tools:' + sceneId + ':' + ctx.roomId;
  // Visitors may hide a tool locally, never enable one the author or admin disabled.
  function syncTools() {
    const w = ctx.workshop;
    if (!w) return;
    const key = preferenceKey();
    if (!preferences.has(key)) {
      let saved;
      try {saved = JSON.parse(localStorage.getItem(key));} catch (_) { /* Session only. */ }
      preferences.set(key,{sketch:saved?.sketch===true,meter:saved?.meter===true});
    }
    w.hiddenTools = preferences.get(key);
    for (const box of toggles) {
      box.disabled = ctx.sceneFeatures?.[box.name] === false;
      box.checked = !box.disabled && !w.hiddenTools[box.name];
    }
    const linked = museum && ctx.room !== 0;
    artwork.hidden = pen3d.hidden = !w.sketchEnabled;
    measure.hidden = !w.meterEnabled;
    byId('menu-bench').hidden = linked || !w.meterEnabled;
    byId('menu-sketch').hidden = museum || !w.sketchEnabled;
    if (museum) {
      const profile=ctx.hallModules?.profile;
      if(profile && profile.id!=='artes')artwork.hidden=pen3d.hidden=true;
      const hideTour=ctx.sceneFeatures?.tour360===false || !!profile && profile.id!=='turismo';
      const allowed=id=>ctx.hallModules?.allows(id)!==false;
      byId('menu-atelier').hidden=hideTour || !allowed('atelier');
      byId('menu-apartment').hidden=hideTour || !allowed('apartamento');
      byId('menu-photos').hidden=hideTour || !allowed('plaza');
      byId('menu-cloud').hidden=hideTour || !allowed('edificio');
      byId('menu-interior').hidden=ctx.room!==0 || hideTour || !allowed('interior');
      byId('menu-panorama').hidden=ctx.room>=4 || hideTour || !allowed('galeria');
      destinations.toggleAttribute('data-linked',linked);
      const context = byId('museum-context');
      context.querySelector('strong').textContent = roomTitle();
      context.querySelector('p').textContent = ctx.room >= 4 && w.meterEnabled
        ? 'El metro mide el tablero virtual. La fotografía de 360° no tiene escala real.'
        : linked ? 'El taller guarda los dibujos y las medidas en esta sala. Pulsa Vista para volver.'
          : profile ? 'Elige un portal de '+profile.name+' o una herramienta compartida.' : 'Elige una herramienta o explora las puertas y las esferas.';
      for (const button of destinations.querySelectorAll('[data-station]')) {
        const key=button.dataset.station;
        button.hidden=key==='board' ? !w.sketchEnabled : linked ||
          !!profile && (key==='music' || key==='paint' && (profile.id!=='artes' || !allowed('mural')));
      }
      destinations.parentElement.hidden = !destinations.querySelector('button:not([hidden])');
    }
  }
  for (const box of toggles) listen(box,'change',()=>{
    const w = ctx.workshop;
    if (!w || box.disabled) return;
    w.hiddenTools[box.name] = !box.checked;
    try {localStorage.setItem(preferenceKey(),JSON.stringify(w.hiddenTools));} catch (_) { /* Session only. */ }
    w.syncTools();
    syncTools();
  });
  listen(pen3d,'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    const w = ctx.workshop;
    if (!w?.editable || !w.sketchEnabled || ctx.drivingVehicle) return;
    w.setMode('pen3d');
    notice(w.surfacePainting ? 'Pinta sobre el objeto. Elige Moverme para mirar alrededor.' :
      'Dibuja en el aire. Ajusta la distancia en Sketch.');
  });
  // Adapt the projection instead of backing the visitor through equipment.
  // Restore the normal lens on the first movement, turn or scene change.
  const camera = ctx.camera, eye = camera.position.clone();
  let focus;
  function endFocus() {
    if (!focus) return;
    camera.zoom = focus.zoom;
    camera.updateProjectionMatrix();
    ctx.watchingMonitor=false;
    document.body.classList.remove('watching-monitor');
    focus = null;
  }
  function fitMonitor() {
    if (!focus) return;
    if (ctx.vrMode || ctx.desktopFlight || ctx.drivingVehicle || ctx.room !== 0 ||
        camera.getWorldPosition(eye).distanceToSquared(focus.eye) > .01 ||
        Math.abs(camera.quaternion.dot(focus.rotation)) < .999 || focus.panel.bar.mode !== 'open') {
      endFocus();
      return;
    }
    if (focus.aspect === camera.aspect) return;
    focus.aspect = camera.aspect;
    const maxWidth = Math.min(camera.aspect * .90, 16/9 * .66);
    camera.zoom = Math.min(focus.zoom, maxWidth * 2 * focus.distance * Math.tan(camera.fov * Math.PI / 360) / focus.width);
    camera.updateProjectionMatrix();
  }
  async function focusMonitor(id='web') {
    closeMenu();
    releaseTourInput();
    endFocus();
    await openMonitor(museum?id:undefined);
    if (!events.signal.aborted) framePlayer(null,id==='presentation');
  }
  function framePlayer(board,presentation=false) {
    if (ctx.vrMode || ctx.room !== 0) return;
    const panel = board || [...ctx.workshop.view.nodes.values()].find(row=>row.item.kind==='browser' && (row.item.type==='presentation')===presentation);
    const screen = board ? panel.planes.find(face=>face.userData.workshopBoard) : panel?.node.userData.browserPanel;
    if (!screen) return;
    screen.updateWorldMatrix(true,false);
    if (!screen.geometry.boundingBox) screen.geometry.computeBoundingBox();
    const center = screen.getWorldPosition(eye.clone());
    camera.getWorldPosition(eye);
    const distance = eye.distanceTo(center);
    if (distance > 6 || camera.getWorldDirection(eye.clone()).dot(center.sub(eye).normalize()) < .99) return;
    const width = screen.geometry.boundingBox.getSize(eye.clone()).x * screen.getWorldScale(eye.clone()).x;
    focus = {panel,eye:eye.clone(),zoom:camera.zoom,rotation:camera.quaternion.clone(),width,distance};
    ctx.watchingMonitor=!board;
    document.body.classList.toggle('watching-monitor',ctx.watchingMonitor);
    fitMonitor();
  }
  listen(byId('menu-monitor'), 'click', ()=>focusMonitor());
  listen(byId('menu-bench'),'click',async()=>{
    closeMenu();releaseTourInput();endFocus();
    if(ctx.vrMode||ctx.drivingVehicle){notice('Acércate a la mesa a pie para tomar el metro.');return;}
    // Use the same walk-mode reset as the board before framing the worktop.
    if(museum)await visit(stations.find(s=>s.id==='board'));
    else if(!openMonitor('board'))return;
    if(events.signal.aborted)return;
    frameBench();
  });
  function frameBench(){
    const w=ctx.workshop;
    w.setMode('select');
    const bench=[...w.view.nodes.values()].find(row=>row.bench)?.bench;
    if(!bench){notice('La mesa de medición no está disponible.');return;}
    bench.root.visible=true;
    const target=bench.root.localToWorld(eye.clone().set(0,.945,0));
    const front=bench.root.getWorldDirection(eye.clone());
    const distance=Math.min(2.65,Math.max(.96,.66/(camera.aspect*Math.tan(camera.fov*Math.PI/360))));
    const next=target.clone().addScaledVector(front,distance);
    next.y=camera.getWorldPosition(eye).y;
    if(ctx.collisionWorld&&!ctx.collisionWorld.canOccupyCapsule(next,{height:1.65,eyeHeight:1.65,radius:.25})){
      notice('El pasillo frente a la mesa está ocupado.');return;
    }
    if(museum)ctx.cameraRig.position.copy(next).sub(camera.position);
    else camera.position.copy(next);
    ctx.cameraRig.updateWorldMatrix(true,true);
    camera.lookAt(target);ctx.resetCollisionPose?.();
    notice('Toma el metro amarillo y selecciona Objeto para comprobar las muestras.');
    return true;
  }
  listen(byId('menu-measure'),'click',()=>{
    closeMenu();releaseTourInput();
    if(focus?.panel.item.kind!=='board')endFocus();
    if(ctx.drivingVehicle||!ctx.workshop?.editable||!ctx.workshop.meterEnabled){
      notice('El metro no está disponible en este momento.');return;
    }
    ctx.workshop.setMode('distance');
    notice(museum && ctx.room>=4 ? 'Mide el tablero virtual. La imagen 360° no tiene escala real.' : '');
  });
  if(!museum)listen(byId('menu-sketch'),'click',()=>{
    closeMenu();releaseTourInput();endFocus();
    const board=openMonitor('board');
    if(board)framePlayer(board);
  });
  const header = document.querySelector('.viewer-header .header-actions');
  const ambience = createSceneAmbienceButton(header,()=>ctx.sceneAudio);
  const edit = createSceneEditButton(header, () => {releaseTourInput();openEditor(sceneId);});
  const view = {
    capture() {
      if (ctx.vrMode || ctx.drivingVehicle) return;
      return {
        eye:camera.getWorldPosition(eye).toArray(),
        heading:camera.quaternion.toArray(),
        anchor:ctx.desktopFlight ? ctx.desktopFlightAnchor?.position.toArray() : null,
        watching:focus?.panel.item.kind==='browser',presentation:focus?.panel.item.type==='presentation',board:focus?.panel.item.kind==='board'?focus.panel.item.id:undefined,overview:overview()
      };
    },
    restore(data) {
      if (ctx.vrMode || ctx.drivingVehicle || events.signal.aborted) return;
      endFocus();
      if (!museum && overview() !== !!data?.overview) byId('overview').click();
      if (!data) return;
      const vector = (values,n)=>Array.isArray(values) && values.length===n && values.every(Number.isFinite);
      if (!vector(data.eye,3) || !vector(data.heading,4)) return;
      const flying = ctx.room === 0 && vector(data.anchor,3);
      const start = eye.fromArray(flying ? data.anchor : data.eye);
      if (ctx.room < 4 && !data.overview && ctx.collisionWorld &&
          !ctx.collisionWorld.canOccupyCapsule(start,{radius:.25,height:1.65,eyeHeight:1.65})) return;
      ctx.desktopFlight = false;
      ctx.desktopFlightAnchor = null;
      ctx.cameraRig.position.copy(start).sub(camera.position);
      if (flying && setDroneFlight(ctx,true)) ctx.cameraRig.position.fromArray(data.eye).sub(camera.position);
      camera.quaternion.fromArray(data.heading).normalize();
      ctx.cameraRig.updateWorldMatrix(true,true);
      ctx.resetCollisionPose?.();
      if (data.watching) framePlayer(null,!!data.presentation);
      const board=ctx.workshop?.view.nodes.get(data.board);
      if(board?.item.kind==='board')framePlayer(board);
    }
  };
  const save = createSceneSaveButton(header, () => {releaseTourInput();progress()?.openPanel(view);});
  edit.hidden = false;

  const sceneDrone = createSceneDrone(ctx);
  const cameraState = () => {
    const state = getSceneCameraMode(ctx), reason = state.reason || blocked();
    return reason ? {...state,blocked:true,reason} : state;
  };
  function setMode(mode) {
    const state = cameraState();
    if (state.blocked) {notice(state.reason);return;}
    releaseTourInput();
    beforeMode?.();
    const touch = matchMedia('(pointer: coarse)').matches;
    if (setDroneFlight(ctx,mode === 'drone',{clearInput:releaseTourInput,message:notice})) {
      notice(mode === 'drone'
        ? touch ? 'Dron · Mantén Subir o Bajar para cambiar de altura.' : 'Dron · WASD para desplazarte · Q subir · E bajar · Ctrl acelerar.'
        : touch ? 'Camina con el pulgar izquierdo y mira con el derecho.' : 'Caminar · Usa WASD para desplazarte.');
    }
    update();
  }
  const shortcuts = mountTourShortcuts({document,onInteract:releaseTourInput,actions:[
    {id:'scenes',label:'Escenarios',icon:'scenes',action:openScenarios},
    {id:'overview',label:'Vista',icon:'overview',action:()=>byId('overview').click(),getState:()=>({pressed:overview(),title:byId('overview').textContent})},
    {id:'flight',label:'Dron',icon:'move',action:()=>setMode(ctx.desktopFlight?'walk':'drone'),getState:()=>{
      const state = cameraState();
      return {pressed:state.mode==='drone',disabled:state.blocked,title:state.reason||'Alternar entre caminar y volar'};
    }},
    {id:'controls',label:'Controles',icon:'controls',action:()=>openMenu('controls')},
    ...actions,
    {id:'guide',label:'Ayuda',icon:'guide',action:()=>openMenu('guide')},
    {id:'camera',label:'Cámara',icon:'camera',action:()=>openMenu('camera')}
  ]});
  const tablet = shortcuts.root.querySelector('[data-tour-tool="warehouse"]');
  if (tablet) tablet.dataset.warehouseAction = 'tablet';
  const tools = document.createElement('div'); tools.className = 'st-menu-camera-tools'; tools.setAttribute('aria-label', 'Cámara y captura del escenario');
  const modes = document.createElement('div'); modes.className = 'public-camera-modes'; modes.setAttribute('role', 'group'); modes.setAttribute('aria-label', 'Modo de navegación'); tools.appendChild(modes);
  const modeButtons = ['walk','drone'].map(mode => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.cameraMode = mode;
    button.textContent = mode === 'drone' ? 'Dron / vuelo' : 'Caminar';
    listen(button,'click',()=>setMode(mode));
    modes.appendChild(button);
    return button;
  });
  for (const name of ['pointerdown', 'keydown', 'keyup']) listen(modes, name, event => {event.stopPropagation(); if (name === 'pointerdown') releaseTourInput();});
  const mediaHost = document.createElement('div'); mediaHost.className = 'public-scene-media'; tools.appendChild(mediaHost); byId('viewer-menu-camera').appendChild(tools);
  const session = ctx.publicCaptureSession || {};
  const tour = session.current || new PublicCapture(session);
  tour.attach(ctx, mediaHost, releaseTourInput, closeMenu);

  function update() {
    guide?.update();
    save.hidden = !progress();
    shortcuts.update();
    const state = cameraState();
    tools.dataset.mode = state.mode;
    for (const button of modeButtons) {
      button.disabled = state.blocked;
      button.setAttribute('aria-pressed', String(button.dataset.cameraMode === state.mode));
      button.title = state.reason || (button.dataset.cameraMode === 'drone' ? 'Volar · Q subir · E bajar' : 'Volver a caminar');
    }
    artwork.disabled = pen3d.disabled = measure.disabled = byId('menu-sketch').disabled = byId('menu-monitor').disabled = !!ctx.drivingVehicle;
    setMenuActionLabel(byId('menu-overview'),byId('overview').textContent);
    byId('menu-overview').setAttribute('aria-pressed', String(overview()));
  }
  update();
  browser.onDispose(() => {
    events.abort();endFocus();
    ctx.sceneAudio?.dispose();
    ctx.camera.remove(ctx.audioListener);
    ctx.audioListener.getInput().disconnect();
    delete ctx.sceneAudio;
    progress()?.closePanel();
    if (museum) byId('menu-sketch').before(pen3d,measure);
    destinations.replaceChildren();
    edit.remove();save.remove();ambience.dispose();shortcuts.dispose();
    sceneDrone.dispose();
    releasePublicMirror(ctx);
    if (tour.view?.ctx === ctx) tour.dispose();
    tools.remove();
  });
  return {openMenu, closeMenu, menuToggle, endFocus, focusMonitor, framePlayer, frameBench, releaseTourInput, update, connectScene, syncTools,
    beforeRender(time) {features?.sync();updateAudio();fitMonitor();sceneDrone.update(time);guide?.frame(time);}, afterRender:delta=>publicXRFrame(ctx,delta)};
}
