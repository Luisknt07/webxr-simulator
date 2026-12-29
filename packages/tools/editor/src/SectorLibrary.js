// A private import is always part of its project. The shared catalogue only
// supplies architecture, signage, basic controls and collaboration equipment.
export function resourceSector(resource) {
  if(resource.moduleId)return resource.moduleId;
  if(resource.origin==='project'||resource.asset?.importId)return '';
  const path=resource.asset?.path || '';
  if(path){
    if(/^(angel|paintings|zoom|spray|sound|ogg\/xylophone)/i.test(path))return 'sector.arts';
    if(/^(stereopano|vertigo|zapporthorn|thuringen|lakebyllesby|tigerturtle|haldezollern|paulinzella|dellwig)/i.test(path))return 'sector.tourism';
    if(/^blender\//.test(path))return 'sector.logistics-industrial';
    return '';
  }
  const id=resource.id.replace(/^library:/,'');
  if(/^museo\.(painting|graffiti|xylophone)$/.test(id))return 'sector.arts';
  if(/^museo\.(portal|panorama|teleport)$/.test(id))return 'sector.tourism';
  if(/^(workshop|interface|environment|signage|museo)\./.test(id))return '';
  if(resource.category==='education')return 'sector.education';
  if(['industrial','racks','products','simulationtools'].includes(resource.category) ||
    /^(warehouse|widget\.lineMonitor)/.test(id))return 'sector.logistics-industrial';
  return '';
}

export function editorSector(editor) {
  const modules=editor.ctx?.studio?.client?.capabilities?.modules;
  return editor.projectModules?.activeModuleId || editor.currentProject?.moduleId ||
    editor.document?.studio?.moduleProfile?.selectedModuleId || (modules?.length===1?modules[0].id:'');
}
export function permits(editor,sector) {
  if(!sector)return true;
  const allowed=editor.ctx?.studio?.client?.capabilities?.modules;
  if(allowed && !allowed.some(row=>row.id===sector))return false;
  const current=editorSector(editor);
  return (!current || current===sector) && (!editor.projectModules || editor.projectModules.canShowLevel(sector));
}
