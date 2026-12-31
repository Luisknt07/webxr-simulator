import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const {packageApps, FORMAT} = require('../../tooling/build/package-apps.cjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const exhibits = ['recepcion','historia','arqueologia','pinturas','esculturas','temporal','panorama','auditorio'];
const egypt = require('../../modules/turismo/projects/egipto/catalog.mjs');
const egyptFiles = [egypt.cover,...egypt.visits.map(visit=>visit.preview)];
const healthFiles = require('../../modules/salud/public-assets.cjs');
const museumFiles = require('../../modules/turismo/functions/museo/public-assets.cjs').files(require('../../modules/turismo/functions/museo/assets.js').default);
const depthFiles = require('../../tooling/build/scan-depth-assets.cjs');
const tourFiles = require('../../packages/project-model/shared/tour-samples.cjs').files;
const decoders = ['basis_transcoder.js','basis_transcoder.wasm','draco_decoder.js','draco_wasm_wrapper.js','draco_decoder.wasm'].map(name=>'packages/render-three/vendor/'+name);
const compiled = {'public-viewer': ['viewer.js', 'camera-scanner.js', 'scan-twin.js', 'scan-renderer.js', 'scan-motion.js', 'scan-depth.js', 'local-video.js', 'demo-shared.js', 'museum-scene.js', 'demo-scene.js', 'industrial-area-light-data.js'], 'core-empty': ['core-empty.js'], workspace: ['bundle.js', 'scenario-library.js', 'mobile-scan.js', 'mesh-optimizer-worker.js', 'collision-worker.js', 'cad-worker.js', 'point-cloud-worker.js', 'scan-mesh-worker.js']};
const demoPhotos = ['demo-carton-natural','demo-carton-blue','demo-crate'].map(sku=>'modules/logistica-industrial/assets/wms/'+sku+'.webp');
const materialFolder = 'modules/logistica-industrial/assets/materials/pbr/';
const controlStyles = [
  'packages/voice-assistant/voice-assistant.css', 'packages/input-devices/input-device.css',
  'packages/scene-capture/scene-capture.css', 'packages/navigation-ui/experience-header.css', 'packages/museography/museum.css', 'packages/navigation-ui/library-manager.css',
  'packages/navigation-ui/workshop-browser.css', 'packages/navigation-ui/sketch.css', 'packages/navigation-ui/facility-layout.css',
  'packages/assistant-ui/practice-guide-avatar.css', 'packages/render-three/src/mobile-navigation.css'
];
const materialFiles = [...new Set([
  'LICENSE.txt', 'concrete-detail-512.webp', 'concrete-detail-1024.webp',
  ...['concrete', 'steel', 'rubber'].flatMap(id => [512, 1024].flatMap(edge =>
    [id === 'concrete' ? 'neutral' : 'color', 'normal', 'roughness'].map(channel => `${id}-${channel}-${edge}.jpg`))),
  ...['steel', 'wood', 'rubber', 'cardboard'].flatMap(id => [256, 512].flatMap(edge =>
    ['neutral', 'normal', 'roughness'].map(channel => `${id}-${channel}-${edge}.jpg`)))
])].map(name => materialFolder + name).concat(
  ['FloorTile01', 'Wall01'].flatMap(surface => ['D', 'N', 'SRM'].flatMap(channel =>
    [512, 1024].map(edge => `modules/logistica-industrial/assets/materials/architecture/${surface}-${channel}-${edge}.webp`)))
);
function write(root, filename, bytes = filename) { const output = path.join(root, filename); fs.mkdirSync(path.dirname(output), {recursive: true}); fs.writeFileSync(output, bytes); }
function walk(directory, prefix = '') { return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => entry.isDirectory() ? walk(path.join(directory, entry.name), prefix + entry.name + '/') : [prefix + entry.name]).sort(); }
function fixture(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'smarttwin-packaging-')));
  t.after(() => { const resolved = fs.realpathSync(root), parent = fs.realpathSync(os.tmpdir()); assert.equal(path.dirname(resolved), parent); assert.ok(path.basename(resolved).startsWith('smarttwin-packaging-')); fs.rmSync(resolved, {recursive: true}); });
  for (const [profile, files] of Object.entries(compiled)) for (const filename of files) { write(root, `artifacts/${profile}/${filename}`, 'compiled ' + profile + filename); write(root, `artifacts/${profile}/${filename}.map`, 'DO NOT PUBLISH SOURCEMAPS'); }
  write(root, 'apps/public-viewer/index.html', '<link rel="stylesheet" href="viewer.css"><link rel="stylesheet" href="welcome.css">' + controlStyles.map(name => '<link rel="stylesheet" href="' + name + '">').join('\n') + '<script src="config.js"></script><script defer src="viewer.js"></script>');
  write(root, 'apps/public-viewer/viewer.css', '.viewer{background:#123}'); write(root, 'apps/public-viewer/welcome.css', '.welcome-screen{background:#eef4f6;color:#183348}'); write(root, 'apps/public-viewer/config.js', 'window.CONFIG={sceneURLs: {},previewVersions: {}};');
  write(root, 'modules/turismo/assets/smart-twin-cover.jpg', 'approved public cover');
  for(const folder of ['artes','turismo','educacion','agricultura','alimentos'])write(root,'modules/'+folder+'/cover.jpg','module cover');
  write(root, 'packages/voice-assistant/voice-assistant.css', '.voice-assistant{}');
  write(root, 'packages/voice-assistant/assets/jarvis-guide-v1.png', 'Approved synthetic avatar');
  write(root, 'packages/input-devices/input-device.css', '.input-device{}');
  write(root, 'packages/scene-capture/scene-capture.css', '.scene-capture-toolbar{}');
  for(const slug of exhibits)write(root,'modules/turismo/projects/museo/'+slug+'.webp','exhibit preview');
  write(root,'packages/museography/museum.css','.museum-visit{}');
  write(root, 'packages/navigation-ui/library-manager.css', '.library-manager{}');
  write(root, 'packages/navigation-ui/experience-header.css', '.st-app-header{}');
  write(root, 'packages/navigation-ui/workshop-browser.css', '.workshop-browser{}');
  write(root, 'packages/navigation-ui/sketch.css', '.st-sketch{}');
  write(root, 'packages/navigation-ui/facility-layout.css', '.facility-layout{}');
  write(root, 'packages/assistant-ui/practice-guide-avatar.css', '.st-practice-guide{}');
  write(root, 'packages/render-three/src/mobile-navigation.css', '.mobile-navigation{}');
  for (const id of ['welcome','pickup','route','deposit','completed','safety']) write(root, 'packages/voice-assistant/assets/'+id+'.wav', 'approved test audio '+id);
  for (const file of [...materialFiles,...demoPhotos]) write(root, file);
  write(root, materialFolder + 'wood-normal-1024.jpg', 'workspace-only high-resolution map');
  write(root, 'apps/core-empty/index.html', '<link rel="stylesheet" href="core.css"><script defer src="core-empty.js"></script>'); write(root, 'apps/core-empty/core.css', 'body{margin:0}');
  write(root, 'apps/workspace/index.html', '<base href="/workspace/"><link rel="stylesheet" href="packages/render-three/src/workspace.css"><link rel="icon" href="projects/smarttwin/branding/icon.png"><script src="packages/render-three/src/StartupStatus.js"></script><script src="bundle.js"></script>');
  write(root, 'apps/workspace/capture.html', '<base href="/workspace/"><link rel="stylesheet" href="capture.css"><script defer src="mobile-scan.js"></script>');
  write(root, 'apps/workspace/catalogue.html', '<base href="/workspace/"><script defer src="scenario-library.js"></script>');
  const collaboration = 'packages/tools/collaboration/assets/';
  for (const name of ['dist/livekit-client.umd.js', 'LICENSE', 'provenance.json']) write(root, collaboration + 'livekit/' + name);
  const humans = collaboration + 'humans/', source = [], files = [];
  for (const base of ['human-f07', 'human-m04', 'human-f04', 'human-m06']) {
    const model = base + '.glb';
    write(root, humans + model, model); source.push({file: model, sha256: sha(model)});
    for (const part of ['head', 'body']) {
      const file = base + '-' + part + '-mask.png';
      write(root, humans + file, file); files.push({file, bytes: Buffer.byteLength(file), sha256: sha(file)});
    }
  }
  for (const name of ['LICENSE.md', 'provenance.json']) write(root, humans + name);
  write(root, humans + 'customization.json', JSON.stringify({version: 1, source, files}));
  write(root, 'packages/render-three/src/workspace.css', '.world{background:url("../../../modules/turismo/assets/texture.png")}'); write(root, 'modules/logistica-industrial/functions/bandas/runtime/belt.css', '.belt{}'); write(root, 'apps/workspace/studio/studio.css', '.studio{}');
  write(root, 'packages/render-three/src/StartupStatus.js', 'window.startupReady=true;');
  for (const filename of ['basis_transcoder.js', 'basis_transcoder.wasm', 'draco_decoder.js', 'draco_wasm_wrapper.js', 'draco_decoder.wasm']) write(root, 'packages/render-three/vendor/' + filename);
  write(root, 'modules/turismo/assets/texture.png'); write(root, 'modules/logistica-industrial/assets/material.jpg'); write(root, 'modules/logistica-industrial/assets/design.blend');
  write(root, 'packages/tools/ai/assets/model.onnx'); write(root, 'packages/tools/ai/assets/native-texture-ai-worker.js'); write(root, 'packages/tools/ai/assets/onnxruntime-1.30.0/ort.wasm.min.js'); write(root, 'packages/tools/ai/assets/onnxruntime-1.30.0/ort-wasm-simd-threaded.mjs'); write(root, 'packages/tools/ai/assets/LICENSE'); write(root, 'packages/tools/editor/assets/editor.png');
  for(const file of [...tourFiles,...depthFiles])write(root,file);
  write(root,'modules/salud/projects/catalog.json','{}');
  write(root,'modules/salud/cover.jpg');
  for (const file of [...museumFiles,...egyptFiles,...healthFiles]) write(root,file);
  write(root,'projects/smarttwin/previews/original-hall.png');
  write(root,'projects/smarttwin/scenes/original-hall.json',JSON.stringify({project:{publicSceneId:'original-hall',document:{rooms:{hall:{}}}}}));
  write(root, 'projects/smarttwin/branding/icon.png'); write(root, 'projects/smarttwin/previews/vr-robot-dispatch.png');
  write(root, 'projects/smarttwin/scenes/vr-robot-dispatch.json', JSON.stringify({project: {publicSceneId: 'vr-robot-dispatch', document: {rooms: {hall: {}}}}}));
  write(root, 'projects/smarttwin/scenes/private-training.json', JSON.stringify({project: {publicSceneId: 'private-training', document: {private: true}}}));
  write(root, 'projects/smarttwin/scenes/catalog.json', JSON.stringify({scenes: [{id: 'original-hall', public: true, original: true, name: 'Sala principal'}, {id: 'vr-robot-dispatch', public: true, revision: 1, name: 'Compact demo', unexpectedSecret: 'catalog-extra'}, {id: 'private-training', public: true}], privateAdminField: 'not public'}));
  // Sensitive siblings and unapproved code must never become static files.
  for (const name of ['server/secret.js', 'apps/api/server/secret.js', 'data/studio.sqlite', 'tests/private.css', 'packages/render-three/tests/test.css', '.env', 'notes.txt', 'packages/render-three/src/Secret.js', 'packages/tools/ai/assets/unapproved-source.js', 'modules/turismo/assets/texture.png.map', 'modules/turismo/assets/data/private.json']) write(root, name, 'SENSITIVE ' + name);
  return root;
}

