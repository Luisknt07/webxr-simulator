import {STUDY_SCENES} from '../../../../modules/logistica-industrial/scenarios/StudySceneCatalog.js';

const element = (tag, text, parent, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; if (parent) parent.appendChild(node); return node; };

/** A creation choice precedes any scene mutation. All builders remain owned by
 * StudioTools, so cancellation never creates a room or writes a project. */
export default class SceneCreationDialog {
  constructor(editor) { this.editor = editor; this.pending = null; }
  request(options = {}) {
    if (this.pending) return this.pending;
    const editor = this.editor, previous = document.activeElement;
    const dialog = element('dialog', undefined, editor.ui, 'ed-scene-create'); this.dialog = dialog;
    dialog.setAttribute('aria-label', 'Crear escenario');
    const form = element('form', undefined, dialog);
    const isProject = options.mode === 'project';
    element('h2', isProject ? 'Crear proyecto' : 'Crear escenario', form); element('p', isProject ? 'Elige el primer escenario del nuevo proyecto. Tu proyecto actual conserva sus cambios.' : 'Elige cómo empezar. Cada opción crea un nivel independiente dentro del proyecto actual.', form, 'ed-hint');
    const field = element('label', isProject ? 'Nombre del proyecto' : 'Nombre del escenario', form), name = element('input', undefined, field); name.type = 'text'; name.maxLength = isProject ? 120 : 160; name.value = options.name || (isProject ? 'Nuevo proyecto' : 'Nuevo escenario'); name.required = true;
    const available=editor.ctx?.studio?.client?.capabilities?.modules;
    const current=editor.currentProject?.moduleId || editor.projectModules?.activeModuleId;
    let sector;
    if(isProject && available?.length){
      sector=element('select',undefined,element('label','Módulo del proyecto',form));
      for(const module of available)element('option',module.name,sector).value=module.id;
      const preferred=options.scanner?'sector.tourism':current;
      if(available.some(row=>row.id===preferred))sector.value=preferred;
    }
    const choices = element('div', undefined, form, 'ed-scene-create-choices'); let kind = isProject && options.scanner ? 'scanner' : 'empty'; const controls = new Map();
    const kinds = [['empty', 'Vacío', 'Suelo, cielo, iluminación y punto de entrada listos para configurar.'], ['template', 'Desde una plantilla', isProject ? 'Parte de la Sala principal o de un ejemplo incluido.' : 'Una línea funcional incluida o una plantilla guardada en este proyecto.'], ['guided', 'Con guía', 'Describe el proceso y revisa una propuesta antes de construirlo.']];
    if (isProject) {
      choices.classList.add('ed-project-choices');
      kinds.push(['scanner', 'Escáner 3D', 'Prueba la cámara del móvil o una cámara USB. Genera una nube de puntos a partir de fotos o vídeo.']);
    }
    kinds.forEach(([id, title, description]) => {
      const button = element('button', undefined, choices, 'ed-scene-create-choice'); button.type = 'button'; button.setAttribute('aria-pressed', String(id === kind));
      element('strong', title, button); element('span', description, button); controls.set(id, button);
      button.addEventListener('click', () => { kind = id; render(); });
    });
    const templateField = element('label', 'Plantilla de inicio', form), template = element('select', undefined, templateField);
    let gallery, lobby;
    if (isProject) {
      if (sector) lobby=element('option','Lobby del módulo',template);
      if (lobby) lobby.value='module:lobby';
      gallery = element('optgroup', undefined, template); gallery.label = 'Experiencias originales';
      element('option', 'Sala principal con portales', gallery).value = 'original:hall';
    }
    const included = element('optgroup', undefined, template); included.label = 'Ejemplos incluidos';
    STUDY_SCENES.forEach(scene => { const option = element('option', scene.family + ' · ' + scene.title, included); option.value = 'included:' + scene.id; });
    const saved = isProject ? [] : editor.document.studio && editor.document.studio.templates || [];
    if (saved.length) { const group = element('optgroup', undefined, template); group.label = 'Plantillas de este proyecto'; saved.forEach(item => { const option = element('option', item.name, group); option.value = 'saved:' + item.id; }); }
    const description = element('p', '', form, 'ed-scene-create-description');
    const error = element('p', '', form, 'ed-error'); error.hidden = true; error.setAttribute('role', 'alert');
    const actions = element('div', undefined, form, 'ed-scene-create-actions'), cancel = element('button', 'Cancelar', actions), submit = element('button', 'Crear escenario', actions, 'primary'); cancel.type = 'button'; submit.type = 'submit';
    let resolve; this.pending = new Promise(done => { resolve = done; });
    const finish = value => { if (!this.pending) return; this.pending = null; if (dialog.open && dialog.close) dialog.close(); dialog.remove(); this.dialog = null; if (previous && previous.isConnected !== false && previous.focus) previous.focus(); resolve(value); };
    this.cancel = () => finish(null);
    const render = () => {
      const moduleId=sector?.value || current;
      const industry=!moduleId || moduleId==='sector.logistics-industrial';
      const tourism=!moduleId || moduleId==='sector.tourism';
      const module=available?.find(row=>row.id===moduleId);
      if(lobby) {
        lobby.textContent='Lobby de '+module?.name;
        lobby.disabled=lobby.hidden=!module?.lobby;
      }
      if(gallery)gallery.disabled=gallery.hidden=!tourism;
      included.disabled=included.hidden=!industry;
      if(template.selectedOptions?.[0]?.parentNode?.disabled || template.selectedOptions?.[0]?.disabled || !template.value)
        template.value=lobby && !lobby.disabled?'module:lobby':isProject && tourism?'original:hall':industry?'included:'+STUDY_SCENES[0]?.id:saved.length?'saved:'+saved[0].id:'';
      if(controls.has('scanner'))controls.get('scanner').hidden=!tourism;
      controls.get('guided').hidden=!industry;
      controls.get('template').hidden=!(industry || lobby && !lobby.disabled || isProject && tourism || saved.length);
      if(controls.get(kind)?.hidden)kind='empty';
      controls.forEach((button, id) => button.setAttribute('aria-pressed', String(id === kind))); templateField.hidden = kind !== 'template';
      const definition = STUDY_SCENES.find(scene => 'included:' + scene.id === template.value), custom = saved.find(item => 'saved:' + item.id === template.value);
      const templateDescription = template.value === 'module:lobby' ? 'Crea una sala independiente. Al reproducirla tendrás los portales de '+module?.name+'.' : template.value === 'original:hall' ? 'Crea una copia de la Sala principal guardada, con sus funciones y portales. Puedes modificarla y añadir niveles a tu proyecto.' : definition ? definition.description : custom ? 'Se conservan las propiedades, funciones y vínculos internos de «' + custom.name + '».' : '';
      if (kind === 'scanner') {
        description.textContent = 'Se creará un proyecto independiente. La cámara permanecerá apagada hasta que pulses Activar cámara.';
        submit.textContent = 'Crear y abrir escáner';
        return;
      }
      description.textContent = kind === 'template' ? templateDescription : kind === 'guided' ? 'La guía se abrirá en el nuevo escenario. La propuesta siempre se puede revisar antes de aplicarla.' : isProject ? 'Podrás editar las instalaciones, añadir contenido e importar tus propios modelos.' : 'Un espacio preparado para añadir tus propios equipos. Puedes deshacer la creación completa.';
      submit.textContent = kind === 'guided' ? 'Crear y abrir la guía' : kind === 'template' ? 'Crear desde plantilla' : isProject ? 'Crear proyecto vacío' : 'Crear escenario vacío';
    };
    sector?.addEventListener('change',render);
    template.addEventListener('change', render); cancel.addEventListener('click', this.cancel);
    form.addEventListener('submit', event => { event.preventDefault(); const value = name.value.trim(); if (!value || value.length > name.maxLength) { error.textContent = 'Escribe un nombre de hasta ' + name.maxLength + ' caracteres.'; error.hidden = false; name.focus(); return; } finish({kind, ...(sector?{moduleId:sector.value}:{}), name: value, templateId: kind === 'template' ? template.value : null}); });
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.cancel(); });
    dialog.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Escape') { event.preventDefault(); this.cancel(); } });
    editor.clearNavigation(); render(); if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); if (options.scanner) submit.focus(); else { name.focus(); name.select(); } return this.pending;
  }
  dispose() { if (this.cancel) this.cancel(); }
}
