import * as THREE from 'three';
import schema from '../schema/equipmentDesign.cjs';
import behaviors from '../../../contracts/behaviors.js';
import {disposeDetached} from '../../presentacion/runtime/IndustrialPrefabs.js';

const copy = value => JSON.parse(JSON.stringify(value));
const floorId = entry => entry?.descriptor?.type === 'industrialFloor';
const physical = entry => ['conveyor','robot','vehicle','palletQueue','processor','source','product'].includes(entry.descriptor?.prefab);

export function designSession(runtime) {
  return runtime.equipmentDesign || (runtime.equipmentDesign = new EquipmentDesignSession(runtime));
}

function connectedConveyor(doc, id, config, level) {
  if (config.outputId || config.branchId) return true;
  for (const entry of doc.additions.values()) {
    if (entry.id === id || entry.roomId !== level || !physical(entry)) continue;
    if (doc.getBehaviors(entry.object).some(row => [row.sourceId, row.targetId, row.outputId, row.branchId].includes(id))) return true;
  }
  return false;
}

function modelChoices(config, base) {
  if (behaviors.warehouseRacks.isRack(config)) return schema.rackModels(base).map(model => ({value: model.id, label: model.label}));
  if (!['robot', 'vehicle'].includes(config.type)) return [];
  const installed = config.type === 'robot' ? behaviors.robotEquipment.resolveVariant(base) : behaviors.vehicleEquipment.getDefinition(base.variant);
  const models = schema.compatibleModels(config.type, base).filter(model => model.nativeVariant !== base.variant);
  return [{value: '', label: installed?.name || base.variant}, ...models.map(model => ({value: model.id, label: model.title}))];
}

export function createQuickEquipmentEditor(runtime) {
  const {ctx, document} = runtime;
  const status = id => {
    const room = ctx.studio?.room, editor = ctx.editor;
    if (!runtime.running || editor?.active) return 'Inicia la simulación para probar estos ajustes.';
    if (ctx.roomTransition || editor?.loadingProject) return 'Espera a que termine de cargar el escenario.';
    if (room && room.role !== 'host') return 'El anfitrión puede aplicar ajustes en la sala.';
    if (editor?.transientPractice || editor?.practiceController) return 'Esta práctica usa la configuración asignada.';
    const entry = document.additions.get(id), kind = entry?.descriptor.prefab;
    if (!kind || !runtime.records.get(id)?.components[kind] || !['conveyor','source','processor','palletQueue','robot','vehicle'].includes(kind)) {
      return 'Selecciona un equipo configurable de la escena.';
    }
    if (ctx.demo?.simulation === runtime) return '';
    const project = editor?.currentProject;
    const catalogueScene = project?.access?.role === 'public' && project.publicSceneId || project?.access?.role === 'library' && project.librarySceneId;
    if (editor?.simulation === runtime && !editor.accessLoadFailed && (catalogueScene || editor.canEditDocument())) return '';
    return 'La edición rápida requiere acceso de edición a este proyecto.';
  };
  const settings = id => {
    const blocked = status(id);
    if (blocked) throw new Error(blocked);
    const entry = document.additions.get(id), kind = entry.descriptor.prefab, record = runtime.records.get(id);
    const config = record.components[kind].config;
    const session = designSession(runtime);
    const original = session.originals.get(id) || entry;
    const base = document.getBehaviors(original.object).find(row => row.type === kind) || config;
    const models = modelChoices(config, base), rack = behaviors.warehouseRacks.isRack(config);
    const model = rack ? config.rackSystem : models.find(choice => schema.byId.get(choice.value)?.nativeVariant === config.variant)?.value || '';
    const connected = kind === 'conveyor' && connectedConveyor(document, id, config, runtime.roomId);
    return {record, kind, config, rack, model, models, connected, fields: schema.quickFields(config, connected)};
  };
  const stage = (id, model, values) => {
    const current = settings(id), {kind, rack, connected} = current;
    const session = runtime.equipmentDesign, level = runtime.roomId;
    const previous = session.active.edits.find(edit => edit.id === id);
    const changingType = model !== current.model;
    if (changingType && !current.models.some(choice => choice.value === model)) throw new Error('El modelo no está disponible para este puesto.');
    const change = {id, kind, values};
    if (rack) {
      change.rackSystem = model;
      change.values = {...(!changingType ? previous?.values : {}), ...values};
    } else if (changingType) {
      change.model = model || null;
    }
    const next = schema.amend(session.active, change);
    const record = session.build(next.edits.find(edit => edit.id === id), level, next.edits);
    const config = record.behaviors.find(row => row.type === kind);
    const fields = schema.quickFields(config, connected);
    if (Object.keys(values).some(key => !fields.some(field => field.key === key))) throw new Error('Ese ajuste no se aplica a este equipo.');
    return {session, level, next, preview: {...current, model, config, fields}};
  };
  return {
    status, settings,
    preview(id, model, values) { return stage(id, model, values).preview; },
    async apply(id, model, values) {
      const {session, level, next, preview} = stage(id, model, values);
      const operations = ctx.demo?.operations || ctx.editor?.lineMonitors?.extension?.operations;
      session.assertTurnAvailable(operations);
      const restart = () => {
        if (ctx.demo?.simulation === runtime) return ctx.demo.restart();
        const options = {initialStock: preview.kind === 'palletQueue' ? 'strict' : 'supported', keepView: true};
        if (ctx.studio?.restartSimulationTurn) return ctx.studio.restartSimulationTurn(options);
        return ctx.editor.startRuntime(options);
      };
      await session.apply(next, level, restart);
      if (ctx.studio?.room?.role === 'host') await ctx.studio.publishRoom();
    }
  };
}

