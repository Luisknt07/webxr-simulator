import sessionSchema from '../schema/PracticeSession.cjs';
import PracticePanel from '../ui/PracticePanel.js';
import progressSchema from '../schema/PracticeProgress.cjs';
import ConfigurablePracticeRuntime from '../configurable/runtime/ConfigurablePracticeRuntime.js';
import PracticeWarehouseTerminal from '../configurable/runtime/PracticeWarehouseTerminal.js';
import ReceivingAnalyticsBoard from '../configurable/runtime/ReceivingAnalyticsBoard.js';

const MODULE='sector.logistics-industrial';
const total=queue=>(queue||[]).reduce((sum,entry)=>sum+(entry.units||1),0);
/** Observes and commands the existing simulation. No parallel material stock. */
export default class PracticeController{
 constructor(editor,manifest,options={}){
  this.editor=editor;this.runtime=editor.simulation;this.manifest=manifest;this.plan=manifest.plan;this.options=options;this.config=sessionSchema.normalizeConfig(manifest.evidenceAdapter&&manifest.evidenceAdapter.kind==='workflow'?Object.assign({},manifest,{evidenceAdapter:{kind:'workflow',requirements:manifest.stageBindings},settings:manifest.settings||manifest.plan&&manifest.plan.settings}):manifest);this.workflow=this.config.evidenceAdapter&&this.config.evidenceAdapter.kind==='workflow'?new ConfigurablePracticeRuntime(editor,manifest):null;this.documentaryEvidence=[];
  this.attemptId=options.campaign&&options.campaign.attemptId||'practice-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,12);this.completionSaved=false;this.completionPending=false;this.completionError='';
  if(options.campaign){const campaign=options.campaign,route=progressSchema.routeFor(this.config.practiceId);if(!route||campaign.routeId!==route.id||!campaign.userId)throw Error('La práctica no corresponde a esta campaña o cuenta.');this.campaign={routeId:route.id,userId:campaign.userId,routeTitle:route.title,position:route.practiceIds.indexOf(this.config.practiceId)+1,total:route.practiceIds.length,executionMode:this.config.settings&&this.config.settings.executionMode||'campaign',evaluation:this.config.settings&&this.config.settings.evaluation||'assessed'};const progress=progressSchema.normalize(campaign.progress,campaign.userId),access=progressSchema.access(progress,this.config.practiceId,{author:this.config.settings&&this.config.settings.executionMode==='isolated'});if(!access.allowed)throw Error(access.reason);this.nextPracticeId=this.config.settings&&(this.config.settings.executionMode==='isolated'||this.config.settings.evaluation!=='assessed')?null:access.next;}
  this.projectGeneration=editor.projectGeneration;this.projectId=editor.currentProject&&editor.currentProject.id||'';this.roomId=editor.roomId;this.runtimeRun=this.runtime.runSequence;
  this.selectedSku='';this.identified=false;this.documentValidated=false;this.lastMessage=this.workflow?(this.workflow.lastMessage||'Contrasta la orden y revisa los medios antes de operar.'):'Identifica el producto y prepara los equipos.';this.faultInjected=false;this.faultRecovered=manifest.caseId!=='C';this.disposed=false;this.receiverBaseline=this.receiverCount();
  this.initialUnits=this.inventoryUnits();this.initialSourceUnits=this.sourceCount();
  if(manifest.caseId==='C'&&!this.workflow){this.faultInjected=true;this.machineRecords().forEach(record=>{if(record.components.processor||record.components.robot||record.components.vehicle||record.components.conveyor)this.runtime.setVariable(record.id,'emergency',true);});}
  this.session=new sessionSchema.PracticeSession(this.config,{snapshot:()=>this.snapshot(),onEvent:event=>{this.runtime.event(this.config.sourceId,'practice-'+event.type,this.plan.id+' · '+event.type);if(event.type==='step-completed'&&event.guard==='close'&&this.config.settings?.receivingDesign&&this.campaign)Promise.resolve().then(()=>this.recordCompletion());if(event.type==='practice-passed'){this.lastMessage='Práctica aprobada · '+event.score+' puntos.';if(this.campaign)Promise.resolve().then(()=>this.recordCompletion());}}});
  if(this.workflow&&options.panel!==false&&typeof document!=='undefined'&&editor.ctx&&editor.ctx.camera)this.warehouse=new PracticeWarehouseTerminal(this,document);
  if(options.panel!==false&&typeof document!=='undefined')this.panel=new PracticePanel({controller:this,host:options.host||document.body});
  if(manifest.receivingAnalytics){this.receivingAnalytics=new ReceivingAnalyticsBoard(editor,manifest);this.receivingAnalytics.update(this.workflow?()=>this.workflow.snapshot():null);}
 }
 current(){return!this.disposed&&(!this.options.isCurrent||this.options.isCurrent()===true)&&(!this.editor.projectModules||this.editor.projectModules.canShowLevel('sector.logistics-industrial'))&&this.runtime.active!==false&&this.runtime.runSequence===this.runtimeRun&&this.editor.projectGeneration===this.projectGeneration&&this.editor.roomId===this.roomId&&(this.editor.currentProject&&this.editor.currentProject.id||'')===this.projectId;}
 records(ids){return(ids||[]).map(id=>this.runtime.records.get(id)).filter(Boolean);}
 availableTools(){return this.plan.id==='I23'&&Array.isArray(this.manifest.toolOptions)?this.manifest.toolOptions.slice(0,8).filter(row=>{const stand=row&&this.runtime.records.get(row.standId);return row&&/^equipment\.tool\.[a-z0-9-]{1,80}$/.test(row.id)&&['gripper','vacuum'].includes(row.tool)&&stand&&stand.object&&stand.object.parent;}).map(row=>({id:row.id,title:String(row.title||row.id).slice(0,180),standId:row.standId,tool:row.tool})):[];}
 availability(mode){return typeof this.options.availability==='function'?this.options.availability(mode):{ready:true,reasons:[]};}
 toolRobot(){const record=this.records(this.manifest.robotIds)[0];if(!record||!record.components.robot||!record.object.parent||!this.availableTools().length)throw Error('No hay un acoplamiento de herramienta disponible en esta práctica.');return record;}
 observeRequirement(requirement){const observed={};for(const row of requirement.observe||[]){const actor=this.runtime.records.get(requirement.objectId);if(!actor||!actor.object||!actor.object.parent)throw Error('El actor observado ya no está disponible.');let value;if(row.component==='world'&&row.path==='receiverUnits')value=Math.max(0,this.receiverCount()-this.receiverBaseline);else if(row.component==='robot'&&row.path==='config.catalogueToolId')value=actor.components.robot&&actor.components.robot.config.catalogueToolId||'';else if(row.component==='robot'&&row.path==='completed')value=actor.components.robot&&actor.components.robot.completed;else throw Error('Observación de componente no admitida.');observed[row.component+'.'+row.path]=value;}return observed;}
 changeTool(toolId){
  const option=this.availableTools().find(row=>row.id===toolId);if(!option)throw Error('Selecciona una herramienta compatible del soporte de esta celda.');const step=this.config.steps[this.session.done.length];if(!step||!['prepare','operate','inspect'].includes(step.guard))throw Error('El cambio de herramienta corresponde a la preparación y acoplamiento, no a este paso.');
  const record=this.toolRobot(),robot=record.components.robot;if(robot.powered||robot.running||robot.phase!=='idle'||robot.entry||robot.candidate||robot.processingProduct||(robot.queue||[]).length||robot.requested||Array.from(this.runtime.products.values()).some(product=>product.robotOwnerId===record.id||product.robotReservedBy===record.id))throw Error('Aísla y detén el robot vacío antes de cambiar la herramienta.');
  const document=this.editor.document;if(!document||!document.getBehaviors||!document.setBehaviors)throw Error('Falta el documento transitorio del equipo.');const previous=document.getBehaviors(record.object),next=previous.map(config=>config.type==='robot'?Object.assign({},config,{tool:option.tool,catalogueToolId:option.id,powered:false,running:false}):config),writable=record.writable.slice(),stats={enabled:robot.enabled,emergency:robot.emergency,paused:robot.paused};for(const key of ['elapsed','received','receivedUnits','completed','deliveredUnits','busySeconds','idleSeconds','setupSeconds','processSeconds','blockedSeconds','downSeconds','distance','batteryPercent','speed'])if(Number.isFinite(robot[key]))stats[key]=robot[key];
  const bind=()=>{robot.config=document.getBehaviors(record.object).find(config=>config.type==='robot');if(!robot.config)throw Error('El documento ya no contiene el robot.');record.configurations=record.configurations.map(config=>config.type==='robot'?robot.config:config);this.runtime.robotRuntime.attach(record,robot);record.writable=writable.slice();Object.assign(robot,stats);record.object.updateWorldMatrix(true,true);const world=this.runtime.ctx&&this.runtime.ctx.collisionWorld;if(world&&world.invalidate)world.invalidate();this.runtime.refreshVariables();};
  try{document.setBehaviors(record.object,next);bind();}catch(error){document.setBehaviors(record.object,previous);bind();throw error;}
  this.runtime.event(record.id,'practice-tool-changed',option.id);this.lastMessage='Herramienta acoplada en el modelo real: '+option.title+'. Prepara el robot para probar un ciclo.';return true;
 }
 machineRecords(){return this.records(this.manifest.processIds.concat(this.manifest.conveyorIds||[]));}
 sourceCount(){return this.records(this.manifest.sourceIds).reduce((sum,record)=>sum+total(record.components.source&&record.components.source.queue||record.components.palletQueue&&record.components.palletQueue.queue),0);}
 receiverCount(){return this.records(this.manifest.receiverIds).reduce((sum,record)=>sum+(record.components.palletQueue?record.components.palletQueue.receivedUnits||0:record.components.source?record.components.source.receivedUnits||total(record.components.source.queue):0),0);}
 inventoryUnits(){const entries=new Map();this.runtime.sourceRuntime.entries.forEach(entry=>{entries.set(entry.id,entry.units||1);});this.runtime.products.forEach(product=>{const entry=product.sourceEntry;if(entry)entries.set(entry.id,entry.units||1);else if(product.record){const metadata=this.runtime.productMetadata(product);entries.set('authored:'+product.record.id,metadata.units||1);}});return Array.from(entries.values()).reduce((sum,value)=>sum+value,0);}
 operatedUnits(){return this.machineRecords().reduce((maximum,record)=>{const c=record.components;return Math.max(maximum,c.processor?c.processor.completedUnits||0:c.conveyor?c.conveyor.exitUnits||0:c.robot?c.robot.deliveredUnits||c.robot.completedUnits||c.robot.completed||c.robot.cycles||0:c.vehicle?Math.max(c.vehicle.entry?this.config.expectedUnits:0,c.vehicle.deliveredUnits||0,c.vehicle.training?c.vehicle.training.completed.length*this.config.expectedUnits:0):0);},0);}
 snapshot(){
  if(!this.current())throw Error('La práctica pertenece a otra ejecución o proyecto.');
  if(this.workflow)return this.workflow.snapshot();
  const machines=this.machineRecords(),states=machines.map(record=>record.components.processor||record.components.robot||record.components.vehicle||record.components.conveyor);
  const receiverUnits=Math.max(0,this.receiverCount()-this.receiverBaseline),vehicle=this.records(this.manifest.vehicleIds)[0],training=vehicle&&vehicle.components.vehicle.training;
  return{sourceUnits:this.sourceCount(),processedUnits:this.operatedUnits(),receiverUnits,totalUnits:this.inventoryUnits(),initialUnits:this.initialUnits,time:this.runtime.time,
   blocked:false,paused:states.some(state=>state.paused),emergency:states.some(state=>state.emergency),selectedSku:this.selectedSku,identified:this.identified,
   prepared:states.every(state=>state.enabled!==false&&state.powered!==false&&state.running!==false&&!state.paused&&!state.emergency),documentValidated:this.documentValidated,
   destinationConfirmed:receiverUnits>=this.config.expectedUnits&&(!training||training.completed.length>0),faultInjected:this.faultInjected,faultRecovered:this.faultRecovered,documentaryEvidence:this.documentaryEvidence,documentaryObservations:this.config.evidenceAdapter?this.config.evidenceAdapter.requirements.filter(row=>row.observe&&row.observe.length).map(row=>({eventId:row.eventId,objectId:row.objectId,observed:this.observeRequirement(row)})):[]};
 }
 state(){
  const session=this.session.state(),world=this.current()?this.snapshot():null,step=this.config.steps[this.session.done.length],requirement=step&&this.config.evidenceAdapter&&this.config.evidenceAdapter.kind==='documentary'&&this.config.evidenceAdapter.requirements.find(row=>row.guard===step.guard),actor=requirement&&this.runtime.records.get(requirement.objectId),toolRobot=this.records(this.manifest.robotIds)[0],nativeActions=(this.manifest.nativeActions||[]).filter(action=>['feed','cycle','dispatch'].includes(action));
  return{order:this.workflow&&this.manifest.receiving?{orderId:this.manifest.receiving.orderId,lotId:this.manifest.receiving.lotId,dockId:'E02',expectedUnits:this.config.expectedUnits,expectedPallets:this.plan.fixture&&this.plan.fixture.pallets||6,pallets:(world&&world.pallets||[]).map(row=>({id:row.id,sku:row.sku,units:row.units,massKg:row.massKg}))}:null,workflowActions:this.workflow?this.workflow.actions():[],plan:this.plan,session,world,lastMessage:this.lastMessage,step,documentaryStep:requirement&&Object.assign({},requirement,{actorName:actor&&actor.object&&actor.object.name||requirement.objectId}),evidenceKind:this.config.evidenceAdapter?this.config.evidenceAdapter.kind:'material',caseId:this.config.caseId,
   campaign:this.campaign?Object.assign({},this.campaign,{nextPracticeId:this.session.done.length===6&&!this.session.passed?null:this.nextPracticeId,comparison:this.completionComparison||null,completionSaved:this.completionSaved,completionPending:this.completionPending,completionError:this.completionError}):null,
   availableTools:this.availableTools(),mountedToolId:toolRobot&&toolRobot.components.robot&&toolRobot.components.robot.config.catalogueToolId||'',nativeActions:nativeActions.length?['prepare',...nativeActions]:[],guideAvailable:typeof this.options.onGuide==='function',documentationAvailable:typeof this.options.onDocumentation==='function'||typeof this.options.onGuide==='function',layoutAvailable:typeof this.options.onLayout==='function'||typeof this.options.onGuide==='function',exitAvailable:typeof this.options.onExit==='function',canConfigure:typeof this.options.onRestart==='function',canConfigureAll:typeof this.options.onConfigure==='function'};
 }
 roomLedger(){
  if(!this.workflow)return null;
  return {practiceId:this.config.practiceId,workflow:this.workflow.state,operations:this.workflow.operations?.state,
   checkpoint:this.session.baseline?this.session.serialize():null,message:this.lastMessage};
 }
 applyRoomLedger(value){
  if(!this.workflow||value?.practiceId!==this.config.practiceId||value.workflow?.version!==1)return;
  const copy=state=>JSON.parse(JSON.stringify(state));
  this.workflow.state=copy(value.workflow);
  if(this.workflow.operations&&value.operations?.version===1)this.workflow.operations.state=copy(value.operations);
  this.workflow.syncVehicleInterlock?.();
  const checkpoint=value.checkpoint;
  if(checkpoint&&this.lastRoomSequence!==checkpoint.sequence){
   this.session.restore(checkpoint);this.lastRoomSequence=checkpoint.sequence;
  }
  if(typeof value.message==='string')this.lastMessage=value.message;
  this.panel?.update();
 }
 perform(action,value={}){
  if(!this.current())return false;
  const studio=this.editor.ctx?.studio;
  if(studio?.room&&this.editor.transientPractice&&studio.room.role!=='host'){
   if(studio.room.role==='observer'){this.lastMessage='El observador puede consultar el avance de la sala.';return false;}
   const command=action==='workflow-command'?value.command:action,fields=action==='workflow-command'?value.values||{}:value;
   this.lastMessage='Operación enviada al anfitrión.';
   studio.connection.action({type:'practice-command',action:command,fields}).catch(error=>{if(this.current()){this.lastMessage=error.message;this.panel?.update();}});
   return true;
  }
  try{
   this.session.observe();
   if(this.workflow&&action!=='verify'){const result=this.workflow.command(action==='workflow-command'?value.command:action,action==='workflow-command'?value.values||{}:value);this.lastMessage=result&&result.message||this.workflow.lastMessage||'Acción enviada al proceso real.';this.session.observe();if(this.panel)this.panel.update();return result!==false;}
   if(action==='record'){
    const step=this.config.steps[this.session.done.length],requirement=step&&this.config.evidenceAdapter&&this.config.evidenceAdapter.kind==='documentary'&&this.config.evidenceAdapter.requirements.find(row=>row.guard===step.guard);if(!requirement)throw Error('La operación activa requiere evidencia material, no un registro documental.');
    const actor=this.runtime.records.get(requirement.objectId);if(!actor||!actor.object||!actor.object.parent)throw Error('El actor documental asignado no está disponible en esta instalación.');const entry=sessionSchema.validateRecord(requirement,Object.assign({},value,{observed:this.observeRequirement(requirement)}));entry.time=this.runtime.time;this.documentaryEvidence=this.documentaryEvidence.filter(row=>row.guard!==entry.guard).concat([entry]);this.runtime.event(requirement.objectId,'practice-documentary-record',this.config.practiceId+' · '+entry.eventId);this.lastMessage='Registro contrastado: '+(requirement.title||entry.eventId)+'. Verifica el paso para continuar.';
   }else if(action==='isolate-tool'){const record=this.toolRobot();this.runtime.command(record.id,'stop');this.runtime.command(record.id,'powerOff');this.lastMessage='Robot detenido y sin alimentación para el intercambio manual. Comprueba que no lleve carga.';
   }else if(action==='change-tool'){this.changeTool(value.toolId);
   }else if(action==='identify'){this.selectedSku=String(value.sku||'').trim();const matching=new Set();this.runtime.sourceRuntime.entries.forEach(entry=>{if(entry.ownerId&&entry.spec&&entry.spec.id===this.selectedSku)matching.add(entry.id);});this.runtime.products.forEach(product=>{const metadata=this.runtime.productMetadata(product),config=product.record&&product.record.components.product&&product.record.components.product.config;if(metadata.sku===this.selectedSku||config&&config.sku===this.selectedSku||product.sourceEntry&&product.sourceEntry.spec.id===this.selectedSku)matching.add(product.object.uuid);});this.identified=matching.size>0&&this.selectedSku===this.config.sku;this.lastMessage=this.identified?'SKU identificado en el origen de esta práctica.':'El SKU no coincide con la carga asignada.';}
   else if(action==='prepare'){
    if(this.faultInjected&&!this.faultRecovered)throw Error('Diagnostica y resuelve primero la incidencia del caso C.');
    this.machineRecords().forEach(record=>{const c=record.components;if(c.processor||c.robot||c.vehicle||c.conveyor){this.runtime.setVariable(record.id,'powered',true);this.runtime.setVariable(record.id,'paused',false);this.runtime.setVariable(record.id,'running',true);}});this.lastMessage='Equipos preparados; revisa los estados del proceso.';
   }else if(action==='feed'){
    let ok=false;this.records(this.manifest.sourceIds).forEach(record=>{if(record.components.source)ok=this.runtime.sourceRuntime.command(record,'dispatch')||ok;});this.lastMessage=ok?'Unidad transferida por el puerto real de entrada.':'No se ha transferido material. Comprueba preparación, espacio e interfaces.';
   }else if(action==='cycle'){
    let ok=false;this.machineRecords().forEach(record=>{if(record.components.processor){this.runtime.setVariable(record.id,'operatorAvailable',true);ok=true;}else if(record.components.robot)ok=this.runtime.robotRuntime.command(record,'cycle')||ok;});this.lastMessage=ok?'Ciclo solicitado al controlador nativo.':'Usa los controles del vehículo para ejecutar el traslado.';
   }else if(action==='dispatch'){
    let ok=false;this.records(this.manifest.processIds).forEach(record=>{if(record.components.processor)ok=this.runtime.sourceRuntime.dispatch(record,record.components.processor.output)||ok;});this.lastMessage=ok?'Salida transferida conservando la carga.':'La salida espera material, espacio o una interfaz alineada.';
   }else if(action==='inspect'){
    const s=this.snapshot(),count=Number(value.count);this.documentValidated=count===this.config.expectedUnits&&this.identified&&s.processedUnits>0&&Math.abs(s.totalUnits-s.initialUnits)<.00001;this.lastMessage=this.documentValidated?'Conteo y trazabilidad contrastados con el estado real.':'El conteo, el SKU o las evidencias del proceso no coinciden.';
   }else if(action==='diagnose'){
    if(!this.faultInjected||this.faultRecovered)throw Error('No hay una incidencia activa por resolver.');
    if(value.kind!==this.plan.incidentKind)throw Error('La causa seleccionada no coincide con la incidencia observada.');
    this.machineRecords().forEach(record=>{if(record.components.processor||record.components.robot||record.components.vehicle||record.components.conveyor){this.runtime.setVariable(record.id,'emergency',false);this.runtime.setVariable(record.id,'paused',false);this.runtime.setVariable(record.id,'powered',true);this.runtime.setVariable(record.id,'running',true);}});this.faultRecovered=true;this.lastMessage='Causa registrada y permiso de proceso restablecido. No se ha añadido material.';
   }else if(action==='verify'){const result=this.session.act(value.guard||this.config.steps[this.session.done.length].guard,{sku:this.selectedSku});this.lastMessage=result.reason;}
   else throw Error('Acción de práctica desconocida.');
   this.session.observe();if(this.panel)this.panel.update();return true;
  }catch(error){if(['record','diagnose','change-tool','workflow-command'].includes(action))this.session.reject(action,error.message);this.lastMessage=error.message;if(this.panel)this.panel.update();return false;}
 }
 update(){if(!this.current())return;if(this.warehouse)this.warehouse.update();if(this.workflow&&this.workflow.update)this.workflow.update();this.session.observe();this.narrate();if(this.receivingAnalytics)this.receivingAnalytics.update(this.workflow?()=>this.workflow.snapshot():null);if(this.panel&&(!this.panelNextAt||Date.now()>=this.panelNextAt)){this.panelNextAt=Date.now()+125;this.panel.update();}}
 narrate(){const settings=this.config.settings,voice=this.editor.ctx&&this.editor.ctx.voiceAssistant;if(!settings||!settings.helps.voice||!voice||typeof voice.speak!=='function')return;const step=this.config.steps[this.session.done.length],key=this.attemptId+':'+(step?step.id:'passed');if(this.narratedKey===key||this.voiceRetryAt&&Date.now()<this.voiceRetryAt||voice.value&&voice.value.listening)return;if(typeof voice.setEnabled==='function'&&!this.voiceActivated){voice.setEnabled(true);this.voiceActivated=true;}const text=step?step.title+'. '+step.action:this.session.state().passed?'Práctica aprobada. El resultado se guardará en tu cuenta.':'';if(voice.speak(text,undefined,key))this.narratedKey=key;else this.voiceRetryAt=Date.now()+5000;}

