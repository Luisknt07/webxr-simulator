import * as THREE from 'three';
import bindDesktopPanelPointer from '../../../packages/render-three/src/DesktopPanelPointer.cjs';
import spatialPanel from '../../../packages/render-three/src/SpatialPanel.cjs';
import {facilityLayoutSession} from './FacilityLayout.js';
import {FACILITY_ANCHORS, FACILITY_APPEARANCE_GROUPS, FACILITY_APPEARANCE_TABS, FACILITY_DESIGNS, FACILITY_DIMENSIONS, FACILITY_FINISH_COLORS, FACILITY_FINISH_FIELDS, FACILITY_FINISH_GROUPS, FACILITY_FINISH_PRESETS, FACILITY_FLOOR_BLUE, FACILITY_KEYPAD_KEYS, FACILITY_LEGEND, FACILITY_LIGHTS, FACILITY_STEPS, describeFacilitySelection, drawFacilityMap, facilityFinishText,
  facilityDimensions, facilityDimensionText, facilityLayoutControls, facilityObjectAt, facilityStepLabel, formatFacilityMeasure} from './FacilityLayoutControls.js';

const WIDTH = 1024, HEIGHT = 576, BOARD_WIDTH = 2.85, BOARD_HEIGHT = BOARD_WIDTH * HEIGHT / WIDTH;
const MAP = {x: 24, y: 78, width: 536, height: 368};
const TEXT = '#eff8fa', MUTED = '#b9d2db', ACCENT = '#a8e0d5', ERROR = '#ffd0bb';

export default class FacilityLayoutBoard {
  constructor(workshop, runtime) {
    this.workshop = workshop;
    this.ctx = workshop.ctx;
    this.runtime = runtime;
    this.name = workshop.stateName + '-facility-layout';
    this.offset = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.sceneQuaternion = new THREE.Quaternion();
    this.presses = new Map();
    this.stepIndex = FACILITY_STEPS.indexOf(.5);
    this.appearanceTab = 'designs';
  }

  build() {
    const canvas = this.canvas = this.workshop.dom.createElement('canvas');
    canvas.width = WIDTH; canvas.height = 512;
    this.drawing = canvas.getContext('2d');
    this.drawing.setTransform(1, 0, 0, canvas.height / HEIGHT, 0, 0);
    const texture = this.texture = new THREE.CanvasTexture(canvas);
    texture.encoding = THREE.sRGBEncoding;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    const material = spatialPanel.material(texture, {depthWrite: true, alphaTest: .2});
    const plane = this.plane = new THREE.Mesh(spatialPanel.geometry(BOARD_WIDTH, BOARD_HEIGHT, .04), material);
    plane.name = 'Plano de la instalación';
    Object.assign(plane.userData, {editorRuntimeHelper: true, editorNonCollidable: true});
    this.ctx.scene.add(plane);
    this.entry = {planes: [plane], active: false};
    this.keydown = event => this.onKeyDown(event);
    this.workshop.dom.defaultView?.addEventListener('keydown', this.keydown, true);
    this.unbind = bindDesktopPanelPointer(this.ctx, new Map([[plane, this.entry]]),
      (_entry, hit, controller) => this.valid(hit, controller), {
        whenLocked: true,
        camera: () => this.editorCamera,
        at: (_entry, uv) => this.target(uv)?.key,
        activate: (_entry, hit) => this.activate(this.target(hit.uv))
      });
    this.state = {controller: 'both', raycaster: true, handTouchable: true, colliderMesh: plane, workshopTool: true,
      captureSelect: true, consumeSelect: true, isInputActive: controller => this.presses.has(controller),
      isSelectable: (hit, controller) => this.valid(hit, controller),
      onSelectStart: (hit, controller) => {
        if (!this.valid(hit, controller) || this.presses.has(controller)) return;
        const target = this.target(hit.uv);
        const alreadyPressed = Array.from(this.presses.values()).includes(target.key);
        this.presses.set(controller, target.key);
        if (!alreadyPressed) this.activate(target);
      },
      onSelectEnd: (_hit, controller) => this.presses.delete(controller),
      onSelectCancel: (_hit, controller) => this.presses.delete(controller)
    };
  }