test('Pages uses the current compiler output and never needs a workspace or a previous publication', t => {
  const root = fixture(t);
  const build = () => packageApps({root, revision: 'current', publicOnly: true});
  assert.throws(build, {code: 'missing_input'}, 'An old viewer.js cannot stand in for the current build');
  write(root,'data/build/compiled/workspace/point-cloud-worker.js','current worker');
  for (const file of compiled['public-viewer']) write(root, 'data/build/compiled/public-viewer/' + file, 'current ' + file);
  write(root, 'data/build/webpack-stats.json', JSON.stringify({children: [{name: 'public-viewer'}], errors: []}));
  fs.unlinkSync(path.join(root, 'apps/workspace/index.html'));
  const outputs = build();
  assert.deepEqual(outputs.map(output => output.application), ['public-viewer']);
  assert.equal(outputs[0].manifest.bundleSha256, sha('current viewer.js'));
  assert.ok(!fs.existsSync(path.join(root, 'artifacts/workspace/publication.json')));
  write(root, controlStyles[0], '.voice{background:url("local.png")}');
  assert.throws(build, {code: 'public_styles'});
});

test('the public configuration and its cache key are identical on Windows and Linux', t => {
  const root = fixture(t);
  const config = 'apps/public-viewer/config.js';
  const input = fs.readFileSync(path.join(root, config), 'utf8');
  const build = newline => {
    write(root, config, ['/* Viewer */', input, ''].join(newline));
    const publication = packageApps({root, revision: 'same-source'}).find(p => p.application === 'public-viewer');
    return publication.manifest.files.filter(file => ['config.js','index.html'].includes(file.path));
  };
  const linux = build('\n');
  assert.equal(linux.length, 2);
  assert.deepEqual(build('\r\n'), linux);
});

