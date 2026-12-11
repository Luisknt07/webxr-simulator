import * as THREE from 'three';
import schema from '../shared/workshop.cjs';
import bindDesktopPanelPointer from '../../../render-three/src/DesktopPanelPointer.cjs';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';
import WorkshopView from './WorkshopView.js';
let serial=0;
const factoryWallX = schema.STATION_POSE.position[0] - .5;
const isLocalPanel = item => (item.kind === 'board' || item.kind === 'browser') && !schema.surfaces.parseId(item.id);
function isResizeHit(hit, immersive = false) {
 const surface = hit?.actualObject || hit?.object;
 return Boolean(surface?.userData.spatialPanelResizeArea && spatialPanel.hitHandle(hit,immersive)?.kind === 'resize');
}
export default class RoomWorkshop{
 constructor(studio,options={}){
  this.studio=studio;this.ctx=studio.ctx;this.dom=options.document||this.ctx.document||(typeof document!=='undefined'?document:null);
  this.showStationInEditor = options.showStationInEditor === true;
  try{this.storage=options.storage===undefined?globalThis.localStorage:options.storage;}catch(_){this.storage=null;}
  this.guideLabel=options.guideLabel||'Video guía';this.onGuide=options.onGuide;this.onRequestRoom=options.onRequestRoom;
  this.sessionItems = []; this.projectSurfaces = new Map();
  this.items=[];this.revision=-1;this.generation=0;this.mode='select';this.color='#1268b5';this.width=.008;this.grid=.1;this.depth=1;this.points=[];this.moving=new Map();this.visuals=new Map();this.queue=Promise.resolve();this.view=this.dom?new WorkshopView(this):null;this.stateName='room-workshop-'+(++serial);this.raycaster=new THREE.Raycaster();this.state={workshopTool:true,raycaster:false,controller:'both',captureSelect:true,consumeSelect:true,isInputActive:c=>!!this.gesture&&this.gesture.controller===c,onSelectStart:(_,c)=>this.press(c),onSelectEnd:(_,c)=>this.release(c),onSelectCancel:(_,c)=>this.cancel(c)};
  this.controlsName=this.stateName+'-controls';this.controlsState={isInputActive:c=>this.panelGesture?.gesture?.input===c,workshopTool:true,handTouchable:true,raycaster:true,controller:'both',captureSelect:true,consumeSelect:true,colliderMesh:[],isSelectable:(hit,c)=>{if(!hit||!this.view||!this.view.group.visible||this.inputBlocked||hit.distance>6)return false;const ray=this.controllerRay(c),world=this.ctx.collisionWorld;return !ray||!world||!world.rayBlocked||!world.rayBlocked(ray.origin,hit.point,{ignore:[c]});},
   onHover:(hit,_,c)=>this.hoverPanelBar(hit,c),onHoverLeave:(hit,_,c)=>this.hoverPanelBar(hit,c,true),
   onSelectStart:(hit,c)=>this.controlPress(hit,c),onSelectEnd:(_,c)=>this.release(c),onSelectCancel:(_,c)=>this.cancel(c)};
  this.unbindPanelPointer = this.view && bindDesktopPanelPointer(this.ctx,this.view.nodes,
   (_entry,hit,c)=>this.canUsePanelControl(spatialPanel.panelControl(hit)) && !this.gesture && !this.panelGesture &&
    (this.mode === 'select' || !isResizeHit(hit)) && this.controlsState.isSelectable(hit,c), {
    whenLocked:true, at:(_entry,_uv,hit)=>spatialPanel.panelControl(hit)?.id,
    activate:(entry,hit)=>this.activatePanelButton(entry,spatialPanel.panelControl(hit))
   });
 }
 get editable(){return!this.blocked&&(!this.studio.room||this.studio.room.role!=='observer');}
 get inputBlocked(){const {editor}=this.studio,ctx=this.ctx;return this.blocked||editor.active||editor.loadingProject||ctx.studioMenuOpen||ctx.publicDialogOpen||ctx.roomTransition||!!ctx.drivingVehicle;}
 offsetStationPanel(item, position, direction = 1) {
  if (item.stationSlot && this.facilityOffset) position.addScaledVector(this.facilityOffset, direction);
  return position;
 }
 syncFacility() {
  const layout = (this.ctx.demo?.simulation || this.studio.editor.simulation)?.facilityLayout;
  if (!layout && !this.facilitySession) return;
  if (this.facilitySession === layout && this.facilityPlan === layout?.mounted &&
      this.facilityLevel === this.projectLevel && this.facilityVersion === this.projectVersion &&
      this.facilityDocument === this.projectDocument) return;
  this.facilitySession = layout;
  this.facilityPlan = layout?.mounted;
  this.facilityLevel = this.projectLevel;
  this.facilityVersion = this.projectVersion;
  this.facilityDocument = this.projectDocument;
  this.facilityRuntimeOffset = layout?.workshopOffset();
  this.facilityOffset = this.factoryStation ? layout?.workshopOffset(factoryWallX) : this.facilityRuntimeOffset;
  this.view?.sync(this.items, true);
 }
 key(){const s=this.studio;return s.room?'room:'+s.room.id:'local:'+(s.client.user&&s.client.user.id||'guest')+':'+(s.editor.currentProject&&s.editor.currentProject.id||'scene')+':'+s.editor.roomId;}
 syncContext(){
  const key = this.key();
  if (key === this.contextKey) return;
  this.reset(); this.contextKey = key; this.blocked = false; this.roomId = this.studio.room?.id;
  this.items = []; this.sessionItems = []; this.projectSurfaces.clear(); this.projectDocument = null;
  this.revision = -1; this.stationPrepared = false; this.stationAttempted = false; this.preparingStation = null; this.factoryStation = false;
  if (!this.roomId) {
   try {
    const saved = JSON.parse(this.storage?.getItem('smarttwin-workshop:' + key) || '[]');
    if (Array.isArray(saved) && saved.length <= schema.MAX_ITEMS) this.sessionItems = saved.map(value => ({
     ...schema.savedItem(value), id: value.id, ownerId: value.ownerId, revision: 1,
     ...(typeof value.startUrl === 'string' ? {startUrl: schema.webSource(value.startUrl).url} : {})
    }));
    this.stationPrepared = !!this.storage?.getItem('smarttwin-workshop-station:' + key) || this.sessionItems.some(item => item.stationSlot);
   } catch (_) { /* Storage is optional. */ }
   this.revision = 0;
  }
  this.updateItems(); this.lastPoll = 0;
 }

