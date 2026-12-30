import * as THREE from 'three';
import PracticeImmersivePages from '../../../modules/logistica-industrial/practices/ui/PracticeImmersivePages.js';
import {captureActions, xrCaptureNotes} from '../../../packages/scene-capture/XRCapture.js';
import XRMenuLauncher from '../../../packages/navigation-ui/XRMenuLauncher.js';
import WorkshopImmersivePages from './WorkshopImmersivePages.js';
import {HUMAN_AVATARS} from '../../../packages/tools/collaboration/src/HumanAvatarAssets.js';
import {defaultHumanBase,normalizeAppearance,PRESENTATIONS,CLOTHING,EQUIPMENT,PRESETS,applyPreset} from '../../../packages/tools/collaboration/shared/avatar-appearance.cjs';
import spatial from '../../../packages/navigation-ui/spatial-style.cjs';
import textKeyboard from '../../../packages/navigation-ui/spatial-keyboard.cjs';

const WIDTH = 1024, HEIGHT = 960, PAGE_SIZE = 6;
const MENU_WIDTH = 1.12, MENU_HEIGHT = 1.05;
const ROOM_IDS = ['hall', 'sound', 'photogrammetry', 'vertigo', 'panoramastereo', 'panorama1', 'panorama2', 'panorama3', 'panorama4', 'panorama5'];
const C = Object.assign({error:'#ffc2cb'},spatial.colors);
let serial = 0;
const short = (text, length = 58) => { const value = String(text === undefined ? '' : text); return value.length > length ? value.slice(0, length - 1) + '…' : value; };
function helper(object) { Object.assign(object.userData, {editorHelper: true, editorRuntimeHelper: true, editorNonCollidable: true, studioImmersiveMenu: true}); object.frustumCulled = false; object.renderOrder = 10000; return object; }

/** Native world-space Studio UI. Its bounded canvas is a temporary render
 * resources; credentials never enter scene data, preferences, logs or exports. */
export default class ImmersiveStudioMenu {
  constructor(studio, options = {}) {
    this.studio = studio; this.editor = studio.editor; this.ctx = studio.ctx; this.client = studio.client; this.options = options;
    this.stateName = 'studio-immersive-menu-' + (++serial); this.active = false; this.opened = false; this.disposed = false;
    this.page = 'home'; this.regions = []; this.presses = new Map(); this.hovers = new Map(); this.padButtons = new WeakMap();
    this.fields = {username: '', password: '', code: '',message:'',url:''}; this.fieldCursors = {}; this.keyboardField = ''; this.keyboardMode = 'letters'; this.shift = false;
    this.items = []; this.listPage = 0; this.generation = 0; this.busy = false; this.notice = ''; this.error = ''; this.dirty = true;
    this.practicePages=new PracticeImmersivePages(this);this.workshopPages=new WorkshopImmersivePages(this);
    this.handLauncher=new XRMenuLauncher(this.ctx,{open:()=>this.open('home'),isOpen:()=>this.opened,enabled:()=>this.active&&!this.studio.wristConsole});
    this.position = new THREE.Vector3(); this.headQuaternion = new THREE.Quaternion(); this.rotation = new THREE.Matrix4();
    this.forward = new THREE.Vector3(); this.right = new THREE.Vector3(); this.target = new THREE.Vector3(); this.lastTime = 0;
    this.controllerDisconnected = data => { this.release(data && data.controller); this.hovers.delete(data && data.controller); this.clearCredentials(); this.dirty = true; };
    if (this.ctx.raycontrol && this.ctx.raycontrol.addEventListener) this.ctx.raycontrol.addEventListener('controllerDisconnected', this.controllerDisconnected);
  }

  ensureResources() {
    if (this.group) return true;
    const dom = this.ctx.document || (typeof document !== 'undefined' ? document : null);
    if (!dom || !dom.createElement || !this.ctx.scene) return false;
    const create = (width, height, meshWidth, meshHeight, name) => {
      const canvas = dom.createElement('canvas'); canvas.width = width; canvas.height = height;
      const drawing = canvas.getContext && canvas.getContext('2d'); if (!drawing) return null;
      const texture = new THREE.CanvasTexture(canvas); texture.encoding = THREE.sRGBEncoding; texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter; texture.magFilter = THREE.LinearFilter;
      const material = new THREE.MeshBasicMaterial({map: texture, toneMapped: false, transparent: true, depthTest: false, depthWrite: false});
      const mesh = helper(new THREE.Mesh(new THREE.PlaneBufferGeometry(meshWidth, meshHeight), material)); mesh.name = name;
      return {canvas, drawing, texture, mesh};
    };
    const panel = create(WIDTH, HEIGHT, MENU_WIDTH, MENU_HEIGHT, 'Menú inmersivo · pantalla');
    if (!panel) return false;
    this.surface = panel; this.canvas = panel.canvas; this.drawing = panel.drawing; this.texture = panel.texture;
    this.panel = panel.mesh; this.group = helper(new THREE.Group()); this.group.name = 'SMART-TWIN Simulator · interfaz VR';
    this.group.visible = false; this.panel.visible = false;
    this.group.add(this.panel); this.ctx.scene.add(this.group);
    this.state = {xrMenu: true, handTouchable: true, vrOnly: true, controller: 'both', raycaster: true, captureSelect: true, consumeSelect: true,
      colliderMesh: this.panel, isSelectable: (hit, controller) => this.valid(hit, controller),
      onHover: (hit, pressed, controller) => this.hover(hit, controller), onHoverLeave: (hit, pressed, controller) => this.hover(null, controller),
      onSelectStart: (hit, controller) => this.press(hit, controller), onSelectEnd: (hit, controller) => this.release(controller), onSelectCancel: (hit, controller) => this.release(controller)};
    this.installState(); this.dirty = true; return true;
  }
  installState() {
    const ray = this.ctx.raycontrol; if (!ray || !this.state) return;
    if (!ray.states[this.stateName]) ray.addState(this.stateName, this.state);
    if (ray.states[this.stateName] === this.state && this.opened) ray.activateState(this.stateName);
  }
  cancelWorldInput() {
    const ray = this.ctx.raycontrol; if (!ray) return;
    (ray.controllers || []).forEach(data => { if (ray.cancelSelect) ray.cancelSelect(data); if (ray.clearHover) ray.clearHover(data); data.currentIntersection = null; data.prevIntersection = null; data.intersections = {}; });
    if (this.editor.hooks && this.editor.hooks.clearKeyboard) this.editor.hooks.clearKeyboard();
  }
  setVR(enabled) {
    if (this.disposed) return;
    enabled = Boolean(enabled);
    if (this.active === enabled) return;
    this.active = enabled; this.padButtons = new WeakMap();
    // Entry never opens the panel automatically. Controllers use a fresh face
    // button; measured hands get the lazy wrist/body entry in tick().
    if (!enabled) { this.ctx.xrExitPending = false; this.close(); this.releaseResources();this.handLauncher.releaseResources(); }
  }
  headPose() {
    const renderer = this.ctx.renderer, camera = this.ctx.camera;
    const xrCamera = renderer && renderer.xr && renderer.xr.isPresenting && renderer.xr.getCamera ? renderer.xr.getCamera(camera) : null;
    if (xrCamera && xrCamera.matrixWorld) {
      this.position.setFromMatrixPosition(xrCamera.matrixWorld); this.rotation.extractRotation(xrCamera.matrixWorld); this.headQuaternion.setFromRotationMatrix(this.rotation);
    } else if (camera) { camera.updateWorldMatrix(true, false); camera.getWorldPosition(this.position); camera.getWorldQuaternion(this.headQuaternion); }
    return Boolean(camera || xrCamera);
  }
  placePanel() {
    if (!this.panel) return;
    if (this.page==='workshopWeb') {textKeyboard.placeAddressPanel(this.panel,this.ctx);return;}
    if (!this.headPose()) return;
    this.forward.set(0, 0, -1).applyQuaternion(this.headQuaternion); this.forward.y = 0;
    if (this.forward.lengthSq() < .01) this.forward.set(0, 0, -1); this.forward.normalize();
    this.target.copy(this.position).addScaledVector(this.forward, 1.25); this.target.y = this.position.y - .08;
    this.panel.position.copy(this.target); this.panel.lookAt(this.position); this.panel.updateWorldMatrix(true, false);
  }
  open(page = 'home') {
    if (!this.active || !this.ctx.vrMode || this.disposed || !this.ensureResources()) return;
    if (this.studio.beforeImmersiveMenuOpen) this.studio.beforeImmersiveMenuOpen();
    this.cancelWorldInput(); this.opened = true; this.ctx.studioMenuOpen = true; this.group.visible = true; this.panel.visible = true; this.installState();
    this.navigate(page === 'personal' ? 'home' : page); this.placePanel();
  }
  close() {
    if(this.studio.avatarSession){this.studio.avatarSession=false;this.studio.avatarNext=null;}
    this.generation++; this.opened = false; this.ctx.studioMenuOpen = false; this.clearCredentials(); this.items = []; this.privateProject = null;
    this.regions = []; this.presses.clear(); this.hovers.clear(); this.error = ''; this.notice = ''; this.cancelWorldInput();
    if (this.panel) { this.panel.visible = false; this.drawing.fillStyle = C.bg; this.drawing.fillRect(0, 0, this.canvas.width, this.canvas.height); this.texture.needsUpdate = true; }
    if (this.group) this.group.visible = false;
    const ray = this.ctx.raycontrol; if (ray && this.state && ray.states[this.stateName] === this.state) ray.deactivateState(this.stateName);
    this.dirty = true;
  }
  clearCredentials() { this.fields.username = ''; this.fields.password = ''; this.fields.code = '';this.fields.message='';this.fields.url=''; this.fieldCursors = {}; this.avatarPresentation='';this.keyboardField = ''; this.shift = false; this.keyboardMode = 'letters'; }
  identityChanged() {
    if(this.practicePages)this.practicePages.dispose();this.practicePages=new PracticeImmersivePages(this);
    this.generation++; this.clearCredentials(); this.items = []; this.privateProject = null; this.listPage = 0;
    if (this.opened) { this.page = 'home'; this.dirty = true; }
  }
  valid(hit, controller) {
    const object = hit && (hit.actualObject || hit.object), data = this.ctx.raycontrol && this.ctx.raycontrol.controllers.find(value => value.controller === controller);
    return Boolean(this.active && this.ctx.vrMode && this.group && this.group.visible && hit && hit.uv && hit.distance <= 5 &&
      object === this.panel && this.opened && object.visible && (!data || !data.desktop && data.enabled !== false));
  }
  regionAt(hit) {
    if (!hit?.uv || !this.canvas) return null;
    const x = hit.uv.x * this.canvas.width, y = (1 - hit.uv.y) * this.canvas.height;
    return this.regions.slice().reverse().find(region => x >= region.x && x <= region.x + region.width && y >= region.y && y <= region.y + region.height) || null;
  }
  hover(hit, controller) { const region = hit && this.valid(hit, controller) && this.regionAt(hit), key = region && region.key || ''; if (this.hovers.get(controller) !== key) { key ? this.hovers.set(controller, key) : this.hovers.delete(controller); this.dirty = true; } }
  press(hit, controller) {
    if (!this.valid(hit, controller) || this.presses.has(controller)) return;
    const region = this.regionAt(hit); if (!region || region.disabled || this.busy && !['close', 'home', 'exit-vr'].includes(region.key)) return;
    const held = Array.from(this.presses.values()).some(key => key === region.key); this.presses.set(controller, region.key); this.pressedUntil = this.lastTime + .12; this.pressedKey = region.key; this.dirty = true;
    if (held) return;
    const data = this.ctx.raycontrol && this.ctx.raycontrol.controllers.find(value => value.controller === controller), gamepad = data && data.inputSource && data.inputSource.gamepad;
    try { const pulse = gamepad && gamepad.hapticActuators && gamepad.hapticActuators[0]; if (pulse && pulse.pulse) Promise.resolve(pulse.pulse(.18, 25)).catch(() => {}); } catch (_) { /* Optional haptics never block an action. */ }
    try { const result = region.action && region.action(); if (result && result.catch) result.catch(error => { this.error = short(error.message, 100); this.fields.password = ''; this.dirty = true; }); }
    catch (error) { this.error = short(error.message, 100); this.fields.password = ''; this.dirty = true; }
  }
  release(controller) { if (this.presses.delete(controller)) this.dirty = true; }

