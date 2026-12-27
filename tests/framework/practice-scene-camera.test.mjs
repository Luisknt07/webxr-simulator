import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),THREE=require('three');
const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'');
const {getSceneCameraMode,setDroneFlight}=new Function('THREE',read('packages/render-three/SceneCameraMode.js').replace(/^export /gm,'')+'\nreturn{getSceneCameraMode,setDroneFlight};')(THREE);
const CW=new Function('THREE','getGeometryTree',read('packages/render-three/src/CollisionWorld.js').replace('export default class CollisionWorld','return class CollisionWorld'))(THREE,()=>{throw Error('This fixture deliberately uses real legacy Geometry triangles.');});
function cameraFixture(){const cameraRig=new THREE.Group(),camera=new THREE.PerspectiveCamera();cameraRig.add(camera);camera.position.set(0,1.6,0);const editor={document:{},roomId:'hall',projectGeneration:1},ctx={cameraRig,camera,editor,room:0},room=new THREE.Group(),floor=new THREE.Mesh(new THREE.BoxGeometry(30,.2,30),new THREE.MeshBasicMaterial());floor.position.y=-.1;room.add(floor);const world=new CW(ctx,{getRoot:()=>room});world.setRoom('hall');ctx.collisionWorld=world;return{ctx,room,world,camera,cameraRig};}
test('drone switches the actual camera, releases movement/touch state and descends to a free supported walking capsule',()=>{
 const f=cameraFixture(),events=[];f.ctx.mobileNavigation={reset:()=>events.push('touch')};f.ctx.desktopLook={reset:()=>events.push('look')};f.ctx.resetCollisionPose=()=>events.push('collision');
 assert(setDroneFlight(f.ctx,true,{clearInput:()=>events.push('keys')}));assert.equal(getSceneCameraMode(f.ctx).mode,'drone');f.camera.position.set(4,7,3);assert(setDroneFlight(f.ctx,false));assert.equal(f.ctx.desktopFlight,false);assert.deepEqual(f.camera.getWorldPosition(new THREE.Vector3()).toArray(),[4,1.6,3]);assert(f.world.canOccupyCapsule(f.camera.position,{radius:.25,height:1.6,eyeHeight:1.6}));assert.deepEqual(events.slice(0,4),['keys','touch','look','collision']);
});
test('a drone over solid equipment returns to its safe pedestrian origin; a newly blocked origin never teleports through equipment',()=>{
 const f=cameraFixture(),messages=[];assert(setDroneFlight(f.ctx,true));const machine=new THREE.Mesh(new THREE.BoxGeometry(3,4,3),new THREE.MeshBasicMaterial());machine.position.set(6,2,0);f.room.add(machine);f.world.invalidate();f.camera.position.set(6,7,0);assert(setDroneFlight(f.ctx,false,{message:text=>messages.push(text)}));assert.deepEqual(f.camera.position.toArray(),[0,1.6,0]);assert(messages.some(text=>/acceso peatonal/.test(text)));
 assert(setDroneFlight(f.ctx,true));const blocked=new THREE.Mesh(new THREE.BoxGeometry(2,4,2),new THREE.MeshBasicMaterial());blocked.position.set(0,2,0);f.room.add(blocked);f.world.invalidate();f.camera.position.set(6,7,0);const before=f.camera.position.clone();assert.equal(setDroneFlight(f.ctx,false),false);assert(f.camera.position.equals(before));assert.equal(f.ctx.desktopFlight,true);
});
test('room generation, tracked XR and occupied vehicle prevent stale anchors or camera rig interference',()=>{
 const f=cameraFixture();assert(setDroneFlight(f.ctx,true));f.camera.position.set(0,8,0);f.ctx.editor.projectGeneration++;assert.equal(setDroneFlight(f.ctx,false),false);assert.equal(f.camera.position.y,8);
 for(const state of [{vrMode:true},{drivingVehicle:'fork-1'},{editor:{active:true}},{roomTransition:{pending:true}}]){const g=cameraFixture();Object.assign(g.ctx,state);const before=g.camera.position.clone(),rig=g.cameraRig.matrix.clone();assert.equal(setDroneFlight(g.ctx,true),false);assert(g.camera.position.equals(before));assert(g.cameraRig.matrix.equals(rig));assert(getSceneCameraMode(g.ctx).blocked);}
});
test('a finite floor beyond an exterior wall is not a legal walking landing; capsule radius and wall thickness stay inside the boundary',()=>{
 const bounds={minX:-5,maxX:5,minZ:-5,maxZ:5,thickness:.5},f=cameraFixture();assert(setDroneFlight(f.ctx,true,{walkingBounds:bounds}));f.camera.position.set(5.7,6,0);assert(f.world.rayBlocked(new THREE.Vector3(5.7,1.6,0),new THREE.Vector3(5.7,-.1,0)),'There really is terrain behind the wall in this regression.');assert(setDroneFlight(f.ctx,false,{walkingBounds:bounds}));assert.deepEqual(f.camera.position.toArray(),[0,1.6,0]);
 assert(setDroneFlight(f.ctx,true,{walkingBounds:bounds}));f.camera.position.set(4.6,6,0);assert(setDroneFlight(f.ctx,false,{walkingBounds:bounds}));assert.equal(f.camera.position.x,0,'A capsule centre inside the wall centreline may still overlap the wall.');
 assert(setDroneFlight(f.ctx,true,{walkingBounds:bounds}));f.camera.position.set(4.49,6,0);assert(setDroneFlight(f.ctx,false,{walkingBounds:bounds}));assert.deepEqual(f.camera.position.toArray(),[4.49,1.6,0]);
});
class Element{
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.attributes={};this.listeners=new Map();this.dataset={};this.hidden=false;this.className='';this.classList={add(){},toggle(){}};}
 set textContent(value){this.text=String(value);this.children=[];}get textContent(){return(this.text||'')+this.children.map(child=>child.textContent).join('');}appendChild(child){if(child.parentNode)child.parentNode.children=child.parentNode.children.filter(row=>row!==child);child.parentNode=this;this.children.push(child);return child;}insertBefore(child,next){if(child.parentNode)child.parentNode.children=child.parentNode.children.filter(row=>row!==child);const index=this.children.indexOf(next);child.parentNode=this;if(index<0)this.children.push(child);else this.children.splice(index,0,child);return child;}setAttribute(k,v){this.attributes[k]=String(v);}removeAttribute(k){delete this.attributes[k];}getAttribute(k){return this.attributes[k];}addEventListener(k,fn){this.listeners.set(k,fn);}remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(row=>row!==this);this.parentNode=null;}querySelectorAll(selector){return all(this).filter(node=>selector==='button'&&node.tagName==='BUTTON');}click(){this.listeners.get('click')?.({stopPropagation(){}});}
}
const all=root=>[root,...root.children.flatMap(all)];
function uiFixture(){const document={createElement:tag=>new Element(tag),querySelector:()=>null,body:new Element('body')},window={innerWidth:390,dispatchEvent(){}};const source=read('apps/workspace/studio/StudioExperience.js').replace('export default class StudioExperience','class StudioExperience');const Experience=new Function('document','window','getSceneCameraMode','setDroneFlight','setEditorIcon',source+'\nreturn StudioExperience;')(document,window,getSceneCameraMode,setDroneFlight,()=>{});const f=cameraFixture(),messages=[],studio=Object.create(Experience.prototype);Object.assign(studio,{editor:{...f.ctx.editor,ctx:f.ctx,hooks:{clearKeyboard(){}}},ctx:f.ctx,message:text=>messages.push(text),sceneToolbars:new Set()});f.ctx.editor=studio.editor;f.ctx.studio=studio;return{...f,studio,document,window,messages};}
test('the real practice scene toolbar exposes Walk/Drone, tactile instructions and a sibling media mount, including full-focus mode',()=>{
 const f=uiFixture();let mediaDisposed=0;f.ctx.mountSceneCaptureToolbar=host=>{host.appendChild(new Element('button'));return{dispose:()=>mediaDisposed++};};f.ctx.mobileNavigation={active:true,reset(){}};const host=new Element(),toolbar=f.studio.mountPracticeSceneTools(host),buttons=all(toolbar.root).filter(node=>node.getAttribute('data-practice-camera-mode')),walk=buttons[0],drone=buttons[1];assert.equal(host.children[0],toolbar.root);assert.equal(toolbar.mediaHost.getAttribute('data-scene-capture-mount'),'');assert.equal(walk.getAttribute('aria-pressed'),'true');drone.click();assert.equal(f.ctx.desktopFlight,true);assert.equal(drone.getAttribute('aria-pressed'),'true');assert(toolbar.root.textContent.includes('Subir / Bajar'));
 f.ctx.drivingVehicle='fork-1';toolbar.update();assert(walk.disabled&&drone.disabled);const position=f.camera.position.clone();drone.click();assert(f.camera.position.equals(position));f.ctx.drivingVehicle=null;f.ctx.vrMode=true;toolbar.update();assert.equal(toolbar.root.hidden,true);toolbar.dispose();toolbar.dispose();assert.equal(mediaDisposed,1);assert.equal(f.studio.sceneToolbars.size,0);
});
test('mission updates cannot overwrite camera/recorder interlocks; disposal removes only its own toolbar',()=>{
 const f=uiFixture(),Panel=new Function('document','window','practiceIcon',read('modules/logistica-industrial/practices/ui/PracticePanel.js').replace('export default class PracticePanel','return class PracticePanel'))(f.document,f.window,()=>new Element('svg')),controller={editor:f.studio.editor,state:()=>({plan:{id:'CEDI-01',title:'Recepción',steps:[]},session:{stepIndex:0},world:{},step:{guard:'identify'}}),perform(){}};
 const panel=new Panel({controller,host:f.document.body});const cameraButtons=all(panel.sceneTools.root).filter(node=>node.getAttribute('data-practice-camera-mode'));f.ctx.drivingVehicle='fork-1';panel.sceneTools.update();assert(cameraButtons.every(button=>button.disabled));panel.setPending(false);assert(cameraButtons.every(button=>button.disabled),'The practice action loop must not enable an occupied cab camera or an unavailable recorder.');panel.dispose();assert.equal(f.studio.sceneToolbars.size,0);
});
test('capture reads the main render before auxiliary docking/mirror composition and never adds preserveDrawingBuffer or a second renderer',()=>{
 const source=read('apps/workspace/src/index.js');
 const view=source.indexOf('const view = context.projectPanoramas?.view || scene;');
 const render=source.indexOf('renderer.render(view, camera);',view);
 const capture=source.indexOf('context.sceneCapture.afterRender()',render);
 const mirror=source.indexOf('context.xrMirror.postRender(view, camera',render);
 const dock=source.indexOf('docking.postRender()',render);
 assert(view>=0&&render>view&&capture>render&&capture<mirror&&capture<dock);
 assert.doesNotMatch(read('packages/render-three/SceneCameraMode.js'),/new THREE\.(?:WebGLRenderer|PerspectiveCamera|OrthographicCamera)/);const html=fs.readFileSync(new URL('../../apps/workspace/index.html',import.meta.url),'utf8');assert.match(html,/packages\/scene-capture\/scene-capture.css/);
});
test('the private capture scope revokes on account, project, room, generation, editing and world teardown without emitting on every frame',()=>{
 const f=uiFixture(),contexts=[];f.studio.client={user:{id:'alice'}};f.studio.editor.currentProject={id:'project-1'};f.studio.sceneCapture={setContext:value=>contexts.push(value)};
 f.studio.syncSceneCapture();f.studio.syncSceneCapture();assert.equal(contexts.length,1);assert.equal(contexts[0].active,true);assert.equal(contexts[0].identity,'alice/project-1/hall/1');
 f.studio.editor.active=true;f.studio.syncSceneCapture();assert.equal(contexts.at(-1).active,false);f.studio.editor.active=false;f.studio.editor.loadingProject=true;f.studio.syncSceneCapture();assert.equal(contexts.at(-1).active,false);
 f.studio.editor.loadingProject=false;f.studio.client.user={id:'bob'};f.studio.editor.currentProject={id:'project-2'};f.studio.editor.roomId='sound';f.studio.editor.projectGeneration=2;f.studio.syncSceneCapture();assert.equal(contexts.at(-1).identity,'bob/project-2/sound/2');
 f.ctx.vrMode=true;f.studio.syncSceneCapture();assert.equal(contexts.at(-1).xr,true);f.ctx.vrMode=false;f.studio.sceneCaptureDisposed=true;f.studio.syncSceneCapture();assert.equal(contexts.at(-1).active,false);
});

