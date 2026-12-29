import {moduleLibrary} from './ModuleLibrary.mjs';
// Project documents stay in Studio. The static viewer only stores a local
// descriptor and uses the existing workshop / progress stores for each copy.
const byId = id => document.getElementById(id);
const key = id => 'smarttwin:module-project:' + id;
const validId = /^[a-zA-Z0-9-]{1,100}$/;
const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

export function localProject(profile, id) {
  if (!/^[a-f0-9]{32}$/.test(id)) return;
  let row;
  try { row = JSON.parse(localStorage.getItem(key(id))); } catch { return; }
  if (row?.id === id && row.moduleId === profile.sector && typeof row.name === 'string' &&
      ['empty','lobby'].includes(row.base)) return row;
}

export function localList(profile) {
  const rows = [];
  for (let i = 0; i < localStorage.length; i++) {
    const name = localStorage.key(i);
    if (!name?.startsWith(key(''))) continue;
    const row = localProject(profile, name.slice(key('').length));
    if (row) rows.push(row);
  }
  return rows.sort((a,b) => b.created - a.created);
}

function card(parent, title, detail, action, image) {
  const item = document.createElement(typeof action === 'string' ? 'a' : 'button');
  item.className='project-card';
  if (typeof action === 'string') item.href = action;
  else { item.type = 'button'; item.onclick = action; }
  const photo = document.createElement('img');
  photo.loading='lazy'; photo.alt=''; photo.decoding='async';
  photo.src=image || byId('module-photo').src;
  photo.onerror=()=>{photo.onerror=null;photo.src=byId('module-photo').src;};
  const name=document.createElement('strong'), note=document.createElement('small');
  name.textContent=title;note.textContent=detail;
  const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');
  arrow.setAttribute('viewBox','0 0 24 24');arrow.setAttribute('aria-hidden','true');
  const path=document.createElementNS(arrow.namespaceURI,'path');
  path.setAttribute('d','M4 12h16m-7-7 7 7-7 7');arrow.append(path);
  item.append(photo,name,note,arrow);parent.append(item);
  return item;
}

async function projects(path, signal) {
  const response = await fetch('/api/' + path, {credentials:'same-origin', cache:'no-store', signal});
  if (!response.ok) throw Error('No se pudo actualizar la lista de Studio.');
  return (await response.json()).projects;
}

