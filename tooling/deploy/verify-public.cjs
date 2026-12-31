'use strict';
const {assertPublicBytes}=require('../build/public-credentials.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {CONCRETE_DETAIL_FILES} = require('../../packages/render-three/schema/industrial-rendering.js');
const {PUBLIC_PBR_FILES} = require('../../modules/logistica-industrial/functions/presentacion/schema/industrial-pbr.js');
const architecturalFinishes = require('../../modules/logistica-industrial/functions/presentacion/schema/architectural-finishes.cjs');
const facilityDesigns = require('../../modules/logistica-industrial/functions/presentacion/schema/facility-designs.cjs');
const demoProductPhotos = require('../../projects/smarttwin/DemoProductPhotos.cjs');
const {PUBLIC_DEMO_IDS:mainDemos,PUBLIC_DEMO}=require('../../projects/smarttwin/public-scenes.js');
const studies=require('../../modules/logistica-industrial/projects/public-studies.cjs');
const PUBLIC_DEMO_IDS=[...mainDemos,...studies];
const SCENE=PUBLIC_DEMO_IDS[0],FILES=['index.html','viewer.js','demo-scene.js','industrial-area-light-data.js','viewer.css','welcome.css','config.js','cover.jpg','covers/artes.jpg','covers/agropecuaria.jpg','covers/alimentos.jpg','covers/educacion.jpg','covers/turismo.jpg','projects/smarttwin/scenes/catalog.json'];
FILES.push('covers/salud.jpg',...require('../../modules/salud/public-assets.cjs'));
const egypt=require('../../modules/turismo/projects/egipto/catalog.mjs');
FILES.push(egypt.cover,...egypt.visits.map(v=>v.preview));
for(const stop of require('../../packages/museography/catalog.mjs').stops)FILES.push('covers/museo-'+stop.slug+'.webp');
for(const id of PUBLIC_DEMO_IDS)FILES.push(`projects/smarttwin/previews/${id}.png`,`projects/smarttwin/scenes/${id}.json`);
FILES.push(...require('../build/scan-depth-assets.cjs'));
FILES.push('point-cloud-worker.js',...require('../../packages/project-model/shared/tour-samples.cjs').files);
FILES.push('camera-scanner.js','scan-twin.js','scan-renderer.js','scan-motion.js','scan-depth.js','local-video.js','demo-shared.js','museum-scene.js','packages/render-three/vendor/basis_transcoder.js','packages/render-three/vendor/basis_transcoder.wasm');
FILES.push(...['draco_decoder.js','draco_wasm_wrapper.js','draco_decoder.wasm'].map(name=>'packages/render-three/vendor/'+name));
FILES.push(...require('../../modules/turismo/functions/museo/public-assets.cjs').files(require('../../modules/turismo/functions/museo/assets.js').default));
FILES.push(...new Set([...CONCRETE_DETAIL_FILES, ...PUBLIC_PBR_FILES, ...architecturalFinishes.files]), 'modules/logistica-industrial/assets/materials/pbr/LICENSE.txt');
FILES.push(...demoProductPhotos.files);
FILES.push('controls.css','packages/voice-assistant/assets/jarvis-guide-v1.png',...['welcome','pickup','route','deposit','completed','safety'].map(id=>'packages/voice-assistant/assets/'+id+'.wav'));
// These are individually reviewed publication resources. A reference manifest
// or a matching folder/extension must never expand this deployment allowlist.
const STUDY_FILES=[
 'modules/logistica-industrial/assets/study/cat-counterbalance.jpg',
 'modules/logistica-industrial/assets/study/cat-electric.jpg',
 'modules/logistica-industrial/assets/study/ifm-encoder.jpg',
 'modules/logistica-industrial/assets/study/kuka-agilus.jpg',
 'modules/logistica-industrial/assets/study/kuka-controller-ports.jpg',
 'modules/logistica-industrial/assets/study/kuka-controller.jpg',
 'modules/logistica-industrial/assets/study/robot-external-ports.jpg',
 'modules/logistica-industrial/assets/study/robot-io-board.jpg',
 'modules/logistica-industrial/assets/study/siemens-servo.jpg'
];
const CAD_NOTES=[
 'modules/logistica-industrial/assets/robot-pilot/LICENSE.txt',
 'modules/logistica-industrial/assets/robot-pilot/NOTICE.txt',
 'modules/logistica-industrial/assets/robot-pilot/provenance.json'
];
for(const id of ['industria','artes','turismo','alimentos','educacion','salud','agropecuaria'])FILES.push('covers/lobby-'+id+'.webp');
FILES.push(...STUDY_FILES,...CAD_NOTES,'covers/industria.webp','covers/artes.png','covers/artes-paisaje.png');
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function verifyPublic(options={}){
 const root=fs.realpathSync(options.root||path.resolve(__dirname,'../..')),directory=path.join(root,'artifacts/public-viewer');
 if(fs.lstatSync(directory).isSymbolicLink())throw Error('Public artifact must be a real directory.');
 const receipt=fs.readFileSync(path.join(directory,'publication.json'));
 assertPublicBytes(receipt);
 const manifest=JSON.parse(receipt.toString('utf8'));
 if(manifest.format!=='smarttwin.publication'||manifest.application!=='public-viewer'||JSON.stringify(manifest.scenes)!==JSON.stringify(PUBLIC_DEMO_IDS))throw Error('Only the selected public demos may be published, in their approved order.');
 if(!Array.isArray(manifest.files)||JSON.stringify(manifest.files.map(row=>row.path).sort())!==JSON.stringify(FILES.slice().sort()))throw Error('Unexpected public file allowlist.');
 const actual=[];function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isSymbolicLink())throw Error('No links in public artifact.');if(e.isDirectory())walk(f);else if(e.isFile())actual.push(path.relative(directory,f).split(path.sep).join('/'));else throw Error('Unsupported public resource.');}}walk(directory);
 if(JSON.stringify(actual.sort())!==JSON.stringify(FILES.concat('publication.json').sort()))throw Error('Unlisted files cannot enter the public site.');
 let bytes=0;for(const row of manifest.files){const content=fs.readFileSync(path.join(directory,row.path));assertPublicBytes(content);bytes+=content.length;if(hash(content)!==row.sha256)throw Error('Public resource hash mismatch: '+row.path);}
 if(hash(fs.readFileSync(path.join(directory,'viewer.js')))!==manifest.bundleSha256)throw Error('Public bundle hash mismatch.');
 const catalog=JSON.parse(fs.readFileSync(path.join(directory,'projects/smarttwin/scenes/catalog.json'),'utf8'));
 if(!Array.isArray(catalog.scenes)||JSON.stringify(catalog.scenes.map(s=>s.id))!==JSON.stringify(PUBLIC_DEMO_IDS))throw Error('The public catalog has unexpected scenes or order.');
 const html=fs.readFileSync(path.join(directory,'index.html'),'utf8'),config=fs.readFileSync(path.join(directory,'config.js'),'utf8');
 const studiesConfig=catalog.scenes.filter(row=>studies.includes(row.id)).map(({id,name,collection})=>({id,name,collection}));
 if(!config.includes('industrialStudies: '+JSON.stringify(studiesConfig)))throw Error('Missing or outdated module projects.');
 const version=file=>manifest.files.find(entry=>entry.path===file).sha256.slice(0,16);
 for(const file of ['config.js','viewer.js','viewer.css','welcome.css',...FILES.filter(file=>file.endsWith('.jpg')&&(file==='cover.jpg'||file.startsWith('covers/')))]){
  if(!html.includes(file+'?v='+version(file)))throw Error('Stale public resource URL: '+file);
 }
 for(const id of PUBLIC_DEMO_IDS){
  const scenePath='projects/smarttwin/scenes/'+id+'.json', source=path.join(root,scenePath);
  const snapshot=JSON.parse(fs.readFileSync(path.join(directory,scenePath),'utf8'));
  verifySnapshot(snapshot,id);
  if(fs.existsSync(source)&&JSON.stringify(JSON.parse(fs.readFileSync(source,'utf8')))!==JSON.stringify(snapshot))throw Error('The public build contains a stale scene. Repackage before deployment.');
  const versioned=scenePath+'?v='+version(scenePath);
  if(!config.includes(JSON.stringify(id)+':'+JSON.stringify(versioned))||!config.includes(JSON.stringify(id)+':'+JSON.stringify(version('projects/smarttwin/previews/'+id+'.png'))))throw Error('Stale public resource URL: '+scenePath);
 }
 return {root,directory,manifest,files:actual.length,bytes};
}
function verifySnapshot(snapshot,id){
 const project=snapshot.project;
 const keys=(object,allowed)=>object&&typeof object==='object'&&!Array.isArray(object)&&Object.keys(object).every(key=>allowed.includes(key));
 const document=project&&project.document,studio=document&&document.studio,access=project&&project.access;
 const hall=id==='original-hall';
 if(!keys(snapshot,['project'])||!keys(project,['id','name','revision','document','access','allowedRoomIds','publicSceneId'])||project.publicSceneId!==id||project.id!=='public-'+id||
    !keys(access,['role','canEdit','canShare'])||access.role!=='public'||access.canEdit!==false||access.canShare!==false||
    !keys(document,['format','version','rooms','imports','studio'])||!Array.isArray(document.imports)||document.imports.length||!document.rooms||Object.keys(document.rooms).length!==1||
    !keys(studio,hall?['version','scenes','startRoomId']:['version','environments','entities','spawns','missions','groups','startRoomId','facilityAppearances','demoWorkshopPanels'])||JSON.stringify(project.allowedRoomIds)!==JSON.stringify(Object.keys(document.rooms)))throw Error('The public snapshot has private or editable content.');
 if(hall && (studio.startRoomId!=='hall'||JSON.stringify(studio.scenes)!==JSON.stringify([{id:'hall',name:'Sala principal'}])||
    JSON.stringify(document.rooms.hall)!==JSON.stringify({overrides:[],additions:[]})))throw Error('The museum must use only the native hall.');
 if(studio.demoWorkshopPanels!==undefined&&studio.demoWorkshopPanels!==1)throw Error('The public snapshot has an invalid workshop panel version.');
 const appearances=studio.facilityAppearances;
 if(appearances!==undefined){
  if(!Array.isArray(appearances)||appearances.length>1)throw Error('The public snapshot has an invalid facility design.');
  for(const row of appearances){
   if(!keys(row,['roomId','id','components','textures','finishes','lighting'])||row.roomId!==project.allowedRoomIds[0])throw Error('The public snapshot has an invalid facility design.');
   const {roomId,...appearance}=row;
   facilityDesigns.normalize(appearance);
  }
 }
 if(id!==PUBLIC_DEMO.id)return;
 // A consistent old bundle can have perfectly valid hashes. Reject the old
 // workshop and a package generated before the current scene was saved.
 const records=document.rooms[project.allowedRoomIds[0]].additions || [];
 const panels=records.filter(row=>row.visible!==false).flatMap(row=>row.behaviors||[]).filter(item=>item.enabled);
 const required=[['workshopBoard'],['facilityPlan'],['workshopBrowser','video'],['workshopBrowser','presentation']];
 for(const [type,mode] of required){
  if(panels.filter(item=>item.type===type&&(!mode||item.startMode===mode)).length!==1)throw Error('Missing or duplicated public workshop panel: '+(mode||type));
 }
 const monitor = panels.find(item=>item.type==='workshopBrowser' && item.startMode==='video');
 if (monitor.showAddress!==false) throw Error('The demo monitor uses the editor to set its URL.');
 if (monitor.startUrl) {
  const source = require('../../packages/tools/collaboration/shared/workshop.cjs').webSource(monitor.startUrl);
  if (!['video','youtube'].includes(source.type)) throw Error('Invalid video source in the demo monitor.');
 }
}
module.exports={verifyPublic,SCENE,FILES,STUDY_FILES,CAD_NOTES};
if(require.main===module){const result=verifyPublic();console.log('Verified public viewer: '+result.files+' files, '+result.manifest.scenes.length+' scenes, '+result.manifest.bundleSha256);}
