// Build a new, isolated installation. Never modify the source installation,
// the canonical public receipt or an account's project data.
import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {REPOSITORY,checkedPath,discoverLocalModules,resolveProjectComposition} from './discover.mjs';
import {exportModulePack} from './module-pack.mjs';
import registry from '../../apps/api/server/installation-modules.cjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const json=value=>JSON.stringify(value,null,2)+'\n';
function write(root,name,data) {
  if(!name || /[:\\]/.test(name) || name.split('/').some(x=>!x||x==='..'||x==='.'))throw Error('Ruta inválida.');
  const target=path.join(root,name);
  fs.mkdirSync(path.dirname(target),{recursive:true});
  fs.writeFileSync(target,data,{flag:'wx'});
}

export function planDistribution(root,ids) {
  const rows=registry.installed(root), selected=rows.filter(row=>ids.includes(row.id)||ids.includes(row.folder)||ids.includes(row.lobby));
  if(!ids.length || selected.length!==ids.length || selected.some(row=>row.missing.length))throw Error('Selecciona módulos distintos, instalados y con sus dependencias.');
  const {modules}=discoverLocalModules({root});
  const owners=new Map(modules.flatMap(row=>row.functions.map(fn=>[fn.id,{fn,owner:row.id}])));
  const needed=new Map();
  function include(id){
    const {fn,owner}=owners.get(id) || {};
    if(!fn)throw Error('Falta la función '+id);
    if(!needed.has(owner))needed.set(owner,new Set());
    if(needed.get(owner).has(id))return;
    needed.get(owner).add(id);
    for(const dependency of fn.requires)include(dependency.id);
  }
  for(const row of selected){
    const module=modules.find(m=>m.id===row.id);
    if(!module.functions.length)throw Error('El módulo no declara funciones portátiles.');
    for(const entry of [...module.functions,...module.imports])include(entry.id);
  }
  return {selected,needed,dependencyOnly:[...needed.keys()].filter(id=>!selected.some(row=>row.id===id))};
}

// Whitelist only files already attested in the public build. The old hall
// runtime still owns its own shared geometry, materials and panorama loader.
export function publicFile(name,selected) {
  const has=id=>selected.some(row=>row.id===id);
  if(name.startsWith('modules/turismo/projects/egipto/'))return has('sector.tourism');
  if(name==='cover.jpg')return has('sector.logistics-industrial');
  const scene=/^projects\/smarttwin\/(?:scenes|previews)\/([a-z0-9-]+)\.(?:json|png)$/.exec(name);
  if(scene && !['original-hall','catalog'].includes(scene[1]))return selected.some(row=>row.scenes.includes(scene[1]));
  if(/^covers\/museo-[a-z]+\.webp$/.test(name))return has('sector.tourism');
  if(name==='covers/industria.webp')return has('sector.logistics-industrial');
  if(name==='covers/artes.png'||name==='covers/artes-paisaje.png')return has('sector.arts');
  if(name.startsWith('covers/'))return selected.some(row=>name==='covers/'+row.lobby+'.jpg'||name==='covers/lobby-'+row.lobby+'.webp');
  if(!has('sector.logistics-industrial') &&
    /^(?:demo-scene\.js|industrial-area-light-data\.js|modules\/logistica-industrial\/assets\/(?:study|wms|robot-pilot)\/|projects\/smarttwin\/(?:scenes|previews)\/vr-robot-dispatch\.)/.test(name))return false;
  if(!has('sector.tourism') &&
    /^(?:packages\/tools\/ai\/|modules\/turismo\/assets\/clouds\/|camera-scanner\.js|scan-(?:depth|twin)\.js|point-cloud-worker\.js|projects\/smarttwin\/previews\/original-panorama1\.)/.test(name))return false;
  return true;
}

// Studio is served only after login. Keep the common renderer and its tools,
// omit the standalone practice catalogue, scanners and unselected scenes.
function packageWorkspace(root,dir,selected) {
  const baseline=JSON.parse(fs.readFileSync(checkedPath(root,'artifacts/workspace/publication.json'),'utf8'));
  if(baseline.application!=='workspace')throw Error('Compila Studio antes de crear la instalación.');
  const scenes=baseline.scenes.filter(id=>id==='original-hall'||selected.some(row=>row.scenes.includes(id)));
  const industry=selected.some(row=>row.id==='sector.logistics-industrial');
  const files=[];
  let bytes=0,skipped=0;
  for(const file of baseline.files){
    const name=file.path;
    const input=fs.readFileSync(checkedPath(root,'artifacts/workspace/'+name));
    if(hash(input)!==file.sha256)throw Error('Archivo alterado en Studio '+name);
    const scene=/^projects\/smarttwin\/(?:scenes|previews)\/([a-z0-9-]+)\.(?:json|png)$/.exec(name);
    const practice=/^(?:modules\/logistica-industrial\/(?:practices|documentation|assets\/blender)\/|catalogue\.html|(?:logistics-|nexus-|practice-configuration-|configurable-practice-|receiving-video-)[^/]*\.js$)/.test(name);
    if(!publicFile(name,selected) || (!industry && practice) || (scene && scene[1]!=='catalog'&&!scenes.includes(scene[1]))){
      skipped+=input.length;
      continue;
    }
    let output=input;
    if(name==='projects/smarttwin/scenes/catalog.json'){
      const catalog=JSON.parse(input);
      catalog.scenes=catalog.scenes.filter(item=>scenes.includes(item.id));
      output=Buffer.from(json(catalog));
    }
    write(dir,name,output);
    files.push({path:name,sha256:hash(output)});
    bytes+=output.length;
  }
  write(dir,'publication.json',json({...baseline,files,scenes}));
  return {bytes,skipped};
}

