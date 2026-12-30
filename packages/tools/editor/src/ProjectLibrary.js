let nextDialogId = 0;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className) {
  const node = element('button', 'ed-project-button' + (className ? ' ' + className : ''), text);
  node.type = 'button';
  return node;
}

function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

function timestamp(record, key) {
  return record[key + 'At'] || record[key + '_at'];
}

function dateLabel(value) {
  if (!value) return 'Sin fecha';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Sin fecha';
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guayaquil'
  }).format(date);
}

function revisionNumber(record) {
  return record.revision !== undefined ? record.revision : record.version;
}

/** A project picker independent from the WebXR renderer and scene controls. */
export default class ProjectLibrary {
  moduleNames(project) {
    return (project.moduleIds || [project.moduleId]).filter(Boolean).map(id=>this.callbacks.moduleName?.(id) || id);
  }
  constructor(client, callbacks = {}) {
    this.client = client;
    this.callbacks = callbacks;
    this.projects = [];
    this.collection = 'saved';
    this.selected = null;
    this.busy = false;
    this.loading = false;
    this.generation = 0;
    this.selectionGeneration = 0;
    this.idPrefix = 'ed-project-library-' + (++nextDialogId);
    this.build();
  }

  build() {
    const prefix = this.idPrefix;
    this.overlay = element('div', 'ed-project-overlay');
    this.overlay.hidden = true;
    this.dialog = element('section', 'ed-project-dialog');
    this.dialog.setAttribute('role', 'dialog');
    this.dialog.setAttribute('aria-modal', 'true');
    this.dialog.setAttribute('aria-labelledby', prefix + '-title');
    this.dialog.setAttribute('aria-describedby', prefix + '-description');
    this.dialog.tabIndex = -1;

    const header = element('header', 'ed-project-header');
    const heading = element('div');
    const title = element('h2', '', 'Proyectos y niveles');
    title.id = prefix + '-title';
    const description = element('p', '', 'Selecciona un proyecto y abre uno de sus niveles guardados.');
    description.id = prefix + '-description';
    heading.appendChild(title);
    heading.appendChild(description);
    this.closeButton = button('Cerrar');
    this.closeButton.addEventListener('click', () => { if (!this.busy) this.close(); });
    header.appendChild(heading);
    header.appendChild(this.closeButton);

    this.feedback = element('div', 'ed-project-feedback');
    this.feedback.hidden = true;
    this.feedback.setAttribute('role', 'alert');
    this.feedbackText = element('span');
    this.retryButton = button('Reintentar');
    this.retryButton.hidden = true;
    this.retryButton.addEventListener('click', () => { if (this.retry) this.retry(); });
    this.feedback.appendChild(this.feedbackText);
    this.feedback.appendChild(this.retryButton);

    const content = element('div', 'ed-project-content');
    const browser = element('section', 'ed-project-browser');
    browser.setAttribute('aria-label', 'Biblioteca de proyectos');
    const searchField = element('label', 'ed-project-field', 'Buscar proyecto');
    this.search = element('input');
    this.search.type = 'search';
    this.search.placeholder = 'Nombre del proyecto';
    this.search.addEventListener('input', () => this.renderList());
    searchField.appendChild(this.search);
    const listHead = element('div', 'ed-project-list-head');
    this.listStatus = element('span');
    this.listStatus.setAttribute('role', 'status');
    this.refreshButton = button('Actualizar');
    this.refreshButton.addEventListener('click', () => this.collection === 'examples' ? this.loadExamples() : this.loadProjects());
    listHead.appendChild(this.listStatus);
    listHead.appendChild(this.refreshButton);
    this.list = element('ul', 'ed-project-list');
    this.list.setAttribute('aria-label', 'Proyectos guardados');
    if (this.callbacks.listExamples) {
      const groups = element('div', 'ed-project-list-head ed-project-collections');
      this.collectionButtons = [];
      const collections = [['saved','Guardados'],['rooms','Salas'],['examples','Escenarios incluidos']];
      if (this.client.listModuleProjects) collections.splice(1,0,['modular','Modulares']);
      for (const [key, label] of collections) {
        const choice = button(label);
        choice.setAttribute('aria-pressed', String(key === this.collection));
        choice.addEventListener('click', () => {
          if (this.busy) return;
          const reload = key === 'modular' || this.collection === 'modular' || this.loading || this.collection === 'examples';
          this.generation++; this.loading = false;
          this.refreshButton.disabled = false;
          this.list.setAttribute('aria-busy', 'false');
          this.collection = key; this.selected = null; this.selectionGeneration++;
          if (this.controls) this.controls.hidden = key === 'examples';
          if (this.moduleForm) this.moduleForm.hidden = key !== 'modular';
          if (reload) this.projects = [];
          this.clearError(); this.renderDetails(); this.renderList();
          this.collectionButtons.forEach(([id, item]) => item.setAttribute('aria-pressed',String(id === key)));
          if(key === 'examples' && !this.examples) this.loadExamples();
          if(reload && key !== 'examples') this.loadProjects();
        });
        this.collectionButtons.push([key, choice]); groups.appendChild(choice);
      }
      browser.appendChild(groups);
    }
    browser.appendChild(searchField);
    if (this.client.manageProject) {
      this.controls = element('label','ed-project-filter');
      this.showHidden = element('input'); this.showHidden.type = 'checkbox';
      this.showHidden.addEventListener('change', () => this.loadProjects());
      this.controls.appendChild(this.showHidden);
      this.controls.appendChild(element('span','','Incluir ocultos'));
      browser.appendChild(this.controls);
      this.moduleForm = element('div','ed-project-module-form');
      this.moduleForm.hidden = true;
      browser.appendChild(this.moduleForm);
    }
    browser.appendChild(listHead);
    browser.appendChild(this.list);
    this.details = element('section', 'ed-project-details');
    this.details.setAttribute('aria-label', 'Detalles y versiones del proyecto');
    content.appendChild(browser);
    content.appendChild(this.details);

    const forms = element('div', 'ed-project-forms');
    const create = this.nameForm('Crear proyecto', 'Nombre del proyecto', 'Mi escenario', 'Crear', name => this.callbacks.onNew(name));
    const copy = this.nameForm('Guardar una copia del escenario actual', 'Nombre de la copia', 'Copia de mi escenario', 'Guardar copia', name => this.callbacks.onSaveAs(name));
    this.createName = create.input;
    this.copyName = copy.input;
    forms.appendChild(create.form);
    forms.appendChild(copy.form);

    this.progress = element('p', 'ed-project-progress');
    this.progress.setAttribute('role', 'status');
    this.progress.hidden = true;
    this.dialog.appendChild(header);
    this.dialog.appendChild(this.feedback);
    this.dialog.appendChild(content);
    this.dialog.appendChild(forms);
    this.dialog.appendChild(this.progress);
    this.overlay.appendChild(this.dialog);
    this.overlay.addEventListener('mousedown', event => {
      if (event.target === this.overlay && !this.busy) this.close();
    });
    this.overlay.addEventListener('keydown', event => this.onKey(event));
    document.body.appendChild(this.overlay);
    this.renderDetails();
  }