 syncProjectSurfaces() {
  const editor = this.studio.editor, doc = editor.document;
  if (!doc || editor.initializing || editor.loadingProject || this.ctx.roomTransition) return;
  if (doc === this.projectDocument && editor.changeVersion === this.projectVersion && editor.roomId === this.projectLevel) return;
  this.projectDocument = doc; this.projectVersion = editor.changeVersion; this.projectLevel = editor.roomId;
  const objects = doc.getObjects(editor.roomId), next = new Map(), counts = {board: 0, browser: 0};
  this.factoryStation = objects.some(object => object.name === 'Embalaje manual · tablero de trabajo');
  const ownerId = this.studio.room?.hostId || this.studio.client.user?.id || 'local';
  for (const owner of objects) {
   const data = owner.userData;
   const declared = data?.editorBehaviors || data?.editorDefaultBehaviors;
   if (!declared?.some(config => schema.surfaces.kindOf(config.type))) continue;
   for (const config of doc.getBehaviors(owner)) {
    const kind = schema.surfaces.kindOf(config.type);
    if (!kind || !config.enabled || counts[kind] >= schema.KIND_LIMITS[kind]) continue;
    const id = schema.surfaces.itemId(kind, data.editorId);
    if (!id) continue;
    counts[kind]++;
    next.set(id, {owner, config, scaleWithOwner: data.editorDescriptor?.type === schema.surfaces.descriptorType, item: schema.projectItem(id, config, ownerId)});
   }
  }
  if (!next.size && !this.projectSurfaces.size) return;
  this.projectSurfaces = next;
  if (this.gesture?.boardId && schema.surfaces.parseId(this.gesture.boardId) && !next.has(this.gesture.boardId)) this.cancel();
  this.updateItems(); this.changed();
 }

 updateItems() {
  const navigation = new Map();
  this.items = this.sessionItems.filter(item => {
   if (schema.surfaces.parseId(item.id)) {
    if (item.kind === 'browser') navigation.set(item.id, item);
    return false;
   }
   return !schema.surfaces.parseId(item.boardId) || this.projectSurfaces.has(item.boardId);
  });
  for (const {item} of this.projectSurfaces.values()) {
   const override = navigation.get(item.id);
   this.items.push(override && override.startUrl === item.startUrl
    ? {...item, ...schema.webSource(override.url), revision: override.revision}
    : item);
  }
  if (this.view) this.view.sync(this.items);
 }

 captureLocalPanelPoses() {
  if (this.disposed || this.studio.room) return;
  this.syncContext();
  return this.sessionItems.filter(isLocalPanel).map(({id, position, quaternion}) => ({
   id, position: [...position], quaternion: [...quaternion]
  }));
 }

 restoreLocalPanelPoses(poses) {
  if (this.disposed || this.studio.room || !Array.isArray(poses) || poses.length > schema.MAX_ITEMS) return;
  const panelPoses = new Map();
  for (const entry of poses) {
   if (typeof entry?.id !== 'string' || !Array.isArray(entry.position) || !Array.isArray(entry.quaternion)) continue;
   try { panelPoses.set(entry.id, schema.pose(entry)); } catch (_) { /* An invalid pose leaves the panel in its current place. */ }
  }
  if (panelPoses.size) return this.send('restore-local-panel-poses', {panelPoses});
 }

