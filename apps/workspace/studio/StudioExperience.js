import * as THREE from 'three';
import SharedLobby from './SharedLobby.js';
import playRoutes from '../PlayRoute.cjs';
import StudioClient, {StudioRoomConnection} from './StudioClient.js';
import StudioTools from '../../../modules/logistica-industrial/integrations/StudioTools.js';
import EducationRuntime from '../../../modules/educacion/functions/aprendizaje/runtime/EducationRuntime.js';
import {avatarBadge} from '../../../packages/tools/collaboration/src/Avatar.js';
import mountAvatarProfile from './AvatarProfilePanel.js';
import {PRESENTATIONS} from '../../../packages/tools/collaboration/shared/avatar-appearance.cjs';
import {capturePresence,captureXRBody} from '../../../packages/tools/collaboration/src/AvatarTracking.js';
import {captureSimulation, restoreSimulation} from '../../../modules/logistica-industrial/runtime/SimulationCheckpoint.js';
import demoStock from '../../../projects/smarttwin/PublicDemoStock.cjs';
import FacilityLayoutPanel from '../../../modules/logistica-industrial/runtime/FacilityLayoutPanel.js';
import FacilityLayoutBoard from '../../../modules/logistica-industrial/runtime/FacilityLayoutBoard.js';
import SharedGrabs from '../../../packages/tools/collaboration/src/SharedGrabs.js';
import RemotePresentation from '../../../packages/tools/collaboration/src/RemotePresentation.js';
import PresenceAvatar from '../../../packages/tools/collaboration/src/PresenceAvatar.js';
import LocalDriverAvatar from '../../../packages/tools/collaboration/src/LocalDriverAvatar.js';
import RoomMedia from '../../../packages/tools/collaboration/src/RoomMedia.js';
import RoomVisuals from '../../../packages/tools/collaboration/src/RoomVisuals.js';
import SessionDock from '../../../packages/tools/collaboration/src/SessionDock.js';
import {mountLibraryManager} from '../../../packages/navigation-ui/LibraryManager.js';
import AdminWorkspace from './AdminWorkspace.js';
import ImmersiveStudioMenu from './ImmersiveStudioMenu.js';
import VehicleMissionOverlay from '../../../packages/tools/editor/src/VehicleMissionOverlay.js';
import PracticeCampaignHost from '../../../modules/logistica-industrial/practices/runtime/PracticeCampaignHost.js';
import {setEditorIcon} from '../../../packages/tools/editor/src/EditorIcons.js';
import {getSceneCameraMode,setDroneFlight} from '../../../packages/render-three/SceneCameraMode.js';
import {createSceneDrone} from '../../../packages/render-three/FlightDrone.js';
import SceneCaptureController from '../../../packages/scene-capture/SceneCaptureController.js';
import SceneCaptureToolbar from '../../../packages/scene-capture/SceneCaptureToolbar.js';
import PracticeGuideAvatar from '../../../packages/assistant-ui/PracticeGuideAvatar.js';
import mountRoomAudioControls from './RoomAudioControls.js';
import RoomPresentationView from '../../../packages/tools/collaboration/src/RoomPresentationView.js';
import mountRoomPresentationControls from './RoomPresentationControls.js';
import RoomWorkshop from '../../../packages/tools/collaboration/src/RoomWorkshop.js';
import XRWristConsole from '../../../packages/navigation-ui/XRWristConsole.js';
import mountWorkshopPanel,{mountWorkshopBanner} from './WorkshopPanel.js';
import WorkshopBrowserSurface from '../../../packages/tools/collaboration/src/WorkshopBrowserSurface.js';
import {connectExperienceHeader,createSceneEditButton,createSceneSaveButton,createSceneAmbienceButton} from '../../../packages/navigation-ui/ExperienceHeader.js';
import {menuAction,menuSection,mountTourShortcuts} from '../../../packages/navigation-ui/ExperienceMenu.js';

const ROOM_IDS = ['hall', 'sound', 'photogrammetry', 'vertigo', 'panoramastereo', 'panorama1', 'panorama2', 'panorama3', 'panorama4', 'panorama5'];
function el(tag, text, parent, className) { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; if (parent) parent.appendChild(node); return node; }
function button(parent, text, action, className) { const node = el('button', text, parent, className); node.type = 'button'; node.addEventListener('click', action); return node; }
function studioIcon(element,name) { if(typeof setEditorIcon==='function')setEditorIcon(element,name);return element; }
function input(parent, label, type = 'text', value = '') { const row = el('label', label, parent), node = el('input', undefined, row); node.type = type; node.value = value; return node; }
function select(parent, label, options, value) { const row = el('label', label, parent), node = el('select', undefined, row); options.forEach(option => { const item = el('option', option.label || option, node); item.value = option.value || option; }); node.value = value; return node; }