test('editor styles keep cascade order, shared styles and relative media without shipping authoring recipes', t => {
  const root = fixture(t), entry = 'apps/workspace/index.html';
  const styles = ['one', 'two', 'shared', 'three', 'four'];
  for (const name of styles) write(root, 'apps/workspace/' + name + '.css', '.sample{color:' + name + '}');
  const link = name => '<link rel="stylesheet" href="apps/workspace/' + name + '.css">';
  fs.appendFileSync(path.join(root, entry), styles.map(link).join('\n'));
  fs.appendFileSync(path.join(root, 'apps/workspace/catalogue.html'), link('shared'));
  write(root, 'modules/logistica-industrial/assets/recipes/master.png');
  const {directory, manifest} = packageApps({root, revision: 'test'}).find(out => out.application === 'workspace');
  const html = fs.readFileSync(path.join(directory, 'index.html'), 'utf8');
  assert.ok(html.includes(link('shared')));
  assert.ok(html.includes('packages/render-three/src/workspace.css'));
  const entries = [...html.matchAll(/href="(editor(?:-\d+)?\.css)"/g)];
  assert.deepEqual(entries.map(([, name]) => fs.readFileSync(path.join(directory, name), 'utf8')), [
    '.sample{color:one}\n.sample{color:two}', '.sample{color:three}\n.sample{color:four}'
  ]);
  assert.ok(!manifest.files.some(row => /recipes\/master|apps\/workspace\/(one|two|three|four)\.css/.test(row.path)));
});

