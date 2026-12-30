import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three'),{RoomWorkshop,XRWristConsole,workshopSchema:schema}=require('../support/load-room-presence.cjs');
const behaviorSchema=require('../../modules/logistica-industrial/contracts/behaviors.js');
const {default:WorkshopBrowserSurface,monitorTransform}=require('../../packages/tools/collaboration/src/WorkshopBrowserSurface.js');
const WorkshopVideoPlayback=require('../../packages/tools/collaboration/src/WorkshopVideoPlayback.js').default;
const panels=require('../../packages/render-three/src/SpatialPanel.cjs');
const {hitHandle}=panels;
const infoMessageCard=require('../../packages/render-three/src/InfoMessageCard.cjs');
const occlusion=require('../../packages/render-three/src/PanelOcclusion.cjs');
const flush=async()=>{for(let n=0;n<12;n++)await Promise.resolve();};
function fixture(){
 const canvases=[],dom={createElement(tag){assert.equal(tag,'canvas');const canvas={width:0,height:0,strokes:0,labels:[]},drawing={save(){},restore(){},translate(){},scale(){},measureText(value){return{width:value.length*8};},fillRect(){},strokeRect(){},fillText(text){canvas.labels.push(text);},beginPath(){},moveTo(){},lineTo(){},arc(){},fill(){canvas.strokes++;},stroke(){canvas.strokes++;}};canvas.getContext=()=>drawing;canvases.push(canvas);return canvas;}},storage=new Map(),scene=new THREE.Scene(),root=new THREE.Group(),camera=new THREE.PerspectiveCamera(),controller=new THREE.Group(),rayContext=new THREE.Group();rayContext.name='raycasterContext';controller.add(rayContext);controller.position.set(0,1.6,0);camera.position.set(0,1.6,1);scene.add(root,camera,controller);scene.updateMatrixWorld(true);const states={},ray={states,controllers:[{controller,enabled:true,inputSource:{handedness:'left'}}],addState(name,state){states[name]=state;},activateState(){},deactivateState(){},cancelSelect(){},clearHover(){}},studio={ctx:{scene,camera,raycontrol:ray,document:dom,handedness:'right'},client:{user:{id:'me'}},editor:{root,currentProject:{id:'project'},roomId:'hall'},room:null,pose:()=>({position:[0,1.6,0],quaternion:[0,0,0,1]}),message(text){this.lastMessage=text;},guard:async fn=>fn(),immersiveMenu:{open(){},dirty:false},roomMedia:{muted:true,deafened:false,microphone:async()=>{},listen:async()=>{}}};const w=studio.workshop=new RoomWorkshop(studio,{document:dom,storage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}});w.tick();return{w,studio,dom,scene,root,controller,ray,canvases,storage};
}
test('measurement uses world meters, planar polygon area and rejects crossings, degenerate and non-planar areas',()=>{
 assert.equal(schema.metrics([[0,0,0],[3,4,0]]).length,5);assert.deepEqual(schema.metrics([[0,0,0],[4,0,0],[4,0,3],[0,0,3]],true),{length:14,area:12});assert.throws(()=>schema.metrics([[0,0,0],[1,0,0],[2,0,0]],true));assert.throws(()=>schema.metrics([[0,0,0],[2,2,0],[0,3,0],[3,0,0]],true));assert.throws(()=>schema.metrics([[0,0,0],[1,0,0],[1,1,0],[0,1,.1]],true));assert.throws(()=>schema.webSource('data:text/html,hello'));assert.equal(schema.webSource('https://example.com/movie.mp4').type,'video');
});

test('the monitor projection follows the exact face through camera motion and rejects a face crossing the near plane',()=>{
 const camera = new THREE.PerspectiveCamera(55, 1.6, .05, 100);
 const panel = new THREE.Object3D(), viewport = {width: 1280, height: 800};
 const bounds = new THREE.Box3(new THREE.Vector3(-1.2, -.675, 0), new THREE.Vector3(1.2, .675, 0));
 panel.position.set(.7, 1.5, .35); panel.scale.set(1.2, .87, 1); panel.rotation.set(.18, -.3, .08); panel.updateMatrixWorld(true);
 for (const position of [[0, 1, 3.6], [2.8, 2.4, 3.2], [-3.1, 1.85, 4.5]]) {
  camera.position.fromArray(position); camera.lookAt(panel.position); camera.updateMatrixWorld(true);
  const transform = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(panel.matrixWorld);
  const projected = monitorTransform(transform, bounds, viewport);
  assert(projected);
  const css = new THREE.Matrix4().fromArray(projected.slice(9, -1).split(',').map(Number));
  for (const [x,y] of [[0,0],[1024,0],[1024,576],[0,576],[301,297]]) {
   const cssPixel = new THREE.Vector3(x,y,0).applyMatrix4(css);
   const uv = new THREE.Vector3(-1.2 + 2.4*x/1024, .675 - 1.35*y/576, 0).applyMatrix4(panel.matrixWorld).project(camera);
   assert(Math.abs(cssPixel.x - (uv.x + 1)*viewport.width/2) < 1e-8);
   assert(Math.abs(cssPixel.y - (1 - uv.y)*viewport.height/2) < 1e-8);
  }
 }
 panel.position.copy(camera.position); panel.updateMatrixWorld(true);
 const intersecting = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(panel.matrixWorld);
 assert.equal(monitorTransform(intersecting, bounds, viewport), null);
});

test('projected players cut out overlapping 3D cards in front and keep the exposed content interactive', async () => {
 const camera = new THREE.PerspectiveCamera(55, 1.6, .05, 100);
 camera.position.z = 4;
 camera.updateMatrixWorld(true);
 const scene = new THREE.Scene(), workspaceRoot = new THREE.Group();
 scene.add(workspaceRoot);
 const panel = new THREE.Mesh(panels.geometry(2,1.125),panels.material(null));
 const message = new THREE.Mesh(infoMessageCard.geometry(1,1),panels.material(null));
 const dashboard = new THREE.Mesh(panels.geometry(.5,.25),panels.material(null));
 workspaceRoot.add(panel,message,dashboard);
 panel.geometry.computeBoundingBox();
 const viewport = {left:0,top:0,width:1280,height:800};
 const rendered = object => ({object,geometry:object.geometry,material:object.material});
 const list = {opaque:[],transparent:[rendered(panel),rendered(message),rendered(dashboard)]};
 const canvas = {getBoundingClientRect:()=>viewport};
 const renderer = {renderLists:{get:(root,view)=>root===scene&&view===camera ? list : {opaque:[],transparent:[]}},domElement:canvas};
 const calls = [];
 const item = {id:'monitor',kind:'browser',type:'website',url:'https://example.test'};
 const entry = {item,node:{visible:true,userData:{browserPanel:panel}}};
 const studio = {ctx:{scene:workspaceRoot,camera,renderer,desktopLook:{isLocked:true}},
   editor:{hooks:{renderScene:scene,unlock(){calls.push('unlock');},clearKeyboard(){}}},close(){},
   workshop:{view:{nodes:new Map([[item.id,entry]]),videos:new Map()}}};
 const browser = new WorkshopBrowserSurface(studio,{});
 browser.layer = {style:{},toggleAttribute(){}};
 browser.walk = {hidden:true};
 const root = {style:{},inert:false,contains:()=>false};
 const screen = {root,type:item.type,url:item.url};
 browser.screens.set(item.id,screen);
 const project = () => {
  scene.updateMatrixWorld(true);
  browser.tick();
 };
 const exposed = (x,y) => occlusion.contains(screen.regions,x,y);

 message.position.set(-.5,0,-1);
 dashboard.position.set(.1,0,-1);
 project();
 assert.equal(root.style.clipPath,'');
 assert(exposed(300,288));

 message.position.set(-4,0,2);
 project();
 assert.equal(root.style.clipPath,'','A nearer panel outside the monitor footprint does not cut it.');
 message.position.x = -.5;
 message.position.z = 2;
 dashboard.position.z = 2;
 project();
 assert.match(root.style.clipPath,/^path\("/);
 assert(!root.inert);
 assert(!exposed(160,288), 'The guide covers the left side.');
 assert(!exposed(570,288), 'The dashboard also covers the centre.');
 assert(!exposed(470,288), 'Two overlapping cards never uncover the same pixel.');
 assert(exposed(910,288));
 await browser.activate(item,{uv:new THREE.Vector2(160/1024,.5)});
 assert.deepEqual(calls,[]);
 await browser.activate(item,{uv:new THREE.Vector2(910/1024,.5)});
 assert.deepEqual(calls,['unlock']);

 dashboard.position.z = -1;
 message.position.set(0,0,0);
 message.rotation.y = Math.PI/4;
 message.scale.set(2,2,1);
 project();
 assert(!exposed(320,288), 'A panel that crosses the player clips only its near side.');
 assert(exposed(700,288));

 message.rotation.y = 0;
 message.position.z = 2;
 project();
 assert(root.inert);
 list.transparent = [rendered(panel)];
 project();
 assert(!root.inert);
 assert.equal(root.style.clipPath,'');
 assert.strictEqual(browser.screens.get(item.id),screen,'Occlusion keeps the same player mounted.');
});

test('the first animation tick cannot undo an explicit play before the browser delivers its play event',async()=>{
 const video=new EventTarget(),updates=[];
 Object.assign(video,{readyState:0,currentTime:0,paused:true,playbackRate:1,
  pause(){this.paused=true;},play(){this.paused=false;return Promise.resolve();}});
 const item={id:'screen'},workshop={roomId:'one',canControlVideo:()=>true,videoTime:()=>0,
  items:[item],async setPlayback(item,change){updates.push(change);}};
 const player=new WorkshopVideoPlayback(workshop,item,video);
 const playing=player.activate();
 player.sync(item,4);
 assert.equal(video.paused,false);
 video.dispatchEvent(new Event('play'));await playing;await flush();
 assert.deepEqual(updates,[{playing:true,time:0,rate:1}]);
 player.sync({...item,playback:{playing:false,time:0,rate:1,updatedAt:8}},10);
 assert(video.paused,'a later pause from the host must still apply');
 player.dispose();
});

test('a late video receiver follows the room clock and can enable sound without changing shared playback',async()=>{
 const video=new EventTarget(); let userActivated=false, publishes=0;
 Object.assign(video,{currentTime:0,readyState:2,duration:60,paused:true,playbackRate:1,controls:true,muted:false,
  async play(){if(!this.muted&&!userActivated)throw Object.assign(Error('Playback needs input'),{name:'NotAllowedError'});this.paused=false;this.dispatchEvent(new Event('play'));},
  pause(){this.paused=true;this.dispatchEvent(new Event('pause'));}});
 const workshop={roomId:'room',canControlVideo:()=>false,videoTime:item=>schema.playbackTime(item.playback,4000),setPlayback(){publishes++;}};
 const item={id:'monitor',playback:{time:12,playing:true,rate:1.5,updatedAt:2000}};
 const player=new WorkshopVideoPlayback(workshop,item,video,true);
 player.sync(item);
 await player.starting;
 assert.equal(video.currentTime,15);assert.equal(video.playbackRate,1.5);assert(!video.paused);assert(video.muted);assert(!video.controls);
 userActivated=true;await player.activate();assert(!video.muted);
 player.sync({...item,playback:{time:19,playing:false,rate:1,updatedAt:4000}});
 assert(video.paused);assert.equal(video.currentTime,19);assert.equal(publishes,0);
 player.dispose();
});

test('the centre ray controls direct video and yields to embedded page controls on selection',async()=>{
 const doc={activeElement:null}, attributes=new Set();
 const desktopLook={isLocked:true};
 const calls=[];
 const studio={ctx:{desktopLook},close(){},editor:{hooks:{unlock(){calls.push('unlock');desktopLook.isLocked=false;},clearKeyboard(){}}}};
 const browser=new WorkshopBrowserSurface(studio,doc);
 browser.layer={toggleAttribute(name,enabled){if(enabled)attributes.add(name);else attributes.delete(name);}};
 browser.walk={hidden:true};
 const video={id:'video',type:'video'}, youtube={id:'youtube',type:'youtube'};
 browser.screens.set(video.id,{root:{inert:false,contains:()=>false},playback:{activate(){calls.push('play or pause');}}});
 const site={root:{inert:false,contains:()=>false}};
 browser.screens.set(youtube.id,site);

 await browser.activate(video);
 browser.updatePointerMode();
 assert.deepEqual(calls,['play or pause']);
 assert(attributes.has('data-look-locked'));
 assert(!attributes.has('data-monitor-controls'));
 assert(browser.walk.hidden);

 browser.activate(youtube);
 browser.updatePointerMode();
 assert.deepEqual(calls,['play or pause','unlock']);
 assert(!attributes.has('data-look-locked'));
 assert(attributes.has('data-monitor-controls'));
 assert(!browser.walk.hidden);

 site.root.inert=true;
 browser.updatePointerMode();
 assert(!attributes.has('data-monitor-controls'));
 assert(browser.walk.hidden);
});

test('the address field only accepts HTTPS destinations and supplies the scheme for a host',()=>{
 assert.equal(schema.typedAddress('youtu.be/0aEWOrRry9A'),'https://www.youtube.com/watch?v=0aEWOrRry9A');
 assert.equal(schema.typedAddress('localhost:8443/manual'),'https://localhost:8443/manual');
 assert.equal(schema.typedAddress('[::1]:8443/manual'),'https://[::1]:8443/manual');
 assert.equal(schema.typedAddress(' https://example.test/material '),'https://example.test/material');
 for (const value of ['  ', 'paletizado', 'reparación de montacargas', 'javascript:alert(1)', 'http://example.com']) {
  assert.throws(()=>schema.typedAddress(value),/dirección válida/);
 }
 assert.throws(()=>schema.typedAddress('https://user:secret@www.example.com'),/credenciales/);
});

test('the projected desktop and mobile address editor opens a URL and reports invalid input in place',async()=>{
 const item={id:'monitor',kind:'browser',type:'home',url:'smarttwin://start'}, submissions=[];
 class Element extends EventTarget {
  constructor(tag) {super();this.tag=tag;this.children=[];this.dataset={};this.style={};}
  appendChild(child) {child.parent=this;this.children.push(child);}
  setAttribute() {}
  remove() {this.parent.children=this.parent.children.filter(child=>child!==this);}
  toggleAttribute() {}
  contains(target) {return target===this||this.children.some(child=>child.contains(target));}
  focus() {}
  select() {}
  find(tag) {return this.children.flatMap(child=>[...(child.tag===tag?[child]:[]),...child.find(tag)]);}
 }
 const dom={body:new Element('body'),createElement:tag=>new Element(tag)};
 const rect={left:0,top:0,width:1280,height:720},camera=new THREE.PerspectiveCamera(55,1280/720,.05,100);
 camera.position.z=4;
 const node=new THREE.Group(),face=new THREE.Mesh(new THREE.PlaneBufferGeometry(2.4,1.35));
 node.add(face);node.userData.browserPanel=face;
 const workshop={view:{nodes:new Map([[item.id,{item,node}]]),videos:new Map()},canSetAddress:()=>true,async setAddress(id,value,restore){
  submissions.push([id,restore ? item.url : schema.typedAddress(value)]);
 }};
 const studio={ctx:{vrMode:false,camera,renderer:{domElement:{getBoundingClientRect:()=>rect}}},editor:{projectGeneration:1,roomId:'hall',hooks:{clearKeyboard(){}}},workshop};
 const browser=new WorkshopBrowserSurface(studio,dom);
 browser.activate=()=>{};
 const submit=value=>{
  const [form]=dom.body.find('form');
  form.find('input')[0].value=value;
  form.dispatchEvent(new Event('submit',{cancelable:true}));
 };
 browser.openAddress(item);
 const root=browser.addressEditor.root,firstTransform=root.style.transform;
 assert.equal(root.parent,browser.layer);
 assert.match(firstTransform,/^matrix3d\(/);
 assert.equal(root.inert,false);
 assert.equal(root.find('input')[0].inputMode,'url');
 assert.equal(root.find('input')[0].enterKeyHint,'go');
 assert.equal(root.find('h2')[0].textContent,'Dirección del monitor');
 assert.equal(dom.body.find('dialog').length,0);
 assert.equal(studio.ctx.publicDialogOpen,undefined);
 camera.position.x=.4;camera.lookAt(0,0,0);browser.tick();
 assert.notEqual(root.style.transform,firstTransform);
 submit('paletizado');await flush();
 assert.match(root.find('p')[0].textContent,/dirección válida/);
 assert.equal(submissions.length,0);
 assert.equal(root.find('ol').length,0);
 submit('example.test/manual');await flush();
 assert.deepEqual(submissions,[[item.id,'https://example.test/manual']]);
 assert.equal(dom.body.find('form').length,0);

 browser.openAddress(item);
 dom.body.find('button').find(button=>button.textContent==='Inicio del monitor').dispatchEvent(new Event('click'));
 await flush();
 assert.deepEqual(submissions.at(-1),[item.id,'smarttwin://start']);
 assert.equal(dom.body.find('form').length,0);
 browser.close();face.geometry.dispose();face.material.dispose();
});

test('a local monitor added from the URL keyboard is placed in front of the current camera',async()=>{
 const {w,studio}=fixture();
 studio.pose=()=>null;
 studio.ctx.camera.position.set(2,1.65,5);
 studio.ctx.camera.rotation.y=Math.PI/2;
 const {id}=await w.createBrowser('example.org');
 const monitor=w.items.find(item=>item.id===id);
 assert.equal(monitor.url,'https://example.org/');
 assert.deepEqual(monitor.position,[-.5,1.65,5]);
 assert.deepEqual(monitor.quaternion,[0,.7071,0,.7071]);
 w.dispose();
});

test('the XR keyboard enters a URL on its own face and leaves the monitor in place',async()=>{
 const {w,studio,controller}=fixture();
 studio.ctx.vrMode=true;
 const created=await w.create('browser',{url:'smarttwin://start',position:[0,1.6,-2]});
 const item=w.items.find(row=>row.id===created.id);
 w.tick();
 const entry=w.view.nodes.get(item.id);
 const screen=entry.node.userData.browserPanel;
 screen.updateWorldMatrix(true,false);
 const monitorPose=screen.matrixWorld.clone();
 w.controlsState.onSelectStart({object:entry.address},controller);
 const address=w.monitorAddress,face=address.mesh;
 assert.equal(face.parent,w.view.group);
 assert(screen.matrixWorld.equals(monitorPose));
 assert(w.controlsState.colliderMesh.includes(face));
 const canvas=face.material.map.image;
 assert(canvas.height<canvas.width/2);
 assert.equal(face.geometry.parameters.height/face.geometry.parameters.width,canvas.height/canvas.width);
 assert(address.regions.every(region=>region.key==='close'||region.key.startsWith('key:')));
 assert(address.regions.find(region=>region.key==='key:done').disabled);
 assert.equal(studio.ctx.studioMenuOpen,undefined);
 const rayPress=key=>{
  const button=address.regions.find(row=>row.key===key);
  assert(button,`Missing ${key}`);
  face.updateWorldMatrix(true,false);
  const bounds=face.geometry.boundingBox;
  const point=face.localToWorld(new THREE.Vector3(
   THREE.Math.lerp(bounds.min.x,bounds.max.x,(button.x+button.width/2)/canvas.width),
   THREE.Math.lerp(bounds.max.y,bounds.min.y,(button.y+button.height/2)/canvas.height),0));
  const start=point.clone().add(new THREE.Vector3(0,0,2));
  const hit=new THREE.Raycaster(start,point.clone().sub(start).normalize()).intersectObject(face)[0];
  assert(hit,`Ray missed ${key}`);
  w.controlsState.onSelectStart(hit,controller);
 };
 face.geometry.computeBoundingBox();
 rayPress('key:1:2');rayPress('key:done');
 await flush();
 assert.equal(w.items.find(row=>row.id===item.id).url,'smarttwin://start');
 assert.match(address.error,/dirección válida/);
 for (const key of ['key:clear','key:https://','key:1:2','key:3:1','key:2:0','key:3:6',
  'key:1:9','key:2:8','key:1:2','key:.com','key:done']) rayPress(key);
 await flush();
 assert.equal(w.items.find(row=>row.id===item.id).url,'https://example.com/');
 assert.equal(address.mesh,null);
 assert(!w.controlsState.colliderMesh.includes(face));
 assert.equal(face.parent,null);
 assert(studio.ctx.vrMode);
 w.dispose();
});

test('a shared-room observer cannot open the address editor or change the monitor source',async()=>{
 const {w,studio}=fixture();
 const created=await w.create('browser',{url:'smarttwin://start'});
 const monitor=w.items.find(item=>item.id===created.id);
 studio.room={id:'room',role:'observer'};
 w.syncContext();w.receive({revision:1,items:[monitor],moving:[]});
 w.view.tick();
 assert.equal(w.view.nodes.get(monitor.id).address.visible,false);
 w.onOpenAddress=()=>assert.fail('An observer cannot edit the address');
 w.openAddress(monitor);
 assert(!w.canSetAddress(monitor));
 await assert.rejects(w.setAddress(monitor.id,'https://example.test/'),/desactivada/);
 assert.equal(w.items.find(item=>item.id===monitor.id).url,'smarttwin://start');
 w.dispose();
});

test('the lobby screen uses the named room target and expands an incoming presentation without starting capture',async()=>{
 const {w,studio,dom}=fixture();
 const id=schema.surfaces.lobbyScreenId;
 const gallery=require('../../packages/project-model/shared/original-gallery.cjs');
 const screen=schema.projectItem(id,gallery.workshopStations().find(s=>s.id==='presentation').behavior,'host');
 const calls=[];
 dom.defaultView={navigator:{mediaDevices:{getDisplayMedia(){throw Error('Do not use local capture in a group');}}}};
 studio.room={id:'meeting',role:'participant'};
 studio.editor.hooks={unlock(){}};
 let presenterId;
 studio.roomMedia.screen={canShare:()=>true,state:()=>({presenterId}),toggle:async panel=>calls.push(panel)};
 studio.roomMedia.status='connected';
 await w.openBrowser(screen);
 assert.deepEqual(calls,[id]);
 presenterId='someone-else';
 studio.roomPresentation={element:{},openExpanded(){calls.push('expand');}};
 await w.openBrowser(screen);
 assert.deepEqual(calls,[id,'expand']);
 studio.ctx.vrMode=true;
 await w.openBrowser(screen);
 assert.deepEqual(calls,[id,'expand']);
 w.dispose();
});

test('leaving the lobby while the browser picker is open discards a late capture',async()=>{
 const {default:LocalPresentation}=require('../../packages/tools/collaboration/src/LocalPresentation.js');
 const video=new EventTarget();
 let resolve,stopped=0;
 video.pause=()=>{};
 const win=new EventTarget();
 win.navigator={mediaDevices:{getDisplayMedia:()=>new Promise(done=>resolve=done)}};
 const local=new LocalPresentation({ctx:{},studio:{editor:{hooks:{unlock(){},clearKeyboard(){}}}},
   dom:{defaultView:win,createElement:()=>video}});
 const ready=local.start(schema.surfaces.lobbyScreenId);
 local.stop();
 resolve({getTracks:()=>[{stop(){stopped++;}}]});
 await ready;
 assert.equal(stopped,1);
 assert.equal(local.element,null);
 assert.equal(local.targetPanelId,null);
});

test('the presentation screen upgrades existing lobbies once and preserves a removed or authored monitor',()=>{
 const gallery=require('../../packages/project-model/shared/original-gallery.cjs');
 const demo=behaviorSchema.studio.demoWorkshopPanels;
 const source={studio:{version:1,lobby:'artes'},rooms:{hall:{overrides:[],additions:[]}}};
 const upgraded=demo.migrate(source);
 const screens=upgraded.rooms.hall.additions;
 assert.equal(source.rooms.hall.additions.length,0);
 assert.deepEqual(screens.map(s=>s.behaviors[0].startMode),['video','presentation']);
 const projector=screens[1];
 assert.equal(schema.surfaces.itemId('browser',projector.id),schema.surfaces.lobbyScreenId);
 assert(schema.isPresentationTarget(schema.projectItem(schema.surfaces.lobbyScreenId,projector.behaviors[0],'host')));
 screens.pop();
 upgraded.studio=behaviorSchema.studio.normalize(upgraded.studio);
 assert.equal(demo.migrate(upgraded).rooms.hall.additions.length,1,'do not resurrect deleted equipment');
 const changed={...projector,id:'custom-my-screen',position:[1,2,3]};
 const saved={...source,rooms:{hall:{overrides:[],additions:[changed]}}};
 assert.deepEqual(gallery.withStations(saved,true).rooms.hall.additions.filter(s=>s.behaviors[0].startMode==='presentation'),[changed]);
});

test('only the demos have a sample video and the editor can replace or clear it',()=>{
 const gallery=require('../../packages/project-model/shared/original-gallery.cjs');
 const {behavior,objectId}=gallery.workshopStations().find(s=>s.id==='web');
 assert.equal(behaviorSchema.defaultBehavior('workshopBrowser').startUrl,'');
 const sample=schema.projectItem('monitor',behavior,'local');
 assert.equal(sample.type,'youtube');
 assert.match(sample.embed,/^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?/);
 assert(!/autoplay|list=/.test(sample.embed));
 const [config]=behaviorSchema.normalizeBehaviors([{...behavior,startUrl:'https://youtube.com/playlist?list=PL123_-abc'}]);
 const room={additions:[{id:objectId,visible:true,behaviors:[config]}]};
 const authored=gallery.workshopStations(room).find(s=>s.id==='web');
 const item=schema.projectItem('monitor',authored.behavior,'local');
 assert.equal(item.showAddress,false);
 assert.equal(item.type,'youtube');
 assert.equal(item.url,config.startUrl);
 assert.equal(item.embed,'https://www.youtube-nocookie.com/embed/videoseries?playsinline=1&rel=0&listType=playlist&list=PL123_-abc');
 room.additions[0].behaviors[0]={...config,startUrl:''};
 const cleared=gallery.workshopStations(room).find(s=>s.id==='web');
 assert.equal(schema.projectItem('monitor',cleared.behavior,'local').type,'home');
 assert.equal(gallery.workshopStations().find(s=>s.id==='web').behavior.startUrl,sample.url);
 room.additions[0].visible=false;
 assert(!gallery.workshopStations(room).some(s=>s.id==='web'));
 assert.equal(schema.webSource(item.embed).embed,item.embed);
 assert.equal(schema.webSource('https://www.youtube.com/playlist?list=PL123_-abc').type,'youtube');
 for (const link of ['https://youtube.com/playlist','https://youtube.com/playlist?list=RD%26autoplay%3D1','https://me@youtube.com/playlist?list=RD123']) {
  assert.throws(()=>schema.webSource(link));
 }
 assert.equal(schema.webSource('https://youtube.com.example.test/playlist?list=RD123').type,'website');
});

test('authored panels retain board content and open the configured monitor source in a fresh run',async()=>{
 const f=fixture(),editor=f.studio.editor,boardOwner=new THREE.Group(),wall=new THREE.Group();
 const thumbnail=f.w.view.constructor.resourcePreview('board','Pizarra interactiva',f.dom);
 thumbnail.traverse(part=>assert(!part.userData.editorRuntimeHelper,'Catalogue camera fit must include the preview.'));
 assert(!new THREE.Box3().setFromObject(thumbnail).isEmpty());f.w.view.disposeNode(thumbnail);
 const board=behaviorSchema.defaultBehavior('workshopBoard'),monitor=behaviorSchema.defaultBehavior('workshopBrowser');
 Object.assign(board,{title:'Anotaciones de laboratorio',color:'#e14343',pattern:'grid',backgroundColor:'#f0eee2',penWidthMm:14});
 Object.assign(monitor,{title:'Material de clase',startUrl:'https://example.test/first',offsetZ:.2,width:3});
 assert.equal(schema.projectItem('monitor',{...monitor,startMode:'home'}).type,'home');
 assert.equal(schema.projectItem('monitor',{...monitor,startMode:'guide'}).asset,schema.BUILTIN_VIDEO);
 assert.equal(schema.browserStartMode({...monitor,startMode:'url'}),'website');
 assert.equal(schema.projectItem('monitor',{...monitor,startMode:'video'}).type,'home');
 assert.equal(schema.projectItem('monitor',{...monitor,startMode:'video',startUrl:'https://youtu.be/M7lc1UVf-VE'}).type,'youtube');
 assert.equal(schema.projectItem('monitor',{...monitor,startMode:'presentation'}).type,'presentation');
 Object.assign(boardOwner.userData,{editorId:'custom-board',editorDescriptor:{type:'workshopSurface'},editorBehaviors:[board]});
 Object.assign(wall.userData,{editorId:'custom-wall',editorBehaviors:[monitor]});
 boardOwner.position.set(0,1.6,-2); wall.position.set(4,1.6,-2); wall.scale.set(7,3,.3);
 f.root.add(boardOwner,wall);
 editor.document={getObjects:()=>f.root.children,getBehaviors:object=>behaviorSchema.normalizeBehaviors(object.userData.editorBehaviors)};
 editor.active=true; editor.changeVersion=1; f.w.tick();
 const boardId=schema.surfaces.itemId('board','custom-board'),monitorId=schema.surfaces.itemId('browser','custom-wall');
 const preview=f.w.view.nodes.get(boardId).node,{node:screen,bar}=f.w.view.nodes.get(monitorId);
 assert(bar.planes.every(control=>!control.visible));
 assert.equal(preview.parent,boardOwner);assert.equal(screen.parent,wall);assert.equal(preview.userData.editorVisualOwnerId,boardOwner.userData.editorId);
 assert.equal(f.w.view.group.visible,false);assert(preview.visible&&screen.visible);
 assert(Math.abs(screen.getWorldScale(new THREE.Vector3()).x-1.25)<1e-6);
 const first=screen.getWorldPosition(new THREE.Vector3());wall.position.x+=2;f.w.tick();
 assert(Math.abs(screen.getWorldPosition(new THREE.Vector3()).x-first.x-2)<1e-6);

 editor.active=false; f.w.tick();
 assert(bar.planes.every(control=>control.visible));
 f.w.stationAction('draw',boardId);
 f.w.press(f.controller);assert.equal(f.w.gesture.boardId,boardId);
 f.controller.position.x=.28;f.w.tick();await f.w.release(f.controller);await f.w.queue;
 assert.equal(f.w.items.find(item=>item.boardId===boardId).color,'#e14343');
 assert.equal(f.w.items.find(item=>item.boardId===boardId).width,.014);
 assert(f.w.view.nodes.get(boardId).signature.includes('#f0eee2|grid'));
 await f.w.navigate(monitorId,'https://example.test/live');
 const saved=JSON.parse(f.storage.get('smarttwin-workshop:'+f.w.contextKey));
 assert.deepEqual(saved.map(item=>item.kind),['stroke']);
 assert(!saved.some(item=>item.id===boardId));
 await assert.rejects(f.w.send('delete',{id:boardId}),/editor/);
 f.w.dispose();assert.equal(preview.parent,null);

 const reopened=f.studio.workshop=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:key=>f.storage.get(key),setItem:(key,value)=>f.storage.set(key,value)}});
 reopened.tick();assert(reopened.items.some(item=>item.boardId===boardId));
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/first');
 monitor.startUrl='https://example.test/revised';editor.changeVersion++;reopened.tick();
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/revised');
 assert(!reopened.canSetAddress(reopened.items.find(item=>item.id===monitorId)));
 monitor.showAddress=true;editor.changeVersion++;editor.active=true;reopened.tick();
 const {address,frame}=reopened.view.nodes.get(monitorId);
 assert(address.visible);
 assert.equal(address.parent,frame);
 assert(address.position.y > schema.surfaces.kinds.browser.height / 2);
 assert(address.material.map.image.labels.includes('https://example.test/revised'));
 editor.active=false;reopened.tick();
 assert(address.visible);
 f.studio.ctx.vrMode=true;reopened.tick();
 assert(address.visible);
 f.studio.ctx.vrMode=false;reopened.tick();
 const revisionBeforeAddress=reopened.revision;
 await assert.rejects(reopened.setAddress(monitorId,'instalación de rodillos'),/dirección válida/);
 assert.equal(reopened.revision,revisionBeforeAddress);
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/revised');
 await reopened.setAddress(monitorId,'example.test/temporal');
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/temporal');
 assert(reopened.view.nodes.get(monitorId).address.material.map.image.labels.includes('https://example.test/temporal'));
 editor.active=true;reopened.tick();editor.active=false;reopened.tick();
 assert.equal(reopened.items.find(item=>item.id===monitorId).url,'https://example.test/revised');
 monitor.showAddress=false;editor.changeVersion++;reopened.tick();
 assert.equal(reopened.view.nodes.get(monitorId).address,null);
 await assert.rejects(reopened.setAddress(monitorId,'example.test/desactivada'),/desactivada/);
 board.allowDrawing=false;editor.changeVersion++;reopened.tick();
 assert(!reopened.view.controls.some(part=>reopened.idAt(part)===boardId&&part.userData.workshopAction==='draw'));
 await assert.rejects(reopened.send('create',{item:{kind:'stroke',boardId,points:[[0,0,0],[.2,.2,0]]}}),/escribir/);
 await assert.rejects(reopened.send('clear-board',{id:boardId}),/consulta/);
 assert(reopened.items.some(item=>item.boardId===boardId));
 f.root.remove(boardOwner);editor.changeVersion++;reopened.tick();
 assert(!reopened.items.some(item=>item.id===boardId||item.boardId===boardId));
 reopened.dispose();
});