 completionReceipt(){return progressSchema.receipt(this.config,this.session,{attemptId:this.attemptId,routeId:this.campaign&&this.campaign.routeId,sourceSha256:this.plan.sourceSha256||progressSchema.SOURCE_SHA256});}
 async recordCompletion(){
  if(!this.current()||!this.campaign||this.completionSaved||this.completionPending||(!this.session.passed&&!this.session.receivingResult()))return false;
  this.completionPending=true;this.completionError='';
  try{
   if(typeof this.options.onPassed!=='function')throw Error('Falta la conexión de progreso de la cuenta.');
   const result=await this.options.onPassed(this.completionReceipt());
   if(!this.current())return false;
   if(result===false)throw Error('El servidor no confirmó el resultado.');
   this.completionSaved=true;this.completionComparison=result?.comparison||null;
   if(!this.session.passed)this.lastMessage='Resultado guardado. Ajusta tu estrategia y repite el intento.';
   else if(this.campaign.executionMode==='isolated'||this.campaign.evaluation!=='assessed')this.lastMessage='Ensayo guardado. Puedes probar otra distribución y comparar los resultados.';
   else if(this.nextPracticeId)this.lastMessage='Resultado guardado. Puedes continuar con '+this.nextPracticeId+'.';
   else this.lastMessage='Ruta completada. Tu resultado está guardado.';
   return true;
  }catch(error){
   if(this.current()){this.completionError=error.message;this.lastMessage='Falta guardar el resultado. '+error.message;}
   return false;
  }finally{
   this.completionPending=false;if(this.panel&&!this.disposed)this.panel.update();
  }
 }
 async save(){if(!this.current())return false;if(this.campaign){if(this.session.passed||this.session.receivingResult())return this.recordCompletion();if(typeof this.options.onSave!=='function')return false;const result=await this.options.onSave({practiceId:this.config.practiceId,routeId:this.campaign.routeId,attemptId:this.attemptId,config:this.config,checkpoint:this.session.serialize(),result:this.session.state(),sourceSha256:this.plan.sourceSha256||progressSchema.SOURCE_SHA256});if(!this.current())return false;this.lastMessage='Intento guardado para tu cuenta. La siguiente operación requiere superar ésta.';if(this.panel)this.panel.update();return result!==false;}if(!this.editor.canEditDocument())return false;const studio=this.editor.document.studio,moduleData=Object.assign({},studio.moduleData),data=Object.assign({},moduleData[MODULE]);const row={practiceId:this.config.practiceId,caseId:this.config.caseId,mode:this.config.mode,difficulty:this.config.difficulty,roomId:this.roomId,checkpoint:this.session.serialize(),result:this.session.state(),sourceSha256:this.plan.sourceSha256,recordedAt:new Date().toISOString(),inventoryScope:'isolated-practice-copy'};data.attempts=(data.attempts||[]).concat([row]).slice(-64);while(data.attempts.length>1&&JSON.stringify(data).length>450000)data.attempts.shift();moduleData[MODULE]=data;this.editor.document.setStudio({moduleData});await this.editor.saveProject();this.lastMessage='Intento guardado con sus evidencias y puntuación. Reabrir el nivel inicia un nuevo ensayo con el lote original.';if(this.panel)this.panel.update();return true;}
 next(){if(!this.current()||!this.campaign||!this.session.passed||!this.completionSaved||!this.nextPracticeId||typeof this.options.onNext!=='function')return false;return this.options.onNext(this.nextPracticeId);}
 requirement(){return this.state().documentaryStep||null;}
 guide(){return this.current()&&this.options.onGuide&&this.options.onGuide('guide',this.manifest);}
 video(){return this.current()&&this.config.practiceId==='CEDI-01'&&this.options.onGuide&&this.options.onGuide('video',this.manifest);}
 diagram(){return this.current()&&this.options.onGuide&&this.options.onGuide('diagram',this.manifest);}
 documentation(){return this.current()&&(this.options.onDocumentation?this.options.onDocumentation({articleId:this.plan.key||'nexus-practices-2026:'+this.config.practiceId}):this.options.onGuide&&this.options.onGuide('documentation',this.manifest));}
 layout(){return this.current()&&(this.options.onLayout?this.options.onLayout(this.manifest):this.options.onGuide&&this.options.onGuide('layout',this.manifest));}
 exit(){return this.current()&&this.options.onExit&&this.options.onExit();}
 configure(){return this.current()&&this.options.onConfigure&&this.options.onConfigure();}
 restart(settings){if(!this.current())return false;if(this.options.onRestart)return this.options.onRestart(settings);if(settings){this.lastMessage='Cambia la configuración desde el anfitrión para crear un intento nuevo.';return false;}this.editor.stopRuntime();this.editor.startRuntime();}
 dispose(){this.disposed=true;if(this.warehouse)this.warehouse.dispose();const voice=this.editor.ctx&&this.editor.ctx.voiceAssistant;if(voice&&voice.activeAutomaticKey&&voice.activeAutomaticKey.indexOf(this.attemptId+':')===0&&voice.stop)voice.stop(false);if(this.receivingAnalytics)this.receivingAnalytics.dispose();if(this.workflow&&this.workflow.dispose)this.workflow.dispose();if(this.panel)this.panel.dispose();}
}
