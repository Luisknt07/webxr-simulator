'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {ApiError} = require('./validation');

const industry = 'sector.logistics-industrial';
const tourism = 'sector.tourism';
const arts = 'sector.arts';
function readDescriptor(dir, file) {
  const target = path.join(dir, file);
  if (!fs.existsSync(target) || !fs.lstatSync(target).isFile() || fs.realpathSync(target)!==target) return null;
  return JSON.parse(fs.readFileSync(target, 'utf8'));
}

// Only local, declarative manifests participate. An HTTP request can select ids,
// never supply paths, code, or a new manifest.
function installed(root) {
  const directory = path.join(fs.realpathSync(root), 'modules');
  const dependencies=readDescriptor(fs.realpathSync(root),'installation.json')?.dependencyOnly || [];
  if (!fs.existsSync(directory)) return [];
  const rows = [];
  for (const entry of fs.readdirSync(directory,{withFileTypes:true})) {
    const folder = entry.name;
    if (!entry.isDirectory() || !/^[a-z][a-z0-9-]{0,79}$/.test(folder)) continue;
    const dir = path.join(directory,folder);
    const manifest = readDescriptor(dir,'manifest.json');
    if (manifest?.format !== 'smarttwin.sector' || manifest.metadata?.folder !== folder ||
        !/^sector\.[a-z0-9.-]+$/.test(manifest.id)) continue;
    const catalog = readDescriptor(dir,'projects/catalog.json');
    if (catalog && catalog.sector !== manifest.id || rows.some(row=>row.id===manifest.id))
      throw Error('Catálogo de módulo incompatible en '+folder);
    rows.push({id:manifest.id, folder, version:manifest.version, name:catalog?.name || manifest.metadata.title || folder,
      lobby:catalog?.lobby || folder, summary:catalog?.summary || '', tools:catalog?.tools || [],
      scenes:catalog?.scenes || [], imports:(manifest.imports||[]).map(row=>row.id),
      provides:manifest.functions.filter(fn=>fn.exported).map(fn=>fn.id)});
  }
  const providers = new Set(rows.flatMap(row=>row.provides));
  for (const row of rows) row.missing = row.imports.filter(id=>!providers.has(id));
  return rows.filter(row=>!dependencies.includes(row.id)).sort((a,b)=>Number(b.id===industry)-Number(a.id===industry)||a.name.localeCompare(b.name,'es'));
}

