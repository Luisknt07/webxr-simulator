import {FACILITY_ROLE, facilityLayoutSession} from './FacilityLayout.js';
import materialSchema from '../../../packages/render-three/schema/materials.js';
import {FACILITY_ANCHORS, FACILITY_APPEARANCE_GROUPS, FACILITY_APPEARANCE_TABS, FACILITY_DESIGNS, FACILITY_DIMENSIONS, FACILITY_FINISH_FIELDS, FACILITY_FINISH_GROUPS, FACILITY_FINISH_PRESETS, FACILITY_FLOOR_BLUE, FACILITY_KEYPAD_KEYS, FACILITY_KEYPAD_LIMIT, FACILITY_LEGEND, FACILITY_LIGHTS, describeFacilitySelection, drawFacilityMap, facilityFinishText,
  facilityDimensions, facilityLayoutControls, facilityObjectAt, formatFacilityMeasure} from './FacilityLayoutControls.js';

function element(parent, tag, text, className) {
  const node = parent.ownerDocument.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  parent.appendChild(node);
  return node;
}

function button(parent, text, click, className) {
  const node = element(parent, 'button', text, className);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

export default class FacilityLayoutPanel {
  constructor({document, runtime, onOpen, onClose, onEditSignage, notify}) {
    this.runtime = runtime;
    this.onOpen = onOpen; this.onClose = onClose; this.notify = notify;
    const dialog = this.dialog = element(document.body, 'dialog', '', 'facility-layout');
    dialog.setAttribute('aria-label', 'Plano de la instalación');
    const shell = element(dialog, 'div', '', 'facility-layout-shell');
    const header = element(shell, 'header', '', 'facility-layout-header');
    this.title = element(header, 'h2', 'Plano de la instalación');
    const headerActions = element(header, 'div', '', 'facility-layout-header-actions');
    this.appearanceButton = button(headerActions, 'Cambiar instalación', () => this.showAppearance(!this.showingAppearance));
    if (onEditSignage) this.signageButton = button(headerActions, 'Editar señalización', () => {
      const selection = this.controls.site.items.find(row => row.id === this.controls.selected && row.role === 'floorPlan');
      this.close();
      this.finishClose();
      onEditSignage(selection?.entry.object);
    });
    this.closeButton = button(headerActions, 'Cerrar', () => this.close());
    const body = this.body = element(shell, 'div', '', 'facility-layout-body');
    const drawing = element(body, 'section', '', 'facility-layout-drawing');
    const frame = element(drawing, 'div', '', 'facility-layout-frame');
    this.canvas = element(frame, 'canvas');
    this.canvas.setAttribute('aria-label', 'Vista en planta. Puedes elegir el objeto en la lista.');
    this.canvas.addEventListener('click', event => {
      const rect = this.canvas.getBoundingClientRect();
      this.select(facilityObjectAt(this.hitRegions || [], event.clientX - rect.left, event.clientY - rect.top));
    });
    const legend = element(drawing, 'ul', '', 'facility-layout-legend');
    this.currentLegend = element(legend, 'li', 'Perímetro actual', 'facility-layout-dashed');
    this.currentLegend.hidden = true;
    for (const [label, color] of FACILITY_LEGEND) {
      const entry = element(legend, 'li', label);
      entry.style.setProperty('--facility-swatch', color);
    }
    const content = element(body, 'aside', '', 'facility-layout-content');
    element(content, 'h3', 'Medidas actuales');
    const measures = element(content, 'dl', '', 'facility-layout-metrics');
    this.measures = [...FACILITY_DIMENSIONS.map(pair => pair[1]), 'Superficie'].map(label => {
      const cell = element(measures, 'div');
      element(cell, 'dt', label);
      return element(cell, 'dd');
    });

    this.form = element(content, 'fieldset', '', 'facility-layout-fields');
    element(this.form, 'legend', 'Nuevas medidas');
    const numbers = this.numbers = element(this.form, 'div', '', 'facility-layout-numbers');
    this.inputs = {};
    this.keypadButtons = {};
    for (const [key, label, max] of FACILITY_DIMENSIONS) {
      const field = element(numbers, 'div');
      const caption = element(field, 'label', label + ' (m)');
      const entry = element(field, 'div', '', 'facility-layout-measure-entry');
      const input = this.inputs[key] = element(entry, 'input');
      input.id = caption.htmlFor = 'facility-layout-' + key;
      input.type = 'number'; input.step = 'any'; input.min = '2'; input.max = String(max);
      input.addEventListener('input', () => this.edit(key, input.valueAsNumber));
      const open = this.keypadButtons[key] = button(entry, '⌨', () => this.showKeypad(key), 'facility-layout-keypad-open');
      open.setAttribute('aria-label', 'Teclado para ' + label.toLowerCase());
      open.title = 'Escribir ' + label.toLowerCase();
    }
    const anchors = this.anchors = element(this.form, 'div', '', 'facility-layout-anchors');
    for (const [key, label, options] of FACILITY_ANCHORS) {
      const field = element(anchors, 'label', label);
      const select = this.inputs[key] = element(field, 'select');
      for (const [value, name] of options) element(select, 'option', 'Mantener ' + name.toLowerCase()).value = value;
      select.addEventListener('change', () => this.edit(key, select.value));
    }
    this.restoreButton = button(this.form, 'Usar medidas de origen', () => {
      this.controls.reset();
      this.tick();
    }, 'facility-layout-link');
    this.buildKeypad();

    const objectLabel = element(content, 'label', 'Objetos de la instalación', 'facility-layout-object');
    this.objectList = element(objectLabel, 'select');
    this.objectList.addEventListener('change', () => this.select(this.objectList.value));
    this.objectInfo = element(content, 'div', '', 'facility-layout-detail');
    this.objectInfo.setAttribute('aria-live', 'polite');
    this.buildAppearance(shell);
    const footer = this.footer = element(shell, 'footer', '', 'facility-layout-footer');
    const messages = element(footer, 'div', '', 'facility-layout-messages');
    this.status = element(messages, 'p');
    this.status.setAttribute('role', 'status');
    this.issues = element(messages, 'ul', '', 'facility-layout-issues');
    const actions = element(footer, 'div', '', 'facility-layout-actions');
    this.cancelButton = button(actions, 'Cancelar', () => { this.controls.cancelConfirmation(); this.tick(); });
    this.applyButton = button(actions, 'Aplicar medidas', () => this.apply(), 'facility-layout-primary');
    dialog.addEventListener('cancel', event => {
      if (this.controls?.busy || this.controls?.keypad || this.showingAppearance) event.preventDefault();
      if (this.showingAppearance) this.showAppearance(false);
      else if (this.controls?.keypad) this.dismissKeypad();
    });
    dialog.addEventListener('close', () => { if (!dialog.open) this.finishClose(); });
    this.observer = new document.defaultView.ResizeObserver(() => this.draw());
    this.observer.observe(frame);
  }

  buildAppearance(shell) {
    const panel = this.appearancePanel = element(shell, 'section', '', 'facility-layout-designs');
    panel.hidden = true;
    const tabs = element(panel, 'div', '', 'facility-layout-appearance-tabs');
    tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Personalización de instalación');
    this.appearanceTabs = new Map(FACILITY_APPEARANCE_TABS.map(([id, label]) => {
      const control = button(tabs, label, () => this.showAppearanceTab(id));
      control.dataset.appearanceTab = id;
      return [id, control];
    }));
    this.appearancePages = new Map();
    const designs = element(panel, 'div', '', 'facility-layout-appearance-choices');
    this.appearancePages.set('designs', designs);
    const choices = this.designButtons = new Map();
    for (const design of FACILITY_DESIGNS) {
      const control = button(designs, '', () => { this.controls.chooseAppearance(design.id); this.tick(); }, 'facility-layout-design');
      control.dataset.design = design.id;
      const copy = element(control, 'span');
      element(copy, 'strong', design.label);
      element(copy, 'small', design.detail);
      const swatches = element(control, 'span', '', 'facility-layout-swatches');
      swatches.setAttribute('aria-hidden', 'true');
      for (const color of design.swatches) element(swatches, 'i').style.backgroundColor = color;
      choices.set(design.id, control);
    }
    this.appearanceFields = [];
    for (const [section, groups] of Object.entries(FACILITY_APPEARANCE_GROUPS)) {
      const page = element(panel, 'div', '', 'facility-layout-appearance-choices');
      this.appearancePages.set(section, page);
      for (const [slot, group] of Object.entries(groups)) {
        const row = element(page, 'div', '', 'facility-layout-option');
        const label = element(row, 'label', group.label);
        const fields = element(label, 'span', '', 'facility-layout-option-field');
        const select = element(fields, 'select');
        select.dataset[section === 'components' ? 'facilityComponent' : 'facilityTexture'] = slot;
        for (const option of group.options) element(select, 'option', option.label).value = option.id;
        select.addEventListener('change', () => { this.controls.chooseAppearanceOption(section, slot, select.value); this.tick(); });
        const preview = section === 'textures' && element(fields, 'i', '', 'facility-layout-texture-sample');
        let customize;
        if (preview) {
          preview.setAttribute('aria-hidden', 'true');
          row.classList.add('facility-layout-texture-option');
          customize = button(row, 'Personalizar', () => {
            this.showAppearanceTab('finishes', slot);
            this.finishColor.focus();
          }, 'facility-layout-primary');
          customize.dataset.customizeTexture = slot;
          customize.setAttribute('aria-label', 'Personalizar acabado · ' + group.label);
        }
        const detail = section === 'components' && element(label, 'small');
        this.appearanceFields.push({section, slot, select, preview, detail, customize, options: group.options});
      }
    }
    this.buildFinishes(panel);
    this.designStatus = element(panel, 'p', '', 'facility-layout-design-status');
    this.designStatus.setAttribute('role', 'status');
    this.showAppearanceTab('designs');
  }

  showAppearanceTab(section, slot = this.finishSlot) {
    this.controls?.session.cancelFinishPreview();
    this.appearanceTab = section;
    this.appearancePages.forEach((page, id) => { page.hidden = id !== section; });
    this.appearanceTabs.forEach((control, id) => control.setAttribute('aria-pressed', String(id === section)));
    if (section === 'finishes' && this.controls) {
      this.finishSlot = slot;
      this.renderFinishes();
    }
  }

  buildFinishes(panel) {
    const page = element(panel, 'div', '', 'facility-layout-appearance-choices');
    this.appearancePages.set('finishes', page);
    const groups = element(page, 'div', '', 'facility-layout-finish-groups');
    groups.setAttribute('role', 'group'); groups.setAttribute('aria-label', 'Superficie o iluminación');
    this.finishSlot = 'slab';
    this.finishGroups = new Map(FACILITY_FINISH_GROUPS.map(([id, label]) => {
      const control = button(groups, label, () => {
        this.controls.session.cancelFinishPreview(); this.finishSlot = id; this.renderFinishes();
      });
      control.dataset.finishSlot = id;
      return [id, control];
    }));
    const surface = this.finishSurface = element(page, 'div', '', 'facility-layout-appearance-choices');
    const texture = element(surface, 'div', '', 'facility-layout-finish-texture-row');
    this.finishTexture = element(texture, 'p', '', 'facility-layout-finish-texture');
    this.floorBlue = button(texture, FACILITY_FLOOR_BLUE.label, () => {
      this.controls.editFinish('slab', 'color', FACILITY_FLOOR_BLUE.color); this.tick();
    }, 'facility-layout-finish-tint');
    this.floorBlue.style.setProperty('--finish-tint', FACILITY_FLOOR_BLUE.color);
    const colorActions = element(surface, 'div', '', 'facility-layout-finish-color-actions');
    const colorLabel = element(colorActions, 'label', '', 'facility-layout-finish-color');
    element(colorLabel, 'span', 'Color sobre la textura');
    const color = this.finishColor = element(colorLabel, 'input');
    color.type = 'color'; color.dataset.finishField = 'color';
    color.addEventListener('input', () => this.controls.editFinish(this.finishSlot, 'color', color.value, true));
    color.addEventListener('change', () => { this.controls.editFinish(this.finishSlot, 'color', color.value); this.tick(); });
    this.resetTint = button(colorActions, 'Color base', () => {
      this.controls.editFinish(this.finishSlot, 'color', undefined); this.tick();
    });
    const presets = element(surface, 'div', '', 'facility-layout-finish-presets');
    presets.setAttribute('role', 'group'); presets.setAttribute('aria-label', 'Acabados de la superficie');
    this.finishPresets = FACILITY_FINISH_PRESETS.map(preset => {
      const control = button(presets, preset.label, () => { this.controls.updateFinish(this.finishSlot, preset.values); this.tick(); });
      control.dataset.finishPreset = preset.id;
      return {control, preset};
    });
    this.finishRanges = FACILITY_FINISH_FIELDS.map(field => {
      const row = element(surface, 'label', '', 'facility-layout-finish-range');
      element(row, 'span', field.label);
      const output = element(row, 'output');
      const input = element(row, 'input');
      input.type = 'range'; input.min = field.min; input.max = field.max; input.step = field.step;
      input.dataset.finishField = field.key; input.setAttribute('aria-label', field.label);
      input.addEventListener('input', () => {
        this.controls.editFinish(this.finishSlot, field.key, input.valueAsNumber, true);
        output.value = facilityFinishText(input.valueAsNumber);
      });
      input.addEventListener('change', () => { this.controls.editFinish(this.finishSlot, field.key, input.valueAsNumber); this.tick(); });
      return {field, input, output};
    });
    this.resetFinish = button(surface, 'Restablecer acabado', () => { this.controls.resetFinish(this.finishSlot); this.tick(); });
    this.lightChoices = element(page, 'div', '', 'facility-layout-appearance-choices');
    this.lightButtons = new Map(FACILITY_LIGHTS.map(light => {
      const control = button(this.lightChoices, '', () => { this.controls.chooseLighting(light.id); this.tick(); }, 'facility-layout-design');
      control.dataset.facilityLight = light.id;
      const copy = element(control, 'span');
      element(copy, 'strong', light.label); element(copy, 'small', light.detail);
      return [light.id, control];
    }));
  }

  renderFinishes() {
    const c = this.controls, enabled = !c.busy && !c.appearanceBlocked;
    if (this.finishSlot !== 'lighting' && !c.appearanceSlots.has(this.finishSlot)) {
      this.finishSlot = FACILITY_FINISH_GROUPS.find(([id]) => c.appearanceSlots.has(id))?.[0] || 'lighting';
    }
    this.finishGroups.forEach((control, id) => {
      control.disabled = id !== 'lighting' && !c.appearanceSlots.has(id);
      control.setAttribute('aria-pressed', String(id === this.finishSlot));
    });
    const light = this.finishSlot === 'lighting';
    this.finishSurface.hidden = light; this.lightChoices.hidden = !light;
    this.lightButtons.forEach((control, id) => {
      control.disabled = !enabled;
      control.setAttribute('aria-pressed', String(id === (c.appearanceSelection.lighting || 'original')));
    });
    if (light) return;
    const current = c.finishValues(this.finishSlot);
    this.finishTexture.textContent = c.finishTextureLabel(this.finishSlot);
    this.finishColor.disabled = !enabled;
    this.finishColor.value = current.color || c.finishBase(this.finishSlot)?.color || '#a0aaa9';
    this.floorBlue.hidden = this.finishSlot !== 'slab';
    this.floorBlue.disabled = !enabled;
    this.floorBlue.setAttribute('aria-pressed', String(current.color === FACILITY_FLOOR_BLUE.color));
    this.resetTint.disabled = !enabled || !current.color;
    for (const {control, preset} of this.finishPresets) {
      control.disabled = !enabled;
      control.setAttribute('aria-pressed', String(c.isFinishPresetActive(this.finishSlot, preset)));
    }
    for (const {field, input, output} of this.finishRanges) {
      input.disabled = !enabled;
      input.value = c.finishValue(this.finishSlot, field);
      output.value = current[field.key] === undefined ? 'Base' : facilityFinishText(current[field.key]);
    }
    this.resetFinish.disabled = !enabled || !Object.keys(current).length;
  }

  showAppearance(open) {
    this.showingAppearance = open;
    this.controls.session.cancelFinishPreview();
    this.controls.session.runtime.ctx.facilityAppearanceOpen = open;
    this.controls.cancelKeypad('dialog');
    this.controls.cancelConfirmation();
    this.dialog.classList.toggle('facility-layout-appearance', open);
    this.title.textContent = open ? 'Diseño de la instalación' : 'Plano de la instalación';
    this.dialog.setAttribute('aria-label', this.title.textContent);
    this.appearanceButton.textContent = open ? 'Volver al plano' : 'Cambiar instalación';
    this.body.hidden = this.footer.hidden = open;
    this.appearancePanel.hidden = !open;
    this.shownVersion = null;
    this.tick();
    if (this.dialog.open) {
      const selected = open && this.appearanceTabs.get(this.appearanceTab);
      (selected && !selected.disabled ? selected : this.appearanceButton).focus();
    }
  }

  buildKeypad() {
    const panel = this.keypadPanel = element(this.form, 'div', '', 'facility-layout-keypad');
    panel.hidden = true;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', 'Teclado numérico');
    const label = element(panel, 'label');
    this.keypadLabel = element(label, 'span');
    const value = this.keypadInput = element(label, 'input');
    value.type = 'text'; value.inputMode = 'decimal'; value.maxLength = FACILITY_KEYPAD_LIMIT; value.autocomplete = 'off';
    value.addEventListener('input', () => { this.controls.setKeypadValue(value.value); this.tick(); });
    value.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); this.acceptKeypad(); }
    });
    const keys = element(panel, 'div', '', 'facility-layout-keypad-keys');
    for (const key of FACILITY_KEYPAD_KEYS) {
      const control = button(keys, key, () => this.pressKeypad(key));
      if (key === '⌫') control.setAttribute('aria-label', 'Borrar último dígito');
    }
    this.keypadError = element(panel, 'p', '', 'facility-layout-keypad-error');
    this.keypadError.setAttribute('role', 'status');
    const actions = element(panel, 'div', '', 'facility-layout-keypad-actions');
    button(actions, 'Vaciar', () => this.pressKeypad('clear'));
    button(actions, 'Cancelar', () => this.dismissKeypad());
    button(actions, 'Usar medida', () => this.acceptKeypad(), 'facility-layout-primary');
  }

  showKeypad(key) {
    if (!this.controls.openKeypad(key, 'dialog')) return;
    this.tick();
    this.keypadInput.focus();
    this.keypadInput.select();
  }

  pressKeypad(key) { this.controls.pressKeypad(key); this.tick(); }

  acceptKeypad() {
    const key = this.controls.keypad?.key;
    const accepted = this.controls.acceptKeypad();
    this.tick();
    if (accepted) this.keypadButtons[key].focus();
    else this.keypadInput.focus();
  }

  dismissKeypad() {
    const key = this.controls.keypad?.key;
    this.controls.cancelKeypad('dialog');
    this.tick();
    this.keypadButtons[key]?.focus();
  }

  open() {
    if (this.dialog.open) return;
    const runtime = this.runtime();
    const session = runtime?.document?.additions && facilityLayoutSession(runtime);
    if (!session?.roomId) { this.notify('Abre un escenario para consultar su plano.'); return; }
    this.controls = facilityLayoutControls(session);
    this.controls.cancelKeypad('board');
    this.scope = session.scope(session.roomId);
    this.editing = session.editing;
    this.shownVersion = null;
    this.onOpen?.();
    this.dialog.showModal();
    this.tick();
    this.closeButton.focus();
  }

  tick() {
    if (!this.dialog.open || !this.controls) return;
    const {session} = this.controls;
    if (session.scope(session.roomId) !== this.scope || session.editing !== this.editing) { this.close(); return; }
    this.controls.sync();
    if (this.shownVersion !== this.controls.version) this.render();
  }

  edit(key, value) { this.controls.edit(key, value); this.tick(); }
  select(id) { this.controls.select(id); this.tick(); }

  render() {
    const {controls} = this, {site, current, draft, busy, blocked, proposal, confirming, keypad} = controls;
    this.shownVersion = controls.version;
    const [width, depth, height] = current ? facilityDimensions(current) : [];
    [width, depth, height, width * depth].forEach((value, index) => {
      this.measures[index].textContent = Number.isFinite(value) ? formatFacilityMeasure(value) + (index === 3 ? ' m²' : ' m') : '—';
    });
    this.form.hidden = Boolean(blocked);
    this.form.disabled = Boolean(busy);
    this.keypadPanel.hidden = !keypad;
    this.numbers.hidden = this.anchors.hidden = Boolean(keypad);
    if (keypad) {
      this.keypadLabel.textContent = keypad.label + ' (m)';
      this.keypadError.textContent = keypad.error;
      if (this.keypadInput.value !== keypad.value) {
        const caret = this.keypadInput.selectionStart;
        this.keypadInput.value = keypad.value;
        if (this.keypadInput === this.dialog.ownerDocument.activeElement) this.keypadInput.setSelectionRange(caret, caret);
      }
      this.keypadInput.setAttribute('aria-invalid', String(Boolean(keypad.error)));
    }
    for (const [key, input] of Object.entries(this.inputs)) {
      const value = draft?.[key];
      if (input.type === 'number') {
        if (!Object.is(input.valueAsNumber, value)) input.value = Number.isFinite(value) ? String(value) : '';
      } else input.value = value || 'center';
    }
    this.restoreButton.textContent = controls.session.mounted ? 'Usar medidas de origen' : 'Restablecer propuesta';
    this.restoreButton.hidden = !controls.canReset;
    this.closeButton.disabled = this.cancelButton.disabled = Boolean(busy);
    this.appearanceButton.disabled = Boolean(busy);
    if (this.signageButton) {
      this.signageButton.hidden = this.showingAppearance || !controls.session.editing || !controls.session.runtime.ctx.editor.canEditDocument();
      this.signageButton.disabled = Boolean(busy);
    }
    for (const [id, control] of this.designButtons) {
      control.disabled = Boolean(busy || controls.appearanceBlocked);
      control.setAttribute('aria-pressed', String(controls.isDesignActive(id)));
    }
    for (const {section, slot, select, preview, detail, customize, options} of this.appearanceFields) {
      select.disabled = Boolean(busy || controls.appearanceBlocked || !controls.appearanceSlots.has(slot));
      if (customize) customize.disabled = select.disabled;
      select.value = controls.appearanceOption(section, slot);
      const option = options.find(item => item.id === select.value);
      if (detail) detail.textContent = option?.detail || '';
      if (preview) {
        const finish = option?.id === 'original' ? controls.finishBase(slot) :
          option?.finish || FACILITY_DESIGNS.find(item => item.id === controls.appearance)?.surfaces?.[slot];
        const map = finish?.texture || (finish?.preset && materialSchema.getPreset(finish.preset).texture);
        preview.style.backgroundColor = finish?.color || '#657376';
        preview.style.backgroundImage = map ? 'url("' + map + '")' : '';
      }
    }
    this.designStatus.textContent = controls.appearanceError || controls.appearanceBlocked || 'Los cambios se ven al seleccionar cada opción.';
    if (this.appearanceTab === 'finishes') this.renderFinishes();
    this.cancelButton.hidden = !confirming;
    this.applyButton.textContent = confirming ? 'Reiniciar y aplicar' : 'Aplicar medidas';
    this.applyButton.hidden = Boolean(blocked);
    this.applyButton.disabled = !controls.canApply;
    this.status.textContent = controls.status;
    this.issues.replaceChildren();
    const issues = proposal?.issues || [];
    issues.slice(0, 4).forEach(issue => element(this.issues, 'li', issue));
    if (issues.length > 4) element(this.issues, 'li', 'Y ' + (issues.length - 4) + ' objetos más.');

    if (this.shownSite !== site) {
      this.shownSite = site;
      this.objectList.replaceChildren();
      element(this.objectList, 'option', 'Selecciona un objeto').value = '';
      for (const [role, label] of Object.entries(FACILITY_ROLE)) {
        const items = site.items.filter(row => row.role === role);
        if (!items.length) continue;
        const group = element(this.objectList, 'optgroup');
        group.label = label + ' · ' + items.length;
        for (const row of items) element(group, 'option', row.name).value = row.id;
      }
    }
    this.objectList.value = controls.selected;
    this.objectInfo.replaceChildren();
    const selection = describeFacilitySelection(controls);
    if (selection) element(this.objectInfo, 'strong', selection.description);
    if (selection?.change) element(this.objectInfo, 'p', selection.change);
    this.draw();
  }

  async apply() {
    const controls = this.controls, operation = controls.apply();
    this.tick();
    const changed = await operation;
    if (this.controls !== controls) return;
    this.tick();
    if (changed) { this.notify(controls.status); this.close(); }
  }

  draw() {
    if (!this.dialog.open || !this.controls?.site) return;
    const canvas = this.canvas, context = canvas.getContext('2d');
    const {width, height} = canvas.getBoundingClientRect();
    if (!context || width < 1 || height < 1) return;
    const pixelRatio = Math.min(2, canvas.ownerDocument.defaultView.devicePixelRatio || 1);
    canvas.width = Math.ceil(width * pixelRatio); canvas.height = Math.ceil(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const {regions, perimeterChanged} = drawFacilityMap(context, width, height, this.controls);
    this.hitRegions = regions;
    this.currentLegend.hidden = !perimeterChanged;
  }

  close() { if (this.dialog.open) this.dialog.close(); }

  finishClose() {
    if (!this.controls) return;
    if (this.showingAppearance) this.showAppearance(false);
    this.controls.cancelConfirmation();
    this.controls.cancelKeypad('dialog');
    this.controls = null;
    this.onClose?.();
  }

  dispose() {
    this.observer.disconnect();
    this.close();
    this.finishClose();
    this.dialog.remove();
  }
}