test('an authorized portal to El Ángel retains one video scope only for the expected project and user',async()=>{
 const Access=new Function(read('packages/tools/editor/src/ProjectAccessView.js').replace('export default class ProjectAccessView','return class ProjectAccessView'))();
 const {studio}=uiFixture(), editor=studio.editor, access=editor.accessView=new Access(editor);
 studio.client={user:{id:'alice'}};
 studio.sceneCapture={getState:()=>({recording:true}),setContext(){}};
 editor.currentProject={id:'hall'};
 const original=studio.captureContext().videoScope;
 const angel={id:'example',librarySceneId:'original-photogrammetry'};
 await access.followRecording(angel,async()=>{
  editor.projectGeneration++;editor.loadingProject=true;
  assert(studio.captureContext().active && studio.captureContext().transition);
  assert.equal(studio.captureContext().videoScope,original);
  editor.currentProject={...angel,librarySceneId:'unrelated'};
  assert.notEqual(studio.captureContext().videoScope,original);
  editor.currentProject={...angel};editor.roomId='photogrammetry';
  assert.equal(studio.captureContext().videoScope,original);
  editor.loadingProject=false;
 });
 assert.equal(studio.captureContext().videoScope,original);
 assert.equal(studio.captureContext().transition,false);
 await assert.rejects(access.followRecording({id:'missing'},async()=>{throw Error('failed load');}),/failed load/);
 assert.equal(studio.captureContext().transition,false);
 assert.equal(studio.captureContext().videoScope,original);
 studio.client.user.id='other';
 assert.notEqual(studio.captureContext().videoScope,original);
 studio.client.user.id='alice';editor.projectGeneration++;
 assert.notEqual(studio.captureContext().videoScope,original);
});