export default class StudioExperience {
  constructor(editor, vrButton) {
    this.editor = editor; this.ctx = editor.ctx; this.client = new StudioClient(); this.ctx.studio = this;
    this.meeting=new SharedLobby(this);
    this.client.onSessionChange = error => this.invalidateAccount(error);
    editor.projectClient.identityProvider = () => this.client.user && this.client.user.id;
    editor.projectClient.onSessionChange = error => this.invalidateAccount(error);
    this.tools = new StudioTools(editor); this.education = new EducationRuntime(editor, this.client); this.mountLibraryManager = mountLibraryManager; this.administration = new AdminWorkspace(this); this.avatars = new Map(); this.roomRevision = 0;
    this.practiceCampaign=new PracticeCampaignHost(this);
    this.sceneToolbars=new Set();
    if(this.ctx.renderer&&this.ctx.renderer.domElement&&typeof this.ctx.renderer.domElement.getContext==='function'){
      this.sceneCapture=new SceneCaptureController({graphics:this.ctx.graphics,xrMirror:true,
        monitorSurface:()=>this.workshopBrowserSurface,
        monitorView:()=>this.workshop?.view,
        monitorObscured:()=>this.ctx.studioMenuOpen,
        roomMedia:()=>this.room ? this.roomMedia : null,
        meetingId:()=>this.room?.id,
        presentation:()=>this.roomPresentation?.overlay && this.roomMedia.screen.element(),
        drawMonitors:(...args)=>this.workshopBrowserSurface?.drawMonitors(...args),closeCamera:()=>this.close(),
        getCanvas:()=>this.ctx.renderer.domElement,document,window,getContext:()=>this.captureContext(),label:()=>this.editor.currentProject&&this.editor.currentProject.name||'SMART-TWIN'});
      this.ctx.sceneCapture=this.sceneCapture;
      // A drawer is temporary. Keep one download listener and the selected
      // camera settings while moving the controls between drawer and practice.
      const hosts = new Set();
      this.ctx.ensureCaptureToolbar = () => {
        if (!this.captureToolbar) {
          this.captureParking = document.createElement('div');
          this.captureParking.hidden = true;
          document.body.appendChild(this.captureParking);
          this.captureToolbar = new SceneCaptureToolbar({controller:this.sceneCapture,document,window,onInteract:()=>{
            this.editor.hooks.unlock();this.editor.hooks.clearKeyboard();this.ctx.vehicleDriving?.resetInput?.();
          }});
          this.captureToolbar.mount(this.captureParking);
        }
        return this.captureToolbar;
      };
      this.ctx.mountSceneCaptureToolbar = host => {
        this.ctx.ensureCaptureToolbar();
        hosts.add(host);
        const root = this.captureToolbar.root;
        host.appendChild(root);
        return {dispose:()=>{
          if (hosts.delete(host) && root.parentNode === host) ([...hosts].pop() || this.captureParking).appendChild(root);
        }};
      };
    }
    this.originalEnter = editor.enter.bind(editor);
    editor.enter = () => { if (this.room) { this.message('Sal de la sala compartida para editar el proyecto.'); return; } if (this.client.configured && (!this.client.user || !this.client.user.permissions.editor)) { this.open('account'); return; } this.close(); return this.originalEnter(); };
    this.build(vrButton); this.bindSimulation(); this.sharedGrabs = new SharedGrabs(this); this.presentation = new RemotePresentation();
    this.roomVisuals=new RoomVisuals(this);
    this.roomMedia=new RoomMedia(this,{onChange:()=>{this.renderRoomMedia();this.renderParticipants();if(this.sessionDock)this.sessionDock.update();},onVisual:(value,stream)=>this.roomVisuals.receive(value,stream)});
    this.roomPresentation=new RoomPresentationView(this);
    this.workshop=new RoomWorkshop(this);
    this.workshop.onChange=()=>this.renderRoomMedia();
    this.workshopBrowserSurface=new WorkshopBrowserSurface(this);if(document.body)this.workshopBanner=mountWorkshopBanner(this);this.workshop.onOpenBrowser=(item,hit)=>this.workshopBrowserSurface.activate(item,hit);this.workshop.onCloseBrowser=()=>this.workshopBrowserSurface.close();
    this.workshop.onOpenAddress=item=>this.workshopBrowserSurface.openAddress(item);
    this.facilityBoard = new FacilityLayoutBoard(this.workshop, () => editor.simulation);
    window.addEventListener('pagehide', () => { this.facilityBoard.dispose(); this.facilityPanel?.dispose(); }, {once: true});
    this.localDriverAvatar=new LocalDriverAvatar(this.ctx);
    this.sceneDrone=createSceneDrone(this.ctx);
    window.addEventListener('pagehide',()=>{this.localDriverAvatar.dispose();this.sceneDrone.dispose();this.meeting.dispose();this.roomMedia.dispose();this.roomPresentation.dispose();this.workshop.dispose();this.workshopBrowserSurface.dispose();if(this.wristConsole)this.wristConsole.dispose();if(this.workshopBanner)this.workshopBanner.dispose();if(this.sessionDock)this.sessionDock.dispose();});
    this.immersiveMenu = new ImmersiveStudioMenu(this);this.wristConsole=new XRWristConsole(this);
    this.missionOverlay = new VehicleMissionOverlay();
    this.refreshGuide = () => {
      this.practiceGuideAvatar?.dispose();
      this.practiceGuideAvatar = null;
      if (this.ctx.sceneFeatures?.jarvis === false) return;
      this.practiceGuideAvatar = new PracticeGuideAvatar({context:this.ctx,document,window,onInteract:()=>{this.editor.hooks.unlock();this.editor.hooks.clearKeyboard();},getTourState:()=>!this.editor.initializing&&!this.editor.loadingProject&&this.client.user&&!this.editor.practiceController?{
        title:this.editor.currentProject&&this.editor.currentProject.name||'Explora el escenario',
        lastMessage:this.editor.demoWarehouse?.missionTablet?.guideInstruction || (this.ctx.drivingVehicle?'Manipula los mandos del vehículo. Consulta Controles para conocer sus funciones.':this.ctx.desktopFlight?'Explora en dron. Q sube y E baja. Pulsa Dron para volver a caminar.':this.editor.demoWarehouse?.missionTablet?'Abre Misiones para elegir recepción, empaque o despacho. También puedes recorrer la instalación y seleccionar un equipo.':'Recorre la escena y selecciona sus objetos. Usa Guía para consultar la documentación.')
      }:null});
      this.practiceGuideAvatar.mount();
    };
    if (!this.ctx.frameworkHost) this.refreshGuide();
    const startRuntime = editor.startRuntime.bind(editor);
    editor.startRuntime = options => {
      if (this.sharedGrabs) this.sharedGrabs.detach();
      startRuntime(options);
      if (!options?.keepView) this.applySpawn();
    };
    const applyProject = editor.applyServerProject.bind(editor);
    editor.applyServerProject = async (project, ...options) => {
      await this.education.saveProgress();
      if (this.client.user && this.education.pending.size && editor.currentProject && editor.currentProject.id !== project.id) throw new Error('El progreso está pendiente de guardar. Reintenta desde Mi progreso antes de cambiar de proyecto.');
      const result = await applyProject(project, ...options); this.tools.refreshLabels(); await this.education.restoreProgress(); return result;
    };
    this.ready = this.initialize();
    window.addEventListener('pagehide', () => { this.sceneCaptureDisposed=true;this.ambienceButton?.dispose();if(this.tourShortcuts)this.tourShortcuts.dispose();if(this.sceneToolbars)for(const toolbar of [...this.sceneToolbars])toolbar.dispose();this.captureToolbar?.dispose();this.captureParking?.remove();if(this.sceneCapture)this.sceneCapture.dispose();this.practiceGuideAvatar?.dispose();this.connection.stop(); this.education.saveProgress(); this.missionOverlay.dispose(); });
    // A cached execution document has already retired its module resources on
    // pagehide. Reconstruct it once instead of resuming a half-disposed world.
    window.addEventListener('pageshow', event => { if (event.persisted && ['/play','/editor'].includes(new URL(window.location).pathname)) window.location.reload(); });
    this.connection = new StudioRoomConnection(this.client, {interval: 250, getPose: () => this.pose(), onRoom: room => this.receiveRoom(room), onEvents: (events, room) => this.applyEvents(events, room), onError: error => this.roomConnectionError(error)});
  }
  async initialize() {
    try {
      const identity = this.editor.initialIdentity ? await Promise.resolve(this.editor.initialIdentity) : await this.client.me();
      if (identity) { this.client.user = identity.user || null; this.client.capabilities = identity.capabilities; this.client.configured = identity.configured; }
      this.online = !(identity && identity.staticPublic);
      if (identity && identity.staticPublic) this.connectionError = 'Esta publicación pública es estática. Las cuentas, proyectos privados y sesiones compartidas requieren el servidor de SMART-TWIN Simulator.';
    }
    catch (error) { this.online = false; this.connectionError = error.message; }
    if (this.client.configured && (!this.client.user || !this.client.user.permissions.editor) && this.editor.active) { this.editor.leave(); this.open('account'); }
    this.identity();
    if (this.editor.editorEnabled && new URL(window.location).searchParams.get('editScene') === '1' && !this.client.user) {
      this.open('account');
      this.message('Inicia sesión para editar este escenario.');
      return;
    }
    const studio = this.editor.document.studio;
    const requestedRoom = new URL(window.location).searchParams.get('room');
    if (!this.editor.editorEnabled && !ROOM_IDS.includes(requestedRoom) && studio && ROOM_IDS.includes(studio.startRoomId) && ROOM_IDS.indexOf(studio.startRoomId) !== this.ctx.room) await this.editor.hooks.gotoRoom(ROOM_IDS.indexOf(studio.startRoomId));
    this.tools.refreshLabels(); await this.education.restoreProgress().catch(error => this.message(error.message));
    this.applySpawn();
    if(this.needsAvatarSetup()){if(requestedRoom&&!ROOM_IDS.includes(requestedRoom))this.prepareRoomEntry(()=>this.joinRoom(requestedRoom));else{this.avatarNext=()=>this.continueInitialExperience();this.open('avatar');}return;}
    await this.continueInitialExperience();
  }
  async continueInitialExperience(){
    const invitation = new URL(window.location).searchParams.get('room');
    if (invitation && !ROOM_IDS.includes(invitation) && this.client.user) {this.prepareRoomEntry(()=>this.joinRoom(invitation));return;}
    if(new URL(window.location).pathname==='/play'){await this.editor.ready;const params=new URL(window.location).searchParams;if(params.has('practice')){try{const restored=this.practiceCampaign.navigationSettings(params);if(!restored.restored){window.location.replace('/play?configure='+encodeURIComponent(params.get('practice')));return;}await this.practiceCampaign.startConfigured(params.get('practice'),restored.settings,{createRoom:params.get('group')==='create'});}catch(error){this.message(error.message);this.open('scenes');}}else if(!['scene','libraryScene','project'].some(key=>params.get(key)))this.open('scenes');if(['rooms','scenes','examples'].includes(params.get('panel')))this.open(params.get('panel'));}
  }
  needsAvatarSetup(){return !!(this.client.user&&this.client.user.avatar&&this.client.user.avatar.configured!==true);}
  showConnectedRoom(){if(this.room?.state?.practice)this.close();else this.open('rooms');}
  prepareRoomEntry(action){this.avatarSession=true;this.avatarNext=async()=>{await action();this.showConnectedRoom();if(this.room&&this.client.user.avatar.representation==='camera'&&!this.ctx.vrMode)await this.roomMedia.requestCameraOnConnect();};this.open('avatar');}
  async avatarSaved(){const next=this.avatarNext;this.avatarNext=null;this.avatarSession=false;this.identity();this.close();if(next){try{await next();}catch(error){this.open('rooms');this.message(error.message);}}else this.open('personal');}
  identity() {
    if(this.practiceCampaign)this.practiceCampaign.identityChanged();
    this.education.accountChanged();
    this.applyPreferences();
    this.identityData = {user: this.client.user}; this.user = this.client.user;
    if (this.editor.accessView) this.editor.accessView.user = this.client.user || null;
    if (this.editor.projectTabs) this.editor.projectTabs.syncIdentity();
    this.accountButton.textContent = ''; if (this.client.user) { this.accountButton.appendChild(avatarBadge(this.client.user.avatar,this.client.user.profileImage)); this.accountButton.appendChild(document.createTextNode(this.client.user.displayName)); }
    else this.accountButton.textContent = this.editor.staticPublic ? 'Vista pública' : 'Iniciar sesión';
    if (this.editor.shell) this.editor.shell.refresh();
    if (this.immersiveMenu) this.immersiveMenu.identityChanged();
  }
  applyPreferences(value) {
    let preferences = value || this.client.user && this.client.user.preferences;
    if (!preferences) { try { preferences = JSON.parse(localStorage.getItem('hello-studio-preferences') || 'null'); } catch (_) { /* Preferences are optional. */ } }
    preferences = preferences || {handedness: this.ctx.handedness || 'right', locomotion: 'smooth'};
    const explicit = new URL(window.location).searchParams.get('handedness');
    const hand = !value && ['left', 'right'].includes(explicit) ? explicit : preferences.handedness;
    if (['left', 'right'].includes(hand)) {
      if (this.ctx.raycontrol && this.ctx.raycontrol.changeHandedness) this.ctx.raycontrol.changeHandedness(hand);
      if (this.ctx.desktopControllerData && this.ctx.desktopControllerData.inputSource) this.ctx.desktopControllerData.inputSource.handedness = hand;
      this.ctx.handedness = hand;
    }
    this.ctx.studioLocomotion = ['teleport', 'smooth'].includes(preferences.locomotion) ? preferences.locomotion : 'smooth';
  }
  async reconnectAccountService() {
    if (this.accountServicePending) return this.accountServicePending;
    const editor = this.editor, client = this.client, user = client.user || null;
    const epoch = this.accountServiceEpoch || 0, accessEpoch = editor.accessView && editor.accessView.identityGeneration;
    const current = () => (this.accountServiceEpoch || 0) === epoch && !this.loggingOut && !client.logoutPending && !client.authenticationPending &&
      (client.user || null) === user && (!editor.accessView || editor.accessView.identityGeneration === accessEpoch);
    const stale = () => Object.assign(new Error('La cuenta cambió durante la conexión. Vuelve a abrir el acceso.'), {code: 'session_changed'});
    const pending = (async () => {
      if (!current()) throw stale();
      const origin = new URL(window.location.href).origin;
      for (const base of [client.base || '/api/studio', editor.projectClient && editor.projectClient.base || '/api']) {
        if (new URL(base, window.location.href).origin !== origin) throw new Error('Las cuentas deben conectarse al mismo servidor de esta aplicación.');
      }
      // Use the pure request: checkStorageHealth()/health() also mutate live
      // upload capabilities before identity or stale-response checks finish.
      const health = await editor.projectClient.request('GET', '/health');
      if (!current()) throw stale();
      if (!health || health.storage !== 'sqlite' || !health.capabilities || health.capabilities.privateProjects !== true) throw new Error('Este sitio no ofrece el servidor de cuentas de SMART-TWIN Simulator.');
      // A separate read-only client cannot resurrect the live user when a
      // delayed /me response arrives after logout or another login.
      const probe = new StudioClient(client.base || '/api/studio'); probe.user = user;
      const identity = await probe.me();
      if (!current()) throw stale();
      if (!identity || typeof identity.configured !== 'boolean' || !Object.prototype.hasOwnProperty.call(identity, 'user') ||
        identity.user !== null && (!identity.user || typeof identity.user.id !== 'string' || !identity.user.permissions || typeof identity.user.permissions !== 'object')) throw new Error('El servidor no devolvió una identidad de SMART-TWIN Simulator válida.');
      if (user && (!identity.user || identity.user.id !== user.id)) throw stale();
      editor.serverCapabilities = health.capabilities; editor.serverLimits = health.limits || {}; editor.storageAvailable = true;
      if (editor.projectClient) { editor.projectClient.assetUploadAvailable = health.capabilities.assetUpload === true; if (health.limits && Number.isSafeInteger(health.limits.maxAssetBytes) && health.limits.maxAssetBytes > 0) editor.projectClient.maxAssetBytes = health.limits.maxAssetBytes; }
      editor.staticPublic = false; editor.initialIdentity = identity;
      client.user = identity.user; client.configured = identity.configured; client.capabilities = identity.capabilities;
      this.online = true; this.connectionError = '';
      if (identity.user) await this.authenticated({immersive: true});
      else if (this.accountButton) this.accountButton.textContent = 'Iniciar sesión';
      return {online: true, user: client.user, identity};
    })();
    this.accountServicePending = pending;
    try { return await pending; }
    finally { if (this.accountServicePending === pending) this.accountServicePending = null; }
  }
  clearAccountContext() {
    this.accountServiceEpoch = (this.accountServiceEpoch || 0) + 1;
    const editor = this.editor;
    if (this.administration) this.administration.close();
    if (this.connection) this.connection.stop();this.chatView=null;if(this.roomMedia)this.roomMedia.disconnect(); if (this.sharedGrabs) this.sharedGrabs.detach(); if (this.presentation) this.presentation.clear();
    this.room = null; this.roomRevision = 0; this.pendingRoomState = null; this.client.user = null;
    if (this.drawer) { this.close(); this.drawer.textContent = ''; this.content = null; }
    this.avatars.forEach(avatar => { if (avatar.parent) avatar.parent.remove(avatar); avatar.userData.dispose(); }); this.avatars.clear();
    if (editor.active) editor.leave();
    if (editor.projectSync) editor.projectSync.stop(); if (editor.clearObjectClipboard) editor.clearObjectClipboard();
    this.education.accountChanged();
    // Hide the previous identity's private world before any network request.
    if (editor.accessView && editor.accessView.enabled && editor.document.rooms) editor.document.rooms.forEach(entry => { if (entry.root) entry.root.visible = false; });
    const reset = editor.accessView && editor.accessView.enabled ? editor.accessView.accountChanged(null) : Promise.resolve();
    this.identity(); return reset;
  }
  async authenticated(options = {}) {
    const editor = this.editor, user = this.client.user;
    if (editor.accessView && editor.accessView.enabled) await editor.accessView.accountChanged(user, {preserveWorld: Boolean(options.immersive || this.ctx.vrMode)});
    this.identity(); await this.education.restoreProgress();
  }
  async logout() {
    // Dispatch with the old account header, then immediately remove private UI.
    this.avatarNext=null; this.loggingOut = true;
    try { const request = this.client.logout(), reset = this.clearAccountContext(); this.close(); await Promise.all([request, reset]); this.identity(); this.message('Sesión cerrada.'); }
    finally { this.loggingOut = false; }
  }
  invalidateAccount(error) {
    if (this.invalidating || this.loggingOut) return;
    this.invalidating = true;
    Promise.resolve(this.clearAccountContext()).then(() => this.client.me()).then(async () => { await this.authenticated(); this.open('account'); }).catch(() => this.open('account')).finally(() => { this.invalidating = false; this.message(error && error.message || 'La sesión cambió.'); });
  }
  applySpawn(force = false) {
    if (this.editor.active || this.ctx.vrMode && !force || this.room) return;
    const spawn = (this.editor.document.studio && this.editor.document.studio.spawns || []).find(item => item.roomId === this.editor.roomId);
    const marker = spawn && this.editor.document.getObject(spawn.objectId); if (!marker) return;
    marker.updateWorldMatrix(true, false);
    const position = marker.getWorldPosition(new THREE.Vector3());
    if (!this.ctx.vrMode) { this.ctx.camera.position.set(0, 1.6, 0); this.ctx.camera.quaternion.set(0, 0, 0, 1); }
    this.ctx.cameraRig.position.copy(position); this.ctx.cameraRig.quaternion.copy(marker.getWorldQuaternion(new THREE.Quaternion()));
  }
  build(vrButton) {
    this.header = el('nav', undefined, document.body, 'studio-header'); this.header.setAttribute('aria-label', 'SMART-TWIN Simulator');
    const brand = el('a', undefined, this.header, 'studio-brand'); brand.href = '/'; brand.title = 'Volver al inicio de SmartTwin'; brand.setAttribute('aria-label', 'SmartTwin · Volver al inicio'); el('i',undefined,brand,'studio-cube'); const brandText=el('span',undefined,brand,'studio-brand-copy');el('strong', 'SMART-TWIN Simulator', brandText);el('small','Simulación industrial y logística',brandText);
    const actions = el('div', undefined, this.header, 'studio-header-actions');
    this.ambienceButton=createSceneAmbienceButton(actions,()=>this.editor.industrialAudio);
    this.sceneEditButton=createSceneEditButton(actions,()=>this.guard(()=>this.openSceneEditor()));
    this.sceneSaveButton=createSceneSaveButton(actions,()=>{
      this.editor.practiceController?.panel?.closePanels('saved-scenes');
      this.editor.lineMonitors?.progress.openPanel();
    });
    this.practicesButton=button(actions,'Prácticas',()=>this.industryAvailable()&&this.editor.editorEnabled&&this.practiceCampaign.openCatalogue?this.practiceCampaign.openCatalogue():this.open('scenes'),'studio-practices');
    studioIcon(this.practicesButton,'practice');
    this.guideButton=button(actions,'Guía',()=>this.editor.practiceController?this.practiceCampaign.openGuide('guide'):this.editor.shell.openDocumentation(),'studio-guide');
    studioIcon(this.guideButton,'guide');
    this.resultsButton=button(actions,'Resultados',()=>this.open('progress'),'studio-results');
    studioIcon(this.resultsButton,'rows');
    this.accountButton = button(actions, 'Iniciar sesión', () => this.open(this.client.user ? 'personal' : 'account'), 'studio-account');
    this.roomsButton=button(actions,'Sala grupal',()=>this.open('rooms'),'studio-rooms');this.roomsButton.title='Crear o unirse a una sesión multiusuario';
    this.flightButton = button(actions, 'Vuelo dron', () => this.setDesktopFlight(!this.ctx.desktopFlight), 'studio-flight');
    this.flightButton.setAttribute('aria-pressed', 'false'); this.flightButton.title = 'Volar en escritorio · WASD · Q subir · E bajar · Ctrl acelerar';
    if (this.editor.appendAudioControls) this.editor.appendAudioControls(actions);
    actions.appendChild(vrButton); vrButton.classList.add('studio-vr'); studioIcon(vrButton,'vr');
    vrButton.setAttribute('aria-label','Realidad virtual');vrButton.title='Entrar en realidad virtual con un visor compatible';
    this.menuButton = button(actions, 'Menú', () => this.drawer.hidden ? this.open('personal') : this.close(),'studio-menu'); this.menuButton.setAttribute('aria-expanded', 'false');this.menuButton.setAttribute('aria-label','Menú de la experiencia');this.menuButton.title='Menú · prácticas, voz, asistente y ajustes';studioIcon(this.menuButton,'menu');
    this.shade = el('div', undefined, document.body, 'studio-shade'); this.shade.hidden = true; this.shade.addEventListener('click', () => this.close());
    this.drawer = el('aside', undefined, document.body, 'studio-drawer'); this.drawer.hidden = true; this.drawer.setAttribute('role', 'dialog'); this.drawer.setAttribute('aria-label', 'Mi espacio'); this.drawer.setAttribute('aria-modal', 'true');
    this.drawer.id='studio-experience-menu';this.menuButton.setAttribute('aria-controls',this.drawer.id);
    if(typeof connectExperienceHeader==='function')this.experienceHeader=connectExperienceHeader(this.header,{brand,actions,controls:{scenes:this.practicesButton,rooms:this.roomsButton,guide:this.guideButton,results:this.resultsButton,account:this.accountButton,xr:vrButton,menu:this.menuButton},onInteract:()=>{this.editor.hooks.unlock();this.editor.hooks.clearKeyboard();}});
    this.tourShortcuts=mountTourShortcuts({document,actions:[
      {id:'scenes',label:'Escenarios',icon:'scenes',action:()=>this.practicesButton.click()},
      {id:'guide',label:'Guía',icon:'guide',action:()=>this.guideButton.click()},
      {id:'flight',label:'Dron',icon:'move',action:()=>this.setDesktopFlight(!this.ctx.desktopFlight),getState:()=>{const state=getSceneCameraMode(this.ctx);return{pressed:state.mode==='drone',disabled:state.blocked,title:state.reason||'Alternar caminar / vuelo dron'};}},
      {id:'controls',label:'Controles',icon:'controls',action:()=>this.open('controls')},
      {id:'missions',label:'Misiones',icon:'results',action:()=>this.editor.demoWarehouse?.openMissions?.(),getState:()=>({hidden:!this.editor.demoWarehouse?.missionTablet,pressed:!!this.editor.demoWarehouse?.opened && this.editor.demoWarehouse.missionTablet?.reading==='Misiones de la demo'})},
      {id:'warehouse',label:'Tableta WMS',icon:'tablet',shortcut:'8',action:()=>this.editor.demoWarehouse?.toggle(),getState:()=>({hidden:!this.editor.demoWarehouse,pressed:!!this.editor.demoWarehouse?.opened,title:'Tableta WMS · 8'})},
      {id:'camera',label:'Cámara',icon:'camera',action:()=>this.open('camera')},
      {id:'account',label:'Mi espacio',icon:'account',action:()=>this.open(this.client.user?'personal':'account')}
    ],onInteract:()=>{this.editor.hooks.unlock();this.editor.hooks.clearKeyboard();}});
    this.tourShortcuts?.root?.querySelector?.('[data-tour-tool="warehouse"]')?.setAttribute('data-warehouse-action','tablet');
    this.drawer.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') this.close(); if (event.key === 'Tab') { const buttons = Array.from(this.drawer.querySelectorAll('button,input,select,a')).filter(node => !node.disabled && !node.hidden && (!node.getClientRects || node.getClientRects().length)); const first = buttons[0], last = buttons[buttons.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } });
    this.notice = el('output', undefined, document.body, 'studio-notice'); this.notice.hidden = true;
    this.controls = button(document.body, '⌘ Controles', () => this.open('controls'), 'studio-controls');
    this.controls.hidden = true;
    const sceneOverlay = el('div', undefined, document.body, 'studio-scene-overlay');
    if (this.editor.editorEnabled) {
      sceneOverlay.appendChild(this.editor.returnButton);
      sceneOverlay.appendChild(this.editor.shell.previewControls);
    }
    this.contextHint = el('output', undefined, sceneOverlay, 'studio-context'); this.contextHint.hidden = true;
    this.sessionDock=new SessionDock(this);
  }
  message(text) { this.notice.textContent = text; this.notice.hidden = false; clearTimeout(this.noticeTimer); this.noticeTimer = setTimeout(() => { this.notice.hidden = true; }, 6500); }
  setDesktopFlight(enabled) {
    const manifest=this.practiceCampaign&&this.practiceCampaign.activeManifest(),walkingBounds=manifest&&manifest.facility&&manifest.facility.outdoor&&manifest.facility.outdoor.worldBoundary;
    if(!setDroneFlight(this.ctx,enabled,{walkingBounds,clearInput:()=>this.editor.hooks.clearKeyboard(),message:text=>this.message(text)}))return false;
    if (this.flightButton) { this.flightButton.setAttribute('aria-pressed', String(this.ctx.desktopFlight)); this.flightButton.textContent = this.ctx.desktopFlight ? 'Vuelo dron · activo' : 'Vuelo dron'; }
    const touch = this.ctx.mobileNavigation && this.ctx.mobileNavigation.active;
    this.message(this.ctx.desktopFlight ? touch ? 'Vuelo táctil: usa Subir y Bajar. El mando izquierdo avanza en la dirección de la cámara.' : 'Vuelo dron · WASD para avanzar y desplazar · Q subir · E bajar · Ctrl acelerar · clic para mirar · Esc libera el mouse.' : 'Caminar · Usa WASD o el mando táctil para recorrer la instalación.');
    if(this.sceneToolbars)for(const toolbar of this.sceneToolbars)toolbar.update();return true;
  }
  mountPracticeSceneTools(host){
    const root=el('nav',undefined,host,'st-practice-scene-tools');root.setAttribute('aria-label','Cámara y captura de la escena');root.setAttribute('data-practice-scene-tools','');
    for(const type of ['pointerdown','pointerup','click','keydown','keyup'])root.addEventListener(type,event=>event.stopPropagation());
    const modes=el('div',undefined,root,'st-practice-camera-modes');modes.setAttribute('role','group');modes.setAttribute('aria-label','Modo de cámara');const walk=button(modes,'Caminar',()=>this.setDesktopFlight(false),'st-practice-camera-mode'),drone=button(modes,'Dron',()=>this.setDesktopFlight(true),'st-practice-camera-mode');walk.setAttribute('data-practice-camera-mode','walk');drone.setAttribute('data-practice-camera-mode','drone');studioIcon(walk,'person');studioIcon(drone,'move');
    const hint=el('span','',root,'st-practice-camera-hint');hint.setAttribute('aria-live','polite');const mediaHost=el('div',undefined,root,'st-practice-scene-media');mediaHost.setAttribute('data-scene-capture-mount','');const media=this.ctx.mountSceneCaptureToolbar&&this.ctx.mountSceneCaptureToolbar(mediaHost);
    let disposed=false,last='';const toolbar={root,mediaHost,update:()=>{if(disposed)return;const state=getSceneCameraMode(this.ctx),touch=this.ctx.mobileNavigation?.active || globalThis.matchMedia?.('(pointer: coarse)').matches,key=[state.mode,state.reason,!!touch,this.editor.active].join('|');if(key===last)return;last=key;root.hidden=!!this.ctx.vrMode||this.editor.active;walk.disabled=drone.disabled=state.blocked;walk.setAttribute('aria-pressed',String(state.mode==='walk'));drone.setAttribute('aria-pressed',String(state.mode==='drone'));walk.title=drone.title=state.reason||'Cambiar el modo de navegación de esta escena';hint.textContent=state.reason||(state.mode==='drone'?(touch?'Dron · mando + Subir / Bajar':'Dron · WASD · Q subir / E bajar'):(touch?'Caminar · mando táctil':'Caminar · WASD · clic para mirar'));},dispose:()=>{if(disposed)return;disposed=true;if(media&&media.dispose)media.dispose();root.remove();if(this.sceneToolbars)this.sceneToolbars.delete(toolbar);}};
    if(!this.sceneToolbars)this.sceneToolbars=new Set();this.sceneToolbars.add(toolbar);toolbar.update();return toolbar;
  }
  captureContext(){
    const {client,editor,ctx}=this;
    const account=client.user?.id, project=editor.currentProject?.id;
    const link=editor.accessView?.recordingLink;
    const changing=!!link?.pending;
    return {active:!!client.user&&!editor.active&&(!editor.loadingProject||changing)&&!editor.initializing&&!this.invalidating&&!this.sceneCaptureDisposed,
      transition:!!(changing||ctx.roomTransition||ctx.roomTransitionView?.active),xr:!!ctx.vrMode,
      identity:[account,project,editor.roomId,editor.projectGeneration].join('/'),
      videoScope:link ? link.scope : account ? JSON.stringify([account,project,editor.projectGeneration]) : ''};
  }
  syncSceneCapture(){if(!this.sceneCapture)return;const context=this.captureContext(),key=JSON.stringify(context);if(key!==this.sceneCaptureContextKey){this.sceneCaptureContextKey=key;this.sceneCapture.setContext(context);}}
  async guard(action) { if (this.busy) return; this.busy = true; try { return await action(); } catch (error) { this.message(error.message); } finally { this.busy = false; } }
  close(preserveEntry=false) {if(this.workshopPanelCleanup){this.workshopPanelCleanup();this.workshopPanelCleanup=null;} if(this.audioControlsCleanup){this.audioControlsCleanup();this.audioControlsCleanup=null;}if(this.roomMedia&&this.roomMedia.audioCheck)this.roomMedia.audioCheck.cancel(); if(!preserveEntry&&this.avatarSession){this.avatarNext=null;this.avatarSession=false;}if(this.menuSceneTools){this.menuSceneTools.dispose();this.menuSceneTools=null;}if(this.campaignBrowser){this.campaignBrowser.dispose();this.campaignBrowser=null;} if (this.graphicsSettings) { this.graphicsSettings.dispose(); this.graphicsSettings = null; } if (this.avatarCleanup) { this.avatarCleanup(); this.avatarCleanup = null; } if (this.editor.accessView && this.editor.accessView.disposeGallery) this.editor.accessView.disposeGallery(); this.drawer.hidden = true; this.drawer.className = 'studio-drawer'; this.shade.hidden = true; this.menuButton.setAttribute('aria-expanded', 'false'); this.menuButton.focus(); }
  open(page = 'personal') {
    if(this.needsAvatarSetup()&&['personal','rooms','participants','chat'].includes(page)){const destination=page;this.avatarNext=this.avatarNext||(()=>this.open(destination));page='avatar';}
    // Keep the current document and encoder when browsing linked examples.
    if (page === 'scenes' && !this.ctx.vrMode && this.sceneCapture?.getState().recording && this.editor.accessView?.enabled) page='examples';
    // A catalogue is its own document: leaving the renderer also releases the
    // active world. Editors retain their draft in this tab; XR keeps its native
    // immersive menu until the user exits the session.
    if (page === 'scenes' && this.industryAvailable() && !this.ctx.vrMode && !this.editor.staticPublic) {
      const open = () => this.practiceCampaign.openCatalogue();
      return this.editor.editorEnabled ? open() : this.leaveAfterCapture(open);
    }
    if (this.ctx.vrMode && this.immersiveMenu) {
      if (this.administration) this.administration.close();
      // Delayed account/network events may change an already open menu, but
      // only the controller shortcut opens it while the user is in the world.
      if (this.immersiveMenu.opened) return this.immersiveMenu.open(page === 'personal' ? 'home' : page);
      return;
    }
    if (page === 'users' && this.client.user && this.client.user.permissions.manageUsers && this.administration.openModal) return this.guard(() => this.users());
    if (this.administration) this.administration.close();
    if (!this.client.user && ['avatar', 'sessions', 'rooms','participants','chat', 'progress', 'users', 'classroom'].includes(page)) page = 'account';
    this.editor.hooks.unlock(); this.editor.hooks.clearKeyboard(); this.close(true); this.page = page; this.drawer.textContent = ''; this.drawer.hidden = false; this.shade.hidden = false; this.menuButton.setAttribute('aria-expanded', 'true');
    this.drawer.className = 'studio-drawer' + (page === 'avatar' ? ' studio-avatar-editor-modal' : '') + (['scenes','examples'].includes(page) ? ' studio-scene-library-modal' : ['personal','camera','controls'].includes(page)?' st-app-menu':'');this.drawer.dataset.stPage=page; this.drawer.setAttribute('aria-label', ['scenes','examples'].includes(page) ? 'Biblioteca de escenarios' : 'Mi espacio');
    const head = el('div', undefined, this.drawer, 'studio-drawer-head'); el('h1', ({examples:'Escenarios incluidos', account: this.client.user ? 'Mi cuenta' : 'Iniciar sesión', avatar: this.avatarSession ? 'Prepárate para la sesión' : this.needsAvatarSetup() ? 'Elige tu avatar' : 'Mi avatar', sessions: 'Sesiones guardadas', rooms: 'Sesiones multiusuario',participants:'Participantes y micrófonos',chat:'Chat de la sala', progress: 'Mi progreso', settings: 'Ajustes', controls: 'Controles y ayuda', workshop:'Taller · herramientas y construcción',camera:'Cámara y navegación', scenes: 'Escenarios', classroom: 'Mis prácticas', users: 'Administración'})[page] || 'Mi espacio', head); const closer = button(head, '×', () => {if(this.avatarSession){this.avatarNext=null;this.avatarSession=false;}this.close();}); closer.setAttribute('aria-label', 'Cerrar panel');
    this.content = el('div', undefined, this.drawer, 'studio-drawer-content');
    if(['rooms','participants','chat'].includes(page)){this.drawer.classList.add('studio-room-panel');this.drawer.setAttribute('aria-label',page==='rooms'?'Sesiones multiusuario':page==='participants'?'Participantes y micrófonos':'Chat de la sala');}
    if(['camera','controls'].includes(page))button(this.content,'← Volver al menú',()=>this.open('personal'),'st-menu-back');
    if(page==='workshop'){this.workshopPanelCleanup=mountWorkshopPanel(this,this.content);}else if(page==='camera'){this.menuSceneTools=this.mountPracticeSceneTools(this.content);}else if(page==='participants')this.participants();else if(page==='chat')this.chat();else if (page === 'account') this.account(); else if (page === 'avatar') this.avatar(); else if (page === 'sessions') this.guard(() => this.sessions()); else if (page === 'rooms') this.rooms(); else if (page === 'progress') this.progress(); else if (page === 'settings') this.settings(); else if (page === 'controls') this.help(); else if (page === 'users') this.guard(() => this.users()); else if (page === 'classroom') this.guard(() => this.classroom()); else if (page === 'scenes' || page === 'examples') {
      // Saving an avatar may open the gallery while that write still holds guard().
      // Loading cards is a read; individual scene selections keep their write guard.
      const content=this.content;
      this.scenes(page==='examples').catch(error=>{if(content===this.content&&content.isConnected)this.message(error.message);});
    } else this.personal();
    closer.focus();
  }
  needAccount() { if (!this.client.user) { this.open('account'); this.message('Inicia sesión para sincronizar esta información.'); return true; } return false; }
  personal() {
    const content = this.content, user = this.client.user;
    const identity = el('div', undefined, content, 'studio-person'); identity.appendChild(avatarBadge(user ? user.avatar : DEFAULT_AVATAR)); el('strong', user ? user.displayName : 'Invitado', identity);
    el('p', user ? 'Perfil guardado en este servidor de SMART-TWIN Simulator.' : 'Puedes explorar. Inicia sesión para guardar progreso y participar en salas.', content, 'studio-muted');
    const add=(parent,id,label,icon,action,pressed)=>menuAction(parent,{id,label,icon,action,pressed});
    const navigation=menuSection(content,'Navegación');
    add(navigation,'home','Inicio','home',()=>this.goHome());
    add(navigation,'scenes','Escenarios','scenes',()=>this.open('scenes'));
    const explore=menuSection(content,'Explorar');
    add(explore,'facility','Plano de la instalación','overview',()=>this.openFacilityLayout());
    add(explore,'workshop','Taller: pizarra, metro y construcción','controls',()=>this.open('workshop'));
    add(explore,'guide','Guía del escenario','guide',()=>{this.close();this.guideButton.click();});
    add(explore,'camera','Cámara y navegación','camera',()=>this.open('camera'));
    add(explore,'flight',this.ctx.desktopFlight?'Volver a caminar':'Activar vuelo dron','move',()=>{this.setDesktopFlight(!this.ctx.desktopFlight);this.open('personal');},!!this.ctx.desktopFlight);
    const nativeXR=this.header.querySelector('[data-st-action=xr]'),xr=add(explore,'xr','Realidad virtual','xr',()=>{this.close();nativeXR.click();});xr.disabled=!nativeXR||nativeXR.disabled||nativeXR.getAttribute('aria-disabled')==='true';xr.title=nativeXR&&nativeXR.title||'Realidad virtual no disponible';
    if(user&&this.editor.simulationPaused&&!this.room)add(explore,'resume','Reanudar simulación','pause',()=>{this.editor.simulationPaused=false;this.close();});
    const help=menuSection(content,'Ayuda y sonido');
    add(help,'controls','Controles y ayuda','controls',()=>this.open('controls'));
    if(this.ctx.voicePanel)add(help,'voice','Voz e instrucciones','sound',()=>{this.close();this.ctx.voicePanel.open();});
    if(this.ctx.assistantWorkspace)add(help,'assistant','Asistente','assistant',()=>{this.close();this.ctx.assistantWorkspace.open();});
    if(this.editor.industrialAudio)add(help,'sound',this.editor.industrialAudio.muted?'Activar sonido de equipos':'Silenciar sonido de equipos','sound',()=>this.guard(async()=>{if(this.editor.industrialAudio.muted)await this.editor.industrialAudio.activate();else this.editor.industrialAudio.setMuted(true);this.editor.refreshAudioControls();this.open('personal');}));
    const account=menuSection(content,'Mi espacio');
    const entries = user ? [['◎', 'Mi avatar', 'avatar'], ['▣', 'Sesiones guardadas', 'sessions'], ['▥', 'Mi progreso', 'progress'], ['▤', 'Mis prácticas y evaluaciones', 'classroom']] : [];
    entries.forEach(([,label,page])=>add(account,page,label,page==='avatar'?'account':page==='progress'?'results':'scenes',()=>this.open(page)));
    if(user&&user.permissions.editor)add(account,'projects','Mis proyectos','scenes',()=>this.guard(()=>this.openProjects()));
    if(this.editor.projectModules)add(account,'modules','Módulos del proyecto','scenes',()=>{this.close();this.editor.projectModules.open({viewer:!this.editor.active}).catch(error=>this.message(error.message));});
    add(account,'settings','Ajustes','settings',()=>this.open('settings'));
    if(user&&user.permissions.manageUsers)add(account,'users','Administración','account',()=>this.open('users'));
    if (user) {
      const quota = user.quota || {}; el('p', 'Cuota: ' + (quota.maxProjects === undefined ? 2 : quota.maxProjects) + ' proyectos · ' + Number(((quota.storageBytes === undefined ? 20971520 : quota.storageBytes) / 1048576).toFixed(1)) + ' MiB. El administrador puede ampliarla.', content, 'studio-muted');
      el('p', 'Los archivos de cuentas normales se eliminan tras más de 30 días sin ingresar.', content, 'studio-muted');
      button(content, 'Cerrar sesión', () => this.guard(() => this.logout()));
    }
    else button(content, 'Iniciar sesión', () => this.open('account'), 'studio-primary');
  }
  openFacilityLayout() {
    const {ctx, editor} = this;
    if (!this.facilityPanel) {
      const resetInput = () => { editor.hooks.unlock(); editor.hooks.clearKeyboard(); editor.clearNavigation(); };
      this.facilityPanel = new FacilityLayoutPanel({document, runtime: () => editor.simulation, notify: message => this.message(message),
        onEditSignage: object => editor.shell.openFloorPlan(object),
        onOpen: () => { this.close(); resetInput(); ctx.facilityLayoutOpen = true; ctx.publicDialogOpen = true; },
        onClose: () => {
          ctx.facilityLayoutOpen = false; ctx.publicDialogOpen = !!document.querySelector('dialog[open]'); resetInput();
          const trigger = editor.active ? editor.shell?.menus.find(menu => menu.trigger.textContent === 'Escenario')?.trigger : this.menuButton;
          trigger?.focus();
        }});
    }
    this.facilityPanel.open();
  }
  leaveAfterCapture(leave) {
    if (!this.sceneCapture?.getState().recording) return leave();
    return this.guard(async()=>{await this.sceneCapture.stopRecording();leave();});
  }
  goHome() {
    // A normal document navigation retains SceneEditor's beforeunload guard
    // for this project, pending imports and every unsaved workspace tab. Do
    // not clear dirty state or silently save/discard while leaving the page.
    return this.leaveAfterCapture(() => window.location.assign(new URL('/', window.location.href).href));
  }
  openEditor({ currentScene = true } = {}) {
    if (this.needAccount()) return;
    if (!this.client.user.permissions.editor) { this.message('Tu cuenta no tiene permiso de edición.'); return; }
    if (this.editor.editorEnabled) { this.close(); return this.editor.enter(); }
    if (currentScene && this.canOpenSceneEditor()) return this.openSceneEditor();
    window.location.assign(new URL('/editor', window.location).href);
  }
  canOpenSceneEditor() {
    const editor = this.editor, project = editor.currentProject;
    if (editor.active || editor.loadingProject || editor.initializing || editor.accessLoadFailed || editor.staticPublic) return false;
    if ((this.room && this.room.role !== 'host') || (this.client.user && !this.client.user.permissions?.editor)) return false;
    return Boolean(editor.transientPractice || (editor.editorEnabled && editor.canEditDocument()) || project?.publicSceneId || project?.librarySceneId || (project?.id && (!project.access || project.access.canEdit === true)));
  }
  async openSceneEditor() {
    if (!this.canOpenSceneEditor()) return;
    const editor = this.editor, project = editor.currentProject;
    if (editor.editorEnabled && (editor.canEditDocument() || editor.accessView?.originalReturnEntry?.())) { this.close(); return editor.enter(); }
    const url = new URL('/editor', window.location);
    if (editor.transientPractice) {
      if (this.needAccount()) return;
      const identity = this.client.user.id, generation = editor.projectGeneration;
      this.sceneEditButton.disabled = true;
      try {
        const doc = await editor.document.serialize();
        if (editor.projectGeneration !== generation || this.client.user?.id !== identity) return;
        const copy = await editor.projectClient.createProject(('Copia de ' + (editor.projectName || 'la práctica')).slice(0, 120), doc);
        if (editor.projectGeneration !== generation || this.client.user?.id !== identity) return;
        url.searchParams.set('project', copy.id);
      } finally { this.sceneEditButton.disabled = false; }
    } else if (project?.publicSceneId) url.searchParams.set('scene', project.publicSceneId);
    else if (project?.librarySceneId) url.searchParams.set('libraryScene', project.librarySceneId);
    else if (project?.id) url.searchParams.set('project', project.id);
    else return;
    if (ROOM_IDS.includes(editor.roomId)) url.searchParams.set('room', editor.roomId);
    url.searchParams.set('editScene','1');
    editor.hooks.unlock?.(); editor.hooks.clearKeyboard?.();
    window.location.assign(url.href);
  }
  async openProjects() {
    if (this.needAccount()) return;
    if (!this.editor.editorEnabled) return this.openEditor({ currentScene: false });
    const access = this.editor.accessView;
    if (access && access.enabled && !access.canEdit()) await access.initialize(new URLSearchParams());
    await this.openEditor(); if (this.editor.projectLibrary) this.editor.projectLibrary.open();
  }
  industryAvailable() {
    return this.client.capabilities?.modules?.some(row=>row.id==='sector.logistics-industrial') ?? true;
  }
  async scenes(examplesOnly = false) {
    const content = this.content, access = this.editor.accessView;
    if(!examplesOnly&&this.industryAvailable()&&this.client.user&&this.practiceCampaign){const browser=await this.practiceCampaign.catalogue(content,{onClose:()=>this.close()});if(browser)this.campaignBrowser=browser;return;}
    if (access && access.enabled) return access.gallery(content, this);
    el('p', 'El catálogo público requiere el servidor de proyectos. Puedes explorar el escenario actual.', content, 'studio-muted');
  }
  account(register = false) {
    if (this.client.user) { this.personal(); return; }
    if (this.editor.staticPublic) {
      el('p', this.connectionError, this.content, 'studio-muted');
      button(this.content, 'Explorar escenarios públicos', () => this.open('scenes'), 'studio-primary');
      return;
    }
    const form = el('form', undefined, this.content, 'studio-form');
    el('p', register ? 'Crea una cuenta en este servidor. Los proyectos existentes se conservan.' : 'Tu ubicación en el escenario se conserva al iniciar sesión.', form, 'studio-muted');
    if (!this.online) el('p', this.connectionError || 'Cuentas no disponibles en esta copia estática.', form, 'studio-error');
    const username = input(form, 'Usuario', 'text'); username.autocomplete = 'username'; username.required = true;
    const displayName = register ? input(form, 'Nombre visible', 'text') : null;
    const presentation = register ? el('select', undefined, el('label', 'Avatar inicial (opcional)', form)) : null;
    if(presentation)for(const [value,label]of PRESENTATIONS)el('option',label,presentation).value=value;
    const code = register ? input(form, 'Código del docente o de registro · si lo recibiste', 'text') : null;
    if (code) { code.autocomplete = 'off'; code.maxLength = 80; }
    const password = input(form, 'Contraseña', 'password'); password.autocomplete = register ? 'new-password' : 'current-password'; password.required = true; password.minLength = 12;
    if (register) el('p', 'Usa al menos 12 caracteres. Tu cuenta incluye hasta 2 proyectos privados y 20 MiB. Tras más de 30 días sin ingresar se eliminan sus archivos. El docente puede proporcionarte un código de registro.', form, 'studio-muted');
    const submit = el('button', register ? 'Crear cuenta' : 'Entrar', form, 'studio-primary'); submit.type = 'submit'; submit.disabled = !this.online;
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.guard(async () => {
        if (register) await this.client.register(username.value, password.value, displayName.value || username.value, code.value, presentation.value);
        else await this.client.login(username.value, password.value);
        password.value = ''; if (code) code.value = '';
        await this.client.me(); await this.authenticated();
        if (this.editor.editorEnabled && new URL(window.location).searchParams.get('editScene') === '1' && this.editor.canEditDocument()) {
          if (this.needsAvatarSetup()) { this.avatarNext = () => this.editor.enter(); this.open('avatar'); }
          else { this.close(); this.editor.enter(); }
        } else {
          this.open('personal');
          if (!this.needsAvatarSetup() && this.editor.editorEnabled && this.editor.canEditDocument()) this.editor.enter();
        }
      });
    });
    button(this.content, register ? 'Ya tengo una cuenta' : 'Crear una cuenta', () => { this.content.textContent = ''; this.account(!register); });
  }
  async users() {
    if (this.needAccount()) return;
    if (!this.client.user.permissions.manageUsers) throw new Error('Esta cuenta no administra los permisos.');
    return this.administration.openModal ? this.administration.openModal() : this.administration.open(this.content);
  }
  beforeImmersiveMenuOpen() {
    this.close(true);
    if(this.ctx.voicePanel)this.ctx.voicePanel.close();
    if(this.ctx.assistantWorkspace)this.ctx.assistantWorkspace.close();
    if (this.administration) this.administration.close();
    if (this.editor.simulation && this.editor.simulation.onInputModeChange) this.editor.simulation.onInputModeChange();
    if (this.ctx.editorXylophone && this.ctx.editorXylophone.releaseHeld) this.ctx.editorXylophone.releaseHeld();
    if (this.ctx.teleport) { this.ctx.teleport.onHoverLeave(); this.ctx.teleport.active = false; }
    this.ctx.goto = null;
  }
  onVRChange(active) {
    if (active) this.facilityPanel?.close();
    if (active) {
      this.close(); if (this.administration) this.administration.close();
      this.editor.projectLibrary.close();
      if (this.editor.sceneGuide) this.editor.sceneGuide.close();
      if (this.editor.sceneCreationDialog) this.editor.sceneCreationDialog.dispose();
      if (this.editor.sharePanel) this.editor.sharePanel.hidden = true;
      if (this.editor.conveyorViewer && this.editor.conveyorViewer.close) this.editor.conveyorViewer.close();
      if (this.editor.simulationPanel) this.editor.simulationPanel.toggle(false);
      if (this.editor.shell) {
        this.editor.shell.closeMenus();
        if (this.editor.shell.sceneCatalog) this.editor.shell.sceneCatalog.close();
      }
      document.querySelectorAll('.ed-scene-name-dialog[open]').forEach(dialog => dialog.dispatchEvent(new Event('cancel', {cancelable: true})));
    }
    if (this.immersiveMenu) this.immersiveMenu.setVR(active);if(active)this.workshopBrowserSurface?.close();
    // The browser's reading drawers are hidden in XR. Refresh their input
    // interlock on both transitions, including when the viewport did not resize.
    const practicePanel = this.editor.practiceController && this.editor.practiceController.panel;
    if (practicePanel && practicePanel.notifyLayout) {
      const refreshPracticeLayout = () => { if (this.ctx.vrMode === active && this.editor.practiceController && this.editor.practiceController.panel === practicePanel) practicePanel.notifyLayout(); };
      // r112 clears isPresenting later in the same session.end event. Waiting
      // one microtask lets a visible mobile reading drawer restore its lock.
      if (active) refreshPracticeLayout(); else Promise.resolve().then(refreshPracticeLayout);
    }
  }
  async classroom() {
    if (this.needAccount()) return;
    const content = this.content, userId = this.client.user.id, result = await this.client.classroom();
    if (this.content !== content || !this.client.user || this.client.user.id !== userId) return;
    const groups = result.groups || [];
    if (!groups.length) el('p', 'Todavía no perteneces a un grupo de prácticas. El docente puede agregarte con tu usuario.', content, 'studio-muted');
    groups.forEach(group => {
      el('h2', group.name, content); if (group.description) el('p', group.description, content, 'studio-muted');
      group.assignments.forEach(assignment => {
        const card = el('article', undefined, content, 'studio-card'); el('strong', assignment.title, card); el('p', assignment.instructions, card);
        if (assignment.dueAt) el('p', 'Entrega: ' + new Date(assignment.dueAt).toLocaleString(), card, 'studio-muted');
        if (assignment.evaluation) { el('p', 'Calificación: ' + assignment.evaluation.score + ' / 100', card); if (assignment.evaluation.feedback) el('p', assignment.evaluation.feedback, card); }
        else el('p', 'Sin evaluación del docente.', card, 'studio-muted');
        if (assignment.projectAccessible) button(card, 'Abrir proyecto de la práctica', () => this.guard(async () => { const project = await this.editor.projectClient.getProject(assignment.projectId); if (this.editor.editorEnabled && (!project.access || project.access.canEdit)) await this.editor.openServerProject(project); else { if (this.editor.active) this.editor.leave(); await this.editor.applyServerProject(project); } this.close(); }));
        if (assignment.templateId) el('p', 'Ejemplo de referencia: ' + assignment.templateId, card, 'studio-muted');
      });
    });
  }
  avatar() {
    if (this.needAccount()) return;
    this.avatarCleanup=mountAvatarProfile(this,this.content);
  }
  async sessions() {
    if (this.needAccount()) return;
    const content = this.content;
    el('p', 'Las sesiones reanudan una ejecución y su posición. Guardar proyecto conserva la configuración del editor.', content, 'studio-muted');
    button(content, 'Guardar ejecución actual', () => this.guard(() => this.saveSession()), 'studio-primary');
    const checkpoints = await this.client.listCheckpoints(); if (this.content !== content) return;
    if (!checkpoints.length) el('p', 'Todavía no hay ejecuciones guardadas.', content);
    checkpoints.forEach(checkpoint => { const card = el('div', undefined, content, 'studio-card'); el('strong', checkpoint.name, card); el('p', new Date(checkpoint.createdAt).toLocaleString() + ' · revisión ' + checkpoint.projectRevision, card, 'studio-muted'); button(card, 'Reanudar', () => this.guard(async () => { const saved = await this.client.getCheckpoint(checkpoint.id); await this.loadExecution(saved.projectId, saved.projectRevision, saved.roomId, saved.state); this.close(); this.message('Ejecución reanudada.'); }), 'studio-primary'); button(card, 'Eliminar sesión', () => this.guard(async () => { await this.client.deleteCheckpoint(checkpoint.id); this.open('sessions'); })); });
  }
  practiceRoomSource(){
    if(!this.editor.transientPractice)return null;
    const campaign=this.practiceCampaign,manifest=campaign?.activeManifest();
    if(!manifest?.practiceId)return null;
    if(campaign.attempt?.practiceId===manifest.practiceId)return {attemptId:campaign.attempt.id};
    return {practiceId:manifest.practiceId,settings:manifest.settings||manifest.plan};
  }
  captureExecution(shared = false, {catalog = false} = {}) {
    if (this.editor.active) throw new Error('Pulsa Probar antes de guardar una ejecución.');
    const project = this.editor.currentProject;
    const catalogDraft = catalog && project?.catalogOriginal && project.catalogView?.revision;
    if ((!project?.id && !catalogDraft && !((catalog||shared)&&this.practiceRoomSource())) || this.editor.dirty) throw new Error('Guarda primero la configuración del proyecto.');
    if (!catalog && !shared && (/^(public-|library-)/.test(project.id) || ['public', 'template'].includes(project.access && project.access.role))) throw new Error('Crea un proyecto propio desde este ejemplo antes de guardar una ejecución individual.');
    const ledger=(catalog||shared)&&this.editor.transientPractice&&this.editor.practiceController?.roomLedger?.();
    const monitors=this.editor.lineMonitors?.extension;
    const demoLedger=monitors?.exportLedger?.() ?? monitors?.operations?.exportLedger?.();
    const packingScans=shared && this.editor.simulation.packingChallenge?.scanRegister();
    const library=this.editor.simulation.equipmentDesign?.roomLibrary;
    const equipmentLibrary=shared && this.room?.role==='host' &&
      (library?.roomId===this.room.id ? library.data : this.room.state?.equipmentLibrary);
    const museum=(shared||catalog) && this.meeting?.museum?.state;
    return {format: 'hello-studio-execution', version: 1, ...(museum?{museum}:{}), ...(ledger?{practiceLedger:ledger}:{}), ...(demoLedger?{demoLedger}:{}), ...(packingScans?{packingScans}:{}), ...(equipmentLibrary?{equipmentLibrary}:{}), simulation: captureSimulation(this.editor.simulation, {allowHeld: shared, analyticsHistorySamples: shared ? 2 : undefined}), paused: !!this.editor.simulationPaused,
      camera: {position: this.ctx.cameraRig.position.toArray(), quaternion: this.ctx.cameraRig.quaternion.toArray(),
        headPosition: this.ctx.camera ? this.ctx.camera.position.toArray() : undefined, headQuaternion: this.ctx.camera ? this.ctx.camera.quaternion.toArray() : undefined}};
  }
  async saveSession() {
    if (this.needAccount()) return;
    if (this.room) throw new Error('Sal de la sala para guardar una sesión individual. El anfitrión puede guardar el estado compartido desde Salas.');
    const project = this.editor.currentProject, state = this.captureExecution();
    const name = window.prompt('Nombre de la sesión', project.name + ' · ' + new Date().toLocaleTimeString()); if (!name) return;
    this.message('Guardando ejecución…'); await this.client.saveCheckpoint({name, projectId: project.id, projectRevision: project.revision, roomId: this.editor.roomId, version: 1, state}); this.message('Ejecución guardada en SQLite.'); if (this.page === 'sessions') this.open('sessions');
  }
  async loadExecution(projectId, revision, roomId, state, {useRoomRevision = false} = {}) {
    if (this.room) throw new Error('Sal de la sala compartida antes de reanudar otra ejecución.');
    if (!state || state.format !== 'hello-studio-execution' || state.version !== 1) throw new Error('La sesión usa un formato incompatible.');
    if (!ROOM_IDS.includes(roomId)) throw new Error('Sala de la sesión no compatible.');
    let project = await this.editor.projectClient.getProject(projectId);
    if (useRoomRevision && project.revision !== revision) {
      const {historicalRevision, ...snapshot} = await this.editor.projectClient.getProject(projectId, revision);
      if (historicalRevision === revision) {
        project = {...snapshot, revision, access:{...snapshot.access, canEdit:false, canShare:false}};
      }
    }
    if (project.revision !== revision) throw new Error('El proyecto cambió desde esta sesión. Restaura su revisión original antes de reanudar.');
    if (project.allowedRoomIds && !project.allowedRoomIds.includes(roomId)) throw new Error('El nivel no está disponible en este escenario.');
    if(project.access?.sourceProjectId==='practice-template'){
      project=await this.practiceCampaign.prepareSharedDocument(state.practice,project);
    }
    if (this.editor.dirty) await this.editor.keepCurrentProject();
    if (this.editor.active) this.editor.leave();
    const {document, repairs} = demoStock.repairDocument(project.document);
    await this.editor.applyServerProject(repairs.size ? {...project, document} : project, {roomId});
    restoreSimulation(this.editor.simulation, state.simulation);
    demoStock.restorePlacements(this.editor.simulation, repairs);
    this.demoStockRepairs = repairs;
    this.editor.practiceController?.applyRoomLedger?.(state.practiceLedger);
    this.editor.simulationPaused = !!state.paused;
    const monitors=this.editor.lineMonitors?.extension;
    (monitors?.applyLedger ? monitors : monitors?.operations)?.applyLedger?.(state.demoLedger);
    // A late join or resumed checkpoint must not award historical events again.
    if (this.education && this.education.seenEvents) (this.editor.simulation.events || []).forEach(event => this.education.seenEvents.add(event.id));
    if (state.camera && Array.isArray(state.camera.position) && state.camera.position.length === 3 && state.camera.position.every(Number.isFinite)) this.ctx.cameraRig.position.fromArray(state.camera.position);
    if (state.camera && Array.isArray(state.camera.quaternion) && state.camera.quaternion.length === 4 && state.camera.quaternion.every(Number.isFinite) && Math.abs(Math.hypot(...state.camera.quaternion) - 1) < 0.01) this.ctx.cameraRig.quaternion.fromArray(state.camera.quaternion).normalize();
    if (!this.ctx.vrMode && this.ctx.camera && state.camera) {
      if (Array.isArray(state.camera.headPosition) && state.camera.headPosition.length === 3 && state.camera.headPosition.every(Number.isFinite)) this.ctx.camera.position.fromArray(state.camera.headPosition);
      if (Array.isArray(state.camera.headQuaternion) && state.camera.headQuaternion.length === 4 && state.camera.headQuaternion.every(Number.isFinite) && Math.abs(Math.hypot(...state.camera.headQuaternion) - 1) < 0.01) this.ctx.camera.quaternion.fromArray(state.camera.headQuaternion).normalize();
    }
  }
  progress() {
    if(this.industryAvailable()&&this.practiceCampaign&&new URL(window.location).pathname==='/play'){this.practiceCampaign.summary(this.content).catch(error=>this.message(error.message));return;}
    const content = this.content; el('p', this.education.progressStatus, content, 'studio-muted');
    this.education.missions().forEach(mission => { const progress = this.education.getProgress(mission), card = el('div', undefined, content, 'studio-card'); el('strong', mission.name, card); el('p', mission.description, card); const step = mission.steps[progress.step]; el('p', progress.status === 'completed' ? '✓ Completada' : progress.status === 'failed' ? '✕ Evaluación fallida' : step ? step.name + ' · ' + progress.count + ' / ' + step.target : progress.status, card); if (mission.help) el('p', mission.help, card, 'studio-muted'); if (this.education.incompatible.has(mission.id)) { el('p', 'La misión cambió: el avance guardado pertenece a otra versión.', card, 'studio-muted'); button(card, 'Reiniciar progreso para esta versión', () => this.guard(async () => { await this.education.resetMissionVersion(mission); this.open('progress'); })); } else if (progress.status !== 'active' && progress.status !== 'completed') button(card, 'Iniciar / reintentar', () => { this.education.startMission(mission); this.open('progress'); }); });
    if (!this.education.missions().length) el('p', 'Este escenario todavía no tiene misiones configuradas.', content);
    button(content, 'Guardar / reintentar', () => this.guard(async () => { await this.education.saveProgress(); this.open('progress'); }));
  }
  settings() {
    if (this.editor.appendGraphicsSettings) this.graphicsSettings = this.editor.appendGraphicsSettings(this.content);
    const prefs = this.client.user ? this.client.user.preferences : {handedness: this.ctx.handedness || 'right', locomotion: this.ctx.studioLocomotion || 'smooth'};
    const hand = select(this.content, 'Mano preferida', [{label: 'Derecha', value: 'right'}, {label: 'Izquierda', value: 'left'}], prefs.handedness);
    const movement = select(this.content, 'Desplazamiento', [{label: 'Caminar con teclado, táctil o stick izquierdo', value: 'smooth'}, {label: 'Solo teletransporte XR', value: 'teleport'}], prefs.locomotion);
    el('p', 'Los ajustes se aplican sin cambiar tu ubicación. El teletransporte utiliza los mandos y el suelo habilitado del escenario.', this.content, 'studio-muted');
    button(this.content, 'Aplicar ajustes', () => this.guard(async () => { const preferences = {handedness: hand.value, locomotion: movement.value}; if (this.client.user) await this.client.updateProfile({preferences}); this.applyPreferences(preferences); try { localStorage.setItem('hello-studio-preferences', JSON.stringify(preferences)); } catch (_) { /* Server profile remains durable. */ } const url = new URL(window.location); url.searchParams.set('handedness', hand.value); window.history.replaceState(null, '', url.href); this.message('Ajustes aplicados.'); }), 'studio-primary');
  }
  help() {
    if (this.editor.appendAudioControls) this.editor.appendAudioControls(this.content);
    el('p', 'Sonido: comienza con la primera interacción. El botón superior permite silenciarlo y el deslizador ajusta equipos y ambientes de este dispositivo, sin cambiar el escenario.', this.content, 'studio-muted');
    el('p', 'Escritorio: WASD o flechas para desplazarte. Haz clic en la vista para mirar con el mouse suavizado; Esc libera el mouse. Apunta con el círculo central y pulsa para interactuar o coger un objeto. Al recogerlo recupera su orientación inicial. Rueda: acercar o alejar; Shift + rueda: girar; Alt + rueda: inclinar; R: recuperar la orientación inicial. Sobre una posición válida de la caja, el holograma verde indica que puedes soltar para colocarlo alineado.', this.content);
    el('p', 'Pantalla táctil: usa el mando izquierdo para caminar y desliza el derecho para mirar. Apunta con el círculo central y pulsa Accionar. Coger / soltar y los botones de distancia permiten colocar una caja; en Vuelo aparecen Subir y Bajar.', this.content);
    el('p', 'Vehículos: apunta al vehículo y pulsa para subir, o acércate y pulsa F. WASD conduce; Q/E eleva; R/T inclina; Z/X retrae/extiende; J/L desplaza lateralmente; U/O gira la torreta. P alterna el freno; Espacio frena; G toma un pallet con las horquillas introducidas; K deposita; H bocina; F baja con el vehículo detenido. En móvil aparece una consola táctil. En VR: stick izquierdo conduce, derecho maneja la hidráulica; pulsa el stick derecho para cambiar de modo; grip derecho toma/deposita y B baja. La consola 3D permite encender, arrancar, frenar y rearmar. Las funciones disponibles dependen de cada tipología.', this.content);
    button(this.content, this.ctx.desktopFlight ? 'Desactivar vuelo dron' : 'Activar vuelo dron', () => { this.setDesktopFlight(!this.ctx.desktopFlight); this.open('controls'); }, 'studio-action');
    el('p', 'Vuelo dron: WASD avanza según la cámara, Q sube, E baja y Ctrl acelera. Conserva tu posición al cambiar de modo. El botón superior permite activarlo o volver al desplazamiento de Ajustes.', this.content);
    el('p', 'WebXR: stick izquierdo para caminar y derecho para girar 30°; centra el stick derecho entre giros. Apunta y pulsa el gatillo para accionar a distancia, o acerca la punta del mando al frente de un botón físico y retírala para volver a pulsarlo. El grip permite agarrar y soltar productos. Puedes teletransportarte apuntando al suelo habilitado con la mano preferida. X izquierdo o A derecho abren el menú; Salir de RV termina la sesión del visor. Si el visor ofrece seguimiento de manos, puedes apuntar y hacer pinza o tocar botones con el índice.', this.content);
    el('p', 'En RV, usa el gatillo o la pinza para accionar los iconos del panel. Mantén el gatillo o la pinza sobre Mover, Girar o una esquina y arrastra. Para dibujar con el índice, elige Pizarra y desliza el dedo sobre la superficie.', this.content);
    el('p', 'Editor: Q sube, E baja. Botón derecho orbita, botón central desplaza y rueda acerca o aleja la cámara. Arrastrar un equipo mueve su línea conectada; Ctrl + arrastrar separa solo ese módulo. Shift + clic selecciona varios objetos. Espacio cambia entre mover, rotar y escalar.', this.content);
  }
  rooms() {
    if (this.needAccount()) return;
    const content = this.content;
    if (this.room) {
      const summary=el('section',undefined,content,'studio-card studio-session-summary');summary.setAttribute('aria-label','Sesión actual');
      el('strong',this.room.name,summary);el('span',this.room.role==='host'?'Creador de la sesión':this.room.role==='observer'?'Observador':'Participante',summary,'studio-session-role');
      el('p','Código: '+this.room.code,summary,'studio-room-code');
      const status=el('p','',summary,'studio-muted');status.dataset.roomSessionStatus='';status.setAttribute('role','status');
      const actions=el('div',undefined,summary,'studio-session-actions');
      button(actions,'Copiar invitación',()=>this.guard(async()=>{await navigator.clipboard.writeText(this.roomInvitation());this.message('Invitación copiada.');}),'studio-primary');
      button(actions,'Personalizar mi avatar',()=>this.open('avatar'));
      if(this.room.meeting){
        const space=el('div',undefined,content);
        space.dataset.meetingControls='';
        if(this.ctx.lobbyMeeting)this.meetingControls(space);
      }
      const contacts=el('div',undefined,content,'studio-session-actions');button(contacts,'Participantes y micrófonos',()=>this.open('participants'));button(contacts,'Chat de la sala',()=>this.open('chat'));
      if(this.room.role==='host'){
        const admin=el('section',undefined,content,'studio-card');admin.setAttribute('aria-label','Administrar sesión');el('h2','Administrar sesión',admin);
        el('p','Mantén esta ventana abierta para dirigir la simulación. Puedes guardar, pausar y silenciar micrófonos desde Participantes.',admin,'studio-muted');
        const controls=el('div',undefined,admin,'studio-session-actions');
        const pause=button(controls,'Pausar simulación',()=>this.guard(async()=>{await this.connection.action({type:'simulation',action:this.editor.simulationPaused?'resume':'pause'});this.renderRoomSessionStatus();}));pause.dataset.roomPause='';
        button(controls,'Guardar estado',()=>this.guard(async()=>{await this.publishRoom();this.message('Estado de la sala guardado.');}));
        this.roomConfirmation(admin,'Reiniciar simulación','Se reiniciarán los objetos y el progreso de esta ejecución para todos.',()=>this.connection.action({type:'simulation',action:'reset'}));
      }else el('p',this.room.role==='observer'?'Puedes recorrer, ver y conversar. Entras sin permiso para manipular objetos.':'Puedes mover objetos y accionar equipos. El creador controla el reloj de la simulación.',content,'studio-muted');
      const devices=el('details',undefined,content,'studio-card studio-session-devices');el('summary','Audio, cámara y compartir pantalla',devices);
      const social=el('section',undefined,devices,'studio-room-media');social.setAttribute('aria-label','Voz y conversación de la sala');this.roomMediaElement=social;this.roomMediaSignature='';this.renderRoomMedia();
      const exit=el('section',undefined,content,'studio-card');el('p',this.room.role==='host'?'Salir conserva la sala para volver después. Finalizar cierra la sesión para todos.':'Puedes volver a esta sala desde tus sesiones recientes.',exit,'studio-muted');
      button(exit,'Salir de la sala',()=>this.guard(()=>this.exitRoom()));
      if(this.room.role==='host')this.roomConfirmation(exit,'Finalizar para todos','Todos saldrán y este código dejará de funcionar.',async()=>{await this.client.closeRoom(this.room.id);await this.leaveRoom(false);this.open('rooms');this.message('Sesión finalizada para todos.');});
      this.renderRoomSessionStatus();
      return;
    }
    el('p','Crea una sesión o entra con una invitación. Configurarás tu avatar antes de conectar.',content,'studio-muted');
    const create=el('section',undefined,content,'studio-card');el('h2','Crear una sesión',create);
    const practice=this.practiceRoomSource();
    const lobby=this.meeting?.current();
    if(lobby)el('p','Punto de encuentro · '+lobby.name+'. Tus invitados entrarán en esta sala.',create,'studio-muted');
    el('strong',practice?this.practiceCampaign.activeManifest().practiceId+' · práctica actual':this.editor.currentProject?.name||'Abre un escenario para comenzar',create);
    el('p','Tú serás el creador y controlarás la simulación. Las salas del catálogo no consumen tu límite de proyectos.',create,'studio-muted');
    const start=button(create,'Crear sala con este escenario',()=>this.prepareRoomEntry(()=>this.createSharedRoom()),'studio-primary');start.disabled=(!this.editor.currentProject&&!this.editor.dirty&&!practice)||!!this.editor.active;start.dataset.roomCreate='';
    if(this.editor.active)el('p','Pulsa Probar para crear la sala con este escenario.',create,'studio-muted');
    const join=el('section',undefined,content,'studio-card');el('h2','Unirse a una sesión',join);
    const form=el('form',undefined,join,'studio-form'),code=input(form,'Código de invitación o enlace');code.placeholder='Ej. A1B2C3D4E5F6';code.maxLength=2048;code.autocomplete='off';code.spellcheck=false;code.required=true;code.dataset.roomCode='';
    const role=select(form,'Entrar como',[{label:'Participante · interactuar y conversar',value:'participant'},{label:'Observador · ver y conversar',value:'observer'}],'participant');
    const submit=el('button','Unirse',form,'studio-primary');submit.type='submit';form.addEventListener('submit',event=>{event.preventDefault();try{const invitation=this.roomCode(code.value);this.prepareRoomEntry(()=>this.joinRoom(invitation,role.value));}catch(error){this.message(error.message);code.focus();}});
    const recent=el('section',undefined,content,'studio-card');recent.setAttribute('aria-label','Mis sesiones recientes');el('h2','Mis sesiones recientes',recent);
    const loading=el('p','Cargando tus sesiones…',recent,'studio-muted'),userId=this.client.user.id;
    this.client.listRooms().then(rooms=>{
      if(!recent.isConnected||!this.client.user||this.client.user.id!==userId)return;loading.remove();
      if(!rooms.length)el('p','Aquí aparecerán las salas que crees o a las que te unas.',recent,'studio-muted');
      for(const room of rooms){const row=el('article',undefined,recent,'studio-recent-session');el('strong',room.name,row);el('p',(room.role==='host'?'Tu sesión':room.hostName+' · '+(room.role==='observer'?'Observador':'Participante'))+' · '+(room.authorityOnline?room.online+' en línea':'Creador desconectado'),row,'studio-muted');
        button(row,room.role==='host'?'Reanudar mi sesión':'Volver a entrar',()=>this.prepareRoomEntry(()=>this.joinRoom(room.code,room.role)));
        if(room.role==='host')this.roomConfirmation(row,'Finalizar sesión','El código dejará de funcionar para todos.',async()=>{await this.client.closeRoom(room.id);this.open('rooms');});
      }
    }).catch(error=>{if(recent.isConnected)loading.textContent='No se pudo cargar la lista: '+error.message;});
  }
  meetingControls(content){
    const desk=this.ctx.lobbyMeeting,plan=this.room.meeting;
    const card=el('section',undefined,content,'studio-card');
    el('h2','Mesa de trabajo',card);
    el('p','',card,'studio-muted').dataset.meetingStatus='';
    const actions=el('div',undefined,card,'studio-session-actions');
    const run=fn=>this.guard(async()=>{await fn();this.renderRoomSessionStatus();});
    button(actions,'Sentarme',()=>run(()=>desk.seat?desk.leave():desk.sit())).dataset.desk='sit';
    button(actions,'Cambiar sitio',()=>run(()=>desk.change())).dataset.desk='change';
    button(actions,'Ir al atril',()=>run(()=>desk.present())).dataset.desk='present';
    button(actions,'Seguir la voz',()=>run(()=>desk.toggleFollow())).dataset.desk='follow';
    if(this.room.role!=='host')return;
    const controls=el('div',undefined,card,'studio-session-actions');
    const select=(label,list,value)=>{
      const wrapper=el('label',label+' ',controls),field=el('select',undefined,wrapper);
      for(const [id,text] of list)el('option',text,field).value=id;
      field.value=value;return field;
    };
    const mode=select('Distribución',[['auto','Automática'],['meeting','Reunión'],['workshop','Taller en U'],['classroom','Aula'],['auditorium','Auditorio']],plan.mode);
    const limit=select('Aforo',plan.limits.map(n=>[n,n+' personas']),plan.limit);
    button(controls,'Aplicar',()=>run(()=>desk.configure(mode.value,Number(limit.value))),'studio-primary');
    el('p','La mesa se amplía con el grupo. Desde 11 personas se abre en U y desde 21 se organizan filas. A partir del puesto 51 se ingresa como observador.',card,'studio-muted');
  }
  roomConfirmation(parent,label,description,action){
    const box=el('div',undefined,parent,'studio-session-confirm'),trigger=button(box,label,()=>{trigger.hidden=true;confirm.hidden=false;} ,'studio-session-danger'),confirm=el('div',undefined,box);confirm.hidden=true;el('p',description,confirm,'studio-muted');
    const actions=el('div',undefined,confirm,'studio-session-actions');button(actions,'Cancelar',()=>{confirm.hidden=true;trigger.hidden=false;});
    const accept=button(actions,label,()=>this.guard(async()=>{accept.disabled=true;try{await action();confirm.hidden=true;trigger.hidden=false;}finally{accept.disabled=false;}}),'studio-session-danger');
  }
  renderRoomSessionStatus(){
    if(this.room&&this.immersiveMenu&&this.immersiveMenu.opened&&['rooms','roomManage','roomTable'].includes(this.immersiveMenu.page)){
      const signature=[this.room.id,this.room.meeting?.revision,this.editor.simulationPaused,this.roomError,this.room.participants.map(person=>person.id+':'+person.displayName+':'+person.online).join('|')].join('/');
      if(signature!==this.roomPanelSignature){this.roomPanelSignature=signature;this.immersiveMenu.dirty=true;}
    }
    if(!this.room||!this.content||this.page!=='rooms')return;
    const status=this.content.querySelector('[data-room-session-status]'),pause=this.content.querySelector('[data-room-pause]');
    const online=this.room.participants.filter(person=>person.online).length;
    const space=this.content.querySelector('[data-meeting-controls]');
    if(space&&!space.childElementCount&&this.room.meeting&&this.ctx.lobbyMeeting)this.meetingControls(space);
    const plan=this.room.meeting,desk=this.ctx.lobbyMeeting,info=this.content.querySelector('[data-meeting-status]');
    if(desk&&plan&&info){
      const i=plan.indices[this.client.user.id],busy=Object.values(plan.indices).filter(i=>i>=0).length;
      const layout=desk.layout;
      info.textContent=online+' de '+plan.limit+' en línea · '+({table:'Mesa',u:'Taller en U',rows:'Filas'})[layout.format]+
        ' · '+busy+' de '+layout.seats.length+' puestos ocupados'+(i>=0?' · Tu puesto '+(i+1):'');
      const control=name=>this.content.querySelector('[data-desk="'+name+'"]');
      control('sit').textContent=desk.seat?'Levantarme':'Sentarme';
      control('change').disabled=!desk.seat||busy>=layout.seats.length;
      control('present').textContent=desk.presenting?'Dejar el atril':'Ir al atril';
      control('present').disabled=this.room.role==='observer'||!!plan.presenter&&!desk.presenting;
      control('follow').textContent=desk.following?'Dejar de seguir la voz':'Seguir la voz';
      control('follow').disabled=!desk.seat||!!this.ctx.vrMode;
    }
    if(status)status.textContent=this.roomError||(online+(online===1?' persona en línea · ':' personas en línea · ')+(this.editor.simulationPaused&&this.room.role==='host'?'Simulación pausada':'Conectado'));
    if(pause)pause.textContent=this.editor.simulationPaused?'Reanudar simulación':'Pausar simulación';
  }
  roomCode(value){
    return playRoutes.roomCode(value);
  }
  roomInvitation(){const media=this.client.capabilities&&this.client.capabilities.roomRealtime,origin=media&&media.inviteOrigin||new URL(window.location).origin,url=new URL('/play',origin);url.searchParams.set('room',this.room.code);return url.href;}
  async joinRoom(code, role) { const invitation=this.roomCode(code);if(this.needsAvatarSetup()){this.avatarNext=async()=>{await this.joinRoom(invitation,role);this.showConnectedRoom();};this.open('avatar');return;}const room = await this.client.joinRoom(invitation, role); await this.attachRoom(room); }
  async createSharedRoom(){
    if(this.needsAvatarSetup()){this.avatarNext=async()=>{await this.createSharedRoom();this.showConnectedRoom();};this.open('avatar');return;}
    if(this.enteringRoom)return this.enteringRoom;
    this.enteringRoom=this.createSharedRoomNow();try{return await this.enteringRoom;}finally{this.enteringRoom=null;}
  }
  async createSharedRoomNow(){
    const editor = this.editor, practice = this.practiceRoomSource();
    if (editor.active) throw Error('Pulsa Probar antes de crear una sala.');
    if (this.room) throw Error('Sal de la sesión actual antes de crear otra.');
    if (!editor.currentProject && !editor.dirty && !practice) throw Error('Abre un escenario antes de crear la sala.');
    const {roomId, projectGeneration} = editor, userId = this.client.user?.id;
    const assertContext = () => {
      if (editor.projectGeneration !== projectGeneration || editor.roomId !== roomId ||
          this.client.user?.id !== userId || editor.active || editor.loadingProject || this.room) {
        throw Error('El escenario o la cuenta cambió al crear la sala.');
      }
    };
    assertContext();
    if (practice) {
      const manifest = this.practiceCampaign.activeManifest();
      const state = this.captureExecution(false, {catalog:true});
      const room = await this.client.createRoom({name:(manifest.practiceId+' · '+(manifest.title||'Práctica grupal')).slice(0,100), practice, roomId, state});
      assertContext();
      await this.attachRoom(room, {keepPractice:true});
      return room;
    }
    if (editor.dirty || editor.projectModules) await editor.keepCurrentProject();
    assertContext();
    const project = editor.currentProject, original = project?.catalogOriginal, source = project?.access?.sourceProjectId;
    const projectId = source || project?.id || (original && original.source + '-' + original.sceneId);
    const projectRevision = source ? project.access.sourceRevision : project?.id ? project.revision : project?.catalogView?.revision;
    if (!projectId || !projectRevision) throw Error('Guarda el escenario antes de crear una sala.');
    const version = editor.changeVersion, state = this.captureExecution(false, {catalog:true});
    const lobby=this.meeting?.current();
    if(lobby)state.lobby=lobby.id;
    const room = await this.client.createRoom({name:(state.museum?'Museo Virtual':lobby?.name||project.name).slice(0,100), projectId, projectRevision, roomId, state});
    assertContext();
    if (editor.changeVersion !== version) throw Error('El escenario cambió mientras se creaba la sala. La sesión anterior queda en Mis sesiones recientes.');
    await this.attachRoom(room);
    return room;
  }
  async attachRoom(room,{keepPractice=false}={}) {
    if (this.room) await this.leaveRoom();
    if(!keepPractice)await this.loadExecution(room.projectId, room.projectRevision, room.roomId, room.state, {useRoomRevision:true});
    else this.demoStockRepairs = null;
    this.room = room; this.roomRevision = room.revision; this.editor.simulationPaused = room.role === 'host' ? !!room.state.paused : true; this.appliedEvents = new Set();
    if(this.roomVisuals)this.roomVisuals.clear();
    this.meeting?.connect(room);
    this.connection.connect(room); this.lastPublish = performance.now(); this.editor.toast('Sala conectada · ' + room.code);
    if(this.roomMedia)this.roomMediaReady=this.roomMedia.connect(room);
    if(room.state?.practice&&new URL(window.location).pathname==='/play')history.replaceState(null,'','/play?room='+encodeURIComponent(room.code));
  }
  async leaveRoom(notify=true) {
    this.meeting?.dispose();
    if(this.chatView){this.chatView.root.textContent='';this.chatView=null;}
    if(this.roomMedia)this.roomMedia.disconnect();if(this.immersiveMenu?.fields)this.immersiveMenu.fields.message='';this.roomVisuals?.clear();if(this.roomPresentation)this.roomPresentation.clear(); if (this.sharedGrabs) this.sharedGrabs.detach(); if (this.presentation) this.presentation.clear();try{if(notify)await this.connection.leave();else this.connection.stop();}finally{this.room = null;this.roomError=null; this.roomRevision = 0; this.pendingRoomState = null; this.editor.simulationPaused = false; this.avatars.forEach(avatar => { if (avatar.parent) avatar.parent.remove(avatar); avatar.userData.dispose(); }); this.avatars.clear();if(this.sessionDock)this.sessionDock.update();} }
  async exitRoom(){
    if(this.room&&this.room.role==='host')try{await this.publishRoom();}catch(error){this.message('No se pudo actualizar el último estado: '+error.message);}
    try{await this.leaveRoom();}finally{this.open('rooms');}
  }
  roomConnectionError(error){
    this.roomError=error.message;
    if(this.room&&(error.status===403||error.status===404)){this.leaveRoom(false).then(()=>{this.message('La sesión finalizó o tu participación terminó.');if(this.ctx.vrMode&&this.immersiveMenu&&this.immersiveMenu.opened)this.immersiveMenu.navigate('rooms');else if(this.page==='rooms'||this.page==='participants'||this.page==='chat')this.open('rooms');});return;}
    this.renderRoomSessionStatus();this.message('Sala: '+error.message);
  }
  pose() {
    if(!this.room)return null;
    const pose=capturePresence(this.ctx),panorama=this.ctx.projectPanoramas?.presence?.();
    return pose&&panorama?{...pose,panorama}:pose;
  }
  async receiveRoom(room) {
    if (!this.room || this.room.id !== room.id) return;
    const needsState = room.state && room.revision !== this.roomRevision;
    if (needsState && this.room.role !== 'host') {
      if (this.sharedGrabs?.holding) {
        // Scan confirmations can arrive while the local hand owns a product transform.
        this.editor.simulation.packingChallenge?.syncScanRegister(room.state.packingScans);
        this.pendingRoomState = room.state;
      } else {
        this.pendingRoomState = null;
        this.applyRemoteState(room.state);
      }
    }
    if(this.room?.id===room.id&&this.room.meeting?.revision>room.meeting?.revision)room.meeting=this.room.meeting;
    const previousVoice=this.room&&this.room.voice;if(previousVoice&&room.voice&&previousVoice.revision>room.voice.revision)room.voice=previousVoice;
    this.roomRevision = room.revision; this.room = room; this.roomError = room.authorityOnline===false?'El creador está desconectado. La simulación espera su regreso.':null;if(this.roomMedia)this.roomMedia.syncVoice(room.voice);if(room.authorityOnline===false&&this.roomVisuals)this.roomVisuals.clear();
    if(room.chat?.length)this.roomMedia?.receiveChat(room.chat);
    if (this.sharedGrabs) this.sharedGrabs.receiveRoom(room);
    const live = new Set();
    room.participants.forEach(person => {
      const livePose=this.roomMedia&&this.roomMedia.received.get(person.id),pose=livePose&&performance.now()-livePose.at<2000?livePose.pose:person.pose;
      if (person.id === this.client.user.id || !person.online || !pose) return;
      live.add(person.id); const key = JSON.stringify(person.avatar); let avatar = this.avatars.get(person.id);
      if (avatar && avatar.userData.avatarKey !== key) { avatar.parent.remove(avatar); avatar.userData.dispose(); this.avatars.delete(person.id); avatar = null; }
      if (!avatar) { const presence=new PresenceAvatar(person);avatar=presence.object;avatar.userData.presence=presence;avatar.userData.dispose=()=>presence.dispose();avatar.userData.avatarKey = key; (this.ctx.scene||this.editor.root).add(avatar); this.avatars.set(person.id, avatar); }
      avatar.userData.presence.updatePerson(person);avatar.userData.presence.receive(pose);
    });
    this.avatars.forEach((avatar, id) => { if (!live.has(id)) { avatar.parent.remove(avatar); avatar.userData.dispose(); this.avatars.delete(id); } });
    this.renderParticipants();
    this.renderRoomSessionStatus();
  }
  participants(){
    if(!this.room)return this.rooms();button(this.content,'← Volver a la sesión',()=>this.open('rooms'));el('p','Entras con el micrófono apagado. Puedes encenderlo o apagarlo cuando quieras. Quien creó la sesión puede silenciar a los demás.',this.content,'studio-muted');
    if(this.room.hostId===this.client.user.id){const mute=button(this.content,'Silenciar a los demás',()=>this.guard(()=>this.roomMedia.voiceAction('mute-all')),'studio-primary');mute.dataset.roomMuteAll='';mute.disabled=this.roomMedia.status!=='connected';}
    this.participantList=el('div',undefined,this.content,'studio-participant-list');this.participantSignature='';this.renderParticipants();
  }
  chat(){
    if(!this.room)return this.rooms();
    button(this.content,'← Volver a la sesión',()=>this.open('rooms'));
    const root=this.roomMediaElement=el('section',undefined,this.content,'studio-room-media');
    root.setAttribute('aria-label','Conversación de la sala');
    const status=el('p',undefined,root,'studio-muted'), log=el('div',undefined,root,'studio-room-chat');
    log.setAttribute('role','log');log.setAttribute('aria-live','polite');log.setAttribute('aria-label','Mensajes recientes');
    const form=el('form',undefined,root,'studio-form'),field=input(form,'Mensaje para la sala');
    field.maxLength=400;field.autocomplete='off';field.required=true;
    const send=el('button','Enviar',form,'studio-primary');send.type='submit';
    const feedback=el('p','',form,'studio-error');feedback.setAttribute('role','alert');
    const media=this.roomMedia,session=media.chatSession;
    this.chatView={root,status,log,send,session,rows:new Map()};
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(send.disabled||session!==media.chatSession)return;
      const value=field.value;feedback.textContent='';send.disabled=true;send.textContent='Enviando…';
      try{
        if(await media.send(value)&&field.value===value)field.value='';
      }catch(error){feedback.textContent=error.message;}
      finally{send.disabled=!media.canChat;send.textContent='Enviar';}
    });
    this.renderRoomMedia();
  }
  renderChat(media){
    const view=this.chatView;
    if(!view||view.session!==media.chatSession||view.root!==this.roomMediaElement)return;
    const {status,log,send,rows}=view;
    const hint=!media.canChat?'Esperando conexión con la sala…':media.status==='connected'?'Chat de la sesión · Últimos 40 mensajes':'Chat disponible mientras el audio y el video están desconectados.';
    if(status.textContent!==hint)status.textContent=hint;
    send.disabled=!media.canChat||media.chatSession.sending;
    media.unread=0;
    if(view.last===media.chat)return;
    view.last=media.chat;
    const follow=log.scrollHeight-log.scrollTop-log.clientHeight<32;
    for(const [row,node]of rows)if(!media.chat.includes(row)){node.remove();rows.delete(row);}
    let next=null;
    for(let i=media.chat.length-1;i>=0;i--){
      const row=media.chat[i];
      if(!rows.has(row)){
        const line=el('p');el('strong',row.name+' · ',line);el('span',row.text,line);
        log.insertBefore(line,next);rows.set(row,line);
      }
      next=rows.get(row);
    }
    if(follow)log.scrollTop=log.scrollHeight;
  }
  renderParticipants() {
    if(!this.participantList||!this.participantList.isConnected||!this.room||!this.roomMedia)return;
    const mute=this.content.querySelector('[data-room-mute-all]');if(mute)mute.disabled=this.roomMedia.status!=='connected';
    const voice=this.roomMedia.voiceState(),members=this.room.participants,signature=JSON.stringify([voice,this.roomMedia.status,members.map(p=>[p.id,p.displayName,p.role,p.online,p.avatar])]);if(signature===this.participantSignature)return;this.participantSignature=signature;this.participantList.textContent='';
    for(const person of members){const row=el('article',undefined,this.participantList,'studio-participant-card');row.appendChild(avatarBadge(person.avatar,person.profileImage));const copy=el('div',undefined,row);el('strong',person.displayName,copy);el('p',(person.id===this.room.hostId?'Creador de la sesión':person.role==='observer'?'Observador':'Participante')+' · '+(!person.online?'Desconectado':this.roomMedia.isMuted(person.id)?'Micrófono apagado':'Micrófono encendido')+(voice.requests.includes(person.id)?' · Mano levantada':''),copy,'studio-muted');
      if(this.room.hostId===this.client.user.id&&person.id!==this.client.user.id&&person.online){const mute=button(row,'Silenciar',()=>this.guard(()=>this.roomMedia.voiceAction('mute',person.id)));mute.disabled=this.roomMedia.status!=='connected'||this.roomMedia.isMuted(person.id);}
    }
  }
  renderRoomMedia(){
    const root=this.roomMediaElement,media=this.roomMedia;if(!root||!root.isConnected||this.drawer.hidden||!this.room||!media)return;
    if(this.page==='chat'){this.renderChat(media);return;}
    const monitors=this.workshop?.items.filter(item=>item.kind==='browser').map(item=>[item.id,item.type,item.label]);
    const voice=media.voiceState(),signature=[this.page,media.status,media.muted,media.cameraEnabled,this.room.authorityOnline,media.deafened,media.playbackBlocked,media.audioWarning,media.proximity,media.error,media.screen.pending?'screen-pending':'',media.screen.enabled,media.screen.error,voice.revision,JSON.stringify(monitors)].join('|');if(signature===this.roomMediaSignature)return;this.roomMediaSignature=signature;if(this.audioControlsCleanup){this.audioControlsCleanup();this.audioControlsCleanup=null;}
    root.textContent='';
    const labels={connected:'Tiempo real conectado',connecting:'Conectando sala…',reconnecting:'Reconectando…',unconfigured:'Voz y presencia rápida pendientes de configurar en el servidor',disconnected:'Tiempo real desconectado',error:'No se pudo conectar la sala'};
    el('p',labels[media.status]||media.status,root,'studio-muted');if(media.error)el('p',media.error,root,'studio-error');if(this.room.authorityOnline===false)el('p','El creador está desconectado. La simulación espera su regreso; puedes continuar conversando.',root,'studio-muted');
    if(media.status==='connected'){
      mountRoomPresentationControls(this,root);el('p','Todos entran con el micrófono apagado. Actívalo desde la barra cuando quieras hablar.',root);button(root,media.cameraLabel(),()=>this.guard(()=>media.camera()));const selfVideo=media.videoElement(this.client.user.id);if(selfVideo){const preview=el('video',undefined,root,'studio-camera-preview');preview.autoplay=true;preview.muted=true;preview.playsInline=true;preview.srcObject=selfVideo.srcObject;}button(root,media.proximity?'Voz cercana: activa':'Voz para toda la sala',()=>{media.proximity=!media.proximity;media.applyAudioVolumes();media.changed();});this.audioControlsCleanup=mountRoomAudioControls(this,root);
    }else if(media.status!=='unconfigured'&&media.status!=='connecting')button(root,'Reconectar tiempo real',()=>media.connect(this.room));
  }
  applyRemoteState(state) {
    this.meeting?.follow(state.museum);
    if (this.presentation) this.presentation.before(this.editor.simulation);
    restoreSimulation(this.editor.simulation, state.simulation, {reuse: true});
    demoStock.restorePlacements(this.editor.simulation, this.demoStockRepairs);
    const monitors=this.editor.lineMonitors?.extension;
    (monitors?.applyLedger ? monitors : monitors?.operations)?.applyLedger?.(state.demoLedger);
    this.editor.practiceController?.applyRoomLedger?.(state.practiceLedger);
    if (this.presentation) this.presentation.after(this.editor.simulation);
    if (this.education) (this.editor.simulation.events || []).forEach(event => this.education.event(event));
    this.editor.simulationPaused = true;
  }
  restartSimulationTurn(options) {
    const previous=this.editor.lineMonitors?.extension?.operations?.missions;
    this.editor.startRuntime(options);
    const current=this.editor.lineMonitors?.extension?.operations?.missions;
    if(previous && current)current.restore({plans:previous.plans,results:previous.results});
  }
  async applyEvents(events, roomUpdate) {
    const applied = this.appliedEvents, roomId = roomUpdate && roomUpdate.id || this.room && this.room.id;
    const current = () => this.room && this.room.id === roomId && this.appliedEvents === applied;
    for (const event of events) {
      if (!current()) return;
      if (this.appliedEvents.has(event.sequence)) continue;
      const payload = event.payload;
      if (this.sharedGrabs) await this.sharedGrabs.applyEvent(event, roomUpdate);
      if (!current()) return;
      if (event.type === 'action' && payload && this.room.role === 'host') {
        this.applyingNetwork = true;
        try {
          if(payload.type==='practice-command' && this.editor.transientPractice)this.editor.practiceController?.perform(payload.action,payload.fields||{});
          else if(payload.type==='control')this.rawCommand(payload.objectId,payload.action,payload.value,payload.scope);
          else if(payload.type==='simulation'){
            if(payload.action==='reset')this.restartSimulationTurn();
            this.editor.simulationPaused=payload.action==='pause';
          }
        }
        catch (error) { this.message('Acción de sala rechazada: ' + error.message); }
        finally { this.applyingNetwork = false; }
      }
      this.appliedEvents.add(event.sequence); if (this.appliedEvents.size > 4000) this.appliedEvents.delete(this.appliedEvents.values().next().value);
    }
  }
  async publishRoom() {
    const roomId = this.room?.id;
    if (!roomId || this.room.role !== 'host') return;
    if (this.publishing) {
      await this.publishing.catch(() => {});
      if (this.room?.id !== roomId || this.room.role !== 'host') throw Error('La sala cambió durante el guardado.');
      if (this.publishing) return this.publishing;
    }
    const pending = this.connection.save(this.captureExecution(true));
    this.publishing = pending;
    try { await pending; }
    finally { if (this.publishing === pending) this.publishing = false; }
  }
  bindSimulation() {
    const simulation = this.editor.simulation; this.rawCommand = simulation.command.bind(simulation);
    simulation.command = (id, action, value, scope) => { if (!this.room || this.applyingNetwork) return this.rawCommand(id, action, value, scope); if (this.room.role === 'observer') { this.message('El observador tiene acceso de lectura.'); return false; } this.connection.action({type: 'control', objectId: id, action, value, scope}).catch(error => this.message(error.message)); return true; };
  }
  updateLocalDriver() {this.localDriverAvatar?.update(this.client.user,performance.now());}

  tick(frame) {
    this.meeting?.tick();
    if(this.room)captureXRBody(this.ctx,frame);
    if(this.roomPresentation)this.roomPresentation.tick();
    if(this.workshop)this.workshop.tick();if(this.wristConsole)this.wristConsole.tick();if(this.workshopBanner)this.workshopBanner.update();
    this.facilityBoard?.tick(); this.facilityPanel?.tick();
    this.editor.refreshWorkshopInspectorPreviews?.(this.workshop?.view);
    if(this.sceneSaveButton)this.sceneSaveButton.hidden = !this.editor.lineMonitors?.progress;
    if(this.sceneEditButton)this.sceneEditButton.hidden = !this.canOpenSceneEditor();
    this.ambienceButton?.update();
    if(this.tourShortcuts)this.tourShortcuts.update();
    if(this.sessionDock)this.sessionDock.update();
    this.syncSceneCapture();
    const recordingPeer=this.room && this.roomMedia?.recordingPeer?.();
    if(recordingPeer){
      this.recordingNotice ??= el('div','',document.body,'scene-recording-notice');
      this.recordingNotice.setAttribute('role','status');
      const message=recordingPeer.displayName+' está grabando la sala';
      if(this.recordingNotice.textContent!==message)this.recordingNotice.textContent=message;
    } else if(this.recordingNotice){this.recordingNotice.remove();this.recordingNotice=null;}
    if(this.sceneToolbars)for(const toolbar of this.sceneToolbars)toolbar.update();
    this.header.hidden = this.editor.active || this.ctx.vrMode; this.controls.hidden = true;
    if (this.ctx.vrMode && !this.drawer.hidden) this.close();
    this.education.tick();
    if (this.missionOverlay) this.missionOverlay.update(this.ctx);
    if (this.practiceGuideAvatar) this.practiceGuideAvatar.update();
    if (this.sharedGrabs) {
      this.sharedGrabs.tick();
      if (this.pendingRoomState && !this.sharedGrabs.holding && this.room && this.room.role !== 'host') { const state = this.pendingRoomState; this.pendingRoomState = null; try { this.applyRemoteState(state); } catch (error) { this.message(error.message); } }
    }
    const now = performance.now();
    if(this.sceneDrone)this.sceneDrone.update(now);
    if(this.practiceGuideAvatar)this.practiceGuideAvatar.frame(now);
    if(this.roomVisuals&&this.room)this.roomVisuals.tick(this.lastAvatarTime?Math.min(.1,(now-this.lastAvatarTime)/1000):1/60);
    if(this.roomMedia&&this.room){this.roomMedia.tick();const delta=this.lastAvatarTime?Math.min(.1,(now-this.lastAvatarTime)/1000):1/60,voice=this.roomMedia.voiceState();for(const [id,avatar]of this.avatars){const presence=avatar.userData.presence;if(presence){presence.meetingPlace=this.ctx.lobbyMeeting?.layout.seats[this.room.meeting?.indices[id]];const remote=this.roomMedia.received.get(id);presence.voice(this.roomMedia.isMuted(id)||!remote||remote.muted,this.roomMedia.speakers.has(id),voice.requests.includes(id));presence.setVideo(this.roomMedia.videoElement(id));presence.tick(this.ctx.vrMode&&this.ctx.renderer&&this.ctx.renderer.xr&&this.ctx.renderer.xr.getCamera?this.ctx.renderer.xr.getCamera(this.ctx.camera):this.ctx.camera,delta);}}this.lastAvatarTime=now;}
    if (this.presentation && this.room && this.room.role !== 'host') this.presentation.tick(this.editor.simulation,key=>this.roomVisuals&&this.roomVisuals.drives(key));
    // Presentation remains live while peer physics is paused, and runs after
    // the latest replicated transforms so no held/released outline stays behind.
    const feedbackDelta=this.lastFeedbackTime?Math.min(.1,(now-this.lastFeedbackTime)/1000):1/60;this.lastFeedbackTime=now;
    if(this.editor.simulation&&this.editor.simulation.productFeedback)this.editor.simulation.productFeedback.update(this.editor.simulationPaused?feedbackDelta:0);
    if(this.room && this.room.role !== 'host' && this.editor.simulationPaused) this.editor.simulation?.packingChallenge?.updateLids(feedbackDelta);
    if (this.room && this.room.role === 'host' && !this.publishing && now - this.lastPublish > 750) { this.lastPublish = now; this.publishRoom().catch(error => this.message('Estado compartido pendiente: ' + error.message)); }
    const data = this.ctx.desktopControllerData;
    const current = data && data.currentIntersection, hit = current && (current.intersection || current);
    let object = hit && hit.object; while (object && !object.userData.editorId) object = object.parent;
    const warehouse = this.editor.practiceController?.warehouse || this.editor.demoWarehouse;
    // Scanning and carrying give the primary action a different meaning.
    const handling = this.editor.simulation?.held?.has(this.ctx.desktopController) ||
      (warehouse?.handTask && warehouse.handTask.stage !== 'done');
    this.contextHint.hidden = !object || this.editor.active || this.ctx.vrMode || !this.drawer.hidden || !!warehouse?.opened || !!handling;
    if (!this.contextHint.hidden) {
      const action = this.ctx.mobileNavigation?.active ? 'Pulsa Accionar' : 'Clic para interactuar';
      const text = object.name ? object.name + ' · ' + action : action;
      if (this.contextHint.textContent !== text) this.contextHint.textContent = text;
    }
  }
}