export function mountModuleProjects({state, launch, activity, tool, preview, workspaceURL, studies, study}) {
  const sheet=byId('module-home'), form=byId('project-creation'), name=byId('new-project-name');
  const library=byId('library-cards'), category=byId('library-category'), search=byId('filter-library');
  const status=byId('projects-status'), error=byId('project-error'), create=form.querySelector('button');
  const picker=byId('level-picker'), levels=byId('project-levels'), links=byId('link-settings');
  let current, request, editing, saved=[], builtins=[];
  const photo=row=>row.image ? preview(row.image) : row.src;
  const badge=(item,label)=>{
    const el=document.createElement('em');el.textContent=label;item.append(el);
  };
  function filter() {
    const q=normalize(search.value.trim());
    let count=0;
    for(const item of library.children){
      const match=!q || normalize(item.textContent+' '+(item.dataset.levels||'')).includes(q);
      item.hidden=item.dataset.project!=='lobby' && (!match || (category.value && category.value!==item.dataset.category));
      if(!item.hidden)count++;
    }
    byId('library-count').textContent=String(count);
    byId('library-empty').hidden=count>1 || !q;
  }
  search.oninput=category.onchange=filter;
  picker.querySelector('button').onclick=()=>picker.close();
  picker.onclick=e=>{if(e.target===picker) {
    const r=picker.getBoundingClientRect();
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)picker.close();
  }};
  function openLevels(project) {
    byId('level-title').textContent=project.title;
    levels.replaceChildren();
    for(const level of project.levels){
      const target=level.studio ? '/play?libraryScene='+level.id : ()=>{
        picker.close();
        return level.activity ? activity(current,level.activity) : study(level.id);
      };
      const item=card(levels,level.title,level.detail,target,photo(level));
      item.dataset.level=level.id;
    }
    picker.showModal();
    picker.scrollTop=0;
  }
  function projectCard(row) {
    const box=document.createElement('div');
    box.dataset.project=row.id;
    box.dataset.category=row.kind?'Mis proyectos':row.levels?'Con niveles':'Acceso directo';
    const size=row.levels?.length;
    if(size)box.dataset.levels=row.levels.map(level=>level.title+' '+level.detail).join(' ');
    const action=row.action || (row.id==='lobby'?()=>launch(current):
      row.id==='game'?()=>tool('scenes'):row.id==='vr-robot-dispatch'?()=>tool('warehouse'):()=>openLevels(row));
    const item=card(box,row.title,row.detail,action,photo(row));
    if(row.id==='lobby'){
      item.id='module-lobby';
      const base=document.createElement('button');
      base.type='button';base.className='project-action';base.textContent='Usar como base';
      base.onclick=()=>tab(true);
      box.append(base);
    }else if(size){
      item.setAttribute('aria-haspopup','dialog');
      item.setAttribute('aria-controls','level-picker');
      badge(item,size+(size===1?' nivel':' niveles'));
    }else if(row.id==='game')badge(item,'Studio');
    if(row.edit){
      const edit=document.createElement(typeof row.edit==='string'?'a':'button');
      const label=typeof row.edit==='string'?'Editar':'Portales';
      if(typeof row.edit==='string')edit.href=row.edit;
      else { edit.type='button'; edit.onclick=row.edit; }
      edit.className='project-action';edit.textContent=label;
      edit.setAttribute('aria-label',label+' · '+row.title);box.append(edit);
    }
    return box;
  }
  function render(){
    const [lobby,...rest]=builtins;
    const rows=[lobby,...saved,...rest].map(projectCard);
    library.replaceChildren(...rows);
    const previous=category.value;
    const groups=[...new Set(rows.slice(1).map(box=>box.dataset.category))];
    category.replaceChildren(new Option('Todos los proyectos',''),...groups.map(label=>new Option(label,label)));
    category.value=groups.includes(previous)?previous:'';
    category.hidden=groups.length<2;
    search.parentElement.hidden=rows.length<2;
    if(rows.length<2)search.value='';
    filter();
    configureLinks();
  }
  function configureLinks(){
    const targets=saved.filter(row=>row.kind!=='modular' && row.id!==editing?.id);
    const inputs=byId('portal-targets');
    const selected=Array.from(inputs.querySelectorAll('select'),input=>input.value);
    inputs.replaceChildren();
    links.hidden=form.elements.base.value!=='lobby' || !!(state().backend && !state().user);
    if(links.hidden)return;
    links.querySelector('p').textContent=targets.length?
      'Cada portal puede abrir un proyecto de este módulo o conservar su estación original.':
      'Cuando tengas otro proyecto en el módulo, podrás enlazarlo aquí. Por ahora se mantienen las tres estaciones originales.';
    if(!targets.length)return;
    current.stations.forEach((id,index)=>{
      const label=document.createElement('label'),select=document.createElement('select');
      label.textContent='Portal '+(index+1);
      const station=current.activities.find(item=>item.id===id);
      select.add(new Option(station.title+' · Original',''));
      for(const row of targets)select.add(new Option(row.title,row.id));
      select.value=selected[index] ?? editing?.links?.[index] ?? '';
      label.append(select);inputs.append(label);
    });
  }
  form.onchange=e=>{if(e.target.name==='base')configureLinks();};
  function tab(creating,project){
    editing=project;
    byId('projects-create').textContent=editing?'Editar portales':'＋ Crear proyecto';
    byId('projects-show').setAttribute('aria-pressed',String(!creating));
    byId('projects-create').setAttribute('aria-pressed',String(creating));
    byId('module-list').hidden=creating;form.hidden=!creating;
    if(creating){
      form.reset(); error.textContent='';name.value=project?.name||'';
      form.querySelector('fieldset').disabled=!!project;
      create.textContent=project?'Guardar cambios':state().backend&&!state().user?'Iniciar sesión':'Crear y abrir';
      byId('portal-targets').replaceChildren();configureLinks();
      links.open=!!project;
      name.focus();
    }
  }
  byId('projects-show').onclick=()=>tab(false);
  byId('projects-create').onclick=()=>{if(form.hidden)tab(true);};
  function hide() {
    request?.abort(); current=null; saved=[]; builtins=[];
    if(picker.open)picker.close();
    sheet.hidden=true;
    byId('module-photo').removeAttribute('src');
    document.querySelector('.welcome-content').hidden=false;
    library.replaceChildren();levels.replaceChildren();
  }
  function refreshLocal(){
    try {
      saved=localList(current).map(row=>({
        id:row.id,title:row.name,kind:'local',detail:(row.base==='empty'?'En blanco':'Con lobby')+' · Este navegador',
        action:()=>launch(current,row),edit:row.base==='lobby'?()=>tab(true,row):null
      }));
    }catch {status.textContent='Para guardar proyectos locales permite el almacenamiento del navegador.';}
    render();
  }
  async function refreshStudio(profile) {
    request?.abort();request=new AbortController();
    const {signal}=request;
    status.textContent='Consultando tus proyectos…';
    const results=await Promise.allSettled(['projects','framework/projects'].map(path=>projects(path,signal)));
    if(signal.aborted)return;
    saved=[];
    for(const [index,result] of results.entries()){
      for(const row of result.value || []){
        if(row.moduleId!==profile.sector || row.hidden || row.catalogOriginal || !validId.test(row.id))continue;
        const label=index?'Proyecto modular':row.access?.canEdit?'Proyecto de Studio':'Compartido';
        saved.push({id:row.id,title:row.name,kind:index?'modular':'studio',detail:label+' · Rev. '+row.revision,
          action:index?'/editor?modular='+row.id:'/play?project='+row.id,
          edit:!index && row.access?.canEdit?'/editor?project='+row.id+'&editScene=1':null});
      }
    }
    render();
    status.textContent=results.some(r=>r.status==='rejected')?'No se pudieron consultar todos los proyectos. Vuelve a iniciar sesión en Studio.':'';
  }
  function show(profile) {
    const {user, backend, sceneFeatures} = state();
    current = profile;
    const module = byId('explore-' + profile.id);
    document.querySelector('.welcome-content').hidden = true;
    sheet.hidden = false;
    sheet.dataset.module=profile.id;
    sheet.style.setProperty('--accent',profile.accent);
    byId('module-photo').src = module.querySelector('img').src;
    byId('module-heading').textContent = profile.heading;
    byId('module-intro').textContent = profile.id==='industria'?'Automatización, robótica y operaciones de almacén':profile.subtitle;
    byId('module-heading').focus({preventScroll:true});
    window.scrollTo(0,0);
    form.reset(); error.textContent = ''; status.textContent = ''; tab(false);
    search.value=''; category.value=''; saved=[];
    byId('project-location').textContent = !backend ?
      'Se guarda en este navegador. Usa Guardar para conservar la vista y el trabajo de la sala. Si borras los datos del sitio, perderás la copia.' :
      !user ? 'Inicia sesión en Studio para guardar el proyecto en tu cuenta.' :
      user.canEdit ? 'Studio guardará el proyecto en tu cuenta, dentro de ' + profile.name + '.' :
      'Tu cuenta necesita permiso de edición para crear proyectos.';
    create.disabled = !!(user && !user.canEdit);
    create.textContent = backend && !user ? 'Iniciar sesión' : 'Crear y abrir';
    name.required = !backend || !!user;
    const scanner=byId('module-scanner');
    scanner.hidden=profile.id!=='turismo' || sceneFeatures?.tour360===false;
    scanner.onclick=()=>tool('scanner');
    builtins=moduleLibrary(profile,state(),studies);
    if(!backend)refreshLocal();
    else render();
    for(const field of form.querySelectorAll('label, input, fieldset'))field.hidden=!!(backend && !user);
    if(user)refreshStudio(profile);
  }
  form.onsubmit = event => {
    event.preventDefault(); error.textContent = '';
    const {user,backend} = state();
    if (backend && !user) {
      const login=new URL(workspaceURL,location.href);
      if(login.origin===location.origin)login.searchParams.set('next','/?modulo='+current.id);
      window.location.assign(login.href);
      return;
    }
    const title = name.value.trim();
    if (!title) { error.textContent = 'Escribe un nombre para tu proyecto.'; name.focus(); return; }
    const row = editing?{...editing,name:title}:{id:newId(), name:title, base:form.elements.base.value, moduleId:current.sector, created:Date.now()};
    const selected=[...links.querySelectorAll('select')].map(el=>el.value||null);
    if(row.base==='lobby' && selected.some(Boolean))row.links=selected;
    else delete row.links;
    try {
      if (backend) {
        if (!user.canEdit) return;
        // A one-use draft ties this explicit submission to this tab and account.
        sessionStorage.setItem('smarttwin:create:' + row.id, JSON.stringify({...row, user:user.id}));
        window.location.assign('/editor?crear=' + row.id);
      } else {
        localStorage.setItem(key(row.id), JSON.stringify(row));
        if(editing){tab(false);refreshLocal();status.textContent='Cambios guardados en este navegador.';}
        else launch(current,row);
      }
    } catch { error.textContent = 'No se pudo guardar. Revisa el espacio y los permisos de almacenamiento.'; }
  };
  window.addEventListener('storage', e => {
    if (current && !state().backend && e.key?.startsWith(key(''))) refreshLocal();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && current && state().user) refreshStudio(current);
  });
  return {show, hide, get current(){return current;}};
}
