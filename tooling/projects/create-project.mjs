import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {REPOSITORY, checkedPath, discoverLocalModules, readLocalProject, resolveProjectComposition} from '../modules/discover.mjs';

export function createFrameworkProject({root = REPOSITORY, slug, title = slug, functions = [], all = false} = {}) {
  if (typeof slug !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(slug) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(slug)) {
    throw new Error('El identificador debe comenzar con una letra y tener hasta 40 letras minúsculas, números o guiones.');
  }
  if (typeof title !== 'string' || !title.trim() || title.length > 120 || /[\u0000-\u001f\u007f]/u.test(title)) {
    throw new Error('Escribe un título de entre 1 y 120 caracteres.');
  }
  if (all && functions.length) throw new Error('Elige --all o indica las funciones con --function.');

  root = fs.realpathSync(path.resolve(root));
  const {project: base} = readLocalProject({root, projectPath: 'projects/framework-base/project.json'});
  const {modules} = discoverLocalModules({root});
  const requested = new Set(functions);
  const selections = [];
  for (const module of modules) {
    const ids = module.functions.map(entry => entry.id).filter(id => all || requested.has(id));
    for (const id of ids) requested.delete(id);
    if (ids.length) selections.push({id: module.id, version: module.version, functions: ids});
  }
  if (requested.size) throw new Error('Función desconocida: ' + [...requested].join(', ') + '. Consulta --list.');

  const {project} = resolveProjectComposition({root, project: {
    ...base, id: 'project.' + slug, worldId: 'world.' + slug, title: title.trim(), modules: selections
  }});
  const directory = path.join(checkedPath(root, 'projects'), slug);
  const file = path.join(directory, 'project.json');
  const contents = JSON.stringify(project, null, 2) + '\n';
  try { fs.mkdirSync(directory); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Ya existe un proyecto con ese identificador: ' + slug);
    throw error;
  }

  let descriptor;
  try {
    descriptor = fs.openSync(file, 'wx');
    try { fs.writeFileSync(descriptor, contents); }
    finally { fs.closeSync(descriptor); }
  } catch (error) {
    if (descriptor !== undefined) fs.unlinkSync(file);
    try { fs.rmdirSync(directory); } catch (_) { /* Preserve files created by another process. */ }
    throw error;
  }
  return {file, project};
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    const {values} = parseArgs({options: {
      project: {type: 'string'}, title: {type: 'string'}, function: {type: 'string', multiple: true},
      all: {type: 'boolean'}, list: {type: 'boolean'}
    }});
    if (values.list) {
      for (const module of discoverLocalModules().modules) {
        console.log(module.id + ' · ' + module.functions.map(entry => entry.id).join(', '));
      }
    } else {
      const {file} = createFrameworkProject({slug: values.project, title: values.title, functions: values.function, all: values.all});
      const relative = path.relative(REPOSITORY, file).split(path.sep).join('/');
      console.log('Proyecto creado en ' + relative + '\nPara compilarlo ejecuta npm run project:build -- --project ' + relative);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
