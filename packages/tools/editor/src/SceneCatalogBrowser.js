import {permits} from './SectorLibrary.js';
import * as THREE from 'three';
import schema from '../../../../modules/logistica-industrial/contracts/behaviors.js';
import AssetThumbnails from './AssetThumbnails.js';
import {STUDY_SCENES, DIFFICULTY_LABELS, MODE_LABELS} from '../../../../modules/logistica-industrial/scenarios/StudySceneCatalog.js';
import {studyPreviewObject} from '../../../../modules/logistica-industrial/scenarios/StudySceneProject.js';

function node(tag, className, text) { const object = document.createElement(tag); if (className) object.className = className; if (text !== undefined) object.textContent = text; return object; }
function button(label, action, className = '') { const object = node('button', 'ed-button ' + className, label); object.type = 'button'; object.addEventListener('click', action); return object; }
function cloneGeometry(object) {
  const result = object.clone(true), materials = new Map(), geometries = new Map(), textures = new Map();
  result.traverse(part => {
    if (part.geometry) { if (!geometries.has(part.geometry)) geometries.set(part.geometry, part.geometry.clone()); part.geometry = geometries.get(part.geometry); }
    const copyMaterial = material => { if (!materials.has(material)) { const copy = material.clone(); Object.keys(copy).forEach(key => { if (copy[key] && copy[key].isTexture) { if (!textures.has(copy[key])) textures.set(copy[key], copy[key].clone()); copy[key] = textures.get(copy[key]); copy[key].needsUpdate = true; } }); materials.set(material, copy); } return materials.get(material); };
    if (part.material) part.material = Array.isArray(part.material) ? part.material.map(copyMaterial) : copyMaterial(part.material);
  });
  return result;
}