class EquipmentDesignSession {
  constructor(runtime) {
    this.runtime=runtime;
    this.originals=new Map();
    this.active=schema.empty();
  }
  scope(level) {
    const {ctx}=this.runtime, editor=ctx.editor;
    return JSON.stringify([editor?.currentProject?.id||'demo',editor?.projectGeneration||0,ctx.studio?.client?.user?.id||'',level]);
  }
  select(value,level) {
    const next=schema.plan(value),identity=this.scope(level);
    const changed=this.identity!==identity || JSON.stringify(next)!==JSON.stringify(this.active);
    if(changed)this.active=next;
    this.identity=identity;
    return changed;
  }
  assertTurnAvailable(operations) {
    const {ctx} = this.runtime;
    if (this.applying || this.runtime.facilityLayout?.applying) throw new Error('Hay un ajuste de la instalación o de un equipo en curso.');
    if (ctx.drivingVehicle || this.runtime.held?.size || ctx.studio?.sharedGrabs?.size ||
        operations?.missions?.active || this.runtime.packingChallenge?.status()?.phase === 'running') {
      throw new Error('Baja del vehículo, libera las cargas y termina la misión antes de cambiar el turno.');
    }
  }
  async apply(next, level, restart) {
    if (this.applying) throw new Error('El cambio ya está en curso.');
    const expected = next.edits.map(edit => this.build(edit, level, next.edits).behaviors.find(row => row.type === edit.kind));
    const prior = this.active;
    if (!this.select(next, level)) throw new Error('Ese diseño ya está activo.');
    this.applying = true;
    try {
      await restart();
      if (!this.runtime.running) throw new Error('El escenario no pudo iniciar el turno.');
      for (const [index, edit] of next.edits.entries()) {
        const live = this.runtime.records.get(edit.id)?.components[edit.kind]?.config, config = expected[index];
        if (!live || (edit.model || edit.rackSystem) && schema.specialists[edit.kind].variant(live) !== schema.specialists[edit.kind].variant(config) ||
            edit.tool && live.catalogueToolId !== config.catalogueToolId || Object.keys(edit.values || {}).some(key => live[key] !== config[key])) {
          throw new Error('El escenario no confirmó el cambio de equipo.');
        }
      }
    } catch (error) {
      this.select(prior, level);
      await restart();
      throw error;
    } finally { this.applying = false; }
  }
  record(entry) {
    const doc=this.runtime.document;
    return copy(entry.sourceRecord || doc._additionRecord(entry));
  }
  validatePosition(id,at,roomId,edits) {
    const doc=this.runtime.document, entries=[...doc.additions.values()].filter(e=>e.roomId===roomId);
    const floors=entries.filter(e=>floorId(e)&&Array.isArray(e.descriptor.bounds));
    const inside=floors.some(e=>{
      const [x,z,endX,endZ]=e.descriptor.bounds;
      const point=new THREE.Vector3(at[0],e.object.position.y,at[1]);
      e.object.worldToLocal(doc.getRoot(roomId).localToWorld(point));
      return point.x>=x+.6 && point.x<=endX-.6 && point.z>=z+.6 && point.z<=endZ-.6;
    });
    if(floors.length && !inside)throw new Error('El punto queda fuera del piso de la instalación.');
    // A two-dimensional exclusion around stationary equipment avoids inserting
    // a new unit directly on another. Existing authored adjacencies are valid.
    for(const e of entries){
      if(e.id===id || !physical(e) || this.originals.has(e.id)&&!this.originals.get(e.id))continue;
      const base=this.originals.get(e.id)||e;
      const p=edits.find(edit=>edit.id===e.id)?.at || [base.object.position.x,base.object.position.z];
      if(Math.hypot(at[0]-p[0],at[1]-p[1])<1.35)throw new Error('Elige un punto libre, separado de los demás equipos.');
    }
    for(const e of edits)if(e.id!==id && e.add && Math.hypot(at[0]-e.at[0],at[1]-e.at[1])<1.35)throw new Error('Los equipos nuevos comparten ubicación.');
  }
  build(edit,roomId,edits) {
    const doc=this.runtime.document,existing=this.originals.has(edit.id)?this.originals.get(edit.id):doc.additions.get(edit.id);
    if(edit.add ? existing||(!this.originals.has(edit.id)&&doc.objects.has(edit.id)) : !existing || existing.roomId!==roomId || existing.descriptor.prefab!==edit.kind) throw new Error('El equipo ya no corresponde a esta instalación.');
    const floor=!existing&&[...doc.additions.values()].find(e=>e.roomId===roomId&&floorId(e));
    const floorY=floor?floor.object.position.y+(floor.descriptor.floorY||0):0;
    const record=existing?this.record(existing):{id:edit.id,name:schema.byId.get(edit.model).title,descriptor:{prefab:edit.kind},position:[0,floorY,0],quaternion:[0,0,0,1],scale:[1,1,1],visible:true,interaction:{type:'none'},behaviors:[],nodes:{}};
    record.behaviors=record.behaviors||doc.getBehaviors(existing.object);
    const original=record.behaviors.find(c=>c.type===edit.kind);
    if(existing && (!original || edit.kind==='palletQueue' && (edit.model || edit.rackSystem) && !behaviors.warehouseRacks.isRack(original)))throw new Error('Este puesto no admite ese diseño.');
    const base=original || {};
    const next=schema.configure(edit,base);
    const config=behaviors.normalizeBehaviors([{...behaviors.defaultBehavior(edit.kind),...next}])[0];
    const variant=schema.specialists[edit.kind]?.variant(config);
    if(edit.kind==='conveyor' && schema.CONVEYOR_DIMENSIONS.some(key=>Object.hasOwn(edit.values||{},key))){
      if(connectedConveyor(doc,edit.id,base,roomId))throw new Error('Las medidas de un transportador conectado se ajustan desde el editor de escenario.');
      record.nodes={};
    }
    if(edit.kind==='palletQueue' && behaviors.warehouseRacks.isRack(config)){
      if(edit.add){
        record.position[1]-=behaviors.warehouseRacks.layout(config).floor;
        const rows=new Set([...doc.additions.values()].filter(e=>e.roomId===roomId&&(!this.originals.has(e.id)||this.originals.get(e.id))).flatMap(e=>(doc.getBehaviors(e.object)||[]).filter(b=>behaviors.warehouseRacks.isRack(b)).map(b=>b.rackRowCode)));
        const ordinal=edits.filter(row=>row.add && row.kind===edit.kind).findIndex(row=>row.id===edit.id);
        const free=Array.from({length:99},(_,i)=>'R'+String(i+1).padStart(2,'0')).filter(r=>!rows.has(r));
        if(!free[ordinal])throw new Error('No quedan filas de rack disponibles.');
        config.rackRowCode=free[ordinal];
      }
      if(original?.rackAssignments && behaviors.warehouseRacks.assignmentRows(original.rackAssignments).length!==behaviors.warehouseRacks.assignmentRows(config.rackAssignments||'[]').length)throw new Error('El nuevo diseño deja asignaciones de stock fuera de la estantería.');
    }
    for(const [key,id] of Object.entries(edit.links||{})){
      const peer=doc.additions.get(id), added=edits.find(row=>row.id===id && row.add);
      if(!(peer?.roomId===roomId && ['source','conveyor','processor','palletQueue'].includes(peer.descriptor.prefab)) && added?.kind!=='palletQueue')throw new Error('El punto de flujo ya no está disponible.');
      if(key==='outputId') config.targetId=id;
    }
    if(edit.at){this.validatePosition(edit.id,edit.at,roomId,edits);record.position=[edit.at[0],record.position[1],edit.at[1]];}
    if(edit.rackSystem){
      if(variant!==base.rackSystem||Object.keys(edit.values||{}).some(key=>key!=='rackMaxLoadKg'&&config[key]!==base[key]))record.nodes={};
      record.descriptor={...record.descriptor,variant};
    }else if(edit.model && schema.specialists[edit.kind].variant(base)!==variant){
      record.name=schema.byId.get(edit.model).title;
      record.nodes={};record.descriptor={prefab:edit.kind,variant};
    }else if(variant) record.descriptor={...record.descriptor,variant};
    record.behaviors=[...record.behaviors.filter(c=>c.type!==edit.kind),config];
    return record;
  }
  detach(entry) {
    const doc=this.runtime.document;
    entry.object.parent?.remove(entry.object);
    doc.objects.delete(entry.id);doc.additions.delete(entry.id);
    for(const node of entry.nodes.values())doc.objects.delete(node.userData.editorId);
    this.runtime.invalidateCollision?.(entry.object);
  }
  initialRackPlacement(source, product, worldBounds) {
    const original = this.originals.get(source.id);
    const rack = source.components.palletQueue.rack;
    if (!original || !rack) return;
    const base = this.runtime.document.getBehaviors(original.object).find(c => c.type === 'palletQueue');
    if (!behaviors.warehouseRacks.isRack(base)) return;
    const root = this.runtime.document.getRoot(this.level);
    root.updateWorldMatrix(true, false);
    original.object.updateMatrix();
    const world = new THREE.Matrix4().multiplyMatrices(root.matrixWorld, original.object.matrix);
    const foot = worldBounds.getCenter(new THREE.Vector3());
    foot.y = worldBounds.min.y;
    foot.applyMatrix4(new THREE.Matrix4().getInverse(world));
    const local = new THREE.Vector3();
    const home = behaviors.warehouseRacks.layout(base).cells.find(cell => local.fromArray(cell.position).distanceToSquared(foot) < .01);
    if (!home) return;
    const native = this.runtime.palletQueueRuntime;
    const sameAddress = rack.layout.cells.find(cell => cell.code === home.code);
    const placement = sameAddress && native.rackPlacement(source, product, [], undefined, undefined, false, sameAddress.index);
    const available = placement || native.rackPlacement(source, product, []);
    if (!available) throw new Error('El nuevo rack no tiene una posición compatible para el pallet de ' + home.code + '.');
    return available;
  }
  mount(roomId) {
    if(this.identity!==this.scope(roomId)){this.select(null,roomId);return;}
    const edits=this.active.edits;if(!edits.length)return;
    const doc=this.runtime.document,records=edits.map(e=>this.build(e,roomId,edits));
    doc.trialOriginals=this.originals;this.level=roomId;
    try{
      for(const record of records){
        const base=doc.additions.get(record.id);
        this.originals.set(record.id,base||null);
        if(base)this.detach(base);
        doc.attachEquipmentTrial(roomId,record);
      }
    }catch(error){this.unmount();throw error;}
  }
  unmount() {
    if(!this.originals.size)return;
    const doc=this.runtime.document,root=doc.getRoot(this.level),removed=[];
    for(const [id,base] of this.originals){
      const trial=doc.additions.get(id);
      if(trial){this.detach(trial);removed.push(trial.object);}
      if(!base)continue;
      root.add(base.object);doc.additions.set(id,base);doc.objects.set(id,base.object);
      for(const node of base.nodes.values())doc.objects.set(node.userData.editorId,node);
    }
    this.originals.clear();delete doc.trialOriginals;
    if(removed.length)disposeDetached(removed,root);
  }
}