test('restoring a local workshop layout updates both panels and keeps current workshop content',async()=>{
 const f=fixture();
 try {
  await f.w.prepareStation({position:[0,1.6,-3],quaternion:[0,0,0,1]});
  const board=f.w.items.find(item=>item.stationSlot==='board');
  const monitor=f.w.items.find(item=>item.stationSlot==='browser');
  const saved=f.w.captureLocalPanelPoses();
  await f.w.send('transform',{id:board.id,pose:{position:[1,1.6,-2],quaternion:[0,1,0,0]}});
  await f.w.send('transform',{id:monitor.id,pose:{position:[2,1.6,-3],quaternion:[0,1,0,0]}});
  await f.w.navigate(monitor.id,'https://example.test/monitor');
  const revision=f.w.revision;
  await f.w.restoreLocalPanelPoses(saved);
  assert.equal(f.w.revision,revision+1);
  assert.deepEqual(f.w.captureLocalPanelPoses(),saved);
  assert.equal(f.w.items.find(item=>item.id===monitor.id).url,'https://example.test/monitor');
  for(const pose of saved) assert.deepEqual(f.w.view.nodes.get(pose.id).node.position.toArray(),pose.position);
  const stored=JSON.parse(f.storage.get('smarttwin-workshop:'+f.w.contextKey));
  assert.deepEqual(stored.map(({id,position,quaternion})=>({id,position,quaternion})),saved);

  const newRevision=f.w.revision;
  await f.w.restoreLocalPanelPoses([{id:board.id,position:[2000,0,0],quaternion:[0,0,0,1]}]);
  assert.equal(f.w.revision,newRevision);
  const pending=f.w.restoreLocalPanelPoses(saved);
  f.studio.room={id:'shared',role:'host'};
  await pending;
  await f.w.restoreLocalPanelPoses(saved);
  assert.equal(f.w.captureLocalPanelPoses(),undefined);
  assert.equal(f.w.revision,newRevision);
 }finally{f.w.dispose();}
});

test('catalogue surfaces are common resources and room writes reference the saved project revision',()=>{
 const catalogue=require('../../modules/logistica-industrial/contracts/resourceCatalog.js');
 for(const id of ['library:workshop.board','library:workshop.browser','library:workshop.facility']){
  const resource=catalogue.RESOURCES.find(value=>value.id===id);
  assert.equal(resource.status,'functional');assert.equal(resource.moduleId,undefined);
  assert.equal(catalogue.libraryTaxonomy.location(resource).subgroup,'interface');
 }
 const {validateDocument}=require('../../apps/api/server/validation.js'),RoomState=require('../../apps/api/server/room-workshop.cjs');
 const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(':memory:');
 const record=(id,type,config)=>({id,name:id,descriptor:{type:'workshopSurface'},position:[0,1.6,-2],quaternion:[0,0,0,1],scale:[1,1,1],behaviors:[{...behaviorSchema.defaultBehavior(type),...config}]});
 const document=validateDocument({format:'hello-webxr-editor',version:1,imports:[],rooms:{
  hall:{overrides:[],additions:[record('custom-board','workshopBoard'),record('custom-monitor','workshopBrowser'),record('custom-display','workshopBoard',{allowDrawing:false})]},
  sound:{overrides:[],additions:[record('custom-other','workshopBoard')]}
 }},item=>item);
 assert.throws(()=>behaviorSchema.normalizeBehaviors([{type:'workshopBrowser',startUrl:'javascript:alert(1)'}]),/HTTPS/);
 assert.throws(()=>behaviorSchema.normalizeBehaviors([{type:'workshopBrowser',startUrl:'https://user:secret@example.test'}]),/credenciales/);
 db.exec("CREATE TABLE studio_rooms(id TEXT PRIMARY KEY); INSERT INTO studio_rooms VALUES ('room'); CREATE TABLE studio_members(room_id TEXT,user_id TEXT,active INTEGER,role TEXT,seen_at INTEGER);");
 let projectReads=0;
 const server=new RoomState({db,now:()=>1000,access:{checkQuota(){}},store:{getProject(id,revision){
  assert.equal(id,'project');assert.equal(revision,7);projectReads++;return{document};
 }}});
 const room={id:'room',project_id:'project',project_revision:7,room_id:'hall',host_id:'host'},host={id:'host'},guest={id:'guest'};
 const boardId=schema.surfaces.itemId('board','custom-board'),monitorId=schema.surfaces.itemId('browser','custom-monitor');
 const draw=id=>({action:'create',item:{kind:'stroke',boardId:id,points:[[0,0,0],[.2,.2,0]]}});
 try{
  assert.throws(()=>server.apply(guest,room,{role:'observer'},draw(boardId)),error=>error.status===403);
  const snapshot=server.apply(guest,room,{role:'participant'},draw(boardId));
  assert(snapshot.items.some(item=>item.boardId===boardId));
  const hostInk=server.apply(host,room,{role:'host'},draw(boardId));
  const history=redo=>({action:'ink-history',boardId,redo});
  assert.throws(()=>server.apply(guest,room,{role:'observer'},history(false)),e=>e.status===403);
  const byAuthor=redo=>server.apply(guest,room,{role:'participant'},history(redo)).items.map(s=>s.id);
  assert.deepEqual(byAuthor(false),[hostInk.id]);
  assert.deepEqual(byAuthor(true),[snapshot.id,hostInk.id]);
  assert.deepEqual(server.apply(host,room,{role:'host'},history(false)).items.map(s=>s.id),[snapshot.id]);
  const dimensions={action:'create',item:{kind:'measure',unit:'cm',dimension:true,metrics:{dimensions:[99,99,99]},
   points:[[1,0,-1],[3,0,-1],[1,1,-1],[1,0,2]]}};
  assert.throws(()=>server.apply(guest,room,{role:'observer'},dimensions),e=>e.status===403);
  const size=server.apply(guest,room,{role:'participant'},dimensions);
  const measured=size.items.find(item=>item.id===size.id);
  assert.equal(measured.unit,'cm');
  const guestMeasure=item=>server.apply(guest,room,{role:'participant'},item);
  const route=guestMeasure({action:'create',item:{kind:'measure',points:[[0,0,0],[1,0,0]]}});
  const edit={action:'edit-measure',id:route.id,expectedRevision:1,unit:'cm',metrics:{length:999},
   points:[[0,0,0],[.3,.4,0],[.3,.4,.75]]};
  assert.throws(()=>server.apply(host,room,{role:'host'},edit),e=>e.status===403);
  assert.throws(()=>server.apply(guest,room,{role:'observer'},edit),e=>e.status===403);
  assert.throws(()=>guestMeasure({...edit,id:size.id}),e=>e.status===400);
  assert.throws(()=>guestMeasure({...edit,points:[[0,0,0],[.2,.2,0],[.2,.2,0]]}),e=>e.status===400);
  server.studio.administration={featurePolicy:()=>({meter:'blocked'})};
  assert.throws(()=>guestMeasure(edit),e=>e.status===403);
  assert.throws(()=>guestMeasure(dimensions),e=>e.status===403);
  server.studio.administration.featurePolicy=()=>({sketch:'blocked'});
  assert.throws(()=>guestMeasure(draw(boardId)),e=>e.status===403);
  assert.throws(()=>guestMeasure({action:'clear-board',id:boardId}),e=>e.status===403);
  const updatedRoute=guestMeasure(edit).items.find(i=>i.id===route.id);
  delete server.studio.administration;
  assert.equal(updatedRoute.ownerId,guest.id);assert.equal(updatedRoute.revision,2);
  assert.equal(updatedRoute.metrics.length,1.25);assert.equal(updatedRoute.unit,'cm');
  assert.throws(()=>guestMeasure(edit),e=>e.status===409);
  assert.throws(()=>guestMeasure({action:'delete',id:route.id,expectedRevision:1}),e=>e.status===409);
  guestMeasure({action:'delete',id:route.id});
  assert.deepEqual(measured.metrics.dimensions,[2,1,3]);
  assert.throws(()=>server.apply(guest,room,{role:'participant'},{...dimensions,item:{...dimensions.item,unit:'fake'}}),e=>e.status===400);
  server.apply(guest,room,{role:'participant'},{action:'delete',id:size.id});
  const note=server.apply(guest,room,{role:'participant'},{action:'create',item:{kind:'stroke',
   boardId,shape:'note',color:'#ffe382',label:'Recepción',points:[[0,0,0]]}});
  const change={action:'edit-note',id:note.id,label:'Despacho',color:'#a1f1c5',point:[.31,-.12,0],expectedRevision:1};
  assert.throws(()=>server.apply({id:'other'},room,{role:'participant'},change),error=>error.status===403);
  assert.throws(()=>server.apply(guest,room,{role:'observer'},change),error=>error.status===403);
  const moved=server.apply(guest,room,{role:'participant'},change).items.find(row=>row.id===note.id);
  assert.equal(moved.ownerId,guest.id);
  assert.equal(moved.label,'Despacho');
  assert.deepEqual(moved.points,[change.point]);
  assert.throws(()=>server.apply(host,room,{role:'host'},change),error=>error.status===409);
  server.apply(host,room,{role:'host'},{...change,expectedRevision:2,label:'Salida'});
  assert.equal(server.read(room.id).items.find(row=>row.id===note.id).label,'Salida');
  assert.throws(()=>server.apply(guest,room,{role:'participant'},draw(schema.surfaces.itemId('board','custom-other'))),/disponible/);
  const displayId=schema.surfaces.itemId('board','custom-display');
  assert.throws(()=>server.apply(guest,room,{role:'participant'},draw(displayId)),/consulta/);
  assert.throws(()=>server.apply(host,room,{role:'host'},{action:'clear-board',id:displayId}),/consulta/);
  assert.throws(()=>server.apply(host,room,{role:'host'},{action:'delete',id:boardId}),/editor/);
  const nav={action:'navigate',id:monitorId,url:'https://example.test/class',expectedRevision:0};
  const updated=server.apply(guest,room,{role:'participant'},nav);
  assert.equal(updated.items.find(item=>item.id===monitorId).url,nav.url);
  assert.throws(()=>server.apply(guest,room,{role:'participant'},nav),/cambió/);
  const cleared=server.apply(host,room,{role:'host'},{action:'clear-board',id:boardId});
  assert(!cleared.items.some(item=>item.boardId===boardId));
  assert.equal(projectReads,1);
  document.studio={...document.studio,environments:[{roomId:'sound',features:{sketch:false,meter:false}}]};
  const sound={...room,room_id:'sound'};
  assert.throws(()=>server.apply(host,sound,{role:'host'},dimensions),e=>e.status===403);
  assert.throws(()=>server.apply(host,sound,{role:'host'},{action:'create',item:{kind:'board'}}),e=>e.status===403);
  assert.equal(projectReads,2);
 }finally{db.close();}
});
test('real board ray hits become local strokes; the 3D marker records a separate world trace and local preferences survive reload',async()=>{
 const f=fixture(),board=await f.w.create('board');f.w.setMode('draw');f.w.press(f.controller);assert(f.w.gesture);f.controller.position.x=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;const stroke=f.w.items.find(v=>v.kind==='stroke');assert.equal(stroke.boardId,board.id);assert(Math.abs(stroke.points[1][0]-.2)<.001);assert.equal(f.w.view.nodes.get(stroke.id).node.visible,false);assert(f.w.view.nodes.get(board.id).node.userData.boardCanvas.strokes>0);
 f.w.setMode('pen3d');f.w.setSurfaceMode(false);f.w.press(f.controller);f.controller.position.x=.4;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&!v.boardId));assert(f.w.view.nodes.size===3);assert(f.storage.size>0);f.w.dispose();assert.equal(f.w.view.nodes.size,0);assert.equal(f.root.children.length,0);
});
test('modular dragging snaps translation and rotation, commits one authoritative pose and cancellation restores the saved pose',async()=>{
 const f=fixture();await f.w.create('module',{module:'block'});f.controller.position.y=.5;f.scene.updateMatrixWorld(true);f.w.setMode('move');f.w.press(f.controller);await f.w.queue;await flush();assert(f.w.gesture&&!f.w.gesture.waiting);f.controller.position.x=.43;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert.equal(f.w.selected().position[0],.4);assert.equal(f.w.selected().revision,2);f.controller.position.x=.4;f.scene.updateMatrixWorld(true);f.w.press(f.controller);await f.w.queue;await flush();f.controller.position.x=.9;f.scene.updateMatrixWorld(true);f.w.tick();f.ray.controllers[0].enabled=false;f.w.tick();assert.equal(f.w.gesture,null);assert.equal(f.w.view.nodes.get(f.w.selectedId).node.position.x,.4);f.w.dispose();
});
test('watch follows the non-primary tracked wrist, supports opposite-hand rays, mirrors the existing monitor and retires its own resources',()=>{
 const f=fixture(),xr={getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera};f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr};f.studio.ctx.cameraRig=f.scene;const map=new THREE.CanvasTexture(f.canvases[0]||{});let disposed=0;map.addEventListener('dispose',()=>disposed++);f.studio.roomPresentation={screenMaterial:{map}};const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});const watch=new XRWristConsole(f.studio);watch.tick();assert(watch.group.visible);assert.equal(watch.owner,f.controller);assert(watch.group.position.distanceTo(f.controller.position)<.2);assert(!watch.state.isSelectable({distance:.5},f.controller));assert(watch.state.isSelectable({distance:.5},new THREE.Group()));watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});watch.tick();assert(watch.video.visible);assert.equal(watch.video.material.map,map);f.ray.controllers[0].enabled=false;watch.tick(1000);assert(!watch.group.visible,'Losing the wrist owner hides its target immediately.');watch.tick(1350);assert(watch.group.visible&&watch.owner===null,'One controller uses a reachable body panel.');f.ray.controllers[1].enabled=false;watch.tick();assert(!watch.group.visible);f.studio.ctx.vrMode=false;watch.tick();assert.equal(watch.group,null);assert(!f.ray.states[watch.name]);assert.equal(disposed,0,'A wrist view must never dispose the shared presentation texture.');watch.dispose();f.w.dispose();map.dispose();
});