  tick() {
    const {workshop, ctx} = this, runtime = this.runtime();
    const station = workshop.sessionItems.find(item => item.stationSlot === 'board');
    const anchor = station && workshop.view?.nodes.get(station.id);
    if (!runtime?.document?.additions || !ctx.scene || !anchor?.frame || !anchor.node.visible ||
        !workshop.view.group.visible || workshop.blocked || ctx.roomTransition) {
      this.hide();
      return;
    }
    const session = facilityLayoutSession(runtime);
    if (!session.roomId) { this.hide(); return; }
    const controls = facilityLayoutControls(session);
    const scope = session.scope(session.roomId);
    if (controls !== this.controls || scope !== this.scope) {
      this.controls = controls; this.scope = scope; this.showingAppearance = false; this.drawnVersion = null;
      this.appearanceTab = 'designs'; this.appearanceSlot = null;
    }
    controls.sync();
    if (!controls.current) { this.hide(); return; }
    if (!this.plane) this.build();
    const frame = anchor.frame;
    frame.updateWorldMatrix(true, false);
    frame.getWorldPosition(this.plane.position);
    frame.getWorldQuaternion(this.plane.quaternion);
    frame.getWorldScale(this.scale);
    const halfWidth = station.size[0] * this.scale.x / 2;
    this.offset.set(-halfWidth - BOARD_WIDTH / 2 - .27, 0, .055).applyQuaternion(this.plane.quaternion);
    this.plane.position.add(this.offset);
    ctx.scene.worldToLocal(this.plane.position);
    ctx.scene.getWorldQuaternion(this.sceneQuaternion).inverse();
    this.plane.quaternion.premultiply(this.sceneQuaternion);
    this.plane.visible = true;
    this.paintIfChanged();
    this.entry.active = this.inputAvailable();
    const ray = ctx.raycontrol, xrActions = this.entry.active && !this.editorCamera;
    if (ray && xrActions) {
      if (!ray.states[this.name]) ray.addState(this.name, this.state);
      ray.activateState(this.name);
    } else if (this.rayActive) ray?.deactivateState(this.name);
    this.rayActive = xrActions;
  }

  get editorCamera() { return this.ctx.editor?.active ? this.ctx.editor.camera : null; }

  inputAvailable() {
    const {ctx, workshop} = this, {editor} = ctx;
    if (ctx.voicePanelOpen || ctx.assistantPanelOpen || ctx.externalDevicePanelOpen || ctx.practiceReadingPanelOpen ||
        workshop.gesture || workshop.panelGesture?.gesture) return false;
    if (this.editorCamera) return !editor.loadingProject && !editor.transform?.dragging && !ctx.publicDialogOpen && !ctx.roomTransition;
    return !workshop.inputBlocked && ctx.raycontrol?.enabled !== false;
  }

  valid(hit, controller) {
    if (!this.entry?.active || !this.plane.visible || !this.inputAvailable() || !this.target(hit?.uv)) return false;
    const camera = this.editorCamera;
    if (!camera) return this.workshop.controlsState.isSelectable(hit, controller);
    return hit.distance <= 6 && !this.ctx.collisionWorld?.rayBlocked(camera.getWorldPosition(this.eye), hit.point);
  }

  target(uv) {
    if (!uv) return null;
    const x = uv.x * WIDTH, y = (1 - uv.y) * HEIGHT;
    const button = this.buttons.find(row => x >= row.x && x <= row.x + row.width && y >= row.y && y <= row.y + row.height);
    if (button) return button;
    if (x < MAP.x || x > MAP.x + MAP.width || y < MAP.y || y > MAP.y + MAP.height) return null;
    const id = facilityObjectAt(this.hitRegions, x - MAP.x, y - MAP.y);
    return {key: 'map:' + id, action: () => this.controls.select(id)};
  }

  activate(target) {
    if (!target) return;
    target.action();
    this.paintIfChanged();
  }

