import {FACILITY_ROLE, facilityLayoutSession} from './FacilityLayout.js';
import materialSchema from '../../../packages/render-three/schema/materials.js';
import {FACILITY_ANCHORS, FACILITY_APPEARANCE_GROUPS, FACILITY_APPEARANCE_TABS, FACILITY_DESIGNS, FACILITY_DIMENSIONS, FACILITY_FINISH_FIELDS, FACILITY_FINISH_GROUPS, FACILITY_FINISH_PRESETS, FACILITY_FLOOR_BLUE, FACILITY_KEYPAD_KEYS, FACILITY_KEYPAD_LIMIT, FACILITY_LEGEND, FACILITY_LIGHTS, FACILITY_STEPS, describeFacilitySelection, drawFacilityMap, facilityFinishText,
  facilityDimensions, facilityLayoutControls, facilityObjectAt, facilityStepLabel, formatFacilityMeasure} from './FacilityLayoutControls.js';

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
  constructor({document, host, runtime, onOpen, onClose, onEditSignage, onExpand, onFocusObject, onPreview, notify}) {
    this.runtime = runtime;
    this.onOpen = onOpen; this.onClose = onClose; this.notify = notify;
    this.onPreview = onPreview;
    this.docked = Boolean(host);
    this.keypadSource = this.docked ? 'dock' : 'dialog';
    const dialog = this.dialog = element(host || document.body, this.docked ? 'section' : 'dialog', '',
      'facility-layout' + (this.docked ? ' facility-layout-dock' : ''));
    if (this.docked) dialog.hidden = true;
    dialog.setAttribute('aria-label', 'Plano de la instalación');
    const shell = element(dialog, 'div', '', 'facility-layout-shell');
    const header = element(shell, 'header', '', 'facility-layout-header');
    this.title = element(header, 'h2', this.docked ? 'Instalación' : 'Plano de la instalación');
    const headerActions = element(header, 'div', '', 'facility-layout-header-actions');
    if (onExpand) button(headerActions, 'Ampliar plano', onExpand);
    if (this.docked) {
      this.workspaceTabs = element(shell, 'div', '', 'facility-layout-appearance-tabs');
      this.dimensionsButton = button(this.workspaceTabs, 'Medidas', () => this.showAppearance(false));
      this.dimensionsButton.dataset.facilityMeasures = '';
      this.dimensionsButton.setAttribute('aria-pressed', 'true');
    } else {
      this.appearanceButton = button(headerActions, 'Cambiar instalación', () => this.showAppearance(!this.showingAppearance));
    }
    if (onEditSignage) this.signageButton = button(headerActions, 'Editar señalización', () => {
      const selection = this.controls.site.items.find(row => row.id === this.controls.selected && row.role === 'floorPlan');
      this.close();
      this.finishClose();
      onEditSignage(selection?.entry.object);
    });
    if (!this.docked) this.closeButton = button(headerActions, 'Cerrar', () => this.close());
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
      const value = element(cell, 'dd');
      const delta = this.docked ? element(cell, 'small', '', 'facility-layout-delta') : null;
      if (delta) delta.hidden = true;
      return {value, delta};
    });

    this.form = element(content, 'fieldset', '', 'facility-layout-fields');
    element(this.form, 'legend', 'Nuevas medidas');
    if (this.docked) {
      const precision = this.precision = element(this.form, 'div', '', 'facility-layout-precision');
      const stepLabel = element(precision, 'label', 'Paso de ajuste');
      this.step = element(stepLabel, 'select');
      for (const value of FACILITY_STEPS) element(this.step, 'option', facilityStepLabel(value)).value = value;
      this.step.value = String(.01);
      const previewLabel = element(precision, 'label', '', 'facility-layout-preview-toggle');
      this.previewToggle = element(previewLabel, 'input');
      this.previewToggle.type = 'checkbox'; this.previewToggle.checked = true;
      element(previewLabel, 'span', 'Vista previa 3D');
      this.previewToggle.addEventListener('change', () => this.previewMeasures());
    }
    const numbers = this.numbers = element(this.form, 'div', '', 'facility-layout-numbers');
    this.inputs = {};
    this.keypadButtons = {};
    for (const [key, label, max] of FACILITY_DIMENSIONS) {
      const field = element(numbers, 'div');
      const caption = element(field, 'label', label + ' (m)');
      const entry = element(field, 'div', '', 'facility-layout-measure-entry');
      const nudge = direction => {
        this.controls.nudge(key, direction, Number(this.step.value));
        this.tick();
      };
      if (this.docked) {
        const subtract = button(entry, '−', () => nudge(-1), 'facility-layout-nudge');
        subtract.setAttribute('aria-label', 'Reducir ' + label.toLowerCase());
      }
      const input = this.inputs[key] = element(entry, 'input');
      input.id = caption.htmlFor = 'facility-layout-' + (this.docked ? 'dock-' : '') + key;
      input.type = 'number'; input.step = 'any'; input.min = '2'; input.max = String(max);
      input.addEventListener('input', () => this.edit(key, input.valueAsNumber));
      if (this.docked) {
        const add = button(entry, '+', () => nudge(1), 'facility-layout-nudge');
        add.setAttribute('aria-label', 'Aumentar ' + label.toLowerCase());
        input.addEventListener('keydown', event => {
          if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          nudge(event.key === 'ArrowUp' ? 1 : -1);
        });
      }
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
    if (onFocusObject) this.focusObject = button(content, 'Localizar en 3D', () => {
      const selection = describeFacilitySelection(this.controls)?.row;
      if (selection?.entry.object) onFocusObject(selection.entry.object);
    });
    this.buildAppearance(shell);
    const footer = this.footer = element(this.docked ? content : shell, 'footer', '', 'facility-layout-footer');
    if (this.docked) {
      content.insertBefore(footer, objectLabel);
      content.insertBefore(drawing, objectLabel);
    }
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
    const tabs = this.workspaceTabs || element(panel, 'div', '', 'facility-layout-appearance-tabs');
    tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Personalización de instalación');
    this.appearanceTabs = new Map(FACILITY_APPEARANCE_TABS.map(([id, label]) => {
      const title = this.docked ? {textures: 'Materiales', components: 'Estructura'}[id] || label : label;
      const control = button(tabs, title, () => {
        this.showAppearanceTab(id);
        if (this.docked) this.showAppearance(true);
      });
      if (title !== label) control.title = label;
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
      if (this.docked && section === 'textures') {
        this.buildTextureGallery(page, groups);
        continue;
      }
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

  buildTextureGallery(page, groups) {
    const tabs = element(page, 'div', '', 'facility-layout-finish-groups facility-layout-texture-slots');
    tabs.setAttribute('role', 'group'); tabs.setAttribute('aria-label', 'Superficie del material');
    this.textureSlot = 'slab';
    this.textureGalleries = new Map();
    for (const [slot, group] of Object.entries(groups)) {
      const tab = button(tabs, group.label, () => { this.textureSlot = slot; this.renderTextureGallery(); });
      tab.dataset.textureSlot = slot;
      const section = element(page, 'div', '', 'facility-layout-appearance-choices');
      const cards = element(section, 'div', '', 'facility-layout-material-gallery');
      const items = group.options.map(option => {
        const control = button(cards, '', () => { this.controls.chooseAppearanceOption('textures', slot, option.id); this.tick(); },
          'facility-layout-material-card');
        control.dataset.textureChoice = option.id;
        const preview = element(control, 'span', '', 'facility-layout-material-preview');
        preview.setAttribute('aria-hidden', 'true');
        element(control, 'strong', option.label);
        return {option, control, preview};
      });
      const customize = button(section, 'Ajustar acabado · ' + group.label, () => {
        this.showAppearanceTab('finishes', slot);
        this.finishColor.focus();
      }, 'facility-layout-primary');
      this.textureGalleries.set(slot, {tab, section, items, customize});
    }
  }

  texturePreview(preview, slot, option) {
    const c = this.controls;
    const finish = option.id === 'original' ? c.session.finishBase(c.site, slot, {id: 'original'}) :
      option.finish || FACILITY_DESIGNS.find(item => item.id === c.appearance)?.surfaces?.[slot] || c.session.finishBase(c.site, slot, {id: 'original'});
    const map = finish?.texture || (finish?.preset && materialSchema.getPreset(finish.preset).texture);
    preview.style.backgroundColor = finish?.color || '#657376';
    preview.style.backgroundImage = map ? 'url("' + map + '")' : '';
    preview.classList.toggle('has-map', Boolean(map));
  }

  renderTextureGallery() {
    const c = this.controls;
    if (!c.appearanceSlots.has(this.textureSlot)) {
      this.textureSlot = [...this.textureGalleries.keys()].find(slot => c.appearanceSlots.has(slot)) || this.textureSlot;
    }
    for (const [slot, gallery] of this.textureGalleries) {
      const available = c.appearanceSlots.has(slot);
      const active = slot === this.textureSlot;
      gallery.tab.disabled = c.busy || !available;
      gallery.tab.setAttribute('aria-pressed', String(active));
      gallery.section.hidden = !active || !available;
      if (gallery.section.hidden) continue;
      const selected = c.appearanceOption('textures', slot);
      for (const {option, control, preview} of gallery.items) {
        control.disabled = Boolean(c.busy || c.appearanceBlocked);
        control.setAttribute('aria-pressed', String(selected === option.id));
        this.texturePreview(preview, slot, option);
      }
      gallery.customize.disabled = Boolean(c.busy || c.appearanceBlocked);
    }
  }

  showAppearanceTab(section, slot = this.finishSlot) {
    this.controls?.session.cancelFinishPreview();
    this.appearanceTab = section;
    this.appearancePages.forEach((page, id) => { page.hidden = id !== section; });
    this.appearanceTabs.forEach((control, id) => control.setAttribute('aria-pressed',
      String(id === section && (!this.docked || this.showingAppearance))));
    if (section === 'finishes' && this.controls) {
      this.finishSlot = slot;
      this.renderFinishes();
    }
    if (section === 'textures' && this.docked && this.controls) this.renderTextureGallery();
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
    if (this.docked) {
      const label = element(colorActions, 'label', 'Color HEX');
      const hex = this.finishHex = element(label, 'input');
      hex.type = 'text'; hex.maxLength = 7; hex.spellcheck = false; hex.placeholder = '#RRGGBB';
      const commit = () => {
        const matched = /^#?([0-9a-f]{6})$/i.exec(hex.value.trim());
        hex.setCustomValidity(matched ? '' : 'Indica seis dígitos hexadecimales.');
        if (!matched) { hex.reportValidity(); return; }
        hex.value = '#' + matched[1].toLowerCase();
        this.controls.editFinish(this.finishSlot, 'color', hex.value);
        this.tick();
      };
      hex.addEventListener('input', () => hex.setCustomValidity(''));
      hex.addEventListener('change', commit);
      hex.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        }
      });
    }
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
      element(row, 'span', field.label + (this.docked ? ' · %' : ''));
      const output = element(row, 'output');
      const input = element(row, 'input');
      input.type = 'range'; input.min = field.min; input.max = field.max; input.step = this.docked ? .01 : field.step;
      input.dataset.finishField = field.key; input.setAttribute('aria-label', field.label);
      let numeric;
      if (this.docked) {
        numeric = element(row, 'input', '', 'facility-layout-finish-percent');
        numeric.type = 'number'; numeric.min = Math.round(field.min * 100); numeric.max = Math.round(field.max * 100); numeric.step = 1;
        numeric.setAttribute('aria-label', field.label + ' en porcentaje');
        row.replaceChild(numeric, output);
        numeric.addEventListener('change', () => {
          const value = numeric.valueAsNumber;
          if (Number.isFinite(value) && numeric.checkValidity()) this.controls.editFinish(this.finishSlot, field.key, value / 100);
          this.renderFinishes();
          this.tick();
        });
      }
      input.addEventListener('input', () => {
        this.controls.editFinish(this.finishSlot, field.key, input.valueAsNumber, true);
        if (numeric) numeric.value = Math.round(input.valueAsNumber * 100);
        else output.value = facilityFinishText(input.valueAsNumber);
      });
      input.addEventListener('change', () => { this.controls.editFinish(this.finishSlot, field.key, input.valueAsNumber); this.tick(); });
      return {field, input, output, numeric};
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
    if (this.finishHex) {
      this.finishHex.disabled = !enabled;
      if (this.dialog.ownerDocument.activeElement !== this.finishHex) {
        this.finishHex.value = this.finishColor.value;
        this.finishHex.setCustomValidity('');
      }
    }
    this.floorBlue.hidden = this.finishSlot !== 'slab';
    this.floorBlue.disabled = !enabled;
    this.floorBlue.setAttribute('aria-pressed', String(current.color === FACILITY_FLOOR_BLUE.color));
    this.resetTint.disabled = !enabled || !current.color;
    for (const {control, preset} of this.finishPresets) {
      control.disabled = !enabled;
      control.setAttribute('aria-pressed', String(c.isFinishPresetActive(this.finishSlot, preset)));
    }
    for (const {field, input, output, numeric} of this.finishRanges) {
      input.disabled = !enabled;
      input.value = c.finishValue(this.finishSlot, field);
      if (numeric) {
        numeric.disabled = !enabled;
        numeric.value = Math.round(input.valueAsNumber * 100);
        numeric.title = current[field.key] === undefined ? 'Valor base (%)' : 'Valor personalizado (%)';
      } else output.value = current[field.key] === undefined ? 'Base' : facilityFinishText(current[field.key]);
    }
    this.resetFinish.disabled = !enabled || !Object.keys(current).length;
  }

  showAppearance(open) {
    if (!this.controls) return;
    this.showingAppearance = open;
    this.controls.session.cancelFinishPreview();
    this.controls.cancelKeypad(this.keypadSource);
    this.controls.cancelConfirmation();
    if (this.docked) {
      this.dimensionsButton.setAttribute('aria-pressed', String(!open));
      this.appearanceTabs.forEach((button, key) => button.setAttribute('aria-pressed', String(open && key === this.appearanceTab)));
    } else {
      this.controls.session.runtime.ctx.facilityAppearanceOpen = open;
      this.dialog.classList.toggle('facility-layout-appearance', open);
      this.title.textContent = open ? 'Diseño de la instalación' : 'Plano de la instalación';
      this.dialog.setAttribute('aria-label', this.title.textContent);
      this.appearanceButton.textContent = open ? 'Volver al plano' : 'Cambiar instalación';
    }
    this.body.hidden = this.footer.hidden = open;
    this.appearancePanel.hidden = !open;
    this.shownVersion = null;
    this.tick();
    if (!this.docked && this.isOpen) {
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
    if (!this.controls.openKeypad(key, this.keypadSource)) return;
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
    this.controls.cancelKeypad(this.keypadSource);
    this.tick();
    this.keypadButtons[key]?.focus();
  }

  get isOpen() { return this.docked ? !this.dialog.hidden : this.dialog.open; }

  open() {
    if (this.isOpen) return;
    const runtime = this.runtime();
    const session = runtime?.document?.additions && facilityLayoutSession(runtime);
    if (!session?.roomId) { this.notify('Abre un escenario para consultar su plano.'); return; }
    this.controls = facilityLayoutControls(session);
    if (this.controls.keypad?.source !== this.keypadSource) this.controls.cancelKeypad();
    this.scope = session.scope(session.roomId);
    this.editing = session.editing;
    this.shownVersion = null;
    this.onOpen?.();
    if (this.docked) this.dialog.hidden = false;
    else this.dialog.showModal();
    this.tick();
    this.closeButton?.focus();
  }

  tick() {
    if (!this.isOpen || !this.controls) return;
    const {session} = this.controls;
    if (this.runtime() !== session.runtime || session.scope(session.roomId) !== this.scope || session.editing !== this.editing) {
      this.close();
      if (this.docked) this.open();
      return;
    }
    this.controls.sync();
    if (this.shownVersion !== this.controls.version) this.render();
  }

  edit(key, value) { this.controls.edit(key, value); this.tick(); }
  select(id) { this.controls.select(id); this.tick(); }

  previewMeasures() {
    if (!this.onPreview) return;
    const active = this.isOpen && !this.showingAppearance && this.previewToggle.checked && this.controls?.different;
    const proposal = active ? this.controls.proposal : null;
    this.onPreview(proposal?.bounds || null, Boolean(proposal?.issues.length));
  }

  render() {
    const {controls} = this, {site, current, draft, busy, blocked, proposal, confirming} = controls;
    const keypad = controls.keypad?.source === this.keypadSource && controls.keypad;
    this.shownVersion = controls.version;
    const [width, depth, height] = current ? facilityDimensions(current) : [];
    const [nextWidth, nextDepth, nextHeight] = proposal ? facilityDimensions(proposal.bounds) : [];
    const proposed = [nextWidth, nextDepth, nextHeight, nextWidth * nextDepth];
    [width, depth, height, width * depth].forEach((currentValue, index) => {
      const {value, delta} = this.measures[index], unit = index === 3 ? ' m²' : ' m';
      value.textContent = Number.isFinite(currentValue) ? formatFacilityMeasure(currentValue) + unit : '—';
      if (!delta) return;
      const difference = proposed[index] - currentValue;
      delta.hidden = !Number.isFinite(difference) || Math.abs(difference) < .0005;
      if (!delta.hidden) {
        delta.textContent = (difference > 0 ? '+' : '') + formatFacilityMeasure(difference) + unit;
        delta.dataset.direction = difference < 0 ? 'decrease' : 'increase';
      }
    });
    this.form.hidden = Boolean(blocked);
    this.form.disabled = Boolean(busy);
    this.keypadPanel.hidden = !keypad;
    this.numbers.hidden = this.anchors.hidden = Boolean(keypad);
    if (this.precision) this.precision.hidden = Boolean(keypad);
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
    this.cancelButton.disabled = Boolean(busy);
    if (this.closeButton) this.closeButton.disabled = Boolean(busy);
    if (this.appearanceButton) this.appearanceButton.disabled = Boolean(busy);
    if (this.dimensionsButton) this.dimensionsButton.disabled = Boolean(busy);
    this.appearanceTabs.forEach(control => { control.disabled = Boolean(busy); });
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
      if (preview && option) this.texturePreview(preview, slot, option);
    }
    this.designStatus.textContent = controls.appearanceError || controls.appearanceBlocked || 'Los cambios se ven al seleccionar cada opción.';
    if (this.appearanceTab === 'finishes') this.renderFinishes();
    if (this.appearanceTab === 'textures' && this.docked) this.renderTextureGallery();
    this.cancelButton.hidden = !confirming;
    this.applyButton.textContent = confirming ? 'Reiniciar y aplicar' : 'Aplicar medidas';
    this.applyButton.hidden = Boolean(blocked);
    this.applyButton.disabled = !controls.canApply;
    this.status.textContent = this.docked && !busy && !blocked && !controls.message && !controls.different ? '' : controls.status;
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
    if (this.focusObject) this.focusObject.hidden = !selection;
    this.draw();
    this.previewMeasures();
  }

  async apply() {
    const controls = this.controls, operation = controls.apply();
    this.tick();
    const changed = await operation;
    if (this.controls !== controls) return;
    this.tick();
    if (changed) {
      this.notify(controls.status);
      if (!this.docked) this.close();
    }
  }

  draw() {
    if (!this.isOpen || !this.controls?.site) return;
    const canvas = this.canvas, context = canvas.getContext('2d');
    const {width, height} = canvas.getBoundingClientRect();
    if (!context || width < 1 || height < 1) return;
    const pixelRatio = Math.min(2, canvas.ownerDocument.defaultView.devicePixelRatio || 1);
    canvas.width = Math.ceil(width * pixelRatio); canvas.height = Math.ceil(height * pixelRatio);
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    const {regions, perimeterChanged} = drawFacilityMap(context, width, height, this.controls, {precision: true});
    this.hitRegions = regions;
    this.currentLegend.hidden = !perimeterChanged;
  }

  close() {
    if (!this.isOpen) return;
    if (this.docked) {
      this.dialog.hidden = true;
      this.finishClose();
    } else this.dialog.close();
  }

  finishClose() {
    if (!this.controls) return;
    if (!this.docked && this.showingAppearance) this.showAppearance(false);
    this.controls.session.cancelFinishPreview();
    this.controls.cancelConfirmation();
    this.controls.cancelKeypad(this.keypadSource);
    this.controls = null;
    this.onPreview?.(null);
    this.onClose?.();
  }

  dispose() {
    this.observer.disconnect();
    this.close();
    this.finishClose();
    this.dialog.remove();
  }
}