test('board input respects intervening geometry and late room responses cannot populate another session',async()=>{
 const f=fixture();await f.w.create('board');const wall=new THREE.Mesh(new THREE.BoxBufferGeometry(2,2,.1),new THREE.MeshBasicMaterial());wall.position.set(0,1.6,-1);f.root.add(wall);f.scene.updateMatrixWorld(true);assert.equal(f.w.hit(f.controller,true),null,'A wall must block drawing on the board behind it.');f.root.remove(wall);wall.geometry.dispose();wall.material.dispose();assert(f.w.hit(f.controller,true));let resolve;f.studio.client.request=()=>new Promise(done=>resolve=done);f.studio.room={id:'first',role:'participant'};f.w.syncContext();const pending=f.w.poll();f.studio.room={id:'second',role:'participant'};f.w.syncContext();resolve({revision:9,items:[{id:'old-room'}]});await pending;assert.equal(f.w.items.length,0);assert.equal(f.w.roomId,'second');f.w.dispose();
});

test('the XR panel accepts two hits on the same ray immediately after opening and reuses the selected board',async()=>{
 const f=fixture();await f.w.create('board');
 const board=f.w.view.nodes.get(f.w.selectedId).node;
 const ctx=f.studio.ctx;ctx.vrMode=true;ctx.renderer={xr:{getSession:()=>({visibilityState:'visible'}),getCamera:()=>ctx.camera}};
 f.studio.roomPresentation={screenMaterial:{map:null}};
 const watch=new XRWristConsole(f.studio);
 try{
  watch.tick(100);watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick(110);
  // No renderer pass between opening the wrist panel and the first hit.
  const eye=ctx.camera.getWorldPosition(new THREE.Vector3());
  const point=watch.panel.mesh.localToWorld(new THREE.Vector3(-.12,.10,0));
  const ray=new THREE.Raycaster(eye,point.sub(eye).normalize());
  for(const target of [1,2]){
   const hit=ray.intersectObject(watch.panel.mesh)[0];
   assert.equal(watch.region(hit),'0');
   watch.press(hit);watch.tick(110+target*10);
   assert.equal(watch.monitor,target);
  }
  assert(board.userData.boardTexture);
  assert.equal(watch.video.material.map,board.userData.boardTexture);
 }finally{watch.dispose();f.w.dispose();}
});

test('expanded wrist tools remain anchored while hands and view move and both hands can select the stable panel',()=>{
 const f=fixture();f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera}};
 const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});
 const watch=new XRWristConsole(f.studio);watch.tick(1000);watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick(1010);
 const anchor=watch.workspace.position.clone(),orientation=watch.workspace.quaternion.clone(),wrist=watch.group.position.clone();
 f.controller.position.x+=.25;f.studio.ctx.camera.position.x+=.15;f.scene.updateMatrixWorld(true);watch.tick(1050);
 assert(watch.group.position.distanceTo(wrist)>.01);assert.equal(watch.workspace.position.distanceTo(anchor),0);assert(watch.workspace.quaternion.equals(orientation));
 assert(watch.state.isSelectable({object:watch.panel.mesh,distance:1},f.controller));assert(watch.state.isSelectable({object:watch.panel.mesh,distance:1},other));assert(!watch.state.isSelectable({object:watch.face.mesh,distance:.1},f.controller));
 watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();assert(!watch.workspace.visible);assert(!watch.state.isSelectable({object:watch.panel.mesh,distance:1},other));
 watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick();assert(watch.workspace.position.distanceTo(anchor)>.1,'Reopening brings the window back in front of the view.');
 const workspace=watch.workspace;f.studio.ctx.vrMode=false;watch.tick();assert.equal(workspace.parent,null);assert.equal(watch.workspace,null);watch.dispose();f.w.dispose();
});

test('revoked membership closes local external media and retires workshop data instead of continuing to poll it',async()=>{
 const f=fixture();f.studio.room={id:'private-room',role:'participant'};f.w.syncContext();let closed=0;f.w.onCloseBrowser=()=>closed++;f.studio.client.request=async()=>{throw Object.assign(Error('membership revoked'),{status:403});};await f.w.poll();assert(f.w.blocked&&!f.w.editable);assert.equal(f.w.items.length,0);assert.equal(f.w.view.group.parent,null);assert.equal(closed,1);f.w.tick();assert.equal(f.w.view.group.parent,null);await assert.rejects(f.w.send('create',{item:{kind:'board'}}));f.w.dispose();
});

test('preview geometry is reused and remote workshop poses interpolate without changing the durable snapshot',async()=>{
 const f=fixture();await f.w.create('module',{module:'block'});const item=JSON.parse(JSON.stringify(f.w.selected()));f.studio.room={id:'room',role:'participant'};f.w.syncContext();f.w.receive({revision:1,items:[item],moving:[{id:item.id,ownerId:'other',leaseId:'lease-one'}],sampledAt:1});const node=f.w.view.nodes.get(item.id).node,origin=node.position.clone(),packet={id:item.id,leaseId:'lease-one',sequence:1,pose:{position:[origin.x+.5,origin.y,origin.z],quaternion:[0,0,0,1]}};
 assert(!f.w.receiveVisual(packet,'forged','stream'));assert(f.w.receiveVisual(packet,'other','stream'));assert(!f.w.receiveVisual(packet,'other','stream'));assert.deepEqual(f.w.items[0].position,item.position);f.w.view.lastTick=performance.now()-16;f.w.view.tick();assert(node.position.x>origin.x&&node.position.x<origin.x+.5,'Render follows the target gradually.');f.w.receive({revision:2,items:[item],moving:[],sampledAt:2});assert(!f.w.receiveVisual({...packet,sequence:2},'other','stream'));
 let geometry;for(let i=0;i<120;i++){f.w.view.preview([[0,0,0],[i/100,1,0]]);geometry=geometry||f.w.view.previewLine.geometry;assert.equal(f.w.view.previewLine.geometry,geometry);}let disposed=0;geometry.addEventListener('dispose',()=>disposed++);f.w.view.preview([]);assert(!f.w.view.previewLine.visible);f.w.dispose();assert.equal(disposed,1);
});
test('wrist rejects hidden tiles, preserves portrait aspect, waits before changing anchors and disables editing for observers',()=>{
 const f=fixture();f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getSession:()=>({visibilityState:'visible'}),getCamera:()=>f.studio.ctx.camera}};const other=new THREE.Group();f.scene.add(other);f.ray.controllers.push({controller:other,enabled:true,inputSource:{handedness:'right'}});const canvas=f.dom.createElement('canvas');canvas.width=720;canvas.height=1280;const map=new THREE.CanvasTexture(canvas);f.studio.roomPresentation={screenMaterial:{map}};const watch=new XRWristConsole(f.studio);watch.tick(100);watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});assert.equal(watch.monitor,0);watch.press({object:watch.face.mesh,uv:{x:.5,y:.5}});watch.tick(116);watch.press({object:watch.panel.mesh,uv:{x:1/6,y:5/6}});watch.tick(132);assert(Math.abs(watch.video.scale.x-(720/1280)/(16/9))<1e-6);f.studio.room={id:'room',role:'observer'};watch.page=1;assert(watch.disabled(0));assert(!watch.disabled(8));f.ray.controllers[1].enabled=false;watch.tick(150);assert.equal(watch.bodyMode,false);watch.tick(300);assert.equal(watch.bodyMode,false);watch.tick(500);assert.equal(watch.bodyMode,true);watch.dispose();f.w.dispose();map.dispose();
});
test('a pending measurement cannot create duplicates or discard points from a new tool',async()=>{
 const f=fixture();let resolve;f.w.create=()=>new Promise(done=>resolve=done);f.w.mode='distance';f.w.points=[[0,0,0],[1,0,0]];const pending=f.w.finishMeasure();const request=f.w.measurePending;await f.w.finishMeasure();assert.equal(f.w.measurePending,request);f.w.setMode('area');f.w.points=[[2,0,0],[3,0,0],[3,0,1]];resolve();await pending;assert.equal(f.w.points.length,3);assert.equal(f.w.measurePending,null);f.w.dispose();
});

test('direct video is explicitly pausable and no more than two local video decoders remain active',async()=>{
 const f=fixture(),create=f.dom.createElement;f.dom.body={appendChild(){}};f.dom.createElement=tag=>tag==='canvas'?create(tag):{paused:true,setAttribute(){},addEventListener(){},async play(){this.paused=false;},pause(){this.paused=true;},removeAttribute(name){delete this[name];},load(){},remove(){this.removed=true;}};const ids=[];for(let n=0;n<3;n++){const result=await f.w.create('browser',{url:'https://example.test/'+n+'.mp4'});ids.push(result.id);await f.w.view.playVideo(f.w.selected());}assert.equal(f.w.view.videos.size,2);assert(!f.w.view.videos.has(ids[0]));const item=f.w.selected(),entry=f.w.view.videos.get(item.id);f.studio.ctx.vrMode=true;f.w.openBrowser(item);assert(entry.video.paused);await f.w.openBrowser(item);assert(!entry.video.paused);f.w.view.stopVideo(item.id);assert(entry.video.removed&&entry.video.paused);assert(!f.w.view.videos.has(item.id));f.w.dispose();assert.equal(f.w.view.videos.size,0);
});
test('measurement captions face the real XR view rather than the desktop mirror camera',async()=>{
 const f=fixture();await f.w.create('measure',{points:[[0,0,0],[1,0,0]],position:[0,0,0]});const xrCamera=new THREE.PerspectiveCamera();xrCamera.rotation.y=.7;xrCamera.updateMatrixWorld(true);f.studio.ctx.vrMode=true;f.studio.ctx.renderer={xr:{getCamera:()=>xrCamera}};f.w.view.tick();const label=[...f.w.view.billboards][0],world=label.getWorldQuaternion(new THREE.Quaternion());assert(world.angleTo(xrCamera.quaternion)<1e-6);assert(world.angleTo(f.studio.ctx.camera.quaternion)>.5);f.w.dispose();
});
test('the demo migrates legacy drawings, restores the authored startup and keeps deleted panels removed',async()=>{
 const f=fixture();
 try{
  const SceneDocument=require('../../packages/project-model/src/SceneDocument.js').default;
  const editor=f.studio.editor, doc=editor.document=new SceneDocument({scene:f.scene});
  doc.registerRoom('hall', f.root);
  await doc.load({format:'hello-webxr-editor',version:1,imports:[],rooms:{hall:{overrides:[],additions:[]}},
   studio:{version:1,groups:[{id:'public-demo-transfer-hall',roomId:'hall',name:'Demostración',members:[]}]}});
  const {surfaceIds}=behaviorSchema.studio.demoWorkshopPanels;
  f.w.tick();
  const url = 'https://www.youtube.com/watch?v=M7lc1UVf-VE';
  await f.w.navigate(surfaceIds.browser,url);
  assert.equal(f.w.items.find(item=>item.id===surfaceIds.browser).url,url);
  f.w.contextKey = null;
  f.w.tick();
  assert.equal(f.w.items.find(item=>item.id===surfaceIds.browser).url,'smarttwin://start');
  const [board,monitor]=schema.stationItems();
  f.w.receive({revision:1,items:[{...board,id:'legacy-board',ownerId:'me',revision:1},
   {...monitor,...schema.webSource('https://example.test/lesson'),id:'legacy-monitor',ownerId:'me',revision:2},
   {kind:'stroke',id:'legacy-stroke',boardId:'legacy-board',ownerId:'me',revision:1,color:'#1268b5',width:.008,
    position:[0,0,0],quaternion:[0,0,0,1],points:[[0,0,0],[.2,.2,0]]}]});
  editor.active=true;editor.changeVersion=1;f.w.tick();
  assert.equal(f.w.projectSurfaces.size,3);
  assert.equal(f.w.items.find(item=>item.id===surfaceIds.browser).url,'smarttwin://start');
  assert(f.w.items.some(item=>item.id==='legacy-stroke'&&item.boardId===surfaceIds.board));
  for(const id of Object.values(surfaceIds)){
   const entry=f.w.view.nodes.get(id);
   assert.equal(doc.getEditableObject(entry.node), entry.surface.owner);
   assert.equal(entry.node.parent, entry.surface.owner);
  }
  assert.equal(f.w.view.group.visible,false);
  editor.active=false;f.w.tick();
  assert.equal(f.w.items.find(item=>item.id===surfaceIds.browser).url,'smarttwin://start');
  const pen=f.w.view.controls.find(node=>node.userData.workshopAction==='draw');
  f.studio.ctx.drivingVehicle='vehicle';f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'select');
  delete f.studio.ctx.drivingVehicle;f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'draw');
  doc.remove(f.w.projectSurfaces.get(surfaceIds.browser).owner);
  await doc.load(await doc.serialize());editor.changeVersion++;f.w.tick();
  await f.w.prepareStation();
  assert.equal(f.w.view.nodes.has(surfaceIds.browser),false);
  assert(!f.w.items.some(item=>item.stationSlot==='browser'));
 }finally{f.w.dispose();}
});
test('prepared station has physical tool controls, stores one board and monitor, and keeps writing on the same board',async()=>{
 const f=fixture();try{await f.w.prepareStation({position:[0,1.6,-2.5],quaternion:[0,0,0,1]});await f.w.prepareStation();assert.equal(f.w.items.length,2);const board=f.w.items.find(v=>v.stationSlot==='board'),monitor=f.w.items.find(v=>v.stationSlot==='browser');assert.equal(monitor.type,'home');assert(f.w.stationPrepared);assert(f.w.view.controls.length>=12);
  const pen=f.w.view.controls.find(v=>v.userData.workshopAction==='draw');f.w.controlPress({object:pen},f.controller);assert.equal(f.w.mode,'draw');assert.equal(f.w.selectedId,board.id);f.controller.position.set(-1.7,1.6,0);f.scene.updateMatrixWorld(true);f.w.press(f.controller);assert(f.w.gesture);f.controller.position.x+=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&v.boardId===board.id));
  const space=f.w.view.controls.find(v=>v.userData.workshopAction==='pen3d');f.w.controlPress({object:space},f.controller);assert.equal(f.w.mode,'pen3d');f.w.setSurfaceMode(false);f.w.press(f.controller);f.controller.position.y+=.2;f.scene.updateMatrixWorld(true);f.w.tick();await f.w.release(f.controller);await f.w.queue;assert(f.w.items.some(v=>v.kind==='stroke'&&!v.boardId));
  await f.w.navigate(monitor.id,'https://example.test/presentation');assert.equal(f.w.items.find(v=>v.id===monitor.id).url,'https://example.test/presentation');assert(f.w.view.controls.every(v=>v.parent),'Navigation retires old monitor controls.');
  f.studio.editor.active = true;
  f.w.view.tick();
  assert.equal(f.w.view.group.visible,false,'Session panels are hidden while editing the document.');
  f.studio.editor.active = false;
  f.w.view.tick();
  assert(f.w.view.nodes.get(monitor.id).node.visible);
  const count=f.w.items.length,other=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:k=>f.storage.get(k),setItem:(k,v)=>f.storage.set(k,v)}});other.syncContext();assert(other.stationPrepared);assert.equal(other.items.length,count);assert(other.items.some(v=>v.stationSlot==='board'));other.dispose();
 }finally{f.w.dispose();}
});
test('an authored monitor can be moved and resized while keeping the shared presentation',async()=>{
 const f=fixture();await f.w.prepareStation();const item=f.w.items.find(v=>v.stationSlot==='browser'),node=f.w.view.nodes.get(item.id).node,home=node.userData.browserHomeMap,map=new THREE.CanvasTexture(f.dom.createElement('canvas'));let disposed=0,homeDisposed=0;map.addEventListener('dispose',()=>disposed++);home.addEventListener('dispose',()=>homeDisposed++);f.studio.roomPresentation={targetPanelId:item.id,element:{readyState:4,videoWidth:1024,videoHeight:768},videoTexture:map};f.w.view.tick();assert.equal(node.userData.browserPanel.material.map,map);
 const owner=new THREE.Group(), config=behaviorSchema.defaultBehavior('workshopBrowser');
 Object.assign(config,{startUrl:'https://example.test/session',showAddress:true});
 Object.assign(owner.userData,{editorId:'custom-room-web',editorDescriptor:{type:'workshopSurface'},editorBehaviors:[config]});
 owner.position.set(0,1.6,-2);f.root.add(owner);
 f.studio.editor.document={getObjects:()=>[owner],getBehaviors:object=>object.userData.editorBehaviors};
 f.w.tick();
 const web=f.w.items.find(item=>item.url===config.startUrl),{node:target,address,frame,bar}=f.w.view.nodes.get(web.id);
 const screenState={presenterId:'presenter',monitor:{panelId:web.id}};
 f.studio.roomMedia={screen:{state:()=>screenState}};
 f.studio.roomPresentation.targetPanelId=web.id;f.w.view.tick();
 const panel=target.userData.browserPanel;
 assert.equal(panel.material.map,map);assert(target.userData.browserPresentationActive);
 f.studio.roomPresentation.element.error = {code:3};
 f.w.view.tick();
 assert.equal(panel.material.map,target.userData.browserHomeMap,'An invalid shared frame leaves the authored surface visible.');
 f.studio.roomPresentation.element.error = null;
 f.w.view.tick();
 assert.equal(panel.material.map,map,'The same monitor resumes when the shared frame is valid.');
 assert.equal(f.w.canSetAddress(f.w.items.find(item=>item.id===web.id)),false);
 assert.equal(address.visible,false);
 assert.equal(node.userData.browserPanel.material.map,home);assert(!node.userData.browserPresentationActive);

 const drag=async(action,delta)=>{
  const strip=bar.planes[0], controls=strip.userData.spatialPanelControls;
  strip.updateWorldMatrix(true,false);strip.geometry.computeBoundingBox();
  const {min,max}=strip.geometry.boundingBox,u=(controls.findIndex(control=>control.id===action)+.5)/controls.length;
  const point=strip.localToWorld(new THREE.Vector3(min.x+(max.x-min.x)*u,0,0));
  f.controller.position.copy(point).add(new THREE.Vector3(0,0,2));
  const hit=new THREE.Raycaster(f.controller.position,new THREE.Vector3(0,0,-1)).intersectObject(strip)[0];
  f.w.controlPress(hit,f.controller);
  assert.equal(f.w.panelGesture?.gesture.grip.kind,action);
  f.controller.position.add(delta);f.w.tick();await f.w.release(f.controller);
 };
 const original=owner.position.clone(),fit=panel.scale.clone();
 await drag('move',new THREE.Vector3(.22,.12,0));
 assert(frame.position.length()>.17);
 await drag('resize',new THREE.Vector3(.20,-.15,0));
 assert(frame.scale.x>1.1 && frame.scale.x===frame.scale.y);
 assert(owner.position.equals(original));
 assert(panel.scale.equals(fit));
 assert.equal(panel.material.map,map);
 const layout=f.w.view.capturePanelLayout()[web.id];

 screenState.presenterId=null;
 f.studio.roomPresentation.targetPanelId=null;f.w.view.tick();
 assert.equal(panel.material.map,target.userData.browserHomeMap);assert(!target.userData.browserPresentationActive);
 assert.deepEqual(f.w.view.capturePanelLayout()[web.id],layout);
 assert.equal(f.w.canSetAddress(f.w.items.find(item=>item.id===web.id)),true);
 assert.equal(address.visible,true);
 assert.equal(f.w.view.videos.size,0);f.w.dispose();assert.equal(disposed,0);assert.equal(homeDisposed,1);map.dispose();
});

test('removing a workshop screen cancels a pending choice without cancelling a new movable monitor',()=>{
 const {w,studio}=fixture(), id='web-monitor', screen={};
 studio.room={id:'room',role:'host'};
 studio.roomMedia={screen};
 w.syncContext();
 const monitor={...schema.item({kind:'browser',url:'https://example.test/'}),id,ownerId:'me',revision:1};
 screen.targetPanelId=id;
 w.receive({revision:1,items:[monitor]});
 assert.equal(screen.targetPanelId,id);
 w.receive({revision:2,items:[]});
 assert.equal(screen.targetPanelId,undefined);
 screen.targetPanelId=schema.ROOM_PRESENTATION_MONITOR_ID;
 w.receive({revision:3,items:[]});
 assert.equal(screen.targetPanelId,schema.ROOM_PRESENTATION_MONITOR_ID);
 w.dispose();
});

test('prepared board and browser are rounded floating surfaces without the old shells, legs or feet',async()=>{
 const f = fixture();
 try {
  await f.w.prepareStation();
  for (const item of f.w.items.filter(item => item.stationSlot)) {
   const {node, frame, planes, bar} = f.w.view.nodes.get(item.id);
   assert.equal(frame.parent, node);
   assert(!frame.children.some(part => part.geometry && /^Box/.test(part.geometry.type) && part.geometry.parameters.height > .3));
   assert(!frame.children.some(part => part.position.y < -1.4));
   const face = item.kind === 'board' ? frame.children.find(part => part.userData.workshopBoard) : node.userData.browserPanel;
   assert.equal(face.parent, frame);
   assert.equal(face.geometry.type, 'ShapeBufferGeometry');
   assert(face.material.transparent && face.material.depthTest && !face.material.depthWrite);
   assert(planes.includes(face));
   const strip = bar.planes[0], title = planes.find(part => part.userData.workshopAction === 'panel-move');
   strip.geometry.computeBoundingBox();
   title.geometry.computeBoundingBox();
   assert.equal(strip.position.y,title.position.y);
   assert(strip.position.y+strip.geometry.boundingBox.min.y > face.geometry.boundingBox.max.y);
   assert(strip.position.x+strip.geometry.boundingBox.min.x > title.position.x+title.geometry.boundingBox.max.x);
   assert.equal(strip.userData.spatialPanelControls.length,item.kind==='browser'?6:5);
   const tool = f.w.view.controls.find(part => part.userData.workshopId === item.id &&
    part.userData.workshopAction === (item.kind === 'board' ? 'draw' : 'browser'));
   if (item.kind === 'board') assert(face.geometry.boundingBox.min.y-tool.position.y < .25,'The main tools stay close to the surface.');
   else assert.equal(tool, undefined);
   assert(!planes.some(part => part.userData.spatialPanelHandle?.kind === 'resize'));
   const marks = face.getObjectByName('WorkshopResizeMarks');
   assert(marks);
   marks.geometry.computeBoundingBox();
   assert(face.geometry.boundingBox.containsBox(marks.geometry.boundingBox));
   for (const x of [-1,1]) for (const y of [-1,1]) {
    const uv = {x:.5+x*.47,y:.5+y*.46};
    assert.deepEqual(hitHandle({object:face,uv}),{kind:'resize',x,y});
   }
   assert.equal(hitHandle({object:face,uv:{x:.5,y:.5}}),null);
  }
  assert(f.w.view.controls.length >= 16);
 } finally { f.w.dispose(); }
});

test('the board corner can start a stroke while the drawing tool is active',async()=>{
 const f = fixture();
 try {
  await f.w.prepareStation();
  const board = f.w.items.find(item => item.stationSlot === 'board');
  const {frame,grip} = f.w.view.nodes.get(board.id);
  const face = frame.children.find(part => part.userData.workshopBoard);
  face.updateWorldMatrix(true,false);
  const point = face.localToWorld(new THREE.Vector3(-1.14,.64,0));
  const normal = new THREE.Vector3(0,0,1).transformDirection(face.matrixWorld);
  f.controller.position.copy(point).add(normal);
  f.controller.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,-1),normal.negate());
  const hit = f.w.hit(f.controller);
  assert.equal(hit.object,face);
  assert.equal(hitHandle(hit).kind,'resize');
  f.w.setMode('draw');
  f.w.controlPress(hit,f.controller);
  assert.equal(f.w.gesture?.boardId,board.id);
  assert.equal(grip.gesture,null);
 } finally { f.w.dispose(); }
});

