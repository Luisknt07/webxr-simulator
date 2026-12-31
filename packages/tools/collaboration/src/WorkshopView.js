import {createBench,placeBench,showBench} from './WorkshopBench.js';
import WorkshopDeck from './WorkshopDeck.js';
import SurfaceInk from './SurfaceInk.js';
import {buildMeasure} from './WorkshopMeasure.js';
import {instrument,paintStroke,rubMask,spatialStroke} from './SketchRender.js';
import PaintLayer from './PaintLayer.js';
import CanvasStack from './CanvasStack.js';
import * as THREE from 'three';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';
import surfaces from '../shared/workshop-surfaces.cjs';
import sketch from '../shared/sketch.cjs';
import WorkshopVideoPlayback from './WorkshopVideoPlayback.js';
export default class WorkshopView{
 constructor(workshop){this.workshop=workshop;this.studio=workshop.studio;this.dom=workshop.dom;this.group=new THREE.Group();this.group.name='Taller compartido';this.group.userData.editorRuntimeHelper=true;this.nodes=new Map();this.ink=new SurfaceInk(this);this.videos=new Map();this.billboards=new Set();this.borrowedMaps=new WeakSet();this.controls=[];this.headQuaternion=new THREE.Quaternion();this.parentQuaternion=new THREE.Quaternion();}
 static resourcePreview(kind,label,dom=document){
  const view=new WorkshopView({dom,studio:{ctx:{}},moving:new Map(),guideLabel:'Guía'});
  const item={id:'preview',kind,label,color:'#1268b5',position:[0,0,0],quaternion:[0,0,0,1],stationSlot:kind,type:'home',startUrl:'smarttwin://start'};
  view.sync([item]);
  const {node}=view.nodes.get(item.id);
  view.group.remove(node);
  node.traverse(part => { delete part.userData.editorRuntimeHelper; });
  return node;
 }
 canvas(width=1024,height=600,paper=false){
  const c=this.dom.createElement('canvas');c.width=Math.pow(2,Math.floor(Math.log2(width)));c.height=Math.pow(2,Math.floor(Math.log2(height)));c.workshopLogicalWidth=width;c.workshopLogicalHeight=height;
  // Keep the editable sheet and its snapshots on the same raster path.
  // Otherwise repeated sampling can change blend rounding halfway through.
  const d=c.getContext('2d',paper?{willReadFrequently:true}:undefined);
  if(d&&d.setTransform)d.setTransform(c.width/width,0,0,c.height/height,0,0);return c;
 }
 texture(canvas){const t=new THREE.CanvasTexture(canvas);t.encoding=THREE.sRGBEncoding;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;const caps=this.studio.ctx&&this.studio.ctx.renderer&&this.studio.ctx.renderer.capabilities;t.anisotropy=Math.min(4,caps&&caps.getMaxAnisotropy?caps.getMaxAnisotropy():1);return t;}
 label(text,width=2.4,height=.24,pixels=1024,color,ratio=.035){const c=this.canvas(pixels,Math.max(48,Math.round(pixels*height/width))),d=c.getContext('2d'),logicalHeight=c.workshopLogicalHeight;if(d){spatialPanel.paint(d,pixels,logicalHeight,{radius:logicalHeight*.34,fill:color?color+'e8':'rgba(30,44,63,.88)'});d.fillStyle=color||'#f1f7ff';d.font='600 '+Math.max(26,Math.round(pixels*ratio))+'px Arial';d.textBaseline='middle';d.textAlign='center';if(!color)d.fillText(text,pixels/2,logicalHeight/2,pixels*.92);}const map=this.texture(c),material=spatialPanel.material(map,{side:THREE.DoubleSide});return new THREE.Mesh(spatialPanel.geometry(width,height,height*.28),material);}
 block(parent,size,position,color='#294a52'){const mesh=new THREE.Mesh(new THREE.BoxBufferGeometry(...size),new THREE.MeshStandardMaterial({color,roughness:.65,metalness:.12}));mesh.position.fromArray(position);parent.add(mesh);return mesh;}
 button(parent,id,action,title,x,y,width=.52,color){const face=this.label(title,width,.15,256,color);face.position.set(x,y,.115);face.userData.workshopAction=action;face.userData.workshopId=id;parent.add(face);this.controls.push(face);return face;}
 tools(node,item) {
  const tools=[['draw','Pizarra'],['pen3d','Lápiz 3D'],['sketch','Sketch'],['erase','Borrador'],['select','Terminar']];
  const paletteY=-1.10;
  tools.forEach(([action,title],i)=>this.button(node,item.id,action,title,-.96+i*.48,-.92,.444));
  const rack={marker:item.color||'#1268b5',pencil:'#374151',brush:'#cc4a53',oil:'#3b73d4',
   highlight:'#e6b326',spray:'#ac6de0',erase:'#365661',tape:'#f7b733'};
  const kinds=Object.keys(rack);
  for(const [i,kind] of kinds.entries()){
   const tool=instrument(kind,rack[kind]);
   tool.position.set(-1.09+i*2.06/(kinds.length-1),-.765,.087);
   if(kind!=='spray')tool.rotation.y=Math.PI/2;
   else {tool.rotation.z=Math.PI/2;tool.position.y=-.77;}
   tool.traverse(part=>{part.userData.workshopAction=kind==='erase'||kind==='tape'?kind:'ink:'+kind;});
   node.add(tool);
  }
  ['#1268b5','#e14343','#239866','#222222','#bd63c5','#e4a329'].forEach((color,i)=>this.button(node,item.id,'color:'+color,'●',-.99+i*.23,paletteY,.19,color));
  this.button(node,item.id,'undo-stroke','Deshacer',.43,paletteY,.29);
  this.button(node,item.id,'redo-stroke','Rehacer',.75,paletteY,.29);
  this.button(node,item.id,'clear','Limpiar',1.07,paletteY,.29);
  // Alternate two-row palette also works with the XR ray and direct touch.
  ['brush','width','line','shape','color','opacity','note','close'].forEach((key,i)=>{
   const face=this.button(node,item.id,'sketch:'+key,'',-.9+i%4*.6,i<4?-.92:paletteY,.56);
   face.userData.sketchSetting=key;face.visible=false;
  });
 }
 browserFace(item) {
  const canvas = this.canvas(1024, 576), context = canvas.getContext('2d');
  if (context) {
   const {heading, description, backgroundColor, accentColor, foreground} = surfaces.welcomeStyle(item);
   const welcome = item.type === 'home';
   const headings = {youtube: 'YouTube', video: item.asset ? 'Video guía' : 'Video en el monitor', website: 'Sitio web', presentation: 'Pantalla compartida'};
   spatialPanel.paint(context, 1024, 576, {radius: 30, fill: backgroundColor, stroke: accentColor + '78'});
   context.fillStyle = accentColor;
   context.fillRect(48, 58, 64, 5);
   context.fillStyle = foreground; context.textAlign = 'left';
   context.font = '700 54px system-ui';
   context.fillText(welcome ? heading : headings[item.type], 48, 160, 928);
   context.font = '28px system-ui';
   const lobbyScreen=item.type==='presentation' && item.showShare && item.id===surfaces.lobbyScreenId;
   const detail = lobbyScreen ? '' : welcome ? description : item.type === 'presentation' ? 'Presentación de la sala grupal'
    : item.asset ? 'Guía del escenario' : new URL(item.url).hostname;
   const lines = [];
   for (const paragraph of detail.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
     const next = line ? line + ' ' + word : word;
     if (line && context.measureText && context.measureText(next).width > 928) {
      lines.push(line);
      line = word;
     } else line = next;
    }
    lines.push(line);
   }
   lines.slice(0, 5).forEach((line, index) => context.fillText(line, 48, 223 + index * 37, 928));
   if (lobbyScreen){
    const group=!!this.studio.room;
    const viewOnly=this.studio.ctx?.vrMode || !this.dom?.defaultView?.navigator?.mediaDevices?.getDisplayMedia;
    context.fillText(viewOnly?'Puedes ver aquí una presentación de tu equipo.':group?'Elige una pestaña o ventana desde el PC para tu grupo.':'Proyecta una pestaña o ventana de este PC aquí.',48,224,920);
    context.fillText(viewOnly?'Entra en Sala grupal y comparte desde un PC.':group?'Los demás participantes podrán verla en esta pared.':'Para presentar a otras personas, abre Sala grupal.',48,265,920);
    spatialPanel.round(context,48,386,462,100,24,accentColor);
    context.fillStyle=surfaces.foregroundColor(accentColor);
    context.font='650 34px system-ui';
    context.fillText(viewOnly?'Sala grupal  →':group?'Compartir pantalla  →':'Proyectar aquí  →',79,448,400);
   }
   if (item.type === 'video') {
    context.font = '600 28px system-ui';
    context.fillText('▶  Reproducir', 48, 495, 928);
   }
  }
  const {width, height} = surfaces.kinds.browser;
  return new THREE.Mesh(spatialPanel.geometry(width, height, .075), spatialPanel.material(this.texture(canvas), {side: THREE.DoubleSide}));
 }
 browserAddress(frame, surface, item) {
  const canvas = this.canvas(1024, 88), context = canvas.getContext('2d');
  const url = item.url.startsWith('https:') ? item.url : '';
  if (context) {
   spatialPanel.paint(context, 1024, 88, {radius: 23, fill: '#243447', stroke: '#688599'});
   spatialPanel.round(context, 10, 10, 835, 68, 17, '#131f2e', '#536b82');
   spatialPanel.round(context, 855, 10, 159, 68, 17, '#a7e9dc');
   context.textBaseline = 'middle';
   context.textAlign = 'left';
   context.font = '500 32px system-ui';
   context.fillStyle = url ? '#eef5fc' : '#c0cbd9';
   let text = url || 'Escribe una dirección HTTPS';
   if (context.measureText && context.measureText(text).width > 795) {
    let end = Math.min(text.length, 100);
    while (end > 0 && context.measureText(text.slice(0, end) + '…').width > 795) end--;
    text = text.slice(0, end) + '…';
   }
   context.fillText(text, 30, 44, 795);
   context.textAlign = 'center'; context.font = '650 30px system-ui'; context.fillStyle = '#102d29';
   context.fillText('Editar', 934, 44);
  }
  const {width, height} = surfaces.kinds.browser, barHeight = width * 88 / 1024;
  const address = new THREE.Mesh(spatialPanel.geometry(width, barHeight, .053), spatialPanel.material(this.texture(canvas)));
  address.name = 'Barra de direcciones';
  address.position.set(0, height / 2 + barHeight / 2 + .042, surface.position.z + .002);
  address.userData.workshopAction = 'address';
  frame.add(address);
  this.controls.push(address);
  return address;
 }
 facilityFace(item) {
  const canvas = this.canvas(1024, 576), context = canvas.getContext('2d');
  if (context) {
   spatialPanel.paint(context, 1024, 576, {radius: 15, fill: '#172933', stroke: '#73939f'});
   context.fillStyle = '#eff8fa'; context.font = '700 34px system-ui';
   context.fillText(item.label, 34, 58, 950);
   context.strokeStyle = '#a8e0d5'; context.lineWidth = 4; context.strokeRect(60, 122, 610, 390);
   context.fillStyle = '#365d65'; context.fillRect(78, 140, 50, 354); context.fillRect(128, 446, 524, 48);
   context.fillStyle = '#759aaa'; context.fillRect(204, 212, 215, 93); context.fillRect(480, 334, 144, 67);
   context.fillStyle = '#b9d2db'; context.font = '600 28px system-ui';
   context.fillText('Medidas y distribución', 708, 160, 280);
  }
  const {width, height} = surfaces.kinds.facility;
  return new THREE.Mesh(spatialPanel.geometry(width, height, .04), spatialPanel.material(this.texture(canvas), {depthWrite: true, alphaTest: .2}));
 }
 identify(node,id){node.traverse(o=>{Object.assign(o.userData,{editorRuntimeHelper:true,editorNonCollidable:true,workshopId:id});});}
 build(item){const node=new THREE.Group();node.name=item.label||({board:'Pizarra',module:'Módulo',stroke:'Trazo 3D',measure:'Medición',browser:'Navegador'})[item.kind];
  if(item.kind==='module'){const material=new THREE.MeshStandardMaterial({color:item.color,roughness:.65,metalness:.05});material.color.convertSRGBToLinear();node.add(new THREE.Mesh(new THREE.BoxBufferGeometry(...item.size),material));}
  if(item.canvasFormat){
   const [width,height]=item.size,aspect=width/height;
   const pixels=(this.studio.ctx.renderer?.capabilities?.maxTextureSize??2048)>=2048?2048:1024;
   const canvas=this.canvas(pixels*Math.min(1,aspect),pixels*Math.min(1,1/aspect),true);
   canvas.isArtwork=true;
   const texture=this.texture(canvas);
   const face=new THREE.Mesh(new THREE.PlaneBufferGeometry(width,height),new THREE.MeshBasicMaterial({map:texture,toneMapped:false}));
   face.position.z=.037;face.userData.workshopBoard=true;
   face.userData.spatialPanelHandle=null;
   node.add(face);node.userData.boardCanvas=canvas;node.userData.boardTexture=texture;
   this.block(node,[width+.025,height+.025,.035],[0,0,.015],'#49301d');
   for(const sign of [-1,1]){
    this.block(node,[width+.038,.018,.046],[0,sign*(height+.018)/2,.018],'#996137');
    this.block(node,[.018,height,.046],[sign*(width+.018)/2,0,.018],'#84512d');
   }
  }else if(item.kind==='board'){const canvas=this.canvas(1024,1024*1.4/2.4),texture=this.texture(canvas);const surface=new THREE.Mesh(spatialPanel.geometry(2.4,1.4,.075),spatialPanel.material(texture,{side:THREE.DoubleSide}));surface.position.z=.037;surface.userData.workshopBoard=true;node.add(surface);node.userData.boardCanvas=canvas;node.userData.boardTexture=texture;if(item.allowDrawing!==false)this.tools(node,item);}
  if(item.kind==='stroke'&&!item.boardId){
   if(item.surface){if(!item.sculpt)this.ink.bind(node,item);}
   else node.add(spatialStroke(item));
  }
  if(item.kind==='measure')buildMeasure(this,node,item);
  if(item.kind==='browser'){
   const panel=this.browserFace(item);
   panel.position.z=.045;panel.userData.workshopBrowserScreen=true;node.add(panel);node.userData.browserPanel=panel;node.userData.browserHomeMap=panel.material.map;
  }
  if (item.kind === 'facility') {
   const face = this.facilityFace(item);
   node.add(face); node.userData.facilityPlanFace = face;
  }
  const panel = ['board','browser'].includes(item.kind) ? this.panelFrame(node,item) : {};
  this.identify(node,item.id);node.traverse(o=>{if(o.userData.workshopBillboard)this.billboards.add(o);});this.nodes.set(item.id,{node,...panel,revision:item.revision,item,targetPosition:new THREE.Vector3().fromArray(item.position),targetQuaternion:new THREE.Quaternion().fromArray(item.quaternion).normalize()});this.group.add(node);if(item.kind==='module')this.ink.collected=false;return node;
 }
 panelFrame(node, item) {
  const frame = new spatialPanel.SpatialPanelFrame();
  frame.name = 'WorkshopPanelFrame';
  for (const part of node.children.slice()) frame.add(part);
  node.add(frame);
  const surface = node.userData.browserPanel || frame.children.find(part => part.userData.workshopBoard);
  const boardTools = item.kind === 'board' ? frame.children.filter(part=>part.userData.workshopAction) : [];
  const tape=boardTools.find(tool=>tool.userData.sketchTool==='tape');
  const benchSide=tape&&this.workshop.projectSurfaces?.get(item.id)?.benchSide;
  if(benchSide)frame.remove(tape);
  const grip = new spatialPanel.SpatialPanelGrip(frame);
  const authoredMonitor = item.kind === 'browser' && this.workshop.projectSurfaces?.has(item.id);
  const name = item.label || (item.kind === 'board' ? 'Pizarra' : 'Monitor web');
  const convertible = item.id==='surface:board:custom-museum-board' && !!this.dom.createElementNS;
  let address = null;
  const planes = [surface,...boardTools.flatMap(tool=>tool.isGroup?tool.children:[tool])];
  if (authoredMonitor) {
   if (item.showAddress === true) address = this.browserAddress(frame, surface, item);
  } else if(!item.canvasFormat && !convertible) {
   if (item.kind === 'browser' && item.showAddress !== false) address = this.button(frame,item.id,'address','Dirección',.87,-.80,.62);
   const title = this.label(name,1.39,.146,512);
   title.position.set(-.505,.825,.115);
   title.userData.workshopAction = 'panel-move';
   title.userData.spatialPanelHandle = {kind:'move'};
   frame.add(title);
   this.controls.push(title);
   planes.push(title);
  }
  const resizeMarks = item.canvasFormat ? null : this.addCornerGrips(surface, item.kind);
  // Keep the authored monitor's controls reachable outside its projected player and address bar.
  const bar = new spatialPanel.SpatialPanelBar({document:this.dom,frame,faces:[surface],content:frame.children.slice(),
   title:name,width:item.canvasFormat ? Math.min(.54,item.size[0]+.09) : .96,height:item.canvasFormat ? .082 : .146,
   x:item.canvasFormat ? 0 : .72,y:item.canvasFormat ? item.size[1]/2+.084 : authoredMonitor ? -.825 : .825,
   z:authoredMonitor ? surface.position.z + .008 : .115,resizable:item.kind === 'browser'});
  this.controls.push(...bar.planes);
  planes.push(...bar.planes);
  if (address) planes.push(address);
  let bench;
  if(benchSide){
   // The tray keeps the six drawing tools. Its seventh slot moves to the table.
   bench=createBench(this,node,tape,planes);
   boardTools.filter(tool=>tool.userData.sketchTool&&tool!==tape)
    .forEach((tool,i)=>{tool.position.x=-1.06+i*.39;});
  }
  const deck=convertible?new WorkshopDeck(this,item.id,frame,surface,planes):null;
  // A tool mesh has its own UVs. Its corners are never a panel resize grip.
  for(const plane of planes)if(plane.userData.workshopAction&&plane.userData.spatialPanelHandle===undefined){
   plane.userData.spatialPanelHandle=null;
  }
  return {frame,grip,planes,boardTools,bench,deck,address,resizeMarks,bar,active:true};
 }
 addCornerGrips(surface, kind) {
  surface.geometry.computeBoundingBox();
  const {min,max} = surface.geometry.boundingBox;
  // All four hit regions share the screen's UVs and follow its scale in video mode.
  const width = max.x - min.x, height = max.y - min.y;
  surface.userData.spatialPanelResizeArea = {
   width:.16/width, height:.16/height, immersive:{width:.24/width,height:.24/height}
  };
  const inset = .045, length = .06, thickness = .008, corners = [];
  for (const x of [-1,1]) for (const y of [-1,1]) {
   const edgeX = x > 0 ? max.x - inset : min.x + inset;
   const edgeY = y > 0 ? max.y - inset : min.y + inset;
   const corner = new THREE.Shape();
   corner.moveTo(edgeX,edgeY);
   corner.lineTo(edgeX-x*length,edgeY);
   corner.lineTo(edgeX-x*length,edgeY-y*thickness);
   corner.lineTo(edgeX-x*thickness,edgeY-y*thickness);
   corner.lineTo(edgeX-x*thickness,edgeY-y*length);
   corner.lineTo(edgeX,edgeY-y*length);
   corner.closePath();
   corners.push(corner);
  }
  const marks = new THREE.Mesh(new THREE.ShapeBufferGeometry(corners), new THREE.MeshBasicMaterial({
   color:kind === 'board' ? '#477c75' : '#a7d9d3', side:THREE.DoubleSide,
   transparent:true, opacity:.75, depthWrite:false, toneMapped:false
  }));
  marks.name = 'WorkshopResizeMarks';
  marks.position.z = .002;
  marks.renderOrder = surface.renderOrder + 1;
  marks.raycast = () => {};
  surface.add(marks);
  return marks;
 }
 capturePanelLayout() {
  const layout = {};
  for (const [id, entry] of this.nodes) if (entry.grip) {
   const {position,quaternion,scale} = entry.frame;
   layout[id] = {position:position.toArray(),quaternion:quaternion.toArray(),scale:scale.x};
  }
  return layout;
 }
 restorePanelLayout(layout = {}) {
  for (const [id,entry] of this.nodes) if (entry.grip) this.restoreFrame(entry,layout?.[id]);
 }
 restoreFrame(entry, pose) {
  const frame = entry.frame;
  if (!frame) return;
  if (entry.grip.gesture) entry.grip.end(entry.grip.gesture.input,true);
  if (pose && Array.isArray(pose.position) && pose.position.length === 3 && pose.position.every(Number.isFinite)
    && Array.isArray(pose.quaternion) && pose.quaternion.length === 4 && pose.quaternion.every(Number.isFinite) && Number.isFinite(pose.scale) && pose.scale > 0) {
   frame.position.fromArray(pose.position);
   frame.quaternion.fromArray(pose.quaternion).normalize();
   entry.grip.levelOrientation();
   const size = Math.max(.55, Math.min(2.5, pose.scale));
   frame.scale.set(size,size,1);
  } else {
   frame.position.set(0,0,0); frame.quaternion.set(0,0,0,1); frame.scale.setScalar(1);
  }
  entry.bar?.setMode('open');
  frame.updateMatrixWorld(true);
 }
 applyProjectPose(entry, surface) {
  const {node} = entry, {owner, config, scaleWithOwner} = surface;
  if (node.parent !== owner) {
   owner.add(node); node.matrixAutoUpdate = false;
   node.traverse(child => Object.assign(child.userData, {editorWorkshopSurface: true, editorVisualOwnerId: owner.userData.editorId}));
  }
  owner.updateWorldMatrix(true, false);
  const mount=this.workshop.lobbyMounts?.get(owner.userData.editorId);
  if (entry.surface === surface && entry.lobbyMount===mount && entry.ownerMatrix.equals(owner.matrixWorld)) return;
  entry.lobbyMount=mount;
  entry.surface = surface;
  entry.ownerMatrix = (entry.ownerMatrix || new THREE.Matrix4()).copy(owner.matrixWorld);
  const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
  owner.matrixWorld.decompose(position, rotation, scale);
  rotation.normalize();
  position.add(new THREE.Vector3(config.offsetX, config.offsetY, config.offsetZ).applyQuaternion(rotation));
  rotation.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(config.pitch * Math.PI / 180, config.yaw * Math.PI / 180, 0, 'YXZ')));
  if (!scaleWithOwner) scale.set(1, 1, 1);
  let width=config.width,benchMount=this.workshop.lobbyBench;
  if(mount){
   const original=mount.original;
   const aligned=original.position.every((v,i)=>Math.abs(position.getComponent(i)-v)<.001) &&
    Math.abs(rotation.dot(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),original.yaw)))>.99999 &&
    Math.abs(scale.x-1)<.001 && Math.abs(width-original.behavior.width)<.001;
   if(aligned){position.fromArray(mount.position);width=mount.width;benchMount=mount.bench;}
  }
  scale.multiplyScalar(width / surfaces.kinds[entry.item.kind].width);
  // Compensate for wall/equipment size while keeping the panel attached to its actor.
  node.matrix.compose(position, rotation, scale).premultiply(new THREE.Matrix4().getInverse(owner.matrixWorld));
  node.matrixWorldNeedsUpdate = true;
  if(entry.bench)placeBench(entry.bench,position,rotation,scale,surface.benchSide,benchMount);
 }
 sync(items,snap=false){
  this.ink.syncSculpt(items);
  // Only the canvas on the easel needs a GPU texture in individual mode.
  if(!this.workshop.roomId){
   const art=this.workshop.art;
   if(art && !items.some(i=>i.id===art.activeCanvas))art.activeCanvas=items.find(i=>i.canvasFormat)?.id;
   const hidden=new Set(items.filter(i=>i.canvasFormat&&i.id!==art?.activeCanvas).map(i=>i.id));
   items=items.filter(i=>!hidden.has(i.id)&&!hidden.has(i.boardId));
  }
  const canvases=new Set(items.filter(i=>i.canvasFormat).map(i=>i.id));
  if(this.stack&&!items.some(i=>i.canvasFormat&&this.nodes.get(i.id)?.node.userData.boardCanvas===this.stack.canvas))this.stack=null;
  const ids=new Set(items.map(v=>v.id));for(const [id]of this.nodes)if(!ids.has(id))this.remove(id);const now=performance.now();
  for (const item of items) {
   let entry = this.nodes.get(item.id), previous = null;
   const fields = item.kind === 'browser' ? ['url', 'startUrl', 'showGuide', 'showAddress', 'showShare', 'homeHeading', 'homeText', 'backgroundColor', 'accentColor']
    : item.kind === 'board' ? ['allowDrawing', 'color'] : [];
   if (entry && (item.kind==='measure'&&entry.revision!==item.revision || entry.item.label !== item.label || fields.some(key => entry.item[key] !== item[key]))) {
    previous = entry; this.remove(item.id); entry = null;
   }
   if(item.boardId && canvases.has(item.boardId))continue;
   const fresh = !entry;
   if (fresh) {
    this.build(item); entry = this.nodes.get(item.id);
    if (previous?.frame && entry.frame) {
     entry.frame.position.copy(previous.frame.position);
     entry.frame.quaternion.copy(previous.frame.quaternion);
     entry.frame.scale.copy(previous.frame.scale);
     entry.bar?.setMode(previous.bar?.mode || 'open');
    }
   }
   entry.item = item; entry.revision = item.revision;
   if(item.surface)continue;
   const surface = this.workshop.projectSurfaces?.get(item.id);
   if (surface) {
    this.applyProjectPose(entry, surface);
    continue;
   }
   const drag = this.workshop.gesture, lease = this.workshop.moving.get(item.id);
   const visual = entry.visualAt && now - entry.visualAt < 500 && lease?.leaseId === entry.visualLeaseId;
   if (!visual || snap) {
    entry.targetPosition.fromArray(item.position);
    this.workshop.offsetStationPanel?.(item, entry.targetPosition);
    entry.targetQuaternion.fromArray(item.quaternion).normalize();
   }
   if (drag?.id !== item.id && (fresh || snap || !this.workshop.roomId || entry.node.position.distanceToSquared(entry.targetPosition) > 9)) {
    entry.node.position.copy(entry.targetPosition);
    entry.node.quaternion.copy(entry.targetQuaternion);
   }
   entry.node.visible = !(item.kind === 'stroke' && item.boardId);
  }
  const byBoard=new Map();for(const stroke of items)if(stroke.boardId){if(!byBoard.has(stroke.boardId))byBoard.set(stroke.boardId,[]);byBoard.get(stroke.boardId).push(stroke);}
  for (const item of items) {
   if (item.kind !== 'board') continue;
   const entry = this.nodes.get(item.id);
   const {boardCanvas: canvas, boardTexture: texture} = entry.node.userData;
   const context = canvas.getContext('2d');
   if (!context) continue;
   const strokes = byBoard.get(item.id) || [];
   if(strokes.length && this.prepareInk(canvas,context))entry.signature=null;
   const {workshopLogicalWidth: width, workshopLogicalHeight: height} = canvas;
   const background = item.backgroundColor || surfaces.boardBackground;
   const signature = [background,item.pattern,JSON.stringify(item.layers),...strokes.map(stroke => stroke.id + ':' + stroke.revision)].join('|');
   if (entry.signature === signature) continue;
   entry.signature = signature;
   if(item.canvasFormat && !item.layers && !strokes.some(s=>s.mask) && !this.workshop.roomId && !this.previewBoard && entry.painted && entry.painted.length<strokes.length &&
      !strokes.slice(entry.painted.length).some((s,i)=>s.inkAuthor&&s.brush==='eraser'||s.strokeGroup&&s.brush!=='spray'&&s.strokeGroup===strokes[entry.painted.length+i-1]?.strokeGroup) &&
      entry.painted.every((s,i)=>s===strokes[i] && s.shape!=='note')){
     for(let i=entry.painted.length;i<strokes.length;i++)this.paintMark(item,context,strokes[i],width,height);
   }else this.paintBoard(item,context,strokes,width,height);
   if(item.canvasFormat)entry.painted=strokes;
   if(this.previewBoard===entry)this.previewBoard=null;
   texture.needsUpdate = true;
  }
 }
 prepareInk(canvas,context){
  if(canvas.isArtwork || canvas.width!==1024 || !context.setTransform || (this.studio.ctx.renderer?.capabilities?.maxTextureSize??2048)<2048)return false;
  canvas.width=2048;canvas.height=1024;
  context.setTransform(canvas.width/canvas.workshopLogicalWidth,0,0,canvas.height/canvas.workshopLogicalHeight,0,0);
  return true;
 }
 ground(item,context,width,height){
   const background = item.backgroundColor || surfaces.boardBackground;
   const color = surfaces.foregroundColor(background);
   if(item.canvasFormat){
    context.fillStyle='#fffaf0';context.fillRect(0,0,width,height);
    // Woven ground at a constant physical pitch, also rendered into the PNG.
    const pitch=Math.max(2,width/item.size[0]*.0008);
    context.fillStyle='rgba(110,76,32,.06)';
    for(let x=0;x<width;x+=pitch)context.fillRect(x,0,pitch*.38,height);
    for(let y=0;y<height;y+=pitch)context.fillRect(0,y,width,pitch*.42);
   }else spatialPanel.paint(context, width, height, {fill: background + 'f3', stroke: color + '2c'});
   const size = surfaces.kinds.board;
   if (item.pattern === 'grid' || item.pattern === 'ruled') {
    const spacing = .1;
    context.strokeStyle = color + '2c'; context.lineWidth = 1.5;
    context.beginPath();
    for (let offset = spacing; offset < size.height - .01; offset += spacing) {
     const y = offset / size.height * height;
     context.moveTo(24, y); context.lineTo(width - 24, y);
    }
    if (item.pattern === 'grid') {
     for (let offset = spacing; offset < size.width - .01; offset += spacing) {
      const x = offset / size.width * width;
      context.moveTo(x, 22); context.lineTo(x, height - 22);
     }
    }
    context.stroke();
   }
 }
 // Mix the existing colours beneath a feathered mask. Work on a padded
 // crop in device pixels so the diffusion radius scales with PNG resolution.
 soften(item,d,s,w,h,masks){
   if(!d.canvas||!d.drawImage)return;
   const {width,height}=d.canvas,size=item.canvasFormat?item.size:[2.4,1.4];
   const k=width/size[0],ky=height/size[1];
   const r=Math.max(s.width,...(s.widths||[]))*k*.5;
   const sigma=Math.max(.65,r*.22),pad=Math.ceil(r+3*sigma+2);
   let x0=width,y0=height,x1=0,y1=0;
   for(const [x,y] of s.points){
     const u=width*.5+x*k,v=height*.5-y*ky;
     x0=Math.min(x0,u);x1=Math.max(x1,u);y0=Math.min(y0,v);y1=Math.max(y1,v);
   }
   if(s.mirror){x0=Math.min(x0,width-x1);x1=width-x0;}
   const x=Math.max(0,Math.floor(x0)-pad),y=Math.max(0,Math.floor(y0)-pad);
   const a=Math.min(width,Math.ceil(x1)+pad)-x,b=Math.min(height,Math.ceil(y1)+pad)-y;
   if(a<=0||b<=0)return;
   const sheet=this.softCanvas ||= this.dom.createElement('canvas');
   if(sheet.width<a||sheet.height<b){
     sheet.width=Math.ceil(a/128)*128;sheet.height=Math.ceil(b/128)*128;
   }
   const m=sheet.getContext('2d');
   m.clearRect(0,0,a,b);m.save();
   m.setTransform(width/w,0,0,height/h,-x,-y);
   paintStroke(m,{...s,blend:'source-over',color:'#000000'},w,h,size);
   m.globalCompositeOperation='destination-out';
   for(const mask of masks||[])rubMask(m,mask.s,w,h,item.size);
   m.restore();m.save();m.globalCompositeOperation='source-in';
   if('filter' in m){
     m.filter='blur('+sigma+'px)';
     m.drawImage(d.canvas,x,y,a,b,0,0,a,b);
   }else{
     const small=this.softSample ||= this.dom.createElement('canvas');
     small.width=Math.max(1,Math.round(a/(2*sigma)));small.height=Math.max(1,Math.round(b/(2*sigma)));
     const sample=small.getContext('2d');sample.imageSmoothingQuality='high';
     sample.drawImage(d.canvas,x,y,a,b,0,0,small.width,small.height);
     m.drawImage(small,0,0,a,b);
   }
   m.restore();d.save();d.setTransform(1,0,0,1,0,0);
   d.drawImage(sheet,0,0,a,b,x,y,a,b);d.restore();
 }
 paintMark(item,d,s,w,h,source=d){
   if(s.blend==='sfumato')return this.soften(item,d,s,w,h);
   if((this.pigments ||= new PaintLayer(this.dom)).draw(d,s,item.canvasFormat?item.size:undefined,source))return;
   if(s.brush!=='eraser')return paintStroke(d,s,w,h,item.canvasFormat?item.size:undefined);
   if(item.transparentInk){
     d.save();d.globalCompositeOperation='destination-out';
     rubMask(d,s,w,h,item.size);d.restore();return;
   }
   if(!d.canvas||!d.drawImage)return;
   // Replace only the rubbed pixels, including the original alpha, grid and
   // woven fibres. Use device pixels for the mask, even on non-square boards.
   const {width,height}=d.canvas;
   const scratch=this.rubCanvas ||= this.dom.createElement('canvas');
   const paper=this.blankCanvas ||= this.dom.createElement('canvas');
   const key=[width,height,w,h,item.canvasFormat,item.pattern,item.backgroundColor].join('|');
   if(this.blankKey!==key){
     this.blankKey=key;
     scratch.width=paper.width=width;scratch.height=paper.height=height;
     const base=paper.getContext('2d');
     base.setTransform(width/w,0,0,height/h,0,0);this.ground(item,base,w,h);
   }
   const m=scratch.getContext('2d');
   m.clearRect(0,0,width,height);
   m.save();m.scale(width/w,height/h);rubMask(m,s,w,h,item.size);m.restore();
   d.save();d.setTransform(1,0,0,1,0,0);
   d.globalCompositeOperation='destination-out';d.drawImage(scratch,0,0);
   m.save();m.globalCompositeOperation='source-in';m.drawImage(paper,0,0);m.restore();
   d.globalCompositeOperation='lighter';d.drawImage(scratch,0,0);d.restore();
 }
 previewOpacity(board,id,opacity){
   const entry=this.nodes.get(board.id);
   if(!entry||this.previewBoard)return;
   const {boardCanvas:c,boardTexture:t}=entry.node.userData;
   const layers=this.workshop.canvasLayers(board).map(l=>l.id===id?{...l,opacity}:l);
   this.paintBoard({...board,layers},c.getContext('2d'),this.workshop.items.filter(s=>s.boardId===board.id),c.workshopLogicalWidth,c.workshopLogicalHeight);
   t.needsUpdate=true;
 }
 paintBoard(item,context,strokes,width,height,live){
   if(item.canvasFormat&&context.canvas&&context.drawImage&&(item.layers||live?.mask||strokes.some(s=>s.mask))){
     const compositor=context.canvas.isArtwork?(this.stack ||= new CanvasStack(this)):new CanvasStack(this);
     return compositor.render(item,context,strokes,width,height,live);
   }
   this.paintFlat(item,context,strokes,width,height);
 }
 paintFlat(item,context,strokes,width,height){
   this.pigments?.reset(context);
   if(item.transparentInk)context.clearRect(0,0,width,height);
   else this.ground(item,context,width,height);
   // Participants may only rub their own ink. Apply those masks to each
   // earlier mark before compositing it in the room's original draw order.
   const room=this.studio.room,personal=new Map();
   const author=s=>s.inkAuthor??(room?s.ownerId:undefined);
   strokes.forEach((s,index)=>{
    const id=author(s);
    if(s.brush!=='eraser'||id==null||room&&id===room.hostId)return;
    if(!personal.has(id))personal.set(id,[]);
    personal.get(id).push({index,s});
   });
   // A continuous brush may arrive in several packets. Composite the loaded
   // fibres once across shared endpoints rather than stamping overlapping caps.
   for(let i=0;i<strokes.length;i++){
    let s=strokes[i];
    if(s.shape==='note')continue;
    if(s.strokeGroup&&s.shape==='free'&&s.line==='solid'&&['marker','highlight','pencil','brush','oil'].includes(s.brush)){
     let joined=false;
     while(i+1<strokes.length){
      const next=strokes[i+1],end=s.points.at(-1);
      if(!!next.pressure!==!!s.pressure||!!s.mirror!==!!next.mirror||s.strokeGroup!==next.strokeGroup||s.ownerId!==next.ownerId||
         next.color!==s.color||s.width!==next.width||s.opacity!==next.opacity||s.brush!==next.brush||s.blend!==next.blend||
         next.paint?.time!==s.paint?.time||next.paint?.kind!==s.paint?.kind||
         next.line!==s.line||!end.every((v,k)=>Math.abs(v-next.points[0][k])<.0001))break;
      if(!joined){
       s={...s,points:s.points.slice(),widths:s.widths?.slice(),spread:s.spread?.slice(),pressure:s.pressure?.slice()};
       joined=true;
      }
      if(s.spread||next.spread){
       const spread=row=>row.spread||row.points.map((_,i)=>sketch.footprint(row.brush,row.pressure?.[i]));
       s.spread??=spread(s);s.spread.push(...spread(next).slice(1));
      }
      if(s.widths||next.widths){
       s.widths??=s.points.map(()=>s.width);
       s.widths.push(...(next.widths||next.points.map(()=>next.width)).slice(1));
      }
      s.points.push(...next.points.slice(1));s.pressure?.push(...next.pressure.slice(1));
      i++;
     }
    }
    if(s.brush==='eraser'&&personal.has(author(s)))continue;
    const masks=personal.get(author(s))?.filter(m=>m.index>i);
    if(s.blend==='sfumato')this.soften(item,context,s,width,height,masks);
    else if(!masks?.length||!context.canvas)this.paintMark(item,context,s,width,height);
    else{
      const sheet=this.personalInk ||= this.dom.createElement('canvas');
      if(sheet.width!==context.canvas.width||sheet.height!==context.canvas.height){
       sheet.width=context.canvas.width;sheet.height=context.canvas.height;
      }
      const layer=sheet.getContext('2d');
      layer.save();layer.scale(sheet.width/width,sheet.height/height);
      layer.clearRect(0,0,width,height);
      this.paintMark(item,layer,{...s,blend:'normal'},width,height,context);
      layer.globalCompositeOperation='destination-out';
      for(const mask of masks)rubMask(layer,mask.s,width,height,item.size);
      layer.restore();
      context.save();context.globalCompositeOperation=s.blend||'source-over';
      context.drawImage(sheet,0,0,width,height);context.restore();
    }
   }
   for(const stroke of strokes)if(stroke.shape==='note')paintStroke(context,stroke,width,height,item.canvasFormat?item.size:undefined);
 }
 visual(id,pose,leaseId,at){const entry=this.nodes.get(id);if(!entry||this.workshop.gesture&&this.workshop.gesture.id===id)return;entry.visualAt=at;entry.visualLeaseId=leaseId;entry.targetPosition.fromArray(pose.position);this.workshop.offsetStationPanel?.(entry.item,entry.targetPosition);entry.targetQuaternion.fromArray(pose.quaternion).normalize();}

 cursor(point,color='#0cc9a2',normal){
  if(!point){if(this.pointer)this.pointer.visible=false;return;}
  const w=this.workshop;
  if(!this.pointer){
   this.pointer=new THREE.Group();
   this.tip=new THREE.Mesh(new THREE.SphereBufferGeometry(1,10,8),new THREE.MeshBasicMaterial({toneMapped:false,depthTest:false,depthWrite:false}));
   this.tip.renderOrder=999;this.pointer.add(this.tip);this.group.add(this.pointer);
   this.tip.raycast=()=>{};
  }
  this.pointer.visible=true;this.pointer.position.copy(point);
  this.tip.material.color.set(color).convertSRGBToLinear();
  // Preview the nominal footprint in the tangent plane. The small centre
  // never covers the entire area being erased or sculpted.
  let ring=this.pointer.footprint;
  if(normal&&!ring){
   ring=this.pointer.footprint=new THREE.Group();
   this.pointer.add(ring);
   for(const [inner,outer,tint] of [[.945,1,0xffffff],[1,1.045,0x102935]]){
    const band=new THREE.Mesh(new THREE.RingBufferGeometry(inner,outer,64),
     new THREE.MeshBasicMaterial({color:tint,toneMapped:false,side:THREE.DoubleSide,transparent:true,opacity:.84,depthTest:false,depthWrite:false}));
    band.renderOrder=998;band.raycast=()=>{};ring.add(band);
   }
  }
  if(ring)ring.visible=!!normal;
  if(normal){
   ring.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),normal);
   ring.scale.setScalar(w.tipWidth/2);
  }
  this.tip.scale.setScalar(normal?Math.min(.0008,w.tipWidth*.15):w.meter?.active ? .007 : w.erasing ? w.tipWidth/2 :Math.min(.004,Math.max(.0015,w.width*.22)));
 }
 previewInk(stroke){
  const old=this.previewBoard;
  if(old){
   const {boardCanvas:c,boardTexture:t}=old.node.userData,d=c.getContext('2d');
   d.save();d.setTransform(1,0,0,1,0,0);
   d.globalCompositeOperation='copy';d.drawImage(this.backing,0,0);d.restore();
   if(this.draggingNote && (!stroke || stroke.note?.id!==this.draggingNote)){
    this.paintBoard(old.item,d,this.workshop.items.filter(i=>i.boardId===old.item.id),c.workshopLogicalWidth,c.workshopLogicalHeight);
    this.draggingNote=null;
   }
   t.needsUpdate=true;this.previewBoard=null;
  }
  if(this.inkMesh){this.disposeNode(this.inkMesh);this.inkMesh=null;}
  if(!stroke?.points.length)return;
  if(stroke.surface){
   this.inkMesh=new THREE.Group();
   this.group.add(this.inkMesh);
   this.ink.bind(this.inkMesh,stroke);
   return;
  }
  if(!stroke.boardId){
   if(stroke.points.length<2)return;
   this.inkMesh=spatialStroke(stroke);this.inkMesh.raycast=()=>{};
   this.group.add(this.inkMesh);return;
  }
  const entry=this.nodes.get(stroke.boardId);
  if(!entry)return;
  const {boardCanvas:c,boardTexture:t}=entry.node.userData,d=c.getContext('2d');
  if(!d?.drawImage||!d.clearRect)return;
  if(old!==entry){
   this.draggingNote=stroke.note?.id;
   // Start the first live stroke at the same resolution as the saved ink.
   if(this.prepareInk(c,d) || this.draggingNote){
    const other=this.workshop.items.filter(i=>i.boardId===entry.item.id&&i.id!==this.draggingNote);
    this.paintBoard(entry.item,d,other,c.workshopLogicalWidth,c.workshopLogicalHeight);
   }
   this.backing ||= this.dom.createElement('canvas');
   this.backing.width=c.width;this.backing.height=c.height;
   this.backing.getContext('2d',{willReadFrequently:true}).drawImage(c,0,0);
  }
  this.previewBoard=entry;
  if(entry.item.canvasFormat&&(entry.item.layers||stroke.mask||entry.painted?.some(s=>s.mask))){
    const saved=this.workshop.items.filter(s=>s.boardId===entry.item.id&&s.id!==stroke.note?.id);
    this.paintBoard(entry.item,d,saved,c.workshopLogicalWidth,c.workshopLogicalHeight,
      {...stroke,ownerId:this.studio.client.user?.id||'local'});
  }else if(stroke.brush==='eraser'&&this.studio.room||stroke.partSaved&&stroke.brush==='highlight'){
    const live={...stroke,ownerId:this.studio.client.user?.id||'local'};
    this.paintBoard(entry.item,d,[...this.workshop.items.filter(s=>s.boardId===entry.item.id),live],c.workshopLogicalWidth,c.workshopLogicalHeight);
  }else{
    this.paintMark(entry.item,d,stroke,c.workshopLogicalWidth,c.workshopLogicalHeight);
    if(stroke.brush==='eraser')for(const note of this.workshop.items){
      if(note.boardId===entry.item.id&&note.shape==='note')this.paintMark(entry.item,d,note,c.workshopLogicalWidth,c.workshopLogicalHeight);
    }
  }
  t.needsUpdate=true;
 }
  preview(points,color='#0cc9a2',depthTest=false){if(!this.previewLine&&points.length){const geometry=new THREE.BufferGeometry(),attribute=new THREE.BufferAttribute(new Float32Array(256*3),3);attribute.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('position',attribute);this.previewLine=new THREE.Line(geometry,new THREE.LineBasicMaterial({color,depthTest}));this.previewLine.userData.editorRuntimeHelper=true;this.previewLine.renderOrder=999;this.previewLine.frustumCulled=false;this.previewLine.raycast=()=>{};this.group.add(this.previewLine);}if(!this.previewLine)return;const n=Math.min(256,points.length),attribute=this.previewLine.geometry.attributes.position;this.previewLine.visible=n>0;for(let i=0;i<n;i++)attribute.setXYZ(i,...points[i]);attribute.needsUpdate=true;this.previewLine.geometry.setDrawRange(0,n);this.previewLine.material.color.set(color);this.previewLine.material.depthTest=depthTest;}

 // Pick a real monitor in the current scene. The drawer hides its iframe,
 // so use the scene nodes rather than looking for a visible DOM element.
 recordingTarget() {
  let target, nearest = Infinity;
  const camera = this.studio.ctx.camera;
  if (!camera) return null;
  let eye, point;
  for (const entry of this.nodes.values()) {
   const {item, node, bar} = entry;
   if (item.kind !== 'browser' || item.type !== 'youtube' || bar?.mode === 'closed' ||
       bar?.mode === 'minimized' || node.userData.browserPresentationActive ||
       !node.userData.browserPanel || this.videos.has(item.id)) continue;
   let part = node;
   while (part && part.visible) part = part.parent;
   if (part) continue;
   eye ??= camera.getWorldPosition(new THREE.Vector3());
   point ??= new THREE.Vector3();
   const distance = node.userData.browserPanel.getWorldPosition(point).distanceToSquared(eye);
   if (distance < nearest) { target = entry; nearest = distance; }
  }
  return target || null;
 }

 // A private texture for this take only. Never mutate or publish the room's URL,
 // file, playback state or clock. Releasing it brings the original iframe back.
 recordingClip(target, file) {
  if (!target || this.recordingTarget() !== target || this.videos.size >= 2) return null;
  const id = target.item.id;
  const entry = this.ensureVideo(target.item, file);
  return {video:entry.video, release:()=>{ if (this.videos.get(id) === entry) this.stopVideo(id); }};
 }

 ensureVideo(item, file) {
  if (!file && item.type !== 'video') return null;
  if (this.videos.has(item.id)) return this.videos.get(item.id);
  if (this.videos.size >= 2) this.stopVideo(this.videos.keys().next().value);
  const video = this.dom.createElement('video');
  video.className = 'studio-room-video-source';
  video.crossOrigin = 'anonymous'; video.playsInline = true; video.preload = 'metadata';
  video.setAttribute('playsinline', '');
  const local = file ? this.dom.defaultView.URL.createObjectURL(file) : null;
  if (local) { video.muted = true; video.preload = 'auto'; }
  video.src = local || (item.asset ? new URL(item.asset, this.dom.baseURI || 'http://localhost/workspace/').href : item.url);
  const map = new THREE.VideoTexture(video);
  map.encoding = THREE.sRGBEncoding; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;
  const entry = {video, map, local, playback: local ? null : new WorkshopVideoPlayback(this.workshop, item, video), immersive: Boolean(this.studio.ctx.vrMode)};
  this.videos.set(item.id, entry);
  if (!local) video.addEventListener('error', () => {
   if (this.videos.get(item.id) === entry) this.studio.message('Este video no se puede mostrar en 3D. Comparte su pestaña desde un PC.');
  });
  this.dom.body.appendChild(video);
  return entry;
 }

 async playVideo(item) {
  const entry = this.ensureVideo(item);
  if (!entry) return;
  if (this.workshop.roomId && !this.workshop.canControlVideo(item)) return entry.playback.activate();
  try { await entry.video.play(); } catch (error) { if (this.videos.get(item.id) === entry) throw error; }
 }

 async activateVideo(item) {
  if (this.workshop.roomId && !this.workshop.canControlVideo(item) && !item.playback?.playing) return;
  return this.ensureVideo(item)?.playback.activate();
 }

 stopVideo(id) {
  const entry = this.videos.get(id);
  if (!entry) return;
  const node = this.nodes.get(id)?.node;
  if (node?.parent) {
   const panel = node.userData.browserPanel;
   panel.material.map = node.userData.browserHomeMap;
   panel.material.needsUpdate = true;
   panel.scale.set(1,1,1);
  }
  entry.playback?.dispose();
  entry.video.pause();
  entry.video.removeAttribute('src');
  entry.video.load();
  entry.video.remove();
  entry.map.dispose();
  this.videos.delete(id);
  if (entry.local) this.dom.defaultView.URL.revokeObjectURL(entry.local);
 }
 disposeNode(node){this.ink.layers.delete(node);const geometries=new Set(),materials=new Set(),maps=new Set();const inside=o=>{for(;o;o=o.parent)if(o===node)return true;return false;};this.controls=this.controls.filter(o=>!inside(o));node.traverse(o=>{this.billboards.delete(o);if(o.geometry)geometries.add(o.geometry);if(o.userData.browserHomeMap)maps.add(o.userData.browserHomeMap);for(const m of [].concat(o.material||[])){if(m.map)maps.add(m.map);materials.add(m);}});maps.forEach(map=>{if(!this.borrowedMaps.has(map)&&!Array.from(this.videos.values()).some(v=>v.map===map))map.dispose();});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());if(node.parent)node.parent.remove(node);}
 remove(id){if(this.workshop.localPresentation?.targetPanelId===id)this.workshop.localPresentation.stop();const entry=this.nodes.get(id);if(entry){if(this.workshop.monitorAddress?.id===id)this.workshop.monitorAddress.close();entry.active=false;entry.deck?.reset();if(entry.grip?.gesture)entry.grip.end(entry.grip.gesture.input,true);if(entry.node.parent)entry.node.parent.remove(entry.node);this.disposeNode(entry.node);this.stopVideo(id);this.nodes.delete(id);}}
 // Apply a handoff before the next pointer event, even between frames.
 syncBenches(){
  for(const {bench} of this.nodes.values()){
   if(bench)showBench(bench,this.workshop.meter.active,this.workshop.meterEnabled!==false);
  }
 }
 tick() {
  const studio = this.studio, now = performance.now(), editing = studio.editor.active;
  const dt = this.lastTick ? Math.min(.1, Math.max(0, (now - this.lastTick) / 1000)) : 1 / 60;
  this.lastTick = now;
  this.group.visible = !editing;
  const scene = studio.ctx.scene || studio.editor.root;
  if (scene && this.group.parent !== scene) scene.add(this.group);
  this.ink.tick();
  const alpha = 1 - Math.exp(-22 * dt), immersive = studio.ctx.vrMode;
  const addressEditor = this.workshop.monitorAddress;
  if (addressEditor?.mesh) {
   const target = this.nodes.get(addressEditor.id);
   if (!immersive || this.workshop.inputBlocked || studio.ctx.voicePanelOpen || !(addressEditor.note?this.workshop.canDrawBoard(addressEditor.id):this.workshop.canSetAddress(target?.item)) ||
       target.bar && target.bar.mode !== 'open') addressEditor.close();
  }
  if (!immersive) for (const [id, entry] of this.videos) if (entry.immersive) this.stopVideo(id);
  for (const [id, entry] of this.nodes) {
   if(entry.item.surface)continue;
   if(entry.item.canvasFormat&&!this.workshop.roomId)entry.node.visible=this.workshop.mode!=='pen3d';
   entry.bar?.setView(true, !editing && !(entry.deck && studio.ctx.lobbyMeeting?.seat));
   if (entry.address) entry.address.visible = editing ? Boolean(entry.surface)
    : (!entry.bar || entry.bar.mode === 'open') && this.workshop.canSetAddress(entry.item);
   entry.deck?.tick(entry,editing);
   if (entry.boardTools?.length) {
    const show = (!entry.deck || entry.deck.mode==='board') && (entry.bar.mode === 'open' || editing) && this.workshop.editable !== false;
    const clear = show && this.workshop.canClearBoard?.(id) !== false;
    const expanded=this.workshop.paletteBoard===id;
    for (const tool of entry.boardTools) {
     const key=tool.userData.sketchSetting, action=tool.userData.workshopAction;
     const held=this.workshop.xrTools;
     const picked=immersive&&held?.held?.visible&&tool.userData.sketchTool===held.kind&&this.workshop.selectedId===id;
     const allowed=action==='tape'?this.workshop.meterEnabled!==false:this.workshop.sketchEnabled!==false;
     tool.visible=show && allowed && !picked && (key?expanded:!expanded && (action!=='clear'||clear));
     if(!tool.visible||!key)continue;
     const label=this.workshop.settingLabel(key);
     const ink=this.workshop.shape==='note'?this.workshop.paper:this.workshop.color;
     const value=key==='color'?ink:label;
     if(tool.userData.value===value)continue;
     tool.userData.value=value;
     const map=tool.material.map, c=map.image,d=c.getContext('2d'),height=c.workshopLogicalHeight;
     spatialPanel.paint(d,256,height,{radius:height*.34,fill:key==='color'?ink:'#15343c'});
     d.fillStyle=key==='color'?surfaces.foregroundColor(ink):'#e7fffa';
     d.font='600 26px Arial';d.textBaseline='middle';d.textAlign='center';
     d.fillText(label,128,height/2,234);map.needsUpdate=true;
    }
   }
   if(entry.bench)showBench(entry.bench,this.workshop.meter.active,this.workshop.meterEnabled!==false);
   if (entry.surface) this.applyProjectPose(entry, entry.surface);
   else if (this.workshop.gesture?.id !== id) {
    entry.node.position.lerp(entry.targetPosition, alpha);
    entry.node.quaternion.slerp(entry.targetQuaternion, alpha);
   }
   if (immersive && entry.item.type === 'video' && entry.bar?.mode !== 'closed' && !this.videos.has(id)) {
    if (this.videos.size >= 2 && entry.item.playback?.playing) {
     const idle = [...this.videos.keys()].find(key => !this.nodes.get(key)?.item.playback?.playing);
     if (idle) this.stopVideo(idle);
    }
    if (this.videos.size < 2) this.ensureVideo(entry.item);
   }
   if (entry.item.kind === 'browser' && !this.videos.has(id)) {
    const presentation = studio.room ? studio.roomPresentation : this.workshop.localPresentation || studio.roomPresentation, home = entry.node.userData.browserHomeMap;
    const element = presentation?.element;
    const ready = element && !element.error && element.readyState >= 2 && element.videoWidth > 0 && element.videoHeight > 0;
    const slides = !studio.room && id===surfaces.lobbyScreenId && this.slideDeck?.texture;
    const map = slides || presentation?.targetPanelId === id && ready && presentation.videoTexture || home;
    entry.node.userData.browserPresentationActive = map !== home;
    if (map !== home) this.borrowedMaps.add(map);
    const panel = entry.node.userData.browserPanel;
    if (panel.material.map !== map) { panel.material.map = map; panel.material.needsUpdate = true; }
    if (!slides && map !== home) {
     const aspect = element.videoWidth / element.videoHeight, screenAspect = 16 / 9;
     panel.scale.set(Math.min(1, aspect / screenAspect), Math.min(1, screenAspect / aspect), 1);
    } else panel.scale.set(1, 1, 1);
   }
  }
  const xr = studio.ctx.renderer?.xr;
  const camera = studio.ctx.vrMode && xr?.getCamera ? xr.getCamera(studio.ctx.camera) : studio.ctx.camera;
  if (camera) {
   camera.getWorldQuaternion(this.headQuaternion);
   for (const label of this.billboards) label.quaternion.copy(label.parent.getWorldQuaternion(this.parentQuaternion).inverse().multiply(this.headQuaternion));
  }
  for (const [id, entry] of this.videos) {
   const node = this.nodes.get(id);
   if (!node) continue;
   entry.playback?.sync(node.item, now);
   const panel = node.node.userData.browserPanel;
   if (entry.video.error && panel.material.map === entry.map) {
    panel.material.map = node.node.userData.browserHomeMap;
    panel.material.needsUpdate = true;
    panel.scale.set(1,1,1);
   }
   if (entry.video.error || !entry.video.videoWidth || !entry.video.videoHeight ||
    entry.video.readyState < 2 || (!entry.local && entry.video.paused && entry.video.currentTime === 0)) continue;
   if (panel.material.map !== entry.map) { panel.material.map = entry.map; panel.material.needsUpdate = true; }
   const aspect = entry.video.videoWidth / entry.video.videoHeight;
   panel.scale.set(Math.min(1, aspect / (16 / 9)), Math.min(1, (16 / 9) / aspect), 1);
  }
 }

 releasePaper(){
  this.blankKey=null;
  this.softSample=this.softCanvas=this.blankCanvas=this.rubCanvas=this.personalInk=null;
 }
 clear(){this.releasePaper();this.previewInk(null);this.ink.clear();this.backing=null;this.stack=null;if(this.previewLine){this.disposeNode(this.previewLine);this.previewLine=null;}this.lastTick=0;if(this.pointer){this.disposeNode(this.pointer);this.pointer=null;this.tip=null;}for(const id of [...this.nodes.keys()])this.remove(id);if(this.group.parent)this.group.parent.remove(this.group);}
 dispose(){this.clear();}
}