test('three artifacts contain exact allowlisted files, SHA receipts and only the two public scenarios', t => {
  const root = fixture(t), outputs = packageApps({root, revision: 'fixture-r1'}); assert.equal(outputs.length, 3);
  for (const output of outputs) {
    const manifest = JSON.parse(fs.readFileSync(path.join(output.directory, 'publication.json'), 'utf8')); assert.equal(manifest.format, FORMAT); assert.equal(manifest.version, 1); assert.equal(manifest.revision, 'fixture-r1');
    assert.deepEqual(walk(output.directory), manifest.files.map(file => file.path).concat('publication.json').sort());
    for (const file of manifest.files) { assert.equal(file.sha256, sha(fs.readFileSync(path.join(output.directory, file.path)))); assert.doesNotMatch(file.path, /(?:^|\/)(?:server|data|tests)(?:\/|$)|\.map$|\.sqlite$|\.env$/); }
    assert.equal(manifest.bundleSha256, manifest.files.find(file => file.path === compiled[output.application][0]).sha256);
  }
  const publicBuild = outputs.find(output => output.application === 'public-viewer'); assert.deepEqual(publicBuild.manifest.scenes, ['original-hall','vr-robot-dispatch']);
  const contents = name => fs.readFileSync(path.join(publicBuild.directory, name), 'utf8');
  const versioned = name => name + '?v=' + sha(contents(name)).slice(0,16);
  for (const file of ['viewer.js','config.js','viewer.css','welcome.css','controls.css']) {
    assert.ok(contents('index.html').includes('"' + versioned(file) + '"'), file);
  }
  assert.ok(contents('config.js').includes(versioned('projects/smarttwin/scenes/vr-robot-dispatch.json')));
  assert.deepEqual(publicBuild.manifest.files.map(file => file.path), ['covers/salud.jpg',...healthFiles,...egyptFiles,...museumFiles,...exhibits.map(slug=>'covers/museo-'+slug+'.webp'),...decoders,...depthFiles,'point-cloud-worker.js',...tourFiles,'museum-scene.js','camera-scanner.js','scan-twin.js','scan-renderer.js','scan-motion.js','scan-depth.js','local-video.js','demo-shared.js','projects/smarttwin/previews/original-hall.png','projects/smarttwin/scenes/original-hall.json','config.js', 'cover.jpg', 'covers/artes.jpg','covers/agropecuaria.jpg','covers/alimentos.jpg','covers/educacion.jpg','covers/turismo.jpg', 'demo-scene.js', 'industrial-area-light-data.js', 'index.html', 'projects/smarttwin/previews/vr-robot-dispatch.png', 'projects/smarttwin/scenes/catalog.json', 'projects/smarttwin/scenes/vr-robot-dispatch.json', 'viewer.css', 'welcome.css', 'viewer.js','controls.css','packages/voice-assistant/assets/jarvis-guide-v1.png',...materialFiles,...demoPhotos,...['welcome','pickup','route','deposit','completed','safety'].map(id=>'packages/voice-assistant/assets/'+id+'.wav')].sort());
  assert.equal(contents('controls.css').toString(), controlStyles.map(name => fs.readFileSync(path.join(root, name), 'utf8')).join('\n'));
  assert.ok(!controlStyles.some(name => contents('index.html').includes(name)));
  const catalog = JSON.parse(fs.readFileSync(path.join(publicBuild.directory, 'projects/smarttwin/scenes/catalog.json'))); assert.deepEqual(catalog.scenes.map(scene=>scene.id), ['original-hall','vr-robot-dispatch']); assert.equal(catalog.scenes[1].unexpectedSecret, undefined); assert.equal(catalog.privateAdminField, undefined); assert.equal(catalog.maxActive, 2);
  const empty = outputs.find(output => output.application === 'core-empty'); assert.deepEqual(empty.manifest.files.map(file => file.path), ['core-empty.js', 'core.css', 'index.html']); assert.deepEqual(empty.manifest.scenes, []);
  const workspace = outputs.find(output => output.application === 'workspace'); assert.deepEqual(workspace.manifest.scenes, ['original-hall','private-training', 'vr-robot-dispatch']); const names = workspace.manifest.files.map(file => file.path);
  assert.ok(names.includes('packages/tools/ai/assets/native-texture-ai-worker.js')); assert.ok(names.includes('modules/logistica-industrial/assets/design.blend')); assert.ok(names.includes('packages/render-three/src/StartupStatus.js')); assert.equal(names.includes('packages/tools/ai/assets/unapproved-source.js'), false); assert.equal(names.includes('packages/render-three/src/Secret.js'), false);
  assert.equal(names.includes('apps/public-viewer/viewer.css'), false, 'Workspace must not collect another application and its relative media.');
  assert.equal(names.includes('apps/public-viewer/welcome.css'), false, 'The public welcome stylesheet belongs only to the public application.');
});