test('board undo removes every part of a gesture and the eraser follows the input across separate marks',async()=>{
 const f=fixture();
 try {
  const {w,controller}=f, {id}=await w.create('board');
  const panel=w.view.nodes.get(id);
  assert(panel.planes.some(plane=>plane.userData.workshopAction==='draw'));
  w.stationAction('color:#e14343',id);
  w.stationAction('draw',id);
  const aim=x=>{controller.position.x=x;f.scene.updateMatrixWorld(true);};
  aim(-.45);w.press(controller);
  w.gesture.lastCommit=performance.now()-500;
  aim(-.25);w.tick();
  aim(1.5);w.tick();
  aim(.3);w.tick();
  aim(.5);await w.release(controller);
  await w.queue;
  const parts=w.items.filter(item=>item.boardId===id);
  assert.equal(parts.length,2);
  assert(parts[0].strokeGroup && parts.every(part=>part.strokeGroup===parts[0].strokeGroup && part.color==='#e14343'));
  assert.deepEqual(parts.map(part=>part.points.map(p=>p[0])),[[-.45,-.25],[.3,.5]]);
  await w.stationAction('undo-stroke',id);
  assert.equal(w.items.filter(item=>item.boardId===id).length,0);

  for(const x of [-.4,.4]){aim(x);w.press(controller);await w.release(controller);}
  await w.queue;
  assert.deepEqual(w.items.filter(item=>item.boardId===id).map(item=>item.points),[[[-.4,0,0]],[[.4,0,0]]]);
  w.stationAction('erase',id);
  w.eraser.whole=true;
  aim(-.4);w.press(controller);await w.gesture.erasing;
  aim(.4);w.tick();await w.gesture.erasing;
  await w.release(controller);
  assert.equal(w.items.filter(item=>item.boardId===id).length,0);
 } finally {f.w.dispose();}
});

test('Sketch captures small pen movements between frames, keeps pressure and grouped 3D undo',async()=>{
 const f=fixture(),w=f.w;
 try{
  const {id}=await w.create('board'),entry=w.view.nodes.get(id),object=entry.planes.find(o=>o.userData.workshopBoard);
  const hit=x=>({object,point:entry.frame.localToWorld(new THREE.Vector3(x,0,.037))});
  w.stationAction('draw',id);w.setBrush('pencil');w.width=.001;w.line='dot';w.opacity=.65;
  const pointer=w.pointerStroke(null,hit(0),{pointerType:'pen',pressure:.1},false);
  pointer.move(hit(.0006),{pressure:.6});pointer.move(hit(.0015),{pressure:.9});
  await pointer.end(false);await w.queue;
  const ink=w.items.find(row=>row.boardId===id);
  assert.deepEqual(ink.points,[[0,0,0],[.0006,0,0],[.0015,0,0]]);
  assert.deepEqual(ink.pressure,[.1,.6,.9]);
  assert.equal(ink.line,'dot');assert.equal(ink.brush,'pencil');assert.equal(ink.opacity,.65);
  w.stationAction('pen3d',id);w.setSurfaceMode(false);
  const ray=x=>new THREE.Ray(new THREE.Vector3(x,1,0),new THREE.Vector3(0,0,-1));
  const space=w.pointerStroke(null,ray(0),{pointerType:'mouse'},true);
  for(let i=1;i<=140;i++)space.move(ray(.001*i),{});
  await space.end(false);await w.queue;
  assert.equal(w.items.filter(row=>row.kind==='stroke'&&!row.boardId).length,2);
  await w.undoInk();assert.deepEqual(w.captureDrawings(),[ink]);
 }finally{w.dispose();}
});

test('keyboard width and inclination preserve earlier paint through packet seams, replay and undo',async()=>{
 const f=fixture(),{w}=f;
 try{
  const {id}=await w.create('board'),entry=w.view.nodes.get(id),object=entry.planes.find(o=>o.userData.workshopBoard);
  const hit=x=>({object,point:entry.frame.localToWorld(new THREE.Vector3(x,0,.037))});
  w.stationAction('draw',id);w.setBrush('brush');
  const drag=w.pointerStroke(null,hit(0),{pointerType:'mouse'},false);
  drag.move(hit(.02),{});
  w.adjustTip(1);drag.move(hit(.04),{});
  w.adjustTip(2);drag.move(hit(.06),{});
  assert.deepEqual(w.gesture.widths,[.014,.014,.011,.014]);
  w.gesture.lastCommit-=500;
  w.adjustTip(3);w.adjustTip(3);drag.move(hit(.08),{});
  w.adjustTip(4);drag.move(hit(.10),{});
  w.adjustTip(0);drag.move(hit(.12),{});
  await drag.end(false);await w.queue;
  const [a,b]=w.captureDrawings();
  assert.deepEqual(a.widths,[.014,.014,.011,.014]);
  assert.deepEqual(b.widths,[.014,.0099,.0121,.014]);
  assert.equal(b.strokeGroup,a.strokeGroup);
  assert.deepEqual(schema.savedItem(JSON.parse(JSON.stringify(b))).widths,b.widths);
  for(const v of [null,[],[.004,.009,.01,0],[.004,.009,.01,.041],[NaN,.002,.004,.003]]){
    assert.throws(()=>schema.savedItem({...b,widths:v}));
  }
  await w.undoInk();assert.equal(w.captureDrawings().length,0);
 }finally{w.dispose();}
});

test('a large keyboard change is blended along the stroke without resizing earlier samples',async()=>{
 const f=fixture(),{w}=f;
 try{
  const {id}=await w.create('board'),entry=w.view.nodes.get(id),object=entry.planes.find(o=>o.userData.workshopBoard);
  const hit=x=>({object,point:entry.frame.localToWorld(new THREE.Vector3(x,0,.037))});
  w.stationAction('draw',id);w.setBrush('oil');
  const drag=w.pointerStroke(null,hit(0),{pointerType:'mouse'},false);
  for(let i=0;i<5;i++)w.adjustTip(3);
  for(let i=1;i<=15;i++)drag.move(hit(i*.003),{});
  await drag.end(false);await w.queue;
  const [s]=w.captureDrawings();
  assert.equal(s.widths[0],.024);
  assert.equal(s.widths.at(-1),w.tipWidth);
  assert(s.widths.every((v,i)=>!i||s.widths[i-1]>=v&&s.widths[i-1]-v<.003));
 }finally{w.dispose();}
});

test('spray keyboard controls stay within the physical fan range and affect the GLB footprint',async()=>{
 const f=fixture(),{w,root}=f;
 try{
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshBasicMaterial());
  root.add(mesh);
  const ray=x=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
  w.setMode('pen3d');w.setBrush('spray');
  for(let i=0;i<50;i++)w.adjustTip(2);
  assert.equal(w.tipWidth,.24);
  const drag=w.pointerStroke(null,ray(0),{pointerType:'mouse'},true);
  for(let i=0;i<6;i++)w.adjustTip(3);
  assert.equal(w.brushTilt,75);
  drag.move(ray(.05),{});
  await drag.end(false);await w.queue;
  const [s]=w.captureDrawings();assert.equal(s.widths[0],.24);assert(s.widths.at(-1)<.063);
  const {surfacePatch}=require('../../packages/tools/collaboration/src/SurfaceInk.js');
  for(const bake of [false,true]){
   const layer=surfacePatch(mesh,s,bake),flow=layer.geometry.attributes.flow;
   assert(flow.getY(0)<flow.getX(0));
   layer.geometry.dispose();layer.material.dispose();
  }
  for(let i=0;i<60;i++)w.adjustTip(1);
  assert.equal(w.tipWidth,.001);
  w.adjustTip(0);assert.equal(w.tipWidth,.11);assert.equal(w.brushTilt,0);
 }finally{w.dispose();}
});

test('brush pressure follows speed and wheel without broad caps or repeated tips at packet seams',async()=>{
 const f=fixture(),w=f.w;
 try{
  const {id}=await w.create('board'),entry=w.view.nodes.get(id),object=entry.planes.find(o=>o.userData.workshopBoard);
  const hit=x=>({object,point:entry.frame.localToWorld(new THREE.Vector3(x,0,.037))});
  w.stationAction('draw',id);w.setBrush('brush');
  const drag=w.pointerStroke(null,hit(0),{pointerType:'mouse',timeStamp:0,pressure:.5},false);
  for(let i=1;i<=12;i++)drag.move(hit(i*.006),{timeStamp:i*35});
  const g=w.gesture;
  assert(g.pressure[0]<.08 && g.pressure.at(-1)>.8);
  for(let i=13;i<=23;i++)drag.move(hit(i*.006),{timeStamp:420+(i-12)*3});
  assert(g.pressure.at(-1)<.4);
  for(let j=0;j<7;j++)assert(g.dynamics.wheel(g,-100));
  for(let i=24;i<=35;i++)drag.move(hit(i*.006),{timeStamp:453+(i-23)*3});
  assert(g.pressure.at(-1)>.85);
  g.lastCommit-=500;
  for(let i=36;i<=47;i++)drag.move(hit(i*.006),{timeStamp:453+(i-23)*3});
  await drag.end(false);await w.queue;
  const [a,b]=w.captureDrawings();
  assert.equal(a.pressure.at(-1),b.pressure[0]);
  assert(a.pressure.at(-1)>.85&&b.pressure.at(-1)<.05);
  await w.undoInk();assert.equal(w.captureDrawings().length,0);
 }finally{w.dispose();}
});

test('stylus inclination narrows the same load and only spray accumulates over time',async()=>{
 const f=fixture(),w=f.w;
 try{
  const {id}=await w.create('board'),entry=w.view.nodes.get(id),object=entry.planes.find(o=>o.userData.workshopBoard);
  const hit=x=>({object,point:entry.frame.localToWorld(new THREE.Vector3(x,0,.037))});
  w.stationAction('draw',id);w.setBrush('oil');
  const drag=w.pointerStroke(null,hit(0),{pointerType:'pen',pressure:.1},false);
  drag.move(hit(.04),{pressure:.85,tiltX:0});
  drag.move(hit(.08),{pressure:.85,tiltX:65});
  const g=w.gesture;
  assert(g.pressure[2]<g.pressure[1]*.6);
  const before=g.pressure.slice();
  g.contactTime=performance.now()-900;w.tick();
  assert.deepEqual(g.pressure,before);
  drag.move(hit(.12),{pressure:.8});await drag.end(false);await w.queue;
  w.setBrush('spray');w.width=.24;
  const can=w.pointerStroke(null,hit(.14),{pointerType:'mouse'},false);
  w.gesture.contactTime-=900;w.tick();
  assert.equal(w.gesture.pressure[0],1);
  w.gesture.dynamics.wheel(w.gesture,100);can.move(hit(.19),{});
  await can.end(false);await w.queue;
  const spray=w.captureDrawings().at(-1);
  assert.equal(spray.width,.24);assert(spray.spread[1]<spray.spread[0]);
  assert.equal(spray.pressure[0],1);
  for(const invalid of [{width:.241},{brush:'oil'},{spread:[1]},{spread:[1,Infinity]},{spread:[1,1.2]}]){
   assert.throws(()=>schema.savedItem({...spray,...invalid}));
  }
 }finally{w.dispose();}
});

test('Sketch paints on contact by default, separates gaps and undoes one continuous gesture',async()=>{
 const {w,root}=fixture();
 try{
  const sculpture=new THREE.Mesh(new THREE.BoxBufferGeometry(.5,.5,.01),new THREE.MeshBasicMaterial());
  root.add(sculpture);
  const ray=x=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
  w.setMode('pen3d');w.setBrush('spray');
  assert.equal(w.surfacePainting,true);
  const miss=w.pointerStroke(null,ray(.7),{pointerType:'mouse'},true);
  assert.equal(!!w.gesture,false);
  await miss.end(false);
  const stroke=w.pointerStroke(null,ray(.01),{pointerType:'mouse'},true);
  assert.ok(w.gesture.surface);
  w.gesture.contactTime-=900;w.tick();
  assert.equal(w.gesture.pressure[0],1);
  stroke.move(ray(.02),{});
  stroke.move(ray(.65),{});
  stroke.move(ray(.11),{});
  await stroke.end(false);await w.queue;
  const items=w.captureDrawings();
  assert.equal(items.length,2);
  assert.equal(items[0].surface,items[1].surface);
  assert.equal(items[0].strokeGroup,items[1].strokeGroup);
  assert.equal(items[1].points.length,1);
  assert.equal(items[0].pressure[0],1);
  assert.ok(items.every(s=>s.faces.length===s.points.length && w.view.nodes.get(s.id).node.children.length===1));
  await w.undoInk();
  assert.equal(w.captureDrawings().length,0);
  assert.equal(w.view.ink.layers.size,0);
 }finally{w.dispose();}
});

test('Sketch preserves geometric figures, notes, styles and positions through local save, edit and erase',async()=>{
 const f=fixture(),w=f.w;
 try {
  const {id}=await w.create('board');
  w.stationAction('draw',id);
  const aim=x=>{f.controller.position.x=x;f.scene.updateMatrixWorld(true);};
  w.setShape('note');w.noteText='Zona A';
  aim(.1);w.press(f.controller);await w.release(f.controller);await w.queue;await flush();
  const first=w.items.find(i=>i.shape==='note');
  assert.equal(first.label,'Zona A');
  w.noteText='Zona B';w.paper='#ffb4cd';await w.editNote(first);
  aim(.1);w.press(f.controller);aim(.51);await w.release(f.controller);await w.queue;
  const saved=w.captureDrawings();
  assert.equal(saved.length,1);assert.equal(saved[0].label,'Zona B');
  assert.equal(saved[0].color,'#ffb4cd');assert.equal(saved[0].points[0][0],.51);
  await w.clearBoard(id);await w.send('restore-local-drawings',{drawings:saved});
  assert.equal(w.items.find(i=>i.shape==='note').label,'Zona B');
  w.setMode('erase');w.eraser.whole=true;aim(.66);w.press(f.controller);await w.queue;
  assert.equal(w.captureDrawings().length,0);
 }finally{w.dispose();}
});
test('rubbing is local, survives a copy, and undoes all eraser packets without deleting the original line',async()=>{
 const f=fixture(),{w,controller}=f;
 try{
  const {id}=await w.create('board');
  const aim=x=>{controller.position.x=x;f.scene.updateMatrixWorld(true);};
  w.stationAction('draw',id);w.blend='multiply';w.setShape('line');
  aim(-.4);w.press(controller);aim(.4);await w.release(controller);await w.queue;
  const original=w.captureDrawings()[0];
  assert.equal(original.blend,'multiply');
  w.useEraser();assert.equal(w.eraser.whole,false);
  aim(-.01);w.press(controller);w.adjustTip(1);aim(.01);w.tick();aim(.02);w.tick();
  w.gesture.lastCommit-=600;aim(.03);w.tick();await w.release(controller);await w.queue;
  const [line,...masks]=w.captureDrawings();
  assert.deepEqual(original,line);
  assert.equal(masks.length,2);
  for(const mask of masks){
   assert.equal(mask.brush,'eraser');assert.equal(mask.shape,'free');
   assert.equal(mask.hardness,.45);assert.equal(mask.strokeGroup,masks[0].strokeGroup);
   assert.equal(schema.savedItem(mask).opacity,.55);
  }
  assert(masks[0].widths.at(-1)<masks[0].width);
  const saved=w.captureDrawings();await w.clearBoard(id);
  await w.send('restore-local-drawings',{drawings:saved});
  await w.undoInk();assert.equal(w.captureDrawings().length,1);
  assert.deepEqual(w.captureDrawings()[0].points,original.points);
 }finally{w.dispose();}
});

test('paint recipes are captured once per gesture and replay with the ink history',async()=>{
 const {w,controller,scene}=fixture();
 try{
  const {id}=await w.create('board');
  w.stationAction('draw',id);w.setMedium('wash');w.mirror=true;
  const aim=x=>{controller.position.x=x;scene.updateMatrixWorld(true);};
  aim(-.4);w.press(controller);
  const recipe={...w.gesture.paint};assert.equal(recipe.wet,.94);
  w.pigment.wet=.1;
  for(let i=1;i<=130;i++){aim(-.4+i*.003);w.tick();}
  await w.release(controller);await w.queue;
  const saved=w.captureDrawings();
  assert.equal(saved.length,2);
  for(const stroke of saved){
    assert.deepEqual(stroke.paint,recipe);
    assert.deepEqual(schema.item(JSON.parse(JSON.stringify(stroke))).paint,recipe);
    for(const change of [{kind:'__proto__'},{kind:'oil'},{wet:2},{drag:NaN},{time:-1},{overDry:1}]){
      assert.throws(()=>schema.item({...stroke,paint:{...recipe,...change}}));
    }
    assert.throws(()=>schema.item({...stroke,blend:'sfumato'}));
  }
  await w.undoInk();assert.deepEqual(w.captureDrawings(),[]);
  await w.redoInk();assert.deepEqual(w.captureDrawings(),saved);
  w.setShape('line');assert.equal(w.activePaint,null);
  w.setMedium('graphite');w.gradePencil('4H');const hard=w.width;
  w.gradePencil('9B');assert(w.width>hard);assert.equal(w.pigment.load,1);
  w.setMedium('knife');w.adjustTip(1);w.adjustTip(5);assert.equal(w.width,.036);
  w.setMode('pen3d');assert.equal(w.activePaint,null);
 }finally{w.dispose();}
});

test('wet crossings pick up pigment, dry passes and previews preserve the base, and mixing keeps neutral tints',()=>{
 const {media,recipe,mix}=schema.sketch.pigments;
 assert.equal(mix('#ffff00','#0000ff',.5),'#008000');
 assert.equal(mix('#000000','#ffffff',.5),'#808080');
 assert.equal(mix('#235689','#ffffff',0),'#235689');
 const PaintLayer=require('../../packages/tools/collaboration/src/PaintLayer.js').default;
 const d={canvas:{width:96,height:96},save(){},restore(){},drawImage(){},setTransform(){}};
 let data;
 const ctx={createImageData(w,h){data=new Uint8ClampedArray(w*h*4);return {data};},putImageData(){}};
 const layer=new PaintLayer({createElement:()=>({getContext:()=>ctx})});
 const run=(kind,time,color,extra={},preview=false)=>{
   const stroke={brush:media[kind].brush,width:.03,color,points:[[-.07,0,0],[.07,0,0]],
     paint:{...recipe(kind),time,...extra},controller:preview};
   assert(layer.draw(d,stroke,[.192,.192]));
   assert(data.some(x=>x>0));
   return Array.from(data.slice(4*(48*96+48),4*(48*96+48)+4));
 };
 for(const kind of Object.keys(media))run(kind,0,'#1166ff',{},true);
 const blue=run('wash',100,'#0000ff',{},true);
 assert.equal(blue[1],0);
 run('oil',100,'#ffff00');
 const wet=run('wash',101,'#0000ff',{},true);
 assert(wet[1]>40);
 assert.deepEqual(run('wash',101,'#0000ff',{overDry:true},true),blue);
 assert.deepEqual(run('wash',700000,'#0000ff',{},true),blue);
 layer.reset(d);assert.deepEqual(run('wash',101,'#0000ff',{},true),blue);
 // An offset wet line is under the lower side of the brush only.
 layer.draw(d,{brush:'oil',width:.009,color:'#ffff00',points:[[-.07,-.01,0],[.07,-.01,0]],
   paint:{...recipe('oil'),time:100}},[.192,.192]);
 run('wash',101,'#0000ff',{},true);
 const green=y=>data[4*(y*96+48)+1];
 assert.equal(green(43),0);assert(green(53)>30);
 const ink={brush:'brush',width:.02,color:'#880033',points:[[-.07,0,0],[.07,0,0]],
   pressure:[1,1],paint:{...recipe('bristle'),time:0,wet:0,load:.45,drag:.8}};
 layer.reset(d);layer.draw(d,ink,[.192,.192]);
 const dry=data.slice();
 const total=(rgba,x)=>rgba.reduce((sum,n,i)=>sum+(i%4===3&&Math.abs((i>>2)%96-x)<7?n:0),0);
 assert(total(dry,24)>total(dry,72));
 layer.reset(d);layer.draw(d,{...ink,paint:{...ink.paint,load:1}},[.192,.192]);
 assert(total(data,72)>total(dry,72));
 layer.reset(d);layer.draw(d,ink,[.192,.192]);
 assert.deepEqual(data,dry);
});

test('studio media validate per-tool settings and keep unversioned artwork on the old renderer',()=>{
 const {media,profiles,presets,recipe}=schema.sketch.pigments;
 const mark={kind:'stroke',boardId:'study',shape:'free',line:'solid',points:[[0,0,0]]};
 for(const [kind,fields] of Object.entries(profiles)){
  const brush=media[kind].brush;
  for(const [,style] of presets[kind]){
   const {mm,...settings}=style,paint={...recipe(kind),...settings,time:500};
   const replay=p=>schema.savedItem({...mark,brush,width:mm/1000,paint:p}).paint;
   assert.deepEqual(replay(paint),paint);
   for(const field of Object.keys(fields)){
    for(const n of [undefined,101,-91,.9,NaN])assert.throws(()=>replay({...paint,[field]:n}));
   }
   const legacy={...paint};delete legacy.version;
   assert.throws(()=>replay(legacy));
   for(const key of Object.keys(fields))delete legacy[key];
   assert.deepEqual(replay(legacy),legacy);
   assert.throws(()=>replay({...paint,version:3}));
  }
 }
});

test('paint footprint, relief, contact with damp paper and powder transfer survive replay',()=>{
 const {media,recipe}=schema.sketch.pigments;
 const PaintLayer=require('../../packages/tools/collaboration/src/PaintLayer.js').default;
 const d={canvas:{width:96,height:96},save(){},restore(){},drawImage(){},setTransform(){}};
 let data;
 const ctx={createImageData(w,h){data=new Uint8ClampedArray(w*h*4);return {data};},putImageData(){}};
 const renderer=new PaintLayer({createElement:()=>({getContext:()=>ctx})});
 const run=(kind,extra={},color='#802020',preview=true,y=0,time=100)=>{
  renderer.draw(d,{brush:media[kind].brush,width:.032,color,points:[[-.038,y,0],[.038,y,0]],
    paint:{...recipe(kind),time,...extra},controller:preview},[.096,.096]);
  return data.slice();
 };
 const span=image=>Array.from({length:96},(_,i)=>image[4*(i*96+48)+3]).filter(a=>a>4).length;
 const pixel=(image,x,y,c)=>image[4*(96*y+x)+c];
 const narrow=run('knife',{angle:0,flat:10}),wide=run('knife',{angle:90,flat:10});
 assert(span(wide)>span(narrow)*4);
 const legacy=run('oil',{version:undefined,relief:undefined,pickup:undefined});
 const thin=run('oil',{relief:0}),thick=run('oil',{relief:100});
 assert.notDeepEqual(thin,thick);assert.notDeepEqual(legacy,thick);
 assert.deepEqual(thick,run('oil',{relief:100}));
 assert(span(run('wash',{bleed:100}))>span(run('wash',{bleed:0})));
 const wash=run('wash',{bleed:100},'#0000ff');
 run('wash',{bleed:100},'#ee0022',false,.018);
 const damp=run('wash',{bleed:100},'#0000ff',true,0,101);
 assert.notDeepEqual(wash,damp);
 assert.deepEqual(wash,run('wash',{bleed:100,overDry:true},'#0000ff',true,0,101));
 assert.deepEqual(wash,run('wash',{bleed:100},'#0000ff',true,0,100000));
 renderer.reset(d);
 assert.notDeepEqual(run('charcoal',{grain:0}),run('charcoal',{grain:100}));
 const blue=run('pastel',{pickup:100},'#0000ff');
 run('pastel',{load:1},'#ffff00',false);
 const dragged=run('pastel',{pickup:100},'#0000ff');
 assert(pixel(dragged,48,48,1)>35);
 assert.deepEqual(run('pastel',{pickup:0},'#0000ff'),blue);
 renderer.reset(d);
 assert.deepEqual(run('pastel',{pickup:100},'#0000ff'),blue);
});

