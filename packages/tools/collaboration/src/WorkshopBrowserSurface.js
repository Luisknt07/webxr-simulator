import * as THREE from 'three';
import {monitorClock} from './MonitorClock.js';
import schema from '../shared/workshop.cjs';
import occlusion from '../../../render-three/src/PanelOcclusion.cjs';
import WorkshopVideoPlayback from './WorkshopVideoPlayback.js';

const width = 1024, height = 576;
const embedded = new Set(['website', 'youtube', 'video']);
const panelEvents = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown', 'keyup'];

function visibleHierarchy(object) {
  for (let part = object; part; part = part.parent) if (!part.visible) return false;
  return true;
}

// Map the CSS rectangle into the face's local plane, then to clip space. The
// viewport uses the same homogeneous division as the WebGL camera.
export function monitorTransform(clip, bounds, viewport, point = new THREE.Vector4()) {
  const {min, max} = bounds, scaleX = (max.x - min.x) / width, scaleY = (min.y - max.y) / height;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) {
    point.set(x, y, 0, 1).applyMatrix4(clip);
    if (point.w <= 0 || point.z < -point.w || point.z > point.w) return null;
    const screenX = (point.x / point.w + 1) * viewport.width / 2;
    const screenY = (1 - point.y / point.w) * viewport.height / 2;
    left = Math.min(left, screenX); right = Math.max(right, screenX);
    top = Math.min(top, screenY); bottom = Math.max(bottom, screenY);
  }
  if (right <= 0 || bottom <= 0 || left >= viewport.width || top >= viewport.height) return null;

  const e = clip.elements, origin = point.set(min.x, max.y, 0, 1).applyMatrix4(clip);
  const halfWidth = viewport.width / (2 * origin.w), halfHeight = viewport.height / (2 * origin.w);
  const values = [
    scaleX * (e[0] + e[3]) * halfWidth, scaleX * (e[3] - e[1]) * halfHeight, 0, scaleX * e[3] / origin.w,
    scaleY * (e[4] + e[7]) * halfWidth, scaleY * (e[7] - e[5]) * halfHeight, 0, scaleY * e[7] / origin.w,
    0, 0, 1, 0,
    (origin.x + origin.w) * halfWidth, (origin.w - origin.y) * halfHeight, 0, 1
  ];
  return values.every(Number.isFinite) ? 'matrix3d(' + values.join(',') + ')' : null;
}

export default class WorkshopBrowserSurface {
  constructor(studio, dom = document) {
    this.studio = studio;
    this.dom = dom;
    this.screens = new Map();
    this.viewProjection = new THREE.Matrix4();
    this.clip = new THREE.Matrix4();
    this.point = new THREE.Vector4();
    this.eye = new THREE.Vector3();
    this.center = new THREE.Vector3();
    this.toEye = new THREE.Vector3();
    this.horizontal = new THREE.Vector3();
    this.vertical = new THREE.Vector3();
  }

  element(tag, parent, className, text) {
    const element = this.dom.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    if (parent) parent.appendChild(element);
    return element;
  }

  activate(item, hit) {
    const screen = this.screens.get(item?.id);
    if (hit?.uv && screen && (screen.root.inert ||
      !occlusion.contains(screen.regions, hit.uv.x * width, (1 - hit.uv.y) * height))) return;
    const locked = this.studio.ctx.desktopLook?.isLocked;
    if (locked && screen?.playback && !screen.root.inert) {
      return Promise.resolve(screen.playback.activate()).catch(error => this.studio.message(error.message));
    }
    this.activeScreen = locked && screen && !screen.root.inert ? screen : null;
    this.studio.close();
    this.studio.editor.hooks.unlock();
    this.studio.editor.hooks.clearKeyboard();
  }

