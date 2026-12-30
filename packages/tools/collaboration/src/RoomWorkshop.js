import BrushDynamics from './BrushDynamics.js';
import {startSculpt,sampleSculpt,finishSculpt,cancelSculpt} from './SculptBrush.js';
import Artwork from './Artwork.js';
import WorkshopXRTools from './WorkshopXRTools.js';
import WorkshopMeasure from './WorkshopMeasure.js';
import SketchPanel from './SketchPanel.js';
import * as THREE from 'three';
import {capturePresence} from './AvatarTracking.js';
import schema from '../shared/workshop.cjs';
import bindDesktopPanelPointer from '../../../render-three/src/DesktopPanelPointer.cjs';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';
import LocalPresentation from './LocalPresentation.js';
import WorkshopView from './WorkshopView.js';
import WorkshopMonitorAddress from './WorkshopMonitorAddress.js';
import demoWorkshopPanels from '../../../project-model/shared/demo-workshop-panels.cjs';
let serial=0;
const {sketch}=schema;
const isLocalPanel = item => (item.kind === 'board' || item.kind === 'browser') && !schema.surfaces.parseId(item.id);
const saveLocally = item => schema.surfaces.parseId(item.id)?.kind !== 'browser';
function isResizeHit(hit, immersive = false) {
 const surface = hit?.actualObject || hit?.object;
 return Boolean(surface?.userData.spatialPanelResizeArea && spatialPanel.hitHandle(hit,immersive)?.kind === 'resize');
}
export default class RoomWorkshop{
 constructor(studio,options={}){
  this.studio=studio;this.ctx=studio.ctx;this.dom=options.document||this.ctx.document||(typeof document!=='undefined'?document:null);
  try{this.storage=options.storage===undefined?globalThis.localStorage:options.storage;}catch(_){this.storage=null;}
  this.guideLabel=options.guideLabel||'Video guía';this.onGuide=options.onGuide;this.onRequestRoom=options.onRequestRoom;
  this.brush='marker';this.shape='free';this.line='solid';this.opacity=1;
  this.pigment=null;this.paletteMix={a:'#f2c12e',b:'#1268b5',ratio:.5};
  this.eraser={width:.014,angle:0,opacity:.55,hardness:.45,whole:false};
  this.finish='tint';this.detail=.7;this.blend='normal';this.tipMode='natural';this.preferredTip='natural';this.paintLayer=1;this.soloPaint=false;
  this.sculpt={tool:'raise',width:.1,strength:.35};
  this.paper=sketch.papers[0];this.noteText='Nota';
  this.sessionItems = []; this.projectSurfaces = new Map();
  this.items=[];this.revision=-1;this.generation=0;this.mode='select';this.color='#1268b5';this.width=.008;this.grid=.1;this.depth=1;this.points=[];this.moving=new Map();this.visuals=new Map();this.queue=Promise.resolve();this.view=this.dom?new WorkshopView(this):null;this.stateName='room-workshop-'+(++serial);this.raycaster=new THREE.Raycaster();this.state={workshopTool:true,raycaster:false,controller:'both',captureSelect:true,consumeSelect:true,isInputActive:c=>this.gesture?.controller===c||this.meter.path.drag?.controller===c,onSelectStart:(_,c)=>this.press(c),onSelectEnd:(_,c)=>this.release(c),onSelectCancel:(_,c)=>this.cancel(c)};
  this.controlsName=this.stateName+'-controls';this.controlsState={isInputActive:c=>this.gesture?.controller===c||this.meter.path.drag?.controller===c||this.panelGesture?.gesture?.input===c,workshopTool:true,handTouchable:true,raycaster:true,controller:'both',captureSelect:true,consumeSelect:true,colliderMesh:[],isSelectable:(hit,c)=>{if(!hit||!this.view||!this.view.group.visible||this.inputBlocked||hit.distance>6)return false;const ray=this.controllerRay(c),world=this.ctx.collisionWorld;return !ray||!world||!world.rayBlocked||!world.rayBlocked(ray.origin,hit.point,{ignore:[c]});},
   onHover:(hit,_,c)=>this.hoverPanelBar(hit,c),onHoverLeave:(hit,_,c)=>this.hoverPanelBar(hit,c,true),
   onSelectStart:(hit,c)=>this.controlPress(hit,c),onSelectEnd:(_,c)=>this.release(c),onSelectCancel:(_,c)=>this.cancel(c)};
  this.brushTilt=0;
  this.art=new Artwork(this);
  this.layerSelections=new Map();
  this.meter=new WorkshopMeasure(this);
  this.xrTools=new WorkshopXRTools(this);
  const browserScreen = (entry, hit) => this.mode === 'select' &&
   (entry.item.type !== 'home' || entry.item.showAddress && this.canSetAddress(entry.item)) &&
   Boolean((hit.actualObject || hit.object).userData.workshopBrowserScreen);
  const writing = hit => (this.mode === 'draw' || this.mode === 'erase') && hit?.object.userData.workshopBoard;
  const panelButton = (entry,hit) => {
   const action = (hit.actualObject || hit.object).userData.workshopAction;
   if (action === 'address') return this.canSetAddress(entry.item) ? action : null;
   return entry.item.kind === 'board' && action && this.canUseBoardTool(entry.item,action) ? action : null;
  };
  this.unbindPanelPointer = this.view && bindDesktopPanelPointer(this.ctx,this.view.nodes,
   (entry,hit,c)=>(writing(hit) || browserScreen(entry,hit) || panelButton(entry,hit) || this.canUsePanelControl(spatialPanel.panelControl(hit))) && !this.gesture && !this.panelGesture &&
    (writing(hit) || this.mode === 'select' || !isResizeHit(hit)) && this.controlsState.isSelectable(hit,c), {
    whenLocked:true, at:(entry,_uv,hit)=>spatialPanel.panelControl(hit)?.id || panelButton(entry,hit) || browserScreen(entry,hit) && 'browser',
    activate:(entry,hit,c)=>browserScreen(entry,hit) || panelButton(entry,hit) ? this.controlPress(hit,c) : this.activatePanelButton(entry,spatialPanel.panelControl(hit)),
    // Use the actual finger/cursor hit and the same stroke path as direct XR
    // contact. Dragging across the board must not rotate the camera.
    stroke:(entry,hit,c,e)=>writing(hit)&&this.canDrawBoard(entry.item.id)?this.pointerStroke(c,hit,e,false):null,
    sample:(e,position)=>this.sketchPanel?.cursor.sample(e,position),
    primaryLook:()=>this.sketchPanel?.exploring,
    canLook:()=>!this.inputBlocked && !this.gesture && !this.panelGesture && !this.sketchPanel?.sheet &&
      (this.sketchPanel?.wall || ['draw','pen3d','erase'].includes(this.mode)),
    look:(x,y,touch)=>this.rotateView(x,y,touch ? .0045 : .0024),
    hoverRay:ray=>{if(this.meter.active)this.meter.mouse=ray.clone();},
    space:(ray,event)=>this.meter.active?this.meter.pointer(ray,event):this.mode==='pen3d'&&!this.inputBlocked&&this.editable&&!this.gesture&&!this.panelGesture?
     this.pointerStroke(null,ray,event,true):null
   });
  if(this.dom?.defaultView && this.dom.body && this.dom.createElementNS)this.sketchPanel=new SketchPanel(this);
 }
 rotateView(x,y,sensitivity=.0024){
  if(this.ctx.vrMode||this.inputBlocked||this.gesture||this.panelGesture||!Number.isFinite(x)||!Number.isFinite(y))return;
  if(this.ctx.input?.look)return this.ctx.input.look(x,y,sensitivity);
  const camera=this.ctx.camera,e=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ');
  e.y-=x*sensitivity;e.x=THREE.Math.clamp(e.x-y*sensitivity,-1.45,1.45);
  camera.quaternion.setFromEuler(e);
 }
 get surfacePainting(){return this.mode==='pen3d' && this.surfaceMode!==false;}
 get sculpting(){return this.surfacePainting&&!!this.sculptActive&&!this.surfaceEraser;}
 toggleClay(){
  this.sculpt.clay=!this.sculpt.clay;
  if(this.sculpt.clay&&!this.art.target){
   const camera=this.ctx.camera;
   const ray=new THREE.Ray(camera.getWorldPosition(new THREE.Vector3()),camera.getWorldDirection(new THREE.Vector3()));
   this.art.target=this.view.ink.pick(ray,true)?.id;
  }
  this.changed();
 }
 setSculpt(tool){
  if(!Object.hasOwn(sketch.sculptTools,tool))return;
  if(this.mode!=='pen3d')this.setMode('pen3d');
  if(this.mode!=='pen3d')return;
  if(this.gesture)this.cancel();
  this.pickingColor=false;this.surfaceEraser=false;this.surfaceMode=true;
  this.sculptActive=true;this.sculpt.tool=tool;this.changed();
 }
 adjustSculpt(field,delta){
  const s=this.sculpt;
  if(field==='width')s.width=THREE.Math.clamp(Math.round((s.width+delta)*1000)/1000,.01,.4);
  if(field==='strength')s.strength=THREE.Math.clamp(Math.round((s.strength+delta)*100)/100,.01,1);
  this.changed();
 }
 get erasing(){return this.mode==='erase'||this.surfacePainting&&this.surfaceEraser;}
 useEraser(surface=this.surfacePainting){
  if(!surface)return this.setMode('erase');
  this.setMode('pen3d');
  this.surfaceMode=true;this.surfaceEraser=true;this.changed();
 }
 get activePaint(){
  return this.mode==='draw'&&this.shape==='free'&&this.line==='solid'&&this.blend!=='sfumato'&&
    this.pigment&&sketch.pigments.media[this.pigment.kind].brush===this.brush?this.pigment:null;
 }
 setPaintLayer(id){
  if(this.gesture||!Number.isInteger(id)||id<1||id>8)return;
  this.paintLayer=id;this.changed();
 }
 get inkStyle(){
  if(this.erasing)return {brush:'eraser',paintLayer:this.surfacePainting?this.paintLayer:undefined,width:this.tipWidth,opacity:this.eraser.opacity,hardness:this.eraser.hardness,
   line:'solid',shape:'free',ownerId:this.studio.client.user?.id||'local'};
  if(this.surfacePainting)return {paintLayer:this.paintLayer,brush:this.brush,width:this.tipWidth,opacity:this.opacity,shape:'free',line:'solid',finish:this.finish,detail:this.detail,
    coating:this.coating&&{...this.coating},
    roughness:this.roughness,metalness:this.metalness,tipMode:this.tipMode};
  return {brush:this.brush,width:this.tipWidth,line:this.line,shape:this.shape,opacity:this.opacity,
   tipMode:this.tipMode,
   blend:this.mode==='draw'&&this.blend!=='normal'?this.blend:undefined};
 }
 setFinish(key){
  if(!Object.hasOwn(sketch.finishes,key))return;
  this.pickingColor=false;
  this.finish=key;this.roughness=this.metalness=undefined;this.coating=undefined;
  this.changed();
 }
 setCoating(kind){
  if(!Object.hasOwn(sketch.coatings,kind))return;
  this.pickingColor=false;
  const p=sketch.coatings[kind];
  this.finish=p.finish;this.detail=p.detail;
  this.roughness=p.roughness;this.metalness=p.metalness;
  if(p.color)this.color=p.color;
  this.coating=kind==='plain'?undefined:{version:1,kind,relief:p.relief,wear:p.wear};
  this.changed();
 }
 coatingValue(key){
  return this.coating?.[key]??this[key]??sketch.finishes[this.finish][key]??0;
 }
 adjustCoating(key,value){
  if(!Object.hasOwn(sketch.coatingFields,key)||!Number.isFinite(value))return;
  value=Math.round(100*THREE.Math.clamp(value,0,1))/100;
  if(key==='relief'||key==='wear'){
   if(!this.coating)this.coating={version:1,kind:'plain',relief:0,wear:0};
   this.coating[key]=value;
  }else this[key]=value;
  this.changed();
 }
 setSurfaceMode(enabled){
  if(this.gesture)this.cancel();
  this.surfaceMode=!!enabled;this.surfaceEraser=false;this.pickingColor=false;this.sculptActive=false;
  this.changed();
 }
 get editable(){return!this.blocked&&(!this.studio.room||this.studio.room.role!=='observer');}
 get toolsLabel(){return this.sketchEnabled?(this.meterEnabled?'Sketch y metro':'Sketch'):(this.meterEnabled?'Metro y cotas':'');}
 get sketchEnabled(){return this.ctx.sceneFeatures?.sketch!==false && !this.hiddenTools?.sketch;}
 get meterEnabled(){return this.ctx.sceneFeatures?.meter!==false && !this.hiddenTools?.meter;}
 allowsMode(mode){
  if(['draw','erase','pen3d'].includes(mode))return this.sketchEnabled;
  if(['distance','area','dimensions'].includes(mode))return this.meterEnabled;
  return mode==='select'||mode==='move';
 }
 syncTools(){
  const sketch=this.sketchEnabled,meter=this.meterEnabled;
  if(this.lastSketch===sketch && this.lastMeter===meter)return;
  const initial=this.lastSketch===undefined;
  this.lastSketch=sketch;this.lastMeter=meter;
  if(initial)return;
  if(!this.allowsMode(this.mode))this.setMode('select');
  if(!sketch){this.paletteBoard=null;this.note=null;this.sketchPanel?.closeSheet();}
  this.xrTools.close();
  this.updateItems();
  if(!this.selected())this.selectedId=null;
  this.changed();
 }
 get stationPrepared(){return this.managedStation ? this.items.some(item => item.stationSlot) : this.sessionStationPrepared;}
 get inputBlocked(){const {editor}=this.studio,ctx=this.ctx;return this.blocked||!!ctx.projectPanoramas?.view||ctx.voicePanelOpen||editor.active||editor.loadingProject||ctx.studioMenuOpen||ctx.publicDialogOpen||ctx.roomTransition||!!ctx.drivingVehicle;}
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
  this.facilityOffset = layout?.workshopOffset();
  this.view?.sync(this.items, true);
 }
 key(){const s=this.studio;return s.room?'room:'+s.room.id:'local:'+(s.client.user&&s.client.user.id||'guest')+':'+(s.editor.currentProject&&s.editor.currentProject.id||'scene')+':'+s.editor.roomId+(s.editor.roomId==='hall'&&s.ctx.lobbyScope?':'+s.ctx.lobbyScope:'');}
 syncContext(){
  const key = this.key();
  if (key === this.contextKey) return;
  this.reset(); this.art.reset(); this.contextKey = key; this.blocked = false; this.roomId = this.studio.room?.id;
  this.history=new schema.InkHistory();this.mirror=false;this.inkCatchup=false;this.activeRoomUntil=0;this.polling=false;this.liveWait=false;
  this.layerSelections.clear();this.maskTool=null;this.paintLayer=1;this.soloPaint=false;
  this.items = []; this.sessionItems = []; this.projectSurfaces.clear(); this.projectDocument = null;
  this.revision = -1; this.serverClock = null; this.boardStyleId = null; this.boardUpdatePending = false;
  this.sessionStationPrepared = false; this.preparingStation = null; this.managedStation = false;
  if (!this.roomId) {
   try {
    this.art.read('smarttwin-workshop:'+key,saved=>{
     if (Array.isArray(saved) && schema.objectCount(saved,true) <= schema.MAX_ITEMS) this.sessionItems = saved.filter(saveLocally).map(value => ({
      ...schema.savedItem(value), id: value.id, ownerId: value.ownerId, revision: 1,
      ...(typeof value.startUrl === 'string' ? {startUrl: schema.webSource(value.startUrl).url} : {})
     }));
     this.art.activeCanvas=this.sessionItems.filter(i=>i.canvasFormat).pop()?.id;
    });
    this.sessionStationPrepared = !!this.storage?.getItem('smarttwin-workshop-station:' + key) || this.sessionItems.some(item => item.stationSlot);
   } catch (_) { /* Storage is optional. */ }
   this.revision = 0;
  }
  this.updateItems(); this.lastPoll = 0;
 }

 syncProjectSurfaces() {
  const editor = this.studio.editor, doc = editor.document;
  if (!doc || editor.initializing || editor.loadingProject || this.ctx.roomTransition) return;
  const editing = Boolean(editor.active);
  if (doc === this.projectDocument && editor.changeVersion === this.projectVersion && editor.roomId === this.projectLevel && editing === this.editingProject) return;
  const startingPreview = this.editingProject && !editing;
  this.editingProject = editing;
  this.projectDocument = doc; this.projectVersion = editor.changeVersion; this.projectLevel = editor.roomId;
  const objects = doc.getObjects(editor.roomId), next = new Map(), counts = {};
  const managedStation = demoWorkshopPanels.managed(doc.studio, editor.roomId);
  const ownerId = this.studio.room?.hostId || this.studio.client.user?.id || 'local';
  for (const owner of objects) {
   const data = owner.userData;
   const declared = data?.editorBehaviors || data?.editorDefaultBehaviors;
   if (!declared?.some(config => schema.surfaces.kindOf(config.type))) continue;
   for (const config of doc.getBehaviors(owner)) {
    const kind = schema.surfaces.kindOf(config.type);
    if (!kind || !config.enabled || (counts[kind] || 0) >= schema.KIND_LIMITS[kind]) continue;
    const id = schema.surfaces.itemId(kind, data.editorId);
    if (!id) continue;
    counts[kind] = (counts[kind] || 0) + 1;
    const item = schema.projectItem(id, config, ownerId);
    if (managedStation && kind !== 'facility' && demoWorkshopPanels.surfaceIds[kind] === id) item.stationSlot = kind;
    // Keep the door in the gallery and the floor-plan controls in the warehouse clear.
    const benchSide=kind==='board'?(id===demoWorkshopPanels.surfaceIds.board?1:data.editorId==='custom-museum-board'?-1:0):0;
    next.set(id, {owner, config, benchSide, scaleWithOwner: data.editorDescriptor?.type === schema.surfaces.descriptorType, item});
   }
  }
  if (!next.size && !this.projectSurfaces.size && managedStation === this.managedStation) return;
  if (!this.roomId && (startingPreview || managedStation && !this.managedStation)) {
   const items = managedStation ? demoWorkshopPanels.sessionItems(this.sessionItems) : this.sessionItems;
   this.sessionItems = items.filter(saveLocally);
  }
  this.managedStation = managedStation;
  this.projectSurfaces = next;
  if (this.gesture?.boardId && schema.surfaces.parseId(this.gesture.boardId) && !next.has(this.gesture.boardId)) this.cancel();
  this.updateItems(); this.changed();
 }

 updateItems() {
  if (this.managedStation && this.sessionItems.some(item => item.stationSlot)) this.sessionItems = demoWorkshopPanels.sessionItems(this.sessionItems);
  const navigation = new Map();
  this.items = this.sessionItems.filter(item => {
   if(item.kind==='measure'&&!this.meterEnabled || (item.kind==='stroke'||item.canvasFormat)&&!this.sketchEnabled)return false;
   if (schema.surfaces.parseId(item.id)) {
    if (item.kind === 'browser') navigation.set(item.id, item);
    return false;
   }
   return !schema.surfaces.parseId(item.boardId) || this.projectSurfaces.has(item.boardId);
  });
  for (const {item} of this.projectSurfaces.values()) {
   const override = !this.editingProject && navigation.get(item.id);
   this.items.push(override && override.startUrl === item.startUrl
    ? {...item, ...schema.webSource(override.url), playback: override.playback, revision: override.revision}
    : item);
  }
  const screen = this.studio.roomMedia?.screen, target = screen?.targetPanelId;
  if (this.roomId && target && target !== schema.ROOM_PRESENTATION_MONITOR_ID &&
      !this.items.some(item => item.id === target && schema.isPresentationTarget(item))) screen.targetPanelId = undefined;
  if(this.maskTool){
   const board=this.items.find(b=>b.id===this.maskTool.boardId);
   const layer=board&&this.activeLayer(board);
   if(!layer||layer.id!==this.maskTool.layer||!layer.maskEnabled||layer.locked||!layer.visible||!layer.opacity){
    this.maskTool=null;
    // Leaving a mask must never silently turn the next dab into an erasure.
    if(this.mode==='erase')this.mode='draw';
   }
  }
  if (this.view) this.view.sync(this.items);
 }

 captureDrawings() {
  if(this.disposed||this.studio.room)return;
  return this.sessionItems.filter(item=>item.kind==='stroke' && (!item.boardId||this.writableBoard(item.boardId)));
 }
 captureMeasures(){
  if(!this.disposed&&!this.studio.room)return this.sessionItems.filter(item=>item.kind==='measure');
 }
 captureLocalPanelPoses() {
  if (this.disposed || this.studio.room) return;
  this.syncContext();
  return this.sessionItems.filter(item=>isLocalPanel(item)&&(!item.canvasFormat||item.id===this.art.activeCanvas)).map(({id, position, quaternion}) => ({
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

 receive(value,generation=this.generation,sentAt=performance.now()){
  if(generation!==this.generation||this.blocked||value.revision<this.revision)return;
  if(value.appended){
   // GET and the ordered POST queue can complete in either order. Only
   // append the missing suffix of a contiguous, server-authored journal.
   const offset=this.revision-value.baseRevision;
   if(!Number.isSafeInteger(offset)||offset<0||!Array.isArray(value.appended)||
      value.baseRevision+value.appended.length!==value.revision){
    this.inkCatchup=this.boardUpdatePending=true;return;
   }
   if(value.revision>this.revision){
    const suffix=value.appended.slice(offset),ids=new Set(this.sessionItems.map(s=>s.id));
    for(const packet of suffix){
     if(!packet?.id||packet.kind!=='stroke'||ids.has(packet.id)){
      this.inkCatchup=this.boardUpdatePending=true;return;
     }
     ids.add(packet.id);
    }
    value={...value,items:this.sessionItems.concat(suffix)};
   }
  }
  if(value.items&&this.roomId){
   if(this.revision>=0&&value.revision>this.revision)this.activeRoomUntil=performance.now()+1600;
   this.inkCatchup=false;
   const g=this.gesture;
   if(g?.boardId){
    const board=this.projectSurfaces.get(g.boardId)?.item||value.items.find(s=>s.id===g.boardId);
    try{
     if(!board||board.allowDrawing===false)throw Error('La pizarra ya no está disponible.');
     sketch.layers.target(board,g,true);
    }catch(error){this.cancel();this.studio.message(error.message);}
   }
  }
  if(this.roomId&&Number.isFinite(value.sampledAt)&&(!this.serverClock||value.sampledAt>=this.serverClock.time)){
   this.serverClock={time:value.sampledAt,at:(sentAt+performance.now())/2};
  }
  if(value.stationPrepared!==undefined)this.sessionStationPrepared=value.stationPrepared;if(value.moving&&(!(value.sampledAt<this.movingAt)||value.revision>this.revision)){this.movingAt=value.sampledAt;this.moving=new Map(value.moving.map(v=>[v.id,v]));for(const [id,v]of this.visuals)if(!this.moving.has(id)||this.moving.get(id).leaseId!==v.leaseId)this.visuals.delete(id);}if(value.items){this.sessionItems=value.items;this.revision=value.revision;this.updateItems();this.changed();}else if(value.moving&&this.view)this.view.sync(this.items);
 }

 canControlVideo(item) {
  const room=this.studio.room, user=this.studio.client.user?.id;
  return !room || (this.editable && (room.hostId===user || item.ownerId===user));
 }

 videoTime(item) {
  const clock=this.serverClock;
  return schema.playbackTime(item.playback, clock ? clock.time+performance.now()-clock.at : Date.now());
 }

 setPlayback(item, playback) {
  if (!this.roomId || !this.canControlVideo(item)) return Promise.reject(Error('El creador o el autor del monitor controla el video compartido.'));
  return this.send('playback', {id:item.id, url:item.url, ...playback});
 }

 stopPlayback(item) {
  if (!item || item.type !== 'video') return;
  if (this.roomId) return this.setPlayback(item, {playing:false, time:0, rate:item.playback?.rate || 1});
  this.view.stopVideo(item.id);
 }
 receiveVisual(value,ownerId,stream){const lease=value&&this.moving.get(value.id);if(!this.studio.room||!lease||lease.ownerId!==ownerId||lease.leaseId!==value.leaseId||!Number.isSafeInteger(value.sequence)||value.sequence<1||!this.view||!this.view.nodes.has(value.id))return false;const prior=this.visuals.get(value.id);if(prior&&prior.leaseId===value.leaseId&&prior.stream===stream&&value.sequence<=prior.sequence)return false;let pose;try{pose=schema.pose(value.pose);}catch(_){return false;}if(!value.pose||!value.pose.position||!value.pose.quaternion)return false;const now=performance.now();this.visuals.set(value.id,{leaseId:value.leaseId,stream,sequence:value.sequence,at:now});if(this.visuals.size>64)this.visuals.delete(this.visuals.keys().next().value);this.view.visual(value.id,pose,value.leaseId,now);this.visualReceived=(this.visualReceived||0)+1;return true;}
 publishVisual(g,p,q,now){const media=this.studio.roomMedia;if(!g.leaseId||!media||media.status!=='connected'||!media.publish||now-(g.lastVisualSend||0)<66)return;g.lastVisualSend=now;const task=media.publish({id:g.id,leaseId:g.leaseId,sequence:g.visualSequence=(g.visualSequence||0)+1,pose:{position:p.toArray(),quaternion:q.toArray()}},'st.workshop.v1');if(task&&task.catch)task.catch(()=>{});}

 changed(){this.sketchPanel?.sync();this.meter?.sync();if(this.studio.immersiveMenu)this.studio.immersiveMenu.dirty=true;if(this.onChange)this.onChange();}
 hoverPanelBar(hit,controller,leaving=false) {
  this.xrTools.hover(leaving?null:hit);
  this.monitorAddress?.hover(leaving ? null : hit,controller);
  const id = this.idAt(hit?.actualObject || hit?.object);
  this.view?.nodes.get(id)?.bar?.hover(leaving ? null : spatialPanel.panelControl(hit),controller);
 }
 canUsePanelControl(action) {
  return this.editable || Boolean(action?.mode);
 }
 activatePanelButton(entry,action) {
  if (!action || !this.canUsePanelControl(action) || !entry?.bar?.activate(action,entry.grip)) return false;
  if(action.mode && action.mode!=='open' && this.localPresentation?.targetPanelId===entry.item.id)this.localPresentation.stop();
  if (action.id === 'close' && entry.item.kind === 'browser') this.view.stopVideo(entry.item.id);
  if (action.mode && action.mode !== 'open' && entry.item.kind === 'board' &&
      this.selectedId === entry.item.id && ['draw','erase'].includes(this.mode)) this.setMode('select');
  return true;
 }
 controlPress(hit,controller) {
  if (this.inputBlocked) return;
  const object = hit?.actualObject || hit?.object;
  if(this.xrTools.menu?.visible){this.xrTools.press(hit);return;}
  if(object?.userData.workshopMonitorAddress){this.monitorAddress?.press(hit);return;}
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
  if (action) {
   if(this.ctx.vrMode&&(action.startsWith('ink:')||['draw','pen3d','erase','tape'].includes(action)))this.xrTools.bind(controller);
   Promise.resolve(this.stationAction(action,id,hit)).catch(e=>this.studio.message(e.message));
   return;
  }
  if (this.mode==='select' && item.kind==='browser') {
   this.selectedId=id;
   if (item.type==='home' && item.showAddress && this.canSetAddress(item)) this.openAddress(item);
   else this.openBrowser(item,hit);
   return;
  }
  this.press(controller);
 }
 async prepareStation(pose){this.syncContext();this.syncProjectSurfaces();if(this.managedStation)return {stationPrepared:this.stationPrepared};if(this.studio.room&&this.studio.room.role!=='host')throw Error('El creador prepara el espacio compartido.');if(this.preparingStation)return this.preparingStation;const generation=this.generation,job=this.send('prepare-station',{pose:pose||schema.STATION_POSE});this.preparingStation=job;try{const result=await job;if(generation===this.generation)this.sessionStationPrepared=true;return result;}finally{if(this.preparingStation===job)this.preparingStation=null;}}
 navigate(id,url){const item=this.items.find(v=>v.id===id);if(!item||item.kind!=='browser')return Promise.reject(Error('Selecciona un monitor.'));return this.send('navigate',{id,url,expectedRevision:item.revision});}
 createBrowser(value) { return this.create('browser',{url:schema.typedAddress(value)}); }
 canMovePresentationMonitor(id) {
  return this.editable && !this.projectSurfaces.has(id) && schema.isPresentationTarget(this.items.find(item => item.id === id));
 }

 movePresentationMonitor(id) {
  if (!this.canMovePresentationMonitor(id)) throw Error('Selecciona un monitor móvil de la sala.');
  this.selectedId = id;
  this.setMode('move');
  this.studio.message('Apunta a la pantalla. Mantén pulsado para moverla y suelta para guardar la posición en la sala.');
 }

 canSetAddress(item) {
  const presentation = this.studio.roomMedia?.screen?.state?.();
  return Boolean(this.editable && item?.kind === 'browser' &&
   !(presentation?.presenterId && presentation.monitor?.panelId === item.id) &&
   (this.projectSurfaces.has(item.id) ? item.showAddress === true : item.showAddress !== false));
 }

 async setAddress(id, value, restore = false) {
  this.syncContext();
  this.syncProjectSurfaces();
  const item = this.items.find(item => item.id === id);
  if (!this.canSetAddress(item)) throw Error('La escritura de direcciones está desactivada en este monitor.');
  return this.navigate(id, restore ? item.startUrl || 'smarttwin://start' : schema.typedAddress(value));
 }

 openAddress(item) {
  if (!this.canSetAddress(item)) return;
  this.selectedId = item.id;
  if(this.mode!=='select')this.setMode('select');
  const entry=this.view?.nodes.get(item.id);
  entry?.bar?.setMode('open');
  if (this.ctx.vrMode) {
   this.monitorAddress ||= new WorkshopMonitorAddress(this);
   this.monitorAddress.open(item,entry?.node.userData.browserPanel);
   return;
  }
  this.onOpenAddress?.(item);
 }

 stationAction(action,id,hit){
  if(action.startsWith('deck:'))return this.view?.nodes.get(id)?.deck?.act(action.slice(5),hit);
  const item=this.items.find(v=>v.id===id);if(!item)return;this.selectedId=id;if(action==='browser'){const video=this.view.videos.get(id);if(video&&item.type!=='video'){if(video.video.paused)return video.video.play();video.video.pause();return;}return this.openBrowser(item);}
  if(action==='address')return this.openAddress(item);
  if(action==='tutorial'){
   if(this.onGuide)return this.onGuide();
   if(!this.editable)return this.view.playVideo({...item,...schema.webSource('smarttwin://tutorial')});
   return this.navigate(id,'smarttwin://tutorial').then(()=>this.openBrowser(this.items.find(v=>v.id===id)));
  }
  if(action==='home'){
   const url=item.startUrl||'smarttwin://start';
   this.view.stopVideo(id);
   if(!this.editable)return this.openBrowser(schema.projectNavigation(item,url));
   return this.navigate(id,url).then(()=>this.openBrowser(this.items.find(value=>value.id===id)));
  }
  if(action==='share'){if(!this.studio.room&&this.onRequestRoom)return this.onRequestRoom();const screen=this.studio.roomMedia&&this.studio.roomMedia.screen;if(!this.studio.room||!screen||!screen.canShare()){this.studio.message('Comparte una pestaña desde un PC dentro de la sala.');return;}return screen.toggle(item.id);}
  if (item.kind !== 'board' || !this.canUseBoardTool(item,action)) return;
  if ((action === 'draw' || action==='sketch' || action.startsWith('ink:') || action.startsWith('color:')) && this.boardStyleId !== id) {
   this.boardStyleId = id;
   this.color = item.color || this.color;
   if (item.penWidthMm) this.width = item.penWidthMm / 1000;
  }
  if(action==='tape'){this.setMode('distance');return;}
  if(action==='return-tape'){this.setMode('select');return;}
  if(action==='sketch'){
   if(!['draw','pen3d'].includes(this.mode))this.setMode('draw');
   if(this.ctx.vrMode&&this.dom?.body)this.xrTools.open('sketch');
   else if(this.ctx.vrMode||!this.sketchPanel)this.paletteBoard=id;
   else this.sketchPanel.open();
   return;
  }
  if(action.startsWith('sketch:'))return this.sketchSetting(action.slice(7),item);
  if(action.startsWith('ink:'))return this.setBrush(action.slice(4));
  if(action.startsWith('color:')) {
   if(this.shape==='note')this.paper=action.slice(6);
   else this.color=action.slice(6);
   this.changed();return;
  }
  if (action === 'undo-stroke') return this.meter.active?this.meter.undo():this.mode==='pen3d' ? this.undoInk() : this.undoBoard(id);
  if (action === 'redo-stroke') return this.mode==='pen3d'?this.redoInk():this.undoBoard(id,true);
  if (action === 'clear') return this.clearBoard(id);
  if (['draw','pen3d','erase','select'].includes(action)) {
   this.setMode(action);
   if (action === 'draw') this.studio.message(this.ctx.vrMode ? 'Mantén el gatillo, haz pinza o desliza el índice sobre la pizarra.' : 'Apunta a la pizarra y mantén pulsado para escribir.');
   if (action === 'pen3d') this.studio.message(this.surfacePainting?'Apunta al objeto y mantén pulsado para pintar sobre su superficie.':'Mantén pulsado para dibujar en el aire.');
   if (action === 'erase') this.studio.message('Mantén pulsado o desliza el índice sobre los trazos para borrar.');
  }
 }

 receiveBoardUpdate(revision) {
  if (this.roomId && Number.isSafeInteger(revision) && revision > this.revision){
   this.boardUpdatePending=true;this.activeRoomUntil=performance.now()+1600;
  }
 }
 async poll(){if(this.polling||!this.roomId||this.blocked)return;const generation=this.generation,roomId=this.roomId,sentAt=performance.now();this.polling=true;try{const result=await this.studio.client.request('GET','/rooms/'+encodeURIComponent(roomId)+'/workshop'+(this.revision>=0&&!this.inkCatchup?'?since='+this.revision+'&changes=1'+(this.moving.size?'':'&wait=1'):''));if(generation===this.generation){
   this.liveWait=Number.isFinite(result.waitMs)&&!this.moving.size;
   this.receive(result,generation,Math.min(performance.now(),sentAt+(result.waitMs||0)));this.error='';
  }}catch(e){if(generation===this.generation){this.liveWait=false;this.error=e.message;if([401,403,404].includes(e.status)){this.blocked=true;this.cancel();this.sessionItems=[];this.items=[];this.sketchPanel?.closeSheet();this.mode='select';this.ctx.workshopToolActive=false;if(this.view)this.view.clear();if(this.onCloseBrowser)this.onCloseBrowser();}this.changed();}}finally{if(generation===this.generation)this.polling=false;}}
 send(action,data={}){
  this.syncContext();if(!this.editable)return Promise.reject(Error('El observador solo puede consultar el taller.'));this.syncProjectSurfaces();const generation=this.generation,roomId=this.roomId;
  const task=this.queue.catch(()=>{}).then(async()=>{
   if(generation!==this.generation)throw Error('La sala cambió.');let result;
   const history=action==='ink-history';
   if(action==='edit-layers'&&(!this.sketchEnabled||this.gesture))throw Error('Termina el trazo antes de editar las capas.');
   if(history&&data.boardId&&!this.canDrawBoard(data.boardId))throw Error('La pizarra no admite cambios.');
   const feature=schema.toolFeature(history?'stroke':action==='create'?data.item?.kind:
    this.projectSurfaces.get(data.id)?.item.kind || this.sessionItems.find(item=>item.id===data.id)?.kind);
   if(action!=='release' && (feature==='sketch'&&!this.sketchEnabled || feature==='meter'&&!this.meterEnabled))
    throw Error('Esta herramienta está desactivada en el escenario.');
   const boardChanged = history || action==='open-artwork' || action==='edit-layers' || data.item?.kind==='board'|| action === 'edit-measure' || data.item?.kind==='measure' || action === 'clear-board' || action === 'edit-note' || action === 'create' && data.item?.kind==='stroke' ||
    action === 'delete' && this.items.some(item => item.id === data.id && (item.kind === 'board' || item.kind === 'measure' || item.kind==='stroke'));
   const sentAt=performance.now();
   if (['restore-local-panel-poses','restore-local-drawings'].includes(action) && (roomId || this.studio.room || this.disposed || this.key() !== this.contextKey)) return;
   if(schema.surfaces.parseId(data.id)&&!['navigate','clear-board','playback'].includes(action))throw Error('Edita el panel en el editor del escenario.');
   if(action==='playback'){
    const current=this.items.find(item=>item.id===data.id);
    if(!roomId||current?.url!==data.url)throw Error('El video cambió.');
    data.expectedRevision=current.revision;
   }
   if(action==='open-artwork'&&(!this.art.canImport||!this.sketchEnabled||this.disposed||this.key()!==this.contextKey))throw Error('No puedes importar en esta sala.');
   if(roomId){
    if(this.blocked||this.disposed||this.studio.room?.id!==roomId)throw Error('La sala cambió.');
    result=await this.studio.client.request('POST','/rooms/'+encodeURIComponent(roomId)+'/workshop'+(action==='open-artwork'?'?import=1':''),
     {action,...data,baseRevision:this.inkCatchup?-1:this.revision},
     {roomCurrent:()=>generation===this.generation&&this.studio.room?.id===roomId&&!this.disposed&&!this.blocked}).catch(error=>{
      if(generation===this.generation){this.boardUpdatePending=true;this.inkCatchup=true;}
      throw error;
     });
    if(result.selected&&generation===this.generation){
     this.layerSelections.set(data.boardId||data.id||result.id,result.selected);this.note=null;
    }
   }else{
    // Existing strokes are immutable. Copy only a mutable target, not the entire painting.
    let items=this.sessionItems.slice();
    const index=items.findIndex(v=>v.id===data.id), surface=this.projectSurfaces.get(data.id)?.item;
    if(index>=0)items[index]={...items[index]};
    const stored=items[index], target=surface && (!stored || stored.startUrl!==surface.startUrl) ? surface : stored;
    if ((action==='clear-board' && target?.kind==='board' && target.allowDrawing===false) ||
        (action==='delete' && target?.boardId && !this.canDrawBoard(target.boardId))) throw Error('La pizarra es de consulta.');
    const ownerId=this.studio.client.user&&this.studio.client.user.id||'local';
    if(target?.boardId&&['edit-note','delete'].includes(action)){
     sketch.layers.target(items.find(s=>s.id===target.boardId),target,true);
    }
    let step;
    if(history){
     step=this.history.plan(items,data.boardId?'board:'+data.boardId:data.surfaceId?'surface:'+data.surfaceId:data.surface?'surface':'air',data.redo,ownerId);
     if(!step)return;
     items=step.items;
    }else if(action==='edit-layers'){
     const change=sketch.layers.edit(items,stored,data,()=>crypto.randomUUID());
     items=change.items;data={...data,selected:change.selected};
    }else if(action==='prepare-station'){
     const missing=schema.stationItems(data.pose).filter(value=>(value.kind!=='board'||this.sketchEnabled)&&!items.some(v=>v.stationSlot===value.stationSlot));for(const value of missing){if(schema.objectCount(items,true)>=schema.MAX_ITEMS||items.filter(v=>!v.canvasFormat&&v.kind===value.kind).length>=schema.KIND_LIMITS[value.kind])throw Error('Libera una pizarra o pantalla antes de preparar el espacio.');items.push({...value,id:crypto.randomUUID(),revision:1,ownerId});}result={stationPrepared:true};
    }else if(action==='create'){
     const normalized=schema.item(data.item);
     if(normalized.kind!=='stroke' && !normalized.canvasFormat && schema.objectCount(items,true)>=schema.MAX_ITEMS)throw Error('El taller alcanzó su capacidad de objetos interactivos.');
     if(!normalized.canvasFormat&&schema.KIND_LIMITS[normalized.kind]&&items.filter(v=>!v.canvasFormat&&v.kind===normalized.kind&&!schema.surfaces.parseId(v.id)).length>=schema.KIND_LIMITS[normalized.kind])throw Error('Hay demasiadas pantallas o medidas en este taller.');
     if(normalized.boardId&&!this.canDrawBoard(normalized.boardId))throw Error('La pizarra no está disponible para escribir.');
     if(normalized.boardId)sketch.layers.target(items.find(s=>s.id===normalized.boardId),normalized,true);
     if(data.continuation===true&&!items.some(part=>schema.sameBoardStroke(part,normalized,ownerId)))throw Error('El trazo se borró mientras se dibujaba.');
     const value={...normalized,id:crypto.randomUUID(),revision:1,ownerId};items.push(value);result={id:value.id};
     if(value.canvasFormat)this.art.activeCanvas=value.id;
    }else if(action==='open-artwork'){
     this.cancel();
     const {board,strokes,target:key}=data;
     if(!Array.isArray(strokes)||typeof key!=='string'||(board?board.id!==key:!/^ink-[a-z0-9]{1,8}$/.test(key)))throw Error('La copia no es válida.');
     const groups=new Map(),id=crypto.randomUUID();
     if(board){
      const value=schema.item({...board,...data.pose});
      if(!value.canvasFormat)throw Error('No se pudo abrir el lienzo.');
      items.push({...value,id,ownerId,revision:1});
     }else items=items.filter(s=>s.surface!==key);
     for(const row of strokes){
      const ink=schema.savedItem(row);
      if(ink.kind!=='stroke'||(board?ink.boardId!==key:ink.surface!==key))throw Error('Trazo de otra obra.');
      if(board){sketch.layers.target(board,ink);ink.boardId=id;}
      if(ink.strokeGroup){
       if(!groups.has(ink.strokeGroup))groups.set(ink.strokeGroup,crypto.randomUUID());
       ink.strokeGroup=groups.get(ink.strokeGroup);
      }
      items.push({...ink,ownerId,id:crypto.randomUUID(),revision:1});
     }
     if(board){
      this.art.activeCanvas=id;
      const active=sketch.layers.stack(board).find(l=>l.id===data.activeLayer&&l.visible&&!l.locked&&l.opacity);
      if(active)this.layerSelections.set(id,active.id);
     }
     result={id};
    }else if(action==='restore-local-drawings'){
     const drawings = data.drawings;
     if(!Array.isArray(drawings))throw Error('La copia de la pizarra no es válida.');
     const measures=data.measures;
     if(measures!==undefined&&(!Array.isArray(measures)||measures.length>schema.KIND_LIMITS.measure||measures.some(row=>row?.kind!=='measure')))throw Error('Cotas guardadas no válidas.');
     const retained = items.filter(item=>item.kind!=='stroke'&&(measures===undefined||item.kind!=='measure'));
     if(schema.objectCount(retained,true)+(measures?.length||0)>schema.MAX_ITEMS)throw Error('No hay espacio para recuperar los trazos.');
     const boards=new Set(retained.filter(i=>i.canvasFormat).map(i=>i.id));
     for(const row of data.canvases||[]){
      if(boards.has(row.id)){
       const i=retained.findIndex(b=>b.id===row.id);
       retained[i]={...retained[i],layers:schema.item(row).layers,revision:retained[i].revision+1};
       continue;
      }
      const board=schema.item(row);
      if(!board.canvasFormat||typeof row.id!=='string'||!/^[-\w]{1,80}$/.test(row.id)||retained.some(i=>i.id===row.id))throw Error('Lienzo guardado no válido.');
      retained.push({...board,id:row.id,ownerId,revision:1});
      boards.add(row.id);
     }
     const strokes = drawings.map(row=>{
      if(row.kind!=='stroke'||row.boardId&&!boards.has(row.boardId)&&!this.writableBoard(row.boardId))throw Error('La pizarra guardada no está disponible.');
      const saved=schema.savedItem(row);
      if(saved.boardId)sketch.layers.target(retained.find(s=>s.id===saved.boardId),saved);
      return {...saved,ownerId,id:crypto.randomUUID(),revision:1};
     });
     this.cancel();
     const dimensions=(measures||[]).map(row=>({...schema.savedItem(row),ownerId,id:crypto.randomUUID(),revision:1}));
     if(boards.has(data.activeCanvas))this.art.activeCanvas=data.activeCanvas;
     items=retained.concat(strokes,dimensions);
    }else if(action==='restore-local-panel-poses'){
     const panels=items.filter(item=>isLocalPanel(item)&&data.panelPoses.has(item.id));
     if(!panels.length)return;
     this.cancel();
     items=items.map(panel=>panels.includes(panel)?{...panel,...data.panelPoses.get(panel.id),revision:panel.revision+1}:panel);
    }else if(!target)throw Error('El elemento ya no existe.');
    else if(action==='edit-measure')items[index]=schema.editMeasure(target,data);
    else if(action==='edit-note')items[index]=sketch.editNote(target,data,schema.item);
    else if(action==='transform')Object.assign(target,schema.pose(data.pose),{revision:target.revision+1});
    else if(action==='navigate'){
     if(target.kind!=='browser'||target.revision!==data.expectedRevision)throw Error('El monitor cambió; vuelve a intentarlo.');
     if(index<0&&schema.objectCount(items,true)>=schema.MAX_ITEMS)throw Error('Borra algunos elementos antes de guardar otra dirección.');
     const next=schema.projectNavigation(target,data.url);
     if(index<0)items.push(next);else items[index]=next;
    }
    else if(action==='delete')items=items.filter(v=>v.id!==data.id&&v.boardId!==data.id&&!schema.sameBoardStroke(v,target));
    else if(action==='clear-board'){if(target.kind!=='board')throw Error('Selecciona una pizarra.');items=items.filter(v=>v.boardId!==data.id);}
    result={...result,token:'local',revision:this.revision+1,items};
    if(this.storage){
     const key=this.contextKey;
     await this.art.persist('smarttwin-workshop:'+key,items.filter(saveLocally));
     if(result.stationPrepared)try{this.storage.setItem('smarttwin-workshop-station:'+key,'1');}catch(_){ /* optional */ }
    }
    if(generation===this.generation){
     if(step)step.commit();
     else this.history.record(action,data,this.sessionItems,items);
     if(step?.selected||action==='edit-layers'){
      this.layerSelections.set(data.boardId||data.id,step?.selected||data.selected);
      this.note=null;
     }
    }
   }
   this.receive(result,generation,sentAt);
   if(history&&generation===this.generation&&this.note){
    this.note=this.items.find(s=>s.id===this.note.id)||null;
    if(this.note){this.noteText=this.note.label;this.paper=this.note.color;this.sketchPanel?.sync();}
   }
   if (roomId && boardChanged && generation === this.generation) {
    this.studio.roomMedia?.publish?.({revision:result.revision},'st.workshop.board.v1')?.catch(()=>{});
   }
   return result;
  });
  // Report the error to the caller. A rejected edit must not block the
  // next snapshot of the last successfully committed painting.
  this.queue=task.catch(()=>{});return task;
 }
 spawnPose() {
  const pose=this.studio.pose?.()||capturePresence(this.ctx,{wristOnly:true})||{position:[0,1.6,0],quaternion:[0,0,0,1]};
  const orientation=new THREE.Quaternion().fromArray(pose.quaternion);
  const forward=new THREE.Vector3(0,0,-1).applyQuaternion(orientation);
  forward.y=0;
  if(forward.lengthSq()<.0001)forward.set(0,0,-1);
  forward.normalize();
  return {position:new THREE.Vector3().fromArray(pose.position).addScaledVector(forward,2.5).toArray(),
   quaternion:new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),Math.atan2(-forward.x,-forward.z)).toArray()};
 }
 async create(kind,options={}){this.syncContext();const generation=this.generation,value={kind,color:this.color,...this.spawnPose(),...options};if(kind==='module'){value.module=options.module||'block';value.size=options.size||schema.MODULES[value.module];if(!options.position)value.position[1]=value.size[1]/2;}const result=await this.send('create',{item:value});if(generation===this.generation){this.selectedId=result.id;this.changed();}return result;}
 selected(){return this.items.find(v=>v.id===this.selectedId);}
 canvasLayers(board=this.selected()){return sketch.layers.stack(board);}
 activeLayer(board=this.selected()){
  if(!board?.canvasFormat)return null;
  const stack=sketch.layers.stack(board);
  return stack.find(s=>s.id===this.layerSelections.get(board.id))||stack.slice().reverse().find(l=>!l.locked&&l.visible&&l.opacity)||stack.at(-1);
 }
 chooseLayer(id){
  if(this.gesture)return;
  const board=this.selected();
  if(!this.activeLayer(board)||!sketch.layers.stack(board).some(layer=>layer.id===id))return;
  this.layerSelections.set(board.id,id);this.note=null;
  if(this.maskTool)this.setMode('draw');else this.changed();
 }
 editLayer(op,key,value,target){
  const layer=this.activeLayer();
  if(!layer||this.gesture)return Promise.reject(Error('Termina de pintar antes de editar las capas.'));
  return this.send('edit-layers',{id:this.selectedId,layer:target??layer.id,active:layer.id,expectedRevision:this.selected().revision,op,key,value});
 }
 setLayerMask(mode){
  const layer=this.activeLayer();
  if(!layer||this.gesture)return;
  if(!mode){this.setMode('draw');return;}
  if(!this.canClearBoard(this.selectedId))return;
  if(!layer.maskEnabled||layer.locked||!layer.visible||!layer.opacity){
   this.studio.message('Activa la máscara y comprueba que la capa esté visible y desbloqueada.');return;
  }
  this.setMode('erase');this.eraser.whole=false;
  this.maskTool={boardId:this.selectedId,layer:layer.id,mode};
  this.changed();
 }
 canMark(boardId){
  const board=this.items.find(item=>item.id===boardId);
  const active=this.activeLayer(board);
  if(!active)return true;
  try{sketch.layers.target(board,{layerId:active.id},true);return true;}
  catch(error){this.studio.message(error.message);return false;}
 }
 setMode(mode){
  if(!this.allowsMode(mode))return;
  this.sculptActive=false;
  this.maskTool=null;
  this.surfaceEraser=false;this.pickingColor=false;
  if(this.sketchPanel)this.sketchPanel.exploring=false;
  if((mode==='draw'||mode==='erase') && this.editable){
   const board=this.canDrawBoard(this.selectedId)&&this.view?.nodes.has(this.selectedId)?this.selected():
    this.items.find(item=>item.id===this.art.activeCanvas)||this.items.find(item=>item.kind==='board'&&this.canDrawBoard(item.id));
   if(board){this.selectedId=board.id;this.view?.nodes.get(board.id)?.deck?.act('board');}
   const bar=board && this.view?.nodes.get(board.id)?.bar;
   if(!board || bar && bar.mode!=='open')this.onRequestBoard?.();
  }
  if(['distance','dimensions','area'].includes(mode)&&this.editable)this.onRequestMeter?.();
  if(mode!=='select'&&this.studio.beforeImmersiveMenuOpen)this.studio.beforeImmersiveMenuOpen();this.cancel();this.mode=mode;this.points=[];
  this.view?.syncBenches?.();
  this.meter.path.reset();this.meter.hint='';this.meter.mouse=null;this.meter.last='';this.sketchPanel?.cursor.snap(null);
  if(mode==='select'||mode==='move'){this.xrTools.close();this.xrTools.detach();}
  if(this.meter.active&&!this.ctx.vrMode)this.ctx.desktopLook?.unlock?.();
  if(mode==='pen3d'&&this.shape==='note')this.shape='free';
  if(mode==='select'){this.paletteBoard=null;this.note=null;}
  if(['draw','erase','pen3d'].includes(mode)&&!this.ctx.vrMode)this.ctx.desktopLook?.unlock?.();
  if(this.view)this.view.preview([]);this.ctx.workshopToolActive=mode!=='select';const ray=this.ctx.raycontrol;if(ray){(ray.controllers||[]).forEach(d=>{if(ray.cancelSelect)ray.cancelSelect(d);if(ray.clearHover)ray.clearHover(d);});if(!ray.states[this.stateName])ray.addState(this.stateName,this.state,true);else ray.activateState(this.stateName);}this.changed();}
 controllerRay(controller){if(controller?.sketchRay)return controller.sketchRay;const origin=new THREE.Vector3(),direction=new THREE.Vector3(0,0,-1),source=controller&&controller.getObjectByName&&controller.getObjectByName('raycasterContext')||controller;if(!source||!source.matrixWorld)return null;source.updateWorldMatrix(true,false);origin.setFromMatrixPosition(source.matrixWorld);direction.transformDirection(source.matrixWorld);return{origin,direction,source};}
 hit(controller,boardOnly=false){
  if (boardOnly && (controller?.userData.xrDirectTouch || controller?.userData.panelPointer)) {
   const hit = controller.getTouchHit?.();
   const object = hit?.actualObject || hit?.object;
   return object?.userData.workshopBoard ? {...hit,object} : null;
  }
  const ray=this.controllerRay(controller);if(!ray||!this.view)return null;
  this.raycaster.set(ray.origin,ray.direction);
  if(boardOnly&&this.ctx.vrMode&&this.ctx.collisionWorld){
   // The collision world checks the occlusion. Raycast only the actual
   // writing surfaces here, not every mesh in the scene at headset rate.
   const planes=[];
   for(const entry of this.view.nodes.values()){
    if(entry.item.kind!=='board'||entry.bar.mode!=='open'||!entry.node.visible)continue;
    const surface=entry.planes.find(p=>p.userData.workshopBoard);
    if(surface?.visible){surface.updateWorldMatrix(true,false);planes.push(surface);}
   }
   const hit=this.raycaster.intersectObjects(planes,false)[0];
   return hit&&this.controlsState.isSelectable(hit,controller)?hit:null;
  }
  const roots=[this.view.group,this.studio.editor.root].filter(Boolean);roots.forEach(root=>root.updateWorldMatrix(true,true));const hits=this.raycaster.intersectObjects(roots,true);const hit=hits.find(h=>{if(h.distance>20)return false;let o=h.object;while(o){if(!o.visible)return false;o=o.parent;}const id=this.idAt(h.object),item=this.items.find(v=>v.id===id);if(item)return['module','board','browser'].includes(item.kind);for(o=h.object;o;o=o.parent)if(o.userData.editorRuntimeHelper||o.userData.editorHelper||o.userData.editorNonCollidable)return false;return true;})||null;
  if (!boardOnly || !hit) return hit;
  return hit.object.userData.workshopBoard && this.controlsState.isSelectable(hit,controller) ? hit : null;
 }
 idAt(object){for(let o=object;o;o=o.parent)if(o.userData.workshopId)return o.userData.workshopId;return null;}
 canDrawBoard(id) {return this.sketchEnabled && this.writableBoard(id);}
 writableBoard(id) {
  const board = this.items.find(item => item.id === id && item.kind === 'board');
  return Boolean(this.editable && board && board.allowDrawing !== false);
 }

 canClearBoard(id) {
  if (!this.canDrawBoard(id)) return false;
  const {room,client} = this.studio;
  return !room || room.hostId === client.user?.id || this.items.find(item=>item.id===id)?.ownerId === client.user?.id;
 }

 canUseBoardTool(item, action) {
  if(action?.startsWith('deck:'))return !!this.view?.nodes.get(item.id)?.deck;
  if(action==='tape'||action==='return-tape')return this.editable && this.meterEnabled && item.allowDrawing!==false;
  return action === 'clear' ? this.canClearBoard(item.id) : this.canDrawBoard(item.id);
 }

 clearBoard(id) {
  if (!this.canClearBoard(id)) return Promise.reject(Error('El autor de la pizarra o el creador de la sala puede limpiarla.'));
  if (this.gesture?.boardId === id) this.cancel();
  const layer=this.activeLayer(this.items.find(s=>s.id===id));
  if(layer&&this.items.find(s=>s.id===id).layers)return this.send('edit-layers',{id,layer:layer.id,expectedRevision:this.items.find(s=>s.id===id).revision,op:'clear'});
  return this.send('clear-board',{id});
 }

 async undoBoard(id,redo=false) {
  if(!this.gesture&&this.canDrawBoard(id))return this.send('ink-history',{boardId:id,redo});
 }

 eraseBoardAt(gesture) {
  if (gesture.erasing) return;
  const sample = this.point(gesture.controller,gesture.boardId);
  if (!sample) return;
  const room = this.studio.room, owner = this.studio.client.user?.id;
  const [hitX,y] = sample.point;
  let nearest = null;
  const layer=this.activeLayer(this.items.find(s=>s.id===gesture.boardId));
  for (const stroke of this.items) {
   if(stroke.mask||layer&&sketch.layers.channel(stroke)!==layer.id)continue;
   if (stroke.boardId !== gesture.boardId || room && room.hostId !== owner && stroke.ownerId !== owner) continue;
   if(stroke.shape==='note'){
    if(sketch.insideNote(stroke,sample.point))nearest=stroke;
    continue;
   }
   if(stroke.brush==='eraser'||nearest?.shape==='note')continue;
   for(const x of stroke.mirror?[hitX,-hitX]:[hitX]){
   const first = stroke.points[0];
   const radius=i=>sketch.widthAt(stroke,i)*.5*(stroke.spread?.[i]??sketch.footprint(stroke.brush,stroke.pressure?.[i]));
   let distance = Math.hypot(x-first[0],y-first[1])-radius(0);
   for (let i=1;i<stroke.points.length;i++) {
    const a=stroke.points[i-1],b=stroke.points[i],dx=b[0]-a[0],dy=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1)));
    distance=Math.min(distance,Math.hypot(x-a[0]-dx*t,y-a[1]-dy*t)-radius(i-1)*(1-t)-radius(i)*t);
   }
   if(distance<.002)nearest=stroke;
   }
  }
  if (!nearest) return;
  gesture.erasing = this.send('delete',{id:nearest.id}).catch(error => {
   if (this.gesture === gesture && error.status !== 404) this.studio.message(error.message);
  }).finally(() => { gesture.erasing = null; });
 }
 pointerStroke(controller,hit,event,space) {
  const pointer={userData:{panelPointer:true},device:event?.pointerType||'mouse',getTouchHit:()=>hit};
  BrushDynamics.pointer(pointer,event);
  if(space)pointer.sketchRay=hit.clone();
  this.press(pointer);
  return {
   move:(next,e)=>{
    const g=this.gesture;
    if(!g||g.controller!==pointer||g.finishing)return;
    const before=pointer.sampleTime,load=pointer.pressure;
    BrushDynamics.pointer(pointer,e);
    const time=pointer.sampleTime,force=pointer.pressure;
    if(space){
     const ray=pointer.sketchRay;
     if(g.sculpt&&g.item.sculpt.tool!=='grab'){
      const travel=ray.origin.distanceTo(next.origin)+ray.origin.distanceTo(g.contact.world)*ray.direction.distanceTo(next.direction);
      const steps=Math.min(16,Math.ceil(travel/(g.item.width*.2)));
      for(let i=1;i<steps;i++){
       const t=1/(steps-i+1);
       ray.origin.lerp(next.origin,t);ray.direction.lerp(next.direction,t).normalize();
       sampleSculpt(this,g);
      }
     }else if(g.surface && g.contact){
      // Recast intermediate rays, never interpolate a line through the relief.
      const reach=ray.origin.distanceTo(g.contact.world);
      const travel=ray.origin.distanceTo(next.origin)+reach*ray.direction.distanceTo(next.direction);
      const steps=Math.min(24,Math.ceil(travel/Math.min(.026,Math.max(.003,(g.nextWidth??g.width)*.32))));
      for(let i=1;i<steps;i++){
       const t=1/(steps-i+1);
       if(before!=null&&time!=null)pointer.sampleTime=before+(time-before)*i/steps;
       if(load!=null&&force!=null)pointer.pressure=load+(force-load)*i/steps;
       ray.origin.lerp(next.origin,t);
       ray.direction.lerp(next.direction,t).normalize();
       this.trackInk(g);
      }
     }
     pointer.sampleTime=time;pointer.pressure=force;
     ray.copy(next);
    }
    else hit=next?.object.userData.workshopBoard && (!controller || this.controlsState.isSelectable(next,controller))?next:null;
    this.trackInk(g);
   },
   end:cancelled=>cancelled?this.cancel(pointer):this.release(pointer)
  };
 }

 // Keyboard edits apply to the next samples, including after a network
 // packet boundary. Shapes in progress have a single editable outline.
 get tipWidth(){
  if(this.sculpting)return this.sculpt.width;
  const {width,angle}=this.erasing?this.eraser:{width:this.width,angle:this.brushTilt};
  return sketch.leanedWidth(width,this.ctx.vrMode?0:angle,this.erasing?'eraser':this.brush);
 }
 adjustTip(key){
  if(key===5)key=0;
  if(this.sculpting){
   if(!key){this.sculpt.width=.1;this.sculpt.strength=.35;this.changed();}
   else if(key<3)this.adjustSculpt('width',key===1?-.005:.005);
   else this.adjustSculpt('strength',key===3?-.05:.05);
   return;
  }
  if(this.erasing){
   const e=this.eraser;
   Object.assign(e,sketch.adjustedTip('eraser',e.width,e.angle,key));
   if(this.gesture?.brush==='eraser')this.gesture.nextWidth=this.tipWidth;
   return;
  }
  const tip=sketch.adjustedTip(this.brush,this.width,this.brushTilt,key);
  this.width=tip.width;this.brushTilt=tip.angle;
  if(key===0&&this.activePaint)this.width=sketch.pigments.media[this.pigment.kind].mm/1000;
  const g=this.gesture;
  if(!g||g.erase||g.id||g.shape==='note'||g.brush!==this.brush)return;
  if(g.shape!=='free'){
   g.width=this.tipWidth;g.dirty=true;return;
  }
  g.nextWidth=this.tipWidth;
  if(g.dynamics){
   if(key===0){g.dynamics.fan=undefined;g.dynamics.manual=undefined;}
   else if(key<=2&&g.spread)g.dynamics.fan=1;
  }
 }
 get mixedColor(){
  const {a,b,ratio}=this.paletteMix;
  return sketch.pigments.mix(a,b,ratio);
 }
 gradePencil(name){
  const grade=sketch.pigments.grades[name];
  if(!grade||this.activePaint?.kind!=='graphite')return;
  this.width=grade.mm/1000;this.color='#302f32';
  this.pigment.load=grade.load;this.pigment.drag=grade.drag;
  this.changed();
 }
 setMedium(kind,preset){
  if(!kind){
   if(this.brush==='spray')return this.setBrush('marker');
   this.pigment=null;this.changed();return;
  }
  const def=sketch.pigments.media[kind];
  if(!Object.hasOwn(sketch.pigments.media,kind)&&kind!=='spray')return;
  this.shape='free';this.line='solid';this.blend='normal';this.note=null;
  this.surfaceEraser=false;this.pickingColor=false;
  this.tipMode=kind==='knife'||kind==='sponge'?'uniform':this.preferredTip;
  this.brush=def?.brush||'spray';this.brushTilt=0;
  this.width=(def?.mm||sketch.tips.spray)/1000;this.opacity=1;
  this.pigment=def?sketch.pigments.recipe(kind):null;
  const technique=def&&sketch.pigments.presets[kind]?.[preset]?.[1];
  if(technique){
   const {mm,...settings}=technique;
   this.width=mm/1000;
   Object.assign(this.pigment,settings);
  }
  if(this.mode!=='draw')this.setMode('draw');
  this.changed();
 }
 setTip(mode){
  if(!['natural','uniform','fine'].includes(mode))return;
  this.preferredTip=this.tipMode=mode;
  this.changed();
 }
 setBrush(brush){
  if(!Object.hasOwn(sketch.brushes,brush))return;
  this.sculptActive=false;
  if(this.blend==='sfumato')this.blend='normal';
  this.surfaceEraser=false;this.pickingColor=false;
  this.brush=brush;this.brushTilt=0;this.tipMode=this.preferredTip;
  const medium={brush:'bristle',oil:'oil',pencil:'graphite'}[brush];
  this.pigment=medium?sketch.pigments.recipe(medium):null;
  this.width=sketch.tips[brush]/1000;
  if(this.shape==='note')this.shape='free';
  this.note=null;
  if(this.mode!=='pen3d'&&this.mode!=='draw')this.setMode('draw');
  this.changed();
 }
 setShape(shape){
  if(!Object.hasOwn(sketch.shapes,shape))return;
  this.shape=shape;this.note=null;
  if(this.mode==='erase'||shape==='note'&&this.mode!=='draw')this.setMode('draw');
  this.changed();
 }
 settingLabel(key){
  return {brush:sketch.brushes[this.brush],width:Math.round(this.width*1000)+' mm',line:sketch.lines[this.line],
   shape:sketch.shapes[this.shape],color:'Color',opacity:Math.round(this.opacity*100)+' %',note:'Editar nota',close:'Listo'}[key];
 }
 sketchSetting(key,item) {
  const cycle=(values,current)=>values[(values.indexOf(current)+1)%values.length];
  if(key==='close')this.paletteBoard=null;
  if(key==='brush')this.setBrush(cycle(Object.keys(sketch.brushes),this.brush));
  if(key==='shape')this.setShape(cycle(Object.keys(sketch.shapes).filter(id=>this.mode!=='pen3d'||id!=='note'),this.shape));
  if(key==='width')this.width=cycle(this.brush==='spray'?[.01,.03,.06,.11,.16,.20,.24]:[.001,.002,.004,.008,.012,.02,.03,.04],this.width);
  if(key==='opacity')this.opacity=cycle([.25,.5,.75,1],this.opacity);
  if(key==='line')this.line=cycle(Object.keys(sketch.lines),this.line);
  if(key==='color'){
   if(this.shape==='note')this.paper=cycle(sketch.papers,this.paper);
   else this.color=cycle(sketch.colors,this.color);
  }
  if(key==='note'){
   if(this.shape!=='note')this.setShape('note');
   if(this.ctx.vrMode){
    this.monitorAddress ||= new WorkshopMonitorAddress(this);
    this.monitorAddress.open(item,this.view.nodes.get(item.id)?.frame,true);
   }else this.sketchPanel?.open();
  }
  this.changed();
 }
 editNote(note,point=note.points[0],label=this.noteText,color=this.paper){
  if(!this.canDrawBoard(note.boardId))return Promise.reject(Error('Esta pizarra es de consulta.'));
  return this.send('edit-note',{id:note.id,point,label,color,expectedRevision:note.revision}).then(()=>{
   if(this.note?.id===note.id)this.note=this.items.find(i=>i.id===note.id);
   this.changed();
  });
 }
 startNote(controller,sample) {
  const {boardId,point}=sample;
  const layer=this.activeLayer();
  const note=this.items.slice().reverse().find(i=>i.boardId===boardId&&i.shape==='note'&&
    (!layer||sketch.layers.channel(i)===layer.id)&&sketch.insideNote(i,point));
  const owner=this.studio.client.user?.id;
  if(note && this.studio.room && note.ownerId!==owner && this.studio.room.hostId!==owner){
   this.studio.message('Solo el autor o el anfitrión puede mover esta nota.');return;
  }
  if(note){this.noteText=note.label;this.paper=note.color;}
  this.note=note||null;
  this.gesture={controller,boardId,layerId:layer?.id,shape:'note',color:this.paper,label:this.noteText.trim()||'Nota',width:.008,
   points:[note?.points[0]||sketch.notePoint(point)],generation:this.generation,note,
   offset:note?note.points[0].map((v,i)=>v-point[i]):[0,0,0],dirty:true};
  this.sketchPanel?.sync();
 }
 async finishNote(g) {
  if(g.note){
   if(sketch.distance(g.note.points[0],g.points[0])>.001)await this.editNote(g.note,g.points[0],g.label,g.color);
   else if(!this.ctx.vrMode)this.sketchPanel?.open();
   return;
  }
  const result=await this.send('create',{item:{kind:'stroke',boardId:g.boardId,layerId:g.layerId,shape:'note',color:g.color,label:g.label,points:g.points}});
  if(g.generation!==this.generation)return;
  this.note=this.items.find(i=>i.id===result.id);
  this.sketchPanel?.sync();
 }
 redoInk(){return this.undoInk(true);}
 async undoInk(redo=false) {
  if(this.gesture)return;
  if(this.sketchPanel?.wall&&this.roomId){
   this.endWall();
   if(this.wallTarget)return this.send('ink-history',{surface:true,surfaceId:this.wallTarget,redo});
   return;
  }
  if(this.mode!=='pen3d')return this.undoBoard(this.selectedId,redo);
  const surfaceId=this.surfacePainting&&(/^ink-[a-z0-9]{1,8}$/.test(this.art.target)?this.art.target:
   this.items.slice().reverse().find(s=>s.surface&&s.ownerId===(this.studio.client.user?.id||'local'))?.surface);
  if(this.surfacePainting&&!surfaceId)return;
  return this.send('ink-history',{surface:this.surfacePainting,surfaceId:surfaceId||undefined,redo});
 }
 surfaceHit(controller,refresh=false){
  if(controller?.userData?.xrDirectTouch&&controller.getTouchHit)return controller.getTouchHit();
  if(this.ctx.vrMode&&this.xrTools.controller===controller){
   const touch=this.xrTools.surfaceContact();
   if(touch||this.xrTools.contactOnly)return touch;
  }
  return this.view.ink.pick(this.controllerRay(controller),refresh);
 }
 point(controller, boardId) {
  if (this.mode === 'pen3d') {
   const tip=this.ctx.vrMode&&this.xrTools.tip(controller);
   if(tip)return tip.toArray();
   const ray = this.controllerRay(controller);
   if(!ray)return null;
   const forward=this.ctx.camera.getWorldDirection(new THREE.Vector3());
   const range=this.ctx.vrMode ? .17 :this.depth/Math.max(.15,ray.direction.dot(forward));
   return ray.origin.clone().addScaledVector(ray.direction,range).toArray();
  }
  const contact=this.ctx.vrMode && this.xrTools.tip(controller) && this.xrTools.boardContact();
  if(this.ctx.vrMode&&this.xrTools.contactOnly&&!contact)return null;
  const hit = contact||this.hit(controller, true);
  const id = hit && this.idAt(hit.object);
  if (!id || boardId && id !== boardId || !this.canDrawBoard(id)) return null;
  const entry = this.view.nodes.get(id);
  return {point: entry.frame.worldToLocal(hit.point.clone()).setZ(0).toArray(), boardId: id,load:hit.load,incidence:hit.incidence,world:hit.point};
 }
 press(controller){
  if(!this.ctx.vrMode&&this.sketchPanel?.exploring)return;
  if(!this.editable||this.inputBlocked||this.panelGesture||this.xrTools.menu?.visible||this.monitorAddress?.mesh)return;
  if(this.meter.path.drag)return;
  if(this.ctx.vrMode&&!controller?.userData.xrDirectTouch&&!this.gesture){
   if(this.xrTools.kind&&!this.xrTools.accepts(controller))return;
   if(this.xrTools.waitForLift&&controller.userData?.xrHandContact?.pinching)return;
   if(this.xrTools.pinchToken?.controller===controller)return;
   if(this.xrTools.pickup(controller))return;
   if(this.xrTools.kind){
    if(controller?.userData.gripObject&&(!controller.userData.gripObject.visible||!this.xrTools.available(controller)))return;
    this.xrTools.bind(controller);
    if(controller?.userData.gripObject&&!this.xrTools.place())return;
    // In contact mode the physical separation ends the gesture, even if
    // selectstart arrived before the next tracked frame or the trigger stays down.
    if(this.xrTools.contactOnly)return this.xrTools.direct();
   }
  }
  if(this.mode==='select'){const hit=this.hit(controller);if(hit){this.selectedId=this.idAt(hit.object);this.changed();}return;}if(this.gesture)return;
  if(this.meter.active)return this.meter.press(controller);
  if(this.mode==='erase'&&this.eraser.whole){
   const sample=this.point(controller);
   if(sample&&this.canMark(sample.boardId)){this.selectedId=sample.boardId;this.gesture={controller,boardId:sample.boardId,erase:true};this.eraseBoardAt(this.gesture);}
   return;
  }
  if(this.mode==='move'){const hit=this.hit(controller),id=hit&&this.idAt(hit.object),item=this.items.find(v=>v.id===id);if(!item)return;if(this.projectSurfaces.has(id)){this.studio.message('Mueve este panel desde el editor del escenario.');return;}const gesture=this.gesture={controller,id,item,generation:this.generation,roomId:this.roomId,waiting:true};this.selectedId=id;const r=this.controllerRay(controller);this.view.nodes.get(id).node.updateWorldMatrix(true,false);gesture.offset=new THREE.Matrix4().getInverse(r.source.matrixWorld).multiply(this.view.nodes.get(id).node.matrixWorld);this.send('lock',{id}).then(result=>{gesture.token=result.token;gesture.leaseId=result.leaseId;if(this.gesture!==gesture){this.releaseLock(gesture);return;}gesture.token=result.token;gesture.waiting=false;gesture.renew=performance.now();}).catch(e=>{if(this.gesture===gesture)this.gesture=null;this.studio.message(e.message);});return;}
  if(this.surfacePainting){
   const hit=this.surfaceHit(controller,true);
   if(!hit)return;
   if(this.sculpting){this.art.target=hit.id;return startSculpt(this,controller,hit);}
   if(this.pickingColor&&!this.erasing){
    this.pickingColor=false;
    let color;
    try{color=this.view.ink.sample(hit);}catch(_){color=null;}
    if(color)this.color=color;
    this.studio.message(color?'Tono original · '+color.toUpperCase():'No se pudo tomar el tono de esta superficie.');
    this.changed();return;
   }
   this.art.target=hit.id;
   if(this.erasing&&this.eraser.whole){
    this.gesture={controller,erase:true,surface:hit.id,paintLayer:this.paintLayer};
    this.view.ink.eraseWhole(this.gesture,hit);
    return;
   }
   this.gesture={controller,points:[hit.local],faces:[hit.face],surface:hit.id,contact:hit,
    strokeGroup:crypto.randomUUID(),color:this.color,...this.inkStyle,
    dirty:true,lastCommit:performance.now(),generation:this.generation};
   BrushDynamics.begin(this.gesture,hit,this.ctx.vrMode?this.xrTools:null);
   return;
  }
  const sample=this.point(controller);if(!sample)return;
  const boardId = sample.boardId;
  if (boardId) {this.selectedId=boardId;if(this.selected()?.canvasFormat)this.art.target=boardId;}
  if(this.pickingColor&&boardId&&!this.erasing){
   const entry=this.view.nodes.get(boardId),c=entry.node.userData.boardCanvas;
   const [x,y]=sample.point,[width,height]=entry.item.size||[2.4,1.4];
   const rgb=c.getContext('2d').getImageData(THREE.Math.clamp((x/width+.5)*c.width,0,c.width-1),
     THREE.Math.clamp((.5-y/height)*c.height,0,c.height-1),1,1).data;
   this.color='#'+[...rgb.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join('');
   this.pickingColor=false;this.changed();return;
  }
  if(boardId&&!this.canMark(boardId))return;
  if(this.maskTool&&this.maskTool.boardId!==boardId){this.setMode('draw');return;}
  if(!this.erasing&&this.shape==='note'&&boardId){this.startNote(controller,sample);return;}
  const anchor=boardId?sample.point:sample;
  const layer=boardId?this.activeLayer():null;
  // Store operations against the original matte. The artist's controls
  // always describe what will happen to the visible result.
  const mask=this.maskTool?.mode;
  const q=this.ctx.camera.getWorldQuaternion(new THREE.Quaternion());
  this.gesture={controller,points:[anchor],anchor,boardId,strokeGroup:crypto.randomUUID(),
   right:boardId?undefined:new THREE.Vector3(1,0,0).applyQuaternion(q).toArray(),
   up:boardId?undefined:new THREE.Vector3(0,1,0).applyQuaternion(q).toArray(),
   ...this.inkStyle,dirty:true,mirror:!!boardId&&(this.ctx.vrMode?this.xrTools.mirror:this.mirror),
   layerId:layer?.id,mask:mask&&layer?.inverted?(mask==='hide'?'reveal':'hide'):mask,
   paint:boardId&&this.activePaint?{...this.activePaint,time:this.roomId&&this.serverClock?Math.round(this.serverClock.time+performance.now()-this.serverClock.at):Date.now()}:undefined,
   pressure:!this.erasing&&controller.pressure!==undefined&&this.shape==='free'?[controller.pressure||.5]:undefined,
   color:this.color,lastCommit:performance.now(),generation:this.generation};
  BrushDynamics.begin(this.gesture,sample,this.ctx.vrMode?this.xrTools:null);
 }
 releaseLock(gesture){if(gesture.id&&gesture.roomId&&gesture.token)this.studio.client.request('POST','/rooms/'+encodeURIComponent(gesture.roomId)+'/workshop',{action:'release',id:gesture.id,token:gesture.token}).catch(()=>{});}
 endPanelGesture(controller,cancelled=false){
  const grip=this.panelGesture;
  if(!grip||controller&&grip.gesture&&grip.gesture.input!==controller)return false;
  if(grip.gesture)grip.end(grip.gesture.input,cancelled);
  this.panelGesture=null;
  return true;
 }
 async release(controller){
  if(this.meter.path.drag?.controller===controller&&controller){
   if(this.inputBlocked||!this.editable)return this.meter.path.cancel(controller);
   return this.meter.path.release(controller);
  }
  if(this.endPanelGesture(controller))return;
  const g=this.gesture;
  if(!g||controller&&g.controller!==controller||g.finishing)return;
  g.finishing=true;
  if(g.sculpt)return finishSculpt(this,g);
  if(g.id){
   try{
    if(g.sending)await g.sending;
    if(g.generation!==this.generation||this.gesture!==g)return;
    if(g.token&&!g.waiting){
     const node=this.view.nodes.get(g.id).node,position=this.offsetStationPanel(g.item,node.position.clone(),-1);
     await this.send('transform',{id:g.id,token:g.token,expectedRevision:g.item.revision,pose:{position:position.toArray(),quaternion:node.quaternion.toArray()}});
    }
   }catch(e){this.studio.message(e.message);}
   finally{this.releaseLock(g);if(this.gesture===g)this.gesture=null;if(this.view)this.view.sync(this.items,true);}
   return;
  }
  if(!g.erase){
   if(g.points.length)this.sampleStroke(g);
   if(g.shape==='note')this.finishNote(g).catch(error=>this.studio.message(error.message));
   else this.flushStroke(g);
  }
  this.gesture=null;this.view.previewInk(null);this.view.preview([]);
 }

 sampleStroke(g) {
  if(g.surface){
   const hit=this.surfaceHit(g.controller);
   if(!hit || hit.id!==g.surface){g.contact=null;return false;}
   const last=g.contact;
   let travel=0;
   if(last){
    const delta=hit.world.clone().sub(last.world);
    travel=delta.length();
    const width=g.nextWidth??g.width;
    const step=g.spread?Math.min(.016,width*(g.spread.at(-1)||1)*.115):Math.min(.0015,width*.13);
    if(travel<step){g.dynamics?.stationary(g,hit);return true;}
    // Break at a silhouette, sudden depth change or a disconnected face.
    if(delta.length()>.12 || Math.abs(delta.dot(last.normal))>Math.max(.005,delta.length()*.72) ||
       last.normal.dot(hit.normal)<.1)this.flushStroke(g);
   }
   if(g.points.length)this.splitInk(g);
   BrushDynamics.sampleWidth(g,travel);
   g.dynamics?.add(g,hit,g.points.length?travel:0,this.ctx.vrMode?this.xrTools:null);
   g.contact=hit;g.points.push(hit.local);g.faces.push(hit.face);g.dirty=true;
   return true;
  }
  const sample=this.point(g.controller,g.boardId);
  if(!sample)return false;
  const point=g.boardId?sample.point:sample, points=g.points, last=points[points.length-1];
  const min=g.finishing ? .00015 :Math.min(this.ctx.vrMode ? .0012 :.00045,Math.max(.00015,(g.nextWidth??g.width)*.35));
  const travel=last?sketch.distance(last,point):0;
  if(last && travel<(g.spread?Math.max(min,(g.nextWidth??g.width)*(g.spread.at(-1)||1)*.055):min) && g.shape!=='note'){
   g.dynamics?.stationary(g,sample);
   return true;
  }
  if(g.shape==='note'){
   const next=sketch.notePoint(point.map((v,i)=>v+g.offset[i]));
   if(sketch.distance(next,last)>.0001){g.points=[next];g.dirty=true;}
  } else if(g.shape!=='free') {
   g.points=sketch.outline(g.shape,g.anchor,point,g.right,g.up);
   g.dirty=true;
  } else {
   if(last)this.splitInk(g);
   BrushDynamics.sampleWidth(g,travel);
   g.dynamics?.add(g,sample,travel,this.ctx.vrMode?this.xrTools:null);
   g.points.push(point);
   if(g.pressure&&!g.dynamics)g.pressure.push(g.controller.pressure);
   g.dirty=true;
  }
  return true;
 }
 splitInk(g){
  // Wait for the next real sample before splitting. Stopping on a boundary
  // must still leave room for a tapered end or a stationary spray.
  // A local pigment stroke already has a live preview. Save at the packet
  // limit or lift, avoiding repeated full replays while painting slowly.
  const timed=!g.paint||this.roomId||!this.view.nodes.get(g.boardId)?.item.canvasFormat;
  if(g.points.length>=128||timed&&g.points.length>2&&performance.now()-g.lastCommit>(this.roomId?145:400))this.flushStroke(g,true);
 }
 trackInk(g){
  if(g.sculpt)return sampleSculpt(this,g);
  if(g.erase){
   if(g.surface)this.view.ink.eraseWhole(g,this.surfaceHit(g.controller));
   else this.eraseBoardAt(g);
   return;
  }
  if(!this.sampleStroke(g)){
   if((g.boardId||g.surface) && g.points.length && g.shape==='free'){
    this.flushStroke(g);this.view.previewInk(null);
   }
   return;
  }
 }
 // Native museum walls use the same anchored surface packets as Sketch
 // in shared rooms. Keep the original local bitmap out of the room.
 wallContact(intersection,rgb,width,opacity){
  if(!this.roomId||!this.editable||!this.sketchEnabled||this.roomId!==this.studio.room?.id||this.gesture)return;
  const hit=this.view.ink.contact(intersection);
  if(!hit){this.endWall();return;}
  const color='#'+[rgb.r,rgb.g,rgb.b].map(n=>Math.round(Math.max(0,Math.min(n,255))).toString(16).padStart(2,'0')).join('');
  const g=this.wallStroke;
  if(g&&(g.surface!==hit.id||color!==g.color||g.last.distanceTo(hit.world)>.18))this.endWall();
  if(!this.wallStroke){
   this.wallTarget=this.art.target=hit.id;
   this.wallStroke={surface:hit.id,brush:'spray',line:'solid',shape:'free',strokeGroup:crypto.randomUUID(),
    color,width:Math.max(.005,Math.min(.24,width)),opacity:Math.max(.1,Math.min(1,opacity)),paintLayer:1,
    points:[],faces:[],lastCommit:performance.now(),generation:this.generation};
  }
  const stroke=this.wallStroke;
  if(stroke.failed||stroke.last?.distanceTo(hit.world)<Math.min(.01,stroke.width*.09))return;
  if(stroke.points.length)this.splitInk(stroke);
  stroke.points.push(hit.local);stroke.faces.push(hit.face);stroke.last=hit.world.clone();
  this.view.previewInk(stroke);
 }
 endWall(){
  const stroke=this.wallStroke;
  if(!stroke)return;
  this.wallStroke=null;
  if(this.roomId&&this.roomId===this.studio.room?.id&&this.editable&&stroke.generation===this.generation&&!stroke.failed)
   this.flushStroke(stroke);
  this.view.previewInk(null);
 }
 flushStroke(g,keepEndpoint=false) {
  g.dynamics?.finish(g,keepEndpoint);
  const {points,boardId,strokeGroup,color,width,widths,seeded,brush,shape,line,opacity,pressure,spread,phase}=g;
  if(widths)g.widths=keepEndpoint?[widths.at(-1)]:[];
  if(spread)g.spread=keepEndpoint?[spread.at(-1)]:[];
  g.points=keepEndpoint?[points[points.length-1]]:[];
  if(pressure)g.pressure=keepEndpoint?[spread?0:pressure[pressure.length-1]]:[];
  g.seeded=keepEndpoint;
  g.lastCommit=performance.now();
  const faces=g.faces;
  if(g.surface)g.faces=keepEndpoint?[faces[faces.length-1]]:[];
  if(!points.length||points.length===1&&(!boardId&&!g.surface||seeded))return;
  const item={kind:'stroke',color,width,points,boardId,strokeGroup,brush,shape,line,opacity,pressure,phase,position:[0,0,0],quaternion:[0,0,0,1]};
  if(brush==='eraser')item.hardness=g.hardness;
  if(g.finish){
   item.finish=g.finish;item.detail=g.detail;
   if(g.coating)item.coating=g.coating;
   if(g.roughness!=null)item.roughness=g.roughness;
   if(g.metalness!=null)item.metalness=g.metalness;
  }
  if(g.mirror)item.mirror=true;
  if(g.layerId)item.layerId=g.layerId;
  if(g.mask)item.mask=g.mask;
  if(g.paint){
   item.paint=g.paint;
   if(g.paintOffset>0)item.paintOffset=g.paintOffset;
   g.paintOffset=keepEndpoint?(g.paintOffset||0)+points.reduce((sum,v,i)=>i?sum+sketch.distance(v,points[i-1]):0,0):0;
  }
  if(g.blend)item.blend=g.blend;
  if(spread)item.spread=spread;
  if(widths)item.widths=widths;
  if(g.surface){item.surface=g.surface;item.faces=faces;item.paintLayer=g.paintLayer;}
  if(line!=='solid')for(let i=1;i<points.length;i++)g.phase=(g.phase||0)+sketch.distance(points[i-1],points[i]);
  this.send('create',{item,continuation:Boolean(g.partSaved)}).catch(error=>{
   if(g.failed||g.generation!==this.generation)return;
   g.failed=true;
   this.studio.message(error.message);
   if(this.gesture===g)this.cancel();
  });
  g.partSaved=true;
 }
 cancel(controller){this.meter.path.cancel(controller);this.endPanelGesture(controller,true);const g=this.gesture;if(!g||controller&&g.controller!==controller)return;this.gesture=null;if(g.sculpt)cancelSculpt(this,g);if(g.id)this.releaseLock(g);if(this.view){this.view.previewInk(null);this.view.preview([]);this.view.cursor(null);this.view.sync(this.items,true);}}
 async finishMeasure(){
  if(!this.meter.active||this.measurePending)return;
  const area=this.mode==='area',dimension=this.mode==='dimensions';
  if(this.points.length<(area?3:dimension?4:2)){
   this.studio.message('Marca más puntos para completar la medición.');return;
  }
  const request=this.measurePending={},source=this.points,generation=this.generation;
  try{
   const unit=this.meter.unit;
   await this.create('measure',{points:source.slice(),area,dimension,unit,position:[0,0,0],quaternion:[0,0,0,1]});
   if(generation===this.generation&&this.points===source){
    this.points=[];this.view.preview([]);this.meter.hint='';
    this.studio.message(this.meter.summary);
   }
  }catch(e){
   if(dimension&&this.points===source)this.points=[];
   this.studio.message(e.message);
  }finally{if(this.measurePending===request)this.measurePending=null;}
  this.changed();
 }

 async transformSelected(pose){if(this.gesture)throw Error('Suelta el objeto antes de utilizar los controles de posición.');const item=this.selected();if(!item)throw Error('Selecciona un elemento.');const generation=this.generation,roomId=this.roomId,result=await this.send('lock',{id:item.id});try{if(generation===this.generation)await this.send('transform',{id:item.id,token:result.token,expectedRevision:item.revision,pose});}finally{this.releaseLock({id:item.id,token:result.token,roomId,generation});}}
 async nudge(axis,amount){const item=this.selected();if(!item)throw Error('Selecciona un elemento.');const p=item.position.slice(),q=new THREE.Quaternion().fromArray(item.quaternion);if(axis==='yaw')q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),amount));else p[axis]+=amount;return this.transformSelected({position:p,quaternion:q.toArray()});}
 undo(){if(this.meter.active)return this.meter.undo();if(this.mode==='pen3d')return this.undoInk();if(['draw','erase'].includes(this.mode)&&this.selected()?.kind==='board')return this.undoBoard(this.selectedId);const id=this.studio.client.user&&this.studio.client.user.id||'local',item=this.items.slice().reverse().find(v=>v.ownerId===id&& (this.sketchEnabled||v.kind!=='board')&&!this.projectSurfaces.has(v.id)&&(!v.boardId||this.canDrawBoard(v.boardId)));return item?this.send('delete',{id:item.id}):Promise.resolve();}
 openBrowser(item,hit) {
  if (!item || item.kind !== 'browser') return;
  this.view?.nodes.get(item.id)?.bar?.setMode('open');
  if (this.mode !== 'select') this.setMode('select');
  const video = this.view.videos.get(item.id);
  if (item.type === 'video' && (this.ctx.vrMode || video || !this.onOpenBrowser)) {
   return this.view.activateVideo(item).catch(error => this.studio.message(error.message));
  }
  if (item.type==='presentation' && item.showShare && item.id===schema.surfaces.lobbyScreenId) {
   if(this.view.slideDeck)return this.view.slideDeck.stopSlides();
   const viewOnly=this.ctx.vrMode || !this.dom?.defaultView?.navigator?.mediaDevices?.getDisplayMedia;
   if(viewOnly && !this.studio.roomPresentation?.element && !this.localPresentation?.targetPanelId){
    if(!this.studio.room && this.onRequestRoom)return this.onRequestRoom();
    if(!this.ctx.vrMode && this.studio.open)return this.studio.open('rooms');
    return this.studio.message('Puedes ver la pantalla que se comparta desde un PC de la sala.');
   }
   if(!this.studio.room){
    this.localPresentation ||= new LocalPresentation(this);
    if(this.localPresentation.targetPanelId)return this.localPresentation.stop();
    return this.localPresentation.start(item.id);
   }
   const screen=this.studio.roomMedia?.screen;
   if(screen && !screen.state().presenterId){
    if(!screen.canShare() || this.ctx.vrMode)return this.studio.message('Puedes ver aquí la pantalla que se comparta desde un PC.');
    if(this.studio.roomMedia.status!=='connected')return this.studio.open('rooms');
    this.studio.editor.hooks.unlock();
    return screen.toggle(item.id).catch(error=>this.studio.message(error.message));
   }
  }
  if (item.type === 'presentation' || this.view.nodes.get(item.id)?.node.userData.browserPresentationActive) {
   if (this.studio.roomPresentation?.element) {
    if (!this.ctx.vrMode) return this.studio.roomPresentation.openExpanded();
    return;
   }
   this.studio.message('Comparte una pantalla desde Sala grupal para verla en el monitor.');
   return;
  }
  if (item.type === 'home') return;
  if (this.ctx.vrMode) {
   this.studio.message('En el PC elige este monitor en Sala grupal y comparte la pestaña.');
   return;
  }
  return this.onOpenBrowser?.(item,hit);
 }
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
 syncInputStates(ray) {
  if (!ray || this.inputBlocked) return;
  if (!ray.states[this.stateName]) ray.addState(this.stateName,this.state,true);
  else if (ray.currentStates && !ray.currentStates.includes(this.state)) ray.activateState(this.stateName);
  if (!ray.states[this.controlsName]) ray.addState(this.controlsName,this.controlsState,true);
  else if (ray.currentStates && !ray.currentStates.includes(this.controlsState)) ray.activateState(this.controlsName);
 }
 syncControlTargets() {
  if (!this.view) return;
  const targets=Array.from(this.view.nodes.values()).filter(e=>['board','browser'].includes(e.item.kind)).map(e=>e.node);
  if (this.monitorAddress?.mesh) targets.push(this.monitorAddress.mesh);
  this.controlsState.colliderMesh=this.xrTools?.menu?.visible?[this.xrTools.menu]:targets;
 }

 tick(){if(this.disposed)return;this.syncContext();this.ctx.editorGraffitiArea?.setShared?.(!!this.roomId);this.syncTools();this.sketchPanel?.tick();this.meter.sync();if(this.blocked){this.wallStroke=null;this.xrTools.tick();return;}this.syncProjectSurfaces();this.syncFacility();const now=performance.now();if(this.wasVR&&!this.ctx.vrMode)this.setMode('select');if(!this.editable&&this.mode!=='select')this.setMode('select');if(this.roomId&&!this.polling&&now-this.lastPoll>(this.liveWait&&!this.moving.size?45:this.boardUpdatePending?65:this.moving.size||now<this.activeRoomUntil?180:550)){this.lastPoll=now;this.boardUpdatePending=false;this.poll();}if(this.view){this.view.tick();if(this.ctx.vrMode||this.wasVR)this.updateResizeMarks();}this.wasVR=!!this.ctx.vrMode;const ray=this.ctx.raycontrol;this.syncInputStates(ray);this.syncControlTargets();
  const session=this.ctx.renderer&&this.ctx.renderer.xr&&this.ctx.renderer.xr.getSession&&this.ctx.renderer.xr.getSession();if(this.inputBlocked||session&&session.visibilityState&&session.visibilityState!=='visible'){this.cancel();this.xrTools.detach();this.xrTools.close();if(this.xrTools.launcher.mesh)this.xrTools.launcher.mesh.visible=false;if(this.view)this.view.cursor(null);return;}
  if(this.ctx.vrMode)this.xrTools.tick();
  if(this.panelGesture){if(this.panelGesture.gesture)this.panelGesture.update(this.panelGesture.gesture.input,this.ctx.camera);else this.panelGesture=null;}if(now-(this.lastCursorTime||0)>(this.meter.active?55:33)){this.lastCursorTime=now;this.updateCursor();}const g=this.gesture;if(!g||g.finishing)return;const data=ray&&(ray.controllers||[]).find(v=>v.controller===g.controller);if(data&&(data.enabled===false||g.controller.visible===false||data.inputSource&&data.inputSource.hand&&!(g.controller.userData.xrHandContact&&g.controller.userData.xrHandContact.valid))){this.cancel();return;}
  if(g.id){if(g.waiting)return;const r=this.controllerRay(g.controller),entry=this.view.nodes.get(g.id);if(!r||!entry)return;const matrix=r.source.matrixWorld.clone().multiply(g.offset),p=new THREE.Vector3(),q=new THREE.Quaternion(),scale=new THREE.Vector3();matrix.decompose(p,q,scale);if(p.distanceTo(r.origin)>15)return;if(this.grid){p.toArray().forEach((v,i)=>p.setComponent(i,Math.round(v/this.grid)*this.grid));const e=new THREE.Euler().setFromQuaternion(q,'YXZ');q.setFromAxisAngle(new THREE.Vector3(0,1,0),Math.round(e.y/(Math.PI/12))*Math.PI/12);}entry.node.position.copy(p);entry.node.quaternion.copy(q);this.offsetStationPanel(g.item,p,-1);this.publishVisual(g,p,q,now);if(g.roomId&&!g.sending&&now-(g.lastSent||0)>160){g.lastSent=now;g.sending=this.send('transform',{id:g.id,token:g.token,expectedRevision:g.item.revision,pose:{position:p.toArray(),quaternion:q.toArray()}}).then(()=>{if(g.generation===this.generation)g.item=this.items.find(v=>v.id===g.id)||g.item;}).catch(e=>{this.studio.message(e.message);this.cancel();}).finally(()=>g.sending=null);}if(now-g.renew>2000){g.renew=now;this.send('lock',{id:g.id,token:g.token}).catch(e=>{this.studio.message(e.message);this.cancel();});}return;}
  if(!g.controller?.userData.panelPointer)this.trackInk(g);
  g.dynamics?.hold(g,now,this.ctx.vrMode?this.xrTools:null);
  if(g.dirty){this.view.previewInk(g);g.dirty=false;}
 }
 updateCursor(){
  if(!this.view)return;
  const vr=this.ctx.vrMode,tools=this.xrTools;
  if(this.mode==='select'||tools.menu?.visible||this.monitorAddress?.mesh||(!vr&&(this.sketchPanel||!this.ctx.desktopLook?.isLocked)&&['draw','pen3d','erase'].includes(this.mode))){
   this.view.cursor(null);return;
  }
  const rows=tools.rows.filter(d=>d.enabled!==false&&(vr?!d.desktop:d.desktop)&&(!d.inputSource?.hand||d.controller.userData.xrHandContact?.valid));
  const data=rows.find(d=>d.controller===tools.controller)||rows.find(d=>d.inputSource?.handedness===tools.handedness)||(!vr||!tools.side?rows[0]:null);
  const controller=this.gesture?.controller||this.meter.path.drag?.controller||(!vr&&this.meter.active&&this.meter.mouse?{sketchRay:this.meter.mouse}:data?.controller);
  if(!controller||controller.visible===false&&!tools.tip(controller)||data?.currentIntersection?.state.xrMenu||vr&&tools.waitForLift){
   this.view.cursor(null);return;
  }
  const source=this.controllerRay(controller);
  let point,normal;
  if(this.meter.active)point=this.meter.preview(controller);
  else if(this.surfacePainting){
   const hit=this.surfaceHit(controller);
   point=hit?.world;normal=hit?.normal;
  }
  else if(this.mode==='pen3d'&&source)point=new THREE.Vector3().fromArray(this.point(controller));
  else{
   const board=['draw','erase'].includes(this.mode);
   const hit=tools.contact||(vr&&tools.contactOnly?tools.boardContact():this.hit(controller,board));
   point=hit?.point;
   if(vr&&board&&hit?.object)normal=hit.object.getWorldDirection(new THREE.Vector3());
  }
  this.view.cursor(!vr&&this.sketchPanel&&this.meter.active?null:point,this.meter.active?'#ffc33d':this.color,vr&&normal);
 }
 reset(){this.localPresentation?.stop();this.wallStroke=null;this.wallTarget=null;this.meter.clear();this.xrTools.clear();this.paletteBoard=null;this.note=null;this.cancel();this.monitorAddress?.close();this.generation++;this.polling=false;this.mode='select';this.ctx.workshopToolActive=false;this.points=[];this.measurePending=null;this.moving.clear();this.visuals.clear();this.movingAt=0;this.selectedId=null;if(this.view)this.view.clear();if(this.onCloseBrowser)this.onCloseBrowser();}
 dispose(){this.ctx.editorGraffitiArea?.setShared?.(false);this.meter.dispose();this.sketchPanel?.dispose();this.unbindPanelPointer?.();this.reset();this.disposed=true;const ray=this.ctx.raycontrol;for(const [name,state]of [[this.stateName,this.state],[this.controlsName,this.controlsState]])if(ray&&ray.states[name]===state){ray.deactivateState(name);delete ray.states[name];}if(this.view)this.view.dispose();}
}
