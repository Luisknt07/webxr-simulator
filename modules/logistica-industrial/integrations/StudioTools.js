import * as THREE from 'three';
import mountSceneFeatures from '../../../packages/tools/editor/src/SceneFeatureControls.cjs';
import schema from '../contracts/behaviors.js';
import {buildIndustrialLab} from '../scenarios/IndustrialLab.js';
import {buildIndustrialCediLevel} from '../scenarios/IndustrialCediLevel.js';
import {buildStudyScene, studySceneReport} from '../scenarios/IndustrialStudyScenes.js';
import {retrofitCediRobotics} from '../scenarios/IndustrialCediRobotics.js';
import {compileStudyProject, compileBlankProject} from '../scenarios/StudySceneProject.js';
import {STUDY_SCENES, studyScene} from '../scenarios/StudySceneCatalog.js';
import {applyIndustrialAging} from '../functions/presentacion/runtime/IndustrialAgingPresentation.js';
import {addWarehouseMissionExperience} from '../scenarios/WarehouseMissionEnhancement.js';
import warehouseLibrary from '../contracts/warehouseLibrary.cjs';
import originalLibrary from '../../../packages/project-model/shared/original-gallery.cjs';

const uid = prefix => prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
const clone = value => JSON.parse(JSON.stringify(value));
function node(tag, text, parent) { const result = document.createElement(tag); if (text !== undefined) result.textContent = text; if (parent) parent.appendChild(result); return result; }
function button(parent, text, action) { const result = node('button', text, parent); result.type = 'button'; result.addEventListener('click', action); return result; }
function field(parent, label, value, type = 'text') { const line = node('label', label, parent), input = node('input', undefined, line); input.type = type; input.value = value; return input; }
function select(parent, label, options, value) { const line = node('label', label, parent), input = node('select', undefined, line); options.forEach(option => { const item = node('option', option.label || option, input); item.value = option.value === undefined ? option : option.value; }); if (value !== undefined) input.value = value; return input; }