  navigate(page) {
    if(page!=='avatar'&&this.studio.avatarSession){this.studio.avatarSession=false;this.studio.avatarNext=null;}
    if(page==='avatar'){this.avatarDraft=null;this.avatarTab=0;}
    this.generation++; this.page = page; this.error = ''; this.notice = ''; this.listPage = 0; this.items = []; this.privateProject = null;this.roomManagementConfirmation=null;
    if (!['account', 'register', 'rooms'].includes(page)) this.clearCredentials(); this.dirty = true;
    if (['account', 'register'].includes(page) && !this.editor.staticPublic && !this.client.user) this.focusField('username');
    if (page === 'practiceRoute' || page === 'scenes' || page === 'projects' || page === 'users' || page === 'progress' || page === 'classroom'||page==='roomRecent') this.loadList(page);
  }
  async loadList(page) {
    const generation = this.generation, owner = this.client.user && this.client.user.id; this.loading = true; this.dirty = true;
    try {
      if (page !== 'scenes' && !owner) throw new Error('Inicia sesión para consultar esta información.');
      let items = [];
      if ((page==='scenes'||page==='practiceRoute'||page==='progress')&&owner&&this.studio.practiceCampaign) items=await this.practicePages.list(page);
      else if (page === 'scenes') {
        const access = this.editor.accessView;
        const results = await Promise.all([access && access.publicCatalog ? access.publicCatalog() : this.editor.projectClient.request('GET', '/public/scenes'), owner ? this.editor.projectClient.request('GET', '/library/scenes') : Promise.resolve({scenes: []})]);
        items = (results[0].scenes || []).map(scene => ({key: 'public:' + scene.id, label: scene.name, detail: 'Público', scene, kind: 'public'})).concat((results[1].scenes || []).map(scene => ({key: 'library:' + scene.id, label: scene.name, detail: scene.collection || 'Ejemplo incluido', scene, kind: 'library'})));
      } else if (page === 'projects') items = (await this.editor.projectClient.listProjects()).map(project => ({key: project.id, label: project.name, detail: project.access && project.access.canEdit ? 'Proyecto autorizado · edición en escritorio' : 'Proyecto autorizado · consulta', project, kind: 'project'}));
      else if(page==='roomRecent')items=(await this.client.listRooms()).map(room=>({key:room.id,label:room.name,detail:(room.role==='host'?'Tu sesión':room.hostName)+' · '+(room.authorityOnline?'Conectado':'Creador desconectado'),kind:'recent-session',room}));
      else if (page === 'users') {
        if (!this.client.user.permissions.manageUsers) throw new Error('Sólo el superadministrador puede consultar usuarios.');
        const result = await this.client.request('GET', '/admin/users'); items = result.users.map(user => ({key: user.id, label: user.displayName + ' · ' + user.username, detail: (user.quota && user.quota.projects || 0) + ' proyectos · ' + Number((user.quota && user.quota.usedBytes || 0) / 1048576).toFixed(1) + ' MiB · ' + (user.superadmin ? 'Superadministrador' : user.role === 'creator' ? 'Creador' : 'Explorador')}));
      } else if (page === 'classroom') {
        const result = await this.client.classroom(); (result.groups || []).forEach(group => (group.assignments || []).forEach(assignment => items.push({key: assignment.id, label: assignment.title, detail: group.name + (assignment.evaluation ? ' · Nota ' + assignment.evaluation.score + '/100' : ' · Pendiente de evaluación')})));
      } else if (page === 'progress') items = this.studio.education.missions().map(mission => ({key: mission.id, label: mission.name, detail: this.studio.education.getProgress(mission).status === 'completed' ? 'Completada' : 'En curso'}));
      if (generation !== this.generation || owner !== (this.client.user && this.client.user.id)) return;
      this.items = items;
    } catch (error) { if (generation === this.generation) this.error = short(error.message, 100); }
    finally { if (generation === this.generation) { this.loading = false; this.dirty = true; } }
  }
  async run(action) {
    if (this.busy) return; this.busy = true; this.error = ''; this.dirty = true;
    try { return await action(); }
    catch (error) { this.error = short(error.message, 100); this.fields.password = ''; this.dirty = true; }
    finally { this.busy = false; this.dirty = true; }
  }
  async exitVR() {
    if (this.exiting || !this.active || !this.ctx.vrMode) return;
    const xr = this.ctx.renderer && this.ctx.renderer.xr, session = xr && xr.getSession && xr.getSession();
    if (!session || typeof session.end !== 'function') { this.error = 'No se encontró una sesión de RV activa. Vuelve a intentarlo.'; this.dirty = true; return; }
    this.exiting = true; this.ctx.xrExitPending = true; this.error = ''; this.clearCredentials(); this.dirty = true;
    try { await session.end(); }
    catch (_) { if (this.active && this.opened) this.error = 'No se pudo salir de RV. Pulsa Salir de RV para reintentarlo.'; }
    finally { this.exiting = false; this.ctx.xrExitPending = false; this.dirty = true; }
    // Session-end restores the renderer, desktop, controllers and mirror.
    // Never simulate an exit by changing vrMode here.
  }
  async authenticate(register = false) {
    if (this.editor.staticPublic) { this.clearCredentials(); this.error = 'Las cuentas requieren el servidor de SMART-TWIN Simulator. Puedes explorar los dos ejemplos públicos.'; this.dirty = true; return; }
    const username = this.fields.username.trim(), password = this.fields.password, code = this.fields.code.trim();
    if (!username || !password) { this.error = 'Escribe usuario y contraseña con el teclado del panel.'; this.dirty = true; return; }
    return this.run(async () => {
      try {
        if (register) await this.client.register(username, password, username, code, this.avatarPresentation); else await this.client.login(username, password);
        if (this.studio.loggingOut || this.client.logoutPending) return;
        await this.client.me();
        if (this.studio.loggingOut || this.client.logoutPending) return;
        await this.studio.authenticated({immersive: true}); this.clearCredentials();
        if (this.active && this.opened) { this.navigate(this.studio.needsAvatarSetup?.()?'avatar':'home'); this.notice = 'Sesión iniciada.'; }
      } finally { this.fields.password = ''; this.fields.code = ''; }
    });
  }
  async reconnectAccount() {
    return this.run(async () => {
      if (!this.studio.reconnectAccountService) throw new Error('El acceso necesita la versión conectada al servidor de SMART-TWIN Simulator.');
      const generation = this.generation;
      await this.studio.reconnectAccountService();
      if (!this.active || !this.opened || generation !== this.generation) return;
      this.clearCredentials(); this.navigate(this.client.user ? 'home' : 'account');
      this.notice = this.client.user ? 'Sesión disponible.' : 'Conexión disponible. Escribe tu usuario y contraseña.';
    });
  }
  async chooseItem(item) {
    if(this.practicePages.choose(item))return;
    if(item.kind==='recent-session')return this.run(()=>this.studio.prepareRoomEntry(()=>this.studio.joinRoom(item.room.code,item.room.role)));
    if (!['public', 'library', 'project', 'room'].includes(item.kind)) return;
    return this.run(async () => {
      if (this.studio.room) throw new Error('Sal de la sala compartida antes de cambiar de escenario.');
      if (this.editor.dirty) throw new Error('Conserva tus cambios desde el editor antes de abrir otro escenario.');
      const generation = this.generation, owner = this.client.user && this.client.user.id;
      let project, roomId;
      if (item.kind === 'public' || item.kind === 'library') {
        const access = this.editor.accessView;
        const result = access?.catalogScene ? await access.catalogScene(item.kind, item.scene.id) :
          item.kind === 'public' && access?.publicProject ? await access.publicProject(item.scene.id) :
          await this.editor.projectClient.request('GET', '/' + item.kind + '/scenes/' + encodeURIComponent(item.scene.id));
        project = result.project; roomId = item.scene.roomId;
      }
      else if (item.kind === 'project') {
        project = await this.editor.projectClient.getProject(item.project.id);
        const scenes = project.document.studio && project.document.studio.scenes || [];
        if (scenes.length > 1) {
          if (generation !== this.generation || owner !== (this.client.user && this.client.user.id)) return;
          this.privateProject = project; this.page = 'projectScenes'; this.listPage = 0;
          this.items = scenes.map(scene => ({key: scene.id, label: scene.name, detail: project.name, roomId: scene.id, kind: 'room'})); return;
        }
      } else { project = this.privateProject; roomId = item.roomId; }
      if (generation !== this.generation || owner !== (this.client.user && this.client.user.id) || !project) return;
      const access = this.editor.accessView;
      const enter = () => this.editor.applyServerProject(project, {roomId});
      if (access?.followRecording && (item.kind==='public' || item.kind==='library')) await access.followRecording(project,enter);
      else await enter();
      this.close();
    });
  }
  focusField(key) {
    if (this.keyboardField !== key) {
      this.keyboardField = key;
      this.keyboardMode = 'letters';
      this.shift = false;
    }
    this.fieldCursors[key] = Array.from(this.fields[key]).length;
    this.dirty = true;
  }