class InstallationModules {
  constructor(service) {
    this.db=service.db;
    this.root=service.frameworkModulesRoot || path.resolve(__dirname,'../../..');
    this.refresh();
    this.db.exec(`CREATE TABLE IF NOT EXISTS studio_project_modules (
      project_id TEXT PRIMARY KEY, module_id TEXT NOT NULL, folder TEXT NOT NULL
    )`);
    this.lookup=this.db.prepare('SELECT module_id AS id,folder FROM studio_project_modules WHERE project_id=?');
    const saved=this.db.prepare("SELECT value FROM studio_settings WHERE key='installed_modules'").get();
    this.selection=saved ? new Set(JSON.parse(saved.value)) : null;
  }
  refresh() {this.entries=installed(this.root);}
  active(row) {return !row.missing.length && (!this.selection || this.selection.has(row.id));}
  enabled(id) {return this.entries.some(row=>row.id===id && this.active(row));}
  publicList() {
    return this.entries.filter(row=>this.active(row)).map(({id,folder,name,version,lobby,summary,tools,scenes})=>
      ({id,folder,name,version,lobby,summary,tools,scenes}));
  }
  settings() {
    return {modules:this.entries.map(row=>({...row,enabled:this.active(row),
      projects:this.db.prepare('SELECT count(*) AS n FROM studio_project_modules WHERE module_id=?').get(row.id).n}))};
  }
  configure(ids) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size!==ids.length ||
      ids.some(id=>!this.entries.some(row=>row.id===id && !row.missing.length)))
      throw new ApiError(400,'Selecciona al menos un módulo instalado con sus dependencias.','invalid_modules');
    this.db.prepare("INSERT INTO studio_settings VALUES('installed_modules',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(ids));
    this.selection=new Set(ids);
  }
  assert(id) {
    if (!this.enabled(id)) throw new ApiError(403,'El módulo no está disponible en esta instalación.','module_disabled');
    return id;
  }
  scene(id) {
    if (!id) return industry;
    const key=id.replace(/^(library|public)-/,'');
    return this.entries.find(row=>row.scenes.includes(key))?.id ||
      (key==='original-photogrammetry'||key==='original-sound' ? arts : key.startsWith('original-') ? tourism : industry);
  }
  // The empty hall is the common shell of every lobby. Its original with all
  // destinations belongs to Tourism.
  visibleScene(id) {return id==='original-hall' ? this.publicList().length>0 : this.enabled(this.scene(id));}
  // Never resolve arbitrary user-supplied project paths inside a module.
  packagedScene(id) {
    if (!/^[a-z0-9-]+$/.test(id)) return null;
    const row=this.entries.find(item=>this.active(item) && item.scenes.includes(id));
    if(!row)return null;
    return readDescriptor(path.join(fs.realpathSync(this.root),'modules',row.folder),'projects/scenes/'+id+'.json');
  }
  association(id) {return id && this.lookup.get(id);}
  visible(id) {const sector=this.association(id);return !sector || this.enabled(sector.id) || (sector.folder==='pendientes' && !this.selection);}
  bind(id,moduleId) {
    const row=this.entries.find(entry=>entry.id===moduleId);
    const folder=row?.folder || ({[industry]:'logistica-industrial',[arts]:'artes',[tourism]:'turismo'})[moduleId] || 'pendientes';
    if(folder)this.db.prepare('INSERT OR IGNORE INTO studio_project_modules VALUES(?,?,?)').run(id,moduleId,folder);
  }
  infer(document) {
    const profile=document?.studio?.moduleProfile;
    return profile?.selectedModuleId || profile?.modules?.[0]?.id || document?.modules?.[0]?.id ||
      (Array.isArray(document?.studio?.environments) && document.studio.environments.some(row=>row?.tour || row?.tour360) ? tourism : null);
  }
  select(id,requested,document,sceneId) {
    const previous=this.association(id)?.id;
    if (previous && requested && previous!==requested) throw new ApiError(409,'Crea una copia para cambiar de módulo.','module_conflict');
    const source=sceneId && this.scene(sceneId);
    const inferred=this.infer(document);
    const defaults=this.publicList();
    let selected=previous || requested || (source===tourism && sceneId.endsWith('original-hall') && !this.enabled(tourism) ? null : source)
      || inferred || defaults[0]?.id;
    // A portable archive can carry opaque state for a sector that has never
    // been installed. Keep it recoverable, but do not execute or list it as
    // an installed sector. An explicit deployment allowlist always wins.
    const archive=document?.format==='smarttwin.project' && !this.selection && !requested;
    const unknown=key=>!this.entries.some(row=>row.id===key);
    if(archive && selected==='sector.logistics')selected=industry;
    if(!archive || !selected || !unknown(selected))this.assert(selected);
    const profile=document?.studio?.moduleProfile;
    const rows=profile?.modules || document?.modules;
    for(const module of Array.isArray(rows)?rows:[]) {
      if (!module || typeof module.id!=='string') continue;
      if(module.enabled===false || (archive || module.optional) && unknown(module.id))continue;
      this.assert(module.id);
    }
    if(profile?.mode==='specialized' && profile.selectedModuleId!==selected)
      throw new ApiError(409,'El módulo del proyecto y el del editor deben coincidir.','module_conflict');
    return selected;
  }
  migrate() {
    // Assign existing projects without editing a revision or deleting old folders.
    const rows=this.db.prepare(`SELECT p.id,r.document,s.scene_id,rs.source_id FROM projects p
      JOIN revisions r ON r.project_id=p.id AND r.revision=p.revision
      LEFT JOIN studio_scene_originals s ON s.project_id=p.id LEFT JOIN studio_room_sources rs ON rs.project_id=p.id
      WHERE NOT EXISTS(SELECT 1 FROM studio_project_modules m WHERE m.project_id=p.id)`);
    for (const row of rows.iterate()) this.bind(row.id,this.infer(JSON.parse(row.document)) || this.scene(row.scene_id||row.source_id));
    for (const row of this.db.prepare('SELECT id,document FROM framework_projects WHERE id NOT IN (SELECT project_id FROM studio_project_modules)').iterate())
      this.bind(row.id,this.infer(JSON.parse(row.document)) || industry);
  }
}
module.exports={InstallationModules,installed};