test('shared media preserve the published URLs and must resolve to declared, verified sources', t => {
  const root = fixture(t), dir = 'modules/logistica-industrial/practices/assets/';
  const file = 'nexus-illustrated-2026/image1.png', alias = 'nexus-practices-2026/image2.png';
  const png = Buffer.from([137,80,78,71,13,10,26,10,9]);
  const row = {path:file,bytes:png.length,sha256:sha(png)};
  const receipt = {format:'smarttwin.nexus-source-assets',version:1,moduleId:'sector.logistics-industrial',
    sources:['nexus-illustrated-2026','nexus-practices-2026'].map(namespace => ({namespace,sha256:sha(namespace)})),
    files:[row,{...row,path:alias,sharedSource:file}]};
  write(root, dir + file, png);
  write(root, dir + 'manifest.json', JSON.stringify(receipt));
  const branding = 'projects/smarttwin/branding/';
  write(root, branding + 'apple-touch-icon-144x144.png', png);
  const html = fs.readFileSync(path.join(root,'apps/workspace/index.html'),'utf8');
  write(root, 'apps/workspace/index.html', html + '<meta name="msapplication-TileImage" content="' + branding + 'mstile-144x144.png">');
  const source = 'modules/logistica-industrial/functions/robots/assets/reference-pilot/';
  for (const name of ['LICENSE','NOTICE.md','provenance.json']) write(root, source + name);
  const build = () => packageApps({root, revision:'shared-media'});
  const results = build();
  for (const {application, directory} of results) {
    if (application === 'core-empty') continue;
    assert.equal(fs.readFileSync(path.join(directory,'modules/logistica-industrial/assets/robot-pilot/LICENSE.txt'),'utf8'), source + 'LICENSE');
    if (application === 'workspace') {
      for (const name of [dir + file,dir + alias,branding + 'mstile-144x144.png']) assert.deepEqual(fs.readFileSync(path.join(directory,name)), png);
    } else assert.equal(fs.existsSync(path.join(directory,dir + alias)), false);
  }
  for (const sharedSource of ['../private.png',alias,'nexus-illustrated-2026/image100.png']) {
    receipt.files[1].sharedSource = sharedSource;
    write(root, dir + 'manifest.json', JSON.stringify(receipt));
    assert.throws(build, {code:'practice_assets'});
  }
  receipt.files[1].sharedSource = file;
  receipt.files[1].sha256 = '0'.repeat(64);
  write(root, dir + 'manifest.json', JSON.stringify(receipt));
  assert.throws(build, {code:'practice_assets'});
});

