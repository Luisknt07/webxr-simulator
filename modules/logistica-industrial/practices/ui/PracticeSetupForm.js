import layoutCoordinates from '../schema/PracticeLayoutCoordinates.cjs';
import CediOperatingDataForm from './CediOperatingDataForm.js';
import operatingData from '../configurable/CediOperatingData.cjs';
import PracticeConfigurationPreview from './PracticeConfigurationPreview.js';
import practiceDevice from './PracticeDevice.cjs';
const node=(tag,className,text)=>{const element=document.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=String(text);return element;};
const clone=value=>JSON.parse(JSON.stringify(value));
const modeLetter={manual:'M',semiautomatic:'S',automatic:'A'};
const text=value=>typeof value==='string'?value:value&&value.text||'';
const choices=rows=>(rows||[]).map((row,index)=>typeof row==='string'?{id:['A','B','C'][index]||String(index),title:row}:{id:row.id||row.value,title:row.name||row.title||row.label||row.id});
/** One complete attempt form. It configures data; the host validates real assets. */
export default class PracticeSetupForm{
 constructor(host,{record,definition,index,settings,manifest,capability,access,plan,onStart,onDocumentation,onChange,executionModeLocked=false,purpose='play',guidedSetup=false,onJoinRoom,previewFactory,inputContext,userId=''}={}){
  this.designKey='smarttwin.receiving.designs.v1.'+(userId||'guest');
  this.guidedSetup=guidedSetup;this.stepIndex=0;this.reviewedThrough=0;this.record=record;this.definition=definition||record;this.index=index||{};this.options={capability,access,plan,manifest,onStart,onDocumentation,onChange,purpose,executionModeLocked,previewFactory,inputContext};this.disposed=false;this.busy=false;this.submitError='';this.invalidLayout=new Set();this.isCedi=/^CEDI-/.test(record.id);this.helpsCustomized=!!(settings&&settings.helps);this.invalidCediData=false;
  this.settings=Object.assign({caseId:'A',difficulty:1,mode:'manual',executionMode:'campaign',equipmentSelections:{},layout:{preset:'prepared',overrides:[]},helps:{text:true,voice:false,hints:'guided'},evaluation:'assessed',device:'desktop'},settings||{});
  this.settings.equipmentSelections=Object.assign({},this.settings.equipmentSelections);this.settings.layout=clone(this.settings.layout);this.settings.helps=Object.assign({},this.settings.helps);if(this.isCedi)this.settings.cediData=clone(this.settings.cediData||operatingData.defaults());
  this.root=node('section','st-practice-setup');this.root.setAttribute('aria-label','Configurar intento de '+record.id);host.appendChild(this.root);
  this.root.setAttribute('data-live-preview','true');this.editorArea=node('div','st-practice-setup-editor');this.root.appendChild(this.editorArea);
  const tabs=node('nav','st-practice-setup-tabs');tabs.setAttribute('aria-label','Secciones de la configuración');this.tabs=tabs;this.editorArea.appendChild(tabs);for(const[id,label]of[['configuration','Configuración'],...(this.isCedi?[['data','Productos y pedidos']]:[]),['guide','Misiones y guía']]){const button=node('button','',label);button.type='button';button.setAttribute('data-practice-setup-pane',id);button.addEventListener('click',()=>this.setPane(id));button.setAttribute('aria-pressed',String(id==='configuration'));tabs.appendChild(button);}this.root.setAttribute('data-setup-pane','configuration');
  this.form=node('div','st-practice-setup-configuration');this.preview=node('div','st-practice-setup-preview');this.guide=node('aside','st-practice-setup-guide');this.editorArea.appendChild(this.form);this.editorArea.appendChild(this.guide);this.root.appendChild(this.preview);this.fields={};this.helpInputs={};
  if(record.id==='CEDI-01'){const video=node('button','st-practice-video-launch','Ver videoguía · configuración y seis misiones');video.type='button';video.setAttribute('data-practice-video-guide','');video.addEventListener('click',()=>this.openVideoGuide());this.form.appendChild(video);}
  this.form.appendChild(node('h3','','Tu intento'));const suggested=node('button','st-practice-suggested','Usar ajustes sugeridos');suggested.type='button';suggested.setAttribute('data-practice-suggested','');suggested.title='Restablece modalidad y ayudas; conserva tus productos y pedidos';suggested.addEventListener('click',()=>this.useSuggested());this.form.appendChild(suggested);
  this.select('caseId','Caso',choices(record.cases||record.casesABC||[{id:'A',title:'A · Caso base'},{id:'B',title:'B · Alternativa'},{id:'C',title:'C · Incidencia'}]));
  this.select('difficulty','Dificultad',[{id:1,title:'Guiada'},{id:2,title:'Configurable'},{id:3,title:'Diagnóstico y mejora'}]);
  this.select('mode','Automatización',[{id:'manual',title:'M · Manual / mecanizada'},{id:'semiautomatic',title:'S · Semiautomatizada'},{id:'automatic',title:'A · Automatizada por subproceso'}]);
  this.form.appendChild(node('p','st-practice-note','Dificultad y automatización son independientes. Las restricciones físicas se mantienen en todos los niveles.'));
  this.select('executionMode','Recorrido',[{id:'isolated',title:'Modo libre · elegir y repetir'},{id:'campaign',title:'Progresivo · avance en orden'}]);this.fields.executionMode.disabled=executionModeLocked;this.modeExplanation=node('section','st-practice-mode-explanation');this.form.appendChild(this.modeExplanation);
  this.select('evaluation','Evaluación',[{id:'assessed',title:'Con puntuación y evidencias'},{id:'practice',title:'Ensayo sin evaluación'}]);
  this.deviceNote=node('p','st-practice-note');this.deviceNote.setAttribute('data-practice-device','automatic');this.form.appendChild(this.deviceNote);
  const helps=node('fieldset','st-practice-helps');helps.appendChild(node('legend','','Ayudas'));this.form.appendChild(helps);
  for(const[key,label]of[['text','Instrucciones en texto'],['voice','Guía por voz']]){const wrapper=node('label','st-practice-check'),input=node('input');input.type='checkbox';input.checked=this.settings.helps[key]===true;this.helpInputs[key]=input;input.setAttribute('data-practice-help',key);input.addEventListener('change',()=>{this.settings.helps[key]=input.checked;this.changed();});wrapper.appendChild(input);wrapper.appendChild(document.createTextNode(label));helps.appendChild(wrapper);}
  this.hints=node('select');for(const[id,title]of[['guided','Paso a paso'],['on-request','Pistas al solicitarlas'],['none','Sin pistas']]){const option=node('option','',title);option.value=id;this.hints.appendChild(option);}this.hints.value=this.settings.helps.hints;this.hints.setAttribute('data-practice-help','hints');this.hints.addEventListener('change',()=>{this.settings.helps.hints=this.hints.value;this.helpsCustomized=true;this.changed();});this.field(helps,'Pistas',this.hints);
  this.equipment=node('section','st-practice-setup-equipment');this.form.appendChild(this.equipment);this.layout=node('section','st-practice-setup-layout');this.form.appendChild(this.layout);
  if(this.isCedi){this.data=node('div','st-practice-setup-data');this.editorArea.appendChild(this.data);this.dataForm=new CediOperatingDataForm(this.data,{value:this.settings.cediData,practiceId:record.id,onGuide:guidedSetup?null:()=>this.setPane('guide'),onNavigate:guidedSetup?id=>this.goStep(id):undefined,onChange:result=>{this.invalidCediData=!result.valid;this.cediDataError=result.error||'';if(result.valid)this.settings.cediData=result.value;this.invalidateReview();this.changed();}});this.invalidCediData=!this.dataForm.valid;}
  this.previewView=previewFactory?previewFactory(this.preview,{record,onGuide:()=>this.setPane('guide'),onExpand:value=>this.root.setAttribute('data-preview-expanded',String(value))}):new PracticeConfigurationPreview(this.preview,{record,onGuide:()=>this.setPane('guide'),onExpand:value=>this.root.setAttribute('data-preview-expanded',String(value))});
  this.fixture=node('p','st-practice-fixture');this.form.appendChild(this.fixture);this.responsibilities=node('div','st-practice-responsibilities');this.form.appendChild(this.responsibilities);
  this.guide.appendChild(node('h3','','Seis misiones dentro de la práctica'));const steps=node('ol','st-practice-steps');for(const step of record.steps||[]){const row=node('li');row.appendChild(node('strong','',step.title||step.name));row.appendChild(node('span','',step.action||step.description||''));steps.appendChild(row);}this.guide.appendChild(steps);this.guide.appendChild(node('p','st-practice-note','Basta aprobar un caso para avanzar en campaña. Las alternativas no crean nuevas tarjetas ni niveles obligatorios.'));
  const docs=node('button','st-practice-doc-button','Consultar guía y diagramas');docs.type='button';docs.addEventListener('click',()=>onDocumentation&&onDocumentation({articleId:record.key,practiceId:record.id}));this.guide.appendChild(docs);
  this.footer=node('footer','st-practice-setup-footer');this.status=node('p','st-practice-status');this.status.setAttribute('role','status');this.footer.appendChild(this.status);this.start=node('button','st-practice-create','Validar e iniciar práctica');this.start.type='button';this.start.addEventListener('click',()=>this.advance());this.footer.appendChild(this.start);this.root.appendChild(this.footer);if(guidedSetup)this.buildSteps(onJoinRoom);this.changed(true);
 }
 field(parent,label,input){const wrapper=node('label','st-practice-field',label);wrapper.appendChild(input);parent.appendChild(wrapper);return input;}
 select(key,label,rows){const control=node('select');for(const row of rows){const option=node('option','',row.title);option.value=String(row.id);control.appendChild(option);}control.value=String(this.settings[key]);control.setAttribute('data-practice-setting',key);control.addEventListener('change',()=>{if(this.disposed||control.disabled)return;if(key==='mode'){this.settings.equipmentSelections={};if(this.record.id!=='CEDI-01')this.settings.layout={preset:'prepared',overrides:[]};this.customLayout=false;}this.settings[key]=key==='difficulty'?Number(control.value):control.value;if(key==='difficulty'&&!this.helpsCustomized){this.settings.helps.hints=['guided','on-request','none'][this.settings.difficulty-1];if(this.hints)this.hints.value=this.settings.helps.hints;}this.invalidateReview();this.changed(key==='mode');});this.fields[key]=control;return this.field(this.form,label,control);}
 modeData(){const all=this.definition.configurations||this.definition.layouts||this.definition.modes||{};if(Array.isArray(all))return all.find(row=>row.id===this.settings.mode||row.mode===this.settings.mode||row.id===modeLetter[this.settings.mode]||row.code===modeLetter[this.settings.mode])||all[['manual','semiautomatic','automatic'].indexOf(this.settings.mode)]||{};return all[this.settings.mode]||all[modeLetter[this.settings.mode]]||{};}
 renderEquipment(){
  this.equipment.textContent='';this.equipment.appendChild(node('h4','','Equipos y accesorios'));
  const mode=this.modeData(),rows=mode.equipment||mode.elements||this.definition.equipment||[];
  const bindings=this.options.plan?this.options.plan(this.settings).layoutBindings||[]:[];
  const allowed=bindings.filter(row=>(row.allowedEquipmentIds||[]).length>1).map(row=>({
   alias:row.alias, title:row.sourceName, defaultId:row.defaultEquipmentId||row.allowedEquipmentIds[0],
   options:row.equipmentChoices||row.allowedEquipmentIds.map(id=>({id,name:id}))
  }));
  if(Array.isArray(allowed)&&allowed.length){for(const entry of allowed){const alias=entry.alias||entry.id,select=node('select');for(const option of entry.options||[]){const nodeOption=node('option','',option.title||option.label||option.name||option.id);nodeOption.value=option.id||option.catalogueEquipmentId;select.appendChild(nodeOption);}select.value=this.settings.equipmentSelections[alias]||entry.defaultId||select.options[0]&&select.options[0].value||'';select.setAttribute('data-practice-equipment',alias);select.addEventListener('change',()=>{if(select.value===entry.defaultId)delete this.settings.equipmentSelections[alias];else this.settings.equipmentSelections[alias]=select.value;this.changed();});this.field(this.equipment,alias+' · '+(entry.title||entry.name||'Equipo compatible'),select);}}
  else this.equipment.appendChild(node('p','st-practice-note','Kit preparado de la modalidad. Se reutilizan los activos y accesorios compatibles; no se añaden otras modalidades ocultas.'));
  if(Array.isArray(rows)&&rows.length){const list=node('ul','st-practice-kit');for(const row of rows)list.appendChild(node('li','',(row.alias||row.id||'')+' · '+(row.name||row.title||row.asset_id||'Equipo')+' × '+(row.quantity||row.count||1)));this.equipment.appendChild(list);}
 }
 receivingLayout(){
  const s=operatingData.receivingScenarios,settings=this.settings,design=s.design(settings.receivingDesign),root=this.layout;
  root.textContent='';this.invalidLayout.clear();settings.receivingDesign=design;
  root.appendChild(node('h4','','Compara distribuciones de recepción'));
  root.appendChild(node('p','st-practice-note','Las tres propuestas reciben la misma orden de 6 pallets y 48 cajas. La estimación usa las distancias del plano y velocidades de referencia. Tu resultado se medirá al operar.'));
  const refresh=()=>{this.invalidateReview();this.receivingLayout();this.changed();};
  const assign=change=>{settings.receivingDesign=s.design({...design,...change});};
  const dropdown=(parent,label,values,current,choose)=>{
   const input=node('select');
   for(const [id,title] of Object.entries(values)){const option=node('option','',title);option.value=id;input.appendChild(option);}
   input.value=String(current);input.addEventListener('change',()=>{choose(input.value);refresh();});this.field(parent,label,input);return input;
  };
  const button=(parent,title,click)=>{const el=node('button','st-cedi-data-action',title);el.type='button';el.addEventListener('click',click);parent.appendChild(el);return el;};
  const selectors=node('div','st-receiving-selectors');root.appendChild(selectors);
  dropdown(selectors,'Meta de comparación',s.goals,design.goal,goal=>assign({goal}));
  dropdown(selectors,'Tu papel',s.roles,design.role,role=>assign({role}));
  root.appendChild(node('p','st-practice-note',s.roleInstructions[design.role]));
  root.appendChild(node('p','st-receiving-rule',s.rules.version+' · '+s.goalRules[design.goal].label+'. Para aprobar, completa las seis misiones con al menos '+s.rules.passScore+' puntos.'));
  const grid=node('div','st-receiving-options');root.appendChild(grid);
  const estimates=s.proposals.map(p=>({...s.forecast({...settings,layout:s.layout(p),receivingDesign:{...design,readers:p.readers}}),proposal:p}));
  const best=s.rank(estimates,design.goal)[0];
  for(const row of estimates){
   const preset=row.proposal,card=node('article','st-cedi-preset-card');grid.appendChild(card);
   card.appendChild(node('strong','',preset.name));
   card.appendChild(node('p','',row.metres+' m de conducción · '+Math.ceil(row.seconds/60)+' min estimados · '+row.readers+' lector'+(row.readers===1?'':'es')));
   if(row===best)card.appendChild(node('small','','Mejor estimación para tu meta'));
   const use=button(card,'Usar distribución',()=>{settings.layout=s.layout(preset);assign({name:preset.name,readers:preset.readers});this.placing=null;refresh();});
   use.setAttribute('aria-pressed',String(preset.name===design.name&&preset.readers===design.readers&&['E04','E08'].every(k=>s.station(settings,k).join()===s.station({layout:s.layout(preset)},k).join())));
  }
  const edit=node('fieldset','st-receiving-design');edit.appendChild(node('legend','','Personaliza tu escenario'));root.appendChild(edit);
  const title=node('input');title.maxLength=60;title.value=design.name;this.field(edit,'Nombre del escenario',title);
  title.addEventListener('change',()=>{assign({name:title.value.trim()||design.name});refresh();});
  dropdown(edit,'Lectores de código en E04',{1:'1 lector',2:'2 lectores',3:'3 lectores'},design.readers,v=>assign({readers:Number(v)}));
  this.setReceivingPosition=(alias,x,z)=>{
   const next={alias,x:Math.round(x*10)/10,z:Math.round(z*10)/10,yaw:0};
   if(!s.positionAllowed(next)){this.placementMessage.textContent='Fuera de la zona reservada. '+s.stations[alias].title+' admite X '+s.stations[alias].x.join(' a ')+' y Z '+s.stations[alias].z.join(' a ')+' m.';return;}
   settings.layout={preset:'prepared',overrides:[...settings.layout.overrides.filter(v=>v.alias!==alias),next]};
   assign({name:s.proposals.some(p=>p.name===design.name)?'Mi distribución':design.name});this.placing=null;refresh();
  };
  this.previewView.onPlace=(x,z)=>{if(this.placing&&this.steps?.[this.stepIndex]?.id==='mode')this.setReceivingPosition(this.placing,x,z);};
  for(const [alias,station] of Object.entries(s.stations)){
   const group=node('div','st-receiving-coordinates');edit.appendChild(group);
   button(group,alias+' · '+station.title,()=>{this.placing=alias;this.placementMessage.textContent='Haz clic en el plano 2D para ubicar '+alias+'. X '+station.x.join(' a ')+' · Z '+station.z.join(' a ')+' m.';this.previewView.focusStation?.(s.station(settings,alias));});
   const pos=s.station(settings,alias),inputs=[];
   for(const [index,axis] of ['x','z'].entries()){
    const input=node('input');input.type='number';input.step='.1';input.min=String(station[axis][0]);input.max=String(station[axis][1]);input.value=String(pos[index]);inputs.push(input);this.field(group,axis.toUpperCase()+' (m)',input);
    input.addEventListener('change',()=>{if(input.value!==''&&input.checkValidity())this.setReceivingPosition(alias,Number(inputs[0].value),Number(inputs[1].value));else{input.value=String(pos[index]);this.placementMessage.textContent='Mantén la estación dentro de su zona de trabajo.';}});
   }
  }
  this.placementMessage=node('p','st-practice-note','Selecciona la mesa o la terminal para situarla en el plano. Los muelles y pasillos quedan reservados para la maniobra.');this.placementMessage.setAttribute('role','status');edit.appendChild(this.placementMessage);
  const f=s.forecast(settings);edit.appendChild(node('p','',f.metres+' m de conducción · '+f.walk+' m a pie · '+Math.ceil(f.seconds/60)+' min estimados en tu distribución.'));
  const saved=this.savedReceiving()||[];
  button(edit,'Guardar escenario en este navegador',()=>{
   const value={design:s.design({...design,name:title.value.trim()||design.name}),layout:clone(settings.layout)};
   try{localStorage.setItem(this.designKey,JSON.stringify([...saved.filter(v=>v.design.name!==value.design.name),value].slice(-24)));refresh();this.placementMessage.textContent='Escenario guardado. Puedes recuperarlo en esta cuenta y navegador.';}catch{this.placementMessage.textContent='El navegador no pudo guardar el escenario.';}
  });
  if(saved.length){const savedList=node('div','st-receiving-saved');edit.appendChild(savedList);savedList.appendChild(node('strong','','Mis escenarios'));for(const v of saved)button(savedList,v.design.name,()=>{settings.receivingDesign=clone(v.design);settings.layout=clone(v.layout);refresh();});}
 }
 savedReceiving(){
  try{return JSON.parse(localStorage.getItem(this.designKey)||'[]').filter(v=>{try{return !!operatingData.receivingScenarios.design(v.design)&&v.layout?.preset==='prepared'&&Array.isArray(v.layout.overrides)&&v.layout.overrides.every(operatingData.receivingScenarios.positionAllowed);}catch{return false;}});}catch{return [];}
 }
 choiceCards(key,control,rows){
  const grid=node('div','st-receiving-options');const cards=[];
  grid.setAttribute('role','group');grid.setAttribute('aria-label',{participation:'Participación',caseId:'Caso de la práctica',difficulty:'Dificultad',mode:'Automatización'}[key]);
  control.parentNode.setAttribute('data-choice-source',key);
  for(const [value,title,detail] of rows){
   const btn=node('button','st-practice-choice');btn.type='button';btn.appendChild(node('strong','',title));btn.appendChild(node('span','',detail));btn.setAttribute('data-choice',value);
   btn.addEventListener('click',()=>{control.value=value;control.dispatchEvent(new Event('change',{bubbles:true}));});grid.appendChild(btn);cards.push([value,btn]);
  }
  const sync=()=>{for(const [id,btn] of cards)btn.setAttribute('aria-pressed',String(String(control.value)===id));};sync();control.addEventListener('change',sync);
  this.choiceUpdates=this.choiceUpdates||[];this.choiceUpdates.push(sync);return grid;
 }
 renderLayout(){
  if(this.record.id==='CEDI-01'&&this.guidedSetup&&operatingData.receivingScenarios){this.receivingLayout();return;}
  if(this.isCedi&&!this.options.manifest){this.layout.textContent='';this.invalidLayout.clear();this.layout.appendChild(node('h4','','Instalación CEDI compartida'));this.layout.appendChild(node('p','st-practice-note','Las cinco operaciones usan la misma instalación en U de una planta compartida. Los ajustes espaciales se realizan en el editor o sobre el montaje activo; las coordenadas de los dibujos de origen no son posiciones actuales.'));if((this.settings.layout.overrides||[]).length){const restore=node('button','','Restaurar distribución común');restore.type='button';restore.addEventListener('click',()=>{this.settings.layout={preset:'prepared',overrides:[]};this.customLayout=false;this.renderLayout();this.changed();});this.layout.appendChild(restore);}return;}
  this.layout.textContent='';this.invalidLayout.clear();this.layout.appendChild(node('h4','','Distribución'));const select=node('select');for(const[id,label]of[['prepared','Layout preparado'],['custom','Ajustar posiciones permitidas']]){const option=node('option','',label);option.value=id;select.appendChild(option);}select.value=this.customLayout?'custom':'prepared';select.setAttribute('data-practice-layout','preset');select.addEventListener('change',()=>{this.customLayout=select.value==='custom';this.settings.layout.preset='prepared';if(!this.customLayout)this.settings.layout.overrides=[];this.renderLayout();this.changed();});this.field(this.layout,'Layout',select);
  const mode=this.modeData(),rows=mode.equipment||mode.elements||[],plan=this.options.plan?this.options.plan(this.settings):Object.assign({},this.record,{mode:this.settings.mode});
  if(this.customLayout){
   if(this.settings.difficulty===1){this.layout.appendChild(node('p','st-practice-note','Elige dificultad Configurable o Diagnóstico y mejora para modificar la distribución.'));return;}
   if(!rows.length){this.layout.appendChild(node('p','st-practice-note','La edición espacial se realiza en el editor. Este intento conserva el layout preparado validado.'));return;}
   this.layout.appendChild(node('p','st-practice-note',this.options.manifest?'Coordenadas del montaje activo en metros. Se conservan los ajustes registrados.':'Coordenadas X/Z centradas del plano, en metros. Los ajustes técnicos del montaje se comprobarán al prepararlo.'));
   for(const row of rows){const alias=row.alias||row.id,center=layoutCoordinates.pose(plan,row,this.options.manifest),override=this.settings.layout.overrides.find(value=>value.alias===alias);const group=node('div','st-practice-layout-row');group.appendChild(node('strong','',alias));for(const axis of ['x','z']){const input=node('input');input.type='number';input.step='.1';input.min='-250';input.max='250';input.value=String(override&&override[axis]!==undefined?override[axis]:center[axis]);input.setAttribute('data-practice-position',alias+':'+axis);input.addEventListener('change',()=>{const next=Number(input.value);if(!Number.isFinite(next)||Math.abs(next)>250){input.setAttribute('aria-invalid','true');this.invalidLayout.add(alias+':'+axis);this.changed(false,true);return;}input.removeAttribute('aria-invalid');this.invalidLayout.delete(alias+':'+axis);let value=this.settings.layout.overrides.find(value=>value.alias===alias);if(!value){value=Object.assign({alias},center);this.settings.layout.overrides.push(value);}value[axis]=next;this.changed();});this.field(group,axis.toUpperCase()+' · m',input);}this.layout.appendChild(group);}
  }
  const restore=node('button','','Restaurar posiciones');restore.type='button';restore.addEventListener('click',()=>{this.customLayout=false;this.settings.layout={preset:'prepared',overrides:[]};this.renderLayout();this.changed();});this.layout.appendChild(restore);
 }
 setPane(id){if(this.disposed)return;if(this.guidedSetup){const step=this.steps.find(row=>row.pane===id);if(step)this.goStep(step.id);return;}this.showPane(id);}
 showPane(id){this.root.setAttribute('data-setup-pane',id);for(const button of this.tabs.children)button.setAttribute('aria-pressed',String(button.getAttribute('data-practice-setup-pane')===id));}
 buildSteps(onJoinRoom){
  this.root.setAttribute('data-guided','true');
  const field=key=>this.fields[key].parentNode;
  const participation=node('section','st-practice-session-choice');this.form.appendChild(participation);
  if(this.record.id==='CEDI-01'){
   const figure=node('figure','st-receiving-intro'),image=node('img');
   image.src='modules/logistica-industrial/practices/configurable/assets/catalog/CEDI-01.webp';image.alt='Camión acoplado al muelle de recepción';image.width=768;image.height=512;image.decoding='async';
   const caption=node('figcaption');caption.appendChild(node('strong','','Tu turno en recepción'));
   const route=node('ol');for(const step of ['Confirma la orden de 48 cajas en el muelle.','Descarga los seis pallets y clasifica cada lote en inspección.','Entrega la mercancía y compara tu resultado con la meta.'])route.appendChild(node('li','',step));
   caption.appendChild(route);figure.appendChild(image);figure.appendChild(caption);participation.appendChild(figure);
  }
  this.participation=node('select');for(const [id,title]of [['solo','Individual'],['group','Crear sala para mi grupo']]){const opt=node('option','',title);opt.value=id;this.participation.appendChild(opt);}
  this.field(participation,'Participación',this.participation);
  participation.appendChild(node('p','st-practice-note','Al crear una sala, tus invitados usarán los productos, pedidos y equipos de este intento.'));
  if(onJoinRoom){
   const label=node('label','st-practice-field','O entrar con una invitación'),code=node('input');code.type='text';code.maxLength=2048;code.placeholder='Código o enlace de la sala';label.appendChild(code);participation.appendChild(label);
   const join=node('button','st-cedi-data-action','Entrar a la sala invitada');join.type='button';join.addEventListener('click',async()=>{if(this.busy||this.disposed)return;try{await onJoinRoom(code.value);}catch(error){this.status.textContent=error.message;code.focus?.();}});participation.appendChild(join);
  }
  const reception=this.record.id==='CEDI-01';
  const choice=(key,rows)=>{const grid=this.choiceCards(key,this.fields[key],rows);this.form.appendChild(grid);return grid;};
  const sessionCards=this.choiceCards('participation',this.participation,[['solo','Individual','Realiza las operaciones y revisa tus propios indicadores.'],['group','En equipo','Comparte el mismo almacén, el inventario y las herramientas con tu grupo.']]);participation.insertBefore(sessionCards,this.participation.parentNode);
  const caseCards=choice('caseId',reception?[['A','A · Recepción programada','Seis pallets conformes. Contrasta la orden y entrega las 48 cajas en E07.'],['B','B · Pedido prioritario','Registra P01 primero. Planifica el recorrido de los cinco pallets restantes.'],['C','C · Daño en recepción','Inspecciona el daño, retén el pallet afectado en E05 y libera los conformes en E07.']]:[['A','Operación habitual','Resuelve el flujo previsto de esta práctica.'],['B','Alternativa de operación','Compara el montaje alternativo con la distribución base.'],['C','Incidencia','Revisa los puntos de diagnóstico que indica la guía de esta práctica.']]);
  const modeCards=choice('mode',reception?[['manual','Manual','Conduce el montacargas, cuenta las cajas y registra cada lectura.'],['semiautomatic','Semiautomatizada','Descarga y detén el pallet en E04. El lector y la báscula capturan los datos. Tú clasificas y registras.'],['automatic','Automatizada','E04 lee el pallet y registra la mercancía conforme. Tú confirmas las retenciones y entregas cada pallet en su destino.']]:[['manual','Manual','Opera los equipos directamente.'],['semiautomatic','Semiautomatizada','Comparte tareas con los equipos del montaje.'],['automatic','Automatizada','Supervisa los subprocesos descritos en la guía.']]);
  const levelCards=choice('difficulty',[['1','Guiada','Sigue la instrucción de cada misión.'],['2','Configurable','Solicita una pista cuando la necesites.'],['3','Diagnóstico','Interpreta los datos de la operación con mayor autonomía.']]);
  this.steps=[
   {id:'participation',title:'Sesión',nodes:[participation]},
   {id:'case',title:'Caso',nodes:[caseCards,field('caseId'),this.form.querySelector('.st-practice-suggested'),this.form.querySelector('.st-practice-video-launch')]},
   {id:'difficulty',title:'Dificultad',nodes:[levelCards,field('difficulty')]},
   {id:'mode',title:'Automatización y equipos',nodes:[modeCards,field('mode'),this.equipment,this.layout,this.fixture,this.responsibilities]},
   {id:'evaluation',title:'Evaluación y ayudas',nodes:[field('executionMode'),field('evaluation'),this.deviceNote,this.form.querySelector('.st-practice-helps'),this.modeExplanation]},
   ...(this.isCedi?[['products','Productos'],['purchases','Compras'],['inventory','Inventario'],['demand','Pedidos'],['capacity','Capacidad']].map(([id,title])=>({id,title,pane:'data'})):[]),
   {id:'guide',title:'Misiones y recorrido',pane:'guide'}
  ].map(row=>({pane:'configuration',...row}));
  this.form.addEventListener('change',()=>{this.invalidateReview();this.paintStep();});
  this.back=node('button','st-practice-setup-back','Atrás');this.back.type='button';this.back.addEventListener('click',()=>{if(this.stepIndex>0)this.goStep(this.steps[this.stepIndex-1].id);});this.footer.insertBefore(this.back,this.start);
  this.stepLabel=node('strong','st-practice-current-step');this.stepLabel.setAttribute('aria-live','polite');this.editorArea.insertBefore(this.stepLabel,this.tabs);
 }
 invalidateReview(){if(this.guidedSetup)this.reviewedThrough=this.stepIndex;}
 goStep(id){
  const next=this.steps?.findIndex(row=>row.id===id);if(this.disposed||this.busy||next==null||next<0||next>this.reviewedThrough)return;
  this.stepIndex=next;this.paintStep();
 }
 paintStep(){
  const step=this.steps[this.stepIndex];this.showPane(step.pane);
  for(const update of this.choiceUpdates||[])update();
  this.stepLabel.textContent='Paso '+(this.stepIndex+1)+' de '+this.steps.length+' · '+step.title;
  for(const child of this.form.children)child.hidden=!(step.nodes||[]).includes(child);
  for(const button of this.tabs.children){const pane=button.getAttribute('data-practice-setup-pane');button.disabled=this.steps.findIndex(row=>row.pane===pane)>this.reviewedThrough;}
  if(this.dataForm){this.dataForm.quickStart.hidden=step.id!=='products';for(const [id,button]of Object.entries(this.dataForm.buttons))button.disabled=this.steps.findIndex(row=>row.id===id)>this.reviewedThrough;if(step.pane==='data')this.dataForm.selectPane(step.id);}
  this.back.disabled=this.busy||this.stepIndex===0;
  if(this.stepIndex<this.steps.length-1){this.start.textContent='Confirmar y continuar';this.start.disabled=this.busy||!this.allowed;this.start.setAttribute('data-practice-next',step.id);}
  else{this.start.removeAttribute('data-practice-next');this.start.textContent=this.busy?'Preparando escenario…':this.participation.value==='group'?'Iniciar en sala grupal':this.previewOnly?'Preparar montaje':this.settings.executionMode==='campaign'?'Iniciar recorrido progresivo':'Iniciar modo libre';}
  if(this.allowed&&!this.busy&&!this.submitError)this.status.textContent=this.stepIndex===this.steps.length-1?'Revisa el recorrido y comienza cuando estés listo.':'Confirma '+step.title.toLowerCase()+' para pasar a '+this.steps[this.stepIndex+1].title.toLowerCase()+'.';
 }
 advance(){
  if(!this.guidedSetup||this.stepIndex===this.steps.length-1)return this.submit();
  if(this.disposed||this.busy||!this.allowed)return;
  this.reviewedThrough=Math.max(this.reviewedThrough,this.stepIndex+1);this.goStep(this.steps[this.stepIndex+1].id);
 }
 useSuggested(){
  if(this.disposed||this.busy)return;
  Object.assign(this.settings,{caseId:'A',difficulty:1,mode:'manual',equipmentSelections:{},layout:{preset:'prepared',overrides:[]},helps:{text:true,voice:false,hints:'guided'}});
  if(this.record.id==='CEDI-01')this.settings.receivingDesign=operatingData.receivingScenarios.design();
  this.invalidateReview();this.customLayout=false;this.helpsCustomized=false;
  for(const[key,control]of Object.entries(this.fields))control.value=String(this.settings[key]);
  for(const[key,control]of Object.entries(this.helpInputs))control.checked=this.settings.helps[key];
  this.hints.value='guided';this.changed(true);
 }
 suspendPreview(){if(this.previewView&&this.previewView.suspend)this.previewView.suspend();}
 changed(structural=false,preserveError=false){
  if(this.disposed)return;this.settings.device=practiceDevice.detect(this.options.inputContext);if(this.deviceNote)this.deviceNote.textContent=practiceDevice.description(this.options.inputContext)+'. Entra en realidad virtual con el botón VR del visor; las misiones y la guía se consultan con sus mandos.';if(!preserveError)this.submitError='';if(structural){this.renderEquipment();this.renderLayout();}else if(this.customLayout&&this.settings.difficulty===1)this.renderLayout();
  const mode=this.modeData(),description=Array.isArray(this.record.modes)?this.record.modes[['manual','semiautomatic','automatic'].indexOf(this.settings.mode)]:mode;
  this.fixture.textContent='Insumos del caso: '+text(this.record.fixtureText||this.definition.fixtureText||this.record.initialConditions||'Consulta el kit y el manifiesto validados del caso.');
  this.responsibilities.textContent='Responsabilidades · '+text(mode.actorsText||mode.actors||mode.responsibilities||description&&description.actions||'La automatización sólo afecta los subprocesos configurados; las tareas humanas se mantienen indicadas en las misiones.');
  this.renderExplanation();const availability=this.options.capability?this.options.capability(this.settings.mode,this.settings):{ready:false,reasons:['Falta comprobar las capacidades reales.']},access=this.options.access?this.options.access(this.settings):{allowed:true};this.previewOnly=availability.ready!==true&&availability.canConfigure===true;this.allowed=(availability.ready===true||this.previewOnly)&&access.allowed!==false&&!this.invalidLayout.size&&!this.invalidCediData;
  this.status.textContent=this.invalidCediData?this.cediDataError||'Revisa los datos CEDI antes de iniciar.':this.invalidLayout.size?'La posición debe ser un número entre −250 y 250 metros.':this.submitError||(!access.allowed?access.reason:!availability.ready?(availability.reasons||['Modalidad no disponible.']).join(' · '):'Revisaremos compatibilidad, insumos, espacio y rutas antes de comenzar.');
  this.start.disabled=this.busy||!this.allowed;this.start.textContent=this.busy?'Preparando escenario…':this.options.purpose==='author'?'Crear montaje editable':this.previewOnly?'Preparar montaje · sin evaluación':this.settings.executionMode==='campaign'?'Iniciar recorrido progresivo':'Iniciar modo libre';if(this.previewView&&this.previewView.setValidation)this.previewView.setValidation(!this.invalidCediData&&!this.invalidLayout.size);if(this.previewView&&this.previewView.update)this.previewView.update(this.settings);if(this.guidedSetup)this.paintStep();if(this.options.onChange)this.options.onChange(this.settings);
 }
 renderExplanation(){
  if(!this.modeExplanation)return;this.modeExplanation.textContent='';const guide=operatingData.operationalGuide({mode:this.settings.mode,difficulty:this.settings.difficulty,executionMode:this.settings.executionMode}),mode=this.modeData();this.modeExplanation.appendChild(node('h4','','Qué cambia en este intento'));for(const [title,content]of [['Trabajo del usuario',text(mode.actorsText)||guide.mode.operator],['Equipos y sistema',text(mode.changeText)||guide.mode.system],['Dificultad '+this.settings.difficulty,guide.difficulty.help+' '+guide.difficulty.objective],['Ayuda seleccionada',({guided:'Paso a paso visible','on-request':'Pistas sólo al solicitarlas',none:'Sin pistas de respuesta'})[this.settings.helps.hints]+'. '+(this.settings.helps.text?'Texto activo. ':'Texto desactivado. ')+(this.settings.helps.voice?'Voz activada.':'Voz desactivada.')],['Recorrido',guide.execution.progression]]){const row=node('p');row.appendChild(node('strong','',title+': '));row.appendChild(document.createTextNode(content||''));this.modeExplanation.appendChild(row);}this.modeExplanation.appendChild(node('small','','Cambiar dificultad no inyecta fallos ficticios ni anula las restricciones físicas. La disponibilidad indica si la combinación puede evaluarse o sólo consultarse.'));
 }
 async submit(){if(this.disposed||this.busy||!this.options.onStart||(this.guidedSetup&&this.stepIndex!==this.steps.length-1))return;this.changed();if(!this.allowed)return;this.busy=true;this.changed();this.suspendPreview();try{await this.options.onStart(clone(this.settings),{createRoom:this.participation?.value==='group'});}catch(error){if(!this.disposed)this.submitError=error.message||String(error);}finally{this.busy=false;if(!this.disposed){this.start.disabled=!this.allowed;this.changed(false,true);}}}
 async openVideoGuide(){if(this.disposed||this.busy||this.videoLoading||this.videoDialog)return;this.videoLoading=true;try{const module=await import(/* webpackChunkName: "receiving-video-guide" */ './ReceivingVideoGuide.js');if(this.disposed)return;this.suspendPreview();this.videoDialog=module.openReceivingVideoDialog({chapter:'configuration',inputContext:this.options.inputContext,onClose:()=>{this.videoDialog=null;if(!this.disposed&&this.previewView)this.previewView.update(this.settings);}});}catch(error){if(!this.disposed){this.submitError=error.message;this.changed(false,true);}}finally{this.videoLoading=false;}}
 dispose(){this.disposed=true;if(this.videoDialog)this.videoDialog.dispose();this.videoDialog=null;if(this.dataForm)this.dataForm.dispose();if(this.previewView)this.previewView.dispose();this.root.remove();}
}
