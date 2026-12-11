import * as THREE from 'three';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';
export default class WorkshopView{
 constructor(workshop){this.workshop=workshop;this.studio=workshop.studio;this.dom=workshop.dom;this.group=new THREE.Group();this.group.name='Taller compartido';this.group.userData.editorRuntimeHelper=true;this.nodes=new Map();this.videos=new Map();this.billboards=new Set();this.borrowedMaps=new WeakSet();this.controls=[];this.headQuaternion=new THREE.Quaternion();this.parentQuaternion=new THREE.Quaternion();}
 static resourcePreview(kind,label,dom=document){
  const view=new WorkshopView({dom,studio:{ctx:{}},moving:new Map(),guideLabel:'Guía'});
  const item={id:'preview',kind,label,color:'#1268b5',position:[0,0,0],quaternion:[0,0,0,1],stationSlot:kind,type:'home',startUrl:'smarttwin://start'};
  view.sync([item]);
  const {node}=view.nodes.get(item.id);
  view.group.remove(node);
  node.traverse(part => { delete part.userData.editorRuntimeHelper; });
  return node;
 }
 canvas(width=1024,height=600){
  const c=this.dom.createElement('canvas');c.width=Math.pow(2,Math.floor(Math.log2(width)));c.height=Math.pow(2,Math.floor(Math.log2(height)));c.workshopLogicalWidth=width;c.workshopLogicalHeight=height;
  const d=c.getContext('2d');if(d&&d.setTransform)d.setTransform(c.width/width,0,0,c.height/height,0,0);return c;
 }
 texture(canvas){const t=new THREE.CanvasTexture(canvas);t.encoding=THREE.sRGBEncoding;t.generateMipmaps=true;t.minFilter=THREE.LinearMipmapLinearFilter;const caps=this.studio.ctx&&this.studio.ctx.renderer&&this.studio.ctx.renderer.capabilities;t.anisotropy=Math.min(4,caps&&caps.getMaxAnisotropy?caps.getMaxAnisotropy():1);return t;}
 label(text,width=2.4,height=.24,pixels=1024,color){const c=this.canvas(pixels,Math.max(48,Math.round(pixels*height/width))),d=c.getContext('2d'),logicalHeight=c.workshopLogicalHeight;if(d){spatialPanel.paint(d,pixels,logicalHeight,{radius:logicalHeight*.34,fill:color?color+'e8':'rgba(30,44,63,.88)'});d.fillStyle=color||'#f1f7ff';d.font='600 '+Math.max(26,Math.round(pixels*.035))+'px Arial';d.textBaseline='middle';d.textAlign='center';if(!color)d.fillText(text,pixels/2,logicalHeight/2,pixels*.92);}const map=this.texture(c),material=spatialPanel.material(map,{side:THREE.DoubleSide});return new THREE.Mesh(spatialPanel.geometry(width,height,height*.28),material);}
 block(parent,size,position,color='#294a52'){const mesh=new THREE.Mesh(new THREE.BoxBufferGeometry(...size),new THREE.MeshStandardMaterial({color,roughness:.65,metalness:.12}));mesh.position.fromArray(position);parent.add(mesh);return mesh;}
 button(parent,id,action,title,x,y,width=.52,color){const face=this.label(title,width,.15,256,color);face.position.set(x,y,.115);face.userData.workshopAction=action;face.userData.workshopId=id;parent.add(face);this.controls.push(face);return face;}
 tools(node,item) {
  const tools=[['draw','Pizarra','#1268b5'],['pen3d','Marcador 3D','#bd63c5'],['erase','Borrador','#557b77'],['select','Terminar','#294a52']];
  const propY = -.76, paletteY = -1.10;
  tools.forEach(([action,title,color],i)=>{
   const x=-.9+i*.6;
   this.button(node,item.id,action,title,x,-.92,.54);
   if(i<2){
    const pen=new THREE.Mesh(new THREE.CylinderBufferGeometry(.009,.012,.17,10),new THREE.MeshStandardMaterial({color,roughness:.45}));
    pen.rotation.x=Math.PI/2;pen.position.set(x,propY,.08);pen.userData.workshopAction=action;node.add(pen);
    this.block(node,[.025,.025,.045],[x,propY,.16],color).userData.workshopAction=action;
   }else this.block(node,[.14,.035,.07],[x,propY,.08],color).userData.workshopAction=action;
  });
  ['#1268b5','#e14343','#239866','#222222','#bd63c5','#e4a329'].forEach((color,i)=>this.button(node,item.id,'color:'+color,'●',-.99+i*.23,paletteY,.19,color));
  this.button(node,item.id,'undo-stroke','Deshacer',.57,paletteY,.4);
  this.button(node,item.id,'clear','Limpiar',1.02,paletteY,.4);
 }
 browserFace(item){const c=this.canvas(1024,576),d=c.getContext('2d');if(d){spatialPanel.paint(d,1024,576);d.textAlign='left';d.fillStyle='#a7e9dc';d.font='600 19px Arial';d.fillText('SMART-TWIN  /  ESPACIO DE TRABAJO',48,54);d.textAlign='center';d.fillStyle='#f4f8ff';d.font='600 46px Arial';d.fillText(item.type==='home'?'Tu ventana al mundo':item.type==='youtube'?'YouTube':item.type==='video'?'Video en el monitor':'Navegador web',512,170,920);d.fillStyle='#c5d3e4';d.font='28px Arial';d.fillText(item.type==='home'?'Web, videos y presentaciones en tu espacio':item.asset?'Gu\u00eda del escenario':new URL(item.url).hostname,512,238,920);d.font='24px Arial';d.fillText('Pulsa USAR MONITOR para comenzar',512,330,920);d.fillText('Los controles est\u00e1n debajo de la pantalla',512,373,920);['Explora la web','Reproduce videos','Comparte tu PC'].forEach((text,i)=>{spatialPanel.round(d,48+i*315,437,298,70,24,'rgba(238,246,255,.075)','rgba(238,246,255,.18)');d.fillStyle='#e9f5ff';d.font='500 23px Arial';d.fillText(text,197+i*315,481,276);});}return new THREE.Mesh(spatialPanel.geometry(2.4,1.35,.075),spatialPanel.material(this.texture(c),{side:THREE.DoubleSide}));}
 identify(node,id){node.traverse(o=>{Object.assign(o.userData,{editorRuntimeHelper:true,editorNonCollidable:true,workshopId:id});});}
 build(item){const node=new THREE.Group();node.name=item.label||({board:'Pizarra',module:'Módulo',stroke:'Trazo 3D',measure:'Medición',browser:'Navegador'})[item.kind];
  if(item.kind==='module'){const material=new THREE.MeshStandardMaterial({color:item.color,roughness:.65,metalness:.05});material.color.convertSRGBToLinear();node.add(new THREE.Mesh(new THREE.BoxBufferGeometry(...item.size),material));}
  if(item.kind==='board'){const canvas=this.canvas(),texture=this.texture(canvas);const surface=new THREE.Mesh(spatialPanel.geometry(2.4,1.4,.075),spatialPanel.material(texture,{side:THREE.DoubleSide}));surface.position.z=.037;surface.userData.workshopBoard=true;node.add(surface);node.userData.boardCanvas=canvas;node.userData.boardTexture=texture;if(item.stationSlot||this.workshop.projectSurfaces?.has(item.id))this.tools(node,item);}
  if(item.kind==='stroke'&&!item.boardId){const points=item.points.map(p=>new THREE.Vector3().fromArray(p));node.add(new THREE.Mesh(new THREE.TubeBufferGeometry(new THREE.CatmullRomCurve3(points),Math.min(256,Math.max(2,points.length*2)),item.width/2,4,false),new THREE.MeshBasicMaterial({color:item.color,toneMapped:false})));}
  if(item.kind==='measure'){const points=item.points.map(p=>new THREE.Vector3().fromArray(p));if(item.area)points.push(points[0].clone());node.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),new THREE.LineBasicMaterial({color:item.color})));for(const p of points){const dot=new THREE.Mesh(new THREE.SphereBufferGeometry(.018,6,4),new THREE.MeshBasicMaterial({color:item.color}));dot.position.copy(p);node.add(dot);}const text=item.area?item.metrics.area.toFixed(3)+' m² · perímetro '+item.metrics.length.toFixed(3)+' m':item.metrics.length.toFixed(3)+' m',tag=this.label(text,1,.16);tag.position.copy(points.reduce((v,p)=>v.add(p),new THREE.Vector3()).multiplyScalar(1/points.length));tag.position.y+=.12;tag.userData.workshopBillboard=true;tag.raycast=()=>{};node.add(tag);}
  if(item.kind==='browser'){
   const panel=this.browserFace(item), controlsY=-.81;
   panel.position.z=.045;panel.userData.workshopBrowserScreen=true;node.add(panel);node.userData.browserPanel=panel;node.userData.browserHomeMap=panel.material.map;
   this.button(node,item.id,'browser','Usar monitor',-.88,controlsY,.54);
   this.button(node,item.id,'web-address','Dirección',-.3,controlsY,.5);
   this.button(node,item.id,item.startUrl?'home':'tutorial',item.startUrl?'Inicio':this.workshop.guideLabel,.29,controlsY,.5);
   this.button(node,item.id,'share','Compartir PC',.88,controlsY,.54);
  }
  const panel = ['board','browser'].includes(item.kind) ? this.panelFrame(node,item) : {};
  this.identify(node,item.id);node.traverse(o=>{if(o.userData.workshopBillboard)this.billboards.add(o);});this.nodes.set(item.id,{node,...panel,revision:item.revision,item,targetPosition:new THREE.Vector3().fromArray(item.position),targetQuaternion:new THREE.Quaternion().fromArray(item.quaternion).normalize()});this.group.add(node);return node;
 }
 panelFrame(node, item) {
  const frame = new spatialPanel.SpatialPanelFrame();
  frame.name = 'WorkshopPanelFrame';
  for (const part of node.children.slice()) frame.add(part);
  node.add(frame);
  const name = item.label || (item.kind === 'board' ? 'Pizarra' : 'Monitor web');
  const title = this.label(name,1.39,.146,512);
  title.position.set(-.505,.825,.115);
  title.userData.workshopAction = 'panel-move';
  title.userData.spatialPanelHandle = {kind:'move'};
  frame.add(title);
  this.controls.push(title);
  const surface = node.userData.browserPanel || frame.children.find(part => part.userData.workshopBoard);
  const resizeMarks = this.addCornerGrips(surface, item.kind);
  const bar = new spatialPanel.SpatialPanelBar({document:this.dom,frame,faces:[surface],content:frame.children.slice(),
   title:name,width:.96,height:.146,x:.72,y:title.position.y,z:title.position.z});
  this.controls.push(...bar.planes);
  return {frame,grip:new spatialPanel.SpatialPanelGrip(frame),planes:[title,surface,...bar.planes],resizeMarks,bar,active:true};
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
  if (entry.surface === surface && entry.ownerMatrix.equals(owner.matrixWorld)) return;
  entry.surface = surface;
  entry.ownerMatrix = (entry.ownerMatrix || new THREE.Matrix4()).copy(owner.matrixWorld);
  const position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
  owner.matrixWorld.decompose(position, rotation, scale);
  rotation.normalize();
  position.add(new THREE.Vector3(config.offsetX, config.offsetY, config.offsetZ).applyQuaternion(rotation));
  rotation.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(config.pitch * Math.PI / 180, config.yaw * Math.PI / 180, 0, 'YXZ')));
  if (!scaleWithOwner) scale.set(1, 1, 1);
  scale.multiplyScalar(config.width / 2.4);
  // Compensate for wall/equipment size while keeping the panel attached to its actor.
  node.matrix.compose(position, rotation, scale).premultiply(new THREE.Matrix4().getInverse(owner.matrixWorld));
  node.matrixWorldNeedsUpdate = true;
 }
 sync(items,snap=false){const ids=new Set(items.map(v=>v.id));for(const [id]of this.nodes)if(!ids.has(id))this.remove(id);const now=performance.now();
  for(const item of items){let entry=this.nodes.get(item.id), priorPanel;if(entry&&(entry.item.label!==item.label||item.kind==='browser'&&entry.item.url!==item.url)){priorPanel=entry;this.remove(item.id);entry=null;}const fresh=!entry;if(!entry){this.build(item);entry=this.nodes.get(item.id);if(priorPanel?.frame&&entry.frame){entry.frame.position.copy(priorPanel.frame.position);entry.frame.quaternion.copy(priorPanel.frame.quaternion);entry.frame.scale.copy(priorPanel.frame.scale);entry.bar.setMode(priorPanel.bar.mode);}}entry.item=item;entry.revision=item.revision;const surface=this.workshop.projectSurfaces?.get(item.id);if(surface){this.applyProjectPose(entry,surface);continue;}const drag=this.workshop.gesture,lease=this.workshop.moving.get(item.id),visual=entry.visualAt&&now-entry.visualAt<500&&lease&&lease.leaseId===entry.visualLeaseId;if(!visual||snap){entry.targetPosition.fromArray(item.position);this.workshop.offsetStationPanel?.(item,entry.targetPosition);entry.targetQuaternion.fromArray(item.quaternion).normalize();}if(!drag||drag.id!==item.id){if(fresh||snap||!this.workshop.roomId||entry.node.position.distanceToSquared(entry.targetPosition)>9){entry.node.position.copy(entry.targetPosition);entry.node.quaternion.copy(entry.targetQuaternion);}}entry.node.visible=!(item.kind==='stroke'&&item.boardId);}
  const byBoard=new Map();for(const stroke of items)if(stroke.boardId){if(!byBoard.has(stroke.boardId))byBoard.set(stroke.boardId,[]);byBoard.get(stroke.boardId).push(stroke);}
  for(const item of items)if(item.kind==='board'){const entry=this.nodes.get(item.id),canvas=entry.node.userData.boardCanvas,d=canvas.getContext('2d');if(!d)continue;const width=canvas.workshopLogicalWidth,height=canvas.workshopLogicalHeight,strokes=byBoard.get(item.id)||[],signature=strokes.map(v=>v.id+':'+v.revision).join('|');if(entry.signature===signature)continue;entry.signature=signature;spatialPanel.paint(d,width,height,{fill:'rgba(244,249,251,.92)',stroke:'rgba(255,255,255,.7)'});d.lineCap='round';d.lineJoin='round';for(const stroke of strokes){d.strokeStyle=stroke.color;d.lineWidth=stroke.width/2.4*width;d.beginPath();stroke.points.forEach((p,i)=>d[i?'lineTo':'moveTo']((p[0]/2.4+.5)*width,(.5-p[1]/1.4)*height));d.stroke();}entry.node.userData.boardTexture.needsUpdate=true;}
 }
 visual(id,pose,leaseId,at){const entry=this.nodes.get(id);if(!entry||this.workshop.gesture&&this.workshop.gesture.id===id)return;entry.visualAt=at;entry.visualLeaseId=leaseId;entry.targetPosition.fromArray(pose.position);this.workshop.offsetStationPanel?.(entry.item,entry.targetPosition);entry.targetQuaternion.fromArray(pose.quaternion).normalize();}

 cursor(point,direction,pen=false,color='#0cc9a2'){if(!point){if(this.pointer)this.pointer.visible=false;return;}if(!this.pointer){this.pointer=new THREE.Group();this.tip=new THREE.Mesh(new THREE.SphereBufferGeometry(.009,8,6),new THREE.MeshBasicMaterial({color,toneMapped:false,depthTest:false}));this.pen=new THREE.Mesh(new THREE.CylinderBufferGeometry(.006,.008,.09,8),new THREE.MeshStandardMaterial({color:'#264552',roughness:.55}));this.pen.rotation.x=Math.PI/2;this.pen.position.z=.05;this.pointer.add(this.tip,this.pen);this.pointer.traverse(o=>{Object.assign(o.userData,{editorRuntimeHelper:true,editorNonCollidable:true});o.raycast=()=>{};});this.tip.renderOrder=999;this.group.add(this.pointer);}this.pointer.visible=true;this.pointer.position.copy(point);if(direction)this.pointer.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),direction);this.tip.material.color.set(color);this.pen.visible=pen;}
 preview(points,color='#0cc9a2'){if(!this.previewLine&&points.length){const geometry=new THREE.BufferGeometry(),attribute=new THREE.BufferAttribute(new Float32Array(256*3),3);attribute.setUsage(THREE.DynamicDrawUsage);geometry.setAttribute('position',attribute);this.previewLine=new THREE.Line(geometry,new THREE.LineBasicMaterial({color,depthTest:false}));this.previewLine.userData.editorRuntimeHelper=true;this.previewLine.renderOrder=999;this.previewLine.frustumCulled=false;this.previewLine.raycast=()=>{};this.group.add(this.previewLine);}if(!this.previewLine)return;const n=Math.min(256,points.length),attribute=this.previewLine.geometry.attributes.position;this.previewLine.visible=n>0;for(let i=0;i<n;i++)attribute.setXYZ(i,...points[i]);attribute.needsUpdate=true;this.previewLine.geometry.setDrawRange(0,n);this.previewLine.material.color.set(color);}

 async playVideo(item){if(item.type!=='video')return;let entry=this.videos.get(item.id);if(!entry){if(this.videos.size>=2)this.stopVideo(this.videos.keys().next().value);const video=this.dom.createElement('video');video.className='studio-room-video-source';video.crossOrigin='anonymous';video.playsInline=true;video.setAttribute('playsinline','');video.preload='none';video.src=item.asset?new URL(item.asset,this.dom.baseURI||'http://localhost/workspace/').href:item.url;this.dom.body.appendChild(video);const map=new THREE.VideoTexture(video);map.encoding=THREE.sRGBEncoding;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;entry={video,map};this.videos.set(item.id,entry);video.addEventListener('error',()=>{if(this.videos.get(item.id)===entry)this.studio.message('El video no permite esta reproducción. Abre su sitio y comparte la pestaña desde el PC.');});}const panel=this.nodes.get(item.id).node.userData.browserPanel;if(panel.material.map!==entry.map){panel.material.map=entry.map;panel.material.needsUpdate=true;}try{await entry.video.play();}catch(error){if(this.videos.get(item.id)===entry)throw error;}}
 stopVideo(id){const e=this.videos.get(id);if(e){const entry=this.nodes.get(id);if(entry&&entry.node.parent){const panel=entry.node.userData.browserPanel;panel.material.map=entry.node.userData.browserHomeMap;panel.material.needsUpdate=true;panel.scale.set(1,1,1);}e.video.pause();e.video.removeAttribute('src');e.video.load();e.video.remove();e.map.dispose();this.videos.delete(id);}}
 disposeNode(node){const geometries=new Set(),materials=new Set(),maps=new Set();const inside=o=>{for(;o;o=o.parent)if(o===node)return true;return false;};this.controls=this.controls.filter(o=>!inside(o));node.traverse(o=>{this.billboards.delete(o);if(o.geometry)geometries.add(o.geometry);if(o.userData.browserHomeMap)maps.add(o.userData.browserHomeMap);for(const m of [].concat(o.material||[])){if(m.map)maps.add(m.map);materials.add(m);}});maps.forEach(map=>{if(!this.borrowedMaps.has(map)&&!Array.from(this.videos.values()).some(v=>v.map===map))map.dispose();});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());if(node.parent)node.parent.remove(node);}
 remove(id){const entry=this.nodes.get(id);if(entry){entry.active=false;if(entry.grip?.gesture)entry.grip.end(entry.grip.gesture.input,true);if(entry.node.parent)entry.node.parent.remove(entry.node);this.disposeNode(entry.node);this.stopVideo(id);this.nodes.delete(id);}}
 tick() {
  const studio = this.studio, now = performance.now(), editing = studio.editor.active;
  const dt = this.lastTick ? Math.min(.1, Math.max(0, (now - this.lastTick) / 1000)) : 1 / 60;
  this.lastTick = now;
  const showStation = editing && this.workshop.showStationInEditor === true && this.workshop.factoryStation;
  this.group.visible = !editing || Boolean(showStation);
  const scene = studio.ctx.scene || studio.editor.root;
  if (scene && this.group.parent !== scene) scene.add(this.group);
  const alpha = 1 - Math.exp(-22 * dt);
  for (const [id, entry] of this.nodes) {
   entry.bar?.setView(true, !editing);
   if (entry.surface) this.applyProjectPose(entry, entry.surface);
   else if (this.workshop.gesture?.id !== id) {
    entry.node.position.lerp(entry.targetPosition, alpha);
    entry.node.quaternion.slerp(entry.targetQuaternion, alpha);
   }
   if (this.workshop.showStationInEditor && !entry.surface) {
    if (editing) entry.node.visible = Boolean(showStation && entry.item.stationSlot === 'board');
    else entry.node.visible = !(entry.item.kind === 'stroke' && entry.item.boardId);
   }
   if (entry.item.kind === 'browser' && !this.videos.has(id)) {
    const presentation = studio.roomPresentation, home = entry.node.userData.browserHomeMap;
    const map = entry.item.type === 'home' && presentation?.element?.readyState >= 2 && presentation.videoTexture || home;
    if (map !== home) this.borrowedMaps.add(map);
    const panel = entry.node.userData.browserPanel;
    if (panel.material.map !== map) { panel.material.map = map; panel.material.needsUpdate = true; }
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
   if (!node || !entry.video.videoWidth) continue;
   const aspect = entry.video.videoWidth / entry.video.videoHeight;
   node.node.userData.browserPanel.scale.set(Math.min(1, aspect / 1.7778), Math.min(1, 1.7778 / aspect), 1);
  }
 }

 clear(){if(this.previewLine){this.disposeNode(this.previewLine);this.previewLine=null;}this.lastTick=0;if(this.pointer){this.disposeNode(this.pointer);this.pointer=null;this.tip=null;this.pen=null;}for(const id of [...this.nodes.keys()])this.remove(id);if(this.group.parent)this.group.parent.remove(this.group);}
 dispose(){this.clear();}
}
