import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parse} from 'acorn';
import {REPOSITORY, discoverLocalModules, resolveProjectComposition} from '../modules/discover.mjs';
import {validate as validateScenes} from '../assets/validate-public-scenes.js';
import {validate as validatePreviews} from '../assets/validate-scene-thumbnails.js';
import {packShaders} from '../assets/pack-shaders.cjs';
import configurations from '../build/webpack.config.cjs';

const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const relative = (root, filename) => path.relative(root, filename).split(path.sep).join('/');
const engine = /^packages\/(?:core|module-sdk|contracts|project-format)\//;
const sceneBuilder = 'tooling/assets/generate-public-scenes.js';
const scenarioTool = name => name === sceneBuilder || name.startsWith('tooling/scenarios/');
const code = name => /\.[cm]?js$/.test(name) && (scenarioTool(name) ||
  (/^(?:apps|packages|modules|projects)\//.test(name) && !/(?:^|\/)(?:assets|vendor|tests)\/|\.test\.[cm]?js$/.test(name)));

// Never crawl user data, previous build directories or third-party installs.
function inventory(root, directories, {publication = false} = {}) {
  const files = new Map();
  function walk(dir) {
    if (fs.lstatSync(path.join(root, dir)).isSymbolicLink()) throw Error('Enlace de directorio: ' + dir);
    for (const entry of fs.readdirSync(path.join(root, dir), {withFileTypes: true})) {
      if (!publication && (entry.name.startsWith('.') || ['node_modules', '__pycache__'].includes(entry.name))) continue;
      const name = dir + '/' + entry.name;
      if (entry.isSymbolicLink()) throw Error('Enlace en el árbol de fuentes: ' + name);
      if (entry.isDirectory()) walk(name);
      else if (entry.isFile()) files.set(name, fs.statSync(path.join(root, name)).size);
    }
  }
  directories.forEach(walk);
  return files;
}

export function duplicateFiles(root, files) {
  const groups = [];
  for (const sameSize of Map.groupBy(files.keys(), name => files.get(name)).values()) {
    if (sameSize.length < 2) continue;
    for (const [sha256, paths] of Map.groupBy(sameSize, name => sha(path.join(root, name)))) {
      if (paths.length > 1) groups.push({paths: paths.sort(), sha256, bytes: files.get(paths[0]), extraBytes: (paths.length - 1) * files.get(paths[0])});
    }
  }
  return groups.sort((a, b) => b.extraBytes - a.extraBytes);
}

// Parse syntax without running sector code. Computed URLs and module names
// cannot prove reachability and must be reviewed separately.
function imports(source, name) {
  const requests = [];
  let tree;
  try { tree = parse(source, {ecmaVersion: 'latest', sourceType: name.endsWith('.cjs') ? 'script' : 'module', allowHashBang: true}); }
  catch (error) { throw Error(name + ' · ' + error.message); }
  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {node.forEach(visit); return;}
    if (typeof node.type !== 'string') return;
    // Webpack follows new Worker(new URL('./worker.mjs', import.meta.url)).
    // Only literal paths relative to this module are a source dependency.
    if (node.type === 'NewExpression' && node.callee.name === 'Worker') {
      const url = node.arguments[0], base = url?.arguments?.[1];
      if (url?.type === 'NewExpression' && url.callee.name === 'URL' &&
          base?.object?.type === 'MetaProperty' && base.object.meta.name === 'import' && base.property?.name === 'url') {
        const file = url.arguments[0]?.value;
        if (typeof file === 'string' && file.startsWith('.')) requests.push(file);
      }
    }
    const specifier = node.type === 'CallExpression' && node.callee.name === 'require' ? node.arguments[0] : node.source;
    if (typeof specifier?.value === 'string' && specifier.value.startsWith('.')) requests.push(specifier.value);
    for (const key in node) visit(node[key]);
  }
  visit(tree);
  return requests;
}

export function inspectGraph(root, files, entries, functions = []) {
  const edges = new Map(), issues = [];
  const owners = new Map();
  for (const feature of functions) {
    for (const file of feature.metadata.files) owners.set(feature.packageDirectory + '/' + file, feature.id);
  }
  for (const name of files.keys()) {
    if (!code(name)) continue;
    const dependencies = [];
    edges.set(name, dependencies);
    for (const request of imports(fs.readFileSync(path.join(root, name), 'utf8'), name)) {
      const base = path.posix.join(path.posix.dirname(name), request);
      // The build generates this catalog from the same discovery used below.
      if (base === 'data/build/workspace-catalog.mjs' && name === 'apps/workspace/src/index.js') continue;
      const target = ['', '.mjs', '.js', '.json', '/index.js'].map(ext => base + ext).find(file => files.has(file));
      if (!target) {issues.push(`${name} → ${request} no existe con esa capitalización`); continue;}
      if (engine.test(name) && !engine.test(target)) issues.push(`Dependencia externa del núcleo: ${name} → ${target}`);
      if (scenarioTool(name) && target.startsWith('tests/')) issues.push(`El compilador depende de pruebas: ${name} → ${target}`);
      if (owners.has(name) && target.startsWith('modules/') && owners.get(name) !== owners.get(target)) {
        issues.push(`Import fuera de los archivos de ${owners.get(name)}: ${name} → ${target}`);
      }
      dependencies.push(target);
    }
  }
  const reached = new Set();
  function visit(name) {
    if (reached.has(name) || !edges.has(name)) return;
    reached.add(name);
    edges.get(name).forEach(visit);
  }
  for (const entry of new Set(entries)) {
    if (!edges.has(entry)) issues.push('Entrada de código ausente: ' + entry);
    else visit(entry);
  }
  const candidates = [...edges.keys()].filter(name => !reached.has(name)).sort();
  return {sources: edges.size, reached: reached.size, candidates, issues};
}

function entryPoints(root, modules) {
  const entries = [
    'apps/api/index.cjs', 'apps/api/admin.cjs', 'apps/core-empty/index.mjs', 'apps/sector-demo/index.mjs',
    // The API resolves these optional adapters relative to its installation.
    'apps/api/server/studio-administration.js', 'modules/logistica-industrial/practices/server/PracticeProgressService.cjs',
    'apps/project-viewer/boot.js', 'apps/public-viewer/config.js', 'packages/render-three/src/StartupStatus.js',
    // The editor loads its optional design tool outside Webpack.
    'packages/tools/anatomy/adapter.mjs', 'packages/tools/anatomy/app/main.mjs',
    // Public compatibility API, offline catalog generators and scene fixtures.
    'modules/catalog.js', 'modules/logistica-industrial/functions/equipamiento/schema/regenerateCatalogue.cjs',
    'modules/logistica-industrial/practices/data/equipment-index.cjs', sceneBuilder
  ];
  for (const config of configurations) {
    for (const file of typeof config.entry === 'string' ? [config.entry] : Object.values(config.entry)) {
      entries.push(relative(root, path.resolve(config.context, file)));
    }
  }
  for (const module of modules) {
    const adapter = `modules/${module.metadata.folder}/module.js`;
    if (fs.existsSync(path.join(root, adapter))) entries.push(adapter);
    for (const feature of module.functions) {
      entries.push(feature.entry);
      if (feature.origin) entries.push(feature.packageDirectory + '/module.js');
    }
  }
  return entries;
}

function publications(root) {
  return ['public-viewer', 'workspace', 'core-empty'].map(app => {
    const folder = 'artifacts/' + app, files = inventory(root, [folder], {publication:true});
    const manifest = JSON.parse(fs.readFileSync(path.join(root, folder, 'publication.json')));
    files.delete(folder + '/publication.json');
    let bytes = 0;
    for (const entry of manifest.files) {
      const name = folder + '/' + entry.path;
      if (!files.has(name) || sha(path.join(root, name)) !== entry.sha256) throw Error('Archivo ausente, repetido o modificado: ' + name);
      bytes += files.get(name);
      files.delete(name);
    }
    if (files.size) throw Error('Archivos fuera de publicación: ' + [...files.keys()].join(', '));
    return {app, files: manifest.files.length, bytes};
  });
}

export function auditArchitecture() {
  const root = fs.realpathSync(REPOSITORY);
  const files = inventory(root, ['apps', 'packages', 'modules', 'projects', 'tooling', 'tests', 'docs', 'skills']);
  const {modules, catalog} = discoverLocalModules({root});
  const functions = modules.flatMap(module => module.functions);
  const graph = inspectGraph(root, files, entryPoints(root, modules), functions);
  const issues = graph.issues;
  const layout = JSON.parse(fs.readFileSync(path.join(root, 'tooling/layout-map.json')));
  for (const [legacy, target] of Object.entries(layout.files)) {
    if (!fs.existsSync(path.join(root, target))) issues.push(`Ruta histórica rota: ${legacy} → ${target}`);
  }
  for (const module of modules) catalog.plan(module.id);
  for (const sector of fs.readdirSync(path.join(root, 'modules'), {withFileTypes: true})) {
    if (sector.isDirectory() && !sector.name.startsWith('.') && !modules.some(module => module.metadata.folder === sector.name)) {
      issues.push(`Sector sin manifest.json: modules/${sector.name}`);
    }
  }
  for (const name of files.keys()) {
    if (/^modules\/[^/]+\/functions\/[^/]+\/function-manifest\.json$/.test(name) &&
        !functions.some(feature => feature.packageDirectory + '/function-manifest.json' === name)) {
      issues.push('Función sin sector descubierto: ' + name);
    }
  }
  const projects = [...files.keys()].filter(name => /^(?:modules\/[^/]+\/)?projects\/[^/]+\/(?:project\.json|project\.stproject)$/.test(name)).sort().map(projectPath => {
    try {
      const resolved = resolveProjectComposition({root, projectPath});
      return {projectPath, world: resolved.project.worldId, functions: resolved.functions.map(entry => entry.id)};
    } catch (error) {
      if (projectPath.endsWith('.stproject') && error.code === 'project_editor_required') return {projectPath, requiresWorkspace: true};
      throw error;
    }
  });
  const shaders = packShaders(root, {check:true});
  const scenes = validateScenes(root), previews = validatePreviews(root);
  const metadata = JSON.parse(fs.readFileSync(path.join(root, 'projects/smarttwin/previews/manifest.json')));
  const historical = metadata.scenes.filter(row => row.sceneSha256 !== scenes.projectionSha256[row.id]).map(row => row.id);
  const duplicates = duplicateFiles(root, files);
  const extraBytes = duplicates.reduce((total, group) => total + group.extraBytes, 0);
  return {files: files.size, modules: modules.length, functions: functions.length, projects, graph, duplicates,
    extraBytes, shaders, scenes: scenes.scenes, previews: previews.scenes, historical, publications: publications(root)};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const result = auditArchitecture();
    if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
    else {
      const {files, modules, functions, projects, graph, duplicates, scenes, historical} = result;
      console.log(`${files} archivos de origen · ${modules} sectores · ${functions} funciones · ${projects.length} proyectos · ${scenes} escenas`);
      console.log(`${graph.reached}/${graph.sources} fuentes JS alcanzables · ${graph.issues.length} incidencias · ${graph.candidates.length} posibles huérfanos`);
      for (const issue of graph.issues) console.error(issue);
      for (const name of graph.candidates) console.warn('Revisar entrada dinámica o independiente: ' + name);
      console.log(`${duplicates.length} grupos idénticos por SHA-256 (${result.extraBytes} bytes adicionales) · ${historical.length} miniaturas de revisiones anteriores. Detalle con --json.`);
      for (const {app, files, bytes} of result.publications) console.log(`${app} · ${files} archivos verificados · ${bytes} bytes en disco`);
    }
    if (result.graph.issues.length) process.exitCode = 1;
  } catch (error) {console.error(error.message); process.exitCode = 1;}
}