test('undo and redo replay one gesture including mirror, whole erase and clearing one canvas',async()=>{
 const {w,controller,scene}=fixture();
 try{
  const {id}=await w.create('board');
  w.stationAction('draw',id);w.mirror=true;w.setBrush('highlight');w.tipMode='fine';
  const aim=x=>{controller.position.x=x;scene.updateMatrixWorld(true);};
  aim(-.4);w.press(controller);
  for(let i=1;i<=8;i++){aim(-.4+i*.02);if(i===4)w.gesture.lastCommit-=500;w.tick();}
  await w.release(controller);await w.queue;
  const saved=w.captureDrawings();
  assert.equal(saved.length,2);assert(saved.every(s=>s.mirror));
  assert.equal(saved[0].pressure[0],0);assert.equal(saved.at(-1).pressure.at(-1),0);
  await w.undoInk();assert.deepEqual(w.captureDrawings(),[]);
  await w.redoInk();assert.deepEqual(w.captureDrawings(),saved);
  w.useEraser();w.eraser.whole=true;aim(.34);w.press(controller);await w.release(controller);await w.queue;
  assert.deepEqual(w.captureDrawings(),[]);
  await w.undoInk();assert.deepEqual(w.captureDrawings(),saved);
  await w.redoInk();assert.deepEqual(w.captureDrawings(),[]);
  await w.undoInk();await w.clearBoard(id);await w.undoInk();
  assert.deepEqual(w.captureDrawings(),saved);
  await w.undoInk();w.setMode('draw');aim(.2);w.press(controller);await w.release(controller);await w.queue;
  const next=w.captureDrawings();await w.redoInk();assert.deepEqual(w.captureDrawings(),next);
  await w.undoInk();await w.redoInk();assert.deepEqual(w.captureDrawings(),next);
 }finally{w.dispose();}
});

test('all tips can narrow, reset on 5 and replay fine or even marks',async()=>{
 const {w,controller,scene}=fixture();
 try{
  const {id}=await w.create('board');w.stationAction('draw',id);
  const aim=x=>{controller.position.x=x;scene.updateMatrixWorld(true);};
  for(const brush of Object.keys(schema.sketch.brushes)){
   w.setBrush(brush);
   for(let i=0;i<65;i++)w.adjustTip(1);
   assert.equal(w.tipWidth,brush==='spray' ? .001:.0002);
   w.adjustTip(3);w.adjustTip(5);assert.equal(w.tipWidth,schema.sketch.tips[brush]/1000);
   w.tipMode='fine';aim(0);w.press(controller);
   for(let i=1;i<=20;i++){aim(i*.009);w.tick();}
   await w.release(controller);await w.queue;
   const s=w.captureDrawings().at(-1),points=s.spread||s.pressure;
   assert.equal(s.brush,brush);assert(points[0]<Math.max(...points));assert(points.at(-1)<Math.max(...points));
   w.tipMode='uniform';aim(.2);w.press(controller);aim(.25);w.tick();await w.release(controller);await w.queue;
   const even=w.captureDrawings().at(-1);
   if(brush!=='spray')assert.equal(even.pressure,undefined);
  }
 }finally{w.dispose();}
});

test('the sculpture eraser masks older paint on one object and preserves a new overpaint',async()=>{
 const {w,root}=fixture();
 try{
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshStandardMaterial());
  root.add(mesh);
  const ray=x=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
  const dot=async x=>{await w.pointerStroke(null,ray(x),{pointerType:'mouse'},true).end(false);await w.queue;w.tick();};
  w.setMode('pen3d');w.finish='metal';w.detail=.85;w.metalness=.68;w.roughness=.32;
  await dot(0);await dot(.1);
  const [a,b]=w.captureDrawings();
  const mat=s=>w.view.nodes.get(s.id).node.children[0].material;
  assert.equal(a.finish,'metal');assert.equal(mat(a).uniforms.detail.value,.85);
  w.useEraser();assert(w.erasing&&w.surfacePainting);
  await dot(0);
  const mask=w.captureDrawings()[2];
  assert.equal(mask.surface,a.surface);assert.equal(mask.brush,'eraser');
  assert.equal(mat(a).uniforms.rubCount.value,1);
  assert.equal(mat(b).uniforms.rubCount.value,0);
  const {surfacePatch}=require('../../packages/tools/collaboration/src/SurfaceInk.js');
  const baked=surfacePatch(mesh,a,'finish',[mask]);
  assert.equal(baked.material.uniforms.rubCount.value,1);
  assert.equal(baked.material.defines.BAKE_FINISH,1);
  assert.equal(baked.material.uniforms.roughness.value,.32);
  assert.equal(baked.material.uniforms.metalness.value,.68);
  assert.throws(()=>schema.item({...a,metalness:12}));
  assert.throws(()=>schema.item({...a,mirror:true}));
  baked.material.dispose();baked.geometry.dispose();
  w.setBrush('marker');await dot(0);
  assert.equal(mat(w.captureDrawings()[3]).uniforms.rubCount.value,0);
  await w.undoInk();await w.undoInk();w.tick();
  assert.equal(mat(a).uniforms.rubs.value,null);
  w.useEraser();w.eraser.whole=true;await dot(0);
  assert.deepEqual(w.captureDrawings().map(s=>s.id),[b.id]);
  await w.undoInk();w.tick();assert.deepEqual(w.captureDrawings(),[a,b]);
  assert(w.view.nodes.get(a.id).node.children[0].renderOrder<w.view.nodes.get(b.id).node.children[0].renderOrder);
  await w.redoInk();w.tick();assert.deepEqual(w.captureDrawings(),[b]);
 }finally{w.dispose();}
});

test('sculpting the painted mesh refits ray hits and pigment and preserves the original through undo, redo and comparison',async()=>{
 const {w,root}=fixture();
 const base=new THREE.PlaneBufferGeometry(1,1,40,40),mesh=new THREE.Mesh(base,new THREE.MeshStandardMaterial());
 const ray=(x=0)=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
 const begin=(x=0)=>w.pointerStroke(null,ray(x),{pointerType:'mouse'},true);
 const commit=async draw=>{await draw.end(false);await w.queue;w.tick();};
 const center=()=>mesh.geometry.attributes.position.getZ(840);
 const tangents=new Float32Array(base.attributes.position.count*4);
 for(let i=0;i<tangents.length;i+=4){tangents[i]=1;tangents[i+3]=-1;}
 base.setAttribute('tangent',new THREE.BufferAttribute(tangents,4));
 root.add(mesh);
 try{
  w.setMode('pen3d');w.setBrush('marker');w.setCoating('gold');
  await commit(begin());
  const ink=w.view.ink,layer=w.view.nodes.get(w.captureDrawings()[0].id).node;
  w.setSculpt('raise');
  const draw=begin();w.tick();
  assert.notEqual(mesh.geometry,base);assert(center()>0);
  const {getGeometryTree}=require('../../packages/render-three/src/GeometryAcceleration.js');
  const tree=getGeometryTree(mesh.geometry);
  const preview=center();
  await commit(draw);
  const raised=center(),s=w.captureDrawings()[1];
  assert(Math.abs(mesh.geometry.attributes.tangent.getZ(841))>.001);
  assert.equal(mesh.geometry.attributes.tangent.getW(841),-1);assert.equal(base.attributes.tangent.getZ(841),0);
  assert.equal(raised,preview);assert.equal(base.attributes.position.getZ(840),0);
  assert.equal(s.sculpt.tool,'raise');
  assert.deepEqual(schema.savedItem(JSON.parse(JSON.stringify(s))).sculpt,s.sculpt);
  const patch=layer.children[0].geometry;
  assert(patch.attributes.restPosition);
  assert(patch.attributes.position.array.some((n,i)=>i%3===2&&n>0));
  const hit=ink.pick(ray());
  assert(Math.abs(hit.world.z-raised)<1e-6);assert(Math.abs(hit.local[2])<1e-6);
  w.toggleClay();ink.tick();assert(ink.clay.visible);assert(!layer.visible);
  assert.equal(ink.clay.geometry,mesh.geometry);assert.notEqual(ink.clay.material,mesh.material);
  ink.comparing=true;ink.tick();assert.equal(mesh.geometry,base);assert.equal(layer.visible,false);
  assert(!ink.clay.visible);w.toggleClay();
  ink.comparing=false;ink.tick();assert.equal(center(),raised);assert.equal(layer.visible,true);
  w.setSculpt('raise');await commit(begin());
  assert.equal(getGeometryTree(mesh.geometry),tree);
  assert(Math.abs(tree.box.max.z-center())<1e-6&&center()>raised);
  await w.undoInk();w.tick();assert.equal(center(),raised);
  await w.undoInk();w.tick();assert.equal(mesh.geometry,base);
  await w.redoInk();w.tick();assert.equal(center(),raised);
  w.setSculpt('smooth');await commit(begin());assert(center()>0&&center()<raised);
  w.setSculpt('restore');w.sculpt.strength=1;await commit(begin());assert(Math.abs(center())<1e-7);
  w.setSculpt('carve');await commit(begin());assert(center()<0);
  w.setSculpt('grab');
  const before=mesh.geometry.attributes.position.array.slice();
  const motion=()=>{const d=begin();d.move(ray(.03),{pointerType:'mouse'});w.tick();return d;};
  const cancel=motion();assert(mesh.geometry.attributes.position.getX(840)>.001);
  await cancel.end(true);w.tick();assert.deepEqual(mesh.geometry.attributes.position.array,before);
  await commit(motion());assert(mesh.geometry.attributes.position.getX(840)>.001);
  for(const patch of [{tool:'__proto__'},{model:-1},{strength:1.1},{scale:[0,1,1]},{version:2},{tool:'grab',drag:[2,0,0]}])
   assert.throws(()=>schema.item({...s,sculpt:{...s.sculpt,...patch}}));
  w.view.clear();assert.equal(mesh.geometry,base);
 }finally{w.dispose();mesh.material.dispose();base.dispose();}
});

test('sculpting moves UV seam duplicates together and leaves a nearby disconnected surface unchanged',()=>{
 const SculptMesh=require('../../packages/tools/collaboration/src/SculptMesh.js').default;
 const front=new THREE.PlaneBufferGeometry(1,1,10,10).toNonIndexed().attributes.position.array;
 const both=new Float32Array(front.length*2);both.set(front);both.set(front,front.length);
 for(let i=front.length+2;i<both.length;i+=3)both[i]=-.001;
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(both,3));
 const mesh=new THREE.Mesh(g),edit=new SculptMesh(mesh);
 try{
  const action={id:'model',sculpt:{tool:'raise',scale:[1,1,1],model:edit.stamp,strength:.8},
   width:.32,points:[[0,0,0]],faces:[89]};
  edit.sync([{...action,id:'other',sculpt:{...action.sculpt,model:edit.stamp^1}}]);
  assert.deepEqual(edit.copy.attributes.position.array,both);
  edit.sync([action]);
  const copy=edit.copy.attributes.position.array,heights=[];
  for(let i=0;i<front.length;i+=3)if(!front[i]&&!front[i+1])heights.push(copy[i+2]);
  assert(heights.length>1&&heights[0]>0);assert.equal(new Set(heights).size,1);
  assert.deepEqual(copy.slice(front.length),both.slice(front.length));
  edit.sync([]);assert.deepEqual(copy,both);
 }finally{edit.dispose();g.dispose();mesh.material.dispose();}
});

test('sculpting across packets is one undo step and blocked on an incompatible replacement mesh',async()=>{
 const {w,root}=fixture();
 const base=new THREE.PlaneBufferGeometry(1,1,60,60),mesh=new THREE.Mesh(base,new THREE.MeshStandardMaterial());
 const other=new THREE.PlaneBufferGeometry(1,1,24,24);
 const ray=x=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
 root.add(mesh);
 try{
  w.setSculpt('raise');w.sculpt.width=.028;w.sculpt.strength=.1;
  const draw=w.pointerStroke(null,ray(-.45),{pointerType:'mouse'},true);
  for(let i=1;i<=150;i++)draw.move(ray(-.45+.006*i),{pointerType:'mouse'});
  await draw.end(false);await w.queue;w.tick();
  const saved=w.captureDrawings(),positions=mesh.geometry.attributes.position.array.slice();
  assert(saved.length>=2);assert.equal(new Set(saved.map(s=>s.strokeGroup)).size,1);
  await w.undoInk();w.tick();assert.equal(mesh.geometry,base);assert.equal(w.captureDrawings().length,0);
  await w.redoInk();w.tick();assert.deepEqual(mesh.geometry.attributes.position.array,positions);
  mesh.geometry=other;w.view.ink.collected=false;w.tick();
  assert.equal(mesh.geometry,other);assert.equal(w.view.ink.edits.size,0);
  await assert.rejects(w.art.snapshot(saved[0].surface));
  mesh.geometry=base;w.view.ink.collected=false;w.tick();
  assert.deepEqual(mesh.geometry.attributes.position.array,positions);
 }finally{w.dispose();mesh.material.dispose();base.dispose();other.dispose();}
});

test('sculpting by direct XR contact commits on lift, grabs in depth and cancels on tracking loss',async()=>{
 const f=fixture(),{w,root}=f,hand=trackWorkshopHand(f);
 const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1,40,40),new THREE.MeshStandardMaterial());
 try{
  hand.grip.position.set(.08,1.4,-.4);
  w.setSculpt('grab');w.xrTools.bind(hand.controller);w.tick();
  const tip=w.xrTools.tip(hand.controller);
  mesh.position.copy(tip);root.add(mesh);w.view.ink.collected=false;w.tick();
  assert(w.gesture?.sculpt&&w.gesture.controller.userData.xrDirectTouch);
  hand.grip.position.z+=.01;w.tick();w.tick();
  assert(mesh.geometry.attributes.position.getZ(840)>.001);
  hand.grip.position.z+=.06;w.tick();await w.queue;w.tick();
  assert(!w.gesture);
  const [s]=w.captureDrawings();assert.equal(s.sculpt.tool,'grab');assert(s.sculpt.drag[2]>.009);
  const before=mesh.geometry.attributes.position.array.slice();
  w.setSculpt('raise');hand.grip.position.z-=.07;w.tick();w.tick();
  assert(w.gesture?.sculpt);
  hand.controller.userData.xrHandContact.valid=false;w.tick();
  assert(!w.gesture);assert.deepEqual(mesh.geometry.attributes.position.array,before);
  assert.equal(w.captureDrawings().length,1);
 }finally{w.dispose();mesh.geometry.dispose();mesh.material.dispose();}
});

test('local detail keeps the original, watertight edges, paint, UVs and reversible fine edits',async()=>{
 const {w,root}=fixture(),base=new THREE.PlaneBufferGeometry(1,1,8,8);
 const mesh=new THREE.Mesh(base,new THREE.MeshStandardMaterial());root.add(mesh);
 const ray=x=>new THREE.Ray(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1));
 const commit=async(x=0)=>{
  const d=w.pointerStroke(null,ray(x),{pointerType:'mouse'},true);
  await d.end(false);await w.queue;w.tick();
 };
 try{
  w.setMode('pen3d');w.setCoating('gold');await commit();
  w.setSculpt('raise');w.sculpt.width=.20;await commit();
  const coarse=mesh.geometry.attributes.position.array.slice();
  w.setSculpt('refine');await commit();
  const g=mesh.geometry,{position:p,uv}=g.attributes,edges=new Map(),fine=p.array.slice();
  assert(g.index.count>base.index.count&&g.index.count<base.index.count*4);
  assert.deepEqual(fine.slice(0,coarse.length),coarse);
  for(let i=0;i<p.count;i++){
   assert.equal(uv.getX(i),.5+p.getX(i));assert.equal(uv.getY(i),.5+p.getY(i));
  }
  for(let i=0;i<g.index.count;i+=3){
   const ids=[0,1,2].map(k=>g.index.getX(i+k));
   const t=new THREE.Triangle(...ids.map(k=>new THREE.Vector3().fromBufferAttribute(p,k)));
   assert(t.getNormal(new THREE.Vector3()).z>0);
   for(let j=0;j<3;j++){
    const key=[ids[j],ids[(j+1)%3]].sort((a,b)=>a-b).join(',');
    edges.set(key,(edges.get(key)||0)+1);
   }
  }
  for(const [key,n] of edges){
   const [i,j]=key.split(',').map(Number);
   const outer=['getX','getY'].some(axis=>Math.abs(p[axis](i)+p[axis](j))===1);
   assert.equal(n,outer?1:2,key);
  }
  const [paint,,detail]=w.captureDrawings();
  assert.throws(()=>schema.item({...detail,points:detail.points.concat(detail.points),faces:detail.faces.concat(detail.faces)}));
  const ink=w.view.ink,layer=w.view.nodes.get(paint.id).node;
  ink.collect();ink.syncSculpt(w.items);w.tick();
  assert.equal(ink.targets.get(paint.surface),mesh);
  assert.equal(mesh.geometry,g);
  assert(layer.children[0].geometry.attributes.restPosition);
  await w.undoInk();w.tick();assert.deepEqual(mesh.geometry.attributes.position.array,coarse);
  await w.redoInk();w.tick();assert.deepEqual(mesh.geometry.attributes.position.array,fine);
  const height=()=>ink.pick(ray(.0625)).world.z,before=height();
  w.setSculpt('raise');w.sculpt.width=.04;await commit(.0625);
  assert(height()>before);
  ink.comparing=true;w.tick();assert.equal(mesh.geometry,base);assert.equal(base.attributes.position.getZ(40),0);
  ink.comparing=false;w.tick();assert(height()>before);
  await w.undoInk();w.tick();assert.equal(height(),before);
 }finally{w.dispose();mesh.material.dispose();base.dispose();}
});

test('sculpting wrist controls share diameter, force, reset and paint mode with desktop',()=>{
 const f=fixture(),{w}=f;
 try{
  const hand=trackWorkshopHand(f);
  w.xrTools.open('sketch');w.tick();
  const press=key=>{
   const r=w.xrTools.regions.find(r=>r.key===key);assert(r,key);
   w.controlPress({object:w.xrTools.menu,uv:{x:(r.x+r.width/2)/1024,y:1-(r.y+r.height/2)/832}},hand.controller);
  };
  press('pen3d');press('sculpt');
  for(const key of Object.keys(schema.sketch.sculptTools)){
   press('sculpt-'+key);assert.equal(w.sculpt.tool,key);assert(w.sculpting);
  }
  press('sculpt-grab');press('size+');press('force-');assert.equal(w.sculpt.width,.105);assert.equal(w.sculpt.strength,.3);
  press('clay');assert(w.sculpt.clay);
  w.adjustTip(5);assert.equal(w.sculpt.width,.1);assert.equal(w.sculpt.strength,.35);
  press('surface');assert(w.surfacePainting&&!w.sculpting);
 }finally{w.dispose();}
});

test('surface finishes snapshot the coating, keep the original, and replay masks for normal export',async()=>{
 const {w,root}=fixture();
 const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshStandardMaterial());
 root.add(mesh);
 try{
  const {surfacePatch}=require('../../packages/tools/collaboration/src/SurfaceInk.js');
  const ray=new THREE.Ray(new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1));
  const begin=()=>w.pointerStroke(null,ray,{pointerType:'mouse'},true);
  const commit=async draw=>{await draw.end(false);await w.queue;w.tick();};
  w.setMode('pen3d');
  assert.equal(w.inkStyle.coating,undefined);
  w.setCoating('bronze');
  const draw=begin();
  w.adjustCoating('relief',.98);
  await commit(draw);
  const [a]=w.captureDrawings();
  assert.deepEqual(a.coating,{version:1,kind:'bronze',wear:.68,relief:.5});
  assert.equal(a.color,'#bb7b44');assert.equal(a.metalness,.85);
  assert.deepEqual(schema.savedItem(JSON.parse(JSON.stringify(a))).coating,a.coating);
  const layer=w.view.nodes.get(a.id).node;
  assert.equal(layer.children[0].material.uniforms.depthEffect.value,.5);
  w.view.ink.comparing=true;w.view.ink.tick();assert.equal(layer.visible,false);
  w.view.ink.comparing=false;w.view.ink.tick();assert.equal(layer.visible,true);
  w.useEraser();assert.equal(w.inkStyle.coating,undefined);
  await commit(begin());
  const mask=w.captureDrawings()[1];
  const patch=surfacePatch(mesh,a,'normalMap',[mask]);
  assert.equal(patch.material.defines.BAKE_NORMAL,1);
  assert.equal(patch.material.defines.COAT_BRONZE,1);
  assert.equal(patch.material.uniforms.rubCount.value,1);
  assert.equal(patch.material.uniforms.abrasion.value,.68);
  patch.material.dispose();patch.geometry.dispose();
  assert.equal(mesh.material.normalMap,null);assert.equal(mesh.material.color.getHex(),0xffffff);
  await w.undoInk();await w.undoInk();await w.redoInk();w.tick();
  assert.deepEqual(w.captureDrawings(),[a]);
  w.setMode('pen3d');w.setFinish('matte');assert.equal(w.inkStyle.coating,undefined);
  w.adjustCoating('relief',2);assert.equal(w.inkStyle.coating.relief,1);
  w.setSurfaceMode(false);assert.equal(w.inkStyle.coating,undefined);
  for(const coating of [null,{...a.coating,kind:'__proto__'},{...a.coating,version:2},{...a.coating,relief:1.2},
    {...a.coating,wear:-1},{...a.coating,wear:NaN},{...a.coating,relief:'0'}])assert.throws(()=>schema.item({...a,coating}));
  for(const item of [mask,{...a,finish:undefined,metalness:undefined,roughness:undefined}])
    assert.throws(()=>schema.item({...item,coating:a.coating}));
 }finally{w.dispose();mesh.material.dispose();mesh.geometry.dispose();}
});

test('the sculpture eyedropper samples once without painting and releases GPU targets on failure',()=>{
 const {w,root}=fixture();
 const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshStandardMaterial({color:0xff0000}));
 const {substrateColor}=require('../../packages/tools/collaboration/src/SurfaceInk.js');
 root.add(mesh);
 try{
  w.setMode('pen3d');w.setCoating('repair');w.pickingColor=true;
  const ray=new THREE.Ray(new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1));
  w.pointerStroke(null,ray,{pointerType:'mouse'},true);
  assert.equal(w.pickingColor,false);assert.equal(w.color,'#ff0000');assert(!w.gesture);
  assert.equal(w.captureDrawings().length,0);
  const hit=w.view.ink.pick(ray);
  assert.deepEqual(hit.uv.toArray(),[.5,.5]);
  const texture=new THREE.Texture();
  let released=false;
  texture.addEventListener('dispose',()=>{released=true;});
  const before={},renderer={target:before,xr:{enabled:true},getContext:()=>({isContextLost:()=>false}),
    setRenderTarget(t){this.target=t;},getRenderTarget(){return this.target;},render(){throw Error('GPU');}};
  assert.throws(()=>substrateColor(renderer,{map:texture},hit.uv),/GPU/);
  assert.equal(renderer.target,before);assert.equal(renderer.xr.enabled,true);assert.equal(released,false);
  texture.dispose();
 }finally{w.dispose();mesh.material.dispose();mesh.geometry.dispose();}
});