/** Authoring tools keep logical grouping separate from native simulation pivots. */
export default class StudioTools {
  constructor(editor) {
    this.editor = editor;
    this.selection = new Set();
    editor.studioTools = this;
    const originalSelect = editor.select.bind(editor);
    editor.select = object => {
      if (!this.extendingSelection) this.selection.clear();
      if (object) this.selection.add(object);
      originalSelect(object);
    };
    editor.ctx.renderer.domElement.addEventListener('pointerdown', event => {
      if (!event.shiftKey || !editor.active || event.button !== 0) return;
      const rect = editor.ctx.renderer.domElement.getBoundingClientRect();
      const camera = editor.camera, ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera);
      const hit = ray.intersectObjects(editor.root.children, true).find(hit => editor.document.getEditableObject(hit.object));
      if (!hit) return;
      const object = this.topObject(editor.document.getEditableObject(hit.object));
      event.stopImmediatePropagation(); event.preventDefault();
      if (this.selection.has(object)) this.selection.delete(object); else this.selection.add(object);
      this.extendingSelection = true; editor.select(this.selection.has(object) ? object : Array.from(this.selection).pop() || null); this.extendingSelection = false;
      editor.toast(this.selection.size + ' objetos seleccionados · Shift + clic añade o quita.');
    }, true);
    editor.transform.addEventListener('dragging-changed', event => {
      if (!event.value) { this.groupTransform = null; return; }
      const anchor = editor.selected; if (!anchor) return;
      const multiple = this.selection.size > 1;
      // A standalone monitor can be repositioned within a saved group.
      if (!multiple && schema.isStandaloneMonitor(editor.document.getBehaviors(anchor))) {
        this.groupTransform = null; return;
      }
      // Resizing one linked machine changes its own dimensions. Its neighbours
      // are fitted by the assembly solver; implicit groups must not scale them
      // and their products a second time. Explicit multiselection stays a group.
      if (editor.toolMode === 'scale' && !multiple && editor.assembly && editor.assembly.supported(anchor)) {
        this.groupTransform = null; return;
      }
      // The physical assembly tool already owns a whole-line move or an
      // explicit Ctrl detach. Applying an implicit Studio group afterwards
      // would move unrelated modules and undo the user's detach choice.
      if (editor.toolMode === 'translate' && !multiple && editor.assembly &&
          editor.dragAssembly === editor.assembly && editor.assembly.drag) {
        this.groupTransform = null; return;
      }
      const group = (editor.document.studio && editor.document.studio.groups || []).find(group => group.members.includes(anchor.userData.editorId));
      const members = multiple ? this.objects() : group ? group.members.map(id => editor.document.getObject(id)).filter(Boolean) : [];
      anchor.updateWorldMatrix(true, false);
      this.groupTransform = {anchor, inverse: new THREE.Matrix4().getInverse(anchor.matrixWorld), members: members.filter(object => object !== anchor).map(object => { object.updateWorldMatrix(true, false); return {object, matrix: object.matrixWorld.clone()}; })};
    });
    editor.transform.addEventListener('objectChange', () => {
      const group = this.groupTransform; if (!group || !editor.transform.dragging) return;
      group.anchor.updateWorldMatrix(true, false);
      const delta = new THREE.Matrix4().multiplyMatrices(group.anchor.matrixWorld, group.inverse);
      group.members.forEach(({object, matrix}) => {
        const local = new THREE.Matrix4().multiplyMatrices(delta, matrix);
        if (object.parent) { object.parent.updateWorldMatrix(true, false); local.premultiply(new THREE.Matrix4().getInverse(object.parent.matrixWorld)); }
        local.decompose(object.position, object.quaternion, object.scale); object.updateMatrixWorld(true);
      });
    });
  }
  topObject(object) {
    const {document, root} = this.editor;
    if (document.isNative(object)) return object;
    while (object.parent && object.parent !== root && object.parent.userData.editorId && !document.isNative(object.parent)) object = object.parent;
    return object;
  }
  selectObject(object, event) { object = this.topObject(object); if (!event.shiftKey) return this.editor.select(object); if (this.selection.has(object)) this.selection.delete(object); else this.selection.add(object); this.extendingSelection = true; this.editor.select(this.selection.has(object) ? object : Array.from(this.selection).pop() || null); this.extendingSelection = false; }
  objects() { const editor = this.editor; return Array.from(this.selection.size ? this.selection : editor.selected ? [editor.selected] : []).map(object => this.topObject(object)).filter((object, i, all) => all.indexOf(object) === i && editor.document.getObject(object.userData.editorId) === object); }
  guard(action) { return Promise.resolve().then(action).catch(error => this.editor.toast(error.message)); }
  nameScene(id) { const scene = schema.studio.sceneEntries(this.editor.document).find(scene => scene.id === id); return scene ? scene.name : id; }
  selectAll() { const objects = this.editor.document.getObjects(this.editor.roomId).filter(object => object.parent === this.editor.root && object.visible); this.selection = new Set(objects); this.extendingSelection = true; this.editor.select(objects[0] || null); this.extendingSelection = false; this.editor.toast(objects.length + ' objetos seleccionados.'); }
  groupSelection() {
    const objects = this.objects(); if (objects.length < 2) throw new Error('Selecciona al menos dos objetos con Shift + clic.');
    const name = window.prompt('Nombre del grupo', 'Grupo de equipos'); if (!name) return;
    const document = this.editor.document, groups = document.studio && document.studio.groups || [];
    const members = objects.map(object => object.userData.editorId);
    document.setStudio({groups: groups.map(group => Object.assign({}, group, {members: group.members.filter(id => !members.includes(id))})).filter(group => group.members.length).concat({id: uid('group'), name, roomId: this.editor.roomId, members})});
    this.editor.toast('Grupo creado. Transformar uno de sus miembros mueve el conjunto.');
  }
  ungroupSelection() { const document = this.editor.document, ids = this.objects().map(object => object.userData.editorId); document.setStudio({groups: (document.studio && document.studio.groups || []).filter(group => !group.members.some(id => ids.includes(id)))}); }
  linkedStudio(snapshots, wholeScene = false) {
    const studio = this.editor.document.studio || {}, roomId = this.editor.roomId;
    const ids = new Set(snapshots.flatMap(snapshot => snapshot.sources.map(([, id]) => id)));
    return {version: 1,
      widgets: clone((studio.widgets || []).filter(item => item.roomId === roomId && (wholeScene || ids.has(item.objectId)))),
      missions: clone((studio.missions || []).filter(item => item.roomId === roomId && (wholeScene || item.steps.some(step => ids.has(step.objectId)) && item.steps.every(step => !step.objectId || ids.has(step.objectId))))),
      spawns: clone((studio.spawns || []).filter(item => item.roomId === roomId && ids.has(item.objectId))),
      groups: clone((studio.groups || []).filter(item => item.roomId === roomId).map(item => Object.assign({}, item, {members: item.members.filter(id => ids.has(id))})).filter(item => item.members.length > 1))
    };
  }
  async saveTemplate() {
    const objects = this.objects(); if (!objects.length) throw new Error('Selecciona los objetos de la plantilla.');
    const name = window.prompt('Nombre de plantilla', objects.length > 1 ? 'Conjunto de equipos' : objects[0].name); if (!name) return;
    const document = this.editor.document, template = {id: uid('template'), name, version: 1, objects: objects.map(object => document.captureObject(object))};
    template.linkedStudio = this.linkedStudio(template.objects);
    document.setStudio({templates: (document.studio && document.studio.templates || []).concat(template)}); this.editor.renderAssets(); return template;
  }
  async addWarehouseAssembly(sectionId) {
    const editor = this.editor, {roomId, projectGeneration} = editor;
    const layoutURL = new URL('projects/smarttwin/scenes/vr-robot-dispatch.json', document.baseURI);
    const response = await fetch(layoutURL);
    if (!response.ok) throw new Error('No se pudo cargar la plantilla de bodega.');
    const {project} = await response.json();
    if (!editor.active || !editor.canEditDocument() || roomId !== editor.roomId || projectGeneration !== editor.projectGeneration) return;
    const template = warehouseLibrary.warehouseTemplate(project?.document, sectionId);
    const architectural = sectionId === 'complete' || sectionId === 'building';
    const copies = await this.placeTemplate(template, {preserveName: true, preservePosition: true, independent: true, replaceDefaultFloor: architectural});
    if (editor.entities) editor.entities.sync();
    if (architectural) editor.home();
    editor.toast(template.name + ' · ' + copies.length + ' objetos editables');
    return copies;
  }
  levelPortals(roomId = this.editor.roomId) {
    return this.editor.document.getPortals(roomId);
  }
  tourStops(roomId) {
    const rows = this.editor.document.studio?.environments?.find(item => item.roomId === roomId)?.tour360 || [];
    return rows.some(row => !row.id) ? require('../../../packages/project-model/shared/panorama-tour.cjs').editable(rows) : rows;
  }
  portalSnapshot(kind, level, stopId) {
    const [snapshot] = this.originalSnapshots(kind);
    const record = snapshot.record;
    if (!record.behaviors.some(config => config.type === 'portal')) throw Error('El recurso no contiene un portal.');
    record.name = ((kind === 'panorama' ? 'Esfera' : 'Portal') + ' · ' + level.name).slice(0, 160);
    record.visible = true;
    record.behaviors = record.behaviors.map(config => config.type === 'portal'
      ? {...config, destination: 'project', room: level.index, stopId, enabled: true, hoverScale: 1.08} : config);
    return snapshot;
  }
  async linkLevels(targetId, kind, {objectId, back = false, stopId} = {}) {
    const editor = this.editor, doc = editor.document, origin = editor.roomId, version = editor.projectGeneration;
    const check = () => {
      this.assertStudyReady();
      if (version !== editor.projectGeneration || origin !== editor.roomId || !editor.canEditDocument())
        throw Error('Abre el proyecto y nivel de origen con permiso de edición.');
      const levels = this.tourLevels();
      const from = levels.find(item => item.id === origin), to = levels.find(item => item.id === targetId);
      if (!from || !to || targetId === origin) throw Error('Elige otro nivel disponible del mismo proyecto.');
      if (stopId && !this.tourStops(targetId).some(stop => stop.id === stopId)) throw Error('La parada de llegada ya no está disponible.');
      return {from, to};
    };
    const {from, to} = check();
    if (!objectId && !['panorama', 'portal'].includes(kind)) throw Error('Elige una esfera o una puerta.');
    if (back && doc.hasPendingRoom(targetId)) {
      await doc.activateRoom(targetId);
      check();
    }
    const link = objectId && this.levelPortals().find(item => item.object.userData.editorId === objectId);
    if (objectId && (!link || !link.visible || link.locked)) throw Error('Elige un portal visible y desbloqueado.');
    const needsReturn = back && !this.levelPortals(targetId).some(({visible, config}) => visible && config.enabled &&
      config.destination === 'project' && config.room === from.index);
    const current = () => {
      if (editor.projectGeneration !== version || editor.roomId !== origin || editor.document !== doc ||
          !editor.active || !editor.canEditDocument() || editor.ctx.studio?.room)
        throw Error('El proyecto o los permisos cambiaron mientras se creaba el enlace.');
    };
    let failure, object;
    editor.pastingObject = true;
    try {
      await editor.perform(async () => {
        const transaction = doc.begin();
        const insert = (resource, room, destination, returning) =>
          doc.pasteObject(this.portalSnapshot(resource, destination, returning ? undefined : stopId), room, 0, copy => {
            current();
            this.positionPortal(copy, room, returning);
          }, {transaction, preserveName: true});
        try {
          if (link) {
            object = link.object;
            const previous = this.tourLevels().find(item => item.index === link.config.room);
            if (!doc.isNative(object) && previous && link.config.destination === 'project') {
              for (const label of ['Esfera · ', 'Portal · ']) {
                if (object.name === (label + previous.name).slice(0, 160))
                  doc.setProperty(object, 'name', (label + to.name).slice(0, 160));
              }
            }
            doc.setBehaviors(object, doc.getBehaviors(object).map(config => config.type === 'portal'
              ? {...config, destination: 'project', room: to.index, stopId, enabled: true} : config));
          } else object = await insert(kind, origin, to, false);
          if (needsReturn) await insert(kind==='portal'?'portal':'panorama', targetId, from, true);
          current();
          doc.commit();
        } catch (error) {
          if (doc.transaction === transaction) doc.cancel();
          failure = error;
          throw error;
        }
      });
      if (failure) throw failure;
      if (!object) throw Error('No se pudo enlazar el escenario.');
      current();
      editor.select(object);
      editor.toast('Enlace a «' + to.name + '» listo. Ajusta su posición y guarda el proyecto.');
    } finally { editor.pastingObject = false; }
    if (!link) await editor.ctx.roomAssets?.prepareDependencies(editor.root);
    return object;
  }
  positionPortal(object, roomId, returning) {
    const editor = this.editor, doc = editor.document;
    const center = returning ? new THREE.Vector3() : doc.getRoot(roomId).worldToLocal(editor.orbit.target.clone());
    if (returning) {
      const spawn = doc.studio?.spawns?.find(item => item.roomId === roomId);
      const start = spawn && doc.getObject(spawn.objectId);
      center.set(0, 0, 5);
      if (start) center.copy(start.position);
      center.x -= 1.1;
      center.z -= 2.5;
    }
    const occupied = this.levelPortals(roomId).filter(link => link.visible && link.object !== object);
    while (occupied.some(link => Math.hypot(link.object.position.x - center.x, link.object.position.z - center.z) < 1.2)) center.x += 1.5;
    object.position.x = center.x;
    object.position.z = center.z;
    if (returning) object.position.y = center.y + 1.45;
  }
  originalSnapshots(resourceId) {
    const resource = originalLibrary.resources.find(item => item.id === resourceId);
    if (!resource) throw new Error('El recurso de la galería no está disponible.');
    const editor = this.editor;
    const registry = [...editor.document.native].filter(([, entry]) => entry.roomId === 'hall');
    const findSource = name => {
      const entry = registry.find(([, value]) => value.name === name);
      if (!entry) throw new Error('No se encontró «' + name + '» en la galería original.');
      return entry;
    };
    const snapshots = resource.pieces.map(name => {
      const snapshot = editor.document.captureNativeTemplate(findSource(name)[0]);
      snapshot.record.behaviors = snapshot.record.behaviors.map(config => config.type === 'portal' ? {
        ...originalLibrary.originalPortal(config), hoverScale: 1
      } : config);
      return snapshot;
    });
    snapshots[0].record.name = resource.name;
    if (resource.behaviorSource) snapshots[0].record.behaviors = findSource(resource.behaviorSource)[1].behaviors;
    return snapshots;
  }
  addMuseumFurniture(kind,name) {
    const editor=this.editor,{document,roomId}=editor;
    return editor.perform(()=>{
      if(document.transaction || editor.transform.dragging)throw Error('Termina la edición anterior.');
      const parts=require('../../../packages/museography/furniture.cjs').parts(kind);
      const anchor=editor.root.worldToLocal(editor.orbit.target.clone());
      document.begin();
      try {
        const pieces=parts.map(({type,color,name,position,scale,glass})=>{
          const object=document.addPrimitive(roomId,type,color);
          document.setProperty(object,'name',name);
          const [x,y,z]=position;
          document.setTransform(object,{position:[anchor.x+x,y,anchor.z+z],scale});
          if(glass)document.setBehaviors(object,[{...schema.defaultBehavior('surfaceMaterial'),
            preset:'glass',color,opacity:.12,metalness:0,roughness:.18,colorMapMode:'none'}]);
          return object;
        });
        const group={id:uid('group'),name,roomId,members:pieces.map(object=>object.userData.editorId)};
        document.setStudio({groups:[...(document.studio?.groups||[]),group]});
        document.commit();return pieces[0];
      }catch(error){document.cancel();throw error;}
    });
  }
  async addOriginalObjects(resourceId) {
    const editor = this.editor, {roomId, projectGeneration} = editor;
    const snapshots = this.originalSnapshots(resourceId);
    const copies = await this.placeTemplate({objects: snapshots}, {preserveName: true, independent: true});
    if (roomId === editor.roomId && projectGeneration === editor.projectGeneration) await editor.ctx.roomAssets?.prepareDependencies(editor.root);
    return copies;
  }
  async placeTemplate(template, options = {}) {
    const editor = this.editor, document = editor.document, copies = [], references = new Map();
    if (editor.loadingProject || editor.pastingObject || document.loading || document.transaction) throw new Error('Termina la operación actual antes de insertar la plantilla.');
    if (!template || !Array.isArray(template.objects) || !template.objects.length || template.objects.length > (options.independent ? 160 : 100)) throw new Error('La plantilla no contiene un conjunto compatible.');
    const roomId = editor.roomId, generation = editor.projectGeneration;
    const transformEnabled = editor.transform.enabled, previousInert = editor.ui && editor.ui.inert;
    editor.pastingObject = true; editor.transform.enabled = false; if (editor.ui) editor.ui.inert = true;
    let failure;
    try { await editor.perform(async () => {
      const transaction = document.begin();
      try {
        if (options.replaceDefaultFloor) {
          const floor = [...document.additions.values()].find(entry => entry.roomId === roomId && entry.descriptor.type === 'plane' &&
            entry.object.name === 'Suelo del nivel' && entry.object.position.lengthSq() === 0 && entry.object.scale.equals(new THREE.Vector3(30, 30, 1)));
          if (floor) document.remove(floor.object);
        }
        for (const snapshot of template.objects) {
          const object = await document.pasteObject(snapshot, roomId, 0, () => {
            if (editor.projectGeneration !== generation || editor.roomId !== roomId) throw new Error('El proyecto o escenario cambió durante la inserción.');
          }, {transaction, deferExternalReferences: true, preserveName: options.preserveName});
          copies.push(object); const entry = document.additions.get(object.userData.editorId);
          snapshot.sources.forEach(([path, original]) => { const child = path ? entry.nodes.get(path) : object; if (child) references.set(original, child.userData.editorId); });
        }
        const copiedIds = new Set(references.values());
        copies.forEach((object, index) => {
          const clearExternal = options.independent || String(template.objects[index].roomId) !== roomId;
          const internal = id => references.has(id) || copiedIds.has(id);
          const remap = id => references.has(id) ? references.get(id) : id;
          const addition=document.additions.get(object.userData.editorId);
          if(addition&&addition.descriptor.type==='cad'&&addition.descriptor.attachment){
            const descriptor=clone(addition.descriptor),attachment=descriptor.attachment;
            if(references.has(attachment.targetId))attachment.targetId=remap(attachment.targetId);
            else if(clearExternal&&!copiedIds.has(attachment.targetId)){
              delete descriptor.attachment;
              const transform=template.objects[index].cadTransform;if(transform)document.setTransform(object,transform);
            }
            document.updateCAD(object,descriptor);
          }
          object.traverse(child => {
            if (!child.userData.editorId) return;
            const behaviors = schema.remapBehaviorReferences(document.getBehaviors(child), references, {clearExternal, mapped: copiedIds});
            if (child === object) {
              const isRack = config => config.type === 'palletQueue' && schema.warehouseRacks.isRack(config);
              const original = template.objects[index].record.behaviors?.find(isRack), rack = behaviors.find(isRack);
              const assignments = original && rack && schema.warehouseRacks.assignments(original).filter(row => references.has(row.palletId));
              if (assignments?.length) {
                const oldCells = schema.warehouseRacks.layout(original).cells, newCells = schema.warehouseRacks.layout(rack).cells;
                rack.rackAssignments = JSON.stringify(assignments.flatMap(row => {
                  const cell = newCells[oldCells.findIndex(location => location.code === row.locationCode)];
                  return cell ? [{locationCode: cell.code, palletId: remap(row.palletId)}] : [];
                }));
              }
            }
            document.setBehaviors(child, behaviors);
            const interaction = child.userData.editorInteraction;
            if (interaction && interaction.targetId) document.setInteraction(child, internal(interaction.targetId) ? Object.assign({}, interaction, {targetId: remap(interaction.targetId)}) : clearExternal ? {type: 'none'} : interaction);
          });
        });
        const delta = new THREE.Vector3();
        if (copies.length && !options.preservePosition) {
          delta.copy(document.getRoot(roomId).worldToLocal(editor.orbit.target.clone())).sub(copies[0].position); delta.y = 0;
          copies.forEach(object => {const entry=document.additions.get(object.userData.editorId),attachment=entry&&entry.descriptor.type==='cad'&&entry.descriptor.attachment;if(!attachment||!copiedIds.has(attachment.targetId))object.position.add(delta);});
        }
        if (template.linkedStudio) {
          const linked = schema.studio.normalize(template.linkedStudio), patch = {};
          const remap = id => references.has(id) ? references.get(id) : id;
          if (linked.widgets) patch.widgets = (document.studio && document.studio.widgets || []).concat(linked.widgets.map(widget => Object.assign({}, widget, {
            id: uid('widget'), roomId, objectId: remap(widget.objectId), position: widget.position.map((n, i) => n + delta.getComponent(i))
          })));
          if (linked.missions) patch.missions = (document.studio && document.studio.missions || []).concat(linked.missions.map(mission => Object.assign({}, mission, {
            id: uid('mission'), roomId, steps: mission.steps.map(step => Object.assign({}, step, {objectId: remap(step.objectId)}))
          })));
          if (linked.spawns?.length) {
            const current = document.studio?.spawns || [];
            const inserted = linked.spawns.filter(spawn => references.has(spawn.objectId)).map(spawn => ({objectId: remap(spawn.objectId), roomId}));
            patch.spawns = options.replaceDefaultFloor ? inserted.concat(current) : current.concat(inserted);
          }
          if (linked.groups) patch.groups = (document.studio && document.studio.groups || []).concat(linked.groups.map(group => Object.assign({}, group, {
            id: uid('group'), roomId, members: group.members.filter(id => references.has(id)).map(remap)
          })).filter(group => group.members.length > 1));
          if (linked.environments?.length) patch.environments = (document.studio?.environments || [])
            .filter(item => item.roomId !== roomId).concat({...linked.environments[0], roomId});
          document.setStudio(patch);
        }
        if(document.syncCADAttachments)document.syncCADAttachments();document.commit();
      } catch (error) { if (document.transaction === transaction) document.cancel(); failure = error; throw error; }
    });
    if (failure) throw failure;
    } finally { editor.pastingObject = false; editor.transform.enabled = transformEnabled; if (editor.ui) editor.ui.inert = previousInert; }
    this.selection = new Set(copies); this.extendingSelection = true; editor.select(copies[0] || null); this.extendingSelection = false;
    return copies;
  }
  async renameScene(requestedRoomId = this.editor.roomId) {
    const editor = this.editor, roomId = requestedRoomId, generation = editor.projectGeneration;
    if (roomId !== editor.roomId) throw new Error('Abre el nivel antes de renombrarlo.');
    const name = editor.shell && editor.shell.requestSceneName ? await editor.shell.requestSceneName({title: 'Renombrar nivel', value: this.nameScene(roomId), confirmLabel: 'Renombrar'}) : window.prompt('Nombre del escenario', this.nameScene(roomId));
    if (!name || !name.trim()) return;
    if (editor.projectGeneration !== generation || editor.roomId !== roomId || !editor.active) throw new Error('El escenario cambió. Vuelve a seleccionar el nivel que quieres renombrar.');
    const old=(editor.document.studio && editor.document.studio.scenes || []).find(scene=>scene.id===roomId);
    const scenes = (editor.document.studio && editor.document.studio.scenes || []).filter(scene => scene.id !== roomId).concat(Object.assign({},old||{id:roomId},{name:name.trim()}));
    editor.document.setStudio({scenes}); this.refreshLabels();
  }
  setStartScene() { this.editor.document.setStudio({startRoomId: this.editor.roomId}); this.editor.toast('Escenario inicial guardado en la configuración del proyecto.'); }
  async deleteScene(roomId = this.editor.roomId, options = {}) {
    const editor=this.editor,document=editor.document;
    if(!options.confirmed)throw new Error('Confirma la eliminación desde Contenido del proyecto.');
    if(!editor.active||editor.canEditDocument&&!editor.canEditDocument())throw new Error('Abre un proyecto editable antes de eliminar un nivel.');
    if(editor.busy||editor.loadingProject||editor.importingFiles||editor.creatingScene||editor.pastingObject||document.transaction||editor.ctx.studio&&editor.ctx.studio.room)throw new Error('Termina la operación o sal de la sala compartida antes de eliminar el nivel.');
    const entries=(editor.getSceneEntries?editor.getSceneEntries({allModules:true}):schema.studio.sceneEntries(document)).filter(scene=>scene.custom||schema.studio.hasSceneContent(document,scene.id)||scene.id===editor.roomId);
    if(!entries.some(scene=>scene.id===roomId))throw new Error('El nivel ya no está disponible.');
    const remaining=entries.filter(scene=>scene.id!==roomId);if(!remaining.length)throw new Error('Conserva al menos un nivel en el proyecto.');
    // A numerical room slot may be reused later. Don't silently redirect a saved entrance.
    const pointsHere = config => config.type === 'portal' && config.destination === 'project' && config.room === schema.studio.ROOM_IDS.indexOf(roomId);
    for (const level of remaining) {
      const pending = document.pendingRooms?.get(level.id)?.additions || [];
      const saved = pending.some(record => [record, ...Object.values(record.nodes || {})].some(node => node.behaviors?.some(pointsHere)));
      if (saved || this.levelPortals(level.id).some(link => pointsHere(link.config)))
        throw Error('Cambia o elimina primero el enlace de «' + level.name + '» a este nivel.');
    }
    const generation=editor.projectGeneration,before=document.capture(),undo=document.undoStack.slice(),redo=document.redoStack.slice(),previousRoom=editor.roomId;
    if(previousRoom===roomId)await editor.hooks.gotoRoom(remaining[0].index);
    if(editor.projectGeneration!==generation||!editor.active||editor.roomId===roomId)throw new Error('No se pudo abrir otro nivel antes de eliminar.');
    let completed=false,failure;
    try{
      await editor.perform(()=>{
        document.begin();
        try{
          document.resetRoom(roomId);
          const studio=document.studio||{},scenes=(studio.scenes||[]).filter(scene=>scene.id!==roomId);
          const patch={scenes,deletedScenes:Array.from(new Set((studio.deletedScenes||[]).concat(roomId)))};
          if(studio.startRoomId===roomId)patch.startRoomId=remaining[0].id;
          document.setStudio(patch);document.commit();completed=true;
        }catch(error){document.cancel();failure=error;throw error;}
      });
      if(failure)throw failure;if(!completed)throw new Error('No se pudo completar la eliminación.');
      if(editor.entities)editor.entities.sync();editor.select(null);this.refreshLabels();
      editor.toast('Nivel eliminado. Puedes deshacer; guarda para actualizar Content/Maps.');return true;
    }catch(error){document.transaction=null;document._restore(before);document.undoStack=undo;document.redoStack=redo;if(editor.projectGeneration===generation&&editor.roomId!==previousRoom)await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom));throw error;}
  }
  refreshLabels() {
    const editor = this.editor, entries = editor.getSceneEntries ? editor.getSceneEntries() : schema.studio.sceneEntries(editor.document);
    if (editor.roomSelect.appendChild) {
      editor.roomSelect.textContent = '';
      entries.forEach(entry => { const option = node('option', entry.name + (entry.initial ? ' · inicial' : ''), editor.roomSelect); option.value = String(entry.index); });
      editor.roomSelect.value = String(schema.studio.ROOM_IDS.indexOf(editor.roomId));
    }
    Array.from(editor.roomSelect.options || []).forEach(option => {
      const entry = entries.find(item => item.index === Number(option.value));
      if (entry) option.textContent = entry.name + (entry.initial ? ' · inicial' : '');
    });
    if (editor.shell) editor.shell.refresh();
    if (editor.renderAssets) editor.renderAssets();
  }
  // Called inside the caller's transaction so the complete starting scene is
  // persisted and undone together, including its runtime environment.
  createSceneBase(roomId, tour = false) {
    const document = this.editor.document, studio = document.studio || {};
    const ground = document.addPrimitive(roomId, 'plane', '#87939a');
    document.setProperty(ground, 'name', 'Suelo del nivel');
    document.setTransform(ground, {position: [0, 0, 0], rotation: [-Math.PI / 2, 0, 0], scale: [30, 30, 1]});
    document.setBehaviors(ground, [schema.defaultBehavior('collision'), schema.defaultBehavior('teleport')]);
    const spawn = document.addPrimitive(roomId, 'cylinder', '#51ebd2');
    document.setProperty(spawn, 'name', 'Inicio del nivel');
    document.setTransform(spawn, {position: [0, 0.02, 5], scale: [0.45, 0.03, 0.45]});
    document.setBehaviors(spawn, [Object.assign(schema.defaultBehavior('collision'), {enabled: false})]);
    const camera = document.addPrimitive(roomId, 'box', '#67dbe8');
    document.setProperty(camera, 'name', 'Cámara principal');
    document.setTransform(camera, {position: [0, 1.6, 5], scale: [0.2, 0.14, 0.28]});
    document.setBehaviors(camera, [Object.assign(schema.defaultBehavior('collision'), {enabled: false})]);
    const environment = schema.studio.defaultEnvironment(roomId);
    if (tour) this.prepareTourEnvironment(environment, tour);
    document.setStudio({
      environments: (studio.environments || []).filter(item => item.roomId !== roomId).concat(environment),
      spawns: (studio.spawns || []).filter(item => item.roomId !== roomId).concat({objectId: spawn.userData.editorId, roomId}),
      entities: (studio.entities || []).filter(item => item.roomId !== roomId).concat({id: uid('entity'), objectId: camera.userData.editorId, roomId, type: 'camera', fov: 55})
    });
    return ground;
  }
  async newScene(options = {}) {
    const editor = this.editor, document = editor.document;
    if (!editor.active) throw new Error('Abre el editor para crear un nivel.');
    if (editor.creatingScene) throw new Error('Termina de crear el nivel actual antes de crear otro.');
    if (editor.loadingProject || editor.busy || editor.importingFiles || editor.pastingObject || document.transaction || editor.transform && editor.transform.dragging) throw new Error('Termina la operación actual antes de crear un nivel.');
    if (editor.ctx.studio && editor.ctx.studio.room) throw new Error('Sal de la sala compartida antes de crear un nivel.');
    if (options.tour) this.assertTourAccess(options.tour);
    editor.creatingScene = true;
    const generation = editor.projectGeneration, previousRoom = editor.roomId;
    try {
    let creation = null;
    if (options.name === undefined && options.defaults !== false && editor.sceneCreationDialog) {
      creation = await editor.sceneCreationDialog.request();
      if (!creation) return;
      if (!editor.active || editor.projectGeneration !== generation || editor.roomId !== previousRoom) throw new Error('El proyecto cambió. Vuelve a crear el escenario desde el proyecto actual.');
      if (creation.kind === 'template') {
        editor.creatingScene = false;
        if (creation.templateId.startsWith('included:')) return await this.createStudyVariant(creation.templateId.slice(9), {name: creation.name});
        const template = (document.studio && document.studio.templates || []).find(item => 'saved:' + item.id === creation.templateId);
        if (!template) throw new Error('La plantilla guardada ya no está disponible.');
        return await this.createTemplateScene(template, {name: creation.name});
      }
      options = Object.assign({}, options, {name: creation.name});
    }
    const scenes = clone(document.studio && document.studio.scenes || []);
    if (!scenes.some(scene => scene.id === editor.roomId)) scenes.push({id: editor.roomId, name: this.nameScene(editor.roomId)});
    const used = new Set(scenes.map(scene => scene.id));
    // A legacy project can contain authored rooms without Studio labels. Those
    // rooms remain occupied even when their models have not been loaded yet.
    schema.studio.ROOM_IDS.forEach(id => { if (schema.studio.hasSceneContent(document, id)) used.add(id); });
    const roomId = schema.studio.ROOM_IDS.find(id => !used.has(id));
    if (!roomId) throw new Error('Este formato admite diez salas. Duplica el proyecto para crear otro conjunto de escenarios.');
    const name = options.name !== undefined ? options.name : editor.shell && editor.shell.requestSceneName ? await editor.shell.requestSceneName({title: 'Nuevo nivel', value: 'Nuevo nivel', confirmLabel: 'Crear nivel'}) : window.prompt('Nombre del nuevo escenario', 'Nuevo escenario');
    if (!name || !name.trim()) return;
    if (name.trim().length > 160) throw new Error('El nombre admite hasta 160 caracteres.');
    if (!editor.active || editor.projectGeneration !== generation || editor.roomId !== previousRoom) throw new Error('El proyecto o el nivel cambió. Vuelve a crear el nivel desde el escenario actual.');
    editor.toast('Creando nivel…');
    const previousAuthoringRoom = editor.authoringRoomId;
    editor.authoringRoomId = roomId;
    try { await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(roomId)); }
    finally { editor.authoringRoomId = previousAuthoringRoom; }
    if (editor.roomId !== roomId || editor.projectGeneration !== generation) throw new Error('No se pudo activar la sala nueva. El escenario anterior conserva sus cambios.');
    let failure;
    let completed = false;
    await editor.perform(() => {
      document.begin();
      try {
        document.resetRoom(roomId);
        document.getObjects(roomId).filter(object => document.isNative(object)).forEach(object => document.setProperty(object, 'visible', false));
        if (options.defaults !== false) this.createSceneBase(roomId, options.tour);
        const patch={scenes: scenes.concat({id: roomId, name: name.trim()})};
        if(document.studio&&document.studio.deletedScenes)patch.deletedScenes=document.studio.deletedScenes.filter(id=>id!==roomId);
        document.setStudio(patch);
        document.commit();
        completed = true;
      } catch (error) { document.cancel(); failure = error; throw error; }
    });
    if (failure) throw failure;
    if (!completed) throw new Error('No se pudo completar la creación. Vuelve a intentarlo al terminar la carga actual.');
    if (editor.entities) editor.entities.sync();
    if (editor.home) editor.home();
    this.refreshLabels(); editor.toast('Nivel «' + name.trim() + '» creado. Pulsa Guardar para conservarlo en el proyecto.');
    if (creation && creation.kind === 'guided' && editor.sceneGuide) editor.sceneGuide.open();
    if (options.tour) this.openTourControls(options.tour);
    return roomId;
    } finally { editor.creatingScene = false; }
  }
  async createTemplateScene(template, options = {}) {
    const editor = this.editor, document = editor.document, before = document.capture(), undoLength = document.undoStack.length, redo = document.redoStack.slice(), previousRoom = editor.roomId;
    try {
      const roomId = await this.newScene({name: options.name || template.name}); if (!roomId) return;
      await this.placeTemplate(template, {preservePosition: true});
      document.undoStack.splice(undoLength); document.undoStack.push(before); if (editor.entities) editor.entities.sync(); editor.home(); return roomId;
    } catch (error) { document.transaction = null; document._restore(before); document.undoStack.splice(undoLength); document.redoStack.splice(0, document.redoStack.length, ...redo); if (editor.roomId !== previousRoom) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom)); throw error; }
  }
  tourLevels() {
    const editor = this.editor;
    return (editor.getSceneEntries ? editor.getSceneEntries() : schema.studio.sceneEntries(editor.document))
      .filter(scene => scene.id === editor.roomId || scene.custom || schema.studio.hasSceneContent(editor.document, scene.id));
  }
  prepareTourEnvironment(environment, source) {
    environment.features = {...environment.features, tour360: true};
    if (source === 'gallery') environment.tour360 = this.editor.ctx.projectPanoramas.galleryRoute();
  }
  assertTourAccess(source) {
    if (!['photos', 'panorama', 'gallery', 'cloud', 'scanner'].includes(source)) throw Error('Elige un tipo de recorrido.');
    if (this.editor.ctx.studio?.client?.capabilities?.sceneFeatures?.tour360 === 'blocked')
      throw Error('La administración ha bloqueado Recorrido 360°, necesario para esta captura.');
  }
  async editTour(roomId, source, stop) {
    const editor = this.editor, generation = editor.projectGeneration;
    this.assertStudyReady();
    if (!editor.canEditDocument()) throw Error('Abre un proyecto con permiso de edición.');
    const level = this.tourLevels().find(item => item.id === roomId);
    if (!level) throw Error('El escenario ya no está disponible.');
    if (source) this.assertTourAccess(source);
    if (editor.roomId !== roomId) await editor.hooks.gotoRoom(level.index);
    if (generation !== editor.projectGeneration || editor.roomId !== roomId || !editor.active || !editor.canEditDocument())
      throw Error('No se pudo abrir el escenario elegido.');
    if (source) this.openTourControls(source, stop);
    else editor.shell.closeWorkspace();
  }
  openTourControls(source, stop) {
    const editor = this.editor, shell = editor.shell;
    if (!shell || !editor.active || !editor.canEditDocument()) throw Error('Abre un proyecto con permiso de edición.');
    if (source === 'scanner') return this.openScanner();
    const selector = {photos: '.ed-photo-builder', panorama: '.ed-tour360', gallery: '.ed-tour360', cloud: '.ed-cloud'}[source];
    // Only reuse the form for this exact project generation and level.
    const key = editor.projectGeneration + '/' + editor.roomId;
    if (shell.workspace !== 'environment' || shell.workcontent.dataset.tourLevel !== key) this.configureEnvironment();
    const section = shell.workcontent.querySelector(selector);
    if (!section) throw Error('Abre Entorno para configurar el recorrido.');
    if (source === 'panorama' && stop) section.dispatchEvent(new CustomEvent('studio-select-stop', {detail: stop}));
    const disabled = shell.workcontent.querySelector('.ed-tour360').disabled;
    const target = disabled ? shell.workcontent.querySelector('[name=feature-tour360]') : section;
    if (disabled) editor.toast('Activa Recorrido 360° en Funciones del escenario y pulsa Aplicar entorno.');
    else if (source === 'photos') section.open = true;
    target.scrollIntoView({block: 'start'});
    requestAnimationFrame(() => { if (target.isConnected) target.scrollIntoView({block: 'start'}); });
  }
  createTour(name, source, scope) {
    name = String(name || '').trim();
    if (!name || name.length > 120) throw Error('Escribe un nombre de hasta 120 caracteres.');
    if (source === 'hall' && scope === 'project') return this.newProject(name, {hall: true});
    this.assertTourAccess(source);
    if (scope === 'project') return this.newProject(name, {tour: source});
    if (scope !== 'level' || !this.editor.canEditDocument()) throw Error('Abre un proyecto con permiso de edición.');
    return this.newScene({name, tour: source});
  }
  async newProject(name, {scanner = false, tour, hall = false, draft} = {}) {
    this.assertStudyReady(); const editor = this.editor, generation = editor.projectGeneration;
    if (editor.creatingProject) throw new Error('Termina de crear el proyecto actual antes de crear otro.');
    editor.creatingProject = true;
    try {
      if (scanner && !editor.sceneCreationDialog) throw Error('El editor todavía se está preparando.');
      let creation;
      if (draft) {
        if (!['empty','lobby'].includes(draft.base) || !editor.ctx.studio.client.capabilities.modules.some(m=>m.id===draft.moduleId))
          throw Error('El módulo o la plantilla ya no está disponible.');
        creation={name, moduleId:draft.moduleId, kind:draft.base==='empty'?'empty':'template', templateId:'module:lobby'};
      }
      else if (hall) creation = {kind: 'template', templateId: 'original:hall', name};
      else if (tour) creation = {kind: 'tour', name};
      else creation = editor.sceneCreationDialog ? await editor.sceneCreationDialog.request({mode: 'project', name, scanner}) : {kind: 'empty', name: name || 'Nuevo proyecto'};
      if (!creation) return null;
      this.assertStudyReady(); editor.creatingStudy = true;
      let prepared;
      if (creation.kind === 'scanner' || creation.kind === 'tour') {
        this.assertTourAccess(tour || 'scanner');
        prepared = await compileBlankProject({name: creation.name, sceneName: tour ? creation.name : 'Escáner 3D', nativeDocument: editor.document});
        const environment = prepared.document.studio.environments[0];
        this.prepareTourEnvironment(environment, tour);
      } else if (creation.kind === 'template' && creation.templateId === 'module:lobby') {
        const module=editor.ctx.studio.client.capabilities.modules.find(row=>row.id===creation.moduleId);
        if(!module?.lobby)throw Error('Este módulo no tiene un lobby disponible.');
        const {project}=await editor.projectClient.request('GET','/public/scenes/'+originalLibrary.hallSceneId);
        const document=originalLibrary.hallDocument(project.document, editor.document.native);
        document.studio={...document.studio,version:1,startRoomId:'hall',lobby:module.lobby};
        if(draft?.links)document.studio.lobbyLinks=draft.links;
        prepared={name:creation.name, document};
      } else if (creation.kind === 'template' && creation.templateId === 'original:hall') {
        const {project} = await editor.accessView.catalogScene('library', originalLibrary.hallSceneId);
        prepared = {name: creation.name, document: originalLibrary.hallDocument(project.document, editor.document.native)};
      } else if (creation.kind === 'template') prepared = await this.compileStudyProject([creation.templateId.slice(9)], {name: creation.name});
      else prepared = await compileBlankProject({name: creation.name, nativeDocument: editor.document});
      if (generation !== editor.projectGeneration) throw new Error('El proyecto cambió durante la preparación. Vuelve a crear el proyecto.');
      if (!editor.projectTabs) await editor.keepCurrentProject();
      const moduleId=creation.moduleId || (hall || tour || scanner ? 'sector.tourism' : undefined);
      const sector=editor.projectModules?.availableModules().find(row=>row.id===moduleId);
      if(sector && prepared.document.studio){
        prepared.document.studio.moduleProfile={version:1,mode:'specialized',selectedModuleId:sector.id,
          modules:[{id:sector.id,version:sector.version,viewerEnabled:true,editorEnabled:true}]};
      }
      const saved = await editor.projectClient.createProject(prepared.name, prepared.document,moduleId);
      if (generation !== editor.projectGeneration) throw new Error('El proyecto se creó. Ábrelo desde la biblioteca de proyectos.');
      await editor.applyServerProject(saved, {roomId: schema.studio.ROOM_IDS[0]});
      if (editor.entities) editor.entities.sync(); editor.home(); this.refreshLabels();
      if (creation.kind === 'guided' && editor.sceneGuide) editor.sceneGuide.open();
      if (creation.kind === 'scanner') this.openScanner();
      if (tour) this.openTourControls(tour);
      return saved;
    } finally { editor.creatingStudy = false; editor.creatingProject = false; }
  }
  addLineMonitor(stationView) { if (!this.editor.monitorWidgets) throw new Error('El catálogo de widgets se está preparando.'); return this.editor.monitorWidgets.add(this.editor.selected, stationView); }
  async duplicateScene() {
    const editor = this.editor, document = editor.document;
    if (editor.creatingScene) throw new Error('Termina de crear el nivel actual antes de duplicar otro.');
    const snapshots = document.getObjects(editor.roomId).filter(object => object.parent === editor.root && object.visible).map(object => document.captureObject(object));
    const linkedStudio = this.linkedStudio(snapshots, true);
    const sourceEnvironment = (document.studio && document.studio.environments || []).find(item => item.roomId === editor.roomId);
    const facilityAppearances = document.studio?.facilityAppearances || [];
    const appearance = facilityAppearances.find(item => item.roomId === editor.roomId);
    const environment = clone(sourceEnvironment || schema.studio.defaultEnvironment(editor.roomId));
    if (!sourceEnvironment && !document.getObjects(editor.roomId).filter(object => document.isNative(object)).every(object => !object.visible)) environment.sky = 'native';
    const before = document.capture(), historyLength = document.undoStack.length;
    try {
      const roomId = await this.newScene({defaults: false}); if (!roomId) return;
      if (snapshots.length) await this.placeTemplate({objects: snapshots, linkedStudio}, {preservePosition: true});
      document.setStudio({environments: (document.studio.environments || []).filter(item => item.roomId !== roomId).concat(Object.assign(environment, {roomId})),
        ...(appearance ? {facilityAppearances: facilityAppearances.concat({...appearance, roomId})} : {})});
      if (editor.entities) editor.entities.sync();
      document.undoStack.splice(historyLength); document.undoStack.push(before);
    } catch (error) { document.transaction = null; document._restore(before); document.undoStack.splice(historyLength); throw error; }
  }
  async createIndustrialExamples() {
    const editor = this.editor, document = editor.document, before = document.capture(), historyLength = document.undoStack.length;
    const previousRoom = editor.roomId;
    try {
      const roomId = await this.newScene({name: 'Laboratorio industrial · Ejemplos'});
      if (!roomId) return;
      let result, failure;
      await editor.perform(() => {
        document.begin();
        try { result = this.populateIndustrialExamples(roomId); document.commit(); }
        catch (error) { document.cancel(); failure = error; throw error; }
      });
      if (failure) throw failure;
      if (!result) throw new Error('No se pudo completar el laboratorio de ejemplos.');
      document.undoStack.splice(historyLength); document.undoStack.push(before);
      if (editor.entities) editor.entities.sync();
      editor.home();
      this.refreshLabels(); editor.toast('Laboratorio creado: ' + result.cells.length + ' configuraciones. La primera es la L rectangular a 90°. Pulsa Probar para operar y Guardar para conservarlo.');
      return {roomId, cells: result.cells.map(cell => ({id: cell.id, title: cell.title, mode: cell.mode, objectIds: cell.objects.map(object => object.userData.editorId)}))};
    } catch (error) {
      document.transaction = null; document._restore(before); document.undoStack.splice(historyLength);
      if (editor.roomId !== previousRoom) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom));
      throw error;
    }
  }
  applyIndustrialAging(options = {}) {
    const editor = this.editor, report = applyIndustrialAging(editor.document, editor.roomId, undefined, options);
    editor.materials.invalidate(); editor.wearPaint.invalidate(); editor.industrialVisuals.invalidate(); editor.updateStatus();
    return report;
  }
  studyScenes() { return clone(STUDY_SCENES); }
  async createPracticeProject(id, options = {}) {
    this.assertStudyReady(); const editor=this.editor,generation=editor.projectGeneration,document=editor.document,identity=editor.accessView&&editor.accessView.identityGeneration;
    const assertContext=()=>{if(generation!==editor.projectGeneration||editor.document!==document||!editor.active||!editor.canEditDocument()||identity!==(editor.accessView&&editor.accessView.identityGeneration)||editor.projectModules&&!editor.projectModules.canShowLevel('sector.logistics-industrial'))throw Error('El proyecto, permiso o módulo cambió durante la preparación de la práctica.');};assertContext();
    if(editor.projectModules&&!editor.projectModules.canShowLevel('sector.logistics-industrial'))throw new Error('Activa Logística industrial para crear esta práctica.');
    editor.creatingStudy=true;
    try{
      const compiler=await import(/* webpackChunkName: "logistics-practice-scenes" */ '../practices/runtime/PracticeSceneBuilder.js');
      const prepared=await compiler.compilePracticeProject(id,Object.assign({},options,{cycleSeconds:options.cycleSeconds||options.cycleTime,nativeDocument:editor.document}));
      if(generation!==editor.projectGeneration)throw new Error('El proyecto cambió durante la preparación.');
      assertContext();await editor.keepCurrentProject();if(generation!==editor.projectGeneration)throw new Error('El proyecto cambió antes del guardado.');
      assertContext();const saved=await editor.projectClient.createProject(prepared.name,prepared.document,'sector.logistics-industrial');
      try{assertContext();}catch(error){throw Error('La práctica quedó guardada en Otros proyectos; el contexto activo cambió. '+error.message);}
      try{await editor.applyServerProject(saved,{roomId:'hall',expectedProjectGeneration:generation,accessGeneration:identity});}catch(error){error.message='La práctica quedó guardada en Otros proyectos. No se pudo abrir. '+error.message;throw error;}
      if(editor.entities)editor.entities.sync();editor.home();this.refreshLabels();
      editor.lastPracticeReport={projectId:saved.id,revision:saved.revision,reports:prepared.reports};editor.toast('Práctica creada con materiales finitos. Pulsa Probar para iniciar un intento.');return editor.lastPracticeReport;
    }finally{editor.creatingStudy=false;}
  }
  availableStudyRoom() {
    const editor = this.editor, document = editor.document, used = new Set((document.studio && document.studio.scenes || []).map(scene => scene.id)); used.add(editor.roomId);
    return schema.studio.ROOM_IDS.find(id => !used.has(id) && !schema.studio.hasSceneContent(document, id)) || null;
  }
  assertStudyReady() {
    const editor = this.editor;
    if (!editor.active || editor.loadingProject || editor.busy || editor.importingFiles || editor.pastingObject || editor.creatingStudy || editor.creatingScene || editor.document.loading || editor.document.transaction || editor.transform && editor.transform.dragging) throw new Error('Abre el editor y termina la operación actual antes de preparar la escena.');
    if (editor.ctx.studio && editor.ctx.studio.room) throw new Error('Sal de la sala compartida antes de crear un escenario de estudio.');
  }
  async compileStudyProject(ids, options = {}) { return compileStudyProject(ids, Object.assign({}, options, {nativeDocument: this.editor.document})); }
  populateStudyScene(id, roomId = this.editor.roomId, options = {}) {
    if (!this.editor.active || roomId !== this.editor.roomId) throw new Error('Abre el nivel en el editor antes de configurar la práctica.');
    const built = buildStudyScene(this.editor.document, roomId, id, Object.assign({scene: this.editor.hooks.renderScene}, options));
    return studySceneReport(this.editor.document, built, roomId);
  }
  async integrateRobotics() {
    this.assertStudyReady(); const editor = this.editor;
    return editor.perform(() => {
      const result = retrofitCediRobotics(editor.document, editor.roomId, {scene: editor.hooks.renderScene, refitRobotCells: true});
      if (editor.entities) editor.entities.sync(); editor.renderTree(); editor.renderInspector();
      const message = result.changed ? result.robots.length + ' robots y ' + result.vehicles.length + ' vehículos integrados. Pulsa Probar para operar.' : result.warnings.length ? 'No se agregaron equipos.' : 'La escena ya está equipada.';
      editor.toast(message + (result.warnings.length ? ' ' + result.warnings.join(' ') : ''));
      return result;
    });
  }
  async addWarehouseMissionExperience(options = {}) {
    this.assertStudyReady(); const editor = this.editor;
    return editor.perform(() => {
      const result = addWarehouseMissionExperience(editor.document, editor.roomId, options);
      if (editor.entities) editor.entities.sync(); editor.renderTree(); editor.renderInspector();
      editor.lastWarehouseMissionReport = result;
      editor.toast(result.changed ? 'Almacén listo: 3 misiones progresivas, pallets y ubicaciones asignadas. Guarda y pulsa Probar.' : 'Esta sala ya contiene la práctica de almacén. Pulsa Probar para continuar.');
      return result;
    });
  }
  async createStudyVariant(id, options = {}) {
    this.assertStudyReady(); const definition = studyScene(id);
    if (!this.availableStudyRoom()) return this.createStudyProject([id], options);
    const editor = this.editor, document = editor.document, before = document.capture(), historyLength = document.undoStack.length, redoBefore = document.redoStack.slice(), previousRoom = editor.roomId, generation = editor.projectGeneration;
    let createdRoom;
    try {
      createdRoom = await this.newScene({name: options.name || definition.title});
      if (!createdRoom) throw new Error('No se pudo crear la sala de estudio.');
      editor.creatingStudy = true; let report, failure;
      await editor.perform(() => {
        if (editor.projectGeneration !== generation || editor.roomId !== createdRoom) throw new Error('El proyecto cambió durante la creación.');
        document.begin();
        try { report = this.populateStudyScene(id, createdRoom, options); document.commit(); }
        catch (error) { document.cancel(); failure = error; throw error; }
      });
      if (failure) throw failure; if (!report) throw new Error('No se completó la escena de estudio.');
      document.undoStack.splice(historyLength); document.undoStack.push(before);
      if (editor.entities) editor.entities.sync(); editor.home(); this.refreshLabels();
      const result = {destination: 'scene', roomId: createdRoom, reports: [report]}; editor.lastStudyReport = result;
      editor.toast('«' + definition.title + '» lista. Probar ejecuta la práctica; una acción Deshacer elimina la variante completa. Guarda para conservarla.'); return result;
    } catch (error) {
      if (editor.projectGeneration === generation) {
        document.transaction = null; document._restore(before); document.undoStack.splice(historyLength); document.redoStack.splice(0, document.redoStack.length, ...redoBefore);
        if (editor.roomId !== previousRoom) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom));
      }
      throw error;
    } finally { editor.creatingStudy = false; }
  }
  async createStudyProject(ids, options = {}) {
    this.assertStudyReady(); const editor = this.editor, generation = editor.projectGeneration;
    editor.creatingStudy = true;
    try {
      const prepared = await this.compileStudyProject(ids, options);
      if (generation !== editor.projectGeneration) throw new Error('El proyecto cambió durante la preparación.');
      // Complete detached preparation precedes either persistence operation.
      // A builder failure cannot save or partially replace the active project.
      await editor.keepCurrentProject();
      if (generation !== editor.projectGeneration) throw new Error('El proyecto cambió antes de guardar la práctica.');
      const saved = await editor.projectClient.createProject(prepared.name, prepared.document,'sector.logistics-industrial');
      if (generation !== editor.projectGeneration) throw new Error('La práctica quedó guardada como «' + saved.name + '». Ábrela desde Otros proyectos; el proyecto activo cambió.');
      const source = {capture: editor.document.capture(), undo: editor.document.undoStack.slice(), redo: editor.document.redoStack.slice(), roomId: editor.roomId,
        currentProject: editor.currentProject, projectName: editor.projectName, dirty: editor.dirty, entries: editor.entries, historicalRevision: editor.historicalRevision};
      try { await editor.applyServerProject(saved, {roomId: schema.studio.ROOM_IDS[0]}); }
      catch (error) {
        editor.document.transaction = null; editor.document._restore(source.capture); editor.document.undoStack.splice(0, editor.document.undoStack.length, ...source.undo); editor.document.redoStack.splice(0, editor.document.redoStack.length, ...source.redo);
        ['currentProject', 'projectName', 'dirty', 'entries', 'historicalRevision'].forEach(key => { editor[key] = source[key]; });
        if (editor.roomId !== source.roomId) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(source.roomId));
        if (editor.entities) editor.entities.sync(); this.refreshLabels();
        throw new Error('El proyecto «' + saved.name + '» quedó guardado. No se pudo abrir; el proyecto anterior se restauró. Ábrelo desde Otros proyectos. ' + error.message);
      }
      if (editor.entities) editor.entities.sync(); editor.home(); this.refreshLabels();
      const result = {destination: 'project', projectId: saved.id, revision: saved.revision, name: saved.name, reports: prepared.reports}; editor.lastStudyReport = result;
      editor.toast('Proyecto «' + saved.name + '» creado y guardado con ' + prepared.reports.length + ' escenas. El proyecto anterior sigue disponible en Otros proyectos.'); return result;
    } finally { editor.creatingStudy = false; }
  }
  populateIndustrialExamples(roomId = this.editor.roomId, options = {}) {
    if (!this.editor.active || roomId !== this.editor.roomId) throw new Error('Abre el nivel en el editor antes de configurar los ejemplos.');
    return buildIndustrialLab(this.editor.document, roomId, {scene: this.editor.hooks.renderScene, continuous: options.continuous !== false, robotized: options.robotized !== false});
  }
  populateCediScenario(roomId = this.editor.roomId, kind = 'sorting', options = {}) {
    if (!this.editor.active || roomId !== this.editor.roomId) throw new Error('Abre el nivel en el editor antes de configurar el CEDI.');
    return buildIndustrialCediLevel(this.editor.document, roomId, {kind, scene: this.editor.hooks.renderScene, continuous: options.continuous !== false, robotized: options.robotized !== false});
  }
  async createCediExamples() {
    const editor = this.editor, document = editor.document;
    if (!editor.active || editor.loadingProject || document.transaction || editor.transform && editor.transform.dragging) throw new Error('Abre el editor y termina la operación actual antes de crear los CEDI.');
    const definitions = [{kind: 'sorting', title: 'CEDI · Clasificación y consolidación', continuous: true, expectedUnits: 0},
      {kind: 'packing', title: 'CEDI · Packing y transferencias', continuous: true, expectedUnits: 0}];
    const scenes = document.studio && document.studio.scenes || [];
    const missing = definitions.filter(item => !scenes.some(scene => scene.name === item.title));
    const occupied = new Set(scenes.map(scene => scene.id)); occupied.add(editor.roomId);
    schema.studio.ROOM_IDS.forEach(id => { if (schema.studio.hasSceneContent(document, id)) occupied.add(id); });
    if (schema.studio.ROOM_IDS.filter(id => !occupied.has(id)).length < missing.length) throw new Error('No hay dos niveles libres para estos CEDI. Crea otro proyecto para conservar los escenarios actuales.');
    const before = document.capture(), historyLength = document.undoStack.length, previousRoom = editor.roomId;
    const scenarios = [];
    try {
      for (const definition of definitions) {
        const existing = scenes.find(scene => scene.name === definition.title);
        if (existing) { scenarios.push(Object.assign({roomId: existing.id, existing: true}, definition)); continue; }
        const roomId = await this.newScene({name: definition.title});
        if (!roomId) throw new Error('No se pudo crear el nivel CEDI.');
        let built, failure;
        await editor.perform(() => {
          document.begin();
          try { built = this.populateCediScenario(roomId, definition.kind); document.commit(); }
          catch (error) { document.cancel(); failure = error; throw error; }
        });
        if (failure) throw failure;
        if (!built) throw new Error('No se completó la configuración del CEDI.');
        scenarios.push(Object.assign({roomId, sourceIds: built.sources.map(object => object.userData.editorId),
          receiverIds: built.receivers.map(object => object.userData.editorId), controllerIds: built.controllers.map(object => object.userData.editorId),
          objectIds: built.objects.map(object => object.userData.editorId)}, definition));
      }
      if (missing.length) { document.undoStack.splice(historyLength); document.undoStack.push(before); }
      if (editor.entities) editor.entities.sync();
      editor.home(); this.refreshLabels();
      editor.toast('CEDI listos: doble alimentación/clasificación y packing con L rectangular. Selecciona el nivel y pulsa Probar.');
      return {scenarios};
    } catch (error) {
      document.transaction = null; document._restore(before); document.undoStack.splice(historyLength);
      if (editor.roomId !== previousRoom) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom));
      throw error;
    }
  }
  /** Explicit rebuild used for an authorized refresh of the two named example
   * levels. Existing projects are never upgraded on load or by Create's reuse
   * path. Both replacements form one undo action; failure restores both rooms.
   */
  async refreshCediExamples(options = {}) {
    const editor = this.editor, document = editor.document;
    if (!editor.active || editor.loadingProject || editor.creatingScene || document.transaction || editor.transform && editor.transform.dragging)
      throw new Error('Abre el editor y termina la operación actual antes de actualizar los ejemplos.');
    const definitions = [{kind: 'sorting', title: 'CEDI · Clasificación y consolidación'}, {kind: 'packing', title: 'CEDI · Packing y transferencias'}];
    if (options.includeLab) definitions.push({kind: 'lab', title: 'Laboratorio industrial · Ejemplos'});
    const scenes = document.studio && document.studio.scenes || [];
    const targets = definitions.map(definition => {
      const matches = scenes.filter(scene => scene.name === definition.title);
      if (matches.length !== 1 || !schema.studio.ROOM_IDS.includes(matches[0].id)) throw new Error('No se encontró un único nivel «' + definition.title + '».');
      return Object.assign({roomId: matches[0].id}, definition);
    });
    if (new Set(targets.map(item => item.roomId)).size !== targets.length) throw new Error('Los ejemplos deben ocupar niveles distintos.');
    const before = document.capture(), historyLength = document.undoStack.length, previousRoom = editor.roomId;
    const scenarios = []; editor.creatingScene = true;
    try {
      for (const target of targets) {
        await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(target.roomId));
        if (editor.roomId !== target.roomId) throw new Error('No se pudo activar el nivel que se va a actualizar.');
        let built, failure;
        await editor.perform(() => {
          document.begin();
          try {
            document.resetRoom(target.roomId);
            document.getObjects(target.roomId).filter(object => document.isNative(object)).forEach(object => document.setProperty(object, 'visible', false));
            this.createSceneBase(target.roomId);
            built = target.kind === 'lab' ? this.populateIndustrialExamples(target.roomId, options) : this.populateCediScenario(target.roomId, target.kind, {continuous: options.continuous === true});
            // Refreshing an existing example is not a request to change which
            // scene opens first, even though creating a new lab selects it.
            if (before.studio) document.setStudio({startRoomId: before.studio.startRoomId});
            document.commit();
          } catch (error) { document.cancel(); failure = error; throw error; }
        });
        if (failure) throw failure;
        if (!built) throw new Error('No se pudo completar el nuevo CEDI.');
        const networks = built.lines || built.cells;
        scenarios.push(Object.assign({}, target, {continuous: options.continuous === true, expectedUnits: built.expectedUnits || 0, expectedLoads: built.expectedLoads || 0,
          coverage: built.coverage, expectedReceiverUnits: built.expectedReceiverUnits, expectedReceiverLoads: built.expectedReceiverLoads,
          sourceIds: networks.flatMap(line => line.sources.map(object => object.userData.editorId)), receiverIds: networks.flatMap(line => line.receivers.map(object => object.userData.editorId)),
          controllerIds: networks.map(line => line.controller.userData.editorId), objectIds: built.objects.map(object => object.userData.editorId),
          lines: networks.map(line => ({id: line.id, title: line.title, mode: line.mode, controllerId: line.controller.userData.editorId,
            memberIds: line.memberIds, monitorId: line.monitor && line.monitor.userData.editorId,
            sourceIds: line.sources.map(object => object.userData.editorId), receiverIds: line.receivers.map(object => object.userData.editorId),
            expectedUnits: line.expectedUnits, expectedLoads: line.expectedLoads, expectedReceiverUnits: line.expectedReceiverUnits,
            expectedReceiverLoads: line.expectedReceiverLoads, sourceExpectations: line.sourceExpectations, routingCoverage: line.routingCoverage}))}));
      }
      document.undoStack.splice(historyLength); document.undoStack.push(before);
      await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(targets[0].roomId));
      if (editor.entities) editor.entities.sync();
      editor.home(); this.refreshLabels();
      return {scenarios};
    } catch (error) {
      document.transaction = null; document._restore(before); document.undoStack.splice(historyLength);
      if (editor.roomId !== previousRoom) await editor.hooks.gotoRoom(schema.studio.ROOM_IDS.indexOf(previousRoom));
      throw error;
    } finally { editor.creatingScene = false; }
  }
  openScanner() {
    const editor = this.editor, shell = editor.shell;
    if (!shell || !editor.active || !editor.canEditDocument()) throw Error('Abre un proyecto con permiso de edición.');
    // Reuse an open form. Rebuilding it would lose pending files and settings.
    const request = () => !shell.workcontent.dispatchEvent(new Event('studio-open-scanner', {cancelable: true}));
    if (shell.workspace === 'environment' && request()) return;
    this.configureEnvironment();
    if (!request()) throw Error('El escáner no está disponible en este nivel.');
  }
  configureEnvironment() { if (this.editor.shell) this.editor.shell.openWorkspace('environment'); }
  async addEntity(type) {
    const editor = this.editor, document = editor.document;
    const result = await editor.perform(() => {
      document.begin();
      try {
        const object = document.addPrimitive(editor.roomId, type === 'pointLight' ? 'sphere' : 'box', type === 'pointLight' ? '#ffd166' : '#67dbe8');
        document.setProperty(object, 'name', type === 'pointLight' ? 'Luz puntual' : 'Cámara');
        document.setTransform(object, {position: type === 'pointLight' ? [editor.orbit.target.x, Math.max(2, editor.orbit.target.y), editor.orbit.target.z] : editor.camera.position.toArray(),
          quaternion: type === 'camera' ? editor.camera.quaternion.toArray() : [0, 0, 0, 1], scale: type === 'pointLight' ? [0.12, 0.12, 0.12] : [0.2, 0.14, 0.28]});
        document.setStudio({entities: (document.studio && document.studio.entities || []).concat({id: uid('entity'), objectId: object.userData.editorId, roomId: editor.roomId, type, color: '#ffffff', intensity: 1, range: 8, fov: 55})});
        document.commit(); return object;
      } catch (error) { document.cancel(); throw error; }
    });
    if (editor.entities) editor.entities.sync();
    if (editor.shell) editor.shell.openWorkspace(type === 'camera' ? 'cameras' : 'environment');
    return result;
  }
  addLight() { return this.addEntity('pointLight'); }
  addCamera() { return this.addEntity('camera'); }
  addSpawn() {
    const editor = this.editor, document = editor.document;
    return editor.perform(() => {
      document.begin();
      try {
        const object = document.addPrimitive(editor.roomId, 'cylinder', '#51ebd2');
        document.setProperty(object, 'name', 'Punto de aparición');
        document.setTransform(object, {position: [editor.orbit.target.x, 0.02, editor.orbit.target.z], scale: [0.45, 0.03, 0.45]});
        document.setBehaviors(object, [Object.assign(schema.defaultBehavior('collision'), {enabled: false})]);
        document.setStudio({spawns: (document.studio && document.studio.spawns || []).concat({objectId: object.userData.editorId, roomId: editor.roomId})});
        document.commit(); editor.select(object); return object;
      } catch (error) { document.cancel(); throw error; }
    });
  }
  addInteractionZone() { const editor = this.editor; return editor.perform(() => { const object = editor.document.addPrimitive(editor.roomId, 'box', '#51ebd2'); editor.document.setTransform(object, {scale: [1, 0.05, 1]}); editor.document.setInteraction(object, {type: 'message', text: 'Zona de interacción: edita este mensaje en el inspector.'}); return object; }); }
  addWidget(kind = 'counter') {
    const labels = {text: 'Texto', counter: 'Contador de entradas', indicator: 'Indicador', progress: 'Barra de progreso', button: 'Botón de mando'};
    if (!Object.prototype.hasOwnProperty.call(labels, kind)) throw new Error('Este tipo de widget no es compatible.');
    const editor = this.editor, name = window.prompt('Nombre del widget', labels[kind]); if (!name) return;
    const target = this.objects()[0], position = editor.orbit.target.clone(); position.y = Math.max(1.4, position.y);
    const widget = {id: uid('widget'), name, roomId: editor.roomId, kind, text: name, objectId: target ? target.userData.editorId : '', variable: 'entryCount', presentation: 'world', position: position.toArray(), color: '#51ebd2', visible: true, maximum: 100};
    editor.document.setStudio({widgets: (editor.document.studio && editor.document.studio.widgets || []).concat(widget)});
    if (editor.shell) editor.shell.openWorkspace('interface');
  }
  addMission() {
    const editor = this.editor, name = window.prompt('Objetivo de misión', 'Clasificar 20 productos'); if (!name) return;
    const mission = {id: uid('mission'), name, roomId: editor.roomId, description: name, start: 'automatic', help: 'Configura reglas de clasificación en una unión/desvío y confirma sus salidas.', steps: [{name: 'Salidas clasificadas mediante reglas', event: 'classification-confirmed', objectId: editor.selected ? editor.selected.userData.editorId : '', target: 20, failEvent: ''}]};
    editor.document.setStudio({missions: (editor.document.studio && editor.document.studio.missions || []).concat(mission)});
    if (editor.shell) editor.shell.openWorkspace('logic');
  }
  connect() { if (this.editor.shell) this.editor.shell.openWorkspace('connections'); }
  documentationProviders() {
    const editor = this.editor;
    const enrich=value=>{const book=value.default||value,resources=editor.resourceBrowser&&editor.resourceBrowser.resources||[];const copy=Object.assign({},book);copy.ARTICLES=(book.ARTICLES||book.articles).map(article=>Object.assign({},article,{resourceLinks:resources.filter(resource=>(resource.sourceRefs||[]).some(ref=>ref.key===article.id||ref.namespace==='nexus-conceptual-198'&&(ref.id||ref.sourceId)===article.id)).map(resource=>({resourceId:resource.id,relation:'exact'})).concat(article.resourceLinks||[])}));return copy;};
    return [{id:'sector.logistics-industrial:configurable',moduleId:'sector.logistics-industrial',title:'Prácticas configurables · guía actual',accepts:id=>id.startsWith('smarttwin-configurable-2026:'),available:()=>!editor.projectModules||editor.projectModules.canShowLevel('sector.logistics-industrial'),load:()=>import(/* webpackChunkName: "configurable-practice-reference" */ '../practices/configurable/documentation/PracticeBook.cjs').then(enrich)},
      {id: 'sector.logistics-industrial', moduleId:'sector.logistics-industrial', title: 'Catálogo conceptual original', accepts:id=>!id.includes('nexus-')&&!id.startsWith('smarttwin-configurable-2026:'),
      available: () => !editor.projectModules || editor.projectModules.canShowLevel('sector.logistics-industrial'),
      load: () => import(/* webpackChunkName: "logistics-documentation" */ '../documentation/catalog.cjs').then(enrich)},
      {id:'sector.logistics-industrial:illustrated',moduleId:'sector.logistics-industrial',title:'Equipos · base ilustrada',accepts:id=>id.startsWith('nexus-illustrated-2026:'),available:()=>!editor.projectModules||editor.projectModules.canShowLevel('sector.logistics-industrial'),load:()=>import(/* webpackChunkName: "nexus-equipment-reference" */ '../practices/documentation/equipment-book.cjs').then(enrich)},
      {id:'sector.logistics-industrial:practices',moduleId:'sector.logistics-industrial',title:'Archivo NEXUS · operaciones anteriores',accepts:id=>id.startsWith('nexus-practices-2026:'),available:()=>!editor.projectModules||editor.projectModules.canShowLevel('sector.logistics-industrial'),load:()=>import(/* webpackChunkName: "nexus-practices-reference" */ '../practices/documentation/practice-book.cjs').then(enrich)}];
  }
  openWorkspace(id, container) {
    if (!container) return;
    if (this.graphicsSettings) { this.graphicsSettings.dispose(); this.graphicsSettings = null; }
    container.textContent = ''; const editor = this.editor, document = editor.document;
    const studio = document.studio || {version: 1};
    if(['projects','assistant','inventory','analytics','monitor','fleet'].includes(id)){
      if(editor.projectModules&&!editor.projectModules.canShowLevel('sector.logistics-industrial'))return;
      if(id==='projects'){editor.projectLibrary.open();return;}
      if(id==='assistant'){if(editor.ctx.assistantWorkspace)editor.ctx.assistantWorkspace.open();else node('p','Activa el asistente del framework para utilizar esta capacidad.',container);return;}
      const generation=editor.projectGeneration,roomId=editor.roomId,token={closed:false};container.addEventListener('studio-workspace-close',()=>{token.closed=true;if(token.view)token.view.dispose();},{once:true});
      import(/* webpackChunkName: "logistics-equipment-workspace" */ '../functions/equipamiento/ui/EquipmentWorkspace.js').then(value=>{if(token.closed||editor.projectGeneration!==generation||editor.roomId!==roomId)return;token.view=new value.default(editor,container,id);}).catch(error=>{if(!token.closed)node('p',error.message,container);});return;
    }
    if (['interface', 'ui', 'interfaz'].includes(id)) {
      node('h2', 'Interfaz · widgets', container); node('p', 'Los widgets del mundo 3D funcionan en escritorio y WebXR. Vincula un objeto y una variable real.', container); button(container, '+ Widget', () => this.addWidget());
      (studio.widgets || []).filter(item => item.roomId === editor.roomId).forEach(widget => {
        const form = node('form', undefined, container); form.className = 'studio-card'; form.addEventListener('submit', event => event.preventDefault());
        const name = field(form, 'Nombre', widget.name), kind = select(form, 'Tipo', [{value: 'text', label: 'Texto'}, {value: 'counter', label: 'Contador'}, {value: 'indicator', label: 'Indicador'}, {value: 'progress', label: 'Barra de progreso'}, {value: 'button', label: 'Botón'}], widget.kind);
        const target = select(form, 'Objeto', [{label: 'Sin vínculo', value: ''}].concat(document.getObjects(editor.roomId).filter(object => document.getBehaviors(object).some(component => schema.simulationTypes.includes(component.type))).map(object => ({label: object.name || object.userData.editorId, value: object.userData.editorId}))), widget.objectId);
        const variable = field(form, 'Variable', widget.variable), text = field(form, 'Texto', widget.text), maximum = field(form, 'Máximo', widget.maximum, 'number');
        const action = select(form, 'Acción del botón', [{value: 'start', label: 'Marcha'}, {value: 'stop', label: 'Parar'}, {value: 'pause', label: 'Pausa'}, {value: 'powerOn', label: 'Encender'}, {value: 'powerOff', label: 'Apagar'}, {value: 'insertBox', label: 'Insertar caja'}, {value: 'speedUp', label: 'Subir velocidad'}, {value: 'speedDown', label: 'Bajar velocidad'}], widget.action);
        const presentation = select(form, 'Presentación', [{value: 'world', label: 'Mundo 3D y VR'}, {value: 'desktop', label: 'Escritorio'}, {value: 'both', label: 'Escritorio y mundo 3D'}], widget.presentation), color = field(form, 'Color', widget.color, 'color');
        const position = widget.position.map((n, i) => field(form, 'Posición ' + 'XYZ'[i] + ' (m)', n, 'number'));
        button(form, 'Aplicar', () => this.guard(() => { document.setStudio({widgets: studio.widgets.map(item => item.id === widget.id ? Object.assign({}, item, {name: name.value, kind: kind.value, objectId: target.value, variable: variable.value, text: text.value, maximum: Number(maximum.value), action: action.value, presentation: presentation.value, color: color.value, position: position.map(input => Number(input.value))}) : item)}); this.openWorkspace(id, container); }));
        button(form, 'Eliminar widget', () => { document.setStudio({widgets: studio.widgets.filter(item => item.id !== widget.id)}); this.openWorkspace(id, container); });
      }); return;
    }
    if (['logic', 'missions', 'logic-missions', 'logica'].includes(id)) {
      node('h2', 'Lógica y misiones', container); node('p', 'Los pasos avanzan con eventos reales. classification-confirmed se emite al confirmar la salida de una regla coincidente.', container); button(container, '+ Misión', () => this.addMission());
      (studio.missions || []).filter(item => item.roomId === editor.roomId).forEach(mission => {
        const form = node('form', undefined, container); form.className = 'studio-card'; form.addEventListener('submit', event => event.preventDefault());
        const name = field(form, 'Objetivo', mission.name), help = field(form, 'Ayuda', mission.help), start = select(form, 'Inicio', [{value: 'automatic', label: 'Al ejecutar el escenario'}, {value: 'manual', label: 'Manual desde Mi progreso'}], mission.start);
        const steps = mission.steps.map(step => ({name: field(form, 'Paso', step.name), event: select(form, 'Evento de éxito', ['classification-confirmed', 'package-exit', 'package-transfer', 'sensor-detected', 'processor-complete', 'product-picked', 'product-released'], step.event), objectId: field(form, 'ID del equipo (vacío = cualquiera)', step.objectId), target: field(form, 'Cantidad requerida', step.target, 'number'), failEvent: field(form, 'Evento de fallo (opcional)', step.failEvent)}));
        button(form, 'Aplicar misión', () => this.guard(() => { document.setStudio({missions: studio.missions.map(item => item.id === mission.id ? Object.assign({}, item, {name: name.value, help: help.value, start: start.value, steps: steps.map(row => ({name: row.name.value, event: row.event.value, objectId: row.objectId.value, target: Number(row.target.value), failEvent: row.failEvent.value}))}) : item)}); this.openWorkspace(id, container); }));
        button(form, '+ Paso', () => { document.setStudio({missions: studio.missions.map(item => item.id === mission.id ? Object.assign({}, item, {steps: item.steps.concat({name: 'Siguiente paso', event: 'package-exit', target: 1, objectId: '', failEvent: ''})}) : item)}); this.openWorkspace(id, container); });
        button(form, 'Eliminar misión', () => { document.setStudio({missions: studio.missions.filter(item => item.id !== mission.id)}); this.openWorkspace(id, container); });
      }); return;
    }
    if (id === 'connections') {
      node('h2', 'Conectar equipos por puertos', container); const assembly = editor.assembly, objects = assembly.records();
      const options = objects.map(object => ({label: object.name || object.userData.editorId, value: object.userData.editorId}));
      const source = select(container, 'Equipo de salida', options, editor.selected && editor.selected.userData.editorId), output = select(container, 'Puerto de salida', ['output', 'branch'], 'output');
      const target = select(container, 'Equipo de entrada', options), input = select(container, 'Puerto de entrada', ['input', 'branch'], 'input');
      const status = node('p', 'Selecciona dos equipos. Se alineará el equipo de entrada mediante el ensamble existente.', container);
      let preview = null;
      container.addEventListener('studio-workspace-close', () => { if (preview) document.cancel(); preview = null; }, {once: true});
      button(container, 'Evaluar y previsualizar', () => this.guard(() => {
        const from = document.getObject(source.value), to = document.getObject(target.value);
        const pair = assembly.pair(to, input.value, from, output.value);
        if (!pair || !assembly.available(pair)) {
          const check = assembly.portCompatibility(assembly.worldPort(from, output.value), assembly.worldPort(to, input.value));
          status.textContent = check.reasons.length ? check.reasons.map(reason => reason.message).join(' ') : 'Puerto ocupado o pose incompatible. Para una L usa una curva; para una T usa un mecanismo de transferencia o desvío y su rama receptora. Una unión coordinada necesita reservar la zona común.';
          return;
        }
        if (preview) { document.cancel(); preview = null; }
        document.begin(); assembly.align(from, output.value, to, input.value); preview = {from, to}; editor.select(to); status.textContent = 'Vista previa alineada. Confirma para registrar la conexión o cancela para restaurar.';
      }));
      button(container, 'Confirmar conexión', () => this.guard(() => { if (!preview) throw new Error('Evalúa primero la conexión.'); const pair = assembly.pair(preview.to, input.value, preview.from, output.value); if (!pair || !assembly.available(pair)) throw new Error('El puerto ya no está disponible.'); assembly.connect(pair); document.commit(); preview = null; editor.syncNative(); status.textContent = 'Conexión registrada. El flujo valida espacio y recepción de cada carga.'; }));
      button(container, 'Cancelar', () => { if (preview) document.cancel(); preview = null; status.textContent = 'Vista previa cancelada.'; });
      button(container, 'Desconectar seleccionado', () => editor.perform(() => assembly.disconnect(editor.selected))); return;
    }
    if (id === 'environment' || id === 'cameras') {
      node('h2', id === 'cameras' ? 'Cámaras del escenario' : 'Entorno y funciones del escenario', container);
      node('p', id === 'cameras' ? 'Las cámaras conservan posición, orientación y campo de visión. Usa el gizmo del marcador para componer cada toma.' : 'Configura este nivel. Aplica los cambios y guarda el proyecto para conservarlos.', container);
      if (id === 'environment') {
        if (editor.appendGraphicsSettings) {
          const graphics = node('details',undefined,container);
          graphics.className = 'ed-scene-device';
          node('summary','Calidad gráfica del dispositivo',graphics);
          this.graphicsSettings = editor.appendGraphicsSettings(graphics);
        }
        const roomId = editor.roomId, generation = editor.projectGeneration;
        const saved = (studio.environments || []).find(item => item.roomId === editor.roomId);
        const resolved = editor.entities && editor.entities.environment && editor.entities.environment.getConfig();
        const environment = saved || resolved || Object.assign(schema.studio.defaultEnvironment(editor.roomId), {sky: 'native'});
        const form = node('form', undefined, container); form.className = 'studio-card'; form.addEventListener('submit', event => event.preventDefault());
        form.className += ' ed-scene-options';
        const light = node('details',undefined,form);
        node('summary','Cielo, iluminación y sombras',light);
        const sky = select(light, 'Cielo', [{value: 'day', label: 'Cielo de día'}, {value: 'color', label: 'Color uniforme'}, {value: 'native', label: 'Entorno original de la sala'}], environment.sky);
        const inputs = {skyColor: field(light, 'Color del cielo', environment.skyColor, 'color'), horizonColor: field(light, 'Color del horizonte', environment.horizonColor, 'color'),
          groundColor: field(light, 'Color inferior del cielo', environment.groundColor, 'color'), sunColor: field(light, 'Color de luz solar', environment.sunColor, 'color'),
          sunIntensity: field(light, 'Intensidad solar', environment.sunIntensity, 'number'), ambientIntensity: field(light, 'Luz de relleno', environment.ambientIntensity, 'number')};
        ['sunIntensity', 'ambientIntensity'].forEach(key => { inputs[key].min = 0; inputs[key].max = 5; inputs[key].step = 0.1; });
        node('h3', 'Calidad de imagen y sombras', light);
        const renderQuality = select(light, 'Calidad de imagen', [{value: 'performance', label: 'Rendimiento'}, {value: 'balanced', label: 'Equilibrada'}, {value: 'high', label: 'Alta'}], environment.renderQuality || 'balanced'); renderQuality.name = 'renderQuality';
        const shadows = field(light, 'Sombras del nivel', '', 'checkbox'); shadows.name = 'shadows'; shadows.checked = environment.shadows !== false;
        inputs.exposure = field(light, 'Exposición', environment.exposure === undefined ? 1 : environment.exposure, 'number'); inputs.exposure.min = .4; inputs.exposure.max = 2; inputs.exposure.step = .05;
        Object.keys(inputs).forEach(key => { inputs[key].name = key; });
        const assertCurrent = () => {
          if (editor.roomId !== roomId || editor.projectGeneration !== generation || form.isConnected === false) throw new Error('El nivel cambió. Abre de nuevo Entorno para editar el nivel actual.');
        };
        const controls = mountSceneFeatures({editor,environment,form,container,assertCurrent,guard:action=>this.guard(action),node,button,field,select});
        if (container.dataset) container.dataset.tourLevel = generation + '/' + roomId;
        const apply = button(form, 'Aplicar entorno', () => this.guard(() => {
          assertCurrent();
          const config = {...environment,roomId,sky:sky.value,renderQuality:renderQuality.value,shadows:shadows.checked};
          Object.keys(inputs).forEach(key => { config[key] = inputs[key].type === 'number' ? Number(inputs[key].value) : inputs[key].value; });
          controls.apply(config);
          document.setStudio({environments: (document.studio && document.studio.environments || []).filter(item => item.roomId !== roomId).concat(config)});
          editor.ctx.syncSceneFeatures?.();
          if (editor.entities) editor.entities.sync();
          editor.toast('Entorno actualizado. Guarda el proyecto para conservar los cambios.');
        }));
        apply.className = 'ed-environment-apply';
      }
      button(container, id === 'cameras' ? '+ Cámara desde esta vista' : '+ Luz puntual', () => this.guard(() => id === 'cameras' ? this.addCamera() : this.addLight()));
      (studio.entities || []).filter(entity => entity.roomId === editor.roomId && entity.type === (id === 'cameras' ? 'camera' : 'pointLight')).forEach(entity => {
        const marker = document.getObject(entity.objectId); if (!marker) return;
        const form = node('form', undefined, container); form.className = 'studio-card'; form.addEventListener('submit', event => event.preventDefault());
        node('h3', marker.name, form); button(form, 'Seleccionar marcador', () => editor.select(marker));
        const inputs = entity.type === 'pointLight' ? {color: field(form, 'Color de luz', entity.color, 'color'), intensity: field(form, 'Intensidad', entity.intensity, 'number'), range: field(form, 'Alcance (m, 0 = ilimitado)', entity.range, 'number')} : {fov: field(form, 'Campo de visión (°)', entity.fov, 'number')};
        button(form, 'Aplicar', () => this.guard(() => {
          const patch = {}; Object.keys(inputs).forEach(key => { patch[key] = key === 'color' ? inputs[key].value : Number(inputs[key].value); });
          document.setStudio({entities: (document.studio.entities || []).map(item => item.id === entity.id ? Object.assign({}, item, patch) : item)});
          if (editor.entities) editor.entities.sync();
        }));
        if (entity.type === 'camera') {
          button(form, 'Usar esta vista', () => this.guard(() => { if (!editor.entities) throw new Error('Las cámaras se están preparando.'); editor.entities.useCamera(entity.id); }));
          button(form, 'Vista previa', () => this.guard(() => {
            if (!editor.entities) throw new Error('Las cámaras se están preparando.');
            const region = node('div', undefined, form); editor.entities.showPreview(entity.id, region);
            container.addEventListener('studio-workspace-close', () => editor.entities.stopPreview(), {once: true});
          }));
        }
        button(form, entity.type === 'pointLight' ? 'Eliminar luz' : 'Eliminar cámara', () => this.guard(() => editor.perform(() => {
          document.begin();
          try { document.setStudio({entities: document.studio.entities.filter(item => item.id !== entity.id)}); document.remove(marker); document.commit(); }
          catch (error) { document.cancel(); throw error; }
          if (editor.entities) editor.entities.sync(); this.openWorkspace(id, container);
        })));
      }); return;
    }
    if (['results', 'console', 'signals'].includes(id)) { node('h2', 'Resultados y señales', container); button(container, 'Abrir monitor de variables, eventos y registros', () => editor.simulationPanel.toggle(true)); return; }
    node('p', 'Este espacio de trabajo está en desarrollo.', container);
  }
}
