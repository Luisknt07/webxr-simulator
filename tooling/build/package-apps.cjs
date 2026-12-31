'use strict';
// Production publication is an explicit file plan, never a copy of the repo.
const fs = require('node:fs');
const {assertPublicBytes} = require('./public-credentials.cjs');
const {renameDirectorySync} = require('../rename-directory.cjs');
const path = require('node:path');
const {createHash, randomUUID} = require('node:crypto');
const {spawnSync} = require('node:child_process');
const {discoverEditorTools} = require('./editor-tools.cjs');
const {tutorialAssets} = require('./tutorial-assets.cjs');
const {CONCRETE_DETAIL_FILES} = require('../../packages/render-three/schema/industrial-rendering.js');
const {PUBLIC_PBR_FILES} = require('../../modules/logistica-industrial/functions/presentacion/schema/industrial-pbr.js');
const architecturalFinishes = require('../../modules/logistica-industrial/functions/presentacion/schema/architectural-finishes.cjs');
const demoProductPhotos = require('../../projects/smarttwin/DemoProductPhotos.cjs');
const ROOT = path.resolve(__dirname, '../..');
const {PUBLIC_DEMO_IDS} = require('../../projects/smarttwin/public-scenes.js');
const museumFiles = require('../../modules/turismo/functions/museo/public-assets.cjs').files(require('../../modules/turismo/functions/museo/assets.js').default);
const FORMAT = 'smarttwin.publication', PUBLIC_SCENE = PUBLIC_DEMO_IDS[0];
const PROFILES = ['public-viewer', 'core-empty', 'workspace'];
const PUBLIC_CONTROL_STYLES = [
  'packages/voice-assistant/voice-assistant.css', 'packages/input-devices/input-device.css',
  'packages/scene-capture/scene-capture.css', 'packages/navigation-ui/experience-header.css', 'packages/museography/museum.css', 'packages/navigation-ui/library-manager.css',
  'packages/navigation-ui/workshop-browser.css', 'packages/navigation-ui/sketch.css', 'packages/navigation-ui/facility-layout.css',
  'packages/assistant-ui/practice-guide-avatar.css', 'packages/render-three/src/mobile-navigation.css'
];
const ASSET_ROOTS = ['modules/turismo/assets', 'modules/logistica-industrial/assets', 'packages/tools/ai/assets', 'packages/tools/editor/assets', 'packages/voice-assistant/assets', 'projects/smarttwin/branding', 'projects/smarttwin/scenes', 'projects/smarttwin/previews'];
const VENDOR_FILES = ['basis_transcoder.js', 'basis_transcoder.wasm', 'draco_decoder.js', 'draco_wasm_wrapper.js', 'draco_decoder.wasm'].map(file => 'packages/render-three/vendor/' + file);
const ASSET_CODE = new Set(['packages/tools/ai/assets/native-texture-ai-worker.js', 'packages/tools/ai/assets/depth-worker.js', 'packages/tools/ai/assets/onnxruntime-1.30.0/ort.wasm.min.js', 'packages/tools/ai/assets/onnxruntime-1.30.0/ort-wasm-simd-threaded.mjs']);
const COMPILED = {'public-viewer': ['viewer.js', 'camera-scanner.js', 'scan-twin.js', 'scan-renderer.js', 'scan-motion.js', 'scan-depth.js', 'local-video.js', 'demo-shared.js', 'museum-scene.js', 'demo-scene.js', 'industrial-area-light-data.js'], 'core-empty': ['core-empty.js'], workspace: ['bundle.js', 'scenario-library.js', 'mobile-scan.js', 'mesh-optimizer-worker.js', 'collision-worker.js', 'cad-worker.js', 'point-cloud-worker.js', 'scan-mesh-worker.js']};
const PRIVATE_SEGMENTS = new Set(['server', 'data', 'tests', 'test', 'node_modules', '.git', '.codex', '.agents']);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const posix = value => value.split(path.sep).join('/');
const within = (base, target) => target !== base && !path.relative(base, target).startsWith('..') && !path.isAbsolute(path.relative(base, target));
function error(code, message) { const value = new Error(message); value.code = code; throw value; }
function relative(value) { if (typeof value !== 'string' || !value || value.includes('\\') || value.includes(':') || value.includes('%') || value.includes('\0') || value.startsWith('/') || value.split('/').some(part => !part || part === '.' || part === '..')) error('unsafe_path', 'Invalid publication path: ' + value); return value; }
function safePath(root, name, required = true) {
  relative(name); let current = root;
  for (const part of name.split('/')) {
    current = path.join(current, part); let stat;
    try { stat = fs.lstatSync(current); } catch (failure) { if (!required && failure.code === 'ENOENT') return null; error('missing_input', 'Required publication input is missing: ' + name); }
    if (stat.isSymbolicLink()) error('symlink_input', 'Publication inputs and outputs cannot contain links: ' + name);
  }
  const resolved = fs.realpathSync(current); if (!within(root, resolved)) error('unsafe_path', 'Publication input escapes its root: ' + name); return resolved;
}
function read(root, name) { const filename = safePath(root, name), stat = fs.statSync(filename); if (!stat.isFile() || stat.size > 512 * 1024 * 1024) error('invalid_input', 'Publication input must be a bounded regular file: ' + name); return fs.readFileSync(filename); }
function compiledSource(root, application, name) {
  const staged = 'data/build/compiled/' + application + '/' + name;
  return safePath(root, staged, false) ? staged : 'artifacts/' + application + '/' + name;
}
function allowedAsset(name) {
  // Authoring inputs. The renderer uses the derived maps under materials/.
  if (name.startsWith('modules/logistica-industrial/assets/recipes/')) return false;
  const parts = name.split('/'); if (parts.some(part => part.startsWith('.') || PRIVATE_SEGMENTS.has(part.toLowerCase()))) return false;
  if (/\.map(?:\.|$)/i.test(name) || /\.(?:sqlite\d*|db|pem|key|pfx|p12)(?:-|$)/i.test(name)) return false;
  if (/\.(?:js|mjs|cjs)$/i.test(name)) return ASSET_CODE.has(name);
  return true;
}
function walk(root, folder, callback, {skipPrivate = false} = {}) {
  const directory = safePath(root, folder); if (!fs.statSync(directory).isDirectory()) error('invalid_input', 'Expected an asset directory: ' + folder);
  for (const name of fs.readdirSync(directory).sort()) {
    if (skipPrivate && (name.startsWith('.') || PRIVATE_SEGMENTS.has(name.toLowerCase()))) continue;
    const local = folder + '/' + name, filename = safePath(root, local), stat = fs.statSync(filename);
    if (stat.isDirectory()) walk(root, local, callback, {skipPrivate}); else if (stat.isFile()) callback(local, stat); else error('invalid_input', 'Unsupported publication file: ' + local);
  }
}
function workspaceCompilation(root) {
  const filename = 'data/build/webpack-stats.json'; if (!safePath(root, filename, false)) return null;
  const bytes = read(root, filename); if (bytes.length > 40 * 1024 * 1024) error('invalid_stats', 'Webpack stats exceed the build metadata limit.');
  let stats; try { stats = JSON.parse(bytes); } catch (_) { error('invalid_stats', 'Webpack stats must be valid JSON.'); }
  if (!stats || !Array.isArray(stats.children) || stats.children.length > 16 || !Array.isArray(stats.errors) || stats.errors.length) error('invalid_stats', 'Use successful multi-compiler webpack stats.');
  const matches = stats.children.filter(child => child && child.name === 'workspace');
  if (matches.length !== 1 || !Array.isArray(matches[0].errors) || matches[0].errors.length || !Array.isArray(matches[0].assets) || matches[0].assets.length > 1024 || !/^[a-f0-9]{8,128}$/i.test(matches[0].hash || '')) error('invalid_stats', 'Webpack stats must identify one successful workspace compiler.');
  const compilation = matches[0], names = new Set(), assets = [];
  for (const asset of compilation.assets) {
    if (!asset || typeof asset.name !== 'string') error('invalid_stats', 'Invalid webpack asset metadata.');
    if (!asset.name.endsWith('.js')) continue;
    // Only exact basenames attested by this compiler may expand the JS allowlist.
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,180}\.js$/.test(asset.name) || asset.name.includes('..') || names.has(asset.name) || !Number.isSafeInteger(asset.size) || asset.size < 0) error('invalid_compiled_asset', 'Webpack assets must be distinct bounded JS basenames.');
    names.add(asset.name); const source = compiledSource(root,'workspace',asset.name), resolved = safePath(root, source), stat = fs.statSync(resolved);
    if (!stat.isFile() || stat.size !== asset.size) error('compiled_size_mismatch', 'A compiled asset differs from its webpack size: ' + asset.name);
    assets.push({path: asset.name, size: asset.size});
  }
  if (!names.has('bundle.js')) error('invalid_stats', 'Workspace stats must attest its primary bundle.');
  return {compiler: 'workspace', hash: compilation.hash, statsSha256: digest(bytes), assets: assets.sort((a, b) => a.path.localeCompare(b.path))};
}
function documentationAssets(root) {
  const folder = 'modules/logistica-industrial/documentation/assets', manifest = folder + '/manifest.json';
  if (!safePath(root, manifest, false)) return [];
  const bytes = read(root, manifest); if (bytes.length > 128 * 1024) error('documentation_assets', 'Documentation asset receipt is too large.');
  const data = JSON.parse(bytes);
  if (data.format !== 'smarttwin.documentation-assets' || data.version !== 1 || data.moduleId !== 'sector.logistics-industrial' || !/^[a-f0-9]{64}$/.test(data.sourceSha256 || '') || !Array.isArray(data.files) || data.files.length > 512) error('documentation_assets', 'Invalid documentation asset receipt.');
  const seen = new Set(); let total = 0;
  return data.files.map(file => {
    if (!file || !/^[A-Z]{2}-\d{2}\.png$/.test(file.path || '') || seen.has(file.path) || !Number.isSafeInteger(file.bytes) || file.bytes < 8 || file.bytes > 1024 * 1024 || !/^[a-f0-9]{64}$/.test(file.sha256 || '')) error('documentation_assets', 'Invalid documentation illustration.');
    seen.add(file.path); total += file.bytes; if (total > 8 * 1024 * 1024) error('documentation_assets', 'Documentation illustrations exceed the package budget.');
    const name = folder + '/' + file.path, image = read(root, name);
    if (image.length !== file.bytes || digest(image) !== file.sha256 || !image.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) error('documentation_assets', 'Documentation illustration does not match its receipt.');
    return name;
  });
}
function practiceAssetPlan(root) {
  const folder='modules/logistica-industrial/practices/assets',manifest=folder+'/manifest.json';
  if(!safePath(root,manifest,false))return[];
  const bytes=read(root,manifest);if(bytes.length>1024*1024)error('practice_assets','Practice illustration receipt is too large.');
  const data=JSON.parse(bytes);if(data.format!=='smarttwin.nexus-source-assets'||data.version!==1||data.moduleId!=='sector.logistics-industrial'||!Array.isArray(data.files)||data.files.length>512||!Array.isArray(data.sources)||data.sources.length!==2)error('practice_assets','Invalid practice illustration receipt.');
  const namespaces=new Set();for(const source of data.sources){if(!['nexus-illustrated-2026','nexus-practices-2026'].includes(source.namespace)||namespaces.has(source.namespace)||!/^[a-f0-9]{64}$/.test(source.sha256||''))error('practice_assets','Invalid practice source identity.');namespaces.add(source.namespace);}
  const seen=new Set(), originals=new Map();let total=0;return data.files.map(file=>{
    if(!file||!/^(?:nexus-illustrated-2026|nexus-practices-2026)\/image\d+\.(?:png|jpe?g)$/.test(file.path||'')||seen.has(file.path)||!Number.isSafeInteger(file.bytes)||file.bytes<8||file.bytes>2*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256||''))error('practice_assets','Invalid practice illustration.');
    seen.add(file.path);total+=file.bytes;if(total>24*1024*1024)error('practice_assets','Practice illustrations exceed the private publication budget.');
    // An alias must point directly to a previously verified original. Never
    // interpret arbitrary manifest strings as alternative filesystem paths.
    if (file.sharedSource !== undefined && originals.get(file.sharedSource) !== file.sha256) {
      error('practice_assets','An illustration can only reuse a verified original with the same SHA-256.');
    }
    const name=folder+'/'+file.path,source=folder+'/'+(file.sharedSource || file.path);
    const image=read(root,source),png=image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpg=image[0]===255&&image[1]===216&&image[2]===255;
    if(image.length!==file.bytes||digest(image)!==file.sha256||(/\.png$/.test(name)?!png:!jpg))error('practice_assets','Practice illustration differs from its source receipt.');
    if (!file.sharedSource) originals.set(file.path, file.sha256);
    return {name, source};
  });
}
function practiceAssets(root) {return practiceAssetPlan(root).map(entry => entry.name);}
function configurablePracticeAssets(root) {
  const folder='modules/logistica-industrial/practices/configurable/assets',manifest=folder+'/manifest.json';
  if(!safePath(root,manifest,false))return[];
  const bytes=read(root,manifest);if(bytes.length>256*1024)error('practice_assets','Configurable practice receipt is too large.');
  const data=JSON.parse(bytes),expectedSources=['8663d4203c0b1b5cb6fa8e7b0c291d24d06b435f2006925dce995a9f1fc0ad5f','476c91fcf6a080a23741805c4841458b96907e967e8267087b73e9b053de15f8'];
  if(data.format!=='smarttwin.configurable-practice-assets'||data.version!==1||data.namespace!=='smarttwin-configurable-2026'||!Array.isArray(data.files)||data.files.length!==40||!Array.isArray(data.sources)||JSON.stringify(data.sources.map(row=>row.sha256))!==JSON.stringify(expectedSources))error('practice_assets','Invalid configurable practice receipt.');
  const seen=new Set();let total=0;return data.files.map(file=>{
    if(!file||!/^images\/image\d+\.png$/.test(file.path||'')||seen.has(file.path)||!/^(?:CEDI|SF)-0[1-5]$/.test(file.practiceId||'')||!Number.isSafeInteger(file.bytes)||file.bytes<8||file.bytes>2*1024*1024||!/^[a-f0-9]{64}$/.test(file.sha256||''))error('practice_assets','Invalid configurable practice image.');
    seen.add(file.path);total+=file.bytes;if(total>8*1024*1024)error('practice_assets','Configurable illustrations exceed the private budget.');
    const name=folder+'/'+file.path,image=read(root,name);if(image.length!==file.bytes||digest(image)!==file.sha256||!image.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))error('practice_assets','Configurable illustration differs from the source receipt.');return name;
  });
}
function practiceCardAssets(root) {
  const folder='modules/logistica-industrial/practices/configurable/assets/catalog',manifest=folder+'/manifest.json';
  if(!safePath(root,manifest,false))return[];
  const bytes=read(root,manifest);if(bytes.length>32*1024)error('practice_card_assets','Practice card receipt is too large.');
  const data=JSON.parse(bytes),expected=['CEDI-01','CEDI-02','CEDI-03','CEDI-04','CEDI-05','SF-01','SF-02','SF-03','SF-04','SF-05'];
  if(data.format!=='smarttwin.practice-card-art'||data.version!==1||data.usage!=='reference-illustration'||!Array.isArray(data.files)||data.files.length!==expected.length)error('practice_card_assets','Invalid practice card receipt.');
  const seen=new Set();let total=0;
  return data.files.map((file,index)=>{
    if(!file||file.practiceId!==expected[index]||file.path!==file.practiceId+'.webp'||seen.has(file.path)||!Number.isSafeInteger(file.bytes)||file.bytes<20||file.bytes>300*1024||!/^[a-f0-9]{64}$/.test(file.sha256||'')||file.width!==768||file.height!==512)error('practice_card_assets','Invalid practice card image.');
    seen.add(file.path);total+=file.bytes;if(total>2*1024*1024)error('practice_card_assets','Practice cards exceed the private media budget.');
    const name=folder+'/'+file.path,image=read(root,name);
    if(image.length!==file.bytes||digest(image)!==file.sha256||image.toString('ascii',0,4)!=='RIFF'||image.toString('ascii',8,12)!=='WEBP'||image.readUInt32LE(4)!==image.length-8)error('practice_card_assets','Practice card bytes differ from the reviewed WebP receipt.');
    return name;
  });
}
function cediProductAssets(root) {
  const folder='modules/logistica-industrial/practices/configurable/assets/products',receipt=folder+'/provenance.json';
  if(!safePath(root,receipt,false))return[];
  const bytes=read(root,receipt);if(bytes.length>32*1024)error('product_assets','Product provenance exceeds its budget.');
  const data=JSON.parse(bytes),ids=['dry-food','bottled-drinks','hygiene','electronics','spares','farm-goods','workwear','paper-goods'];
  if(data.format!=='smarttwin.product-photo-provenance'||data.version!==1||!Array.isArray(data.assets)||data.assets.length!==ids.length)error('product_assets','Invalid product photo receipt.');
  let total=0;const names=data.assets.map((row,index)=>{
    if(!row||row.id!==ids[index]||row.file!==row.id+'.webp'||row.referenceOnly!==true||!Number.isSafeInteger(row.bytes)||row.bytes<20||row.bytes>180*1024||row.width!==960||!Number.isInteger(row.height)||row.height<240||row.height>960||!/^[a-f0-9]{64}$/.test(row.sha256||''))error('product_assets','Invalid product photo.');
    const name=folder+'/'+row.file,image=read(root,name);total+=image.length;
    if(total>1024*1024||image.length!==row.bytes||digest(image)!==row.sha256||image.toString('ascii',0,4)!=='RIFF'||image.toString('ascii',8,12)!=='WEBP'||image.readUInt32LE(4)!==image.length-8)error('product_assets','Product photo differs from its reviewed receipt.');
    return name;
  });return names.concat(receipt);
}
// Keep the source modules independent. Join only adjacent plain links, in DOM
// order. Imports, relative media and styles shared with another entry stay put.
function bundleStyles(root, files, add, prefix, candidates) {
  const entry = files.get('index.html'), html = read(root, entry.source).toString('utf8');
  const link = /<link rel="stylesheet" href="([a-zA-Z0-9_./-]+\.css)">/g;
  const groups = [];
  let group;
  for (const match of html.matchAll(link)) {
    const name = match[1];
    if (!candidates.has(name) || !files.has(name) || html.indexOf(name) !== html.lastIndexOf(name)) continue;
    const css = read(root, files.get(name).source).toString('utf8');
    if (/@(?:import|charset|namespace)\b|url\((?!\s*["']?data:)/i.test(css)) continue;
    if (!group || html.slice(group.end, match.index).trim()) {
      group = {start: match.index, entries: []};
      groups.push(group);
    }
    group.end = match.index + match[0].length;
    group.entries.push({name, css});
  }
  let result = html, count = 0;
  for (const {start, end, entries} of groups.reverse()) {
    if (entries.length < 2) continue;
    const output = prefix + (count ? '-' + count : '') + '.css';
    add(output, null, Buffer.from(entries.map(item => item.css).join('\n')));
    for (const {name} of entries) files.delete(name);
    result = result.slice(0, start) + '<link rel="stylesheet" href="' + output + '">' + result.slice(end);
    count++;
  }
  entry.bytes = Buffer.from(result);
}

function makePlan(root, application, compilation, fresh = false) {
  const files = new Map(), add = (output, source, bytes) => {
    relative(output); if (files.has(output)) { if (files.get(output).source !== source) error('duplicate_output', 'Conflicting publication output: ' + output); return; }
    if (bytes === undefined) { const filename = safePath(root, source); if (!fs.statSync(filename).isFile()) error('invalid_input', 'Missing publication file: ' + source); }
    files.set(output, {source, bytes});
  };
  COMPILED[application].forEach(name => add(name, fresh ? 'data/build/compiled/' + application + '/' + name : compiledSource(root, application, name)));
  if (application === 'workspace' && compilation) compilation.assets.forEach(asset => add(asset.path, compiledSource(root,application,asset.path)));
  if(application==='public-viewer'){
    const worker='point-cloud-worker.js';
    add(worker,fresh?'data/build/compiled/workspace/'+worker:compiledSource(root,'workspace',worker));
    for(const asset of require('../../packages/project-model/shared/tour-samples.cjs').files)add(asset,asset);
  }
  add('index.html', 'apps/' + application + '/index.html');
  if (application === 'workspace' || application === 'public-viewer') {
    if (safePath(root,'modules/salud/projects/catalog.json',false)){
      for(const asset of require('../../modules/salud/public-assets.cjs'))add(asset,asset);
      add('covers/salud.jpg','modules/salud/cover.jpg');
    }
    // Publish license and provenance at the existing URLs from their owner.
    const pilot = 'modules/logistica-industrial/functions/robots/assets/reference-pilot/';
    if (safePath(root, pilot + 'LICENSE', false)) {
      const notes = 'modules/logistica-industrial/assets/robot-pilot/';
      add(notes + 'LICENSE.txt', pilot + 'LICENSE');
      add(notes + 'NOTICE.txt', pilot + 'NOTICE.md');
      add(notes + 'provenance.json', pilot + 'provenance.json');
    }
  }
  let scenes = [];
  if (application === 'public-viewer') {
    for (const file of [...museumFiles, ...VENDOR_FILES, ...require('./scan-depth-assets.cjs')]) add(file, file);
    // The r112 loader normally assembles this worker in a blob. Publish the
    // same decoder as a self-contained worker for the strict public page.
    const basisWorker = require('three/examples/jsm/loaders/BasisTextureLoader.js').BasisTextureLoader.BasisWorker;
    const transcoder = 'packages/render-three/vendor/basis_transcoder.js';
    files.get(transcoder).bytes = Buffer.concat([read(root,transcoder), Buffer.from('\n;(' + basisWorker.toString() + ')();\n')]);
    add('viewer.css', 'apps/public-viewer/viewer.css'); add('config.js', 'apps/public-viewer/config.js');
    for (const file of demoProductPhotos.files) add(file, file);
    for (const file of [...CONCRETE_DETAIL_FILES, ...PUBLIC_PBR_FILES, ...architecturalFinishes.files, 'modules/logistica-industrial/assets/materials/pbr/LICENSE.txt']) add(file, file);
    for (const name of PUBLIC_CONTROL_STYLES) add(name, name);
    bundleStyles(root, files, add, 'controls', new Set(PUBLIC_CONTROL_STYLES));
    if (!files.has('controls.css') || PUBLIC_CONTROL_STYLES.some(name => files.has(name))) error('public_styles', 'Keep the reviewed control styles together in the public entry.');
    add('packages/voice-assistant/assets/jarvis-guide-v1.png','packages/voice-assistant/assets/jarvis-guide-v1.png');
    for (const id of ['welcome','pickup','route','deposit','completed','safety']) {
      const file='packages/voice-assistant/assets/'+id+'.wav'; add(file,file);
    }
    const referencePath='modules/logistica-industrial/functions/presentacion/content/equipment-references.json';
    if (safePath(root,referencePath,false)) {
      const references=JSON.parse(read(root,referencePath));
      if (references.version!==1||!Array.isArray(references.items)||references.items.length>24) error('invalid_study_references','Invalid reference image pack.');
      const paths=new Set(); let imageBytes=0;
      for(const reference of references.items){
        const name=reference&&reference.localPath;
        if(typeof name!=='string'||!/^modules\/logistica-industrial\/assets\/study\/[a-z0-9-]+\.(?:jpg|png|webp)$/.test(name)||paths.has(name)) error('invalid_study_references','Only distinct local study images may be published.');
        const bytes=read(root,name);imageBytes+=bytes.length;
        if(bytes.length>2*1024*1024||imageBytes>8*1024*1024) error('invalid_study_references','Reference images exceed the publication budget.');
        paths.add(name);add(name,name);
      }
    }
    add('cover.jpg', 'modules/turismo/assets/smart-twin-cover.jpg');
    add('covers/artes.jpg', 'modules/artes/cover.jpg');
    add('covers/agropecuaria.jpg', 'modules/agricultura/cover.jpg');
    add('covers/alimentos.jpg', 'modules/alimentos/cover.jpg');
    add('covers/educacion.jpg', 'modules/educacion/cover.jpg');
    add('covers/turismo.jpg', 'modules/turismo/cover.jpg');
    const egypt=require('../../modules/turismo/projects/egipto/catalog.mjs');
    add(egypt.cover,egypt.cover);
    for(const visit of egypt.visits)add(visit.preview,visit.preview);
    for(const stop of require('../../packages/museography/catalog.mjs').stops){
      const image='modules/turismo/projects/museo/'+stop.slug+'.webp';
      add('covers/museo-'+stop.slug+'.webp',image);
    }
    const lobbies={industria:'logistica-industrial',artes:'artes',turismo:'turismo',alimentos:'alimentos',educacion:'educacion',salud:'salud',agropecuaria:'agricultura'};
    for(const [id,folder] of Object.entries(lobbies)){
      const image='modules/'+folder+'/lobby.webp';
      if(safePath(root,image,false))add('covers/lobby-'+id+'.webp',image);
    }
    add('welcome.css', 'apps/public-viewer/welcome.css');
    // Version each scene before the configuration, then version every local
    // startup dependency using its final bytes. No date strings to maintain.
    const content = name => files.get(name).bytes ?? read(root, files.get(name).source);
    const versioned = name => name + '?v=' + digest(content(name)).slice(0, 16);
    const catalogPath = 'projects/smarttwin/scenes/catalog.json', catalog = JSON.parse(read(root, catalogPath));
    const sceneURLs = {}, previewVersions = {};
    // Only ship built-in, read-only studies from the module's checked-in catalogue.
    // Never enumerate the project store or include editable project archives.
    const industryPath = 'modules/logistica-industrial/projects/catalog.json';
    const industry = safePath(root, industryPath, false) && JSON.parse(read(root, industryPath));
    const studies = industry ? require('../../modules/logistica-industrial/projects/public-studies.cjs') : [];
    if (new Set(studies).size !== studies.length || studies.some(id=>!industry.scenes.includes(id) || !/^[a-z][a-z0-9-]{0,79}$/.test(id))) error('invalid_studies','Invalid industrial catalogue.');
    if(studies.length){
      add('covers/industria.webp','modules/logistica-industrial/practices/configurable/assets/catalog/CEDI-02.webp');
    }
    if(safePath(root,'modules/artes/projects/catalog.json',false)){
      add('covers/artes.png','projects/smarttwin/previews/original-photogrammetry.png');
      add('covers/artes-paisaje.png','projects/smarttwin/previews/original-panorama2.png');
    }
    const rows = [...PUBLIC_DEMO_IDS,...studies].map(id => {
      const matches = Array.isArray(catalog.scenes) ? catalog.scenes.filter(item => item?.id === id) : [];
      if (matches.length !== 1 || matches[0].public !== true) error('invalid_public_catalog', 'Missing or duplicate public example: ' + id);
      const scenePath = 'projects/smarttwin/scenes/' + id + '.json', previewPath = 'projects/smarttwin/previews/' + id + '.png';
      const scene = JSON.parse(read(root, scenePath));
      if (scene.project?.publicSceneId !== id) error('invalid_public_scene', 'Mismatched public scene: ' + id);
      if(studies.includes(id) && (!matches[0].included || matches[0].original || scene.project.access?.role!=='public' ||
        scene.project.access.canEdit!==false || scene.project.access.canShare!==false || scene.project.document?.imports?.length!==0))
        error('invalid_study','Not a built-in read-only study: '+id);
      add(scenePath, scenePath); add(previewPath, previewPath);
      sceneURLs[id] = versioned(scenePath);
      previewVersions[id] = digest(content(previewPath)).slice(0, 16);
      const row = {};
      for (const key of ['id', 'roomId', 'name', 'templateId', 'collection', 'difficulty', 'mode', 'projectId', 'revision', 'public', 'included', 'original']) if (Object.hasOwn(matches[0], key)) row[key] = matches[0][key];
      return row;
    });
    // Match GitHub Pages even when Git expands LF to CRLF on checkout.
    // The configuration hash also appears in the landing page.
    files.get('config.js').bytes = Buffer.from(content('config.js').toString('utf8').replace(/\r\n?/g, '\n')
      .replace('sceneURLs: {}', 'sceneURLs: ' + JSON.stringify(sceneURLs))
      .replace('industrialStudies: []', 'industrialStudies: ' + JSON.stringify(rows.filter(row=>studies.includes(row.id)).map(({id,name,collection})=>({id,name,collection}))))
      .replace('previewVersions: {}', 'previewVersions: ' + JSON.stringify(previewVersions)));
    files.get('index.html').bytes = Buffer.from(content('index.html').toString('utf8').replace(
      /\b(src|href)="([^"?#]+\.(?:js|css|png|jpg))"/g, (tag, attr, name) => files.has(name) ? attr + '="' + versioned(name) + '"' : tag));
    add(catalogPath, null, Buffer.from(JSON.stringify({scenes: rows, maxActive: rows.length, requiresLogin: false, previewAllExamples: false, includedCount: rows.length}) + '\n'));
    scenes = rows.map(row=>row.id);
  } else if (application === 'core-empty') add('core.css', 'apps/core-empty/core.css');
  else {
    for(const id of ['artes','agropecuaria','alimentos','educacion','turismo']){
      const file='modules/'+(id==='agropecuaria'?'agricultura':id)+'/cover.jpg';
      if(safePath(root,file,false))add('covers/'+id+'.jpg',file);
    }
    add('catalogue.html', 'apps/workspace/catalogue.html');
    add('capture.html','apps/workspace/capture.html');
    add('capture.css','packages/scene-capture/scene-capture.css');
    for(const name of ['dist/livekit-client.umd.js','LICENSE','provenance.json']){const file='packages/tools/collaboration/assets/livekit/'+name;add(file,file);}
    for(const name of ['human-f07.glb','human-m04.glb','human-f04.glb','human-m06.glb','LICENSE.md','provenance.json']){const file='packages/tools/collaboration/assets/humans/'+name;add(file,file);}
    const avatarFolder='packages/tools/collaboration/assets/humans/',avatarMasks=JSON.parse(read(root,avatarFolder+'customization.json'));if(avatarMasks.version!==1||avatarMasks.files.length!==8)error('avatar_masks','Invalid avatar customization receipt.');
    if(!Array.isArray(avatarMasks.source)||avatarMasks.source.length!==4)error('avatar_masks','Invalid avatar source receipt.');for(const item of avatarMasks.source)if(!/^human-(?:f07|m04|f04|m06)\.glb$/.test(item.file)||digest(read(root,avatarFolder+item.file))!==item.sha256)error('avatar_masks','Customization masks need the reviewed avatar meshes.');
    add(avatarFolder+'customization.json',avatarFolder+'customization.json');
    for(const item of avatarMasks.files){if(!/^human-(?:f07|m04|f04|m06)-(?:head|body)-mask\.png$/.test(item.file))error('avatar_masks','Invalid avatar mask path.');const file=avatarFolder+item.file,bytes=read(root,file);if(bytes.length!==item.bytes||digest(bytes)!==item.sha256)error('avatar_masks','Avatar mask differs from its receipt.');add(file,file);}
    const faceFolder='packages/tools/collaboration/assets/face-landmarks/',faceModel=faceFolder+'face_landmarker.task';
    if(safePath(root,faceModel,false)){
      const model=read(root,faceModel);
      if(digest(model)!=='64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff')error('face_landmarks','Face Landmarker must match the pinned model.');
      for(const file of [faceModel,faceFolder+'LICENSE.txt',faceFolder+'NOTICE.md'])add(file,file);
      for(const variant of ['internal','nosimd_internal'])for(const extension of ['js','wasm']){
        const name='vision_wasm_'+variant+'.'+extension;
        add(faceFolder+'wasm/'+name,'node_modules/@mediapipe/tasks-vision/wasm/'+name);
      }
    }
    documentationAssets(root).forEach(name => add(name, name));
    practiceAssetPlan(root).forEach(({name, source}) => add(name, source));
    configurablePracticeAssets(root).forEach(name=>add(name,name));
    practiceCardAssets(root).forEach(name=>add(name,name));
    cediProductAssets(root).forEach(name=>add(name,name));
    tutorialAssets(root).forEach(name=>add(name,name));
    ASSET_ROOTS.forEach(folder => walk(root, folder, name => { if (allowedAsset(name)) add(name, name); }, {skipPrivate: true}));
    const icon = 'projects/smarttwin/branding/apple-touch-icon-144x144.png';
    if (files.has(icon)) add('projects/smarttwin/branding/mstile-144x144.png', icon);
    const moduleMetadata=safePath(root,'data/build/workspace-catalog.json',false);
    if(moduleMetadata){
      if(fs.statSync(moduleMetadata).size>8*1024*1024)error('module_assets','The workspace module metadata is too large.');
      const metadata=JSON.parse(fs.readFileSync(moduleMetadata,'utf8')),catalogSource=safePath(root,'data/build/workspace-catalog.mjs');
      if(metadata.format!=='smarttwin.workspace-catalog'||metadata.version!==1||!Array.isArray(metadata.assets)||metadata.assets.length>4096||digest(fs.readFileSync(catalogSource))!==metadata.catalogSha256)error('module_assets','The workspace module catalog does not match its receipt.');
      for(const name of metadata.assets){if(typeof name!=='string'||!/^modules\/[a-z][a-z0-9-]*\/functions\/[a-z][a-z0-9-]*\//.test(name)||!allowedAsset(name))error('module_assets','A module asset is not publishable data or media.');add(name,name);}
    }
    // Other applications own their styles and their relative media. They are
    // separate distributions, never dependencies of the private Workspace.
    const editorTools = discoverEditorTools(root);
    add('editor-tools.json', null, Buffer.from(JSON.stringify(editorTools.catalog)));
    editorTools.files.forEach(name => add(name, name));
    const catalogue = read(root, 'apps/workspace/catalogue.html').toString('utf8');
    const editorStyles = new Set();
    for (const folder of ['packages', 'modules', 'apps/workspace']) walk(root, folder, name => {
      if (!/\.css$/i.test(name) || !allowedAsset(name) || files.has(name)) return;
      add(name, name);
      if (!catalogue.includes(name)) editorStyles.add(name);
    }, {skipPrivate: true});
    bundleStyles(root, files, add, 'editor', editorStyles);
    add('packages/render-three/src/StartupStatus.js', 'packages/render-three/src/StartupStatus.js'); VENDOR_FILES.forEach(name => add(name, name));
    scenes = [...files.keys()].filter(name => /^projects\/smarttwin\/scenes\/[^/]+\.json$/.test(name) && !name.endsWith('/catalog.json')).map(name => path.posix.basename(name, '.json')).sort();
  }
  if (files.size > 20000) error('publication_limit', 'Too many publication files.');
  return {application, files, scenes, compilation: application === 'workspace' ? compilation : null};
}
function attributes(tag) { const result = {}; const expression = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g; let match; while ((match = expression.exec(tag))) result[match[1].toLowerCase()] = match[2] === undefined ? match[3] === undefined ? match[4] : match[3] : match[2]; return result; }
function verifyStartup(plan, getBytes, entry = 'index.html') {
  const catalogue = plan.application === 'workspace' && entry === 'catalogue.html';
  const capture = plan.application === 'workspace' && entry === 'capture.html';
  const html = getBytes(entry).toString('utf8'), mount = plan.application === 'workspace' ? '/workspace/' : '/', origin = 'https://build.invalid';
  // The API serves the private entry at /editor, while its resources live under
  // /workspace/. A legacy base="./" would silently request public-root files.
  const entryURL = origin + (plan.application === 'workspace' ? '/editor' : mount);
  const baseTag = /<base\b[^>]*>/i.exec(html), base = new URL(baseTag ? attributes(baseTag[0]).href || './' : './', entryURL);
  const check = (value, from) => {
    if (!value || value.startsWith('#') || /^(?:data|blob):/i.test(value)) return;
    const url = new URL(value.replace(/&amp;/g, '&'), from);
    if (url.origin !== origin) error('external_startup', 'Startup resources must be local: ' + value);
    if (!url.pathname.startsWith(mount)) error('startup_mount', 'Startup resource escapes the application mount: ' + value);
    let name; try { name = decodeURIComponent(url.pathname.slice(mount.length)); } catch (_) { error('unsafe_path', 'Invalid startup resource encoding.'); }
    relative(name); if (!plan.files.has(name)) error('missing_startup', 'Startup resource is absent from the allowlist: ' + name); return name;
  };
  const tags = html.match(/<(?:script|link|img|source|meta)\b[^>]*>/gi) || [];
  const scripts = [];
  for (const tag of tags) {
    const attr = attributes(tag);
    if (/^<meta/i.test(tag)) {
      if (/^(?:msapplication-TileImage|image|og:image|twitter:image(?::src)?)$/i.test(attr.name || attr.property || attr.itemprop || '')) check(attr.content, base);
    }
    else if (/^<link/i.test(tag)) { if (/\b(?:stylesheet|icon|preload|modulepreload)\b/i.test(attr.rel || '')) check(attr.href, base); }
    else { const name = check(attr.src, base); if (/^<script/i.test(tag) && name) scripts.push(name); }
  }
  const primary = capture ? 'mobile-scan.js' : catalogue ? 'scenario-library.js' : COMPILED[plan.application][0], requiredScripts = [primary];
  if (plan.application === 'public-viewer') requiredScripts.unshift('config.js');
  if (plan.application === 'workspace' && !catalogue && !capture) requiredScripts.unshift('packages/render-three/src/StartupStatus.js');
  if ((catalogue || capture) && scripts.some(name => name === 'bundle.js' || /StartupStatus/.test(name))) error('catalogue_renderer', 'The catalogue must not load the scene runtime.');
  for (const name of requiredScripts) if (!scripts.includes(name)) error('missing_startup', 'The application HTML does not load its required script: ' + name);
  if (requiredScripts.length > 1 && scripts.indexOf(requiredScripts[0]) > scripts.indexOf(primary)) error('startup_order', 'Startup configuration/status must load before the application bundle.');
  for (const name of plan.files.keys()) if (/\.css$/i.test(name)) {
    const stylesheet = getBytes(name).toString('utf8'), expression = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^\s)]+))\s*\)/g; let match;
    while ((match = expression.exec(stylesheet))) check(match[1] || match[2] || match[3], new URL(mount + name, origin));
  }
}
function listDirectory(root, directory) { const result = []; walk(root, directory, name => result.push(name.slice(directory.length + 1))); return result.sort(); }
function verifyExisting(root, application, compilation) {
  const name = 'artifacts/' + application, directory = safePath(root, name, false); if (!directory) return;
  if (!fs.statSync(directory).isDirectory()) error('unsafe_output', 'The artifact output must be a directory.');
  const existing = listDirectory(root, name), manifestPath = name + '/publication.json';
  let owned;
  if (existing.includes('publication.json')) {
    const publication = JSON.parse(read(root, manifestPath));
    if (publication.format !== FORMAT || publication.version !== 1 || publication.application !== application || !Array.isArray(publication.files)) error('unsafe_output', 'Refusing to replace an artifact without a matching ownership manifest.');
    owned = new Set(publication.files.map(item => relative(item.path))); owned.add('publication.json');
  } else owned = new Set(COMPILED[application].flatMap(name => [name, name + '.map']));
  // A subsequent webpack build may add a reviewed entry beside an older receipt.
  COMPILED[application].forEach(name => owned.add(name));
  if (application === 'workspace' && compilation) compilation.assets.forEach(asset => owned.add(asset.path));
  for (const name of existing) if (!owned.has(name)) error('unsafe_output', 'Refusing to delete a file not owned by the build: ' + name);
}
function removeGenerated(root, directory) {
  const artifacts = safePath(root, 'artifacts'); const absolute = path.resolve(directory);
  if (path.dirname(absolute) !== artifacts || !path.basename(absolute).startsWith('.smarttwin-') || !within(root, absolute)) error('unsafe_output', 'Refusing an unbounded build cleanup.');
  if (!fs.existsSync(absolute)) return;
  // Recheck links immediately before the only recursive deletion in this tool.
  const relativeDirectory = posix(path.relative(root, absolute)); safePath(root, relativeDirectory); listDirectory(root, relativeDirectory);
  fs.rmSync(absolute, {recursive: true, force: false});
}
function revisionFor(root, supplied) {
  if (supplied !== undefined) { if (typeof supplied !== 'string' || !supplied || supplied.length > 160 || /[\u0000-\u001f]/.test(supplied)) error('invalid_revision', 'Invalid build revision.'); return supplied; }
  const archivedRevision = '$Format:%H$';
  if (/^[a-f0-9]{40,64}$/i.test(archivedRevision)) return archivedRevision;
  const result = spawnSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8', windowsHide: true});
  if (result.status !== 0 || !/^[a-f0-9]{40,64}$/.test((result.stdout || '').trim())) error('missing_revision', 'Builds need a repository revision or an explicit fixture revision.'); return result.stdout.trim();
}
function packageApps(options = {}) {
  const root = fs.realpathSync(path.resolve(options.root || ROOT)); if (root === path.parse(root).root || !fs.statSync(root).isDirectory()) error('unsafe_root', 'Use a concrete application workspace.');
  const revision = revisionFor(root, options.revision);
  const profiles = options.publicOnly ? ['public-viewer'] : PROFILES;
  const compilation = options.publicOnly ? null : workspaceCompilation(root);
  const plans = profiles.map(application => makePlan(root, application, compilation, options.publicOnly));
  plans.forEach(plan => { verifyExisting(root, plan.application, compilation); const bytes = name => { const file = plan.files.get(name); return file.bytes === undefined ? read(root, file.source) : file.bytes; }; verifyStartup(plan, bytes); if (plan.application === 'workspace') for(const entry of ['catalogue.html','capture.html']) verifyStartup(plan, bytes, entry); });
  const artifactsPath = path.join(root, 'artifacts'); if (!fs.existsSync(artifactsPath)) fs.mkdirSync(artifactsPath); const artifacts = safePath(root, 'artifacts');
  const stages = [], committed = []; let totalBytes = 0;
  try {
    for (const plan of plans) {
      const staging = path.join(artifacts, '.smarttwin-stage-' + plan.application + '-' + randomUUID()); fs.mkdirSync(staging); stages.push({plan, staging});
      const files = [];
      for (const name of [...plan.files.keys()].sort()) {
        const file = plan.files.get(name), bytes = file.bytes === undefined ? read(root, file.source) : file.bytes; totalBytes += bytes.length;
        assertPublicBytes(bytes);
        if (totalBytes > 2 * 1024 * 1024 * 1024) error('publication_limit', 'Publication exceeds its bounded size.');
        const output = path.resolve(staging, ...name.split('/')); if (!within(staging, output)) error('unsafe_output', 'Invalid staged output.'); fs.mkdirSync(path.dirname(output), {recursive: true}); fs.writeFileSync(output, bytes, {flag: 'wx'}); files.push({path: name, sha256: digest(bytes)});
      }
      const primary = COMPILED[plan.application][0], bundle = files.find(file => file.path === primary);
      plan.manifest = {format: FORMAT, version: 1, application: plan.application, revision, bundleSha256: bundle.sha256, scenes: plan.scenes, files};
      if (plan.compilation) plan.manifest.compilation = plan.compilation;
      const receipt = JSON.stringify(plan.manifest, null, 2) + '\n';
      assertPublicBytes(receipt);
      fs.writeFileSync(path.join(staging, 'publication.json'), receipt, {flag: 'wx'});
    }
    for (const item of stages) {
      const destination = path.join(artifacts, item.plan.application), backup = fs.existsSync(destination) ? path.join(artifacts, '.smarttwin-backup-' + item.plan.application + '-' + randomUUID()) : null;
      verifyExisting(root, item.plan.application, compilation); if (backup) renameDirectorySync(destination, backup);
      const entry = {destination, backup, installed: false}; committed.push(entry); renameDirectorySync(item.staging, destination); entry.installed = true;
    }
  } catch (failure) {
    const rollback = [];
    for (const entry of committed.reverse()) try {
      if (entry.installed) { const rejected = path.join(artifacts, '.smarttwin-rejected-' + randomUUID()); renameDirectorySync(entry.destination, rejected); removeGenerated(root, rejected); }
      if (entry.backup) renameDirectorySync(entry.backup, entry.destination);
    } catch (error) { rollback.push(error); }
    for (const {staging} of stages) if (fs.existsSync(staging)) try { removeGenerated(root, staging); } catch (error) { rollback.push(error); }
    if (rollback.length) throw new AggregateError([failure, ...rollback], 'Packaging and rollback failed.'); throw failure;
  }
  for (const entry of committed) if (entry.backup) removeGenerated(root, entry.backup);
  return plans.map(plan => ({application: plan.application, directory: path.join(artifacts, plan.application), manifest: plan.manifest}));
}
module.exports = {packageApps, FORMAT, PUBLIC_SCENE, verifyStartup, documentationAssets, practiceAssets, configurablePracticeAssets, practiceCardAssets};
if (require.main === module) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 1 || args[0] !== '--public-only')) throw Error('Usage: package-apps.cjs [--public-only]');
    const values = packageApps({publicOnly: args.includes('--public-only')});
    for (const value of values) console.log(value.application + ': ' + value.manifest.files.length + ' verified files, ' + value.manifest.bundleSha256);
  } catch (failure) { console.error(failure.message); process.exitCode = 1; }
}