/** A complete-scene browser, separate from equipment insertion. */
export default class SceneCatalogBrowser {
  constructor(editor) { this.editor = editor; this.source = 'included'; this.query = ''; this.difficulty = ''; this.mode = ''; this.family = ''; this.busy = false; }
  open(source = 'included') {
    if (this.dialog) { this.dialog.focus(); return; }
    const editor = this.editor;
    const allowed=key=>key==='included'?permits(editor,'sector.logistics-industrial'):key==='tours'?permits(editor,'sector.tourism'):true;
    if(!allowed(source))source='project';
    this.source = source; editor.clearNavigation();
    this.previousFocus = document.activeElement;
    const dialog = node('dialog', 'ed-scene-catalog ed-practice-catalog'); this.dialog = dialog; dialog.setAttribute('aria-label', 'Catálogo de escenas');
    const header = node('div', 'ed-scene-catalog-header'); const title = node('div'); title.appendChild(node('h2', '', 'Biblioteca de escenarios')); title.appendChild(node('p', '', 'Organiza tus niveles, explora ejemplos funcionales y crea escenarios desde una plantilla.')); header.appendChild(title);
    this.closeButton = button('Cerrar', () => this.close()); header.appendChild(this.closeButton); dialog.appendChild(header);
    const filters = node('div', 'ed-scene-catalog-filters'); this.sources = new Map();
    [['project', 'Mis escenarios'], ['portals','Portales azules'], ['tours', 'Recorridos y portales'], ['included', 'Prácticas incluidas'], ['templates', 'Mis plantillas']].forEach(([id, label]) => { const control = button(label, () => { this.source = id; this.render(); }); control.hidden=!allowed(id); this.sources.set(id, control); filters.appendChild(control); });
    this.search = node('input'); this.search.type = 'search'; this.search.placeholder = 'Buscar escena u objetivo…'; this.search.setAttribute('aria-label', 'Buscar escenas'); this.search.value = this.query; this.search.addEventListener('input', () => { this.query = this.search.value; this.render(); }); filters.appendChild(this.search);
    const select = (label, values, value, change) => { const control = node('select'); control.setAttribute('aria-label', label); [['', label]].concat(values).forEach(([id, text]) => { const option = node('option', '', text); option.value = id; control.appendChild(option); }); control.value = value; control.addEventListener('change', () => { change(control.value); this.render(); }); filters.appendChild(control); return control; };
    this.difficultyFilter = select('Todas las dificultades', Object.entries(DIFFICULTY_LABELS), this.difficulty, value => { this.difficulty = value; });
    this.modeFilter = select('Todos los modos', Object.entries(MODE_LABELS), this.mode, value => { this.mode = value; }); dialog.appendChild(filters);
    this.familyFilter = select('Todas las categorías', [['logistics','CEDI · Logística'],['manufacturing','Smart Factory · Industrial']], this.family, value => { this.family = value; }); filters.appendChild(this.familyFilter);
    const summary = node('div', 'ed-scene-library-summary'); this.summary = summary; dialog.appendChild(summary);
    this.feedback = node('p', 'ed-scene-catalog-feedback'); this.feedback.setAttribute('aria-live', 'polite'); dialog.appendChild(this.feedback);
    this.grid = node('div', 'ed-scene-catalog-grid'); dialog.appendChild(this.grid);
    this.thumbnails = new AssetThumbnails({instantiate: descriptor => this.thumbnailObject(descriptor.path)}, this.grid);
    const footer = node('div', 'ed-scene-catalog-footer'); footer.appendChild(node('span', '', 'Hasta diez niveles por proyecto. Al crear un proyecto se aplican los permisos y la cuota de tu cuenta.'));
    footer.appendChild(button('+ Nuevo escenario', () => { this.close(); editor.studioTools.guard(() => editor.studioTools.newScene()); }, 'primary'));
    footer.appendChild(button('Otros proyectos…', () => { this.close(); editor.projectLibrary.open('levels'); })); dialog.appendChild(footer);
    footer.appendChild(button('Contenido y niveles…',()=>{this.close();if(editor.openProjectContent)editor.openProjectContent();}));
    const play=document.createElement('a');play.className='ed-button';play.textContent='Jugar prácticas ↗';play.href='/play';play.target='_blank';play.rel='noopener';if(allowed('included'))footer.appendChild(play);
    dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
    dialog.addEventListener('keydown', event => { event.stopPropagation(); if (event.code === 'Escape') { event.preventDefault(); this.close(); } else if (event.code === 'Tab') {
      const fields = Array.from(dialog.querySelectorAll('button,input,select')).filter(control => !control.disabled && !control.closest('[hidden]')); const index = fields.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0 || !event.shiftKey && index === fields.length - 1) { event.preventDefault(); if (fields.length) fields[event.shiftKey ? fields.length - 1 : 0].focus(); }
    } });
    editor.ui.appendChild(dialog); if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    this.render(); (this.grid.querySelector('[name=tour-name], [name=tour-target]') || (this.search.hidden ? this.sources.get(source) : this.search)).focus();
  }
  close() {
    if (this.busy || !this.dialog) return;
    this.practiceLoad=null;if(this.practiceBrowser){this.practiceBrowser.dispose();this.practiceBrowser=null;}
    this.thumbnails.dispose(); if (this.dialog.open && this.dialog.close) this.dialog.close(); this.dialog.remove(); this.dialog = null;
    if (this.previousFocus && this.previousFocus.focus) this.previousFocus.focus();
  }
  async thumbnailObject(path) {
    if (path.startsWith('included:')) return studyPreviewObject(path.slice(9));
    const roomId = path.slice(8), editor = this.editor;
    if (editor.document.hasPendingRoom(roomId)) await editor.document.activateRoom(roomId);
    const root = editor.document.getRoot(roomId), group = new THREE.Group();
    const visible = root.children.filter(object => object.visible && !object.userData.editorHelper && !object.userData.editorRuntimeHelper);
    const equipment = visible.filter(object => ['conveyor', 'source', 'processor', 'palletQueue', 'robot'].includes(object.userData.editorPrefabKey));
    (equipment.length ? equipment : visible).forEach(object => group.add(cloneGeometry(object)));
    return group;
  }
  async action(operation) {
    if (this.busy) return; this.busy = true; this.feedback.textContent = 'Preparando escenario…';
    const active = this.dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)');
    active.forEach(control => { control.disabled = true; });
    try { const result = await operation(); this.busy = false; this.close(); return result; }
    catch (error) { this.busy = false; this.feedback.textContent = error.message || 'No se pudo preparar el escenario.'; active.forEach(control => { control.disabled = false; }); }
  }
  renderTours(doorsOnly=false) {
    const editor = this.editor, tools = editor.studioTools;
    const levels = tools.tourLevels(), roomId = editor.roomId, generation = editor.projectGeneration;
    const level = levels.find(item => item.id === roomId);
    const editable = !!level && editor.canEditDocument();
    const run = task => this.action(() => {
      if (generation !== editor.projectGeneration || editor.roomId !== roomId) throw Error('El proyecto cambió. Vuelve a abrir Recorridos.');
      return task();
    });
    const panel = (title, hint) => {
      const group = node('section', 'ed-tour-group');
      group.append(node('h3', '', title), node('p', '', hint));
      this.grid.appendChild(group);
      return group;
    };
    const field = (group, label, name, options) => {
      const row = node('label', '', label), control = node(options ? 'select' : 'input');
      control.name = name;
      if (options) for (const [value, title] of options) {
        const option = node('option', '', title);
        option.value = value;
        control.appendChild(option);
      }
      row.appendChild(control);
      group.appendChild(row);
      return control;
    };
    this.summary.textContent = editor.projectName + ' · ' + levels.length + '/10 niveles' + (level ? ' · Actual: ' + level.name : '');
    this.feedback.textContent = 'Después de importar o editar, pulsa Aplicar entorno y guarda el proyecto.';
    if(!doorsOnly){
      const create = panel('Nuevo recorrido', 'Añade un nivel para conectarlo con los demás o empieza un proyecto independiente.');
      const name = field(create, 'Nombre', 'tour-name');
      name.maxLength = 120;
      name.placeholder = 'Ej. Patio central';
      const source = field(create, 'Contenido inicial', 'tour-source', [
        ['panorama', 'Fotos o vídeos 360°'], ['gallery', 'Galería 360° · 6 panorámicas originales'],
        ['photos', 'Fotos, vídeo o ZIP del escáner'],
        ['scanner', 'Capturar con cámara'], ['cloud', 'Nube 3D o paquete .stwin'],
        ['hall', 'Sala principal con portales · proyecto nuevo']
      ]);
      const add = button('Añadir nivel', () => run(() => tools.createTour(name.value, source.value, 'level')), 'primary');
      add.disabled = !editable || levels.length >= 10;
      const project = button('Crear proyecto', () => run(() => tools.createTour(name.value, source.value, 'project')));
      source.addEventListener('change', () => {
        const hall = source.value === 'hall';
        add.disabled = hall || !editable || levels.length >= 10;
        project.classList.toggle('primary', add.disabled);
        add.classList.toggle('primary', !add.disabled);
      });
      const actions = node('div', 'ed-tour-actions');
      actions.append(add, project);
      create.appendChild(actions);
      if (!editable || levels.length >= 10) create.appendChild(node('p', '', editable ? 'Este proyecto ya tiene diez niveles.' : 'Abre un proyecto editable para añadir niveles y enlaces.'));
    }else this.feedback.textContent='Coloca la puerta en la escena, ajusta su posición y guarda el proyecto.';
    const links = panel(doorsOnly?'Portal azul entre niveles':'Esferas y portales', 'Usa un acceso de la sala actual o coloca uno nuevo. Puedes moverlo en la escena y cambiar su destino en el Inspector.');
    const targets = levels.filter(item => item.id !== roomId);
    if (!editable || !targets.length) {
      links.appendChild(node('strong', '', 'Necesitas dos niveles en el mismo proyecto editable. Usa «+ Nuevo escenario» para añadir otro nivel.'));
    } else {
      const portals = tools.levelPortals().filter(item => item.visible && !item.locked && (!doorsOnly || item.config.destination==='project' && !item.object.userData.panoId));
      const options = portals.map(({object, config}) => {
        const target = config.destination === 'project' ? levels.find(item => item.index === config.room)?.name : 'Galería original';
        const name = object.name?.replace(/^door([A-Z])$/, 'Puerta $1') || 'Portal';
        return ['use:' + object.userData.editorId, name + ' → ' + (target || 'Sin destino')];
      });
      const entrance = field(links, 'Desde «' + level.name + '»', 'tour-entrance', [
        ...(doorsOnly?[]:[['panorama', 'Nueva esfera flotante']]), ['portal', 'Nueva puerta azul'], ...options
      ]);
      const destination = field(links, 'Hacia', 'tour-target', targets.map(item => [item.id, item.name]));
      const arrival = field(links, 'Parada 360° de llegada', 'tour-arrival', []);
      const refreshArrival = (stopId) => {
        const stops = doorsOnly ? [] : tools.tourStops(destination.value);
        arrival.parentNode.hidden = !stops.length;
        arrival.replaceChildren();
        const start = node('option', '', 'Primera disponible');
        start.value = '';
        arrival.appendChild(start);
        for (const [i, stop] of stops.entries()) {
          const option = node('option', '', (i + 1) + ' · ' + stop.title);
          option.value = stop.id;
          arrival.appendChild(option);
        }
        arrival.value = stops.some(stop => stop.id === stopId) ? stopId : '';
      };
      destination.addEventListener('change', () => refreshArrival());
      const back = field(links, 'Añadir un acceso de regreso si falta', 'tour-back');
      back.type = 'checkbox';
      back.checked = true;
      const connect = button('Crear enlace', () => run(() => tools.linkLevels(destination.value, doorsOnly ? 'portal' : entrance.value, {
        objectId: entrance.value.startsWith('use:') ? entrance.value.slice(4) : undefined, back: back.checked, stopId: arrival.value
      })), 'primary');
      const sync = () => {
        const existing = portals.find(item => 'use:' + item.object.userData.editorId === entrance.value);
        connect.textContent = existing ? 'Cambiar destino' : 'Crear enlace';
        const current = existing?.config.destination === 'project' && targets.find(item => item.index === existing.config.room);
        if (current) destination.value = current.id;
        refreshArrival(current && existing.config.stopId);
      };
      entrance.addEventListener('change', sync);
      if (!doorsOnly && portals.some(item => item.object === editor.selected)) entrance.value = 'use:' + editor.selected.userData.editorId;
      sync();
      links.appendChild(connect);
    }
    if(doorsOnly)return;
    const scenes = panel('Niveles del proyecto', 'Abre el nivel de origen para colocar el acceso. Al probarlo, puedes cambiar de nivel desde los puntos 360° o desde Más opciones en la nube 3D.');
    for (const entry of levels) {
      const config = editor.document.studio?.environments?.find(item => item.roomId === entry.id);
      const status = [entry.id === roomId && 'Actual', entry.initial && 'Inicio',
        config?.tour360?.length && config.tour360.length + ' paradas 360°',
        config?.pointCloud && (config.pointCloud.show ? 'Nube 3D' : 'Nube oculta')].filter(Boolean);
      const row = node('div', 'ed-tour-level'), info = node('div');
      info.append(node('strong', '', entry.name), node('small', '', status.join(' · ') || 'Escenario'));
      row.appendChild(info);
      let selected;
      if (config?.tour360?.length) {
        const list = node('select', 'ed-tour-stops');
        list.setAttribute('aria-label', 'Parada 360° de ' + entry.name);
        for (const [index, stop] of config.tour360.entries()) {
          const option = node('option', '', (index + 1) + ' · ' + stop.title);
          option.value = String(index);
          list.appendChild(option);
        }
        list.onchange = () => {
          const index = list.selectedIndex;
          selected = {id: config.tour360[index].id, index};
        };
        list.onchange();
        info.appendChild(list);
      }
      for (const [id, label] of [['', 'Abrir nivel'], ['panorama', 'Editar 360°'], ['photos', 'Fotos y vídeo'], ['cloud', 'Nube 3D']]) {
        const action = button(label, () => run(() => tools.editTour(entry.id, id, selected)));
        action.disabled = !editable;
        action.dataset.tour = id || 'level';
        row.appendChild(action);
      }
      row.dataset.room = entry.id;
      scenes.appendChild(row);
    }
  }
  render() {
    if (!this.dialog || this.busy) return; this.thumbnails.reset(); this.grid.textContent = '';
    this.practiceLoad=null;if(this.practiceBrowser){this.practiceBrowser.dispose();this.practiceBrowser=null;}
    this.sources.forEach((control, id) => { control.setAttribute('aria-pressed', String(this.source === id)); control.classList.toggle('primary', this.source === id); });
    this.difficultyFilter.hidden = this.modeFilter.hidden = this.familyFilter.hidden = true;this.search.hidden=['included','tours','portals'].includes(this.source);
    this.dialog.classList.toggle('ed-tours', ['tours','portals'].includes(this.source));
    if(this.source==='portals')return this.renderTours(true);
    if (this.source === 'tours') return this.renderTours();
    const ownScenes = (this.editor.getSceneEntries ? this.editor.getSceneEntries() : schema.studio.sceneEntries(this.editor.document)).filter(scene => scene.custom || schema.studio.hasSceneContent(this.editor.document, scene.id));
    const templates = this.editor.document.studio && this.editor.document.studio.templates || [];
    this.summary.textContent = this.editor.projectName + ' · ' + ownScenes.length + ' escenarios · ' + templates.length + ' plantillas guardadas · 10 prácticas configurables';
    const text = this.query.trim().toLocaleLowerCase('es');
    if (this.source === 'project') {
      const scenes = ownScenes.filter(scene => !text || scene.name.toLocaleLowerCase('es').includes(text)).sort((a, b) => Number(b.initial) - Number(a.initial) || a.index - b.index);
      scenes.forEach(scene => this.card({id: 'project:' + scene.id, title: scene.name, description: 'Escena editable del proyecto «' + this.editor.projectName + '».', family: 'Mis escenas', tasks: [], objective: scene.initial ? 'Escenario inicial del proyecto.' : 'Abrir el nivel guardado en este proyecto.', own: scene}));
      this.feedback.textContent = scenes.length + ' escenas en este proyecto. Otros proyectos abre la biblioteca de niveles.';
    } else if (this.source === 'templates') {
      const shown = templates.filter(template => !text || template.name.toLocaleLowerCase('es').includes(text));
      shown.forEach(template => this.card({id: 'template:' + template.id, title: template.name, description: template.objects.length + ' objetos con sus propiedades, funciones y conexiones internas.', family: 'Plantillas del proyecto', tasks: [], objective: 'Insertar el conjunto en un escenario nuevo sin modificar la plantilla original.', template}));
      this.feedback.textContent = shown.length ? shown.length + ' plantillas guardadas en este proyecto.' : 'Guarda un conjunto desde Archivo → Guardar como plantilla para reutilizarlo en otros niveles.';
    } else {
      this.feedback.textContent='CEDI · Logística (5 prácticas) y Smart Factory · Industrial (5 prácticas). Cada práctica reúne seis misiones; elige sus variantes dentro de la misma ficha.';
      this.grid.appendChild(node('p','ed-hint','Cargando las prácticas del documento…'));const token={};this.practiceLoad=token;
      import(/* webpackChunkName: "logistics-practice-browser" */ '../../../../modules/logistica-industrial/practices/ui/PracticeBrowser.js').then(value=>{
        if(!this.dialog||this.source!=='included'||this.practiceLoad!==token)return;this.grid.textContent='';
        this.practiceBrowser=new value.default(this.grid,{mode:'author',isAvailable:()=>!this.editor.projectModules||this.editor.projectModules.canShowLevel('sector.logistics-industrial'),onClose:()=>this.close(),onDocumentation:target=>{this.close();this.editor.shell.openDocumentation(target);},onCreate:(id,options)=>this.action(()=>this.editor.studioTools.createPracticeProject(id,options))});
      }).catch(error=>{if(this.dialog&&this.practiceLoad===token)this.grid.textContent=error.message;});
      return;
    }
    if (!this.grid.children.length) this.grid.appendChild(node('p', 'ed-hint', 'No hay escenas con estos filtros.'));
  }
  card(scene) {
    const card = node('article', 'ed-scene-catalog-card'); card.dataset.sceneId = scene.id;
    const thumbnail = node('div', 'ed-scene-catalog-thumbnail'); card.appendChild(thumbnail);
    const body = node('div', 'ed-scene-catalog-card-body'); body.appendChild(node('span', 'ed-scene-catalog-family', scene.family)); body.appendChild(node('h3', '', scene.title));
    if (scene.difficulty) body.appendChild(node('span', 'ed-scene-catalog-badge', DIFFICULTY_LABELS[scene.difficulty] + ' · ' + MODE_LABELS[scene.mode]));
    body.appendChild(node('p', '', scene.description)); const guide = node('details', 'ed-scene-catalog-guide'); guide.appendChild(node('summary', '', 'Objetivo y guía de estudio')); guide.appendChild(node('p', '', scene.objective));
    if (scene.tasks.length) { const steps = node('ol'); scene.tasks.forEach(task => steps.appendChild(node('li', '', task))); guide.appendChild(steps); } body.appendChild(guide); card.appendChild(body);
    const actions = node('div', 'ed-scene-catalog-actions');
    if (scene.own) {
      body.appendChild(node('span', 'ed-scene-catalog-badge', scene.own.initial ? 'Escenario inicial' : 'Nivel del proyecto'));
      actions.appendChild(button(scene.own.id === this.editor.roomId ? 'Escenario actual' : 'Abrir escenario', () => this.action(async () => { await this.editor.hooks.gotoRoom(scene.own.index); this.editor.home(); return scene.own; }), 'primary'));
    } else if (scene.template) {
      thumbnail.textContent = '◇ ' + scene.template.objects.length + ' objetos'; thumbnail.classList.add('ed-scene-template-preview');
      actions.appendChild(button('Crear escenario desde plantilla', () => this.action(() => this.editor.studioTools.createTemplateScene(scene.template)), 'primary'));
      actions.appendChild(button('Insertar en el escenario actual', () => this.action(() => this.editor.studioTools.placeTemplate(scene.template))));
    }
    else {
      const full = this.editor.studioTools && !this.editor.studioTools.availableStudyRoom();
      actions.appendChild(button(full ? 'Crear en proyecto separado' : 'Crear variante editable', () => this.action(() => this.editor.studioTools.createStudyVariant(scene.presetId)), 'primary'));
      if (!full) actions.appendChild(button('Proyecto separado', () => this.action(() => this.editor.studioTools.createStudyProject([scene.presetId]))));
    }
    card.appendChild(actions); this.grid.appendChild(card);
    if (!scene.template) this.thumbnails.attach({path: scene.id, name: scene.title, kind: 'model', extension: '3d', url: scene.own ? String(this.editor.changeVersion) : String(scene.version)}, thumbnail);
  }
}
