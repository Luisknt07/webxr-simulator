import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {lobbies} from '../../modules/lobbies.js';
import samples from '../../packages/project-model/shared/tour-samples.cjs';
import {PUBLIC_SCENE_ID, PUBLIC_SCENE_IDS, studyEntries} from '../../apps/public-viewer/GalleryData.mjs';

const html=fs.readFileSync(new URL('../../apps/public-viewer/index.html',import.meta.url),'utf8');
const main=fs.readFileSync(new URL('../../apps/public-viewer/main.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'')
 .replace('import(/* webpackChunkName: "museum-scene" */ \'./MuseumScene.js\')','loadPublicDemo()')
 .replace('import(/* webpackChunkName: "demo-scene" */ \'./DemoScene.js\')','loadPublicDemo()');
const menuSource=fs.readFileSync(new URL('../../packages/navigation-ui/ExperienceMenu.js',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'');
const {setMenuActionLabel}=new Function(menuSource+'\nreturn{setMenuActionLabel};')();

function fixture(configuration={},baseURI='https://studio.example/',ready=Promise.resolve()){
 const errors=[],navigationCalls=[],assignments=[],replacements=[],publicDemos=[],elements=new Map();let galleryOptions,creates=0;
 const element=tag=>({tagName:tag.toUpperCase(),children:[],listeners:new Map(),attributes:new Map(),classList:{add(){},remove(){},toggle(){}},hidden:false,open:false,textContent:'',
  append(...rows){this.children.push(...rows);},appendChild(row){this.children.push(row);return row;},setAttribute(key,value){this.attributes.set(key,String(value));},removeAttribute(key){this.attributes.delete(key);},
  addEventListener(key,callback){if(!this.listeners.has(key))this.listeners.set(key,[]);this.listeners.get(key).push(callback);},
  querySelector(selector){
   for(const child of this.children){
    const matches=selector.startsWith('.') ? (child.className||'').split(/\s+/).includes(selector.slice(1)) : child.tagName===selector.toUpperCase();
    if(matches)return child;
    const nested=child.querySelector(selector);if(nested)return nested;
   }
   return null;
  },showModal(){this.open=true;},close(){this.open=false;for(const callback of this.listeners.get('close')||[])callback({});},remove(){this.removed=true;},focus(){},
  async click(){const event={preventDefault(){this.defaultPrevented=true;}};for(const callback of this.listeners.get('click')||[])await callback(event);return event;}});
 for(const match of html.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bid="([^"]+)"[^>]*>/g)){const node=element(match[1]);node.id=match[2];const href=match[0].match(/\bhref="([^"]*)"/);if(href)node.href=href[1];elements.set(node.id,node);}
 const brand=element('a'),body=element('body');
 const document={baseURI,body,getElementById:id=>{assert(elements.has(id),'The actual HTML must contain '+id);return elements.get(id);},querySelector:selector=>selector==='.viewer-brand'?brand:['.home-shortcuts','.welcome-demos'].includes(selector)?element('nav'):null,createElement:tag=>element(tag)};
 const window={SMARTTWIN_PUBLIC_VIEWER_CONFIG:configuration,location:{hash:'',href:baseURI,search:new URL(baseURI).search,origin:new URL(baseURI).origin,assign:url=>assignments.push(url),replace:url=>replacements.push(url)},history:{pushState(){},replaceState(){}},addEventListener(){}};
 const gallery={ready,getStats:()=>({}),hide(){},show(){},setStatus:message=>errors.push(message),dispose(){}};
 const mountGallery=options=>{galleryOptions=options;return gallery;};
 const createWelcomeNavigation=options=>{creates++;return{getStats:()=>({screen:'welcome'}),initial:async hash=>{assert.equal(hash,'');},restore:async()=>{},gallery:async()=>{navigationCalls.push('gallery');},home:async()=>{navigationCalls.push('home');},openDemo:async id=>{navigationCalls.push('demo');return options.startDemo(()=>true,id);},dispose:async()=>{}};};

 const fetchScene=async(url,{signal,credentials})=>{
  const scene = PUBLIC_SCENE_IDS.map(id=>'projects/smarttwin/scenes/'+id+'.json').find(path=>url===new URL(path,baseURI).href);
  assert.equal(navigationCalls.at(-1),'demo');assert(scene);
  assert.equal(credentials,'omit');assert.equal(signal.aborted,false);
  return {ok:true,json:async()=>({scene,project:{publicSceneId:scene.split('/').pop().slice(0,-5)}})};
 };
 const linkedTours=[];
 const loadPublicDemo=async()=>({
  async visitLinkedTour({tour,snapshot,signal}){
   assert(!signal.aborted);
   assert.equal(snapshot.project.publicSceneId,PUBLIC_SCENE_ID);
   assert.equal(publicDemos.length,0,'The hall should not start before the tour closes');
   linkedTours.push(tour.slug);
  },
  startDemo({snapshot}){publicDemos.push(snapshot.scene);return {};}
 });
 new Function('document','window','mountGallery','createWelcomeNavigation','console','fetch','connectExperienceHeader','setMenuActionLabel','PUBLIC_SCENE_ID','PUBLIC_SCENE_IDS','studyEntries','loadPublicDemo','samples','lobbies',main)(document,window,mountGallery,createWelcomeNavigation,{error:(...rows)=>errors.push(rows)},fetchScene,()=>({dispose(){}}),setMenuActionLabel,PUBLIC_SCENE_ID,PUBLIC_SCENE_IDS,studyEntries,loadPublicDemo,samples,lobbies);
 return{elements,document,window,errors,navigationCalls,assignments,replacements,publicDemos,linkedTours,get galleryOptions(){return galleryOptions;},get creates(){return creates;}};
}

test('the public welcome keeps a real editor CTA and a separately packaged welcome stylesheet',()=>{
 assert.match(html,/<link\b[^>]*href="welcome\.css"/);assert.match(html,/<a\b[^>]*id="editor-access"[^>]*>[\s\S]*?Modo editor[\s\S]*?<\/a>/);
 assert.match(html,/<button\b[^>]*id="explore-scenes"[^>]*>[\s\S]*?Modo juego/);assert.match(html,/CEDI y Smart Factory/);
});

test('the public scanner opens anonymously from Tourism and the warehouse belongs to Industry',()=>{
 const f=fixture({backendAvailable:false});
 assert.doesNotMatch(html,/class="home-shortcuts"/);
 assert.match(html,/data-tools="turismo" hidden>\s*<a id="explore-scanner"/);
 assert.match(html,/data-tools="industria" hidden>\s*<button id="explore-warehouse"/);
 assert.equal(f.elements.get('explore-scanner').href,'#escaner');
 assert.deepEqual(f.assignments,[]);
 assert.deepEqual(f.publicDemos,[]);
 assert.match(main,/webpackChunkName: "camera-scanner"/);
});

test('both home cards open their own bundled scene directly for guests',async()=>{
 for(const configuration of [{backendAvailable:false},{backendAvailable:true,apiOrigin:'https://studio.example'}]){
  for(const [button,id] of [['explore-demo',PUBLIC_SCENE_ID],['explore-warehouse','vr-robot-dispatch']]){
   const f=fixture(configuration);await f.elements.get(button).click();
   assert.deepEqual(f.navigationCalls,['demo']);assert.deepEqual(f.assignments,[]);assert.deepEqual(f.errors,[]);
   assert.deepEqual(f.replacements,[]);
   assert.deepEqual(f.publicDemos,[`projects/smarttwin/scenes/${id}.json`]);
  }
 }
});

test('the gallery opens the selected warehouse for guests and signed-in players',async()=>{
 const f=fixture();await f.galleryOptions.onStart({id:'vr-robot-dispatch'});
 assert.deepEqual(f.publicDemos,['projects/smarttwin/scenes/vr-robot-dispatch.json']);
 f.galleryOptions.onStateChange({user:{id:'test'},backend:true});
 await f.galleryOptions.onStart({id:'vr-robot-dispatch'});
 assert.deepEqual(f.replacements,['https://studio.example/play?scene=vr-robot-dispatch']);
});

test('an early demo click waits for identity and opens the account scene through the player',async()=>{
 let resolveIdentity;
 const ready=new Promise(resolve=>{resolveIdentity=resolve;});
 const f=fixture({backendAvailable:true,apiOrigin:'https://studio.example'},'https://studio.example/',ready);
 const clicked=f.elements.get('explore-demo').click();
 assert.deepEqual(f.publicDemos,[]);
 assert.deepEqual(f.replacements,[]);
 f.galleryOptions.onStateChange({user:{id:'temporary-creator'},backend:true});
 resolveIdentity();
 await clicked;
 assert.deepEqual(f.replacements,[`https://studio.example/play?scene=${PUBLIC_SCENE_ID}`]);
 assert.deepEqual(f.assignments,[]);
 assert.deepEqual(f.publicDemos,[]);
 assert.deepEqual(f.errors,[]);
});

test('only explicitly named, enabled tours open the public hall snapshot for signed-in visitors',async()=>{
 for(const slug of ['edificio','apartamento','atelier','otro']){
  for(const tour360 of [true,false]){
   const base='https://studio.example/?recorrido='+slug;
   const f=fixture({backendAvailable:true},base);
   f.galleryOptions.onStateChange({user:{id:'test'},backend:true,sceneFeatures:{tour360}});
   await f.elements.get('explore-demo').click();
   const enabled=tour360&&slug!=='otro';
   assert.deepEqual(f.linkedTours,enabled?[slug]:[]);
   assert.deepEqual(f.publicDemos,enabled?['projects/smarttwin/scenes/original-hall.json']:[]);
   assert.deepEqual(f.replacements,enabled?[]:['https://studio.example/play?scene=original-hall']);
   assert.deepEqual(f.errors,[]);
  }
 }
});

test('direct links cannot open a disabled or unknown tour, or cover the warehouse',async()=>{
 for(const [slug,tour360,button] of [['otro',true,'explore-demo'],['edificio',false,'explore-demo'],['atelier',true,'explore-warehouse']]){
  const f=fixture({sceneFeatures:{tour360}},'https://studio.example/?recorrido='+slug);
  await f.elements.get(button).click();
  assert.deepEqual(f.linkedTours,[]);
  assert.deepEqual(f.publicDemos,['projects/smarttwin/scenes/'+(button==='explore-demo'?PUBLIC_SCENE_ID:'vr-robot-dispatch')+'.json']);
  assert.deepEqual(f.errors,[]);
 }
});

test('server exploration opens the independent catalogue through login, without preselecting a 3D scene',async()=>{
 const f=fixture({backendAvailable:true,apiOrigin:'https://studio.example'});assert.deepEqual(f.errors,[]);assert.equal(f.creates,1);assert.deepEqual(f.navigationCalls,[],'Welcome setup does not open the 3D scene.');
 const editor=f.elements.get('editor-access'),login=new URL(editor.href);assert.equal(login.origin,'https://studio.example');assert.equal(login.pathname,'/login');assert.equal(login.searchParams.get('next'),'/editor');
 f.galleryOptions.onStateChange({user:null,backend:'https://studio.example'});assert.equal(new URL(editor.href).pathname,'/login');await f.elements.get('explore-scenes').click();assert.deepEqual(f.navigationCalls,[]);assert.deepEqual(f.assignments,['https://studio.example/login?next=%2Fplay']);
 f.galleryOptions.onStateChange({user:{id:'temporary-viewer'},backend:'https://studio.example'});assert.equal(editor.href,'https://studio.example/editor');assert.equal(f.elements.get('workspace-link').href,'https://studio.example/play');
 await f.elements.get('explore-scenes').click();assert.deepEqual(f.assignments,['https://studio.example/login?next=%2Fplay','https://studio.example/play']);assert.deepEqual(f.navigationCalls,[],'Opening the catalogue must not start the public demo.');
});

test('static hosting opens the actual access explanation instead of requesting a private editor or API',async()=>{
 const f=fixture({backendAvailable:false},'https://example.github.io/webxr-simulator/');assert.deepEqual(f.errors,[]);assert.equal(f.elements.get('editor-access').href,'#workspace-access');
 const event=await f.elements.get('editor-access').click();assert.equal(event.defaultPrevented,true);const dialog=f.document.body.children.find(node=>node.id==='workspace-access');assert(dialog&&dialog.open);
 assert.equal(dialog.querySelector('h2').textContent,'Tu espacio de trabajo privado');assert.match(dialog.querySelector('p').textContent,/servidor privado/);
 await dialog.querySelector('button').click();assert.equal(dialog.open,false);
 await f.elements.get('rooms-access').click();assert(dialog.open);assert.equal(dialog.querySelector('h2').textContent,'Sala grupal');assert.match(dialog.querySelector('p').textContent,/código/);
 await dialog.querySelector('button').click();assert.equal(dialog.open,false);
 assert.deepEqual(f.assignments,[]);assert.deepEqual(f.navigationCalls,[]);await f.elements.get('explore-scenes').click();assert.deepEqual(f.navigationCalls,[]);assert.equal(dialog.querySelector('h2').textContent,'Modo juego');
});