test('immersive sculpture palette selects and fine tunes the same surface material as desktop',()=>{
 const f=fixture(),{w}=f;
 try{
  const hand=trackWorkshopHand(f);
  w.xrTools.open('sketch');w.tick();
  const press=key=>{
   const r=w.xrTools.regions.find(r=>r.key===key);assert(r,key);
   w.controlPress({object:w.xrTools.menu,uv:{x:(r.x+r.width/2)/1024,y:1-(r.y+r.height/2)/832}},hand.controller);
  };
  press('pen3d');press('materials');
  for(const key of Object.keys(schema.sketch.coatings)){
   press('coat-'+key);
   assert.equal(w.coating?.kind||'plain',key);
   assert.equal(w.finish,schema.sketch.coatings[key].finish);
  }
  press('coat-gold');press('relief+');press('wear-');press('roughness+');press('metalness-');
  assert.equal(w.coating.relief,.39);assert.equal(w.coating.wear,.03);
  assert.equal(w.roughness,.27);assert.equal(w.metalness,.91);
  press('relief');assert.equal(w.coating.relief,.34);
  press('return');press('tint');assert.equal(w.inkStyle.coating,undefined);
  press('materials');press('sample-coat');assert(w.pickingColor);
  assert.equal(w.xrTools.menu.visible,false);
 }finally{w.dispose();}
});

test('validate eraser, blending and material inputs for room and saved copies',()=>{
 const e={kind:'stroke',brush:'eraser',shape:'free',line:'solid',points:[[0,0,0]],width:.12,hardness:0,opacity:.25,boardId:'b'};
 assert.equal(schema.item(e).width,.12);
 for(const overrides of [{hardness:-1},{hardness:1.01},{hardness:NaN},{width:.121},{blend:'multiply'},{shape:'line'},{boardId:undefined,points:[[0,0,0],[0,.1,0]]},
  {brush:'marker',width:.01,blend:'copy'},{brush:'marker',width:.01,finish:'metal',detail:.4}]){
   assert.throws(()=>schema.item({...e,...overrides}));
 }
 const s={...e,brush:'oil',width:.01,boardId:undefined,surface:'ink-1234',faces:[0],finish:'patina',detail:.65};
 assert.equal(schema.item(s).detail,.65);
 for(const overrides of [{detail:NaN},{finish:'__proto__'},{blend:'screen'}])assert.throws(()=>schema.item({...s,...overrides}));
});

test('freehand board curves keep the first and last point and avoid rounding geometric edges',()=>{
 const {paintStroke}=require('../../packages/tools/collaboration/src/SketchRender.js');
 const lines=[],curves=[];
 const d={beginPath(){},stroke(){},moveTo:(...p)=>lines.push(p),lineTo:(...p)=>lines.push(p),quadraticCurveTo:(...args)=>curves.push(args)};
 const points=[[0,0,0],[.01,.002,0],[.02,0,0],[.02,.03,0]];
 const s={points,shape:'free',width:.004,brush:'marker',line:'solid',color:'#0f2382'};
 paintStroke(d,s,2400,1400);
 assert.deepEqual(lines[0],[1200,700]);
 assert.deepEqual(lines.at(-1),[1220,670]);
 assert.deepEqual(lines.at(-2),[1220,700]);
 assert.deepEqual(curves,[[1210,698,1215,699]]);
 curves.length=lines.length=0;
 paintStroke(d,{...s,shape:'rect'},2400,1400);
 assert.equal(curves.length,0);
 assert.equal(lines.length,points.length);
});

test('Sketch validates style and pressure, bounds note positions and builds finite shapes and tools',()=>{
 const {outline,brushes,lines}=schema.sketch;
 const {spatialStroke,instrument}=require('../../packages/tools/collaboration/src/SketchRender.js');
 const item={kind:'stroke',boardId:'art',points:[[0,0,0],[.35,.24,0]]};
 for(const invalid of [{brush:'x'},{shape:'__proto__'},{opacity:NaN},{line:'toString'},{pressure:[1]},{width:0},{shape:'note'}]){
  assert.throws(()=>schema.item({...item,...invalid}));
 }
 const note={...item,shape:'note',label:'Etiqueta',points:[[20,-20,9]]};
 assert.deepEqual(schema.item(note).points,[[.96,-.54,0]]);
 assert.throws(()=>schema.item({...note,boardId:undefined}));
 for(const shape of ['rect','ellipse','triangle','arrow','line']){
  const points=outline(shape,...item.points);
  if(['rect','ellipse','triangle'].includes(shape))assert(schema.sketch.distance(points[0],points.at(-1))<.00001);
  for(const brush of Object.keys(brushes)){
   const pen=instrument(brush,'#f13131');
   assert(pen.children.every(o=>o.userData.equipmentComponentId));
   const bounds=new THREE.Box3().setFromObject(pen);
   assert(Math.abs(bounds.min.z)<.00001 && bounds.max.z<.22);
   for(const line of Object.keys(lines)){
    const obj=spatialStroke({shape,brush,line,points,color:'#123456',width:.008});
    const buffer=obj.geometry.attributes.position;
    assert(buffer.count>0&&buffer.count<60000&&buffer.array.every(Number.isFinite));
    obj.geometry.dispose();obj.material.dispose();
   }
  }
 }
});

test('Sketch XR keeps the active palette in sync and places a label with its spatial keyboard',async()=>{
 const {w,studio,controller,scene}=fixture();
 try{
  studio.ctx.vrMode=true;
  const {id}=await w.create('board');
  w.stationAction('sketch',id);w.tick();
  const entry=w.view.nodes.get(id);
  const option=key=>entry.boardTools.find(tool=>tool.userData.sketchSetting===key);
  assert.equal(option('color').visible,true);
  const before=option('color').material.map.version;
  w.stationAction('sketch:color',id);w.tick();
  assert(option('color').material.map.version>before);
  w.stationAction('sketch:note',id);w.tick();
  const kb=w.monitorAddress;
  assert(kb.mesh?.visible && kb.note && w.controlsState.colliderMesh.includes(kb.mesh));
  for(const key of 'caja 4')kb.key(key);
  await kb.apply();
  assert.equal(w.noteText,'caja 4');
  assert.equal(kb.mesh,null);
  controller.position.x=.15;scene.updateMatrixWorld(true);
  w.press(controller);
  assert.equal(w.gesture?.shape,'note');
  await w.release(controller);await w.queue;
  assert(w.items.some(item=>item.shape==='note'&&item.boardId===id&&item.label==='caja 4'));
 }finally{w.dispose();}
});

test('fine spray spans the full outline with a bounded repeatable particle count',()=>{
 const {spatialStroke}=require('../../packages/tools/collaboration/src/SketchRender.js');
 const stroke={color:'#1268b5',brush:'spray',width:.001,line:'solid',shape:'rect',points:schema.sketch.outline('rect',[0,0,0],[5,4,0])};
 const a=spatialStroke(stroke),b=spatialStroke(stroke);
 try{
  const points=a.geometry.attributes.position;
  assert(points.count<=8000);
  assert.deepEqual(points.array,b.geometry.attributes.position.array);
  assert(Math.abs(points.getX(points.count-1))<.002);
  assert(Math.abs(points.getY(points.count-1))<.01);
 }finally{for(const mesh of [a,b]){mesh.material.dispose();mesh.geometry.dispose();}}
});

const {dimensionPoints,measurementText}=require('../../packages/tools/collaboration/src/WorkshopMeasure.js');
test('object dimensions follow rotated local axes, include scale, filter helpers and isolate an instance',()=>{
 const scene=new THREE.Group(),group=new THREE.Group();group.userData.editorId='rack';scene.add(group);
 group.rotation.set(.18,.61,-.31);group.position.set(1.4,2.5,-8.72);group.scale.set(1.5,.5,2);
 const leaf=new THREE.Mesh(new THREE.BoxBufferGeometry(1,3,.4),new THREE.MeshBasicMaterial());
 const helper=new THREE.Mesh(new THREE.BoxBufferGeometry(20,20,20),leaf.material);
 helper.userData.editorRuntimeHelper=true;group.add(leaf,helper);
 const measure=object=>schema.item({kind:'measure',dimension:true,unit:'mm',points:dimensionPoints(object,scene)});
 const result=measure({object:leaf});
 assert.deepEqual(result.metrics.dimensions.map(n=>Math.round(n*1000)),[1500,1500,800]);
 assert.equal(measurementText(.112,'mm'),'112 mm');
 assert.equal(measurementText(.112,'cm'),'11,2 cm');
 assert.equal(measurementText(.5,'cm',true),'5000,0 cm²');
 const instances=new THREE.InstancedMesh(leaf.geometry,leaf.material,2);scene.add(instances);
 instances.setMatrixAt(0,new THREE.Matrix4().makeTranslation(4,1,2));
 instances.setMatrixAt(1,new THREE.Matrix4().makeScale(2,1,.5));
 assert.deepEqual(measure({object:instances,instanceId:1}).metrics.dimensions.map(n=>Math.round(n*1000)),[2000,3000,200]);
 assert.throws(()=>measure({object:instances}),/individual/);
 assert.throws(()=>schema.item({...result,unit:'inch'}),/Unidad/);
 assert.throws(()=>schema.item({...result,points:[[0,0,0],[1,0,0],[1,1,0],[0,0,1]]}),/perpendiculares/);
 assert.throws(()=>schema.item({...result,area:true}),/cota/);
 assert.deepEqual(schema.savedItem({...result,metrics:{dimensions:[0,0,0]}}).metrics,result.metrics);
});
test('meter measures a module, constrains the next point, restores annotations and undoes just the last measure',async()=>{
 const {w,scene,controller}=fixture();
 try{
  await w.create('module',{module:'block',size:[.8,.6,.4],position:[0,1.6,-2]});
  scene.updateMatrixWorld(true);
  w.setMode('dimensions');w.meter.unit='cm';
  await w.press(controller);await w.meter.confirm();await w.queue;await flush();
  const box=w.items.find(i=>i.dimension);
  assert(box);assert.equal(box.unit,'cm');
  assert.deepEqual(box.metrics.dimensions.map(v=>Math.round(100*v)),[80,60,40]);
  assert.equal(w.view.billboards.size,3);
  for(const label of w.view.billboards)assert(label.position.y>box.points[0][1],'Cota por debajo de la base del objeto');
  w.setMode('distance');w.meter.axis=1;
  w.press(controller);await w.meter.confirm();assert.equal(w.points.length,1);
  controller.position.set(.25,1.72,0);scene.updateMatrixWorld(true);
  w.updateCursor();w.press(controller);await w.meter.confirm();await w.queue;await flush();
  const all=w.captureMeasures();assert.equal(all.length,2);
  assert(Math.abs(all[1].metrics.length-.25)<1e-6);
  await w.undo();assert.equal(w.captureMeasures().length,1);
  await w.send('restore-local-drawings',{drawings:[],measures:all});
  assert.equal(w.captureMeasures().length,2);
  await w.send('restore-local-drawings',{drawings:[]});
  assert.equal(w.captureMeasures().length,2);
  await w.send('restore-local-drawings',{drawings:[],measures:[]});
  assert.equal(w.captureMeasures().length,0);
 }finally{w.dispose();}
});

test('artwork keeps physical canvas dimensions, isolates copies and replays past both former ink limits',async()=>{
 const f=fixture(),{w}=f;
 try{
  assert.throws(()=>schema.item({kind:'board',canvasFormat:'constructor'}));
  for(const [key,size] of Object.entries(schema.CANVASES)){
   await w.art.create(key);
   const entry=w.view.nodes.get(w.selectedId);
   const plane=entry.planes.find(p=>p.userData.workshopBoard);
   assert.deepEqual([plane.geometry.parameters.width,plane.geometry.parameters.height],size);
   assert.equal([...w.view.nodes.values()].filter(e=>e.item.canvasFormat).length,1);
  }
  const id=w.selectedId;
  const strokes=Array.from({length:175},(_,i)=>({kind:'stroke',boardId:id,shape:'free',brush:'marker',
   points:Array.from({length:80},(_,j)=>[j*.002,i*.001,0])}));
  await w.send('restore-local-drawings',{drawings:strokes});
  await w.send('create',{item:strokes[0]});
  const {board,strokes:ink}=await w.art.snapshot(id);
  assert.equal(ink.length,176);
  assert.equal(schema.objectCount(w.items),5);
  const {id:copy}=await w.send('open-artwork',{board,strokes:ink,target:id,pose:w.spawnPose()});
  assert.notEqual(copy,id);
  await w.undoBoard(copy);
  assert.equal(w.items.filter(s=>s.boardId===copy).length,175);
  assert.equal(w.items.filter(s=>s.boardId===id).length,176);
  const other=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:k=>f.storage.get(k)}});
  other.syncContext();assert.equal(other.captureDrawings().length,351);other.dispose();
 }finally{w.dispose();}
});

test('the landscape exercise starts a separate editable canvas with a masked light layer',async()=>{
 const {w}=fixture();
 try{
  await w.art.create('portrait');
  const original=w.selectedId;
  await w.art.openStudy();
  assert.notEqual(w.selectedId,original);
  assert.equal(w.art.targets().size,2);
  assert.equal(w.canvasLayers().length,10);
  const glints=w.canvasLayers().find(l=>l.name==='Reflejos');
  assert.equal(glints.blend,'screen');
  assert.equal(w.captureDrawings().filter(s=>s.mask&&s.layerId===glints.id).length,1);
  w.chooseLayer(glints.id);
  await w.editLayer('clearMask');
  assert(!w.captureDrawings().some(s=>s.mask));
  await w.undoInk();assert(w.captureDrawings().some(s=>s.mask));
  w.art.focus(original);assert.equal(w.canvasLayers().length,1);
 }finally{w.dispose();}
});

test('paint layers preserve old drawings and isolate edits, copies, masks, undo and redo',async()=>{
 const f=fixture(),{w}=f;
 try{
  await w.art.create('portrait');
  const id=w.selectedId;
  const mark={kind:'stroke',boardId:id,shape:'free',line:'solid',brush:'marker',points:[[-.1,0,0],[.1,0,0]]};
  await w.send('create',{item:mark});
  assert.equal(w.activeLayer().id,'base');assert.equal(w.selected().layers,undefined);
  await w.editLayer('add');
  const top=w.activeLayer().id;
  assert.notEqual(top,'base');
  await w.editLayer('set','visible',false,'base');
  assert.equal(w.activeLayer().id,top);
  assert.equal(w.canvasLayers()[0].visible,false);
  await w.undoInk();assert.equal(w.activeLayer().id,top);
  assert.equal(w.canvasLayers()[0].visible,true);
  w.setLayerMask('hide');
  await w.editLayer('set','maskEnabled',false);
  assert.equal(w.maskTool,null);assert.equal(w.mode,'draw');
  await w.undoInk();assert.equal(w.activeLayer().maskEnabled,true);
  await w.editLayer('set','name','Luces');
  await w.editLayer('set','opacity',.45);
  await w.editLayer('set','blend','screen');
  const ink={...mark,layerId:top,strokeGroup:'sample',color:'#123456'};
  await w.send('create',{item:ink});
  const mask={...ink,brush:'eraser',mask:'hide',hardness:1,opacity:.5,strokeGroup:'mask'};
  await w.send('create',{item:mask});
  await w.editLayer('clearMask');
  assert.equal(w.captureDrawings().length,2);
  await w.undoInk();assert.equal(w.captureDrawings().at(-1).mask,'hide');
  await w.editLayer('duplicate');
  const copy=w.activeLayer().id;
  assert.equal(w.captureDrawings().length,5);
  assert.equal(w.activeLayer().blend,'screen');
  assert.notEqual(w.captureDrawings().at(-1).strokeGroup,mask.strokeGroup);
  await w.editLayer('down');assert.equal(w.canvasLayers()[1].id,copy);
  await w.editLayer('remove');assert.equal(w.captureDrawings().length,3);
  await w.undoInk();assert.equal(w.captureDrawings().length,5);
  assert.equal(w.activeLayer().id,copy);
  await w.redoInk();assert.equal(w.captureDrawings().length,3);
  w.chooseLayer(top);
  await w.editLayer('set','locked',true);
  await assert.rejects(w.send('create',{item:ink}),/Desbloquea/);
  await assert.rejects(w.editLayer('remove'),/Desbloquea/);
  await w.undoInk();assert.equal(w.activeLayer().locked,false);
  await w.editLayer('set','visible',false);
  await assert.rejects(w.send('create',{item:ink}),/visible/);
  const {board,strokes}=await w.art.snapshot(id);
  const {id:restored}=await w.send('open-artwork',{board,strokes,target:id,pose:w.spawnPose()});
  assert.deepEqual(w.items.find(i=>i.id===restored).layers,board.layers);
  assert.deepEqual(w.items.filter(s=>s.boardId===restored).map(s=>[s.layerId,s.mask]),[[undefined,undefined],[top,undefined],[top,'hide']]);
  const other=new RoomWorkshop(f.studio,{document:f.dom,storage:{getItem:k=>f.storage.get(k)}});
  other.syncContext();assert.deepEqual(other.items.find(i=>i.id===restored).layers,board.layers);other.dispose();
  assert.throws(()=>schema.item({...board,layers:[]}));
  assert.throws(()=>schema.item({...board,layers:[board.layers[0],board.layers[0]]}));
  for(const bad of [{opacity:2},{locked:'true'},{blend:'destination-out'},{name:''}]){
    assert.throws(()=>schema.item({...board,layers:[{...board.layers[0],...bad}]}));
  }
  assert.throws(()=>schema.item({...ink,mask:'hide'}));
  assert.throws(()=>schema.item({...mask,mask:'erase'}));
  await assert.rejects(w.send('create',{item:{...ink,layerId:'missing'}}),/capa/);
 }finally{w.dispose();}
});

test('XR brush contact on a sculpture follows the physical nib and stops on lift',async()=>{
 const f=fixture(),{w,root}=f;
 try{
  const hand=trackWorkshopHand(f);
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshBasicMaterial());
  mesh.position.set(0,1.4,-.5);root.add(mesh);f.scene.updateMatrixWorld(true);
  w.setMode('pen3d');w.setBrush('oil');w.xrTools.bind(hand.controller);
  const touch=(x,z)=>{hand.grip.position.set(x,1.4,-.5+.077+z);w.tick();};
  touch(0,.04);assert(!w.gesture);
  touch(0,.003);assert(w.gesture?.surface);
  touch(.026,.002);touch(.045,-.002);
  touch(.045,.05);await w.queue;
  assert(!w.gesture);
  const [ink]=w.captureDrawings();
  assert.equal(ink.brush,'oil');assert.equal(ink.points.length,3);
  assert(ink.points.every(p=>p[2]===0));
  const {surfacePatch}=require('../../packages/tools/collaboration/src/SurfaceInk.js');
  const patch=surfacePatch(mesh,ink,true);
  const {uv,position}=patch.geometry.attributes;
  assert.equal(uv.count,position.count);
  for(let i=0;i<uv.count;i++){
   assert(Math.abs(uv.getX(i)-position.getX(i)-.5)<1e-6);
   assert(Math.abs(uv.getY(i)-position.getY(i)-.5)<1e-6);
  }
  patch.geometry.dispose();patch.material.dispose();
  w.setBrush('spray');touch(0,.002);assert(!w.gesture,'The nozzle needs an explicit trigger.');
 }finally{w.dispose();}
});

test('immersive art menu creates a portrait canvas and enforces the physical edges',async()=>{
 const f=fixture(),{w}=f;
 try{
  const hand=trackWorkshopHand(f);
  w.xrTools.open('sketch');w.tick();
  const press=key=>{
   const r=w.xrTools.regions.find(r=>r.key===key);assert(r,key);
   w.controlPress({object:w.xrTools.menu,uv:{x:(r.x+r.width/2)/1024,y:1-(r.y+r.height/2)/832}},hand.controller);
  };
  press('art');press('portrait');press('canvas');await w.queue;await flush();
  assert.equal(w.selected().canvasFormat,'portrait');assert.equal(w.mode,'draw');
  w.xrTools.open('sketch');w.tick();press('layers');press('layer-add');await w.queue;await flush();
  assert.equal(w.canvasLayers().length,2);
  press('opacity-dec');await w.queue;await flush();assert.equal(w.activeLayer().opacity,.9);
  press('mask-hide');assert.equal(w.maskTool.mode,'hide');
  press('mask-reveal');assert.equal(w.maskTool.mode,'reveal');
  press('paint-layer');assert.equal(w.maskTool,null);
  press('return');press('pigments');press('paint-knife');press('contact');
  press('technique-0');assert.equal(w.pigment.flat,7);
  press('angle-');assert.equal(w.pigment.angle,15);
  press('angle');assert.equal(w.pigment.angle,65);
  press('return');press('paint-wash');press('contact');
  press('bleed+');assert.equal(w.pigment.bleed,67);press('return');
  press('wet-');assert.equal(w.activePaint.wet,.84);
  press('mix-wet');assert.equal(w.pigment.overDry,true);
  press('paint-graphite');press('grade-4H');assert.equal(w.width,.0006);
  press('paint-oil');press('mix-use');assert.equal(w.color,w.mixedColor);
  press('use');
  w.setBrush('pencil');w.xrTools.bind(hand.controller);
  const frame=w.view.nodes.get(w.selectedId).frame;
  const touch=x=>{hand.grip.position.copy(frame.localToWorld(new THREE.Vector3(x,.05,.037+.043+.002)));w.tick();};
  touch(.18);assert(!w.gesture);
  touch(.11);assert(w.gesture);touch(.12);touch(.2);await w.queue;
  assert(!w.gesture);assert.equal(w.captureDrawings()[0].boardId,w.selectedId);
  assert.equal(w.captureDrawings()[0].layerId,w.activeLayer().id);
 }finally{w.dispose();}
});

function trackWorkshopHand(f,side='left',hand=true){
 const controller=side==='left'?f.controller:new THREE.Group();
 const grip=new THREE.Group();grip.xrToolFrame=new THREE.Group();grip.add(grip.xrToolFrame);
 controller.userData.gripObject=grip;
 if(hand)controller.userData.xrHandContact={valid:true,pinchValid:true,pinching:false};
 f.scene.add(controller,grip);f.studio.ctx.vrMode=true;
 const row={controller,enabled:true,inputSource:{handedness:side,hand:hand?{}:null}};
 f.ray.controllers=f.ray.controllers.filter(r=>r.controller!==controller).concat(row);
 return {controller,grip,row};
}
// Measure the actual skinned glove against the shaft in tool coordinates.
// A joint close to the shaft is insufficient if its pad floats or clips.
function padGaps(hand,tool,radius){
 const {position,skinIndex,skinWeight}=hand.geometry.attributes,s=hand.skeleton;
 const inverse=new THREE.Matrix4().getInverse(tool.matrixWorld),p=new THREE.Vector3(),v=new THREE.Vector3();
 const fingers=['thumb','index','middle'],gaps=fingers.map(()=>Infinity);
 for(let i=0;i<position.count;i++){
  p.setScalar(0);
  let max=0,name='';
  for(let j=0;j<4;j++){
   const k=skinIndex.array[4*i+j],weight=skinWeight.array[4*i+j];
   if(!weight)continue;
   if(weight>max){max=weight;name=s.bones[k].name;}
   v.fromBufferAttribute(position,i).applyMatrix4(s.boneInverses[k]).applyMatrix4(s.bones[k].matrixWorld);
   p.addScaledVector(v,weight);
  }
  const finger=fingers.findIndex(prefix=>name.startsWith(prefix));
  if(finger<0||!/distal|tip/.test(name))continue;
  p.applyMatrix4(inverse);
  const {x,y,z}=p,kind=tool.userData.sketchTool;
  let gap=Infinity;
  if(kind==='sponge')gap=.025*(Math.hypot(x/.038,y/.026,(z-.022)/.022)-1);
  else if(kind==='erase')gap=Math.max(Math.abs(x)-.038,Math.abs(y)-.0175,Math.abs(z-.015)-.015);
  else if(kind==='tape')gap=Math.max(Math.abs(x)-.030,Math.abs(y+.013)-.028,Math.abs(z-.052)-.029);
  else if(kind==='spray'){
   const radial=Math.hypot(x,z-.034);
   gap=finger===1?Math.max(radial-.01,Math.abs(y)-.007):Math.max(radial-.032,Math.abs(y+.09)-.068);
  }else if(Math.abs(z-tool.userData.gripCenter[2])<.022)gap=Math.hypot(x,y)-radius;
  gaps[finger]=Math.min(gaps[finger],gap);
 }
 return gaps;
}
test('the rendered controller glove contacts writing shafts, pads and spray button on either hand',async()=>{
 const {createXRGrip,updateXRGrip,disposeXRGrip}=require('../support/load-xr-grip.js')(THREE);
 const renderer={xr:{getReferenceSpace:()=>({})}};
 const pose=new THREE.Matrix4().makeRotationY(.48).setPosition(new THREE.Vector3(.1,1.2,-.4));
 const frame={getPose:()=>({transform:{matrix:pose.elements}})};
 for(const side of ['left','right']){
  const f=fixture(),{w}=f,{controller,row}=trackWorkshopHand(f,side,false);
  row.inputSource.gripSpace={};
  const grip=createXRGrip(renderer,controller,0);f.scene.add(grip);
  const sync=()=>updateXRGrip(renderer,controller,row.inputSource,frame,.016);
  try{
   sync();const {id}=await w.create('board');w.xrTools.bind(controller);
   const verify=kind=>{
    w.tick();sync();f.scene.updateMatrixWorld(true);
    const hand=grip.xrInputVisual.skin,tool=w.xrTools.held,interaction=controller.userData.xrSketchGrip;
    assert(hand.root.visible);assert.equal(tool.userData.sketchTool,kind);
    assert(tool.matrixWorld.elements.every(Number.isFinite));
    assert.equal(interaction.profile,['erase','sponge','spray','tape'].includes(kind)?kind:'tripod');
    const gaps=padGaps(hand,tool,interaction.handleRadius);
    assert(gaps.every(d=>Math.abs(d)<.002),side+' '+kind+' gaps in mm '+gaps.map(n=>n*1000));
   };
   for(const [kind,medium] of Object.entries(schema.sketch.pigments.media)){
    w.setMedium(kind);
    verify(['knife','ink','sponge','charcoal','pastel'].includes(kind)?kind:medium.brush);
   }
   for(const kind of ['pencil','brush','marker','oil','highlight','spray','erase','tape']){
    w.stationAction(['erase','tape'].includes(kind)?kind:'ink:'+kind,id);verify(kind);
   }
   w.setMode('select');w.tick();assert(!controller.userData.xrSketchGrip);
  }finally{disposeXRGrip(controller);w.dispose();}
 }
});