  keyboard(value) {
    if (!this.keyboardField) return;
    const key = this.keyboardField, maximum = key === 'url' ? 2048 : key === 'message' ? 400 : key === 'password' ? 256 : key === 'code' ? 80 : 40;
    if (value === 'shift') this.shift = !this.shift;
    else if (value === 'symbols') this.keyboardMode = this.keyboardMode === 'letters' ? 'symbols' : 'letters';
    else if (value === 'done') {
      if(this.page==='workshopWeb')return this.run(()=>this.workshopPages.addBrowser());
      if(this.page==='roomChat'){const message=this.fields.message;return this.run(async()=>{if(await this.studio.roomMedia.send(message)&&this.fields.message===message)this.fields.message='';this.dirty=true;});}
      if(this.page==='rooms'){const code=this.fields.code.trim();this.keyboardField='';return this.run(async()=>{this.studio.prepareRoomEntry(()=>this.studio.joinRoom(code,'participant'));this.fields.code='';});}
      if (key === 'username') this.focusField('password');
      else if (key === 'password' && this.page === 'register') this.focusField('code');
      else { this.keyboardField = ''; this.dirty = true; return this.authenticate(this.page === 'register'); }
    }
    else {
      const insert=this.shift && value.length===1 ? value.toUpperCase() : value;
      const next=textKeyboard.edit(this.fields[key],this.fieldCursors[key],insert,maximum);
      this.fields[key]=next.value;
      this.fieldCursors[key]=next.cursor;
      if (value.length===1 && value.toUpperCase()!==value.toLowerCase()) this.shift=false;
    }
    this.dirty = true;
  }