test('publication manifests are accepted by the actual API artifact reader without opening a server', t => {
  const root = fixture(t), outputs = packageApps({root, revision: 'fixture-api'});
  const {artifact} = require('../../apps/api/index.cjs');
  for (const output of outputs) { const build = artifact(output.directory, output.application === 'public-viewer'); assert.equal(build.files.has('index.html'), true); assert.equal(build.manifest.bundleSha256, output.manifest.bundleSha256); }
});

test('public study images are explicitly declared and cannot open arbitrary local files',t=>{
  const root=fixture(t),manifest='modules/logistica-industrial/functions/presentacion/content/equipment-references.json',image='modules/logistica-industrial/assets/study/robot-example.jpg';
  write(root,image,'approved reference image');write(root,manifest,JSON.stringify({version:1,items:[{id:'example',localPath:image}]}));
  const result=packageApps({root,revision:'study-images'}).find(row=>row.application==='public-viewer');
  assert(result.manifest.files.some(file=>file.path===image));assert(!result.manifest.files.some(file=>file.path===manifest));
  const before=fs.readFileSync(path.join(root,'artifacts/public-viewer/publication.json'));
  write(root,manifest,JSON.stringify({version:1,items:[{localPath:'modules/logistica-industrial/assets/study/../../data/studio.sqlite'}]}));
  assert.throws(()=>packageApps({root,revision:'invalid-study'}),{code:'invalid_study_references'});
  assert.deepEqual(fs.readFileSync(path.join(root,'artifacts/public-viewer/publication.json')),before);
});