  onKeyDown(event) {
    const c = this.controls, target = event.target;
    if (this.ctx.vrMode || c?.keypad?.source !== 'board' || !this.entry.active || !this.inputAvailable() ||
        target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '')) return;
    const key = event.key;
    const selectAll = (event.ctrlKey || event.metaKey) && key.toLowerCase() === 'a';
    if (event.altKey || !selectAll && (event.ctrlKey || event.metaKey)) return;
    if (key.length !== 1 && !key.startsWith('Arrow') && !['Enter', 'Escape', 'Backspace', 'Delete'].includes(key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (selectAll) c.pressKeypad('select');
    else if (key === 'Enter') c.acceptKeypad();
    else if (key === 'Escape') c.cancelKeypad('board');
    else if (key === 'Backspace') c.pressKeypad('⌫');
    else if (key === 'Delete') c.pressKeypad('clear');
    else c.pressKeypad(key === '.' ? ',' : key);
    this.paintIfChanged();
  }

  showKeypad(key) {
    if (this.controls.openKeypad(key, 'board')) this.workshop.studio.editor.hooks?.clearKeyboard?.();
  }

  async apply() {
    const controls = this.controls;
    const changed = await controls.apply();
    if (changed) this.workshop.studio.message(controls.status);
    if (this.controls === controls && this.plane) this.paintIfChanged();
  }

  text(value, x, y, size = 20, color = TEXT, width = 406) {
    const d = this.drawing;
    d.font = '600 ' + size + 'px system-ui'; d.fillStyle = color;
    d.textAlign = 'left'; d.textBaseline = 'middle';
    d.fillText(value, x, y, width);
  }

  button(key, label, x, y, width, height, action, enabled = true, primary = false) {
    const d = this.drawing;
    spatialPanel.round(d, x, y, width, height, 8, enabled ? (primary ? '#9cd8cd' : '#273e4b') : '#20313b', '#4b6977');
    d.font = '600 20px system-ui'; d.fillStyle = enabled ? (primary ? '#142d35' : TEXT) : '#a2b4bc';
    d.textAlign = 'center'; d.textBaseline = 'middle'; d.fillText(label, x + width / 2, y + height / 2, width - 14);
    if (enabled) this.buttons.push({key, x, y, width, height, action});
  }

  paintIfChanged() {
    const {controls} = this;
    if (!controls.current || this.drawnVersion === controls.version && this.drawnStep === this.stepIndex) return;
    this.drawnVersion = controls.version; this.drawnStep = this.stepIndex;
    const d = this.drawing;
    this.buttons = [];
    spatialPanel.paint(d, WIDTH, HEIGHT, {radius: 15, fill: '#172933', stroke: '#73939f'});
    this.text('Plano de la instalación', 24, 39, 32, TEXT, 730);
    this.button('designs', this.showingAppearance ? 'Volver al plano' : 'Cambiar instalación', 793, 17, 206, 44, () => {
      controls.cancelKeypad('board'); controls.cancelConfirmation();
      this.showingAppearance = !this.showingAppearance;
      this.drawnVersion = null;
    }, !controls.busy);
    d.save(); d.translate(MAP.x, MAP.y);
    this.hitRegions = drawFacilityMap(d, MAP.width, MAP.height, controls).regions;
    d.restore();
    let legendX = MAP.x;
    for (const [label, color] of FACILITY_LEGEND) {
      d.fillStyle = color; d.fillRect(legendX, 461, 10, 10);
      this.text(label, legendX + 15, 466, 16, MUTED);
      legendX += d.measureText(label).width + 27;
    }
    const selection = describeFacilitySelection(controls);
    if (selection) {
      this.text(selection.row.name, 24, 500, 19, TEXT, MAP.width);
      this.text(selection.description, 24, 528, 17, MUTED, MAP.width);
      if (selection.change) this.text(selection.change, 24, 550, 16, ACCENT, MAP.width);
    } else this.text('Apunta al plano para inspeccionar un objeto.', 24, 504, 18, MUTED, MAP.width);

    const [width, depth] = facilityDimensions(controls.current);
    this.text('Medidas actuales', 586, 85, 21);
    this.text(facilityDimensionText(controls.current) + ' · ' + formatFacilityMeasure(width * depth) + ' m²', 586, 114, 20, ACCENT);
    if (this.showingAppearance) this.drawDesigns();
    else if (controls.keypad?.source === 'board') this.drawKeypad();
    else {
      if (!controls.blocked) this.drawFields();
      const detail = controls.proposal?.issues[0];
      this.text(controls.status, 586, controls.blocked ? 171 : 515, 18, detail ? ERROR : MUTED);
      if (detail) this.text(detail, 586, 545, 17, ERROR);
    }
    this.texture.needsUpdate = true;
  }

  showAppearanceTab(tab, slot = this.appearanceSlot) {
    if (tab !== this.appearanceTab || slot !== this.appearanceSlot) this.appearancePage = null;
    this.appearanceTab = tab;
    this.appearanceSlot = slot;
    this.drawnVersion = null;
  }

  pageOf(options, size, y, activeId) {
    const pages = Math.ceil(options.length / size);
    const active = options.findIndex(option => option.id === activeId);
    const index = Math.max(0, Math.min(pages - 1, this.appearancePage ?? Math.floor(active / size)));
    if (pages > 1) {
      const change = offset => { this.appearancePage = index + offset; this.drawnVersion = null; };
      this.button('page-previous', '‹', 586, y, 76, 29, () => change(-1), index > 0 && !this.controls.busy);
      this.text((index + 1) + ' / ' + pages, 770, y + 15, 17, MUTED, 75);
      this.button('page-next', '›', 923, y, 76, 29, () => change(1), index + 1 < pages && !this.controls.busy);
    }
    return options.slice(index * size, (index + 1) * size);
  }

  drawDesigns() {
    const c = this.controls, tab = this.appearanceTab, enabled = !c.busy && !c.appearanceBlocked;
    const widths = [78, 137, 90, 93];
    let left = 586;
    FACILITY_APPEARANCE_TABS.forEach(([id, label], index) => {
      this.button('appearance:' + id, label, left, 139, widths[index], 37,
        () => this.showAppearanceTab(id), !c.busy, tab === id);
      left += widths[index] + 5;
    });
    if (tab === 'designs') {
      this.pageOf(FACILITY_DESIGNS, 5, 497, c.appearance).forEach((design, index) => this.drawAppearanceOption(design, 'design:' + design.id, 188 + index * 60,
        c.isDesignActive(design.id), enabled, () => c.chooseAppearance(design.id)));
    } else if (tab === 'finishes') {
      this.drawFinishes(enabled);
    } else {
      const groups = Object.entries(FACILITY_APPEARANCE_GROUPS[tab]);
      const current = groups.find(([slot]) => slot === this.appearanceSlot && c.appearanceSlots.has(slot))?.[0] ||
        groups.find(([slot]) => c.appearanceSlots.has(slot))?.[0] || groups[0][0];
      groups.forEach(([slot, {label}], index) =>
        this.button('slot:' + slot, label, 586 + index * 139, 187, 135, 38,
          () => this.showAppearanceTab(tab, slot), !c.busy && c.appearanceSlots.has(slot), slot === current));
      const group = FACILITY_APPEARANCE_GROUPS[tab][current];
      const textures = tab === 'textures', available = enabled && c.appearanceSlots.has(current);
      const spacing = textures ? 33 : 61;
      const customize = () => this.showAppearanceTab('finishes', current);
      const options = textures ? this.pageOf(group.options, 7, 469, c.appearanceOption(tab, current)) : group.options;
      options.forEach((option, index) => {
        const active = c.appearanceOption(tab, current) === option.id;
        this.drawAppearanceOption(option, 'option:' + option.id, 237 + index * spacing, active, available, () => {
          if (!active) c.chooseAppearanceOption(tab, current, option.id);
          if (textures && (active || option.id === 'original' && c.appearanceOption(tab, current) === option.id)) customize();
        }, textures ? spacing - 3 : 54, textures);
      });
      if (textures) this.button('customize-texture', 'Personalizar acabado · ' + group.label, 586, 506, 413, 42, customize, available, true);
    }
    const status = c.appearanceError || c.appearanceBlocked;
    if (status) this.text(status, 586, 566, 17, c.appearanceError ? ERROR : MUTED);
  }

  drawFinishes(enabled) {
    const c = this.controls;
    const slot = this.appearanceSlot === 'lighting' || FACILITY_APPEARANCE_GROUPS.textures[this.appearanceSlot] && c.appearanceSlots.has(this.appearanceSlot)
      ? this.appearanceSlot : FACILITY_FINISH_GROUPS.find(([id]) => c.appearanceSlots.has(id))?.[0] || 'lighting';
    FACILITY_FINISH_GROUPS.forEach(([id, label], index) => {
      this.button('finish:' + id, label, 586 + index * 104, 185, 101, 32,
        () => this.showAppearanceTab('finishes', id), !c.busy && (id === 'lighting' || c.appearanceSlots.has(id)), slot === id);
    });
    if (slot === 'lighting') {
      FACILITY_LIGHTS.forEach((light, index) => this.drawAppearanceOption(light, 'light:' + light.id, 232 + index * 61,
        (c.appearanceSelection.lighting || 'original') === light.id, enabled, () => c.chooseLighting(light.id)));
      return;
    }
    const current = c.finishValues(slot), tint = current.color || c.finishBase(slot)?.color;
    const floor = slot === 'slab';
    this.text(c.finishTextureLabel(slot), 586, 238, 18, ACCENT, floor ? 160 : 245);
    if (floor) this.button('tint:' + FACILITY_FLOOR_BLUE.color, FACILITY_FLOOR_BLUE.label, 753, 223, 138, 30,
      () => c.editFinish(slot, 'color', FACILITY_FLOOR_BLUE.color), enabled, current.color === FACILITY_FLOOR_BLUE.color);
    this.button('reset-tint', 'Color base', floor ? 895 : 847, 223, floor ? 104 : 152, 30,
      () => c.editFinish(slot, 'color', undefined), enabled && Boolean(current.color));
    FACILITY_FINISH_COLORS.forEach((color, index) => {
      const x = 586 + index * 52, y = 259, width = 48, height = 31;
      spatialPanel.round(this.drawing, x, y, width, height, 5, color, tint === color ? '#e8fff6' : '#536b78');
      if (tint === color) this.text('✓', x + 16, y + 16, 18, index < 3 ? '#192f39' : '#eef8fa');
      if (enabled) this.buttons.push({key: 'tint:' + color, x, y, width, height, action: () => c.editFinish(slot, 'color', color)});
    });
    FACILITY_FINISH_PRESETS.forEach((preset, index) => {
      this.button('finish-preset:' + preset.id, preset.label, 586 + index * 139, 297, 135, 32,
        () => c.updateFinish(slot, preset.values), enabled, c.isFinishPresetActive(slot, preset));
    });
    FACILITY_FINISH_FIELDS.forEach((field, index) => {
      const y = 336 + index * 31, value = c.finishValue(slot, field);
      const step = direction => {
        const increments = Math.round((value - field.min) / field.step) + direction;
        const next = THREE.Math.clamp(field.min + increments * field.step, field.min, field.max);
        c.editFinish(slot, field.key, Number(next.toFixed(2)));
      };
      this.text(field.label, 586, y + 14, 18, TEXT, 212);
      this.button('finish-down:' + field.key, '−', 802, y, 46, 27, () => step(-1), enabled);
      this.text(current[field.key] === undefined ? 'Base' : facilityFinishText(value), 860, y + 14, 18, ACCENT, 77);
      this.button('finish-up:' + field.key, '+', 952, y, 46, 27, () => step(1), enabled);
    });
    this.button('finish-reset', 'Restablecer acabado', 586, 525, 413, 33, () => c.resetFinish(slot), enabled && Object.keys(current).length > 0);
  }

  drawAppearanceOption(option, key, y, active, enabled, action, height = 54, canActivateSelected = false) {
    const x = 586, width = 413;
    spatialPanel.round(this.drawing, x, y, width, height, 8, active ? '#284a51' : '#233846', active ? ACCENT : '#4b6977');
    this.text(option.label, x + 14, y + (option.detail ? 17 : height / 2), 20, active ? ACCENT : TEXT, 325);
    if (option.detail) this.text(option.detail, x + 14, y + 39, 16, MUTED, 365);
    (option.swatches || []).forEach((color, i) => {
      this.drawing.fillStyle = color;
      this.drawing.fillRect(x + 346 + i * 18, y + 13, 14, 14);
    });
    if (enabled && (!active || canActivateSelected)) this.buttons.push({key, x, y, width, height, action});
  }

  drawFields() {
    const c = this.controls, enabled = !c.busy;
    this.text('Nuevas medidas', 586, 149, 21);
    this.button('step', 'Paso ' + facilityStepLabel(FACILITY_STEPS[this.stepIndex]), 846, 132, 153, 35,
      () => { this.stepIndex = (this.stepIndex + 1) % FACILITY_STEPS.length; }, enabled);
    FACILITY_DIMENSIONS.forEach(([key, label], index) => {
      const y = 177 + index * 51;
      this.text(label, 586, y + 21, 20, TEXT, 149);
      this.button(key + '-down', '−', 742, y, 53, 42, () => c.nudge(key, -1, FACILITY_STEPS[this.stepIndex]), enabled);
      const value = Number.isFinite(c.draft[key]) ? String(c.draft[key]).replace('.', ',') : '—';
      this.button('edit-' + key, value + ' m  ⌨', 803, y, 135, 42,
        () => this.showKeypad(key), enabled);
      this.button(key + '-up', '+', 946, y, 53, 42, () => c.nudge(key, 1, FACILITY_STEPS[this.stepIndex]), enabled);
    });
    FACILITY_ANCHORS.forEach(([key, label, options], index) => {
      const selected = options.findIndex(([value]) => c.draft[key] === value);
      this.button(key, label + ' · ' + options[selected]?.[1] + ' ↻', 586, 334 + index * 47, 413, 40,
        () => c.edit(key, options[(selected + 1) % options.length][0]), enabled);
    });
    if (c.confirming) this.button('cancel', 'Cancelar', 586, 431, 184, 48, () => c.cancelConfirmation());
    else this.button('reset', c.session.mounted ? 'Medidas de origen' : 'Restablecer', 586, 431, 184, 48, () => c.reset(), c.canReset);
    this.button('apply', c.confirming ? 'Reiniciar y aplicar' : 'Aplicar medidas', 779, 431, 220, 48, () => this.apply(), c.canApply, true);
  }

  drawKeypad() {
    const c = this.controls, pad = c.keypad;
    this.text(pad.label + ' (m)', 586, 150, 22);
    spatialPanel.round(this.drawing, 586, 168, 413, 45, 8, pad.replace ? '#304d53' : '#10212b', '#73939f');
    this.text(pad.value || '—', 600, 191, 26, ACCENT, 385);
    FACILITY_KEYPAD_KEYS.forEach((key, index) => {
      const x = 586 + index % 3 * 139, y = 223 + Math.floor(index / 3) * 47;
      this.button('key-' + key, key, x, y, 135, 41, () => c.pressKeypad(key));
    });
    this.button('key-clear', 'Vaciar', 586, 418, 100, 47, () => c.pressKeypad('clear'));
    this.button('key-cancel', 'Cancelar', 694, 418, 123, 47, () => c.cancelKeypad('board'));
    this.button('key-accept', 'Usar medida', 825, 418, 174, 47, () => c.acceptKeypad(), true, true);
    this.text(pad.error || 'Confirma el valor para ver la propuesta.', 586, 501, 18, pad.error ? ERROR : MUTED);
  }

  hide() {
    if (!this.plane?.visible) return;
    this.controls?.cancelKeypad('board');
    this.showingAppearance = false;
    this.drawnVersion = null;
    this.plane.visible = false;
    this.entry.active = false;
    this.ctx.raycontrol?.deactivateState(this.name);
    this.rayActive = false;
    this.presses.clear();
  }

  dispose() {
    if (!this.plane) return;
    this.hide();
    this.workshop.dom.defaultView?.removeEventListener('keydown', this.keydown, true);
    if (this.ctx.raycontrol?.states[this.name] === this.state) delete this.ctx.raycontrol.states[this.name];
    this.unbind?.();
    this.plane.parent?.remove(this.plane);
    this.plane.geometry.dispose(); this.plane.material.dispose(); this.texture.dispose();
    this.plane = null;
    this.canvas.width = this.canvas.height = 0;
  }
}