 receive(value,generation=this.generation){if(generation!==this.generation||value.revision<this.revision)return;if(value.stationPrepared!==undefined)this.stationPrepared=value.stationPrepared;if(value.moving&&(!(value.sampledAt<this.movingAt)||value.revision>this.revision)){this.movingAt=value.sampledAt;this.moving=new Map(value.moving.map(v=>[v.id,v]));for(const [id,v]of this.visuals)if(!this.moving.has(id)||this.moving.get(id).leaseId!==v.leaseId)this.visuals.delete(id);}if(value.items){this.sessionItems=value.items;this.revision=value.revision;this.updateItems();this.changed();}else if(value.moving&&this.view)this.view.sync(this.items);}
 receiveVisual(value,ownerId,stream){const lease=value&&this.moving.get(value.id);if(!this.studio.room||!lease||lease.ownerId!==ownerId||lease.leaseId!==value.leaseId||!Number.isSafeInteger(value.sequence)||value.sequence<1||!this.view||!this.view.nodes.has(value.id))return false;const prior=this.visuals.get(value.id);if(prior&&prior.leaseId===value.leaseId&&prior.stream===stream&&value.sequence<=prior.sequence)return false;let pose;try{pose=schema.pose(value.pose);}catch(_){return false;}if(!value.pose||!value.pose.position||!value.pose.quaternion)return false;const now=performance.now();this.visuals.set(value.id,{leaseId:value.leaseId,stream,sequence:value.sequence,at:now});if(this.visuals.size>64)this.visuals.delete(this.visuals.keys().next().value);this.view.visual(value.id,pose,value.leaseId,now);this.visualReceived=(this.visualReceived||0)+1;return true;}
 publishVisual(g,p,q,now){const media=this.studio.roomMedia;if(!g.leaseId||!media||media.status!=='connected'||!media.publish||now-(g.lastVisualSend||0)<66)return;g.lastVisualSend=now;const task=media.publish({id:g.id,leaseId:g.leaseId,sequence:g.visualSequence=(g.visualSequence||0)+1,pose:{position:p.toArray(),quaternion:q.toArray()}},'st.workshop.v1');if(task&&task.catch)task.catch(()=>{});}