test('repackaging is deterministic and removes only owned generated maps, never source/sibling files', t => {
  const root = fixture(t); const first = packageApps({root, revision: 'fixture-stable'}), second = packageApps({root, revision: 'fixture-stable'});
  assert.deepEqual(first.map(value => value.manifest), second.map(value => value.manifest)); assert.deepEqual(fs.readdirSync(path.join(root, 'artifacts')).sort(), ['core-empty', 'public-viewer', 'workspace']); assert.match(fs.readFileSync(path.join(root, 'data/studio.sqlite'), 'utf8'), /^SENSITIVE/); assert.match(fs.readFileSync(path.join(root, 'apps/api/server/secret.js'), 'utf8'), /^SENSITIVE/); assert.equal(fs.existsSync(path.join(root, 'artifacts/workspace/bundle.js.map')), false);
});

test('missing required StartupStatus or referenced HTML/CSS resources fails before modifying any output', t => {
  const root = fixture(t), original = fs.readFileSync(path.join(root, 'artifacts/workspace/bundle.js'));
  fs.unlinkSync(path.join(root, 'packages/render-three/src/StartupStatus.js')); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'missing_input'}); assert.deepEqual(fs.readFileSync(path.join(root, 'artifacts/workspace/bundle.js')), original);
  write(root, 'packages/render-three/src/StartupStatus.js'); fs.unlinkSync(path.join(root, 'packages/render-three/src/workspace.css')); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'missing_startup'}); assert.equal(fs.existsSync(path.join(root, 'artifacts/public-viewer/publication.json')), false);
  write(root, 'packages/render-three/src/workspace.css', '.missing{background:url("missing.png")}'); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'missing_startup'});
});

test('wrong root URLs and external startup scripts cannot silently produce a broken/private artifact', t => {
  const root = fixture(t); write(root, 'apps/workspace/index.html', '<base href="/workspace/"><script src="/bundle.js"></script>'); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'startup_mount'});
  write(root, 'apps/workspace/index.html', '<base href="/workspace/"><meta name="msapplication-TileImage" content="./res/mstile.png">');
  assert.throws(() => packageApps({root, revision:'fixture'}), {code:'missing_startup'});
  write(root, 'apps/workspace/index.html', '<base href="./"><script src="bundle.js"></script>'); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'startup_mount'});
  write(root, 'apps/workspace/index.html', '<script src="https://tracking.invalid/collect.js"></script>'); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'external_startup'});
});

test('the catalogue is verified separately and cannot accidentally preload the renderer or escape private publication',t=>{
 const root=fixture(t);const result=packageApps({root,revision:'catalogue-page'}),workspace=result.find(row=>row.application==='workspace'),publicBuild=result.find(row=>row.application==='public-viewer');
 assert(workspace.manifest.files.some(row=>row.path==='catalogue.html'));assert(workspace.manifest.files.some(row=>row.path==='scenario-library.js'));assert(!publicBuild.manifest.files.some(row=>/catalogue|scenario-library/.test(row.path)));
 write(root,'apps/workspace/catalogue.html','<base href="/workspace/"><script src="scenario-library.js"></script><script src="bundle.js"></script>');assert.throws(()=>packageApps({root,revision:'renderer-preload'}),{code:'catalogue_renderer'});
 write(root,'apps/workspace/catalogue.html','<base href="/workspace/"><script src="https://external.invalid/catalogue.js"></script>');assert.throws(()=>packageApps({root,revision:'external-catalogue'}),{code:'external_startup'});
});

test('a symlink or junction in a declared input cannot publish files from another tree', t => {
  const root = fixture(t), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'smarttwin-packaging-outside-')), link = path.join(root, 'modules/turismo/assets/escaped');
  fs.writeFileSync(path.join(outside, 'secret.json'), 'PRIVATE OUTSIDE'); fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  try { assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'symlink_input'}); assert.equal(fs.readFileSync(path.join(outside, 'secret.json'), 'utf8'), 'PRIVATE OUTSIDE'); }
  finally { fs.unlinkSync(link); const resolved = fs.realpathSync(outside); assert.equal(path.dirname(resolved), fs.realpathSync(os.tmpdir())); assert.ok(path.basename(resolved).startsWith('smarttwin-packaging-outside-')); fs.rmSync(resolved, {recursive: true}); }
});

