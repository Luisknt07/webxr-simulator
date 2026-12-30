import * as THREE from 'three';
import schema from '../shared/workshop.cjs';
import spatial from '../../../render-three/src/SpatialPanel.cjs';
import {blankSlide,editPresentation,paintSlide,readSlides,serialize} from './PresentationEditor.js';

const screenId=schema.surfaces.lobbyScreenId;

// Only the lobby's installed board has these controls. The ink texture is never
// used for projection, so changing modes cannot clear or publish a drawing.
export default class WorkshopDeck {
 constructor(view,id,frame,board,planes){
  this.view=view;this.workshop=view.workshop;this.id=id;this.board=board;
  this.mode='board';this.buttons=[];
  const add=(action,title,x,width,row='tabs')=>{
   const y=action==='team'||action==='change'?1.085:(row==='tabs'||row==='seat')?.825:-.82;
   const face=view.button(frame,id,'deck:'+action,title,x,y,width);
   planes.push(face);this.buttons.push({face,action,title,row});
   face.visible=row==='tabs';
  };
  add('board','Pizarra',-1.05,.30);
  add('slides','Diapositivas',-.65,.46);
  add('web','Web',-.29,.22);
  add('screen','Compartir',.027,.37);
  add('team','Ver equipo',0,1.18,'seat');
  add('change','Cambiar sitio',.924,.60,'seat');
  add('meet','Sala grupal',.461,.46,'seat');
  add('stand','Levantarme',.958,.484,'seat');
  add('prev','← Anterior',-.924,.54,'slides');
  add('next','Siguiente →',-.323,.62,'slides');
  add('edit','Editar',.26,.50,'slides');
  add('live','Presentar',.867,.65,'slides');
  add('address','Cambiar dirección',0,.88,'web');
  add('stop','Dejar de compartir',0,.94,'screen');
  const face=this.face=new THREE.Mesh(spatial.geometry(2.4,1.35,.05),
   new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false,side:THREE.DoubleSide}));
  face.position.z=.052;face.visible=false;face.userData.workshopBrowserScreen=true;
  face.userData.spatialPanelHandle=null;frame.add(face);planes.push(face);
  this.webNode={userData:{browserPanel:face}};
 }
 get presenter(){return this.view.studio.roomMedia?.screen;}
 get active(){return this.view.slideDeck===this||!!this.canvas&&this.presenter?.local?.canvas===this.canvas;}
 get presentation(){
  const {studio}=this.view;
  return studio.room?studio.roomPresentation:this.workshop.localPresentation||studio.roomPresentation;
 }
 get scope(){
  const {ctx,editor,client}=this.view.studio,hall=ctx.hallModules;
  return 'smarttwin.slides.1:'+JSON.stringify([client.user?.id||'guest',editor.currentProject?.id,editor.roomId,
   hall?.profile?.id,hall?.project?.id]);
 }
 openWeb(value){
  const source=schema.webSource(schema.typedAddress(value));
  if(!['website','youtube'].includes(source.type))throw Error('Para un archivo de vídeo utiliza el monitor de vídeo.');
  this.key=this.scope;
  this.site={...source,id:this.id+'/web',kind:'browser',label:'Web de la pizarra'};
  this.mode='web';
 }
 webEntry(){
  if(this.mode==='web'&&this.face.visible&&this.site)return {item:this.site,node:this.webNode};
 }
 load(){
  this.key=this.scope;this.index=0;
  this.slides=[blankSlide()];
  try{
   const stored=this.view.dom.defaultView.localStorage.getItem(this.key);
   if(stored)this.slides=readSlides(stored);
  }catch{this.view.studio.message('No se pudo abrir la copia local de las diapositivas.');}
  this.canvas=this.view.dom.createElement('canvas');
  this.canvas.width=1600;this.canvas.height=900;
  const map=this.texture=new THREE.CanvasTexture(this.canvas);
  map.encoding=THREE.sRGBEncoding;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;
  this.paint();
 }
 paint(){
  const {canvas,texture,slides,index}=this,slide=slides[index];
  const empty=!slide.title&&!slide.body&&!slide.image;
  const content=empty?{title:'Tu presentación',body:'Pulsa Editar para escribir, añadir imágenes o abrir una presentación guardada.'}:slide;
  paintSlide(canvas,content,index,slides.length,()=>{texture.needsUpdate=true;});
 }
 save(slides,index){
  this.slides=slides;this.index=index;this.paint();
  try{this.view.dom.defaultView.localStorage.setItem(this.key,serialize(slides));}
  catch{this.view.studio.message('La presentación queda abierta en esta sesión. Descarga una copia desde Editar para conservarla.');}
 }
 stopSlides(){
  if(this.view.slideDeck===this)this.view.slideDeck=null;
  if(this.active)this.presenter.stop().catch(e=>this.view.studio.message(e.message));
 }
 reset(){
  this.stopSlides();
  this.dialog?.close();
  this.mode='board';this.key=null;this.site=null;
  this.face.material.map=null;this.texture?.dispose();
  this.texture=this.canvas=this.slides=null;
 }
 async act(action,hit){
  const {studio}=this.view,w=this.workshop,screen=this.presenter;
  if(action==='change')return studio.ctx.lobbyMeeting?.change();
  if(action==='stand')return studio.ctx.lobbyMeeting?.leave();
  if(action==='team'){
   if(w.mode!=='select')w.setMode('select');
   return studio.ctx.lobbyMeeting?.turn(true);
  }
  if(action==='meet')return studio.ctx.lobbyMeeting?.meet?.();
  if(action==='board'){
   this.stopSlides();this.mode='board';return;
  }
  if(w.mode!=='select')w.setMode('select');
  if(action==='slides'){
   if(!this.canvas)this.load();
   this.mode='slides';return;
  }
  if(action==='web'||action==='address'){
   if(studio.ctx.vrMode)return studio.message('Para ver una web en el visor, comparte su pestaña desde un PC y selecciona Compartir.');
   if(this.active)return studio.message('Detén la presentación antes de abrir una página web.');
   if(action==='web'&&this.site)this.mode='web';
   else editPresentation(this,true);
   return;
  }
  if(action==='focus'&&this.mode==='web')return w.onOpenBrowser?.(this.site,hit);
  if(action==='screen'){
   if(this.active)return studio.message('Detén la presentación antes de cambiar a pantalla compartida.');
   const tab=this.scope;
   if(!this.presentation?.element){
    const item=w.items.find(i=>i.id===screenId&&i.type==='presentation'&&i.showShare);
    if(!item)return studio.message('Activa la pantalla compartida de este escenario para proyectar una ventana.');
    if(screen?.state().presenterId)return studio.message('Preparando la pantalla del presentador…');
    await w.openBrowser(item);
   }
   if(this.presentation?.element&&tab===this.scope&&this.view.nodes.get(this.id)?.deck===this){
    this.key=tab;this.mode='screen';
   }
   return;
  }
  if(action==='stop'){
   if(studio.room&&screen?.enabled)await screen.stop();
   else if(!studio.room)w.localPresentation?.stop();
   this.mode='board';return;
  }
  if(this.mode!=='slides')return;
  if(action==='edit')return editPresentation(this);
  if(action==='live'){
   if(this.active)return this.stopSlides();
   const monitor=this.view.nodes.get(screenId);
   if(!monitor?.item.showShare)return studio.message('La pantalla compartida de la sala está desactivada.');
   if(!this.slides.some(s=>s.title||s.body||s.image))return studio.message('Añade texto o imágenes desde Editar antes de presentar.');
   if(!studio.room){
    if(w.localPresentation?.targetPanelId)return studio.message('Detén la pantalla compartida antes de proyectar.');
    monitor.bar?.setMode('open');
    this.view.slideDeck=this;
    return studio.message('Diapositivas en la pantalla de la sala. Para transmitirlas a otras personas entra en Sala grupal.');
   }
   if(!screen)return studio.message('Conecta la sala antes de presentar.');
   const canvas=this.canvas;
   await screen.presentSlides(canvas,screenId);
   if((this.canvas!==canvas||this.mode!=='slides')&&screen.local?.canvas===canvas)await screen.stop();
   return;
  }
  if(action==='prev'||action==='next'){
   this.index=(this.index+(action==='prev'?-1:1)+this.slides.length)%this.slides.length;
   this.paint();
  }
 }
 tick(entry,editing){
  const {studio}=this.view,vr=studio.ctx.vrMode;
  const open=entry.bar.mode==='open'&&!editing;
  if(this.key&&this.key!==this.scope)this.reset();
  if(!open||vr)this.dialog?.close();
  if(!open)this.stopSlides();
  if(this.view.slideDeck===this&&(studio.room||this.view.nodes.get(screenId)?.bar?.mode!=='open'))this.view.slideDeck=null;
  if(vr&&this.mode==='web')this.mode='board';
  const shared=this.mode==='screen'?this.presentation:null;
  if(this.mode==='screen'&&!shared?.element)this.mode='board';
  this.board.visible=open&&this.mode==='board';
  const face=this.face;
  face.visible=open&&this.mode!=='board';
  face.userData.workshopAction=this.mode==='web'?'deck:focus':null;
  for(const b of this.buttons){
   const {face,action,row}=b;
   face.visible=open&&(row==='tabs'||row===this.mode||row==='seat'&&!!studio.ctx.lobbyMeeting?.seat)&&!(vr&&action==='edit')&&
    (action!=='change'||!!studio.room?.meeting)&&
    (action!=='stop'||(studio.room?this.presenter?.enabled:!!this.workshop.localPresentation?.targetPanelId));
   if(!face.visible)continue;
   const active=action===this.mode;
   const title=action==='team'&&studio.room?
    'Ver equipo  ·  '+studio.room.participants.filter(p=>p.online).length+' en sala':
    action==='live'?(this.active?'Detener':studio.room?'Emitir a sala':'Proyectar'):
    action==='screen'&&this.presentation?.element?'Ver pantalla':b.title;
   const key=title+active;
   if(key===b.key)continue;
   b.key=key;
   const map=face.material.map,c=map.image,g=c.getContext('2d'),h=c.workshopLogicalHeight;
   spatial.paint(g,256,h,{radius:h*.28,fill:active?'#8de8d3':'#133543'});
   g.fillStyle=active?'#092532':'#eafaff';g.textAlign='center';g.textBaseline='middle';
   g.font='600 '+Math.min(h*.47,48)+'px "Segoe UI",Arial';g.fillText(title,128,h/2,226);
   map.needsUpdate=true;
  }
  let map=this.mode==='slides'?this.texture:null;
  const el=shared?.element;
  if(el?.readyState>=2&&el.videoWidth&&el.videoHeight&&shared.videoTexture){
   map=shared.videoTexture;this.view.borrowedMaps.add(map);
   const ratio=el.videoWidth/el.videoHeight*9/16;
   face.scale.set(Math.min(1,ratio),Math.min(1,1/ratio),1);
  }else face.scale.set(1,1,1);
  if(face.material.map!==map){face.material.map=map;face.material.needsUpdate=true;}
  face.material.color.setHex(map?0xffffff:0x0b1721);
 }
}