  nameForm(title, label, placeholder, submitLabel, action) {
    const form = element('form', 'ed-project-name-form');
    form.appendChild(element('h3', '', title));
    const field = element('label', 'ed-project-field', label);
    const input = element('input');
    input.type = 'text';
    input.required = true;
    input.maxLength = 120;
    input.placeholder = placeholder;
    input.autocomplete = 'off';
    field.appendChild(input);
    const submit = button(submitLabel, 'primary');
    submit.type = 'submit';
    form.appendChild(field);
    form.appendChild(submit);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      this.runAction(() => action(name), 'Guardando proyecto…');
    });
    return { form, input };
  }

  async openModule(id) {
    this.collection='modular';
    this.selected={id};
    this.collectionButtons.forEach(([key,button])=>button.setAttribute('aria-pressed',String(key==='modular')));
    if(this.moduleForm)this.moduleForm.hidden=false;
    await this.open();
    if(!this.selected)this.showError(Error('Este proyecto ya no está disponible.'));
  }

  async open(mode = 'projects') {
    if (this.overlay.hidden) this.previousFocus = document.activeElement;
    this.overlay.hidden = false;
    this.mode = mode;
    this.clearError();
    (mode === 'saveAs' ? this.copyName : this.search).focus();
    if (mode === 'saveAs') this.copyName.select();
    this.examples = null;
    await this.loadProjects();
    if(this.collection === 'examples' && !this.overlay.hidden) await this.loadExamples();
  }

  close() {
    this.generation++;
    this.selectionGeneration++;
    this.overlay.hidden = true;
    if (this.previousFocus && this.previousFocus.isConnected !== false) this.previousFocus.focus();
  }

  async loadProjects() {
    if (this.busy) return;
    const generation = ++this.generation;
    this.selectionGeneration++;
    this.loading = true;
    this.clearError();
    this.refreshButton.disabled = true;
    this.listStatus.textContent = 'Cargando proyectos…';
    this.list.setAttribute('aria-busy', 'true');
    try {
      const modular = this.collection === 'modular';
      const includeHidden = !!this.showHidden?.checked;
      const projects = modular ? await this.client.listModuleProjects(includeHidden) : await this.client.listProjects(includeHidden);
      if (modular && generation === this.generation && !this.overlay.hidden) {
        const templates = await this.client.moduleTemplates();
        if (generation === this.generation && !this.overlay.hidden) this.renderModuleForm(templates);
      }
      if (generation !== this.generation || this.overlay.hidden) return;
      this.projects = projects;
      const current = this.callbacks.getCurrentProject && this.callbacks.getCurrentProject();
      const selectedId = this.selected && this.selected.id || current && current.id;
      this.selected = this.filteredCollection().find(project => project.id === selectedId) || null;
      this.loading = false;
      this.renderList();
      if (this.selected) await this.selectProject(this.selected);
      else this.renderDetails();
    } catch (error) {
      if (generation !== this.generation || this.overlay.hidden) return;
      this.listStatus.textContent = 'No se pudo cargar la biblioteca.';
      this.showError(error, () => this.loadProjects());
    } finally {
      if (generation === this.generation) {
        this.loading = false;
        this.refreshButton.disabled = this.busy;
        this.list.setAttribute('aria-busy', 'false');
      }
    }
  }

  async loadExamples() {
    const generation = this.generation;
    try {
      const {entries} = await this.callbacks.listExamples();
      if (generation !== this.generation || this.overlay.hidden) return;
      this.examples = entries.map(entry => ({id:'catalog:'+entry.scene.id, name:entry.scene.name, entry}));
      if (this.collection === 'examples') this.renderList();
    } catch(error) {
      if (generation === this.generation && this.collection === 'examples' && !this.overlay.hidden) this.showError(error, () => this.loadExamples());
    }
  }

  filteredCollection() {
    if (this.collection === 'modular') return this.projects.filter(project=>project.modular);
    if (!this.callbacks.listExamples) return this.projects;
    if (this.collection === 'examples') return this.examples || [];
    return this.projects.filter(project => (project.roomTemplate === true || / · sala grupal$/i.test(project.name)) === (this.collection === 'rooms'));
  }

  renderList() {
    clear(this.list);
    const query = this.search.value.trim().toLocaleLowerCase('es');
    const projects = this.filteredCollection().filter(project => [project.name,project.moduleId,...this.moduleNames(project)].join(' ').toLocaleLowerCase('es').includes(query));
    this.listStatus.textContent = this.loading ? 'Cargando proyectos…' : projects.length + (projects.length === 1 ? ' proyecto' : ' proyectos');
    if (!projects.length) {
      this.list.appendChild(element('li', 'ed-project-empty', this.loading ? 'Cargando…' : query ? 'No hay proyectos con ese nombre.' : 'Aún no hay proyectos. Crea uno o guarda una copia del escenario actual.'));
    }
    projects.forEach(project => {
      const item = element('li');
      const selected = !!this.selected && this.selected.id === project.id;
      const select = button('', 'ed-project-card' + (selected ? ' selected' : ''));
      select.setAttribute('data-project-id', project.id);
      select.setAttribute('aria-pressed', String(selected));
      select.disabled = this.busy;
      select.appendChild(element('strong', '', project.name));
      const badges = [project.locked && 'Bloqueado', project.hidden && 'Oculto', ...this.moduleNames(project)].filter(Boolean);
      if (badges.length) select.appendChild(element('span','ed-project-flags',badges.join(' · ')));
      const current = this.callbacks.getCurrentProject && this.callbacks.getCurrentProject();
      if (current && current.id === project.id) select.appendChild(element('span', 'ed-project-current-label', 'Proyecto abierto'));
      select.appendChild(element('span', '', project.entry ? project.entry.scene.collection || 'Escenario incluido' : dateLabel(timestamp(project, 'updated')) + (this.collection === 'rooms' ? ' · '+project.id.slice(0,8) : '')));
      select.addEventListener('click', () => this.selectProject(project));
      item.appendChild(select);
      this.list.appendChild(item);
    });
  }

  renderLobbyLinks(project,links) {
    const panel=element('section','ed-project-levels');
    panel.appendChild(element('h4','','Portales del lobby'));
    const targets=this.projects.filter(p=>p.id!==project.id && !p.hidden && !p.catalogOriginal && p.moduleId===project.moduleId);
    const controls=links.map((target,index)=>{
      const label=element('label','ed-project-field','Portal '+(index+1));
      const input=element('select');
      input.add(new Option('Configuración original',''));
      for(const row of targets)input.add(new Option(row.name,row.id));
      if(target && !targets.some(row=>row.id===target))input.add(new Option('Destino no disponible',target));
      input.value=target||'';
      label.appendChild(input);panel.appendChild(label);
      return input;
    });
    const apply=button('Aplicar portales');
    const message=element('p','ed-project-hint','Estas puertas abren otros proyectos del módulo. Para conectar niveles del mismo proyecto, añade un portal azul desde la biblioteca.');
    message.setAttribute('role','status');
    apply.onclick=()=>{
      if(this.busy)return;
      try{
        this.callbacks.setLobbyLinks(project.id,controls.map(input=>input.value||null));
        message.textContent='Portales actualizados. Guarda el proyecto para conservarlos.';
      }catch(error){message.textContent=error.message;}
    };
    panel.appendChild(apply);panel.appendChild(message);
    this.details.appendChild(panel);
  }

  renderDetails() {
    clear(this.details);
    this.revisionSelect = null;
    this.versionButton = null;
    this.revisionCount = 0;
    if (!this.selected) {
      this.details.appendChild(element('p', 'ed-project-empty', 'Selecciona un proyecto para abrirlo o recuperar una versión anterior.'));
      return;
    }
    const project = this.selected;
    this.details.appendChild(element('h3', 'ed-project-name', project.name));
    if (project.entry) {
      const {scene} = project.entry;
      this.details.appendChild(element('p','ed-project-hint',[scene.collection,scene.description].filter(Boolean).join(' · ')));
      const open = button('Abrir escenario','primary');
      open.addEventListener('click', () => this.runAction(() => this.callbacks.openExample(project.entry),'Abriendo escenario…'));
      this.details.appendChild(open);
      return;
    }
    const metadata = element('dl', 'ed-project-metadata');
    [['Creado', dateLabel(timestamp(project, 'created'))], ['Último guardado', dateLabel(timestamp(project, 'updated'))]].forEach(pair => {
      metadata.appendChild(element('dt', '', pair[0]));
      metadata.appendChild(element('dd', '', pair[1]));
    });
    this.details.appendChild(metadata);
    if (project.canManage && this.client.manageProject) this.renderManagement(project);
    if (project.modular) {
      this.details.appendChild(element('p','ed-project-hint','Módulos incluidos · ' + (this.moduleNames(project).join(', ') || 'Núcleo')));
      const download = button('Descargar proyecto y estado','primary');
      download.addEventListener('click', () => this.runAction(async () => {
        const data = await this.client.moduleProject(project.id);
        const file = new Blob([JSON.stringify({format:'smarttwin.project-session',version:1,project:data.document,state:data.moduleState},null,2)],{type:'application/json'});
        const link = element('a'); link.href = URL.createObjectURL(file); link.download = 'proyecto-' + data.id + '.json';
        try {link.click();} finally {setTimeout(()=>URL.revokeObjectURL(link.href),1000);}
        return false;
      },'Preparando proyecto…'));
      this.details.appendChild(download);
      this.details.appendChild(element('p','ed-project-hint','Abre el archivo en el visor modular que incluye sus funciones. Los cambios de esta biblioteca afectan solo a tu copia guardada.'));
      return;
    }
    const storage=project.storage;if(storage&&storage.relativePath){const location=element('p','ed-project-hint');location.appendChild(element('strong','','Carpeta en datos del servidor: '));location.appendChild(element('code','',storage.relativePath+'/Content'));this.details.appendChild(location);}
    const open = button('Abrir proyecto', 'primary');
    open.addEventListener('click', () => this.openProject(project.id));
    open.disabled = this.busy;
    this.details.appendChild(open);
    if(this.callbacks.getCurrentProject?.()?.id===project.id && this.callbacks.lobbyLinks?.()){
      this.renderLobbyLinks(project,this.callbacks.lobbyLinks());
    }
    this.levelList = null;
    if (this.callbacks.listLevels) {
      const levels = element('section', 'ed-project-levels');
      levels.appendChild(element('h4', '', 'Niveles de este proyecto'));
      this.levelList = element('div', 'ed-project-level-list');
      this.levelStatus = element('p', 'ed-project-hint', 'Cargando niveles…');
      this.levelStatus.setAttribute('role', 'status');
      levels.appendChild(this.levelStatus); levels.appendChild(this.levelList); this.details.appendChild(levels);
    }
    const versions = element('div', 'ed-project-versions');
    const label = element('label', 'ed-project-field', 'Historial de versiones');
    this.revisionSelect = element('select');
    this.revisionSelect.disabled = true;
    const current = element('option', '', 'Versión actual');
    current.value = '';
    this.revisionSelect.appendChild(current);
    this.revisionSelect.addEventListener('change', () => {
      this.versionButton.disabled = this.busy || !this.revisionSelect.value;
    });
    label.appendChild(this.revisionSelect);
    this.revisionStatus = element('p', 'ed-project-hint', 'Cargando versiones…');
    this.revisionStatus.setAttribute('role', 'status');
    this.versionButton = button('Abrir versión');
    this.versionButton.disabled = true;
    this.versionButton.addEventListener('click', () => {
      if (this.revisionSelect.value) this.openProject(project.id, Number(this.revisionSelect.value));
    });
    versions.appendChild(label);
    versions.appendChild(this.revisionStatus);
    versions.appendChild(this.versionButton);
    this.details.appendChild(versions);
  }

  async selectProject(project) {
    if (this.busy) return;
    const selectionGeneration = ++this.selectionGeneration;
    this.selected = project;
    this.clearError();
    this.renderList();
    this.renderDetails();
    if(project.entry) return;
    if(project.modular) {
      try {
        const saved = await this.client.moduleProject(project.id);
        if (selectionGeneration !== this.selectionGeneration || this.overlay.hidden) return;
        if (saved.revision !== project.revision || saved.controlVersion !== project.controlVersion) {
          this.showError(Error('El proyecto cambió. Actualiza la biblioteca.'), () => this.loadProjects());
          return;
        }
        this.renderEntities(project,saved.document.entities);
      } catch(error) {
        if (selectionGeneration === this.selectionGeneration && !this.overlay.hidden) this.showError(error,()=>this.loadProjects());
      }
      return;
    }
    const tasks = await Promise.allSettled([
      this.client.listRevisions(project.id),
      this.callbacks.listLevels ? this.client.getProject(project.id).then(value => this.callbacks.listLevels(value)) : Promise.resolve(null)
    ]);
    if (selectionGeneration !== this.selectionGeneration || this.overlay.hidden) return;
    if (tasks[0].status === 'fulfilled') {
      const revisions = tasks[0].value;
      revisions.forEach(revision => {
        const number = revisionNumber(revision);
        const option = element('option', '', 'Versión ' + number + ' · ' + dateLabel(timestamp(revision, 'created')));
        option.value = String(number);
        this.revisionSelect.appendChild(option);
      });
      this.revisionCount = revisions.length;
      this.revisionStatus.textContent = revisions.length + (revisions.length === 1 ? ' versión guardada.' : ' versiones guardadas.') + ' Abrir una versión no borra el historial.';
      this.revisionSelect.disabled = this.busy || !revisions.length;
    } else {
      this.revisionStatus.textContent = 'El historial no está disponible. Puedes abrir la versión actual.';
      this.showError(tasks[0].reason, () => this.selectProject(project));
    }
    if (this.callbacks.listLevels && tasks[1].status === 'fulfilled') {
      const levels = tasks[1].value;
      this.levelStatus.textContent = levels.length + ' niveles · abrir un nivel cambia al proyecto seleccionado.';
      levels.forEach(level => {
        const open = button(level.name + (level.initial ? ' · inicial' : ''), 'ed-project-level');
        open.setAttribute('data-room-id', level.id);
        open.setAttribute('aria-label', 'Abrir nivel ' + level.name + ' de ' + project.name);
        open.disabled = this.busy;
        open.addEventListener('click', () => this.openProject(project.id, undefined, level.id));
        this.levelList.appendChild(open);
      });
    } else if (this.callbacks.listLevels) {
      this.levelStatus.textContent = 'No se pudieron consultar los niveles. Puedes reintentar o abrir el proyecto.';
      this.showError(tasks[1].reason, () => this.selectProject(project));
    }
  }

  renderEntities(project,entities) {
    const panel = element('section','ed-project-entities');
    this.details.appendChild(panel);
    panel.appendChild(element('h4','','Objetos del proyecto · '+entities.length));
    if (!entities.length) {
      panel.appendChild(element('p','ed-project-hint','Este proyecto no contiene objetos de datos. Los objetos 3D de cada escenario se gestionan en el Inspector.'));
      return;
    }
    const select = element('select'), actions = element('div','ed-project-management');
    select.setAttribute('aria-label','Objeto del proyecto modular');
    for (const entity of entities) {
      const option = element('option','',entity.id+(entity.locked?' · Bloqueado':'')+(entity.visible===false?' · Oculto':''));
      option.value=entity.id; select.appendChild(option);
    }
    if (this.lastEntity?.projectId===project.id && entities.some(item=>item.id===this.lastEntity.id)) select.value=this.lastEntity.id;
    const render = () => {
      clear(actions);
      const entity=entities[select.selectedIndex];
      if (!entity || !project.canManage) return;
      const add=(title,action)=>{
        const node=button(title,action==='remove'?'danger':'');
        node.disabled=project.locked || (!!entity.locked && action!=='unlock');
        node.addEventListener('click',async()=>{
          if (this.busy || this.selected!==project) return;
          if (action==='remove' && !window.confirm('¿Eliminar el objeto «'+entity.id+'» y sus componentes de esta copia?')) return;
          this.lastEntity={projectId:project.id,id:entity.id};
          this.clearError(); this.setBusy(true,'Actualizando objeto…');
          try {await this.client.editModuleEntity(project,entity.id,action);}
          catch(error) {this.showError(error,()=>this.loadProjects());return;}
          finally {this.setBusy(false);}
          if (!this.overlay.hidden) await this.loadProjects();
        });
        actions.appendChild(node);
      };
      add(entity.locked?'Desbloquear objeto':'Bloquear objeto',entity.locked?'unlock':'lock');
      add(entity.visible===false?'Mostrar objeto':'Ocultar objeto',entity.visible===false?'show':'hide');
      add('Eliminar objeto','remove');
    };
    select.addEventListener('change',render);
    panel.appendChild(select); panel.appendChild(actions); render();
  }

  renderModuleForm(templates) {
    const area = this.moduleForm; clear(area);
    const select = element('select'), name = element('input');
    select.setAttribute('aria-label','Plantilla del módulo');
    templates.forEach(({name}, index) => { const option = element('option','',name); option.value = String(index); select.appendChild(option); });
    name.placeholder = 'Nombre de tu copia'; name.maxLength = 120; name.setAttribute('aria-label','Nombre del proyecto modular');
    const save = async (title, document, state) => {
      if(this.busy) return;
      this.clearError(); this.setBusy(true,'Guardando copia…');
      let project;
      try {project = await this.client.createModuleProject(name.value.trim() || title,document,state);}
      catch (error) {this.showError(error);}
      finally {this.setBusy(false);}
      if(project && !this.overlay.hidden) {this.selected=project; this.search.value=''; await this.loadProjects();}
    };
    const create = button('Crear copia','primary');
    create.addEventListener('click',()=>{const template=templates[select.selectedIndex]; if(template)save(template.name,template.document);});
    const upload = element('input'); upload.type='file'; upload.accept='.json'; upload.hidden=true;
    const load = button('Importar JSON'); load.addEventListener('click',()=>upload.click());
    upload.addEventListener('change',async()=>{
      const file=upload.files[0]; if(!file)return;
      const generation=this.generation;
      try {
        if(file.size>16*1024*1024)throw Error('El archivo supera 16 MiB.');
        const value=JSON.parse(await file.text());
        if(generation!==this.generation||this.overlay.hidden)return;
        const session=value?.format==='smarttwin.project-session' && value.version===1;
        if((session?value.project:value)?.format!=='smarttwin.project')throw Error('Selecciona un proyecto modular o una sesión compatible.');
        await save(file.name.replace(/\.json$/i,''),session?value.project:value,session?value.state:undefined);
      } catch(error) {this.showError(error);} finally {upload.value='';}
    });
    for (const node of [select,name,create,load,upload]) area.appendChild(node);
  }

  renderManagement(project) {
    const controls=element('div','ed-project-management');
    const current=!project.modular && this.callbacks.getCurrentProject?.()?.id===project.id;
    const change=async patch=>{
      if(this.busy || this.selected!==project)return;
      if(patch===null && !window.confirm('¿Eliminar «'+project.name+'» y sus versiones guardadas? Esta acción es permanente.'))return;
      this.clearError(); this.setBusy(true,'Actualizando biblioteca…');
      let response;
      try {response=await this.client.manageProject(project,patch);}
      catch(error){this.showError(error);}
      finally{this.setBusy(false);}
      if(!response || this.overlay.hidden)return;
      if(patch===null)this.selected=null;
      await this.loadProjects();
      if(response.storageWarning)this.showError(Error('La copia se eliminó de la biblioteca. Se conservaron archivos en el almacenamiento.'));
    };
    const add=(text,patch,disabled=false)=>{
      const node=button(text,patch===null?'danger':'');node.disabled=disabled;
      node.addEventListener('click',()=>change(patch));controls.appendChild(node);
    };
    add(project.locked?'Desbloquear':'Bloquear',{locked:!project.locked},current&&!project.locked);
    add(project.hidden?'Mostrar':'Ocultar',{hidden:!project.hidden});
    add('Eliminar',null,current||project.locked);
    this.details.appendChild(controls);
    const hint=current ? 'Para bloquear o eliminar la copia abierta, guarda tus cambios y abre otro proyecto.'
      : project.locked ? 'Solo lectura. Desbloquea para editar o eliminar.' : 'Ocultar lo retira de la lista habitual. Recupéralo en Incluir ocultos.';
    this.details.appendChild(element('p','ed-project-hint',hint));
  }

  openProject(id, revision, roomId) {
    return this.runAction(async () => {
      const project = await this.client.getProject(id, revision);
      return this.callbacks.onOpen(project, roomId);
    }, 'Abriendo proyecto…');
  }

  async runAction(action, progress) {
    if (this.busy) return;
    this.clearError();
    this.setBusy(true, progress);
    try {
      const result = await action();
      if (result !== false) this.close();
    } catch (error) {
      this.showError(error);
    } finally {
      this.setBusy(false);
    }
  }

  setBusy(busy, progress = '') {
    this.busy = busy;
    this.dialog.setAttribute('aria-busy', String(busy));
    // Remember individual states: history stays disabled until it has loaded.
    if (busy) {
      this.actionFocus = document.activeElement;
      this.disabledStates = Array.from(this.dialog.querySelectorAll('button, input, select')).map(node => [node, node.disabled]);
      this.disabledStates.forEach(pair => { pair[0].disabled = true; });
      // Disabled controls can lose focus to the page; keep shortcuts inside the modal.
      this.dialog.focus();
    } else if (this.disabledStates) {
      this.disabledStates.forEach(pair => { pair[0].disabled = pair[1]; });
      this.disabledStates = null;
      this.refreshButton.disabled = this.loading;
      if (this.revisionSelect) this.revisionSelect.disabled = !this.revisionCount;
      if (this.versionButton) this.versionButton.disabled = !this.revisionSelect.value;
      if (!this.overlay.hidden && this.actionFocus && this.actionFocus.isConnected && !this.actionFocus.disabled) this.actionFocus.focus();
    }
    this.progress.hidden = !busy;
    this.progress.textContent = progress;
  }

  clearError() {
    this.feedback.hidden = true;
    this.retry = null;
    this.retryButton.hidden = true;
  }

  showError(error, retry) {
    this.feedbackText.textContent = error && error.message ? error.message : 'No se pudo completar la operación. Inténtalo otra vez.';
    this.retry = retry || null;
    this.retryButton.hidden = !retry;
    this.feedback.hidden = false;
  }

  onKey(event) {
    // Keyboard shortcuts in the editor must never modify a scene behind this dialog.
    event.stopPropagation();
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!this.busy) this.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = Array.from(this.dialog.querySelectorAll('button, input, select, [tabindex]'))
      .filter(node => !node.disabled && !node.hidden && !node.closest('[hidden]') && node.tabIndex >= 0);
    if (!focusable.length) { event.preventDefault(); this.dialog.focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === this.dialog)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || document.activeElement === this.dialog)) {
      event.preventDefault(); first.focus();
    }
  }
}