  createScreen(item, parent, preview = false, openPlayer) {
    const root = this.element('section', parent, 'studio-station-browser');
    root.setAttribute('aria-label', item.label || 'Contenido del monitor');
    root.dataset.monitorId = item.id;
    for (const type of panelEvents) root.addEventListener(type, event => event.stopPropagation());
    root.addEventListener('focusin', () => this.studio.editor.hooks.clearKeyboard());
    const content = this.element('div', root, 'studio-station-browser-content');
    const screen = {root, url: item.url, type: item.type};
    if (!preview) root.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (this.activeScreen === screen) this.activeScreen = null;
      this.dom.activeElement?.blur();
    });
    if (item.type === 'home' || item.type === 'presentation') {
      const colors = schema.surfaces.welcomeStyle(item);
      const home = this.element('div', content, 'studio-station-browser-home');
      home.style.setProperty('--monitor-background', colors.backgroundColor);
      home.style.setProperty('--monitor-accent', colors.accentColor);
      home.style.setProperty('--monitor-text', colors.foreground);
      this.element('h1', home, '', item.type === 'home' ? colors.heading : 'Pantalla compartida');
      const description = item.type === 'home' ? colors.description : 'Muestra la presentación activa de la sala grupal.';
      if (description) this.element('p', home, '', description);
    } else if (item.type === 'video') {
      const video = screen.video = this.element('video', content);
      video.controls = true;
      video.playsInline = true;
      video.preload = 'metadata';
      video.setAttribute('aria-label', item.label || 'Video del monitor');
      video.addEventListener('error', () => this.element('p', content, 'studio-monitor-message', 'No se pudo cargar el video.'), {once: true});
      video.src = item.asset ? new URL(item.asset, this.dom.baseURI).href : item.url;
      if (!preview) {
        screen.playback = new WorkshopVideoPlayback(this.studio.workshop, item, video, true);
        const audio = screen.audio = this.element('button', content, 'studio-monitor-audio', 'Activar sonido');
        audio.type = 'button'; audio.hidden = true;
        audio.addEventListener('click', () => screen.playback.audible().catch(error => this.studio.message(error.message)));
      }
    } else if (openPlayer && item.type === 'youtube') {
      const cover = this.element('div', content, 'studio-monitor-youtube-cover');
      const params = new URL(item.url).searchParams;
      const videoId = params.get('v') || /^RD([\w-]{11})$/.exec(params.get('list'))?.[1];
      if (videoId) {
        const thumbnail = this.element('img', cover);
        thumbnail.alt = '';
        thumbnail.referrerPolicy = 'no-referrer';
        thumbnail.addEventListener('error', () => thumbnail.remove(), {once: true});
        thumbnail.src = 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg';
      }
      const open = screen.openPlayer = this.element('button', cover, '', 'Abrir reproductor');
      open.type = 'button';
      open.addEventListener('click', openPlayer);
    } else if (new URL(item.url).origin === new URL(this.dom.baseURI).origin) {
      const message = this.element('div', content, 'studio-monitor-message');
      this.externalLink(message, item.url, 'Abrir página en otra pestaña');
    } else {
      const frame = screen.frame = this.element('iframe');
      frame.title = item.label || 'Página web del monitor';
      const sandbox = 'allow-scripts allow-forms allow-presentation';
      const youtube = item.type === 'youtube';
      // YouTube's own player needs its provider origin, even in an editor preview.
      frame.setAttribute('sandbox', preview && !youtube ? sandbox : sandbox + ' allow-same-origin');
      frame.allow = 'fullscreen; picture-in-picture; encrypted-media';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      if (preview) {
        const loading = this.element('p', content, 'studio-monitor-loading', 'Cargando la vista previa…');
        loading.setAttribute('role', 'status');
        frame.addEventListener('load', () => { clearTimeout(screen.loadingTimer); loading.remove(); }, {once:true});
        frame.addEventListener('error', () => {
          clearTimeout(screen.loadingTimer);
          loading.textContent = 'La vista integrada no se pudo cargar. ';
          this.externalLink(loading, item.url, youtube ? 'Ver en YouTube' : 'Abrir el sitio');
        }, {once:true});
        screen.loadingTimer = setTimeout(() => {
          loading.textContent = 'La carga está tardando. ';
          this.externalLink(loading, item.url, youtube ? 'Ver en YouTube' : 'Abrir el sitio');
        }, 10000);
      }
      if (youtube && !preview) screen.clock=monitorClock(frame,item.embed,this.dom.defaultView);
      frame.src = screen.clock?.src || item.embed;
      content.appendChild(frame);
    }
    return screen;
  }

  externalLink(parent, url, text) {
    const link = this.element('a', parent, '', text);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  openPreview(item) {
    this.closePreview();
    this.closeAddress();
    const {editor} = this.studio, focus = this.dom.activeElement;
    editor.hooks.unlock(); editor.hooks.clearKeyboard();
    const dialog = this.element('dialog', this.dom.body, 'studio-monitor-preview');
    dialog.setAttribute('aria-label', 'Vista previa del monitor');
    const header = this.element('header', dialog);
    this.element('h2', header, '', item.label || 'Vista previa del monitor');
    const link = item.asset ? new URL(item.asset, this.dom.baseURI).href : item.url.startsWith('https:') ? item.url : null;
    const youtube = item.type === 'youtube';
    if (link) this.externalLink(header, link, youtube ? 'Ver en YouTube' : 'Abrir en otra pestaña');
    const back = youtube ? this.element('button', header, '', 'Volver a la miniatura') : null;
    if (back) { back.type = 'button'; back.hidden = true; }
    const close = this.element('button', header, '', 'Cerrar'); close.type = 'button';
    close.addEventListener('click', () => this.closePreview());
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.closePreview(); });
    for (const type of panelEvents) dialog.addEventListener(type, event => event.stopPropagation());
    const source = schema.monitorSource(item), details = this.element('div', dialog, 'studio-monitor-source');
    this.element('strong', details, '', source.label);
    if (source.location) this.element('span', details, '', source.location);
    dialog.showModal();
    const player = this.element('div', dialog);
    const preview = this.preview = {dialog, focus, generation: editor.projectGeneration, roomId: editor.roomId};
    if (youtube) {
      const showCover = () => {
        if (preview.screen) this.remove(preview.screen);
        back.hidden = true;
        preview.screen = this.createScreen(item, player, true, () => {
          this.remove(preview.screen);
          preview.screen = this.createScreen(item, player, true);
          back.hidden = false;
          back.focus();
        });
        preview.screen.openPlayer.focus();
      };
      showCover();
      back.addEventListener('click', showCover);
    } else preview.screen = this.createScreen(item, player, true);
    if (youtube || item.type === 'website') {
      this.element('p', dialog, 'studio-monitor-preview-hint', youtube
        ? 'Si el video tiene restringida la reproducción integrada, usa Ver en YouTube.'
        : 'Si el sitio restringe la vista integrada, ábrelo en otra pestaña.');
    }
    if (!youtube) close.focus();
  }

  closePreview() {
    if (!this.preview) return;
    const {dialog, screen, focus} = this.preview;
    this.preview = null;
    this.remove(screen);
    dialog.remove();
    if (focus?.isConnected) focus.focus({preventScroll: true});
  }

  openAddress(item) {
    this.closePreview();
    if (this.addressEditor?.id === item.id) { this.addressEditor.input.focus(); return; }
    this.closeAddress();
    const {ctx, editor, workshop} = this.studio;
    const rect = ctx.renderer?.domElement?.getBoundingClientRect();
    if (!rect?.width || !rect.height || !workshop.canSetAddress(item)) return;
    this.activate();
    this.ensureLayer(rect);
    const root = this.element('section', this.layer, 'studio-station-browser studio-monitor-address');
    root.inert = true;
    root.dataset.monitorId = item.id;
    root.setAttribute('aria-label', 'Dirección del monitor');
    const header = this.element('header', root);
    this.element('h2', header, '', 'Dirección del monitor');
    const close = this.element('button', header, '', 'Volver al contenido');
    close.type = 'button';
    close.addEventListener('click', () => this.closeAddress());
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); this.closeAddress(); }
    });
    root.addEventListener('focusin', () => editor.hooks.clearKeyboard());
    for (const type of panelEvents) root.addEventListener(type, event => event.stopPropagation());
    const form = this.element('form', root);
    form.noValidate = true;
    const input = this.element('input', form);
    input.type = 'text';
    input.setAttribute('aria-label', 'Dirección HTTPS');
    input.inputMode = 'url';
    input.enterKeyHint = 'go';
    input.autocomplete = 'off';
    input.autocapitalize = 'none';
    input.spellcheck = false;
    input.maxLength = 2048;
    input.placeholder = 'Escribe o pega una dirección HTTPS';
    input.value = item.url.startsWith('https:') ? item.url : '';
    const actions = this.element('div', form, 'studio-monitor-address-actions');
    const open = this.element('button', actions, 'studio-monitor-primary', 'Abrir');
    open.type = 'submit';
    const home = this.element('button', actions, '', 'Inicio del monitor');
    home.type = 'button';
    const status = this.element('p', root, 'studio-monitor-address-error');
    status.setAttribute('role', 'alert');
    const entry = this.addressEditor = {id:item.id, root, input, generation:editor.projectGeneration, roomId:editor.roomId};
    const updateAction = () => {
      open.disabled = Boolean(entry.pending) || !input.value.trim();
    };
    input.addEventListener('input', updateAction);
    updateAction();

    const apply = async (restore = false) => {
      if (entry.pending) return;
      entry.pending = true;
      input.readOnly = home.disabled = true;
      updateAction();
      status.textContent = '';
      try {
        await workshop.setAddress(item.id, input.value, restore);
        if (this.addressEditor === entry) this.closeAddress();
      } catch (error) {
        if (this.addressEditor === entry) status.textContent = error.message;
      } finally {
        entry.pending = false;
        input.readOnly = home.disabled = false;
        updateAction();
      }
    };
    home.addEventListener('click', () => apply(true));
    form.addEventListener('submit', event => { event.preventDefault(); apply(); });
    this.tick();
    if (!root.inert) { input.focus({preventScroll:true}); input.select(); }
  }

  closeAddress() {
    if (!this.addressEditor) return;
    const {root} = this.addressEditor;
    this.addressEditor = null;
    root.remove();
    this.studio.editor.hooks.clearKeyboard();
  }

  ensureLayer(rect) {
    if (!this.layer) {
      this.layer = this.element('div', this.dom.body, 'studio-station-browser-layer');
      const walk = this.walk = this.element('button', this.dom.body, 'studio-monitor-walk', 'Volver al recorrido');
      walk.type = 'button'; walk.hidden = true;
      for (const type of panelEvents) walk.addEventListener(type, event => event.stopPropagation());
      walk.addEventListener('click', () => {
        this.activeScreen = null;
        this.dom.activeElement?.blur();
        this.studio.editor.hooks.clearKeyboard();
        this.studio.ctx.desktopLook?.lock?.();
        this.updatePointerMode();
      });
    }
    const {left, top, width, height} = rect;
    const viewport = [left, top, width, height].join(',');
    if (this.viewport !== viewport) {
      this.viewport = viewport;
      Object.assign(this.layer.style, {left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px'});
    }
  }

  updatePointerMode() {
    if (!this.layer) return;
    const locked = Boolean(this.studio.ctx.desktopLook?.isLocked), focus = this.dom.activeElement;
    if (locked || this.activeScreen?.root.inert) this.activeScreen = null;
    const editingAddress = this.addressEditor && !this.addressEditor.root.inert;
    const usingMonitor = !locked && Boolean(this.activeScreen || Array.from(this.screens.values())
      .some(screen => !screen.root.inert && (screen.root.contains(focus) || focus === this.walk)));
    this.layer.toggleAttribute('data-look-locked', locked);
    this.layer.toggleAttribute('data-monitor-controls', usingMonitor || Boolean(editingAddress));
    this.walk.hidden = !usingMonitor || Boolean(editingAddress);
  }

  show(screen, projection) {
    const {root} = screen;
    const {transform, regions} = projection || {};
    const hidden = !transform || regions?.length === 0;
    if (root.inert !== hidden) {
      if (hidden && root.contains(this.dom.activeElement)) this.dom.activeElement.blur();
      root.inert = hidden;
    }
    if (transform && screen.transform !== transform) {
      screen.transform = transform;
      root.style.transform = transform;
    }
    if (screen.regions !== regions || screen.clipPath === undefined) {
      screen.regions = regions;
      const clipPath = occlusion.clipPath(regions);
      if (screen.clipPath !== clipPath) {
        screen.clipPath = clipPath;
        root.style.clipPath = clipPath;
      }
    }
  }

  syncVideo(screen, item, now) {
    if (!screen.playback) return;
    screen.playback.sync(item, now);
    screen.audio.hidden = !item.playback?.playing || !(screen.playback.needsGesture ||
      (screen.playback.mutedBySync && screen.video.muted));
  }

  project(entry, screen, rect, now, panels) {
    const panel = entry.node.userData.browserPanel;
    panel.updateWorldMatrix(true, false);
    this.center.setFromMatrixPosition(panel.matrixWorld);
    this.toEye.copy(this.eye).sub(this.center);
    this.horizontal.setFromMatrixColumn(panel.matrixWorld, 0);
    this.vertical.setFromMatrixColumn(panel.matrixWorld, 1);
    if (this.horizontal.cross(this.vertical).dot(this.toEye) <= 0) return null;
    if (!panel.geometry.boundingBox) panel.geometry.computeBoundingBox();
    const transform = monitorTransform(this.clip.multiplyMatrices(this.viewProjection, panel.matrixWorld),
      panel.geometry.boundingBox, rect, this.point);
    if (!transform) return null;
    if (now - (screen.lastOcclusion ?? -Infinity) >= 120) {
      screen.lastOcclusion = now;
      screen.occluded = this.studio.ctx.collisionWorld?.rayBlocked?.(this.eye, this.center);
    }
    if (screen.occluded) return null;
    const zIndex = String(2 * Math.round(1e6 / (1 + this.toEye.lengthSq())) + Number(screen === this.addressEditor));
    if (screen.root.style.zIndex !== zIndex) screen.root.style.zIndex = zIndex;
    const regions = occlusion.visibleRegions(panel, panel.geometry.boundingBox, this.clip, this.eye, panels(), width, height);
    return {transform, regions};
  }

  pauseMonitor() {
    for (const screen of this.screens.values()) if (screen.clock?.state===1) screen.clock.command('pauseVideo');
  }

  // Use the exact viewport of the WebGL pass, including partial occlusion.
  replayPanel() {
    if (!this.layer) return null;
    const screen = [...this.screens.values()].find(row => row.clock && !row.root.inert && row.transform && row.regions?.length !== 0);
    if (!screen) return null;
    const {width:w,height:h}=this.layer.getBoundingClientRect();
    if (!w || !h) return null;
    const {clock,transform,clipPath}=screen;
    return {id:clock.id,seconds:clock.time(),state:clock.state,rate:clock.rate,transform,clipPath,w,h};
  }

  // Composite only the visible polygons of in-world screens from a verified
  // tab stream. Reuse the same perspective and occlusion as the CSS panels.
  drawMonitors(context, video, frame) {
    if (!this.layer || !video.videoWidth || !video.videoHeight) return;
    const win = this.dom.defaultView;
    const rect = this.layer.getBoundingClientRect();
    if (!rect.width || !rect.height || !win.innerWidth || !win.innerHeight) return;
    for (const screen of this.screens.values()) {
      if (screen.root.inert || !screen.transform || screen.regions?.length === 0) continue;
      const matrix = new win.DOMMatrixReadOnly(screen.transform);
      const regions = screen.regions || [[{x:0,y:0},{x:width,y:0},{x:width,y:height},{x:0,y:height}]];
      context.save();
      try {
        context.beginPath();
        context.rect(frame.x, frame.y, frame.width, frame.height);
        context.clip();
        context.translate(frame.x, frame.y);
        context.scale(frame.width / rect.width, frame.height / rect.height);
        context.beginPath();
        for (const polygon of regions) {
          polygon.forEach((point, index) => {
            const p = matrix.transformPoint(point);
            if (index) context.lineTo(p.x / p.w, p.y / p.w);
            else context.moveTo(p.x / p.w, p.y / p.w);
          });
          context.closePath();
        }
        context.clip();
        context.drawImage(video, -rect.left, -rect.top, win.innerWidth, win.innerHeight);
      } finally { context.restore(); }
    }
  }

  // Called with the camera that rendered this frame, after locomotion and scene updates.
  tick() {
    const {ctx, editor, workshop} = this.studio, camera = ctx.camera, canvas = ctx.renderer?.domElement;
    if (this.preview && (!editor.active || editor.loadingProject || editor.projectGeneration !== this.preview.generation ||
      editor.roomId !== this.preview.roomId)) this.closePreview();
    if (this.addressEditor && (ctx.vrMode || editor.active || editor.loadingProject || ctx.roomTransition ||
      editor.projectGeneration !== this.addressEditor.generation || editor.roomId !== this.addressEditor.roomId)) this.closeAddress();
    if (ctx.vrMode || editor.active || !canvas || !camera || !workshop.view) {
      this.closeAddress();
      this.clearScreens();
      return;
    }

    const {nodes, videos} = workshop.view, now = performance.now();
    const addressPanel = nodes.get(this.addressEditor?.id);
    if (this.addressEditor && (!addressPanel || !workshop.canSetAddress(addressPanel.item) ||
      addressPanel.bar && addressPanel.bar.mode !== 'open')) this.closeAddress();
    const projected = new Map();
    for (const [id, entry] of nodes) {
      const web=entry.deck?.webEntry();
      if(web && visibleHierarchy(entry.node))projected.set(web.item.id,web);
      if (entry.item.kind === 'browser' && embedded.has(entry.item.type) && entry.bar?.mode !== 'closed' &&
        !videos.has(id) && !entry.node.userData.browserPresentationActive && visibleHierarchy(entry.node)) projected.set(id, entry);
    }
    for (const [id, screen] of this.screens) {
      const entry = projected.get(id);
      if (!entry || entry.item.url !== screen.url || entry.item.type !== screen.type) {
        this.remove(screen);
        this.screens.delete(id);
      } else this.syncVideo(screen, entry.item, now);
    }
    if (!projected.size && !this.addressEditor) {
      if (this.layer) this.clearScreens();
      return;
    }
    const blocked = ctx.roomTransition || editor.loadingProject || ctx.drivingVehicle || ctx.studioMenuOpen || ctx.publicDialogOpen;
    const rect = blocked ? null : canvas.getBoundingClientRect();
    if (!rect?.width || !rect.height) {
      for (const screen of this.screens.values()) this.show(screen, null);
      if (this.addressEditor) this.show(this.addressEditor, null);
      this.updatePointerMode();
      return;
    }

    camera.updateWorldMatrix(true, false);
    this.eye.setFromMatrixPosition(camera.matrixWorld);
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.getInverse(camera.matrixWorld));
    // Studio's world group is a child of the scene passed to renderer.render().
    const renderScene = editor.hooks?.renderScene ?? ctx.scene;
    let faces;
    const panels = () => {
      if(!faces){
        faces=occlusion.renderedPanels(ctx.renderer,renderScene,camera);
        if(ctx.lobbyOccluders)faces.push(...ctx.lobbyOccluders(this.eye));
      }
      return faces;
    };
    this.ensureLayer(rect);
    for (const [id, entry] of projected) {
      let screen = this.screens.get(id);
      if (!screen) {
        // Defer the external player until the visitor enters the six-metre
        // interaction range. Keep a running playlist intact when walking away.
        if (entry.item.type === 'youtube' &&
            entry.node.userData.browserPanel.getWorldPosition(this.center).distanceToSquared(this.eye) > 36) continue;
        screen = this.createScreen(entry.item, this.layer);
        this.screens.set(id, screen);
        this.syncVideo(screen, entry.item, now);
      }
      this.show(screen, entry.bar?.mode === 'minimized' ? null : this.project(entry, screen, rect, now, panels));
    }
    if (this.addressEditor) this.show(this.addressEditor, visibleHierarchy(addressPanel.node) ? this.project(addressPanel, this.addressEditor, rect, now, panels) : null);
    this.updatePointerMode();
  }

  remove(screen) {
    if (this.activeScreen === screen) this.activeScreen = null;
    clearTimeout(screen.loadingTimer);
    screen.playback?.dispose();
    screen.clock?.dispose();
    if (screen.frame) screen.frame.src = 'about:blank';
    if (screen.video) {
      screen.video.pause(); screen.video.removeAttribute('src'); screen.video.load();
    }
    screen.root.remove();
  }

  clearScreens() {
    for (const screen of this.screens.values()) this.remove(screen);
    this.screens.clear();
    this.layer?.remove(); this.walk?.remove();
    this.layer = this.walk = this.viewport = null;
  }

  close() { this.closePreview(); this.closeAddress(); this.clearScreens(); }
  dispose() { this.close(); }
}
