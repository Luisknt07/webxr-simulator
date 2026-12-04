import * as THREE from 'three';
import catalog from '../schema/equipmentDesign.cjs';
import behaviors from '../../../contracts/behaviors.js';
import {designSession} from './EquipmentDesignSession.js';
import interpret from './EquipmentDesignCommands.js';
import EquipmentModelCards from './EquipmentModelCards.js';
import EquipmentProximity from './EquipmentProximity.js';
import {equipmentFinding,processFinding} from './EquipmentMonitoringAgents.js';

const NEAR='Equipo cercano', PLANT='Planta y procesos', DESIGN='Diseño del escenario', COMPARE='Comparar diseños';
const stateNames={busy:'Trabajando',down:'Fuera de servicio',paused:'En pausa',idle:'En espera',blocked:'Bloqueado'};
const number=value=>Number(value||0).toLocaleString('es',{maximumFractionDigits:2});
const round=value=>Math.round(value*100)/100;
const kindOf=record=>Object.keys(catalog.specialists).find(kind=>record.components[kind] && (kind!=='palletQueue'||record.components[kind].rack));
const button=(label,run)=>({label,run});
const primaryActions=new Set(['Ver propiedades','Aplicar cambio','Confirmar cambio','Cambiar modelo']);
function xrButtonRect(i,count) {
  const rowHeight=Math.min(65,210/Math.ceil(count/3));
  return {x:24+i%3*286,y:233+Math.floor(i/3)*rowHeight,width:273,height:rowHeight-9};
}