  text(value, x, y, size = 28, color = C.text, weight = '') { const d = this.drawing; d.fillStyle = color; d.textAlign = 'left'; d.font = weight + ' ' + size + 'px Arial'; d.fillText(String(value), x, y); }
  button(key, label, x, y, width, height, action, options = {}) {
    const d = this.drawing, active = Array.from(this.hovers.values()).includes(key), pressed = Array.from(this.presses.values()).includes(key) || this.pressedKey === key && this.lastTime < this.pressedUntil;
    const disabled = options.disabled || this.busy && !['close', 'home', 'exit-vr'].includes(key), accent = options.accent;
    const fill=disabled?C.disabled:options.danger?(pressed?'#8b4b59':active?'#804453':C.danger):accent?(pressed?'#82d8ba':active?'#c1f6e6':C.accent):pressed?'#43576d':active?C.active:C.card;
    spatial.round(d,x,y+(pressed?3:0),width,height,Math.min(22,height/2),fill,active||options.selected?C.accent:'rgba(211,231,255,.2)',active||options.selected?3:1);
    d.textAlign = 'center'; d.fillStyle = disabled ? C.dim : accent ? C.dark : C.text; d.font = (options.bold ? 'bold ' : '') + (options.size || 28) + 'px Arial'; d.fillText(short(label, Math.max(5, Math.floor(width / ((options.size || 28) * .56)))), x + width / 2, y + height / 2 + 10 + (pressed ? 3 : 0));
    this.regions.push({key, label, x, y, width, height, action, disabled});
  }
  field(key, label, y) {
    const active=this.keyboardField===key;
    this.text(label,46,y-10,25,active?C.accent:C.dim);
    this.button('field:'+key,'',46,y,932,64,()=>this.focusField(key),{selected:active,size:28});
    const value=textKeyboard.display(this.fields[key],this.fieldCursors[key],{masked:key==='password',active});
    const d=this.drawing;
    d.fillStyle=value?C.text:C.dim;d.textAlign='left';d.font='28px Arial';
    d.fillText(value || 'Seleccionar para escribir',66,y+42,892);
  }
  paintKeyboard(y, submitLabel) {
    const next = this.keyboardField === 'username' || this.keyboardField === 'password' && this.page === 'register';
    const done=submitLabel || {roomChat:'Enviar',rooms:'Unirse'}[this.page] ||
      (next?'Siguiente':this.page==='register'?'Crear cuenta':'Entrar');
    const keys=textKeyboard.layout({mode:this.keyboardMode,shift:this.shift,field:this.keyboardField,y,done});
    for (const key of keys) this.button(key.id,key.label,key.x,key.y,key.width,key.height,()=>this.keyboard(key.value),{
      size:key.label.length>3?22:28,accent:key.value==='done',selected:key.value==='shift'&&this.shift
    });
  }
  paintAddressKeyboard() {
    const workshop=this.studio.workshop;
    workshop?.syncContext();
    if(this.keyboardField!=='url')this.focusField('url');
    const pressed=[...this.presses.values()];
    if(this.pressedKey&&this.lastTime<this.pressedUntil)pressed.push(this.pressedKey);
    const keys=textKeyboard.paintAddress(this.drawing, {value:this.fields.url,cursor:this.fieldCursors.url,
      mode:this.keyboardMode,shift:this.shift,done:'Añadir',busy:this.busy,readOnly:!workshop?.editable,
      error:this.error||(!workshop?.editable?'La edición del taller no está disponible.':''),
      hovered:[...this.hovers.values()],pressed});
    this.regions=keys.map(button=>({...button,action:button.key==='close'
      ? ()=>this.navigate('workshop') : ()=>this.keyboard(button.value)}));
  }
  paintList() {
    const pages = Math.max(1, Math.ceil(this.items.length / PAGE_SIZE)); this.listPage = Math.min(this.listPage, pages - 1);
    if (this.loading) this.text('Cargando información…', 46, 220, 31, C.dim);
    else if (!this.items.length) this.text('No hay elementos disponibles.', 46, 220, 31, C.dim);
    this.items.slice(this.listPage * PAGE_SIZE, (this.listPage + 1) * PAGE_SIZE).forEach((item, index) => {
      const y = 165 + index * 96;
      this.button('item:' + item.key, item.label, 46, y, 932, 58, () => this.chooseItem(item), {size: 29,disabled:item.locked===true});
      this.text(short(item.detail, 78), 58, y + 83, 23, C.dim);
    });
    this.button('previous', '← Anterior', 46, 785, 260, 59, () => { this.listPage = Math.max(0, this.listPage - 1); this.dirty = true; }, {disabled: this.listPage === 0});
    this.text((this.listPage + 1) + ' / ' + pages + ' · ' + this.items.length + ' elementos', 352, 826, 26, C.dim);
    this.button('next', 'Siguiente →', 718, 785, 260, 59, () => { this.listPage = Math.min(pages - 1, this.listPage + 1); this.dirty = true; }, {disabled: this.listPage >= pages - 1});
    if (this.page === 'scenes' && !this.client.user) this.text('Inicia sesión para ver todos los ejemplos y tus proyectos.', 46, 880, 26, C.dim);
    if (this.page === 'users') this.text('La edición de cuotas se realiza en el modal de escritorio.', 46, 880, 25, C.dim);
  }
  paintHome() {
    const user = this.client.user; this.text(user ? 'Hola, ' + short(user.displayName, 35) : 'Explora como invitado o inicia sesión.', 46, 180, 32, C.dim);
    const actions = [['scenes', 'Escenarios', () => this.navigate('scenes')]];
    const photos = this.ctx.projectPanoramas;
    if(photos?.nav?.active){
      actions.push(['tourSettings','Paradas y ajustes 360°',()=>{this.close();photos.nav.xr.open('stops');}]);
    }
    if (photos?.stops && !this.ctx.drivingVehicle && !this.ctx.workshopToolActive) {
      actions.push(['tour360',photos.overlay?'Salir del recorrido':'Recorrido 360°',()=>{
        this.close();
        if (photos.overlay) photos.close();
        else photos.start();
      }]);
    }
    if(user && this.ctx.sceneCapture)actions.push(['capture',this.ctx.sceneCapture.record?'Detener grabación…':'Cámara',()=>this.navigate('capture')]);
    if(this.studio.workshop)actions.push(['workshop','Taller · pizarra, metro y construcción',()=>this.navigate('workshop')]);
    if(user)actions.push(['rooms','Sala grupal · voz y participantes',()=>this.navigate('rooms')]);
    if(this.editor.practiceController)actions.push(['practice','Misión activa y guía',()=>this.navigate('practice')]);
    const warehouse=this.editor.practiceController?.warehouse||this.editor.demoWarehouse;
    if(warehouse)actions.push(['warehouse',warehouse.opened?'Guardar WMS':'Tableta WMS',()=>{this.close();warehouse.toggle();}]);
    if (user) actions.push(['projects', 'Mis proyectos', () => this.navigate('projects')], ['classroom', 'Mis prácticas', () => this.navigate('classroom')], ['progress', 'Mi progreso', () => this.navigate('progress')]);
    else actions.push(['account', 'Iniciar sesión', () => this.navigate('account')]);
    actions.push(['settings', 'Sonido y controles', () => this.navigate('settings')], ['controls', 'Controles del visor', () => this.navigate('controls')]);
    if (user && user.permissions.manageUsers) actions.push(['users', 'Usuarios · resumen', () => this.navigate('users')]);
    if (user) actions.push(['logout', 'Cerrar sesión', () => this.run(async () => { await this.studio.logout(); if (this.active && this.opened) { this.navigate('home'); this.notice = 'Sesión cerrada.'; } })]);
    const titles={scenes:'Escenarios',workshop:'Taller',rooms:'Sala grupal',practice:'Misión activa',projects:'Mis proyectos',classroom:'Mis prácticas',progress:'Mi progreso',settings:'Ajustes',controls:'Controles RV',users:'Administración',logout:'Cerrar sesión',account:'Iniciar sesión'},details={capture:'Foto y vídeo del visor',tourSettings:'Puntos, audio y visor',tour360:'Fotos de este nivel',scenes:'Explora y aprende',workshop:'Pizarra, metro y módulos',rooms:'Voz y presentación',practice:'Continúa tu recorrido',projects:'Contenido de tu cuenta',classroom:'Actividades y evaluación',progress:'Resultados y avances',settings:'Sonido y preferencias',controls:'Mandos y manos',users:'Usuarios y recursos',logout:'Salir de tu cuenta',account:'Conecta tu espacio'};
    const spacing=Math.min(105,630/Math.ceil(actions.length/2));
    actions.forEach(([key,label,action],index)=>{const x=46+index%2*478,y=225+Math.floor(index/2)*spacing;this.button(key,'',x,y,454,Math.min(90,spacing-4),action,{accent:key==='account',danger:key==='logout'});this.regions[this.regions.length-1].label=titles[key]||label;const ink=key==='account'?C.dark:C.text;spatial.round(this.drawing,x+14,y+18,54,54,18,'rgba(255,255,255,.065)');spatial.icon(this.drawing,key==='capture'?'camera':key.startsWith('tour')?'scenes':key,x+41,y+45,29,ink);this.text(titles[key]||label,x+84,y+38,27,ink,'bold');this.text(details[key]||'',x+84,y+67,21,key==='account'?C.dark:C.dim);});
    this.text(this.ctx.drivingVehicle?'Y (izquierdo): menú · manos: Menú RV.':'X (izquierdo) / A (derecho): menú · manos: Menú RV.', 46, 902, 25, C.dim);
  }
  paintCapture() {
    const state=this.ctx.sceneCapture.getState();
    captureActions(this).forEach(([key,label,fn,disabled],i)=>{
      this.button(key,label,46+(i%2)*478,236+Math.floor(i/2)*120,454,94,fn,{size:27,disabled});
    });
    xrCaptureNotes.forEach((line,i)=>this.text(line,46,526+i*52,25,i<2?'#ffdf9b':C.dim));
    if(state.inRoom)this.text('Avisa a la sala. Mi voz respeta el silencio del micrófono.',46,745,25,C.dim);
    this.text(short(state.recordingReason||state.message,66),46,810,23,C.accent);
  }
  paintAccount() {
    const register = this.page === 'register';
    if (this.client.user) { this.page = 'home'; this.paintHome(); return; }
    if (this.editor.staticPublic) {
      this.text('Publicación pública sin servidor de cuentas.', 46, 215, 31, C.dim);
      this.text('Los proyectos privados requieren SMART-TWIN Simulator con servidor.', 46, 275, 26, C.dim);
      this.text('Usa el enlace HTTPS del servidor o túnel para iniciar sesión.', 46, 330, 25, C.dim);
      this.button('reconnect-account', this.busy ? 'Comprobando conexión…' : 'Reintentar conexión de cuentas', 46, 385, 932, 66, () => this.reconnectAccount(), {accent: true});
      this.button('public-scenes', 'Explorar escenarios públicos', 46, 480, 932, 66, () => this.navigate('scenes'));
      return;
    }
    this.field('username', 'Usuario', 190); this.field('password', 'Contraseña', 300); if (register) this.field('code', 'Código de registro · si lo recibiste', 410);
    const keyboardY = register ? 508 : 425;
    if (this.keyboardField) { this.text('Teclado · ' + (this.keyboardField === 'password' ? 'contraseña oculta' : this.keyboardField === 'code' ? 'código' : 'usuario'), 46, keyboardY - 18, 24, C.dim); this.paintKeyboard(keyboardY); }
    else { this.text('Selecciona un campo y apunta a las teclas con el mando.', 46, keyboardY + 16, 27, C.dim); this.text('Pulsa el gatillo para escribir. La contraseña siempre se oculta.', 46, keyboardY + 60, 25, C.dim); }
    const y = register ? 852 : 795;
    if(register){
      const selected=Math.max(0,PRESENTATIONS.findIndex(([value])=>value===this.avatarPresentation));
      this.button('register-avatar','Avatar · '+PRESENTATIONS[selected][1],46,y,345,64,()=>{this.avatarPresentation=PRESENTATIONS[(selected+1)%PRESENTATIONS.length][0];this.dirty=true;},{size:23});
    }
    this.button('authenticate', this.busy ? 'Conectando…' : register ? 'Crear cuenta' : 'Iniciar sesión', register?406:46, y, register?275:552, 64, () => this.authenticate(register), {accent: true});
    this.button('account-mode', register ? 'Ya tengo cuenta' : 'Crear cuenta', register?699:620, y, register?279:358, 64, () => { this.clearCredentials(); this.navigate(register ? 'account' : 'register'); }, {size: 26});
  }
  paintRooms(){
    if(this.studio.needsAvatarSetup&&this.studio.needsAvatarSetup()){this.text('Elige tu apariencia antes de entrar a la sala.',46,230,29,C.dim);this.button('avatar-setup','Configurar mi avatar',46,320,932,70,()=>this.navigate('avatar'),{accent:true});return;}
    if(!this.client.user){this.text('Inicia sesión con tu cuenta de esta instalación.',46,230,29,C.dim);this.button('room-login','Iniciar sesión',46,320,932,70,()=>this.navigate('account'),{accent:true});return;}
    const room=this.studio.room,media=this.studio.roomMedia;
    if(!room){
      this.text('Sala de trabajo · únete con tu código',46,185,27,C.dim);
      this.button('room-create','Crear sala con este escenario',46,225,932,68,()=>this.run(async()=>{this.studio.prepareRoomEntry(()=>this.studio.createSharedRoom());}),{accent:true});
      this.field('code','Código de invitación',345);
      if(this.keyboardField==='code')this.paintKeyboard(445);else{this.text('Escribe el código con el teclado del panel.',46,455,27,C.dim);this.button('room-join','Unirse a la sala',46,535,932,70,()=>this.run(async()=>{const code=this.fields.code.trim();this.studio.prepareRoomEntry(()=>this.studio.joinRoom(code,'participant'));this.fields.code='';}),{accent:true});this.button('room-recent','Mis sesiones recientes',46,650,932,68,()=>this.navigate('roomRecent'));}return;
    }
    this.text(short(room.name,54),46,185,31);this.text('Código: '+room.code,46,236,30,C.accent);
    const state=media&&media.status,connected=state==='connected';this.text(connected?'Tiempo real conectado':state==='unconfigured'?'Tiempo real pendiente de configurar':state==='connecting'?'Conectando…':'Tiempo real desconectado',46,284,25,C.dim);
    const voice=media.voiceState(),mine=this.client.user.id;
    this.button('room-microphone',media.microphoneLabel(),46,320,445,68,()=>this.run(()=>media.microphone()),{disabled:!connected,accent:connected&&!media.muted,size:25});
    this.button('room-hand',voice.requests.includes(mine)?'Bajar la mano':'Levantar la mano',514,320,464,68,()=>this.run(()=>media.hand()),{disabled:!room.voice,size:25});
    this.button('room-listen',media.listenLabel?media.listenLabel():media.deafened?'Escuchar sala':'Silenciar escucha',46,405,445,60,()=>this.run(()=>media.listen()),{disabled:!connected,size:25});
    if(room.hostId===mine)this.button('room-mute-all','Silenciar a los demás',514,405,464,60,()=>this.run(()=>media.voiceAction('mute-all')),{disabled:!connected,size:25});
    this.text(room.hostId===mine?'Toca un participante para silenciar su micrófono.':'Puedes encender y apagar tu micrófono cuando quieras.',46,497,24,C.dim);
    const people=room.participants.filter(p=>p.online),pages=Math.ceil(people.length/10);
    this.peoplePage=Math.min(this.peoplePage||0,Math.max(0,pages-1));
    if(pages>1)this.button('people-page','Página '+(this.peoplePage+1)+' / '+pages+' →',756,471,222,44,()=>{this.peoplePage=(this.peoplePage+1)%pages;this.dirty=true;},{size:21});
    people.slice(10*this.peoplePage,10*this.peoplePage+10).forEach((p,i)=>this.button('room-person-'+p.id,(voice.requests.includes(p.id)?'✋ ':'')+short(p.displayName,23)+(media.isMuted(p.id)?' · apagado':' · encendido'),46+(i%2)*468,520+Math.floor(i/2)*54,445,46,()=>this.run(()=>media.voiceAction('mute',p.id)),{disabled:room.hostId!==mine||p.id===mine||!connected||media.isMuted(p.id),accent:!media.isMuted(p.id),size:23}));
    if(connected&&media.screen)this.button('room-presentation','Presentación',46,792,445,54,()=>this.navigate('roomScreen'),{size:26});
    if(!connected&&state!=='unconfigured')this.button('room-reconnect','Reconectar',46,792,445,54,()=>this.run(()=>media.connect(room)),{size:26});
    this.button('room-manage',room.role==='host'?'Administrar sesión':'Detalles de sesión',514,792,464,54,()=>this.navigate('roomManage'),{size:26});
    const unread=this.studio.roomMedia?.unread;
    this.button('room-chat',unread?'Chat · Sin leer '+unread:'Chat de la sala',46,855,445,64,()=>this.navigate('roomChat'),{size:25});
    this.button('room-leave','Salir de la sala',514,855,464,64,()=>this.run(async()=>{await this.studio.exitRoom();this.navigate('rooms');}),{danger:true,size:25});
  }
  paintRoomTable(){
    const room=this.studio.room,desk=this.studio.ctx.lobbyMeeting,plan=room?.meeting;
    if(!plan||!desk){this.navigate('rooms');return;}
    const slot=plan.indices[this.client.user.id];
    this.text(plan.count+' de '+plan.limit+' en línea · '+(slot>=0?'Puesto '+(slot+1):desk.presenting?'En el atril':'De pie'),46,196,30,C.accent);
    const run=fn=>this.run(async()=>{await fn();this.dirty=true;});
    this.button('desk-sit',desk.seat?'Levantarme':'Sentarme',46,244,445,68,()=>run(()=>desk.seat?desk.leave():desk.sit()));
    this.button('desk-change','Cambiar sitio',514,244,464,68,()=>run(()=>desk.change()),{disabled:!desk.seat});
    this.button('desk-present',desk.presenting?'Dejar el atril':'Ir al atril',46,330,932,68,()=>run(()=>desk.present()),{disabled:room.role==='observer'||!!plan.presenter&&!desk.presenting});
    if(room.role==='host'){
      this.text('Distribución del grupo',46,458,27,C.dim);
      ['auto','meeting','workshop','classroom','auditorium'].forEach((mode,i)=>{
        this.button('desk-'+mode,['Automática','Reunión','Taller en U','Aula','Auditorio'][i],46+i%3*312,480+Math.floor(i/3)*74,298,62,()=>run(()=>desk.configure(mode,plan.limit)),{accent:plan.mode===mode,size:24});
      });
      this.text('Aforo · desde el puesto 51 se entra como observador',46,675,25,C.dim);
      plan.limits.forEach((n,i)=>this.button('desk-limit-'+n,String(n),46+i*229,696,213,64,()=>run(()=>desk.configure(plan.mode,n)),{disabled:n<plan.count,accent:n===plan.limit}));
    }
    this.button('desk-back','Volver a la sala',46,830,932,64,()=>this.navigate('rooms'));
  }
  paintRoomManage(){
    const room=this.studio.room;if(!room){this.page='rooms';this.paintRooms();return;}const host=room.hostId===this.client.user.id;
    this.text(short(room.name,52),46,190,31);this.text('Código: '+room.code+' · '+(host?'Creador':room.role==='observer'?'Observador':'Participante'),46,245,28,C.accent);
    this.button('room-avatar','Personalizar mi avatar',46,300,932,64,()=>this.navigate('avatar'));
    if(host){
      if(this.roomManagementConfirmation){const reset=this.roomManagementConfirmation==='reset';this.text(reset?'Se reiniciará la simulación para todos.':'Todos saldrán y el código dejará de funcionar.',46,420,28,C.error);
        this.button('room-confirm-cancel','Cancelar',46,500,445,68,()=>{this.roomManagementConfirmation=null;this.dirty=true;});this.button('room-confirm',reset?'Reiniciar':'Finalizar para todos',514,500,464,68,()=>this.run(async()=>{if(reset)await this.studio.connection.action({type:'simulation',action:'reset'});else{await this.client.closeRoom(room.id);await this.studio.leaveRoom(false);this.navigate('rooms');}this.roomManagementConfirmation=null;}),{danger:true});
      }else{
        this.button('room-pause',this.editor.simulationPaused?'Reanudar simulación':'Pausar simulación',46,400,932,64,()=>this.run(()=>this.studio.connection.action({type:'simulation',action:this.editor.simulationPaused?'resume':'pause'})));
        this.button('room-save','Guardar estado',46,484,932,64,()=>this.run(async()=>{await this.studio.publishRoom();this.notice='Estado guardado.';}));
        this.button('room-reset','Reiniciar simulación',46,568,932,64,()=>{this.roomManagementConfirmation='reset';this.dirty=true;},{danger:true});
        this.button('room-finish','Finalizar para todos',46,652,932,64,()=>{this.roomManagementConfirmation='close';this.dirty=true;},{danger:true});
      }
    }else this.text('El creador controla el reloj y administra la sesión.',46,420,28,C.dim);
    if(room.meeting&&this.studio.ctx.lobbyMeeting)this.button('room-table','Mesa de trabajo · '+room.meeting.count+' / '+room.meeting.limit,46,740,932,64,()=>this.navigate('roomTable'),{accent:true});
    this.button('room-manage-back','Volver a la sala',46,830,932,64,()=>this.navigate('rooms'));
  }
  paintRoomScreen(){
    const room=this.studio.room,media=this.studio.roomMedia;if(!room||!media.screen){this.navigate('rooms');return;}const state=media.screen.state(),mine=this.client.user.id,creator=room.hostId===mine,person=room.participants.find(p=>p.id===state.presenterId);
    this.text(state.presenterId?'Presenta: '+short(person&&person.displayName||'Participante',40):'No hay una pantalla compartida.',46,210,29,C.dim);
    this.text('La presentación se ve en el monitor del escenario.',46,270,26,C.dim);this.text('Para compartir una pestaña o ventana, utiliza un PC.',46,310,25,C.dim);
    this.button('screen-world','Ver monitor en el escenario',46,375,932,66,()=>this.close(),{accent:true,size:25});
    if(creator||state.presenterId===mine)this.button('screen-place','Colocar monitor móvil frente a mí',46,465,932,66,()=>this.run(async()=>{await media.screen.place();this.close();}),{size:25});
    const panelId=state.monitor?.panelId;
    if(this.studio.workshop?.canMovePresentationMonitor(panelId))this.button('screen-move','Mover monitor en la sala',46,555,932,66,()=>{this.close();this.studio.workshop.movePresentationMonitor(panelId);},{size:25});
    if(state.presenterId&&(creator||state.presenterId===mine))this.button('screen-stop','Detener presentación',46,645,932,66,()=>this.run(()=>media.screen.stopPresentation()),{danger:true,size:25});
    this.button('screen-back','Volver a la sala',46,855,932,64,()=>this.navigate('rooms'),{size:25});
  }
  paintRoomChat(){
    const media=this.studio.roomMedia;if(!this.studio.room){this.page='rooms';this.paintRooms();return;}
    media.unread=0;
    media.chat.slice(-3).forEach((row,i)=>{this.text(short(row.name,24),46,180+i*54,22,C.accent);this.text(short(row.text,70),46,206+i*54,23);});
    this.field('message','Mensaje para la sala',385);if(this.keyboardField==='message')this.paintKeyboard(475);
    else this.button('chat-keyboard','Escribir mensaje',46,500,932,64,()=>{this.keyboardField='message';this.dirty=true;});
    this.button('chat-back','Volver a la sala',46,855,932,64,()=>this.navigate('rooms'),{size:25});
  }
  paintAvatar(){
    const user=this.client.user;if(!user){this.page='account';this.paintAccount();return;}
    if(!this.avatarDraft||this.avatarDraft.userId!==user.id)this.avatarDraft={userId:user.id,base:user.avatar.configured?user.avatar.base:defaultHumanBase(user.avatar.presentation)||'',appearance:normalizeAppearance(user.avatar.appearance)};
    const draft=this.avatarDraft,appearance=draft.appearance,tab=this.avatarTab||0;
    this.text(['Modelo base','Piel, cabello y ojos','Ropa','Equipo de protección','Forma del rostro','Proporciones del cuerpo'][tab],46,200,27,C.dim);
    const cycle=(key,title,rows,y)=>{
      const [field,detail]=key.split('.'),current=detail?appearance[field][detail]:appearance[field];
      const index=Math.max(0,rows.findIndex(row=>row[0]===current));
      this.button('avatar-edit-'+key,title+' · '+rows[index][1],46,y,932,52,()=>{const next=rows[(index+1)%rows.length][0];if(detail)appearance[field][detail]=next;else appearance[field]=next;this.dirty=true;},{size:24});
    };
    if(tab===0){
      HUMAN_AVATARS.forEach((row,i)=>this.button('avatar-'+row.id,row.presentation+' · '+row.label,46,250+i*88,932,68,()=>{draft.base=row.id;this.dirty=true;},{accent:draft.base===row.id,size:25}));
      if(user.profileImage)this.button('avatar-photo-fit','Ajustar desde mi foto de perfil',46,607,932,56,()=>this.run(async()=>{
        const base=draft.base,before=draft.appearance,image=new Image();image.src=user.profileImage;await image.decode();
        const {fitPhoto}=await import(/* webpackChunkName: "avatar-photo-fit" */ '../../../packages/tools/collaboration/src/AvatarPhotoFit.js');
        if(this.client.user?.id!==user.id||this.avatarDraft!==draft)return;
        const fit=await fitPhoto(image,document.baseURI);
        if(this.client.user?.id!==user.id||this.avatarDraft!==draft||draft.base!==base)return;
        Object.assign(before,normalizeAppearance({...before,...fit,face:{...before.face,...fit.face}}));
        this.notice='Rostro ajustado. Revisa los cambios y guarda tu avatar.';this.dirty=true;
      }),{disabled:!draft.base,size:25});
    }
    if(tab===1){cycle('skinTone','Piel',[['original','Original'],['#f0cdb5','Claro'],['#c4916c','Medio'],['#aa7755','Moreno'],['#805439','Oscuro cálido'],['#543b2d','Oscuro profundo']],255);cycle('hairColor','Cabello',[['original','Original'],['#181514','Negro'],['#503522','Castaño'],['#c6a15d','Rubio'],['#9b492e','Cobrizo'],['#aaa8a0','Canoso']],335);cycle('hairStyle','Peinado',[['original','Original'],['compact','Compacto'],['volume','Con volumen']],415);cycle('eyeColor','Ojos',[['original','Original'],['#66452c','Marrón'],['#54775c','Verde'],['#507fa6','Azul'],['#929a9e','Gris']],495);}
    if(tab===2){
      const colors=[['original','Original'],['#263c56','Azul marino'],['#457f96','Azul'],['#2f6556','Verde'],['#b84c34','Terracota'],['#623f6b','Violeta'],['#3c3c40','Gris']];
      cycle('outfitStyle','Prenda',CLOTHING,250);cycle('topColor','Prenda superior',colors,330);cycle('bottomColor','Prenda inferior',colors,410);
      const preset=draft.preset??-1;
      this.button('avatar-preset',preset<0?'Conjunto por profesión':'Conjunto · '+PRESETS[preset][0],46,492,932,52,()=>{draft.preset=(preset+1)%PRESETS.length;draft.appearance=applyPreset(appearance,draft.preset);this.dirty=true;},{size:24});
    }
    if(tab===3)[['headwear','Cabeza'],['eyewear','Gafas'],['facewear','Mascarilla'],['gloves','Guantes'],['vest','Chaleco']].forEach(([key,title],i)=>cycle(key,title,EQUIPMENT[key],242+i*76));
    const scale=[[0,'Original'],[.5,'+50%'],[1,'+100%'],[-1,'−100%'],[-.5,'−50%']];
    if(tab===4)[['width','Ancho'],['jaw','Mandíbula'],['nose','Nariz'],['height','Altura'],['cheeks','Pómulos'],['chin','Mentón'],['ears','Orejas']].forEach(([key,title],i)=>cycle('face.'+key,title,scale,240+i*58));
    if(tab===5){cycle('body.build','Complexión',scale,250);cycle('body.shoulders','Hombros',scale,330);}
    this.button('avatar-prev','← '+(tab+1)+' / 6',46,680,445,54,()=>{this.avatarTab=(tab+5)%6;this.dirty=true;},{size:25});this.button('avatar-next','Siguiente →',514,680,464,54,()=>{this.avatarTab=(tab+1)%6;this.dirty=true;},{size:25});
    this.button('avatar-save',this.studio.avatarSession?'Guardar y entrar con avatar':'Guardar y continuar',46,755,932,70,()=>this.run(async()=>{await this.client.updateProfile({avatar:{...user.avatar,base:draft.base,appearance,representation:'avatar',configured:true}});await this.studio.avatarSaved();this.navigate('rooms');}),{disabled:!draft.base,accent:true});
  }
  paintSettings() {
    const audio = this.editor.industrialAudio, volume = audio ? audio.volume : .7;
    this.text('Sonido del dispositivo', 46, 190, 32); this.text('Volumen ' + Math.round(volume * 100) + '%', 46, 244, 28, C.dim);
    this.button('mute', audio && audio.muted ? 'Activar sonido' : 'Silenciar sonido', 46, 275, this.ctx.voicePanel ? 445 : 932, 66, () => this.run(async () => { if (audio) { audio.setMuted(!audio.muted); if (!audio.muted && audio.activate) await audio.activate(); } this.dirty = true; }));
    if (this.ctx.voicePanel) this.button('voice-assistant', 'Voz e instrucciones', 514, 275, 464, 66, () => {this.close(); this.ctx.voicePanel.open();}, {size: 25});
    this.button('volume-down', '− Volumen', 46, 365, 445, 66, () => { if (audio) audio.setVolume(Math.max(0, volume - .1)); this.dirty = true; });
    this.button('volume-up', '+ Volumen', 514, 365, 464, 66, () => { if (audio) audio.setVolume(Math.min(1, volume + .1)); this.dirty = true; });
    if(this.editor.projectModules)this.button('project-modules','Módulos y niveles',46,435,this.ctx.toggleJarvis3D?445:932,46,()=>this.navigate('modules'),{size:25});
    if(this.ctx.toggleJarvis3D)this.button('jarvis-3d','Alternar Jarvis 3D',514,435,464,46,()=>{this.close();this.ctx.toggleJarvis3D();},{size:25,disabled:!!this.ctx.drivingVehicle});
    this.text('Controles en realidad virtual', 46, 522, 28);
    if (audio?.hasAmbience) this.button('ambience', audio.ambienceMuted ? 'Activar ambiente' : 'Silenciar ambiente', 514, 489, 464, 46, () => {
      audio.toggleAmbience(); this.dirty = true;
    }, {size:25,disabled:audio.muted || !audio.volume});
    this.text('Stick izquierdo: caminar · Derecho: giro de 30°', 46, 565, 25, C.dim);
    this.button('movement', this.ctx.studioLocomotion === 'teleport' ? 'Movimiento: solo teletransporte' : 'Movimiento: stick izquierdo y teletransporte', 46, 585, 932, 64, () => this.setPreferences({locomotion: this.ctx.studioLocomotion === 'teleport' ? 'smooth' : 'teleport'}), {size: 25});
    this.button('hand', 'Mano preferida: ' + (this.ctx.handedness === 'left' ? 'izquierda' : 'derecha'), 46, 665, 932, 66, () => this.setPreferences({handedness: this.ctx.handedness === 'left' ? 'right' : 'left'}));
    this.button('recenter', 'Recentrar el menú frente a mí', 46, 765, 932, 66, () => this.placePanel());
    const graphics = this.ctx.graphics;
    if (graphics && graphics.getXRClarity && graphics.setXRClarity) this.button('xr-clarity', graphics.getXRClarity() === 'sharp' ? 'Nitidez: más detalle en los bordes' : 'Nitidez: priorizar rendimiento', 46, 845, 932, 64, () => {
      graphics.setXRClarity(graphics.getXRClarity() === 'sharp' ? 'balanced' : 'sharp'); this.dirty = true;
    }, {size: 25});
  }
  setPreferences(change) {
    return this.run(async () => {
      const preferences = Object.assign({handedness: this.ctx.handedness || 'right', locomotion: this.ctx.studioLocomotion || 'smooth'}, change);
      if (this.client.user) await this.client.updateProfile({preferences}); this.studio.applyPreferences(preferences); this.notice = 'Ajustes aplicados.';
    });
  }
  paintModules(){
    const manager=this.editor.projectModules,profile=manager&&manager.profile;
    if(!profile||!profile.modules.length){this.text('Este proyecto utiliza su experiencia principal.',46,220,29,C.dim);return;}
    const rows=profile.modules.filter(row=>row.viewerEnabled&&(profile.mode!=='specialized'||row.id===profile.selectedModuleId)),metadata=manager.availableModules();
    const all=profile.mode!=='specialized';this.text(all?'Selecciona los contenidos que deseas explorar.':'Proyecto especializado en un módulo.',46,185,27,C.dim);
    if(all)this.button('module-all','Todos los módulos disponibles',46,225,932,64,()=>this.run(async()=>{await manager.selectModule('');this.dirty=true;}));
    const pages=Math.max(1,Math.ceil(rows.length/6));this.listPage=Math.min(this.listPage,pages-1);
    rows.slice(this.listPage*6,this.listPage*6+6).forEach((row,index)=>{const meta=metadata.find(item=>item.id===row.id),label=(manager.activeModuleId===row.id?'● ':'')+(meta&&meta.title||row.id);this.button('module:'+row.id,label,46,320+index*83,932,64,()=>this.run(async()=>{await manager.selectModule(row.id);this.dirty=true;}),{accent:manager.activeModuleId===row.id,size:28});});
    if(pages>1){this.button('module-prev','Anterior',46,835,445,58,()=>{this.listPage=Math.max(0,this.listPage-1);this.dirty=true;});this.button('module-next','Siguiente',514,835,464,58,()=>{this.listPage=Math.min(pages-1,this.listPage+1);this.dirty=true;});}
    if(!rows.length)this.text('No hay módulos habilitados para esta vista.',46,350,28,C.dim);
  }
  paintControls() {
    const lines = this.ctx.drivingVehicle ? [
      'Y (izquierdo): abrir o cerrar el menú de la cabina.',
      'B (derecho): bajar del vehículo cuando esté detenido.',
      'Stick izquierdo: avanzar, retroceder y dirigir.',
      'Stick derecho: elevar, bajar e inclinar la carga.',
      'Grip lateral: mantener para agarrar volante o palanca.',
      'Gira el volante; mueve la palanca y suelta para parar.',
      'Gatillo de mano libre: pulsar el botón bajo el punto.',
      'A (derecho): tomar o depositar la carga si es válido.',
      'X (izquierdo): alternar el freno de estacionamiento.',
      'El menú suelta los mandos; vuelve a neutral al cerrar.',
      'Con manos: Menú RV junto a la muñeca o frente a ti.',
      'Salir de RV: botón superior. Meta pertenece al visor.'
    ] : [
      'X (izquierdo) / A (derecho): abrir o cerrar el menú.',
      'Salir de RV: botón rojo en la parte superior del menú.',
      'Stick izquierdo: caminar según la dirección de la mirada.',
      'Stick derecho lateral: girar 30°; vuelve a centrarlo.',
      this.ctx.xrTeleportArc===true?'Stick derecho hacia arriba: apuntar; soltar: teleportar.':'Suelo: mantener gatillo o pinza; soltar: teleportar.',
      'Gatillo: pulsar el botón bajo el punto del rayo.',
      'Botones físicos: acerca el mando al frente y retíralo.',
      'Grip lateral: agarrar y soltar productos compatibles.',
      'Marca verde: destino libre. Rojo: destino bloqueado.',
      'El menú pausa las interacciones y el desplazamiento.',
      'Con manos: toca o haz pinza. Menú RV junto a la muñeca.',
      'El botón del sistema Meta pertenece al visor.'
    ];
    lines.forEach((line, index) => this.text(line, 46, 183 + index * 51, index === 0 ? 26 : 24, index === 0 ? C.accent : C.text));
    this.button('recenter', 'Recentrar este menú', 46, 795, 932, 65, () => this.placePanel());
  }
  paint() {
    if (!this.drawing || !this.opened) return; this.regions = [];
    const compact=this.page==='workshopWeb', height=compact?textKeyboard.addressPanel.height:HEIGHT;
    if (this.canvas.height!==height) {
      this.canvas.height=height;
      const scale=compact?textKeyboard.addressPanel.worldWidth/MENU_WIDTH:1;
      this.panel.scale.set(scale,scale*height/HEIGHT,1);
      this.panel.material.depthTest=compact;
      this.placePanel();
    }
    if (compact) {
      this.paintAddressKeyboard();
      this.texture.needsUpdate=true;
      this.dirty=false;
      return;
    }
    const d = this.drawing; spatial.panel(d,WIDTH,HEIGHT);
    const names = {capture:'Cámara',workshop:'Taller RV',workshopItems:'Módulos y objetos',workshopMove:'Colocar elemento',home: 'SMART-TWIN Simulator',avatar:'Mi avatar',roomTable:'Mesa de trabajo',roomManage:'Administrar sesión',roomRecent:'Mis sesiones recientes',rooms:'Sala grupal',roomChat:'Chat de la sala',roomScreen:'Monitor de presentación', account: 'Iniciar sesión', register: 'Crear cuenta', scenes: 'Rutas de prácticas', practiceRoute:'Prácticas de la ruta', practiceSetup:'Configurar ensayo',practice:'Misión activa',practiceGuide:'Guía y planos', projects: 'Mis proyectos', projectScenes: 'Escenarios del proyecto', settings: 'Ajustes del visor', controls: 'Controles VR', users: 'Usuarios · resumen', classroom: 'Mis prácticas', progress: 'Mi progreso'};
    this.text(short(names[this.page] || 'SMART-TWIN Simulator',27),46,67,this.page==='home'?31:32,C.text,'bold');this.text(this.busy?'Procesando…':'SMART-TWIN · Tu espacio inmersivo',46,106,22,C.dim);
    this.button('exit-vr',this.exiting?'Saliendo…':'Salir de RV',600,34,168,64,()=>this.exitVR(),{size:23,danger:true,disabled:this.exiting});
    this.button('close','×',904,30,74,72,()=>this.close(),{size:38});
    if(this.page!=='home')this.button('home','Inicio',780,34,112,64,()=>this.navigate('home'),{size:23});
    if (this.page === 'home') this.paintHome(); else if(this.page==='capture')this.paintCapture();else if(this.page==='roomTable')this.paintRoomTable();else if(this.page==='roomManage')this.paintRoomManage();else if(this.page==='roomChat')this.paintRoomChat();else if(this.page==='roomScreen')this.paintRoomScreen();else if(this.page==='avatar')this.paintAvatar();else if(this.page==='rooms')this.paintRooms();else if (this.page === 'account' || this.page === 'register') this.paintAccount(); else if (this.page === 'settings') this.paintSettings(); else if (this.page === 'modules') this.paintModules(); else if (this.page === 'controls') this.paintControls(); else if(this.workshopPages.paint()){}else if(this.practicePages.paint()){} else this.paintList();
    if (this.error || this.notice) { d.fillStyle = '#10212d'; d.fillRect(32, 918, WIDTH - 64, 38); this.text(short(this.error || this.notice, 90), 46, 945, 23, this.error ? C.error : C.accent); }
    this.texture.needsUpdate = true; this.dirty = false;
  }
  tick(delta = 0) {
    this.handLauncher.update();
    if (this.disposed || !this.active || !this.ctx.vrMode) return;
    const vehicle = this.ctx.drivingVehicle || null;
    if (this.menuVehicle !== vehicle) {this.menuVehicle = vehicle; this.padButtons = new WeakMap();}
    const session = this.ctx.renderer && this.ctx.renderer.xr && this.ctx.renderer.xr.getSession && this.ctx.renderer.xr.getSession();
    if (session && session.visibilityState && session.visibilityState !== 'visible') { if (this.opened) this.close(); this.padButtons = new WeakMap(); return; }
    if (this.opened) this.installState();
    this.lastTime += Math.max(0, Number.isFinite(delta) ? delta : 0);
    const sources = this.ctx.raycontrol && this.ctx.raycontrol.controllers || [];
    let toggle = false;
    sources.forEach(data => {
      const source = data.inputSource, pad = source && source.gamepad;
      if (!source || data.desktop || !['left', 'right'].includes(source.handedness) || !pad || pad.mapping !== 'xr-standard' || !pad.buttons) return;
      if (data.controller && data.controller.visible === false) {this.padButtons.delete(source); return;}
      // X/A remain available while walking. In a cab they control brake/cargo;
      // reserve left Y for the menu and right B for leaving the vehicle.
      const mounted = !!this.ctx.drivingVehicle, index = mounted ? 5 : 4;
      if (mounted && source.handedness !== 'left' || !pad.buttons[index]) return;
      const binding = (mounted ? 'cab:' : 'walk:') + index;
      const pressed = Boolean(pad.buttons[index].pressed || pad.buttons[index].value > .6), previous = this.padButtons.get(source);
      // A held xylophone stick may suspend this hand's target ray. Its physical
      // face button still opens the menu; the opening hook releases that grip.
      this.padButtons.set(source, {binding, pressed});
      if (previous && previous.binding === binding && previous.pressed === false && pressed) toggle = true;
    });
    if (toggle) this.opened ? this.close() : this.open('home');
    if (this.pressedKey && this.lastTime >= this.pressedUntil && !this.presses.size) { this.pressedKey = ''; this.dirty = true; }
    if(this.opened&&['practice','practiceGuide'].includes(this.page)&&this.lastTime-(this.practicePaintTime||0)>.35){this.practicePaintTime=this.lastTime;this.dirty=true;}
    if (this.opened && this.dirty) this.paint();
  }
  releaseResources() {
    const ray = this.ctx.raycontrol;
    if (ray && this.state && ray.states[this.stateName] === this.state) { ray.deactivateState(this.stateName); delete ray.states[this.stateName]; }
    if (this.surface) { const value = this.surface; value.mesh.geometry.dispose(); value.mesh.material.dispose(); value.texture.dispose(); value.canvas.width = value.canvas.height = 1; }
    if (this.group && this.group.parent) this.group.parent.remove(this.group);
    this.group = this.panel = this.surface = this.canvas = this.drawing = this.texture = this.state = null;
  }
  dispose() {
    if (this.disposed) return;this.handLauncher.dispose(); if(this.practicePages)this.practicePages.dispose();this.close(); this.active = false; this.releaseResources(); this.padButtons = new WeakMap();
    if (this.ctx.raycontrol && this.ctx.raycontrol.removeEventListener) this.ctx.raycontrol.removeEventListener('controllerDisconnected', this.controllerDisconnected); this.disposed = true;
  }
}