function wristButton(w,controller,key){
 const t=w.xrTools,r=t.regions.find(r=>r.key===key);assert(r,key);
 w.controlPress({object:t.menu,uv:{x:(r.x+r.width/2)/1024,y:1-(r.y+r.height/2)/832}},controller);
}
test('opposite hand operates the wrist menu, pinching draws, lift releases and tracking loss cancels',async()=>{
 for(const side of ['left','right']){
  const f=fixture(),{w,root}=f,t=w.xrTools;
  const hand=trackWorkshopHand(f,side),other=trackWorkshopHand(f,side==='left'?'right':'left');
  const contact=hand.controller.userData.xrHandContact;
  Object.assign(contact,{pinchDistance:.012,penWeb:new THREE.Vector3(0,0,.05),
   penSupport:new THREE.Vector3(side==='left'?-.012:.012,0,0)});
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1,20,20),new THREE.MeshStandardMaterial());
  try{
   w.setMode('pen3d');w.setBrush('pencil');t.open('sketch');w.tick();
   const press=key=>wristButton(w,other.controller,key);
   press('side');press('hand-'+side);press('method-tip');press('use');w.tick();
   assert.equal(t.controller,hand.controller);assert(t.contactOnly);
   const tip=t.tip(hand.controller);assert(tip.distanceTo(new THREE.Vector3(0,0,-.043))<1e-6);
   mesh.position.copy(tip);root.add(mesh);w.view.ink.collected=false;w.tick();
   w.press(other.controller);assert(!w.gesture);
   contact.pinching=true;w.press(hand.controller);w.tick();assert(w.gesture?.controller.userData.xrDirectTouch);
   w.updateCursor();const pointer=w.view.pointer;
   assert(pointer.visible&&pointer.footprint.visible);
   assert.equal(pointer.footprint.scale.x,w.tipWidth/2);
   assert(w.view.tip.scale.x<pointer.footprint.scale.x);
   contact.pinching=false;w.tick();await w.queue;w.tick();
   assert(!w.gesture);assert.equal(w.captureDrawings().length,1);
   contact.pinching=true;w.tick();assert(w.gesture);
   contact.valid=false;w.tick();assert(!w.gesture&&!t.held);
   contact.valid=true;t.open('sketch');press('side');press('method-ray');press('use');w.tick();
   assert(!w.gesture);contact.pinching=false;w.tick();contact.pinching=true;w.tick();
   assert(!w.gesture);assert.equal(w.captureDrawings().length,1);
   t.open('sketch');press('side');press('reset-grip');assert(!t.side);assert.equal(t.method,'auto');
  }finally{w.dispose();mesh.material.dispose();mesh.geometry.dispose();}
 }
});
test('wrist controls stay inside the panel and distinct across techniques, layers, hands and sculpt tools',async()=>{
 const f=fixture(),{w}=f,{controller}=trackWorkshopHand(f),t=w.xrTools;
 const check=()=>{
  const seen=new Set();
  for(const r of t.regions){
   assert(!seen.has(r.key),t.page+' duplicate '+r.key);seen.add(r.key);
   assert(r.x>=0&&r.y>=0&&r.x+r.width<=1024&&r.y+r.height<=832&&r.width>=88&&r.height>=54,r.key);
   for(const b of t.regions)if(b!==r)assert(
    r.x+r.width<=b.x||b.x+b.width<=r.x||r.y+r.height<=b.y||b.y+b.height<=r.y,
    t.page+' overlaps '+r.key+' / '+b.key);
  }
 };
 const press=key=>{wristButton(w,controller,key);check();};
 try{
  await w.art.create('landscape');t.open('sketch');check();
  press('guides');press('tip-fine');assert.equal(w.tipMode,'fine');press('tip-natural');
  press('guide-portrait');assert.equal(t.guide,'portrait');press('mirror');assert(t.mirror);press('return');
  press('layers');press('return');press('pigments');
  for(const key of Object.keys(schema.sketch.pigments.media)){
   press('paint-'+key);
   if(w.activePaint.version===2){press('contact');press('return');}
  }
  press('return');press('side');press('return');press('erase');press('pen3d');
  press('guides');press('coat-layer-8');assert.equal(w.paintLayer,8);press('isolate');assert(w.soloPaint);press('return');
  press('materials');press('return');press('sculpt');
  for(const key of Object.keys(schema.sketch.sculptTools))press('sculpt-'+key);
  press('surface');press('air');press('art');
  assert(!w.captureDrawings().length);
 }finally{w.dispose();}
});
test('wrist library pages through individual copies and reopens the selected work',async()=>{
 const f=fixture(),{w}=f,{controller}=trackWorkshopHand(f);
 try{
  const keys=Array.from({length:5},(_,i)=>['scope',1700000000000,'id'+i,'Estudio '+i]);
  let opened;
  w.art.list=async()=>keys;w.art.reopen=async key=>{opened=key;};
  w.xrTools.open('sketch');const press=key=>wristButton(w,controller,key);
  press('art');press('library');await flush();press('next-copy');press('copy-0');await flush();
  assert.equal(opened,keys[4]);assert(!w.xrTools.menu.visible);
 }finally{w.dispose();}
});

test('XR spray fan responds to the nozzle distance and the trigger controls the flow',async()=>{
 const f=fixture(),{w,root}=f;
 try{
  const {grip,row,controller}=trackWorkshopHand(f,'left',false);
  row.inputSource.gamepad={buttons:[{value:.45,pressed:true}]};
  const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshBasicMaterial());
  mesh.position.set(0,1.6,-.5);root.add(mesh);
  grip.position.set(0,1.52,-.34);f.scene.updateMatrixWorld(true);
  w.setMode('pen3d');w.setBrush('spray');w.xrTools.bind(controller);w.tick();
  w.press(controller);
  const g=w.gesture;
  assert(g?.surface&&g.spread[0]<.6);
  assert.equal(g.dynamics.valve,.45);
  grip.position.set(.04,1.52,.07);controller.position.x=.04;
  row.inputSource.gamepad.buttons[0].value=.9;
  w.tick();assert(g.spread.at(-1)>1);assert.equal(g.dynamics.valve,.9);
  await w.release(controller);await w.queue;
  const [s]=w.captureDrawings();
  assert.equal(s.spread.length,s.points.length);
  assert(s.spread.at(-1)>s.spread[0]);
 }finally{w.dispose();}
});

test('XR instruments keep the physical grip at the active hand for all tools and cancel on tracking loss',async()=>{
 const f=fixture(),{w}=f;
 try{
  const left=trackWorkshopHand(f),right=trackWorkshopHand(f,'right',false);
  const {id}=await w.create('board');
  for(const hand of [left,right]){
   hand.grip.position.set(.15,1.48,-.38);hand.grip.rotation.set(.24,.31,.42);
   w.xrTools.bind(hand.controller);
   for(const kind of ['pencil','brush','oil','knife','charcoal','pastel','marker','highlight','spray','erase','tape']){
    if(['knife','charcoal','pastel'].includes(kind))w.setMedium(kind);
    else w.stationAction(['erase','tape'].includes(kind)?kind:'ink:'+kind,id);
    w.tick();
    const mesh=w.xrTools.held;
    assert.equal(mesh.userData.sketchTool,kind);
    const center=mesh.localToWorld(new THREE.Vector3().fromArray(mesh.userData.gripCenter));
    assert(center.distanceTo(hand.grip.position)<1e-6);
    assert(w.xrTools.tip(hand.controller).distanceTo(mesh.position)<1e-6);
   }
  }
  w.setMode('pen3d');w.setSurfaceMode(false);w.xrTools.bind(left.controller);w.tick();
  const tip=w.xrTools.tip(left.controller);
  w.press(left.controller);
  assert(w.gesture&&new THREE.Vector3().fromArray(w.gesture.points[0]).distanceTo(tip)<1e-7);
  left.controller.userData.xrHandContact.valid=false;
  w.tick();assert(!w.gesture&&!w.xrTools.held);
  assert.equal(w.captureDrawings().length,0);
  w.setMode('select');w.tick();assert(!w.xrTools.held);
 }finally{w.dispose();}
});
test('a pinch takes the nearby tool, contact writes at the nib and lift ends a single board stroke',async()=>{
 const f=fixture(),{w}=f;
 try{
  const hand=trackWorkshopHand(f);
  const {id}=await w.create('board');w.tick();
  const entry=w.view.nodes.get(id),pencil=entry.boardTools.find(o=>o.userData.sketchTool==='pencil');
  hand.grip.position.copy(pencil.localToWorld(new THREE.Vector3().fromArray(pencil.userData.gripCenter)));
  hand.controller.userData.xrHandContact.pinching=true;w.tick();
  assert.equal(w.brush,'pencil');assert.equal(w.mode,'draw');
  hand.controller.userData.xrHandContact.pinching=false;
  const at=(x,z)=>{hand.grip.position.copy(entry.frame.localToWorld(new THREE.Vector3(x,.15,.037+.043+z)));w.tick();};
  at(.18,.003);assert(w.gesture);
  at(.29,.004);at(.34,.009);at(.34,.03);await w.queue;
  assert(!w.gesture);const items=w.captureDrawings();assert.equal(items.length,1);
  assert.deepEqual(items[0].points,[[.18,.15,0],[.29,.15,0],[.34,.15,0]]);
 }finally{w.dispose();}
});
test('immersive settings work through UV touches and free-space tape measures from the real hook',async()=>{
 const f=fixture(),{w}=f;
 try{
  const hand=trackWorkshopHand(f);
  await w.create('board');w.xrTools.open();w.tick();
  function press(key){
   const r=w.xrTools.regions.find(r=>r.key===key);assert(r,key);
   w.controlPress({object:w.xrTools.menu,uv:{x:(r.x+r.width/2)/1024,y:1-(r.y+r.height/2)/832}},hand.controller);
  }
  press('pencil');press('dash');press('thicker');press('lighter');press('#e14343');
  assert.equal(w.line,'dash');assert.equal(w.width,.004);assert.equal(w.opacity,.9);assert.equal(w.color,'#e14343');
  press('metro');press('mm');press('tip');press('use');assert(!w.xrTools.menu.visible);
  hand.grip.position.set(.1,1,-1);w.tick();w.press(hand.controller);
  assert(w.meter.choice);assert.equal(w.points.length,0);
  w.xrTools.open('metro');press('confirm-measure');assert.equal(w.points.length,1);
  hand.grip.position.set(.4,1.4,-1);w.tick();w.press(hand.controller);await w.meter.confirm();
  await w.queue;await flush();const m=w.captureMeasures()[0];
  assert.equal(m.unit,'mm');assert.equal(Math.round(m.metrics.length*1000),500);
  assert.deepEqual(m.points[0],[.1,1.013,-1.052]);
 }finally{w.dispose();}
});

test('the tape measures registered surfaces even when their non-collidable mount is in front of a wall',async()=>{
 const f=fixture(),{w,scene,controller}=f;
 try{
  const {id}=await w.create('board');
  const mount=new THREE.Group();mount.userData.editorRuntimeHelper=true;
  const wall=new THREE.Mesh(new THREE.BoxBufferGeometry(14,5,.25),new THREE.MeshBasicMaterial());
  wall.position.z=-3;scene.add(mount,wall);
  const panel=w.view.nodes.get(id);mount.add(panel.node);scene.updateMatrixWorld(true);
  w.setMode('dimensions');const hit=w.meter.aim(controller);assert(hit?.object.userData.workshopBoard);
  await w.press(controller);await w.meter.confirm();await w.queue;
  assert.deepEqual(w.captureMeasures()[0].metrics.dimensions,[2.4,1.4,0]);
  assert.equal(w.view.billboards.size,2);
  for(const label of w.view.billboards){
   const local=hit.object.worldToLocal(label.getWorldPosition(new THREE.Vector3()));
   assert(label.renderOrder>hit.object.renderOrder&&label.material.depthTest,'La pizarra se pinta antes de las cotas');
   label.geometry.computeBoundingBox();
   const size=label.geometry.boundingBox.getSize(new THREE.Vector3());
   assert(Math.abs(local.x)+size.x/2<1.2&&Math.abs(local.y)+size.y/2<.7,'La cota invade los mandos del panel');
   assert(local.z>0&&local.z<.01,'La etiqueta debe quedar ante la superficie');
  }
  mount.visible=false;scene.updateMatrixWorld(true);
  assert(w.meter.aim(controller)?.object===wall);
  wall.geometry.dispose();wall.material.dispose();
 }finally{w.dispose();}
});
test('measured hand joints still drive a 3D stroke without a target ray and release cleanly',async()=>{
 const f=fixture(),{w}=f;
 try{
  const {controller,grip}=trackWorkshopHand(f);
  controller.visible=false;
  w.setMode('pen3d');w.setSurfaceMode(false);w.tick();
  controller.userData.xrHandContact.pinching=true;w.tick();
  grip.position.x=.08;w.tick();
  controller.userData.xrHandContact.pinching=false;w.tick();await w.queue;
  assert.equal(w.captureDrawings().length,1);
  assert.deepEqual(w.captureDrawings()[0].points.map(p=>p[0]),[0,.08]);
  assert(!w.gesture);
  const right=trackWorkshopHand(f,'right',false);
  w.xrTools.bind(right.controller);w.tick();
  assert(right.controller.userData.xrSketchGrip.held);
  assert.equal(right.controller.userData.xrSketchGrip.handleRadius,.009);
  w.setMode('select');
  assert(!right.controller.userData.xrSketchGrip);
 }finally{w.dispose();}
});

test('both demo boards expose one floor-mounted tape, independent sample sizes and a reachable XR grip',async()=>{
 for(const [objectId,side] of [['custom-museum-board',-1],['custom-demo-workshop-board',1]]){
  const f=fixture(),{w,studio,root,scene}=f;
  try{
   const owner=new THREE.Group(),board=behaviorSchema.defaultBehavior('workshopBoard');
   owner.position.set(-3,1.6,2);owner.rotation.y=Math.PI/2;owner.scale.set(1.25,1.25,1.25);
   Object.assign(owner.userData,{editorId:objectId,editorDescriptor:{type:'workshopSurface'},editorBehaviors:[board]});
   root.add(owner);
   studio.editor.document={getObjects:()=>[owner],getBehaviors:()=>[board]};
   studio.editor.changeVersion=1;w.tick();scene.updateMatrixWorld(true);
   const entry=w.view.nodes.get(schema.surfaces.itemId('board',objectId));
   const {bench,frame}=entry;
   assert(bench);assert.equal(bench.tape.parent,bench.root);
   // A second pointer event can arrive before the next animation callback.
   for(let i=0;i<3;i++){
    w.controlPress({object:bench.pad});
    assert.equal(w.mode,'distance');assert.equal(bench.pad.userData.workshopAction,'return-tape');
    assert(bench.back.visible&&!bench.tape.visible);
    w.controlPress({object:bench.lip});
    assert.equal(w.mode,'select');assert.equal(bench.lip.userData.workshopAction,'tape');
    assert(bench.tape.visible&&!bench.back.visible);
   }
   assert(!frame.getObjectById(bench.tape.id));
   const origin=bench.root.getWorldPosition(new THREE.Vector3());
   assert(Math.abs(origin.y)<1e-6);assert.equal(Math.sign(2-origin.z),side);
   const meshes=bench.targets.filter(o=>o.userData.workshopSample);
   assert.equal(meshes.length,2);assert(bench.targets.every(o=>o.userData.editorCollisionBody));
   assert.equal(new Set(entry.planes).size,entry.planes.length);
   for(const o of entry.planes.filter(o=>o.userData.workshopAction==='tape')){
    assert.equal(hitHandle({object:o,uv:{x:.01,y:.99}}),null,'Tapping the case cannot resize the board.');
   }
   for(const [i,mesh] of meshes.entries()){
    w.setMode('dimensions');
    const center=mesh.getWorldPosition(new THREE.Vector3());
    const ray=new THREE.Ray(center.clone().add(new THREE.Vector3(.65,.75,0)),new THREE.Vector3(-.65,-.75,0).normalize());
    assert.equal(w.meter.aim({sketchRay:ray}).object,mesh);
    await w.meter.press({sketchRay:ray});await w.meter.confirm();await w.queue;
    const cm=w.captureMeasures().at(-1).metrics.dimensions.map(n=>Math.round(100*n));
    assert.deepEqual(cm,i?[16,16,16]:[30,15,20]);
   }
   w.setMode('distance');
   for(const x of [-.497,.498]){
    const ray=new THREE.Ray(bench.root.localToWorld(new THREE.Vector3(x,1.45,.26)),new THREE.Vector3(0,-1,0));
    assert(w.meter.aim({sketchRay:ray}).ruler);
    await w.meter.press({sketchRay:ray});await w.meter.confirm();
   }
   await w.queue;
   assert(Math.abs(w.captureMeasures().at(-1).metrics.length-1)<1e-9);
   w.setMode('select');w.tick();
   const hand=trackWorkshopHand(f);
   hand.grip.position.copy(bench.tape.localToWorld(new THREE.Vector3().fromArray(bench.tape.userData.gripCenter)));
   hand.controller.userData.xrHandContact.pinching=true;w.tick();w.tick();
   assert.equal(w.mode,'distance');assert.equal(w.xrTools.controller,hand.controller);
   assert.equal(w.xrTools.held.userData.sketchTool,'tape');
   assert(!bench.tape.visible&&bench.back.visible);
   w.controlPress({object:bench.back},hand.controller);w.tick();
   assert.equal(w.mode,'select');assert(bench.tape.visible&&!bench.back.visible);
   const before=bench.root.getWorldPosition(new THREE.Vector3());
   frame.position.x+=1;frame.scale.setScalar(.5);scene.updateMatrixWorld(true);
   assert(before.distanceTo(bench.root.getWorldPosition(new THREE.Vector3()))<1e-6);
   studio.editor.document.getObjects=()=>[];studio.editor.changeVersion++;w.tick();
   assert(!root.getObjectById(bench.tape.id));
  }finally{w.dispose();}
 }
});

test('the tape confirms each point, chains C, corrects a shared pin and branches inside a segment',async()=>{
 const {w,scene}=fixture(),m=w.meter;
 const at=(x,y)=>new THREE.Ray(new THREE.Vector3(x,y,0),new THREE.Vector3(0,0,-1));
 const touch=async(a,b=a,cancel=false)=>{
  const ray=at(...b);
  const g=m.pointer(at(...a),{clientX:10,clientY:10,pointerType:'touch'});
  g.move(ray,{clientX:a===b?10:65,clientY:10});
  m.preview({sketchRay:ray});
  const before=JSON.stringify(w.captureMeasures());
  await g.end(cancel);assert.equal(JSON.stringify(w.captureMeasures()),before);
  if(!cancel)await m.confirm();await w.queue;await flush();
 };
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);w.setMode('distance');
  const a=[-.6,1.5],b=[.2,1.5],c=[.2,1.95],d=[.35,1.4];
  await touch(a);await touch(b);
  const first=w.captureMeasures()[0],node=w.view.nodes.get(first.id).node;
  assert.equal(first.metrics.length,.8);
  assert.equal(m.path.pins.geometry.drawRange.count,2);
  await touch(c);
  const chain=w.captureMeasures()[0];
  assert.equal(w.captureMeasures().length,1);
  assert.equal(chain.id,first.id);assert.equal(chain.revision,2);
  assert.equal(chain.points.length,3);assert(Math.abs(chain.metrics.length-1.25)<1e-6);
  assert.notEqual(w.view.nodes.get(chain.id).node,node);
  assert.equal(w.view.billboards.size,2);assert.match(m.summary,/2 tramos · Total 1,250 m/);
  await touch([.21,1.5],d);
  const moved=w.captureMeasures()[0];
  assert.deepEqual(moved.points[1].slice(0,2),d);
  assert(Math.abs(moved.metrics.length-Math.hypot(.95,.1)-Math.hypot(.15,.55))<1e-6);
  await touch(c,b,true);assert.equal(w.captureMeasures()[0].revision,3);
  await m.undo();assert.deepEqual(w.captureMeasures()[0].points,chain.points);
  await m.undo();assert.deepEqual(w.captureMeasures()[0].points,first.points);
  await touch([-.2,1.501]);
  const split=w.captureMeasures()[0];
  assert.equal(split.points.length,3);assert.equal(split.points[1][1],1.5);
  assert.deepEqual(m.path.origin,split.points[1]);
  await touch([-.2,1.9]);assert.equal(w.captureMeasures().length,2);
  assert(Math.abs(w.captureMeasures()[1].metrics.length-.4)<1e-6);
  m.path.restart();assert(!m.path.origin);assert.equal(w.captureMeasures().length,2);
  await touch(a);await touch(b);
  assert.equal(w.captureMeasures().length,3);assert.equal(w.captureMeasures()[2].metrics.length,.8);
  await m.undo();assert.equal(w.captureMeasures().length,2);
  w.setMode('distance');await touch(a);await touch([-.8,1.5]);
  assert.deepEqual(w.captureMeasures()[0].points[0].slice(0,2),[-.8,1.5]);
  w.setMode('select');assert(!m.path.pins.visible);
 }finally{w.dispose();}
});