test('unknown user files in an output directory are preserved and block replacement', t => {
  const root = fixture(t); write(root, 'artifacts/workspace/user-notes.txt', 'USER CONTENT'); assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'unsafe_output'}); assert.equal(fs.readFileSync(path.join(root, 'artifacts/workspace/user-notes.txt'), 'utf8'), 'USER CONTENT'); assert.equal(fs.existsSync(path.join(root, 'artifacts/public-viewer/publication.json')), false);
});

test('a symlinked output is rejected without deleting or changing its destination', t => {
  const root = fixture(t), output = path.join(root, 'artifacts/public-viewer'), original = path.join(root, 'compiled-public'); fs.renameSync(output, original); fs.symlinkSync(original, output, process.platform === 'win32' ? 'junction' : 'dir');
  try { assert.throws(() => packageApps({root, revision: 'fixture'}), {code: 'symlink_input'}); assert.equal(fs.existsSync(path.join(original, 'viewer.js')), true); }
  finally { fs.unlinkSync(output); }
});

test('workspace chunks require exact successful compiler attestation and retain origin/SHA in publication', t => {
  const root = fixture(t), chunk = '1.bundle.js'; write(root, 'artifacts/workspace/' + chunk, 'compiled selected storage chunk');
  // Without stats, even a plausible chunk filename remains an unknown user file.
  assert.throws(() => packageApps({root, revision: 'fixture-chunks'}), {code: 'unsafe_output'});
  const stats = {errors: [], children: [{name: 'public-viewer', hash: '00000000000000000000', errors: [], assets: [{name: 'public-extra.js', size: 12}]}, {name: 'workspace', hash: '1234567890abcdef1234', errors: [], assets: ['bundle.js', chunk].map(name => ({name, size: fs.statSync(path.join(root, 'artifacts/workspace', name)).size}))}]};
  const statsBytes = JSON.stringify(stats); write(root, 'data/build/webpack-stats.json', statsBytes);
  const outputs = packageApps({root, revision: 'fixture-chunks'}), workspace = outputs.find(value => value.application === 'workspace'), entry = workspace.manifest.files.find(value => value.path === chunk);
  assert.equal(entry.sha256, sha(fs.readFileSync(path.join(workspace.directory, chunk)))); assert.equal(workspace.manifest.compilation.compiler, 'workspace'); assert.equal(workspace.manifest.compilation.statsSha256, sha(statsBytes)); assert.equal(workspace.manifest.compilation.hash, stats.children[1].hash); assert.equal(outputs[0].manifest.files.some(value => value.path === chunk || value.path === 'public-extra.js'), false);
  const {artifact} = require('../../apps/api/index.cjs'); assert.equal(artifact(workspace.directory, false).files.get(chunk), entry.sha256);
  write(root, 'artifacts/workspace/2.bundle.js', 'next successful lazy chunk'); stats.children[1].assets.push({name: '2.bundle.js', size: fs.statSync(path.join(root, 'artifacts/workspace/2.bundle.js')).size}); write(root, 'data/build/webpack-stats.json', JSON.stringify(stats));
  const rebuilt = packageApps({root, revision: 'fixture-next'}).find(value => value.application === 'workspace'); assert.ok(rebuilt.manifest.files.some(value => value.path === '2.bundle.js'));
  // No wildcard escape, cross-compiler inheritance or stale-size attestation.
  const before = fs.readFileSync(path.join(workspace.directory, 'publication.json'));
  stats.children[1].assets[1].size++; write(root, 'data/build/webpack-stats.json', JSON.stringify(stats)); assert.throws(() => packageApps({root, revision: 'fixture-chunks'}), {code: 'compiled_size_mismatch'});
  stats.children[1].assets[1].name = '../secret.js'; write(root, 'data/build/webpack-stats.json', JSON.stringify(stats)); assert.throws(() => packageApps({root, revision: 'fixture-chunks'}), {code: 'invalid_compiled_asset'}); assert.deepEqual(fs.readFileSync(path.join(workspace.directory, 'publication.json')), before);
});
