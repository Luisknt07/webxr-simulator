import progressSchema from '../schema/PracticeProgress.cjs';
import sessionSchema from '../schema/PracticeSession.cjs';
import recipes from '../configurable/Recipes.cjs';
import PracticeSetupForm from '../ui/PracticeSetupForm.js';
import {drawPracticeLayout} from '../ui/PracticeLayoutCanvas.js';
import practiceRoutes from '../schema/PracticeNavigation.cjs';
import practiceDevice from '../ui/PracticeDevice.cjs';
const node=(tag,text,parent)=>{const element=document.createElement(tag);if(text!==undefined)element.textContent=text;if(parent)parent.appendChild(element);return element;};
const safeImage=value=>value&&typeof value.src==='string'&&/^modules\/logistica-industrial\/practices\/(?:configurable\/)?assets\/[A-Za-z0-9_./-]+\.(png|jpg|svg)$/.test(value.src)&&!value.src.includes('..');
const modes=['manual','semiautomatic','automatic'];
/** Account-owned attempts; catalogue previews never award progress or consume a project quota. */
export default class PracticeCampaignHost {
 constructor(studio){this.studio=studio;this.editor=studio.editor;this.client=studio.client;this.generation=0;this.attempt=null;this.progress=null;this.userId='';this.busy=false;this.browsers=new Set();this.preview=null;this.disposed=false;}
 identity(){return this.client.user&&this.client.user.id||'';}
 assertIdentity(owner,generation){if(this.disposed||!owner||owner!==this.identity()||generation!==this.generation)throw Error("La cuenta o el intento cambió durante la operación.");}
 identityChanged(){const owner=this.identity();if(owner===this.userId)return;this.disposePreviewTools();const hadPractice=!!(this.attempt||this.preview||this.editor.transientPractice);this.generation++;this.progress=null;this.userId=owner;this.closeGuide();if(this.previewBanner)this.previewBanner.remove();this.preview=null;if(hadPractice){this.revoked=true;this.attempt=null;this.editor.stopRuntime();this.editor.document.rooms.forEach(entry=>{entry.root.visible=false;});}for(const browser of this.browsers)if(browser.setProgress)browser.setProgress(null,owner);if(hadPractice)this.notifyLayout();}
 disposePreviewTools(){if(this.previewSceneTools)this.previewSceneTools.dispose();this.previewSceneTools=null;}
 async refresh(){const owner=this.identity(),generation=this.generation;if(!owner)throw Error("Inicia sesión para consultar las prácticas y conservar resultados.");const result=await this.client.request('GET','/practices/progress');this.assertIdentity(owner,generation);this.progress=progressSchema.normalize(result.progress,owner);this.capabilities=result.capabilities||[];for(const browser of this.browsers)browser.setProgress(this.progress,owner);return this.progress;}
 availability(id,mode,settings={}){return recipes.availability(id,mode,settings);}
 navigationSettings(params){return practiceRoutes.readPracticeSettings(params,{userId:this.identity(),window});}
 openCatalogue(){
  if(this.editor.editorEnabled){const url=new URL('/play',window.location.origin);return window.open(url.href,'_blank','noopener');}
  if(this.editor.ctx&&this.editor.ctx.vrMode)return this.studio.open('scenes');
  return window.location.assign(new URL('/play',window.location.origin).href);
 }
 async catalogue(host,options={}){
  const owner=this.identity(),generation=this.generation;host.textContent="Cargando CEDI y Smart Factory…";
  if(!owner){host.textContent="Inicia sesión para consultar y guardar las prácticas.";const login=node('button',"Iniciar sesión",host);login.addEventListener('click',()=>this.studio.open('account'));return null;}
  const [module]=await Promise.all([import(/* webpackChunkName: "logistics-practice-browser" */ '../ui/PracticeBrowser.js'),this.refresh()]);this.assertIdentity(owner,generation);if(host.isConnected===false)return null;host.textContent='';
  const browser=new module.default(host,{mode:'campaign',identity:()=>this.client.user,progress:()=>this.progress,availability:(id,mode,settings)=>this.availability(id,mode,settings),isAvailable:()=>owner===this.identity(),onClose:options.onClose||(()=>this.studio.close()),onDocumentation:target=>this.openGuide('documentation',target),onJoinRoom:code=>this.studio.prepareRoomEntry(()=>this.studio.joinRoom(this.studio.roomCode(code))),onStart:(id,settings,entry={})=>{
   if(this.editor.editorEnabled){const url=practiceRoutes.practiceURL(window.location.origin,id,sessionSchema.normalizeAttemptSettings(settings),{userId:owner,window});const target=new URL(url);if(entry.createRoom)target.searchParams.set('group','create');return window.open(target.href,'_blank','noopener');}
   return this.startConfigured(id,settings,entry);
  }});this.browsers.add(browser);const dispose=browser.dispose.bind(browser);browser.dispose=()=>{this.browsers.delete(browser);dispose();};return browser;
 }
 async compileConfigured(id,settings){
  const compiler=await import(/* webpackChunkName: "logistics-practice-scenes" */ './PracticeSceneBuilder.js');
  return compiler.compilePracticeProject(id,{...settings,nativeDocument:this.editor.document,operationOnly:true});
 }
 async prepareSharedDocument(recipe,project){
  if(recipe?.version!==1||recipe.sourceSha256!==progressSchema.SOURCE_SHA256)throw Error('La sala usa otra edición de las prácticas.');
  const owner=this.identity(),generation=this.generation;
  const settings=recipes.normalizedOptions(recipe.settings);
  const prepared=await this.compileConfigured(recipe.practiceId,settings);
  this.assertIdentity(owner,generation);
  this.disposePreviewTools();this.closeGuide();this.previewBanner?.remove();this.previewBanner=null;
  this.attempt=null;this.preview=null;this.revoked=false;
  return {...project,name:prepared.name,document:prepared.document,transientPractice:true,allowedRoomIds:['hall']};
 }
 async startConfigured(id,settings,entry={}){
  const result=await this.launch(id,settings);
  if(entry.createRoom){await this.studio.createSharedRoom();this.studio.open('rooms');}
  return result;
 }
 async launch(id,settings={}){
  if(this.busy)throw Error('Espera a que termine de prepararse el escenario.');if(this.editor.editorEnabled)throw Error("Abre las prácticas en el visualizador para conservar el proyecto que estás editando.");if(this.studio.room)throw Error('Sal de la sala compartida antes de iniciar un ensayo individual.');
  const owner=this.identity(),generation=this.generation;this.assertIdentity(owner,generation);this.busy=true;const previousAttempt=this.attempt,previousPreview=this.preview;
  try{
   const canonical=recipes.normalizedOptions(practiceDevice.settings(settings,this.editor.ctx)),availability=this.availability(id,canonical.mode,canonical),permission=progressSchema.access(this.progress,id,{author:canonical.executionMode==='isolated'});if(!permission.allowed)throw Error(permission.reason);
   let result=null;if(availability.ready){result=await this.client.request('POST','/practices/attempts',Object.assign({practiceId:id},canonical));this.assertIdentity(owner,generation);}else if(!availability.canConfigure)throw Error(availability.reasons.join(' '));
   const chosen=result?result.attempt.settings:canonical;this.assertIdentity(owner,generation);const prepared=await this.compileConfigured(id,chosen);this.assertIdentity(owner,generation);
   this.disposePreviewTools();if(this.previewBanner){this.previewBanner.remove();this.previewBanner=null;}this.editor.projectSync.stop();this.editor.stopRuntime();this.attempt=result&&result.attempt||null;this.preview=result?null:{practiceId:id,settings:chosen,availability};if(result){this.progress=progressSchema.normalize(result.progress,owner);this.capabilities=result.capabilities||this.capabilities||[];}
   await this.editor.applyServerProject({id:'practice-'+(result?result.attempt.id:'preview-'+id),name:prepared.name,revision:0,document:prepared.document,transientPractice:true,access:{canEdit:false,canView:true,role:'viewer'},allowedRoomIds:['hall']},{roomId:'hall',accessGeneration:this.editor.accessView&&this.editor.accessView.identityGeneration});this.assertIdentity(owner,generation);
   this.studio.close();this.closeGuide();this.revoked=false;this.editor.home();this.editor.hooks.unlock();this.editor.clearNavigation();this.frameInitialView();
   const url=practiceRoutes.practiceURL(window.location.origin,id,sessionSchema.normalizeAttemptSettings(chosen),{userId:owner,window});history.replaceState(null,'',url);
   if(this.preview)this.previewNotice();this.notifyLayout();return{attempt:this.attempt,previewOnly:!!this.preview,reports:prepared.reports};
  }catch(error){if(owner===this.identity()&&generation===this.generation){this.attempt=previousAttempt;this.preview=previousPreview;}throw error;}finally{this.busy=false;}
 }
 activeManifest(){if(this.revoked)return null;const studio=this.editor.document&&this.editor.document.studio,data=studio&&studio.moduleData&&studio.moduleData['sector.logistics-industrial'];return data&&(data.levels||[]).find(row=>row.roomId===this.editor.roomId);}
 frameInitialView(){
  const editor=this.editor,ctx=editor&&editor.ctx,manifest=this.activeManifest(),doc=editor&&editor.document;
  if(!ctx||editor.active||ctx.vrMode||!manifest||!doc||typeof doc.getObject!=='function')return false;
  const camera=ctx.camera,rig=ctx.cameraRig;if(!camera||!rig||!camera.position||!rig.position||typeof camera.lookAt!=='function'||typeof camera.position.set!=='function'||typeof rig.position.set!=='function')return false;
  // All CEDI operations start at the same pedestrian reference inside their
  // shared installation. A level's distant corner is not its walking entry.
  const initial=manifest.facility&&manifest.facility.initialView,root=typeof doc.getRoot==='function'&&doc.getRoot(editor.roomId);
  if(/^CEDI-0[1-5]$/.test(manifest.practiceId)&&initial&&root&&camera.position.clone&&Array.isArray(initial.eye)&&Array.isArray(initial.target)&&initial.eye.length===3&&initial.target.length===3&&initial.eye[1]>=1.5&&initial.eye[1]<=2.1&&[...initial.eye,...initial.target].every(value=>Number.isFinite(value)&&Math.abs(value)<=500)){
   if(typeof root.updateWorldMatrix==='function')root.updateWorldMatrix(true,false);const eye=root.localToWorld(camera.position.clone().set(...initial.eye)),target=root.localToWorld(camera.position.clone().set(...initial.target)),world=ctx.collisionWorld;
   if(!world||typeof world.canOccupyCapsule!=='function'||world.canOccupyCapsule(eye,{radius:.3,height:1.65})){rig.position.set(eye.x,eye.y-1.65,eye.z);if(rig.quaternion&&typeof rig.quaternion.set==='function')rig.quaternion.set(0,0,0,1);camera.position.set(0,1.65,0);if(typeof rig.updateWorldMatrix==='function')rig.updateWorldMatrix(true,true);camera.lookAt(target.x,target.y,target.z);if(typeof camera.updateWorldMatrix==='function')camera.updateWorldMatrix(true,false);if(typeof ctx.resetCollisionPose==='function')ctx.resetCollisionPose();if(ctx.desktopLook&&typeof ctx.desktopLook.reset==='function')ctx.desktopLook.reset();return true;}
  }
  if(manifest.practiceId!=='CEDI-01'||initial){
   const bounds=manifest.facility&&manifest.facility.bounds,root=typeof doc.getRoot==='function'&&doc.getRoot(editor.roomId);
   if(!bounds||!root||!camera.position.clone||![bounds.minX,bounds.maxX,bounds.minZ,bounds.maxZ].every(Number.isFinite))return false;
   root.updateWorldMatrix(true,false);
   const x0=bounds.minX+2,x1=bounds.maxX-2,z0=bounds.minZ+2,z1=bounds.maxZ-2,candidates=[[x1,z1],[x0,z1],[x1,z0],[x0,z0],[0,z1],[0,z0]],world=ctx.collisionWorld;
   let eye;
   for(const [x,z]of candidates){
    const point=root.localToWorld(camera.position.clone().set(x,1.65,z));
    if(!world||typeof world.canOccupyCapsule!=='function'||world.canOccupyCapsule(point,{radius:.3,height:1.65})){eye=point;break;}
   }
   if(!eye)return false;
   const target=root.localToWorld(camera.position.clone().set((bounds.minX+bounds.maxX)/2,1.3,(bounds.minZ+bounds.maxZ)/2));
   rig.position.set(eye.x,eye.y-1.65,eye.z);if(rig.quaternion&&typeof rig.quaternion.set==='function')rig.quaternion.set(0,0,0,1);
   camera.position.set(0,1.65,0);if(typeof rig.updateWorldMatrix==='function')rig.updateWorldMatrix(true,true);camera.lookAt(target.x,target.y,target.z);
   if(typeof camera.updateWorldMatrix==='function')camera.updateWorldMatrix(true,false);
   if(typeof ctx.resetCollisionPose==='function')ctx.resetCollisionPose();if(ctx.desktopLook&&typeof ctx.desktopLook.reset==='function')ctx.desktopLook.reset();return true;
  }
  const aliases=manifest.aliases||[],vehicleId=manifest.vehicleIds&&manifest.vehicleIds[0],truckId=manifest.receiving&&manifest.receiving.truckId||(aliases.find(row=>row.alias==='E01')||{}).objectId;
  const vehicle=vehicleId&&doc.getObject(vehicleId),truck=truckId&&doc.getObject(truckId);
  const position=actor=>{if(!actor||!actor.position)return null;if(typeof actor.updateWorldMatrix==='function')actor.updateWorldMatrix(true,false);const point=typeof actor.position.clone==='function'?actor.position.clone():{x:actor.position.x,y:actor.position.y,z:actor.position.z};if(typeof actor.getWorldPosition==='function'&&typeof point.setFromMatrixPosition==='function')actor.getWorldPosition(point);return[point.x,point.y,point.z].every(Number.isFinite)?point:null;};
  const from=position(vehicle),target=position(truck);if(!from||!target)return false;
  // Present the receiving patio at walking height; actors, cargo and their
  // physical custody stay untouched. XR keeps its tracked reference pose.
  rig.position.set(from.x-4.5,0,from.z+3);if(rig.quaternion&&typeof rig.quaternion.set==='function')rig.quaternion.set(0,0,0,1);
  camera.position.set(0,1.65,0);if(typeof rig.updateWorldMatrix==='function')rig.updateWorldMatrix(true,true);
  camera.lookAt((from.x+target.x)/2,1.3,(from.z+target.z)/2);if(typeof camera.updateWorldMatrix==='function')camera.updateWorldMatrix(true,false);
  if(typeof ctx.resetCollisionPose==='function')ctx.resetCollisionPose();if(ctx.desktopLook&&typeof ctx.desktopLook.reset==='function')ctx.desktopLook.reset();return true;
 }
 context(){if(this.revoked)return null;if(this.editor.practiceController)return this.editor.practiceController;const manifest=this.activeManifest();if(!manifest||!manifest.plan)return null;return{editor:this.editor,runtime:this.editor.simulation,manifest,plan:manifest.plan,config:manifest.settings||manifest.plan,current:()=>this.activeManifest()===manifest,session:{done:[]}};}
 renderCediContext(parent,manifest){
  const operating=manifest&&manifest.operatingData,summary=operating&&operating.summary,inventory=manifest&&manifest.cediContext&&manifest.cediContext.inventory;if(!summary&&!Array.isArray(inventory))return null;const section=node('aside',undefined,parent);section.className='st-practice-cedi-context';node('h3','Datos compartidos de la operación',section);if(summary)node('p','Lote configurado: '+summary.inboundBoxes+' cajas de ingreso · '+summary.inventoryBoxes+' de inventario de referencia · '+summary.requestedBoxes+' de demanda. Cada intento usa su snapshot; no transfiere automáticamente existencias desde otro intento.',section);
  if(Array.isArray(inventory)){node('h4','Inventario de contexto · clasificación ABC',section);node('p','Estas filas describen las existencias de referencia de otras zonas. No se suman al stock operativo ni verifican movimientos. Consulta los indicadores en vivo y las etiquetas del proceso activo para operar.',section);const wrap=node('div',undefined,section);wrap.className='st-practice-context-table';const table=node('table',undefined,wrap),head=node('thead',undefined,table),row=node('tr',undefined,head);for(const label of ['SKU','ABC','Manejo','Cajas de referencia','Ubicación'])node('th',label,row);const body=node('tbody',undefined,table),profiles=operating&&operating.data&&operating.data.products||operating&&operating.products||[];for(const entry of inventory.slice(0,64)){const profile=profiles.find(product=>product.sku===entry.sku)||{},line=node('tr',undefined,body),quantity=Number.isFinite(entry.quantity)?entry.quantity:Number.isFinite(entry.units)?entry.units:'—';for(const value of [entry.sku||profile.sku,entry.abc||profile.abc,({standard:'Estándar',fragile:'Frágil','keep-dry':'Mantener seco','lot-controlled':'Control por lote'})[entry.handling||profile.handling]||'—',quantity,entry.locationCode||entry.code])node('td',String(value===undefined?'—':value).slice(0,120),line);}}
  return section;
 }
 previewNotice(){
  this.disposePreviewTools();
  if(this.previewBanner)this.previewBanner.remove();
  const context=this.context(),plan=context&&context.plan;if(!plan)return;
  const banner=node('section');banner.className='st-practice-panel st-practice-preview-notice st-practice-preview-workspace';banner.setAttribute('data-presentation','workspace');banner.setAttribute('data-practice-pane','missions');banner.setAttribute('data-scene-focus','false');banner.setAttribute('aria-label','Práctica · montaje de consulta');
  const card=(parent,title,className='')=>{const element=node('section',undefined,parent);element.className='st-practice-learning-card '+className;node('h3',title,element);return element;};
  const left=node('aside',undefined,banner);left.className='st-practice-learning-left';const heading=node('div',undefined,left);heading.className='st-practice-learning-heading';node('h2','Prácticas',heading);node('strong',plan.id+' · '+plan.title,left);
  const missions=card(left,'Misiones del proceso','st-practice-missions'),list=node('ol',undefined,missions);list.className='st-practice-stage-list';for(const[index,step]of plan.steps.entries()){const row=node('li',undefined,list);row.setAttribute('data-state','pending');const number=node('span',String(index+1),row);number.className='st-practice-stage-number';node('strong',step.title,row);}
  const configuration=card(left,'Configuración de la práctica');node('p','Caso '+plan.caseId+' · D'+plan.difficulty+' · '+({manual:'Manual / mecanizada',semiautomatic:'Semiautomatizada',automatic:'Automatizada'})[plan.mode],configuration);const configure=node('button','Cambiar configuración',configuration);configure.setAttribute('data-practice-open-configuration','');configure.addEventListener('click',()=>this.configure());
  const tools=node('div',undefined,left);tools.className='st-practice-guide-actions';for(const[id,title]of[['guide','Guía de la tarea'],...(plan.id==='CEDI-01'?[['video','Videoguía paso a paso']]:[]),['diagram','Diagrama'],['layout','Layout en vivo'],['documentation','Documentación']]){const control=node('button',title,tools);control.setAttribute('data-practice-view',id);control.addEventListener('click',()=>this.openGuide(id));}
  const mission=node('div',undefined,banner);mission.className='st-practice-active-mission';node('span','Vista de montaje',mission);node('p',plan.objective,mission);const focus=node('button','Escena completa',mission);focus.className='st-practice-viewport-toggle';focus.setAttribute('data-practice-focus','');focus.addEventListener('click',()=>{const active=banner.getAttribute('data-scene-focus')!=='true';banner.setAttribute('data-scene-focus',String(active));focus.textContent=active?'Mostrar paneles':'Escena completa';this.notifyLayout();});
  const frame=node('div',undefined,banner);frame.className='st-practice-scene-frame';frame.setAttribute('data-practice-scene-viewport','');
  if(this.previewSceneTools)this.previewSceneTools.dispose();this.previewSceneTools=this.studio.mountPracticeSceneTools?this.studio.mountPracticeSceneTools(frame):null;
  const right=node('aside',undefined,banner);right.className='st-practice-learning-right';const instructions=card(right,'Instrucciones','st-practice-instructions');node('p','Recorre el montaje, consulta los componentes y contrasta la distribución con la guía. Puedes cambiar el caso, la dificultad y la automatización desde Configuración.',instructions);
  const evaluation=card(right,'Estado de esta configuración','st-practice-evaluation');node('strong','Montaje de consulta · evaluación pendiente',evaluation);node('p','No inicia un intento, no concede puntuación y no desbloquea prácticas. Las seis misiones describen el proceso; su verificación material no está disponible en esta combinación.',evaluation);
  const equipment=card(right,'Equipamiento del montaje','st-practice-indicators');node('p',String((plan.layoutBindings||[]).length)+' equipos o puntos del proceso',equipment);node('p',plan.fixtureText||'',equipment);
  const browse=node('button','Elegir otra práctica',right);browse.addEventListener('click',()=>this.openCatalogue());
  const navigation=node('nav',undefined,banner);navigation.className='st-practice-learning-navigation';navigation.setAttribute('aria-label','Paneles de aprendizaje');for(const[id,title]of[['scene','Escena'],['missions','Misiones'],['instructions','Instrucciones']]){const control=node('button',title,navigation);control.setAttribute('data-practice-pane',id);control.setAttribute('aria-pressed',String(id==='missions'));control.addEventListener('click',()=>{banner.setAttribute('data-practice-pane',id);for(const button of navigation.children)button.setAttribute('aria-pressed',String(button===control));this.notifyLayout();});}
  this.previewBanner=banner;document.body.appendChild(banner);this.notifyLayout();
 }
 notifyLayout(){const panel=this.previewBanner,ctx=this.editor&&this.editor.ctx;if(panel&&typeof window!=='undefined'&&window.innerWidth<=900&&panel.getAttribute('data-practice-pane')!=='scene'&&panel.getAttribute('data-scene-focus')!=='true'&&!(ctx&&ctx.drivingVehicle)&&ctx&&ctx.mobileNavigation&&ctx.mobileNavigation.reset)ctx.mobileNavigation.reset('practice-reading');if(typeof window!=='undefined'&&typeof window.dispatchEvent==='function'&&typeof Event==='function')window.dispatchEvent(new Event('smarttwin-practice-layout'));}
 controllerOptions(manifest){
  if(!this.attempt||manifest.practiceId!==this.attempt.practiceId)return{onGuide:section=>this.openGuide(section),onConfigure:()=>this.configure()};
  const attempt=this.attempt,owner=this.identity(),generation=this.generation;
  const onWarehouseScans=async event=>{
   this.assertIdentity(owner,generation);if(this.attempt!==attempt)throw Error('El intento cambió.');
   const result=await this.client.request(event?'POST':'GET','/practices/attempts/'+encodeURIComponent(attempt.id)+'/scans',event);
   this.assertIdentity(owner,generation);return result;
  };
  return{onWarehouseScans,campaign:{...attempt,attemptId:attempt.id,userId:owner,identityGeneration:generation,progress:this.progress},availability:mode=>this.availability(attempt.practiceId,mode,attempt.settings),isCurrent:()=>owner===this.identity()&&generation===this.generation&&attempt===this.attempt,onGuide:section=>this.openGuide(section),onConfigure:()=>this.configure(),onPassed:()=>this.complete(attempt,owner,generation),onSave:()=>this.saveAttempt(attempt,owner,generation),onRestart:settings=>this.launch(attempt.practiceId,{...attempt.settings,...settings}),onExit:()=>this.studio.open('scenes'),onNext:()=>{
   if(attempt.settings.executionMode!=='campaign'||attempt.settings.evaluation!=='assessed')throw Error("El caso aislado o libre no desbloquea la campaña.");const access=progressSchema.access(this.progress,attempt.practiceId);if(!access.next||!progressSchema.access(this.progress,access.next).allowed)throw Error("Completa y guarda esta práctica antes de pasar a la siguiente.");return this.launch(access.next,attempt.settings);
  }};
 }
 async configure(){const c=this.context();if(!c)return false;this.closeGuide();const dialog=node('dialog');dialog.className='st-practice-setup-dialog st-practice-configure-modal';dialog.setAttribute('aria-label',"Configurar práctica");this.guide=dialog;const head=node('header',undefined,dialog);head.className='st-practice-setup-dialog-head';node('h2',"Nuevo intento · "+c.plan.id,head);const close=node('button','Volver a la escena',head);close.addEventListener('click',()=>this.closeGuide());dialog.addEventListener('cancel',event=>{event.preventDefault();this.closeGuide();});const host=node('div',undefined,dialog);host.className='st-practice-setup-dialog-body';document.body.appendChild(dialog);if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');const record=recipes.entry(c.plan.id),form=new PracticeSetupForm(host,{record,definition:record,inputContext:this.editor.ctx,settings:c.config.settings||c.manifest.settings||c.config,manifest:c.manifest,plan:settings=>recipes.plan(record.id,settings),capability:(mode,settings)=>this.availability(record.id,mode,settings),access:settings=>progressSchema.access(this.progress,record.id,{author:settings.executionMode==='isolated'}),onDocumentation:target=>this.openGuide('documentation',target),guidedSetup:true,onJoinRoom:code=>{const invite=this.studio.roomCode(code);this.closeGuide();this.studio.prepareRoomEntry(()=>this.studio.joinRoom(invite));},onStart:(settings,entry)=>this.startConfigured(record.id,settings,entry)});this.guideCleanup=()=>form.dispose();return true;}
 async saveAttempt(attempt,owner,generation){this.assertIdentity(owner,generation);const controller=this.editor.practiceController;if(!controller||!controller.current()||attempt!==this.attempt)throw Error("El intento ya no está activo.");if(controller.session.state().passed)return this.complete(attempt,owner,generation);const result=await this.client.request('POST','/practices/attempts/'+encodeURIComponent(attempt.id)+'/checkpoint',{checkpoint:controller.session.serialize()});this.assertIdentity(owner,generation);return result;}
 async complete(attempt=this.attempt,owner=this.identity(),generation=this.generation){
  this.assertIdentity(owner,generation);if(!attempt||attempt!==this.attempt)throw Error('El resultado ya no pertenece al intento activo.');const controller=this.editor.practiceController;if(!controller||!controller.current())throw Error("La simulación ya no corresponde a este intento.");const receipt=progressSchema.receipt(controller.config,controller.session,{attemptId:attempt.id,routeId:attempt.routeId,sourceSha256:attempt.sourceSha256});
  const result=await this.client.request('POST','/practices/progress',{receipt});this.assertIdentity(owner,generation);if(attempt!==this.attempt)throw Error("El intento cambió antes de recibir el progreso.");this.progress=progressSchema.normalize(result.progress,owner);for(const browser of this.browsers)browser.setProgress(this.progress,owner);return this.progress;
 }
 closeGuide(){if(this.guideCleanup)this.guideCleanup();this.guideCleanup=null;if(this.guide){this.guide.querySelectorAll('img').forEach(image=>image.removeAttribute('src'));this.guide.remove();this.guide=null;}}
 async summary(host){const owner=this.identity(),generation=this.generation;await this.refresh();this.assertIdentity(owner,generation);if(host.isConnected===false)return;host.textContent='';node('h2',"Avance de las prácticas",host);for(const route of progressSchema.ROUTES){const completed=this.progress.routes[route.id].completed,card=node('section',undefined,host);card.className='studio-card';node('h3',route.title,card);node('p',completed.length+' / '+route.practiceIds.length+" prácticas superadas",card);const bar=node('progress',undefined,card);bar.max=route.practiceIds.length;bar.value=completed.length;for(const result of completed)node('p',result.practiceId+" · "+result.score+" / 100 · "+result.mode+" · D"+result.difficulty,card);node('p',completed.length===route.practiceIds.length?'Ruta completada. Puedes repetir para mejorar.':"Siguiente práctica: "+route.practiceIds[completed.length],card);}const browse=node('button',"Elegir práctica",host);browse.addEventListener('click',()=>this.studio.open('scenes'));}
 async openGuide(section='guide',target){
  if(this.editor.ctx.vrMode&&this.studio.immersiveMenu){this.studio.immersiveMenu.practiceGuideSection=section;this.studio.immersiveMenu.open('practiceGuide');return;}
  this.closeGuide();const dialog=node('dialog');dialog.className='st-practice-guide-modal';dialog.setAttribute('aria-label',"Guía de la práctica");this.guide=dialog;dialog.setAttribute('data-campaign-view',section);const head=node('header',undefined,dialog);node('h2',"Guía, planos y documentación",head);const close=node('button',"Cerrar ×",head);close.type='button';close.setAttribute('data-campaign-close','');close.addEventListener('click',()=>this.closeGuide());dialog.addEventListener('cancel',event=>{event.preventDefault();this.closeGuide();});const content=node('div',undefined,dialog);content.className='st-practice-guide-content st-practice-guide-reading';document.body.appendChild(dialog);if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
  const requestedId=target&&target.practiceId||this.context()&&this.context().plan.id;const navigation=node('nav',undefined,head);for(const [id,title]of[['guide',"Guía"],...(requestedId==='CEDI-01'?[['video','Videoguía']]:[]),['diagram','Diagrama'],['layout','Layout en vivo'],['documentation',"Documentación"]]){const button=node('button',title,navigation);button.type='button';button.setAttribute('data-campaign-view',id);button.setAttribute('aria-pressed',String(id===section));button.addEventListener('click',()=>this.openGuide(id,target));}
  const c=this.context(),id=target&&target.practiceId||c&&c.plan.id;let record;try{record=recipes.entry(id);}catch(error){content.textContent="Selecciona una práctica para consultar su guía.";return;}
  const settings=c&&c.plan.id===id?(c.config.settings||c.manifest.settings||c.config):recipes.normalizedOptions({}),plan=recipes.plan(id,settings),mode=record.modes[plan.mode];node('p',plan.id+" · "+plan.title,content);
  if(section==='video'){
   if(id!=='CEDI-01'){content.textContent='La videoguía disponible corresponde a Recepción CEDI-01.';return;}
   try{const module=await import(/* webpackChunkName: "receiving-video-guide" */ '../ui/ReceivingVideoGuide.js');if(this.guide!==dialog)return;content.textContent='';const state=c&&c.session&&typeof c.session.state==='function'?c.session.state():null,chapter=target&&target.chapter||state&&Number.isInteger(state.stepIndex)&&'step-'+Math.min(6,state.stepIndex+1)||'configuration',viewer=new module.default(content,{chapter,inputContext:this.editor.ctx});this.guideCleanup=()=>viewer.dispose();}catch(error){if(this.guide===dialog)content.textContent=error.message;}return;
  }
  if(section==='documentation'){
   try{const value=await import(/* webpackChunkName: "practice-documentation-viewer" */ '../../../../packages/documentation/DocumentationBrowser.js');if(this.guide!==dialog)return;content.textContent='';const browser=new value.default(content,{initialTarget:{articleId:record.key},getProviders:()=>this.editor.studioTools.documentationProviders(),getContextKey:()=>String(this.generation)+':'+record.key,getResources:()=>[],onResource:()=>{}});this.guideCleanup=()=>browser.dispose();}catch(error){if(this.guide===dialog)content.textContent=error.message;}return;
  }
  if(section==='guide'){
   if(/^CEDI-/.test(plan.id)&&c&&c.plan.id===id)this.renderCediContext(content,c.manifest);
   if(c&&c.manifest.receiving&&c.plan.id===id){const order=c.manifest.receiving,card=node('aside',undefined,content);card.className='st-practice-source-order';node('h3','Orden de este intento: '+order.orderId,card);node('p','Lote '+order.lotId+' · muelle E02 · '+plan.fixture.pallets+' pallets · '+plan.expectedUnits+' cajas',card);node('p',plan.fixture.boxesPerPallet+' cajas por pallet · '+plan.fixture.palletMassKg+' kg con tara por pallet',card);node('p','Contrasta estos datos con las etiquetas y las cargas físicas antes de registrar la operación. Los formularios permanecen sin completar.',card);}
   if(/^CEDI-/.test(plan.id)){const shared=node('aside',undefined,content);shared.className='st-practice-shared-context';node('h3','Una instalación CEDI para cinco operaciones',shared);node('p','La recepción está al frente izquierdo; el almacenamiento, al fondo; el picking, en el centro; el empaque y el despacho, a la derecha. El flujo conserva la disposición en U de 64 × 60 metros.',shared);node('p','Las demás zonas permanecen como contexto. Sólo los equipos del proceso seleccionado están activos; no representan trabajo completado ni inventario adicional.',shared);node('p',plan.executionMode==='campaign'?'Recorrido progresivo: el servidor comprueba los resultados para desbloquear la siguiente operación.':'Modo libre: elige y repite cualquier operación sin desbloquear el recorrido progresivo.',shared);}
   node('h2',plan.objective,content);node('p',plan.fixtureText,content);node('h3',mode.name,content);node('p',mode.actorsText,content);node('p',mode.changeText,content);const list=node('ol',undefined,content);for(const step of plan.steps){const item=node('li',undefined,list);node('strong',step.title,item);node('p',step.action,item);}node('h3','Resultado e indicadores',content);node('p',plan.result,content);node('p',typeof plan.indicators==='string'?plan.indicators:JSON.stringify(plan.indicators),content);node('h3','Variantes y cambios permitidos',content);node('p',plan.casesText,content);node('p',plan.allowedChanges,content);node('h3','Continuidad',content);node('p',plan.continuity,content);node('p',"Los casos aislados son copias del lote inicial. Esta edición no transfiere inventario entre prácticas.",content);
   if(section==='documentation'){node('h3','Equipos, componentes y restricciones',content);for(const row of mode.equipment){const article=node('article',undefined,content);node('h4',row.alias+" · "+row.name,article);node('p',row.componentsText,article);node('small','Centro documental: X '+row.center[0]+' m / Y '+row.center[1]+" m · huella "+row.footprint.join(" · ")+' m',article);}node('h3','Documentos de origen',content);for(const source of plan.sourceHashes)node('p',source.filename+" · SHA-256 "+source.sha256,content);node('p',plan.limits,content);}
  }
  if(section==='layout'&&c&&c.plan.id===id){const canvas=node('canvas',undefined,content);canvas.width=1200;canvas.height=760;canvas.className='st-practice-live-layout';canvas.setAttribute('aria-label',"Plano en tiempo real de los actores de la práctica");const drawing=canvas.getContext('2d'),draw=()=>{if(c.current()&&this.guide===dialog)drawPracticeLayout(drawing,c,{width:1200,height:760});};draw();const timer=setInterval(draw,350);this.guideCleanup=()=>clearInterval(timer);node('p',"Plano en vivo del montaje activo. Debajo se conserva la distribución documental seleccionada.",content);}
  if(section==='diagram'||section==='layout'){const cedi=/^CEDI-/.test(plan.id),images=section==='diagram'?[record.diagrams&&record.diagrams.process,...(cedi?[]:[mode.diagram])]:cedi?[]:[mode.diagram];for(const image of images.filter(Boolean)){if(!safeImage(image))continue;const figure=node('figure',undefined,content),img=node('img',undefined,figure);img.src=new URL(image.src,document.baseURI).href;img.alt=image.alt||plan.title;img.loading='lazy';node('figcaption',"Fuente SMART-TWIN · "+(image.alt||mode.name),figure);}if(cedi)node('p','El plano en vivo corresponde a la instalación común de 64 × 60 m. Los dibujos de proceso son documentación de referencia y no sustituyen las posiciones y rutas de la escena activa.',content);}
  if(c&&c.manifest.layoutAdjustments&&c.manifest.layoutAdjustments.length){node('h3','Ajustes registrados del montaje',content);const list=node('ul',undefined,content);for(const row of c.manifest.layoutAdjustments)node('li',typeof row==='string'?row:row.reason||row.adjustmentReason||JSON.stringify(row),list);}
 }
 async index(){const data=await import(/* webpackChunkName: "logistics-practice-index" */ '../configurable/index.cjs');return data.default||data;}
 dispose(){if(this.disposed)return;this.disposed=true;this.disposePreviewTools();this.generation++;this.revoked=true;this.attempt=null;this.preview=null;this.progress=null;this.closeGuide();if(this.previewBanner)this.previewBanner.remove();this.previewBanner=null;for(const browser of this.browsers)browser.dispose();this.browsers.clear();this.notifyLayout();}
}