test('distance drafts and both endpoints can be repositioned, including after an editor transform',async()=>{
 const {w,scene}=fixture(),m=w.meter;
 const ray=x=>new THREE.Ray(new THREE.Vector3(x,1.6,0),new THREE.Vector3(0,0,-1));
 const drag=async(x,end=x)=>{
  const g=m.pointer(ray(x),{clientX:0,clientY:12});
  g.move(ray(end),{clientX:100*(end-x),clientY:12});await g.end(false);await m.confirm();await w.queue;
 };
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);w.setMode('distance');
  await drag(-.6);await drag(-.6,-.4);assert.equal(m.path.origin[0],-.4);
  await drag(.4);await drag(-.4,-.5);await drag(.4,.5);
  const item=w.captureMeasures()[0];assert.equal(item.metrics.length,1);
  await w.transformSelected({position:[.2,0,0],quaternion:[0,0,0,1]});
  await drag(.7,.9);
  const edited=w.captureMeasures()[0];
  assert.equal(edited.position[0],.2);assert.equal(edited.points[1][0],.7);
  assert(Math.abs(edited.metrics.length-1.2)<1e-6);
 }finally{w.dispose();}
});

test('the immersive tape tracks the hook until release and cancels when tracking is lost',async()=>{
 const f=fixture(),{w}=f;
 try{
  const {controller,grip,row}=trackWorkshopHand(f);
  w.setMode('distance');w.meter.free=true;row.active=true;
  const move=(x,y)=>{grip.position.set(x,y,-1);w.tick();};
  move(.1,1);w.press(controller);
  assert(!w.points.length&&w.meter.path.drag);
  await w.release(controller);assert(!w.points.length);
  w.press(controller);await w.release(controller);assert.equal(w.points.length,1);
  move(.2,1.3);w.press(controller);move(.4,1.4);await w.release(controller);
  assert.equal(w.captureMeasures().length,0);
  w.press(controller);await w.release(controller);await w.queue;
  const first=w.captureMeasures()[0];
  assert.deepEqual(first.points[0],[.1,1.013,-1.052]);
  assert.equal(Math.round(first.metrics.length*1000),500);
  move(.4,1.65);w.press(controller);await w.release(controller);await w.meter.confirm();
  assert.equal(Math.round(w.captureMeasures()[0].metrics.length*1000),750);
  move(.4,1.4);w.press(controller);move(.5,1.4);
  controller.userData.xrHandContact.valid=false;w.tick();
  assert(!w.meter.path.drag);
  await w.release(controller);
  assert.equal(w.captureMeasures()[0].revision,2);
 }finally{w.dispose();}
});

test('a ray tap selects a floating pin without pulling it onto a distant wall and a lost grip cannot commit',async()=>{
 const f=fixture(),{w,scene}=f;
 try{
  await w.create('board',{position:[0,1.6,-3]});
  await w.create('measure',{points:[[0,1.6,-1],[.5,1.6,-1]],position:[0,0,0]});
  const {controller,row,grip}=trackWorkshopHand(f,'left',false);
  w.setMode('distance');row.active=true;w.tick();scene.updateMatrixWorld(true);
  w.press(controller);assert.equal(w.meter.path.drag.from.index,0);
  await w.release(controller);
  assert(!w.meter.path.origin);await w.meter.confirm();
  assert.deepEqual(w.meter.path.origin,[0,1.6,-1]);
  assert.equal(w.captureMeasures()[0].revision,1);
  w.meter.free=true;grip.position.set(.3,1,-1);w.tick();
  w.press(controller);grip.position.set(.75,1,-1);grip.visible=false;
  await w.release(controller);assert(!w.meter.path.drag);assert.equal(w.captureMeasures()[0].revision,1);
 }finally{w.dispose();}
});

test('close pins leave room for a midpoint, short edits work without the magnet and stale snapshots are rejected',async()=>{
 const {w,scene}=fixture(),m=w.meter;
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);w.setMode('distance');
  const ray=x=>new THREE.Ray(new THREE.Vector3(x,1.6,0),new THREE.Vector3(0,0,-1));
  const aim=x=>m.aim({sketchRay:ray(x)});
  await m.path.tap(aim(0));m.snap=false;
  const start=m.pointer(ray(.02),{clientX:0,clientY:10,pointerType:'touch'});
  start.move(ray(.02),{clientX:10,clientY:10});await start.end(false);await m.confirm();m.snap=true;
  const middle=aim(.01);
  assert.equal(middle.segment,1);await m.path.tap(middle);
  assert.equal(w.captureMeasures()[0].points.length,3);
  await m.undo();assert.equal(w.captureMeasures()[0].points.length,2);
  m.snap=false;
  const g=m.pointer(ray(.02),{clientX:100,clientY:100});
  m.path.drag.time-=300;
  g.move(ray(.023),{clientX:102,clientY:100});await g.end(false);await m.confirm();
  const edited=w.captureMeasures()[0];assert.equal(edited.points[1][0],.023);
  const stale=m.path.row(edited.id);
  await w.send('edit-measure',{id:edited.id,expectedRevision:edited.revision,points:[[0,1.6,-1],[.5,1.6,-1]]});
  await m.path.save(edited.points,stale,'move');await m.undo();
  assert.equal(w.captureMeasures()[0].metrics.length,.5);
  assert.match(w.studio.lastMessage,/cambió/);
 }finally{w.dispose();}
});

test('touch, pen and mouse only position a preview until confirmed and cannot append twice',async()=>{
 const {w,scene,storage}=fixture(),m=w.meter;
 const at=(x,y=1.6)=>new THREE.Ray(new THREE.Vector3(x,y,0),new THREE.Vector3(0,0,-1));
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);
  for(const pointerType of ['touch','pen','mouse']){
   w.setMode('distance');const stored=[...storage];
   const gesture=async(x,end=x,cancel=false)=>{
    const count=w.captureMeasures().length;
    const g=m.pointer(at(x),{clientX:10,clientY:35,pointerType});
    g.move(at(end),{clientX:10+(end-x)*200,clientY:35});
    assert.equal(w.captureMeasures().length,count);
    await g.end(cancel);assert.equal(w.captureMeasures().length,count);
   };
   await gesture(-.4,.3);assert.equal(m.choice.hit.point.x,.3);
   await gesture(-.2);assert.equal(m.choice.hit.point.x,-.2);
   assert.deepEqual([...storage],stored);assert.deepEqual(w.points,[]);
   m.discard();assert(!m.choice);await m.confirm();assert(!w.points.length);
   await gesture(.4,.8,true);assert(!m.choice);
   await gesture(-.4);await m.confirm();assert.equal(w.points[0][0],-.4);
   await gesture(.4);assert(!w.captureMeasures().length);assert.equal(m.action,'Fijar B');
   await m.undo();assert(!m.choice);assert.equal(w.points.length,1);
   await gesture(.5);await Promise.all([m.confirm(),m.confirm()]);
   assert.equal(w.captureMeasures().length,1);assert.equal(w.captureMeasures()[0].metrics.length,.9);
   await gesture(.8);w.setMode('area');await m.confirm();
   assert.equal(w.points.length,0);assert.equal(w.captureMeasures()[0].points.length,2);
   await m.undo();assert.equal(w.captureMeasures().length,0);
  }
 }finally{w.dispose();}
});

test('area vertices, object dimensions and fine corrections use the preview without updating saved data',async()=>{
 const {w,scene,studio}=fixture(),m=w.meter;
 const mark=async(x,y)=>{
  const ray=new THREE.Ray(new THREE.Vector3(x,y,0),new THREE.Vector3(0,0,-1));
  const g=m.pointer(ray,{clientX:80,clientY:120,pointerType:'touch'});await g.end(false);
 };
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);
  studio.ctx.renderer={domElement:{clientHeight:800,getBoundingClientRect:()=>({width:800,height:800})}};
  w.setMode('area');await mark(0,1.6);assert(!w.points.length);
  m.adjust(m.choice,2,0);assert(m.choice.hit.point.x>0&&m.choice.hit.point.x<.01);
  assert.equal(w.points.length,0);m.discard();
  for(const [x,y] of [[-.5,1.4],[.5,1.4],[.5,1.9]]){
   const n=w.points.length;await mark(x,y);assert.equal(w.points.length,n);await m.confirm();
  }
  await mark(-.5,1.4);assert.equal(m.action,'Cerrar área');assert(!w.captureMeasures().length);
  await m.confirm();assert(Math.abs(w.captureMeasures()[0].metrics.area-.25)<1e-7);
  w.setMode('dimensions');await mark(0,1.5);assert.equal(w.captureMeasures().length,1);
  m.discard();assert.equal(w.captureMeasures().length,1);
  await mark(0,1.5);await m.confirm();assert.equal(w.captureMeasures().length,2);
 }finally{w.dispose();}
});

test('a change of axis updates the pending endpoint, and switching away discards pending edits',async()=>{
 const f=fixture(),{w,scene}=f,m=w.meter;
 try{
  await w.create('board',{position:[0,1.6,-2]});scene.updateMatrixWorld(true);w.setMode('distance');
  const at=(x,y)=>new THREE.Ray(new THREE.Vector3(x,y,0),new THREE.Vector3(0,0,-1));
  const tap=ray=>m.pointer(ray,{clientX:0,clientY:0,pointerType:'touch'}).end(false);
  await tap(at(-.4,1.5));await m.confirm();
  await tap(at(.4,1.9));assert.equal(m.choice.hit.point.y,1.9);
  m.cycle('axis');assert.equal(m.choice.hit.point.y,1.5);assert.equal(w.captureMeasures().length,0);
  await m.confirm();assert.equal(w.captureMeasures()[0].metrics.length,.8);
  const g=m.pointer(at(.4,1.5),{clientX:26,clientY:32,pointerType:'touch'});
  g.move(at(.7,1.5),{clientX:68,clientY:32});await g.end(false);assert.equal(m.action,'Mover B');
  w.setMode('select');await m.confirm();assert.equal(w.captureMeasures()[0].metrics.length,.8);
 }finally{w.dispose();}
});

test('Sketch and tape settings apply independently to active modes, board controls and snapshots',async()=>{
 const {w,studio}=fixture();
 try{
  const boardId=(await w.create('board')).id;
  const stroke={kind:'stroke',boardId,points:[[0,0,0],[.2,.1,0]]};
  const measure={kind:'measure',points:[[0,0,0],[1,0,0]]};
  await w.send('create',{item:stroke});
  await w.send('create',{item:measure});
  const board=w.view.nodes.get(boardId);
  const tool=kind=>board.boardTools.find(t=>t.userData.sketchTool===kind);
  w.setMode('draw');
  studio.ctx.sceneFeatures={sketch:false,meter:true};
  w.tick();
  assert.equal(w.mode,'select');
  assert.equal(w.canDrawBoard(boardId),false);
  assert(!tool('marker').visible && tool('tape').visible);
  for (const mode of ['draw','pen3d','erase']) w.setMode(mode);
  assert.equal(w.mode,'select');
  assert.equal(w.items.filter(i=>i.kind==='stroke').length,0);
  const drawings=w.captureDrawings(),measures=w.captureMeasures();
  assert.equal(drawings.length,1);assert.equal(measures.length,1);
  await assert.rejects(w.send('create',{item:stroke}),/desactivada/);
  await assert.rejects(w.create('board'),/desactivada/);
  w.stationAction('tape',boardId);
  assert.equal(w.mode,'distance');
  w.meter.stage({point:new THREE.Vector3(.1,.2,0)});
  assert(w.meter.choice);
  studio.ctx.sceneFeatures={sketch:true,meter:false};
  w.tick();
  assert.equal(w.mode,'select');assert(!w.meter.choice);
  assert(tool('marker').visible && !tool('tape').visible);
  assert.equal(w.items.filter(i=>i.kind==='measure').length,0);
  for (const mode of ['distance','dimensions','area']) w.setMode(mode);
  w.stationAction('tape',boardId);
  assert.equal(w.mode,'select');
  await assert.rejects(w.send('create',{item:measure}),/desactivada/);
  await assert.rejects(w.send('delete',{id:measures[0].id}),/desactivada/);
  await w.send('restore-local-drawings',{drawings,measures});
  studio.ctx.sceneFeatures={sketch:false,meter:false};
  w.tick();
  assert.equal(w.toolsLabel,'');
  assert.equal(w.captureDrawings().length,1);assert.equal(w.captureMeasures().length,1);
  await w.create('module');
  studio.ctx.sceneFeatures={};w.tick();
  assert.equal(w.items.filter(i=>i.kind==='measure'||i.kind==='stroke').length,2);
  w.setMode('pen3d');assert.equal(w.mode,'pen3d');
 }finally{w.dispose();}
});
test('moving between editor levels keeps drawings and measurements separate and cancels pending input',async()=>{
 const {w,studio}=fixture();
 try{
  await w.create('stroke',{points:[[0,1.5,0],[.1,1.54,0]]});
  studio.editor.roomId='sound';studio.ctx.sceneFeatures={sketch:false};
  w.tick();
  assert.equal(w.captureDrawings().length,0);
  await w.create('measure',{points:[[0,0,0],[.25,0,0]]});
  w.setMode('distance');w.meter.stage({point:new THREE.Vector3(.1,.2,0)});
  studio.editor.roomId='hall';studio.ctx.sceneFeatures={};w.tick();
  assert.equal(w.mode,'select');assert(!w.meter.choice);
  assert.equal(w.captureDrawings().length,1);
  assert.equal(w.captureMeasures().length,0);
  studio.editor.roomId='sound';w.tick();
  assert.equal(w.captureDrawings().length,0);
  assert.equal(w.captureMeasures()[0].metrics.length,.25);
 }finally{w.dispose();}
});

test('the XR palette follows level permissions, starts the sole enabled tool and releases it on disable',()=>{
 const f=fixture(),{w}=f;
 try{
  trackWorkshopHand(f);
  const region=key=>w.xrTools.regions.find(entry=>entry.key===key);
  f.studio.ctx.sceneFeatures={sketch:false};
  w.tick();w.xrTools.open();
  assert.equal(w.xrTools.page,'metro');
  assert(!region('sketch') && region('metro'));
  region('use').run();w.tick();
  assert.equal(w.mode,'distance');
  assert.equal(w.xrTools.kind,'tape');
  f.studio.ctx.sceneFeatures={meter:false};w.tick();
  assert.equal(w.mode,'select');
  assert(!w.xrTools.held?.visible);
  w.xrTools.open('metro');
  assert.equal(w.xrTools.page,'sketch');
  assert(!region('metro') && region('sketch'));
  region('use').run();
  assert.equal(w.mode,'pen3d');
  f.studio.ctx.sceneFeatures={sketch:false,meter:false};w.tick();w.xrTools.open();
  assert(!w.xrTools.menu.visible);assert.equal(w.mode,'select');
  assert(!w.ctx.workshopToolActive);
 }finally{w.dispose();}
});

test('art clients converge across overlapping replies, revision gaps, observers and switching rooms',async()=>{
 const fixtures=[fixture(),fixture(),fixture()], [a,b,c]=fixtures.map(f=>f.w);
 const room={id:'pair',hostId:'host'};
 try{
  const base={...schema.item({kind:'board',canvasFormat:'portrait'}),id:'painting',ownerId:'host',revision:1};
  const ink=(id,ownerId)=>({...schema.item({kind:'stroke',boardId:base.id,points:[[0,0,0],[.1,.1,0]]}),id,ownerId,revision:1});
  const first=ink('s1','host'),second=ink('s2','author');
  for(const [i,f] of fixtures.entries()){
   f.studio.room={...room,role:['host','participant','observer'][i]};f.studio.client.user.id=['host','author','watch'][i];
   f.w.syncContext();f.w.receive({revision:1,items:[base]});
  }
  a.receive({baseRevision:1,revision:2,appended:[first]});
  b.receive({baseRevision:1,revision:3,appended:[first,second]});
  a.receive({baseRevision:1,revision:3,appended:[first,second]});
  b.receive({baseRevision:1,revision:2,appended:[first]});
  c.receive({baseRevision:2,revision:3,appended:[second]});
  assert(c.inkCatchup);assert.equal(c.revision,1);
  c.receive({revision:3,items:[base,first,second]});assert(!c.inkCatchup);
  for(const w of [a,b,c]){
   assert.deepEqual(w.items.map(s=>s.id),[base.id,first.id,second.id]);
   assert.deepEqual(w.view.nodes.get(base.id).painted.map(s=>s.id),[first.id,second.id]);
  }
  await assert.rejects(c.create('board'),/observador/);
  const old=b.generation;
  b.studio.room={...room,id:'other'};b.syncContext();b.receive({revision:50,items:[base,first]},old);
  assert.equal(b.items.length,0);
 }finally{for(const f of fixtures)f.w.dispose();}
});

test('art clients retain independent surface undo stacks and restore the chosen working layer',async()=>{
 const {w}=fixture();
 try{
  w.setMedium('sponge');w.setBrush('pencil');assert.equal(w.tipMode,'natural');
  w.setTip('fine');w.setMedium('knife');w.setBrush('oil');assert.equal(w.tipMode,'fine');
  const surface=key=>({kind:'stroke',surface:key,brush:'spray',shape:'free',line:'solid',points:[[0,0,0]],faces:[0]});
  for(const s of ['ink-a','ink-b'])await w.send('create',{item:surface(s)});
  w.setMode('pen3d');w.art.target='ink-b';await w.undoInk();
  await w.send('open-artwork',{strokes:[],target:'ink-a'});await w.redoInk();
  assert.deepEqual(w.items.map(s=>s.surface),['ink-b']);
  await w.art.create('portrait');await w.editLayer('add');await w.editLayer('set','locked',true);w.chooseLayer('base');
  const copy=await w.art.snapshot(w.selectedId);
  await w.art.restore(copy,'Restaurado');
  assert.equal(w.activeLayer().id,'base');assert(w.canMark(w.selectedId));
 }finally{w.dispose();}
});

test('art clients can transfer editable canvas and layered sculpture copies and reject foreign supports',async()=>{
 const {w,root}=fixture();
 try{
  let file;w.art.deliver=blob=>{file=blob;};
  await w.art.create('portrait');await w.editLayer('add');const first=w.selectedId;
  await w.art.backup(first);const data=JSON.parse(await file.text());
  assert.equal(data.scope,undefined);assert.equal(data.board.ownerId,undefined);
  await w.art.importFile(file);assert.notEqual(w.selectedId,first);
  assert.equal(w.canvasLayers().length,2);assert.equal(w.activeLayer().id,data.activeLayer);
  data.target='other';await assert.rejects(w.art.importFile(new Blob([JSON.stringify(data)])),/Soporte/);
  const mesh=new THREE.Mesh(new THREE.BoxBufferGeometry(.5,.5,.01),new THREE.MeshBasicMaterial());
  root.add(mesh);w.setMode('pen3d');w.setBrush('spray');
  for(const n of [1,8]){
   w.setPaintLayer(n);
   const stroke=w.pointerStroke(null,new THREE.Ray(new THREE.Vector3(.01,0,1),new THREE.Vector3(0,0,-1)),{pointerType:'mouse'},true);
   await stroke.end(false);await w.queue;
  }
  w.soloPaint=true;w.tick();
  const marks=w.items.filter(s=>s.surface);assert.deepEqual(marks.map(s=>s.paintLayer),[1,8]);
  const ink=w.view.ink;assert.deepEqual([...ink.layers].filter(([node])=>node.visible).map(([,e])=>e.stroke.paintLayer),[8]);
  let preserved;w.art.save=async id=>{preserved=id;};
  await w.art.backup(marks[0].surface);await w.art.importFile(file);
  assert.equal(preserved,marks[0].surface);
  assert.equal(w.soloPaint,false);assert.equal(w.paintLayer,8);
  assert.deepEqual(w.items.filter(s=>s.surface).map(s=>s.paintLayer),[1,8]);
 }finally{w.dispose();}
});

test('art clients replay the same sculpted mesh and paint layers after undo, rejoin and out-of-order messages',async()=>{
 const all=[fixture(),fixture(),fixture()];
 const meshes=all.map(({root})=>{
  const m=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1,40,40),new THREE.MeshStandardMaterial());
  m.userData.editorId='atelier-qa';root.add(m);return m;
 });
 const [author,artist,observer]=all.map(f=>f.w);
 const ray=new THREE.Ray(new THREE.Vector3(0,0,1),new THREE.Vector3(0,0,-1));
 const trace=async w=>{
  const d=w.pointerStroke(null,ray,{pointerType:'mouse'},true);
  await d.end(false);await w.queue;w.tick();return w.items.at(-1);
 };
 try{
  author.setMode('pen3d');author.setSculpt('raise');
  const change={...await trace(author),ownerId:'host'};
  assert(change.sculpt&&meshes[0].geometry.attributes.position.getZ(840)>0);
  artist.setMode('pen3d');artist.setBrush('oil');artist.setPaintLayer(6);
  const ink={...await trace(artist),ownerId:'artist'};
  assert.equal(ink.surface,change.surface);assert.equal(ink.paintLayer,6);
  for(const [i,f] of all.entries()){
   f.studio.room={id:'sculpt-room',hostId:'host',role:['host','participant','observer'][i]};
   f.studio.client.user.id=['host','artist','watcher'][i];
   f.w.syncContext();f.w.receive({revision:0,items:[]});
  }
  author.receive({revision:1,baseRevision:0,appended:[change]});
  author.receive({revision:2,baseRevision:1,appended:[ink]});
  artist.receive({revision:2,baseRevision:0,appended:[change,ink]});artist.receive({revision:1,items:[change]});
  observer.receive({revision:2,items:structuredClone([change,ink])});
  for(const f of all)f.w.tick();
  const check=raised=>{
   for(const [i,f] of all.entries()){
    const positions=meshes[i].geometry.attributes.position;
    assert.equal(positions.getZ(840)>0,raised);
    assert.deepEqual(positions.array,meshes[0].geometry.attributes.position.array);
    const node=f.w.view.nodes.get(ink.id).node;
    assert(node.visible&&node.children.length);assert.equal(f.w.view.ink.layers.get(node).stroke.paintLayer,6);
   }
  };
  check(true);
  for(const f of all){f.w.receive({revision:3,items:[ink]});f.w.tick();}
  check(false);
  for(const f of all){f.w.receive({revision:4,items:[change,ink]});f.w.tick();}
  check(true);
 }finally{for(const f of all)f.w.dispose();}
});

test('shared mural uses mesh coordinates and two sessions see the same spray while an observer cannot paint',async()=>{
 const group=[fixture(),fixture()];
 try{
  const meshes=group.map((f,i)=>{
   const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(2,1),new THREE.MeshBasicMaterial());
   mesh.userData.editorId='native-wall';f.root.add(mesh);
   f.studio.room={id:'art',hostId:'a',role:i?'observer':'host'};
   f.studio.client.user.id=i?'b':'a';f.w.syncContext();f.w.receive({revision:0,items:[]});
   return mesh;
  });
  const [a,b]=group.map(f=>f.w);
  const hit=(i,x)=>new THREE.Raycaster(new THREE.Vector3(x,0,1),new THREE.Vector3(0,0,-1)).intersectObject(meshes[i])[0];
  const color={r:17,g:65,b:211};
  let sent;
  group[0].studio.client.request=async(method,path,body)=>{
   assert.equal(method,'POST');assert.equal(body.action,'create');assert.equal(body.baseRevision,0);
   sent={...schema.item(body.item),id:'wall-one',ownerId:'a',revision:1};
   return {revision:1,baseRevision:0,appended:[sent]};
  };
  b.wallContact(hit(1,.01),color,.08,.8);assert(!b.wallStroke);
  for(const x of [.01,.04,.07])a.wallContact(hit(0,x),color,.08,.8);
  a.endWall();await a.queue;
  assert.equal(sent.color,'#1141d3');assert.equal(sent.brush,'spray');assert.equal(sent.points.length,3);
  b.receive({revision:1,items:[structuredClone(sent)]});b.view.ink.tick();
  const node=b.view.nodes.get(sent.id).node;
  assert.equal(b.view.ink.targets.get(sent.surface),meshes[1]);assert(node.visible&&node.children.length);
  group[0].studio.room=null;a.syncContext();assert(!a.items.some(item=>item.id===sent.id));
 }finally{for(const f of group)f.w.dispose();}
});