export default class EquipmentTablet {
  constructor(terminal){
    this.terminal=terminal;this.runtime=terminal.runtime;this.ctx=terminal.ctx;this.level=terminal.manifest.roomId;
    this.session=designSession(this.runtime);
    if(this.session.identity!==this.session.scope(this.level))this.session.select(null,this.level);
    this.seen=this.session.active;this.draft=catalog.plan(this.seen);
    this.follow=true;this.mode='overview';this.index=0;
    this.modelCards=new EquipmentModelCards(terminal);
    this.proximity=new EquipmentProximity();this.point=new THREE.Vector3();
    this.key='smarttwin.equipment.design.v1.'+JSON.stringify([terminal.controller.options?.historyScope||this.ctx.editor?.currentProject?.id||'demo',this.ctx.studio?.client?.user?.id||'',terminal.manifest.practiceId||'',this.level]);
    this.saved=[];this.results=[];
    this.roomId=this.ctx.studio?.room?.id;
    if(this.roomId)this.syncLibrary();
    else try{this.readLibrary(JSON.parse(this.store()?.getItem(this.key)||'{}'));}
    catch{/* Storage may be unavailable in private browsing. */}
  }
  store(){return this.terminal.dom.defaultView?.localStorage;}
  readLibrary(data){
    const plans=(Array.isArray(data.plans)?data.plans:[]).slice(0,8).map(catalog.plan);
    const results=(Array.isArray(data.results)?data.results:[]).slice(-32)
      .filter(r=>r && typeof r.name==='string' && r.name.length<=64 && typeof r.workload==='string' &&
        Number.isFinite(r.seconds) && r.seconds>=60 && Number.isFinite(r.rate) && r.rate>=0 &&
        Number.isFinite(r.utilization) && r.utilization>=0 && r.utilization<=100)
      .map(({name,workload,seconds,rate,utilization})=>({name,workload,seconds,rate,utilization}));
    this.saved=plans;this.results=results;
  }
  syncLibrary(){
    const room=this.ctx.studio?.room;
    if(!this.roomId||room?.id!==this.roomId)return;
    const cached=this.session.roomLibrary,received=room.state?.equipmentLibrary;
    const local=cached?.roomId===room.id?cached.data:null;
    const data=local && (!received || local.revision>=received.revision)?local:received;
    if(!data||!Number.isSafeInteger(data.revision)||data.revision<1||data.revision===this.libraryRevision)return;
    try{this.readLibrary(data);this.libraryRevision=data.revision;}
    catch{this.notice='La biblioteca de la sala contiene un diseño incompatible.';}
  }
  persist(){
    if(this.roomId){
      const room=this.ctx.studio?.room;
      if(room?.id!==this.roomId||room.role!=='host')return;
      this.libraryRevision=(this.libraryRevision||0)+1;
      this.session.roomLibrary={roomId:room.id,data:{revision:this.libraryRevision,plans:this.saved,results:this.results}};
      return; // Included in the host's next room checkpoint, including a late join.
    }
    try{const storage=this.store();if(!storage)throw new Error();storage.setItem(this.key,JSON.stringify({plans:this.saved,results:this.results}));}
    catch{this.notice='Guardado solo durante esta sesión. El navegador no permite almacenar diseños.';}
  }
  get editable(){
    const role=this.ctx.studio?.room?.role;
    return (!role||role==='host')&&!this.terminal.controller.workflow&&!this.ctx.editor?.transientPractice&&this.terminal.canOperate();
  }
  assertEditable(){if(!this.editable)throw new Error('La edición corresponde al anfitrión o al diseñador en un escenario libre.');}
  units(){
    const doc=this.runtime.document;
    return [...this.runtime.records.values()].filter(r=>doc.additions.has(r.id)&&r.object?.parent&&(this.runtime.machineComponent(r)||kindOf(r)));
  }
  target(id=this.focus){
    const record=this.runtime.records.get(id);
    if(record)return {id,kind:kindOf(record),name:record.object.name,record};
    const added=this.draft.edits.find(e=>e.add&&e.id===id);
    return added?{id,kind:added.kind,name:catalog.byId.get(added.model).title}:null;
  }
  installed(target){return target?.record?.components[target.kind]?.config;}
  baseline(target){
    const original=this.session.originals.get(target.id);
    return (original?this.runtime.document.getBehaviors(original.object).find(c=>c.type===target.kind):this.installed(target))||{};
  }
  config(target){
    const edit=this.draft.edits.find(e=>e.id===target.id),base=this.baseline(target);
    if(!edit)return base||{};
    return catalog.configure(edit,base);
  }
  alternatives(target){
    const spec=catalog.specialists[target.kind],installed=this.installed(target)||this.config(target);
    const base=this.baseline(target);
    return catalog.compatibleModels(target.kind,base.type?base:installed)
      .filter(model=>model.nativeVariant!==spec.variant(installed));
  }
  assistantContext(){
    const target=this.target(),spec=catalog.specialists[target?.kind],installed=this.installed(target);
    if(!spec||!installed)return '';
    const model=spec.models.find(m=>m.nativeVariant===spec.variant(installed));
    return [target.name,model?.title,catalog.recommend(target.kind,this.baseline(target),installed)].filter(Boolean).join('. ');
  }
  selectTarget(id){if(this.focus!==id)this.notice='';this.focus=id;this.follow=false;this.mode='overview';this.index=0;}
  beginProximity(){
    this.follow=true;this.focus=null;this.choose('overview');this.notice='';
  }
  prepareReplacement(target,model){
    this.assertEditable();
    const spec=catalog.specialists[target.kind],live=this.installed(target);
    if(live&&spec.variant(live)===model.nativeVariant)return model.title+' ya está instalado en este puesto.';
    this.stage({id:target.id,kind:target.kind,model:model.id});
    this.selectTarget(target.id);
    this.choose('apply');
    this.notice='Sustitución preparada para '+target.name+' por '+model.title+'. '+catalog.application(model).use+'.';
    this.open(DESIGN);
    return this.notice+' Di «Confirmar cambio» o pulsa ese botón en la tableta. Se reinician las cargas y los contadores del turno.';
  }
  loadProposal(value){
    this.assertEditable();
    const plan=catalog.plan(value);
    for(const edit of plan.edits)this.session.build(edit,this.level,plan.edits);
    this.draft=plan;this.focus=null;this.choose('overview');this.notice='Diseño cargado como propuesta.';
  }
  observe(){
    if(this.session.active!==this.seen){this.seen=this.session.active;this.draft=catalog.plan(this.seen);this.mode='overview';}
    if(!this.follow||this.terminal.handTask||!this.ctx.camera)return false;
    const xr=this.ctx.vrMode&&this.ctx.renderer?.xr;
    const head=xr?.getCamera?.(this.ctx.camera)||this.ctx.camera;
    if(head===this.ctx.camera)head.updateWorldMatrix(true,false);
    const wrist=xr&&this.terminal.tablet?.visible?this.terminal.tablet:null;
    const near=this.proximity.nearest(this.units(),head,wrist,this.focus);
    if(near===this.focus)return false;
    this.focus=near;this.mode='overview';this.index=0;this.notice='';
    return !!near;
  }
  origin(){
    const camera=this.ctx.vrMode?this.ctx.renderer.xr.getCamera(this.ctx.camera):this.ctx.camera;
    const p=camera.getWorldPosition(this.point);
    this.runtime.document.getRoot(this.level).worldToLocal(p);
    return [round(p.x),round(p.z)];
  }
  stage(change){
    this.assertEditable();
    const target=this.target(change.id);
    if(change.model&&target && target.kind===change.kind){
      const base=this.baseline(target);
      const reason=catalog.replacementReason(change.kind,base.type?base:this.config(target),catalog.byId.get(change.model));
      if(reason)throw new Error('Reemplazo incompatible. '+reason);
    }
    let next=catalog.amend(this.draft,change);
    if(next.name===this.session.active.name)next={...next,name:('Variante '+(this.saved.length+1))};
    this.session.build(next.edits.find(e=>e.id===change.id),this.level,next.edits);
    let detail='Propuesta lista';
    if(change.model)detail=catalog.byId.get(change.model).title;
    else if(change.tool)detail=catalog.tools.find(t=>t.id===change.tool).title;
    else if(change.values)detail=catalog.specialists[change.kind].fields
      .filter(f=>Object.hasOwn(change.values,f.key)).map(f=>[f.label,number(change.values[f.key]),f.unit].filter(Boolean).join(' ')).join(' · ');
    else if(change.at)detail='Posición X '+number(change.at[0])+' m · Z '+number(change.at[1])+' m';
    else if(change.links)detail=Object.entries(change.links).map(([k,id])=>(k==='sourceId'?'Entrada':'Salida')+' · '+this.target(id)?.name).join(' · ');
    this.draft=next;this.follow=false;this.notice=detail+'. Pulsa «Aplicar cambio» para verlo en la escena.';
  }
  add(model,center=this.origin()){
    this.assertEditable();
    const kind=Object.keys(catalog.specialists).find(k=>catalog.specialists[k].models.some(m=>m.id===model.id));
    const id='layout-unit-'+globalThis.crypto.getRandomValues(new Uint32Array(2)).join('-');
    let last;
    for(const radius of [2.5,4.5,6.5])for(let i=0;i<8;i++){
      const at=[round(center[0]+radius*Math.cos(i*Math.PI/4)),round(center[1]+radius*Math.sin(i*Math.PI/4))];
      try{this.stage({id,kind,add:true,model:model.id,at});this.selectTarget(id);return id;}catch(error){last=error;}
    }
    throw last||new Error('No hay espacio libre cerca del punto seleccionado.');
  }
  save(name=this.draft.name){
    this.assertEditable();const plan=catalog.plan({...this.draft,name});
    if(!plan.edits.length||plan.name===catalog.empty().name)throw new Error('Prepara una variante con un nombre propio.');
    const items=this.saved.filter(p=>p.name!==plan.name);
    if(items.length>=8)throw new Error('Ya hay ocho diseños. Selecciona uno y actualízalo.');
    this.draft=plan;items.push(plan);this.saved=items;
    this.notice=this.roomId?'Diseño guardado para la sala.':'Diseño guardado en este navegador.';this.persist();
  }
  async apply(){
    this.assertEditable();
    const rt=this.runtime,t=this.terminal;
    if(!t.controller.current())throw new Error('La instalación cambió. Vuelve a seleccionar el equipo.');
    if(this.applying)throw new Error('El cambio ya está en curso.');
    if(this.ctx.drivingVehicle||rt.held?.size||this.ctx.studio?.sharedGrabs?.size||t.operations?.missions?.active||rt.packingChallenge?.status()?.phase==='running')
      throw new Error('Baja del vehículo, libera las cargas y termina la misión antes de cambiar el turno.');
    for(const edit of this.draft.edits)this.session.build(edit,this.level,this.draft.edits);
    const prior=this.session.active;
    if(!this.session.select(this.draft,this.level))throw new Error('Ese diseño ya está activo.');
    this.applying=true;
    const restart=()=>this.ctx.studio?.restartSimulationTurn?this.ctx.studio.restartSimulationTurn():this.ctx.demo?.restart?this.ctx.demo.restart():rt.start(this.level,{initialStock:'strict'});
    try{
      await restart();
      if(!rt.running)throw new Error('El escenario no pudo iniciar el turno.');
      for(const edit of this.draft.edits){
        const live=rt.records.get(edit.id)?.components[edit.kind]?.config;
        if(!live || (edit.model&&catalog.specialists[edit.kind].variant(live)!==catalog.byId.get(edit.model).nativeVariant) ||
            (edit.tool&&live.catalogueToolId!==edit.tool) || Object.entries(edit.values||{}).some(([k,v])=>live[k]!==v))
          throw new Error('El escenario no confirmó el cambio de equipo.');
      }
    }catch(error){
      this.session.select(prior,this.level);await restart();
      this.session.reopen={id:this.focus,notice:error.message};throw error;
    }finally{this.applying=false;}
    this.seen=this.session.active;
    const change=this.seen.edits.find(e=>e.id===this.focus);
    const title=change?.model&&catalog.byId.get(change.model)?.title;
    this.notice='Cambio aplicado en la escena · '+(title||this.seen.name)+'.';
    this.session.reopen={id:this.focus,notice:this.notice};
    if(this.ctx.studio?.room?.role==='host')await this.ctx.studio.publishRoom();
    return this.notice;
  }
  counters(ids){
    const analytics=this.runtime.productionAnalytics;
    const members=ids.filter(id=>analytics.entries.has(id));
    const {outputIds,storageIds}=this.runtime.analyticsBoundaries(members,'line');
    const output=outputIds.reduce((n,id)=>n+(Number(analytics.entries.get(id).row[storageIds.includes(id)?'receivedUnits':'exitUnits'])||0),0);
    return {...analytics.summary(members),output,count:members.length};
  }
  setOperating(id,key,value){
    this.assertEditable();
    const record=this.runtime.records.get(id);
    if(!['speed','running'].includes(key)||!record?.writable.some(f=>f.key===key))throw new Error('Ese mando no está disponible en el equipo.');
    this.runtime.setVariable(id,key,value);
    this.notice='Mando aplicado a '+record.object.name+'.';
    if(this.ctx.studio?.room?.role==='host')return this.ctx.studio.publishRoom();
  }
  workload(){
    const orders=(this.terminal.operations?.orders||[]).map(o=>[o.sku,o.quantity,o.admitted,o.authorized,o.cancelled]);
    const totals=new Map();
    for(const p of this.runtime.products.values()){
      const data=this.runtime.productMetadata(p);
      const ref=data.sku||data.productType||p.id;
      totals.set(ref,(totals.get(ref)||0)+(Number(data.units)||1));
    }
    return JSON.stringify([orders,[...totals].sort(([a],[b])=>String(a).localeCompare(String(b)))]);
  }
  beginMeasurement(){
    if(this.ctx.studio?.room && this.ctx.studio.room.role!=='host')throw new Error('El anfitrión inicia la medición para la sala.');
    const ids=this.units().map(r=>r.id),rt=this.runtime;
    const c=this.counters(ids);
    if(!c.count)throw new Error('Todavía no hay equipos con telemetría.');
    this.measure={ids,initial:c,time:rt.time,sequence:rt.runSequence,name:this.session.active.name,workload:this.workload()};
    this.notice='Midiendo un minuto de simulación.';
  }
  tick(){
    if(this.roomId)this.syncLibrary();
    if(this.session.reopen && this.terminal.controller.current() && this.runtime.running){
      const {id,notice}=this.session.reopen;
      this.session.reopen=false;this.selectTarget(id);this.notice=notice;this.open(DESIGN);
    }
    const m=this.measure;if(!m)return;
    const dt=this.runtime.time-m.time;
    if(this.runtime.runSequence!==m.sequence||dt<0){this.measure=null;return;}
    if(dt<60)return;
    const c=this.counters(m.ids),busy=c.busySeconds-m.initial.busySeconds,observed=c.observedSeconds-m.initial.observedSeconds;
    this.results.push({name:m.name,workload:m.workload,seconds:round(dt),rate:round(Math.max(0,c.output-m.initial.output)*60/dt),utilization:observed>0?round(100*busy/observed):0});
    this.results=this.results.slice(-32);this.measure=null;this.notice='Muestra de producción guardada.';this.persist();
  }
  open(name=NEAR){
    const t=this.terminal;
    if(!t.opened)t.toggle(false);
    if(!t.opened)return;
    this.follow=name===NEAR;
    if(this.follow)this.choose('overview');
    t.page=Math.max(0,(t.pages||[]).findIndex(p=>p.name===name));
    t.lastSignature='';t.refresh();
  }
  choose(mode){this.mode=mode;this.index=0;}
  operation(run){
    try{const task=run();if(task?.then)task.catch(e=>{this.notice=e.message;this.terminal.refresh();});}catch(error){this.notice=error.message;}
    this.terminal.lastSignature='';this.terminal.refresh();
  }
  cycle(list,select){
    if(!list.length)return {label:'Sin opciones',actions:[]};
    const i=((this.index%list.length)+list.length)%list.length,entry=list[i];
    return {label:entry.title||entry.label||entry.name,actions:[button('‹ Opción',()=>this.index--),button('Opción ›',()=>this.index++),button('Seleccionar',()=>select(entry))]};
  }
  propertyRows(config){
    return behaviors.fieldsFor(config).map(field=>{
      const value=config[field.key]??field.default;
      let display=value;
      if(field.input==='select')display=field.options.find(option=>option.value===value)?.label??value;
      else if(field.input==='object')display=this.runtime.records.get(value)?.object.name||value;
      else if(typeof value==='boolean')display=value?'Sí':'No';
      else if(typeof value==='number')display=number(value);
      else if(typeof value==='object')display=JSON.stringify(value);
      return field.label+' · '+(display===''||display==='[]'||display==null?'Sin asignar':display);
    });
  }
  editPage(){
    const target=this.target(),spec=catalog.specialists[target?.kind],cfg=spec?this.config(target):null;
    const actions=[],lines=[this.draft.name+(target?' · '+target.name:'')];
    const cards=[],live=spec&&this.installed(target);
    const installedModel=live&&spec.models.find(m=>m.nativeVariant===spec.variant(live));
    const pending=JSON.stringify(this.draft.edits)!==JSON.stringify(this.session.active.edits);
    const installedCard=()=>{if(live)cards.push(this.modelCards.card('Instalado',installedModel,target.record));};
    const proposal=model=>cards.push(this.modelCards.card('Propuesta',model,null,cfg));
    const back=button('Volver',()=>this.choose('overview'));
    const stage=data=>this.stage({id:target.id,kind:target.kind,...data});
    const picker=(items,fn)=>{const p=this.cycle(items,fn);lines.push(p.label);actions.push(...p.actions,back);};
    const navigate=(label,key)=>button(label,()=>this.choose(key));
    if(this.mode==='properties'&&target?.record){
      const config=live||this.runtime.machineComponent(target.record)?.config;
      const rows=config?this.propertyRows(config):[];
      const size=this.ctx.vrMode?4:Math.max(1,rows.length);
      const parts=Math.max(1,Math.ceil(rows.length/size)),part=Math.min(this.index,parts-1);
      lines[0]=target.name+' · Propiedades'+(parts>1?' '+(part+1)+'/'+parts:'');
      lines.push(...rows.slice(part*size,(part+1)*size));
      if(part>0)actions.push(button('Propiedades anteriores',()=>this.index--));
      if(part+1<parts)actions.push(button('Más propiedades',()=>this.index++));
      if(spec&&this.editable)actions.push(navigate('Editar propiedades','fields'));
      actions.push(button('Volver al equipo',()=>this.open(NEAR)));
      return {name:DESIGN,lines,actions,cards,singlePage:true};
    }
    if(this.mode==='units')picker(this.units().map(r=>({id:r.id,name:r.object.name})).concat(this.draft.edits.filter(e=>e.add&&!this.runtime.records.has(e.id)).map(e=>({id:e.id,name:catalog.byId.get(e.model).title}))),e=>this.selectTarget(e.id));
    else if(this.mode==='models'&&spec){
      installedCard();
      const options=this.alternatives(target);
      if(options.length){
        const i=((this.index%options.length)+options.length)%options.length,model=options[i];
        const base=this.baseline(target);
        const preview=catalog.configure({kind:target.kind,model:model.id,add:!base.type},base);
        cards.push(this.modelCards.card('Compatible · '+(i+1)+' de '+options.length,model,null,preview));
        lines.push('Puesto compatible · '+model.title);
        if(options.length>1)actions.push(button('‹ Modelo',()=>this.index--),button('Modelo ›',()=>this.index++));
        if(this.editable)actions.push(button('Cambiar modelo',()=>this.prepareReplacement(target,model)));
        else lines.push('El anfitrión puede cambiar el modelo en un escenario libre.');
      }else lines.push('Sin reemplazo compatible para la tarea y los requisitos actuales.');
      actions.push(back);
    }else if(this.mode==='tools'&&target?.kind==='robot'){
      const options=catalog.compatibleTools(cfg);
      if(options.length){
        const m=options[((this.index%options.length)+options.length)%options.length];
        cards.push(this.modelCards.card('Herramienta',m));picker(options,m=>{stage({tool:m.id});this.choose('overview');});
      }else{lines.push('Este puesto utiliza una herramienta dedicada a su operación.');actions.push(back);}
    }else if(this.mode==='add'){
      const models=catalog.allModels,m=models[((this.index%models.length)+models.length)%models.length];
      cards.push(this.modelCards.card('Equipo nuevo',m));picker(models,m=>this.add(m));
    }
    else if(this.mode==='fields'&&spec){
      const f=spec.fields[(this.index%spec.fields.length+spec.fields.length)%spec.fields.length],v=Number(cfg[f.key]??f.min);
      const adjust=direction=>stage({values:{[f.key]:round(Math.min(f.max,Math.max(f.min,v+direction*f.step)))}});
      lines.push(f.label+' · '+number(v)+' '+f.unit);
      actions.push(button('Otra propiedad',()=>this.index++),button('− '+f.step,()=>adjust(-1)),button('+ '+f.step,()=>adjust(1)),back);
    }else if(this.mode==='position'&&spec){
      const at=this.draft.edits.find(e=>e.id===target.id)?.at||[target.record.object.position.x,target.record.object.position.z];
      lines.push('X '+number(at[0])+' m · Z '+number(at[1])+' m');
      for(const [label,dx,dz] of [['X −',-.5,0],['X +',.5,0],['Z −',0,-.5],['Z +',0,.5]])actions.push(button(label,()=>stage({at:[at[0]+dx,at[1]+dz]})));
      actions.push(back);
    }else if(['sourceId','outputId'].includes(this.mode)&&target?.kind==='robot'){
      const endpoints=this.units().filter(r=>['source','conveyor','processor','palletQueue'].some(k=>r.components[k])).map(r=>({id:r.id,title:r.object.name}));
      for(const e of this.draft.edits)if(e.add&&e.kind==='palletQueue'&&!endpoints.some(r=>r.id===e.id))endpoints.push({id:e.id,title:catalog.byId.get(e.model).title});
      picker(endpoints,e=>stage({links:{[this.mode]:e.id}}));
    }else if(this.mode==='connections'&&target?.kind==='robot'){
      lines.push('Vincula los puntos de recogida y entrega.');
      actions.push(navigate('Entrada','sourceId'),navigate('Salida','outputId'),back);
    }else if(this.mode==='scenarios'){
      if(this.editable)picker([catalog.empty(),...this.saved].map(plan=>({title:plan.name,plan})),({plan})=>this.loadProposal(plan));
      else{lines.push(...this.saved.map(plan=>plan.name+' · '+plan.edits.length+' equipos configurados'));if(!this.saved.length)lines.push('Aún no hay diseños guardados.');actions.push(back);}
    }else if(this.mode==='apply'){
      installedCard();
      const change=target&&this.draft.edits.find(e=>e.id===target.id);
      if(change?.model&&installedModel?.id!==change.model)proposal(catalog.byId.get(change.model));
      lines.push('Iniciar otro turno restablece las cargas y contadores.');
      if(pending&&this.editable)actions.push(button('Confirmar cambio',()=>this.apply()));
      actions.push(back);
    }else if(this.mode==='library'){
      actions.push(navigate('Añadir equipo','add'),navigate('Mis diseños','scenarios'),button('Guardar diseño',()=>this.save()),navigate('Aplicar diseño','apply'),back);
    }else{
      installedCard();
      const change=target&&this.draft.edits.find(e=>e.id===target.id);
      if(change?.model&&installedModel?.id!==change.model)proposal(catalog.byId.get(change.model));
      else if(change?.tool&&change.tool!==live?.catalogueToolId)proposal(catalog.tools.find(m=>m.id===change.tool));
      lines.push(spec?'Puesto · '+target.name:'Elige un equipo de la instalación.');
      actions.push(navigate('Elegir equipo','units'));
      if(spec)actions.push(navigate('Modelos compatibles','models'));
      if(this.editable){
        if(spec)actions.push(navigate('Propiedades','fields'),navigate('Posición','position'));
        if(target?.kind==='robot'){
          if(catalog.compatibleTools(cfg).length)actions.push(navigate('Herramienta','tools'));
          actions.push(navigate('Conexiones','connections'));
        }
        actions.push(navigate('Biblioteca','library'));
      }else if(this.roomId)actions.push(navigate('Diseños de la sala','scenarios'));
      actions.push(button('Comparar',()=>this.open(COMPARE)));
    }
    if(pending && this.editable && this.mode!=='apply')actions.unshift(navigate('Aplicar cambio','apply'));
    return {name:DESIGN,lines:[...lines,this.notice||'Diseño activo · '+this.session.active.name],actions,cards};
  }
  pages(){
    const target=this.target(),row=this.runtime.productionAnalytics.entries.get(target?.id)?.row;
    const state=stateNames[row?.state]||row?.state||'Sin lectura';
    const near={name:NEAR,lines:[target?.name||'Acércate a un equipo o pulsa «Elegir equipo».',target?state+' · Entrada '+number(row?.entryUnits)+' ud · Salida '+number(row?.exitUnits)+' ud':'Detección automática a 3 m.'],actions:[]};
    const component=target?.record?.components[target.kind]||this.runtime.machineComponent(target?.record);
    const finding=equipmentFinding(target?.record,row);
    if(finding)near.lines.push(finding.text);
    let installedModel=null;
    if(target?.kind){
      const spec=catalog.specialists[target.kind],c=component?.config;
      if(c){
        const model=spec.models.find(m=>m.nativeVariant===spec.variant(c));
        installedModel=model;
        if(model)near.lines.push(model.title+(target.kind==='robot'?' · '+(catalog.tools.find(t=>t.toolType===c.tool)?.title||c.tool):''));
        near.lines.push(spec.fields.map(f=>f.label+' '+number(component[f.key]??c[f.key])+' '+f.unit).join(' · '));
      }else near.lines.push('Equipo propuesto.');
    }
    if(target?.record){
      near.cards=[this.modelCards.card('Instalado',installedModel,target.record)];
      if(component?.config)near.actions.push(button('Ver propiedades',()=>{
        this.selectTarget(target.id);this.choose('properties');this.open(DESIGN);
      }));
    }
    if(target?.kind&&this.editable){
      const models=this.alternatives(target);
      for(const model of models)near.actions.push({label:'Cambiar a '+model.title,modelId:model.id,run:()=>this.prepareReplacement(target,model)});
      if(!models.length)near.lines.push('Sin reemplazos compatibles para este puesto.');
    }
    if(target?.kind&&!this.editable)near.lines.push(this.terminal.controller.workflow||this.ctx.editor?.transientPractice?'Esta práctica utiliza equipos predefinidos.':'El anfitrión puede cambiar el equipo.');
    if(component?.config&&!this.ctx.vrMode){
      near.singlePage=true;
      near.lines.push(...this.propertyRows(component.config));
    }
    if(target?.kind)near.actions.push(button('Modelos compatibles',()=>{
      this.selectTarget(target.id);this.choose('models');this.open(DESIGN);
    }));
    near.actions.push(button('Elegir equipo',()=>{this.choose('units');this.open(DESIGN);}));
    if(component&&this.editable){
      const record=target.record,speed=record.writable.find(f=>f.key==='speed');
      if(record.writable.some(f=>f.key==='running'))near.actions.push(button(component.running?'Detener equipo':'Arrancar equipo',()=>this.setOperating(record.id,'running',!component.running)));
      if(speed && Number.isFinite(component.speed)){
        for(const [name,step] of [['Velocidad −',-.1],['Velocidad +',.1]])near.actions.push(button(name,()=>this.setOperating(record.id,'speed',round(Math.max(speed.min??0,Math.min(speed.max??4,component.speed+step))))));
      }
    }
    near.actions.push(button(this.follow?'Fijar equipo':'Seguir proximidad',()=>{this.follow=!this.follow;}),button('Planta y proceso',()=>this.open(PLANT)),button('Diseñar',()=>{this.choose('overview');this.open(DESIGN);}));
    const ids=this.units().map(r=>r.id);
    const members=this.process&&target?.record?(this.runtime.lineLookup?.get(target.id)?.memberIds||[target.id]):ids;
    const sample=this.counters(members);
    const plant={name:PLANT,lines:[this.process&&target?'Proceso de '+target.name:'Toda la instalación',sample.count+' equipos · '+this.runtime.products.size+' cargas físicas · '+number(sample.output)+' ud de salida','Utilización '+number(sample.utilization)+' % · '+number(sample.blockedSeconds)+' s bloqueados'],actions:[button('Toda la planta',()=>{this.process=false;}),button('Proceso del equipo',()=>{this.process=true;}),button('Equipo cercano',()=>this.open(NEAR))]};
    const issue=processFinding(this.runtime,members);
    if(issue)plant.lines.push(issue.name+' · '+issue.text);
    const latest=this.results[this.results.length-1];
    const comparable=latest?this.results.filter(r=>r.workload&&r.workload===latest.workload):[];
    const byDesign=new Map(comparable.map(r=>[r.name,r]));
    const ranked=[...byDesign.values()].sort((a,b)=>b.rate-a.rate);
    const describe=r=>r.name+' · '+number(r.rate)+' ud/min · utilización '+number(r.utilization)+' %';
    const lines=[this.measure?'Muestra en curso · '+number(Math.max(0,60-this.runtime.time+this.measure.time))+' s restantes':'Mide 60 s con los mismos pedidos y existencias iniciales.',...ranked.slice(0,2).map(describe)];
    if(ranked.length>1)lines.push('Diferencia de salida entre ambos diseños · '+number(ranked[0].rate-ranked[1].rate)+' ud/min.');
    const compareActions=[button('Ver diseños',()=>{this.choose('scenarios');this.open(DESIGN);})];
    if(!this.ctx.studio?.room||this.ctx.studio.room.role==='host')compareActions.unshift(button('Medir diseño activo',()=>{if(!this.measure)this.beginMeasurement();}));
    const pages=[near,plant,this.editPage(),{name:COMPARE,lines,actions:compareActions}];
    if(this.results.length)pages.push({name:'Historial de diseños',lines:[...this.results].reverse().map(describe)});
    this.views=new Map(pages.map(p=>[p.name,p.actions||[]]));
    this.cards=new Map(pages.map(p=>[p.name,p.cards||[]]));
    return pages.map(({name,lines,singlePage})=>({name,lines,singlePage}));
  }
  controls(page){return this.views?.get(page?.name)||[];}
  visuals(page){return this.cards?.get(page?.name)||[];}
  statusFor(page){
    if(page?.name===NEAR)return this.notice||'';
    if(page?.name!==DESIGN)return '';
    if(this.mode==='apply')return [this.notice,'Al confirmar se reinician las cargas y los contadores del turno.'].filter(Boolean).join(' ');
    if(this.mode==='models')return page.lines[1];
    return this.notice||'Diseño activo · '+this.session.active.name;
  }
  renderDOM(page){
    const actions=this.controls(page);if(!actions.length)return;
    const {dom,list}=this.terminal;
    const menu=dom.createElement('li'),primary=dom.createElement('li');
    menu.className='wms-equipment-actions';primary.className='wms-equipment-actions wms-equipment-primary';
    for(const a of actions){
      const b=dom.createElement('button');b.type='button';b.textContent=a.label;b.dataset.equipmentAction=a.label;
      b.onclick=()=>this.operation(a.run);
      if(a.modelId)b.dataset.equipmentReplacement=a.modelId;
      (a.modelId||primaryActions.has(a.label)?primary:menu).appendChild(b);
    }
    if(page.name===NEAR){
      if(primary.childElementCount){
        primary.classList.add('wms-equipment-replacements');
        list.insertBefore(primary,list.firstChild);
      }
      if(menu.childElementCount)list.appendChild(menu);
    }else if(menu.childElementCount)list.insertBefore(menu,list.firstChild);
    const cards=this.visuals(page);
    if(cards.length)this.modelCards.render(cards);
    if(page.name!==NEAR&&primary.childElementCount)list.insertBefore(primary,list.firstChild);
  }
  draw(ctx,page){
    ctx.fillStyle='#31515a';ctx.fillRect(714,10,160,50);ctx.fillStyle='#fff';ctx.font='bold 23px sans-serif';ctx.fillText('Equipos',731,43,129);
    const cards=this.visuals(page);
    if(cards.length)this.modelCards.draw(ctx,cards);
    const actions=this.controls(page);
    actions.forEach((a,i)=>{const r=xrButtonRect(i,actions.length);ctx.fillStyle=a.modelId||primaryActions.has(a.label)?'#297862':'#255251';ctx.fillRect(r.x,r.y,r.width,r.height);ctx.fillStyle='#fff';ctx.font='bold 23px sans-serif';ctx.fillText(a.label,r.x+10,r.y+r.height/2+8,252);});
  }
  press(page,x,y){
    if(x>=714&&x<=874&&y>=10&&y<=60){this.open(NEAR);return true;}
    const actions=this.controls(page);
    const a=actions.find((_,i)=>{const r=xrButtonRect(i,actions.length);return x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height;});
    if(!a)return false;this.operation(a.run);return true;
  }
  command(query){return interpret(this,query,{NEAR,PLANT,DESIGN,COMPARE});}
}