 changed(){if(this.studio.immersiveMenu)this.studio.immersiveMenu.dirty=true;if(this.onChange)this.onChange();}
 hoverPanelBar(hit,controller,leaving=false) {
  const id = this.idAt(hit?.actualObject || hit?.object);
  this.view?.nodes.get(id)?.bar?.hover(leaving ? null : spatialPanel.panelControl(hit),controller);
 }
 canUsePanelControl(action) {
  return this.editable || Boolean(action?.mode);
 }
 activatePanelButton(entry,action) {
  if (!action || !this.canUsePanelControl(action) || !entry?.bar?.activate(action,entry.grip)) return false;
  if (action.id === 'close' && entry.item.kind === 'browser') this.view.stopVideo(entry.item.id);
  if (action.mode && action.mode !== 'open' && entry.item.kind === 'board' &&
      this.selectedId === entry.item.id && ['draw','pen3d','erase'].includes(this.mode)) this.setMode('select');
  return true;
 }
 controlPress(hit,controller) {
  if (this.inputBlocked) return;
  const object = hit?.actualObject || hit?.object;
  let action;
  for (let node = object; node; node = node.parent) {
   if (node.userData.workshopAction) {action = node.userData.workshopAction; break;}
  }
  const id = this.idAt(object), item = this.items.find(value => value.id === id);
  if (!item) return;
  const {vrMode,camera,renderer} = this.ctx;
  const control = spatialPanel.panelControl(hit);
  if (control || action === 'panel-move' || (this.mode === 'select' && isResizeHit(hit,vrMode))) {
   const entry = this.view.nodes.get(id);
   if (!entry?.grip || this.gesture || this.panelGesture || this.activatePanelButton(entry,control) || !this.editable) return;
   const view = (vrMode && renderer?.xr?.getCamera?.(camera)) || camera;
   if (entry.grip.begin(hit,controller,view,vrMode)) this.panelGesture = entry.grip;
   return;
  }
  if(action){Promise.resolve(this.stationAction(action,id)).catch(e=>this.studio.message(e.message));return;}if(this.mode==='select'&&item.kind==='browser'){this.selectedId=id;this.openBrowser(item);return;}this.press(controller);
 }
 async prepareStation(pose){this.syncContext();if(this.studio.room&&this.studio.room.role!=='host')throw Error('El creador prepara el espacio compartido.');if(this.preparingStation)return this.preparingStation;const generation=this.generation,job=this.send('prepare-station',{pose:pose||schema.STATION_POSE});this.preparingStation=job;try{const result=await job;if(generation===this.generation)this.stationPrepared=true;return result;}finally{if(this.preparingStation===job)this.preparingStation=null;}}
 navigate(id,url){const item=this.items.find(v=>v.id===id);if(!item||item.kind!=='browser')return Promise.reject(Error('Selecciona un monitor.'));return this.send('navigate',{id,url,expectedRevision:item.revision});}
 stationAction(action,id){const item=this.items.find(v=>v.id===id);if(!item)return;this.selectedId=id;if(action==='browser'){const video=this.view.videos.get(id);if(video&&item.type!=='video'){if(video.video.paused)return video.video.play();video.video.pause();return;}return this.openBrowser(item);}
  if(action==='web-address'){
   this.browserTargetId=id;
   if(this.ctx.vrMode){
    const menu=this.studio.immersiveMenu;
    if(menu){menu.fields.url=item.type==='home'||item.asset?'':item.url;menu.open('workshopWeb');}
    else this.studio.message('Abre el monitor en escritorio para escribir una dirección HTTPS.');
   }else{
    this.view.stopVideo(id);if(this.mode!=='select')this.setMode('select');if(this.onOpenBrowser)this.onOpenBrowser({...item,type:'home'});
   }
   return;
  }
  if(action==='tutorial'){
   if(this.onGuide)return this.onGuide();
   if(!this.editable)return this.view.playVideo({...item,...schema.webSource('smarttwin://tutorial')});
   return this.navigate(id,'smarttwin://tutorial').then(()=>this.openBrowser(this.items.find(v=>v.id===id)));
  }
  if(action==='home')return this.navigate(id,'smarttwin://start');
  if(action==='share'){if(!this.studio.room&&this.onRequestRoom)return this.onRequestRoom();const screen=this.studio.roomMedia&&this.studio.roomMedia.screen;if(!this.studio.room||!screen||!screen.canShare()){this.studio.message('Comparte una pestaña desde un PC dentro de la sala.');return;}return screen.toggle();}
  if(!this.editable)return;if(action.startsWith('color:')){this.color=action.slice(6);this.changed();return;}
  if(action==='undo-stroke'){const owner=this.studio.client.user&&this.studio.client.user.id||'local',last=this.items.slice().reverse().find(v=>v.kind==='stroke'&&v.ownerId===owner&&v.boardId===id);return last&&this.send('delete',{id:last.id});}
  if(action==='clear')return this.send('clear-board',{id});if(['draw','pen3d','erase','select'].includes(action)){if(action==='draw'&&this.projectSurfaces.has(id))this.color=item.color;this.setMode(action);this.studio.message(action==='draw'?'Marcador listo: apunta a la pizarra y mantén pulsado para escribir.':action==='pen3d'?'Marcador 3D listo: mantén pulsado y mueve la mano o la vista.':'Herramienta: '+action);}}
 async poll(){if(this.polling||!this.roomId||this.blocked)return;const generation=this.generation,roomId=this.roomId;this.polling=true;try{const result=await this.studio.client.request('GET','/rooms/'+encodeURIComponent(roomId)+'/workshop'+(this.revision>=0?'?since='+this.revision:''));this.receive(result,generation);this.error='';}catch(e){if(generation===this.generation){this.error=e.message;if([401,403,404].includes(e.status)){this.blocked=true;this.cancel();this.items=[];this.mode='select';this.ctx.workshopToolActive=false;if(this.view)this.view.clear();if(this.onCloseBrowser)this.onCloseBrowser();}this.changed();}}finally{if(generation===this.generation)this.polling=false;}}
 send(action,data={}){
  this.syncContext();if(!this.editable)return Promise.reject(Error('El observador solo puede consultar el taller.'));this.syncProjectSurfaces();const generation=this.generation,roomId=this.roomId;
  const task=this.queue.catch(()=>{}).then(async()=>{
   if(generation!==this.generation)throw Error('La sala cambió.');let result;
   if (action === 'restore-local-panel-poses' && (roomId || this.studio.room || this.disposed || this.key() !== this.contextKey)) return;
   if(schema.surfaces.parseId(data.id)&&!['navigate','clear-board'].includes(action))throw Error('Edita el panel en el editor del escenario.');
   if(roomId)result=await this.studio.client.request('POST','/rooms/'+encodeURIComponent(roomId)+'/workshop',{action,...data});
   else{
    let items=JSON.parse(JSON.stringify(this.sessionItems));
    const index=items.findIndex(v=>v.id===data.id), surface=this.projectSurfaces.get(data.id)?.item;
    const stored=items[index], target=surface && (!stored || stored.startUrl!==surface.startUrl) ? surface : stored;
    const ownerId=this.studio.client.user&&this.studio.client.user.id||'local';
    if(action==='prepare-station'){
     const missing=schema.stationItems(data.pose).filter(value=>!items.some(v=>v.stationSlot===value.stationSlot));for(const value of missing){if(items.length>=schema.MAX_ITEMS||items.filter(v=>v.kind===value.kind).length>=schema.KIND_LIMITS[value.kind])throw Error('Libera una pizarra o pantalla antes de preparar el espacio.');items.push({...value,id:crypto.randomUUID(),revision:1,ownerId});}result={stationPrepared:true};
    }else if(action==='create'){
     if(items.length>=schema.MAX_ITEMS)throw Error('Borra algunos elementos para continuar.');const normalized=schema.item(data.item);if(schema.KIND_LIMITS[normalized.kind]&&items.filter(v=>v.kind===normalized.kind&&!schema.surfaces.parseId(v.id)).length>=schema.KIND_LIMITS[normalized.kind])throw Error('Hay demasiadas pantallas o medidas en este taller.');if(normalized.boardId&&!this.items.some(item=>item.id===normalized.boardId&&item.kind==='board'))throw Error('La pizarra ya no está disponible.');const value={...normalized,id:crypto.randomUUID(),revision:1,ownerId};items.push(value);result={id:value.id};
    }else if(action==='restore-local-panel-poses'){
     const panels=items.filter(item=>isLocalPanel(item)&&data.panelPoses.has(item.id));
     if(!panels.length)return;
     this.cancel();
     for(const panel of panels)Object.assign(panel,data.panelPoses.get(panel.id),{revision:panel.revision+1});
    }else if(!target)throw Error('El elemento ya no existe.');
    else if(action==='transform')Object.assign(target,schema.pose(data.pose),{revision:target.revision+1});
    else if(action==='navigate'){
     if(target.kind!=='browser'||target.revision!==data.expectedRevision)throw Error('El monitor cambió; vuelve a intentarlo.');
     if(index<0&&items.length>=schema.MAX_ITEMS)throw Error('Borra algunos elementos antes de guardar otra dirección.');
     const next=schema.projectNavigation(target,data.url);
     if(index<0)items.push(next);else items[index]=next;
    }
    else if(action==='delete')items=items.filter(v=>v.id!==data.id&&v.boardId!==data.id);
    else if(action==='clear-board'){if(target.kind!=='board')throw Error('Selecciona una pizarra.');items=items.filter(v=>v.boardId!==data.id);}
    if(items.reduce((n,v)=>n+(v.points?v.points.length:0),0)>schema.MAX_POINTS)throw Error('Borra algunos trazos para continuar.');result={...result,token:'local',revision:this.revision+1,items};
    if(this.storage){try{this.storage.setItem('smarttwin-workshop:'+this.contextKey,JSON.stringify(items));if(result.stationPrepared)this.storage.setItem('smarttwin-workshop-station:'+this.contextKey,'1');}catch(_){ /* Keep the active workshop usable when browser storage is unavailable. */ }}
   }
   this.receive(result,generation);return result;
  });this.queue=task;return task;
 }
 spawnPose(){const p=this.studio.pose?this.studio.pose():{position:[0,1.6,0],quaternion:[0,0,0,1]},q=new THREE.Quaternion().fromArray(p.quaternion),forward=new THREE.Vector3(0,0,-1).applyQuaternion(q);forward.y=0;forward.normalize();return{position:new THREE.Vector3().fromArray(p.position).addScaledVector(forward,2.5).toArray(),quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(-forward.x,-forward.z)).toArray()};}
 async create(kind,options={}){this.syncContext();const generation=this.generation,value={kind,color:this.color,...this.spawnPose(),...options};if(kind==='module'){value.module=options.module||'block';value.size=options.size||schema.MODULES[value.module];if(!options.position)value.position[1]=value.size[1]/2;}const result=await this.send('create',{item:value});if(generation===this.generation){this.selectedId=result.id;this.changed();}return result;}
 selected(){return this.items.find(v=>v.id===this.selectedId);}
 setMode(mode){if(!['select','draw','pen3d','erase','distance','area','move'].includes(mode))return;if(mode!=='select'&&this.studio.beforeImmersiveMenuOpen)this.studio.beforeImmersiveMenuOpen();this.cancel();this.mode=mode;this.points=[];if(this.view)this.view.preview([]);this.ctx.workshopToolActive=mode!=='select';const ray=this.ctx.raycontrol;if(ray){(ray.controllers||[]).forEach(d=>{if(ray.cancelSelect)ray.cancelSelect(d);if(ray.clearHover)ray.clearHover(d);});if(!ray.states[this.stateName])ray.addState(this.stateName,this.state,true);else ray.activateState(this.stateName);}this.changed();}
 controllerRay(controller){const origin=new THREE.Vector3(),direction=new THREE.Vector3(0,0,-1),source=controller&&controller.getObjectByName&&controller.getObjectByName('raycasterContext')||controller;if(!source||!source.matrixWorld)return null;source.updateWorldMatrix(true,false);origin.setFromMatrixPosition(source.matrixWorld);direction.transformDirection(source.matrixWorld);return{origin,direction,source};}
 hit(controller,boardOnly=false){
  if (boardOnly && controller?.userData.xrDirectTouch) {
   const hit = controller.getTouchHit?.();
   const object = hit?.actualObject || hit?.object;
   return object?.userData.workshopBoard ? {...hit,object} : null;
  }
  const ray=this.controllerRay(controller);if(!ray||!this.view)return null;this.raycaster.set(ray.origin,ray.direction);const roots=[this.view.group,this.studio.editor.root].filter(Boolean);roots.forEach(root=>root.updateWorldMatrix(true,true));const hits=this.raycaster.intersectObjects(roots,true);const hit=hits.find(h=>{if(h.distance>20)return false;let o=h.object;while(o){if(!o.visible)return false;o=o.parent;}const id=this.idAt(h.object),item=this.items.find(v=>v.id===id);if(item)return['module','board','browser'].includes(item.kind);for(o=h.object;o;o=o.parent)if(o.userData.editorRuntimeHelper||o.userData.editorHelper||o.userData.editorNonCollidable)return false;return true;})||null;return boardOnly&&hit&&!hit.object.userData.workshopBoard?null:hit;}
 idAt(object){for(let o=object;o;o=o.parent)if(o.userData.workshopId)return o.userData.workshopId;return null;}
 point(controller,boardId){if(this.mode==='pen3d'){const r=this.controllerRay(controller);return r&&r.origin.addScaledVector(r.direction,this.ctx.vrMode ? .28 : this.depth).toArray();}const hit=this.hit(controller,true);if(!hit||boardId&&this.idAt(hit.object)!==boardId)return null;const entry=this.view.nodes.get(this.idAt(hit.object));return{point:entry.frame.worldToLocal(hit.point.clone()).setZ(0).toArray(),boardId:this.idAt(hit.object)};}
 press(controller){if(!this.editable||this.inputBlocked||this.panelGesture)return;if(this.mode==='select'){const hit=this.hit(controller);if(hit){this.selectedId=this.idAt(hit.object);this.changed();}return;}if(this.gesture)return;
  if(['distance','area'].includes(this.mode)){if(this.measurePending)return;const hit=this.hit(controller);if(!hit){this.studio.message('Apunta a una superficie para marcar la medida.');return;}this.points.push(hit.point.toArray());this.view.preview(this.points,this.color);if(this.mode==='distance'&&this.points.length===2)this.finishMeasure();else if(this.points.length>=64)this.finishMeasure();this.changed();return;}
  if(this.mode==='erase'){const hit=this.hit(controller,true);if(!hit)return;const id=this.idAt(hit.object),p=this.view.nodes.get(id).frame.worldToLocal(hit.point.clone()),strokes=this.items.filter(v=>v.boardId===id);let nearest,minimum=.06;for(const stroke of strokes)for(let i=1;i<stroke.points.length;i++){const a=stroke.points[i-1],b=stroke.points[i],dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((p.x-a[0])*dx+(p.y-a[1])*dy)/(dx*dx+dy*dy||1))),distance=Math.hypot(p.x-a[0]-dx*t,p.y-a[1]-dy*t);if(distance<minimum){nearest=stroke;minimum=distance;}}if(nearest)this.send('delete',{id:nearest.id}).catch(e=>this.studio.message(e.message));return;}
  if(this.mode==='move'){const hit=this.hit(controller),id=hit&&this.idAt(hit.object),item=this.items.find(v=>v.id===id);if(!item)return;if(this.projectSurfaces.has(id)){this.studio.message('Mueve este panel desde el editor del escenario.');return;}const gesture=this.gesture={controller,id,item,generation:this.generation,roomId:this.roomId,waiting:true};this.selectedId=id;const r=this.controllerRay(controller);this.view.nodes.get(id).node.updateWorldMatrix(true,false);gesture.offset=new THREE.Matrix4().getInverse(r.source.matrixWorld).multiply(this.view.nodes.get(id).node.matrixWorld);this.send('lock',{id}).then(result=>{gesture.token=result.token;gesture.leaseId=result.leaseId;if(this.gesture!==gesture){this.releaseLock(gesture);return;}gesture.token=result.token;gesture.waiting=false;gesture.renew=performance.now();}).catch(e=>{if(this.gesture===gesture)this.gesture=null;this.studio.message(e.message);});return;}
  const sample=this.point(controller);if(!sample)return;this.gesture={controller,points:[Array.isArray(sample)?sample:sample.point],boardId:sample.boardId,lastCommit:performance.now()};
 }
 releaseLock(gesture){if(gesture.id&&gesture.roomId&&gesture.token)this.studio.client.request('POST','/rooms/'+encodeURIComponent(gesture.roomId)+'/workshop',{action:'release',id:gesture.id,token:gesture.token}).catch(()=>{});}
 endPanelGesture(controller,cancelled=false){
  const grip=this.panelGesture;
  if(!grip||controller&&grip.gesture&&grip.gesture.input!==controller)return false;
  if(grip.gesture)grip.end(grip.gesture.input,cancelled);
  this.panelGesture=null;
  return true;
 }
 async release(controller){if(this.endPanelGesture(controller))return;const g=this.gesture;if(!g||controller&&g.controller!==controller||g.finishing)return;g.finishing=true;if(g.id){try{if(g.sending)await g.sending;if(g.generation!==this.generation||this.gesture!==g)return;if(g.token&&!g.waiting){const node=this.view.nodes.get(g.id).node,position=this.offsetStationPanel(g.item,node.position.clone(),-1);await this.send('transform',{id:g.id,token:g.token,expectedRevision:g.item.revision,pose:{position:position.toArray(),quaternion:node.quaternion.toArray()}});}}catch(e){this.studio.message(e.message);}finally{this.releaseLock(g);if(this.gesture===g)this.gesture=null;if(this.view)this.view.sync(this.items,true);}}else{this.flushStroke(g);this.gesture=null;this.view.preview([]);}}
 flushStroke(g){if(g.points.length<2)return;const points=g.points;g.points=[points[points.length-1]];g.lastCommit=performance.now();this.send('create',{item:{kind:'stroke',color:this.color,width:this.width,points,boardId:g.boardId,position:[0,0,0],quaternion:[0,0,0,1]}}).catch(e=>{this.studio.message(e.message);this.cancel();});}
 cancel(controller){this.endPanelGesture(controller,true);const g=this.gesture;if(!g||controller&&g.controller!==controller)return;this.gesture=null;if(g.id)this.releaseLock(g);if(this.view){this.view.preview([]);this.view.cursor(null);this.view.sync(this.items,true);}}
 async finishMeasure(){if(this.measurePending)return;if(this.points.length<(this.mode==='area'?3:2)){this.studio.message('Marca más puntos para completar la medición.');return;}const request=this.measurePending={},source=this.points,points=source.slice(),area=this.mode==='area',generation=this.generation;try{await this.create('measure',{points,area,position:[0,0,0],quaternion:[0,0,0,1]});if(generation===this.generation&&this.points===source){this.points=[];this.view.preview([]);}}catch(e){this.studio.message(e.message);}finally{if(this.measurePending===request)this.measurePending=null;}this.changed();}

 async transformSelected(pose){if(this.gesture)throw Error('Suelta el objeto antes de utilizar los controles de posición.');const item=this.selected();if(!item)throw Error('Selecciona un elemento.');const generation=this.generation,roomId=this.roomId,result=await this.send('lock',{id:item.id});try{if(generation===this.generation)await this.send('transform',{id:item.id,token:result.token,expectedRevision:item.revision,pose});}finally{this.releaseLock({id:item.id,token:result.token,roomId,generation});}}
 async nudge(axis,amount){const item=this.selected();if(!item)throw Error('Selecciona un elemento.');const p=item.position.slice(),q=new THREE.Quaternion().fromArray(item.quaternion);if(axis==='yaw')q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),amount));else p[axis]+=amount;return this.transformSelected({position:p,quaternion:q.toArray()});}
 undo(){const id=this.studio.client.user&&this.studio.client.user.id||'local',item=this.items.slice().reverse().find(v=>v.ownerId===id&&!this.projectSurfaces.has(v.id));return item?this.send('delete',{id:item.id}):Promise.resolve();}
 openBrowser(item){if(!item||item.kind!=='browser')return;this.view?.nodes.get(item.id)?.bar?.setMode('open');if(this.mode!=='select')this.setMode('select');if(item.type==='video'){const entry=this.view.videos.get(item.id);if(entry&&!entry.video.paused){entry.video.pause();return;}return this.view.playVideo(item).catch(e=>this.studio.message(e.message));}if(this.ctx.vrMode){if(this.studio.immersiveMenu){this.browserTargetId=item.id;this.selectedId=item.id;this.studio.immersiveMenu.open('workshopWeb');}this.studio.message('El monitor permite video y presentaciones en RV. Comparte desde PC las páginas web o YouTube.');return;}if(this.onOpenBrowser)this.onOpenBrowser(item);}
 updateResizeMarks() {
  const {vrMode,raycontrol} = this.ctx;
  const enabled = vrMode && this.editable && !this.inputBlocked && this.mode === 'select';
  for (const {grip,resizeMarks} of this.view.nodes.values()) {
   if (!resizeMarks) continue;
   const aimed = enabled && !this.gesture && !this.panelGesture && raycontrol?.controllers?.some(data => {
    const target = data.currentIntersection;
    if (data.desktop || data.enabled === false || target?.state !== this.controlsState) return false;
    const hit = target.intersection;
    return (hit.actualObject || hit.object) === resizeMarks.parent && isResizeHit(hit,true);
   });
   resizeMarks.material.opacity = aimed || (enabled && grip.gesture?.grip.kind === 'resize') ? 1 : .75;
  }
 }
 tick(){if(this.disposed)return;this.syncContext();if(this.blocked)return;this.syncProjectSurfaces();this.syncFacility();const now=performance.now();if(this.wasVR&&!this.ctx.vrMode)this.setMode('select');if(!this.editable&&this.mode!=='select')this.setMode('select');if(this.roomId&&now-this.lastPoll>(this.moving.size?200:750)){this.lastPoll=now;this.poll();}if(this.view){this.view.tick();if(this.ctx.vrMode||this.wasVR)this.updateResizeMarks();}this.wasVR=!!this.ctx.vrMode;const ray=this.ctx.raycontrol;if(ray&&!ray.states[this.stateName])ray.addState(this.stateName,this.state,true);if(ray&&!ray.states[this.controlsName])ray.addState(this.controlsName,this.controlsState,true);if(this.view)this.controlsState.colliderMesh=Array.from(this.view.nodes.values()).filter(e=>['board','browser'].includes(e.item.kind)).map(e=>e.node);
  if(this.factoryStation&&!this.stationPrepared&&!this.stationAttempted&&this.revision>=0&&!this.studio.editor.initializing&&!this.studio.editor.loadingProject&&(!this.roomId||this.studio.client.user&&this.studio.room.role==='host')){this.stationAttempted=true;this.prepareStation().catch(e=>{this.error=e.message;this.changed();});}
  const session=this.ctx.renderer&&this.ctx.renderer.xr&&this.ctx.renderer.xr.getSession&&this.ctx.renderer.xr.getSession();if(this.inputBlocked||session&&session.visibilityState&&session.visibilityState!=='visible'){this.cancel();if(this.view)this.view.cursor(null);return;}if(this.panelGesture){if(this.panelGesture.gesture)this.panelGesture.update(this.panelGesture.gesture.input,this.ctx.camera);else this.panelGesture=null;}if(now-(this.lastCursorTime||0)>33){this.lastCursorTime=now;this.updateCursor();}const g=this.gesture;if(!g||g.finishing)return;const data=ray&&(ray.controllers||[]).find(v=>v.controller===g.controller);if(data&&(data.enabled===false||g.controller.visible===false||data.inputSource&&data.inputSource.hand&&!(g.controller.userData.xrHandContact&&g.controller.userData.xrHandContact.valid))){this.cancel();return;}
  if(g.id){if(g.waiting)return;const r=this.controllerRay(g.controller),entry=this.view.nodes.get(g.id);if(!r||!entry)return;const matrix=r.source.matrixWorld.clone().multiply(g.offset),p=new THREE.Vector3(),q=new THREE.Quaternion(),scale=new THREE.Vector3();matrix.decompose(p,q,scale);if(p.distanceTo(r.origin)>15)return;if(this.grid){p.toArray().forEach((v,i)=>p.setComponent(i,Math.round(v/this.grid)*this.grid));const e=new THREE.Euler().setFromQuaternion(q,'YXZ');q.setFromAxisAngle(new THREE.Vector3(0,1,0),Math.round(e.y/(Math.PI/12))*Math.PI/12);}entry.node.position.copy(p);entry.node.quaternion.copy(q);this.offsetStationPanel(g.item,p,-1);this.publishVisual(g,p,q,now);if(g.roomId&&!g.sending&&now-(g.lastSent||0)>160){g.lastSent=now;g.sending=this.send('transform',{id:g.id,token:g.token,expectedRevision:g.item.revision,pose:{position:p.toArray(),quaternion:q.toArray()}}).then(()=>{if(g.generation===this.generation)g.item=this.items.find(v=>v.id===g.id)||g.item;}).catch(e=>{this.studio.message(e.message);this.cancel();}).finally(()=>g.sending=null);}if(now-g.renew>2000){g.renew=now;this.send('lock',{id:g.id,token:g.token}).catch(e=>{this.studio.message(e.message);this.cancel();});}return;}
  const value=this.point(g.controller,g.boardId),point=Array.isArray(value)?value:value&&value.point;if(!point)return;const last=g.points[g.points.length-1];if(Math.hypot(...point.map((n,i)=>n-last[i]))<.005)return;g.points.push(point);if(!g.boardId)this.view.preview(g.points,this.color);else{const node=this.view.nodes.get(g.boardId).frame;this.view.preview(g.points.map(p=>node.localToWorld(new THREE.Vector3().fromArray(p).setZ(.042)).toArray()),this.color);}if(g.points.length>=48||now-g.lastCommit>400)this.flushStroke(g);
 }
 updateCursor(){if(!this.view)return;if(this.mode==='select'){this.view.cursor(null);return;}const ray=this.ctx.raycontrol,rows=(ray&&ray.controllers||[]).filter(d=>!d.inputSource||!d.inputSource.hand||d.controller.userData.xrHandContact&&d.controller.userData.xrHandContact.valid),data=rows.find(d=>d.enabled!==false&&(this.ctx.vrMode?!d.desktop:d.desktop)&&d.inputSource&&d.inputSource.handedness===(this.ctx.handedness||'right'))||rows.find(d=>d.enabled!==false&&(this.ctx.vrMode?!d.desktop:d.desktop));const controller=this.gesture&&this.gesture.controller||data&&data.controller;if(!controller||controller.visible===false||data&&data.currentIntersection&&data.currentIntersection.state.xrMenu){this.view.cursor(null);return;}const source=this.controllerRay(controller);let point;if(this.mode==='pen3d'&&source)point=source.origin.clone().addScaledVector(source.direction,this.ctx.vrMode ? .28 : this.depth);else{const hit=this.hit(controller,['draw','erase'].includes(this.mode));point=hit&&hit.point;}this.view.cursor(point,source&&source.direction,this.mode==='pen3d'&&!!this.ctx.vrMode,this.color);}
 reset(){this.cancel();this.generation++;this.polling=false;this.mode='select';this.ctx.workshopToolActive=false;this.points=[];this.measurePending=null;this.moving.clear();this.visuals.clear();this.movingAt=0;this.selectedId=null;if(this.view)this.view.clear();if(this.onCloseBrowser)this.onCloseBrowser();}
 dispose(){this.unbindPanelPointer?.();this.reset();this.disposed=true;const ray=this.ctx.raycontrol;for(const [name,state]of [[this.stateName,this.state],[this.controlsName,this.controlsState]])if(ray&&ray.states[name]===state){ray.deactivateState(name);delete ray.states[name];}if(this.view)this.view.dispose();}
}