export function distribute(ids,root=REPOSITORY,{studio=false}={}) {
  const {selected,needed,dependencyOnly}=planDistribution(root,ids);
  const baseline=JSON.parse(fs.readFileSync(checkedPath(root,'artifacts/public-viewer/publication.json'),'utf8'));
  if(baseline.application!=='public-viewer')throw Error('Compila primero el visor público.');
  const dir=path.join(checkedPath(root,'artifacts'),'installation-'+randomUUID());
  fs.mkdirSync(dir);
  const server=path.join(dir,'registry'), site=path.join(dir,'public');
  write(server,'installation.json',json({dependencyOnly}));
  write(server,'modules/package.json',json({type:'module'}));
  for(const name of ['module-sdk','contracts','core']){
    fs.cpSync(checkedPath(root,'packages/'+name),path.join(server,'packages',name),{recursive:true,filter:file=>{
      if(fs.lstatSync(file).isSymbolicLink())throw Error('No se permiten enlaces en el núcleo.');
      return fs.statSync(file).isDirectory() || /\.(?:[cm]?js|json)$/.test(file);
    }});
  }
  const templates=[];
  for(const [moduleId,functions] of needed){
    const pack=exportModulePack({root,moduleId,functions:[...functions]});
    const prefix='modules/'+pack.module.metadata.folder+'/';
    for(const file of pack.files)write(server,prefix+file.path,Buffer.from(file.base64,'base64'));
    if(dependencyOnly.includes(moduleId))continue;
    const catalog=checkedPath(root,prefix+'projects/catalog.json',{missing:true});
    if(!catalog)continue;
    write(server,prefix+'projects/catalog.json',fs.readFileSync(catalog));
    const {template,scenes,examples=[]}=JSON.parse(fs.readFileSync(catalog,'utf8'));
    if(template){
      const file=prefix+'projects/'+template;
      write(server,file,fs.readFileSync(checkedPath(root,file)));
      templates.push(file);
    }
    for(const id of scenes)write(server,prefix+'projects/scenes/'+id+'.json',fs.readFileSync(checkedPath(root,'projects/smarttwin/scenes/'+id+'.json')));
    for(const id of examples){
      const file=prefix+'projects/examples/'+id+'.json';
      write(server,file,fs.readFileSync(checkedPath(root,file)));
    }
  }
  discoverLocalModules({root:server});
  for(const projectPath of templates)resolveProjectComposition({root:server,projectPath});
  const modules=registry.installed(server);
  if(modules.length!==selected.length||modules.some(row=>row.missing.length))throw Error('Registro incompleto.');
  let bytes=0,skipped=0,html,config;
  const files=[];
  const publish=(name,content)=>{
    write(site,name,content);
    bytes+=Buffer.byteLength(content);
    files.push({path:name,sha256:hash(content)});
  };
  for(const file of baseline.files){
    const buffer=fs.readFileSync(checkedPath(root,'artifacts/public-viewer/'+file.path));
    if(hash(buffer)!==file.sha256)throw Error('Archivo alterado en la publicación '+file.path);
    if(!publicFile(file.path,selected)){skipped+=buffer.length;continue;}
    if(file.path==='config.js')config=buffer.toString();
    else if(file.path==='index.html')html=buffer.toString();
    else if(file.path==='projects/smarttwin/scenes/catalog.json'){
      const catalog=JSON.parse(buffer);
      catalog.scenes=catalog.scenes.filter(item=>publicFile('projects/smarttwin/scenes/'+item.id+'.json',selected));
      catalog.maxActive=catalog.includedCount=catalog.scenes.length;
      publish(file.path,Buffer.from(json(catalog)));
    }else publish(file.path,buffer);
  }
  if(!selected.some(row=>row.id==='sector.logistics-industrial')){
    config=config.replace(/^  (sceneURLs|previewVersions|industrialStudies): (.*),$/gm,(_,key,value)=>{
      const filtered=key==='industrialStudies'?[]:{'original-hall':JSON.parse(value)['original-hall']};
      return '  '+key+': '+JSON.stringify(filtered)+',';
    });
  }
  config+='\nwindow.SMARTTWIN_PUBLIC_VIEWER_CONFIG=Object.freeze({...window.SMARTTWIN_PUBLIC_VIEWER_CONFIG,modules:'+JSON.stringify(selected)+'});\n';
  html=html.replace(/config\.js\?v=[a-f0-9]+/,'config.js?v='+hash(config).slice(0,16))
    .replace(/<img [^>]*src="(projects\/smarttwin\/previews\/[^"?]+|covers\/[^"?]+|cover\.jpg)[^"]*"[^>]*>/g,(tag,name)=>publicFile(name,selected)?tag:'');
  publish('config.js',config);publish('index.html',html);
  const scenes=baseline.scenes.filter(id=>id==='original-hall'||selected.some(row=>row.scenes.includes(id)));
  write(site,'publication.json',json({...baseline,scenes,files}));
  const workspace=studio?packageWorkspace(root,path.join(dir,'workspace'),selected):undefined;
  const receipt={workspace,selected:selected.map(m=>m.id),dependencyOnly,bytes,skipped,source:baseline.revision};
  write(dir,'installation.json',json(receipt));
  return {dir,...receipt};
}

if(process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const {values}=parseArgs({options:{module:{type:'string',multiple:true},studio:{type:'boolean'}}});
  console.log(JSON.stringify(distribute(values.module||[],REPOSITORY,{studio:values.studio}),null,2));
}
