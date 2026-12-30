import {publicProjects,localCatalogue,saveLocal,solveMission} from './ProjectPolicy.mjs';
import {lockReason} from '../../packages/project-model/shared/library-rules.mjs';
import {mountLibraryManager} from '../../packages/navigation-ui/LibraryManager.js';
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

function card(parent, title, detail, action, image, fallback) {
  const item = document.createElement(typeof action === 'string' ? 'a' : 'button');
  item.className='project-card';
  if (typeof action === 'string') item.href = action;
  else { item.type = 'button'; item.onclick = action; }
  const photo = document.createElement('img');
  photo.loading='lazy'; photo.alt=''; photo.decoding='async';
  photo.referrerPolicy='no-referrer';
  photo.onerror=()=>{photo.onerror=null;photo.src=fallback || byId('module-photo').src;};
  photo.src=image || byId('module-photo').src;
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
      item.hidden=(!match || (category.value && category.value!==item.dataset.category));
      if(!item.hidden)count++;
    }
    byId('library-count').textContent=String(count);
    byId('library-empty').hidden=count>0;
  }
  search.oninput=category.onchange=filter;
  picker.querySelector('button').onclick=()=>picker.close();
  picker.onclick=e=>{if(e.target===picker) {
    const r=picker.getBoundingClientRect();
    if(e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom)picker.close();
  }};
  const manager=byId('library-manager'),manage=byId('manage-projects');
  const mission=byId('level-mission'),answer=byId('level-answer');
  manager.querySelector('button').onclick=()=>manager.close();
  manager.onclose=()=>{if(!manager.open)byId('manager-body').replaceChildren();};
  manage.onclick=()=>{
    if(state().backend || !current)return;
    const profile=current;
    mountLibraryManager(byId('manager-body'),localCatalogue(profile,state(),studies),values=>{
      const result=saveLocal(profile,state(),studies,values);
      builtins=publicProjects(profile,state(),studies);
      render();
      return result;
    });
    manager.showModal();
  };
  function challenge(profile,project,level,inside){
    const message=mission.querySelector('span'),submit=mission.querySelector('button');
    mission.hidden=false;message.textContent='';answer.value='';submit.disabled=false;
    mission.querySelector('label').textContent=level.title+' · '+level.task;
    answer.focus();
    mission.onsubmit=async event=>{
      event.preventDefault();
      submit.disabled=true;
      try{
        await solveMission(profile,state(),project,level,answer.value);
        const rows=publicProjects(profile,state(),studies);
        const next=rows.find(p=>p.id===project.id);
        if(!next){picker.close();return;}
        if(current===profile){builtins=rows;render();}
        if(!picker.open)return;
        if(inside)inside(next);
        openLevels(next,profile,inside);
        byId('level-access').textContent+=' · Misión cumplida';
        levels.querySelector('[data-level="'+level.id+'"]')?.focus();
      }catch(error){message.textContent=error.message;answer.select();}
      finally{submit.disabled=false;}
    };
  }
  function openLevels(project,profile=current,inside) {
    if(inside)document.body.append(picker);
    else if(picker.parentNode!==byId('module-list'))byId('module-list').append(picker);
    picker.style.setProperty('--accent',profile.accent);
    byId('level-title').textContent=project.title;
    byId('level-access').textContent=project.mode==='missions'?'Misiones · '+project.xp+' XP acumulados':
      project.mode==='lobby' && !inside?'Empieza en el lobby. Allí podrás elegir los demás niveles.':'Elige un nivel para empezar.';
    mission.hidden=true;
    levels.replaceChildren();
    for(const level of project.levels){
      const reason=lockReason(project,level,!!inside);
      const canSolve=reason && level.task && !level.done && project.xp>=level.min;
      const target=reason ? ()=>challenge(profile,project,level,inside) :
        level.studio ? '/play?libraryScene='+encodeURIComponent(level.id) : ()=>{
          picker.close();
          if(inside)return inside(project,level);
          if(level.id==='lobby')return launch(profile,undefined,project);
          if(level.tool)return tool(level.tool,project);
          return level.activity ? activity(profile,level.activity,project) : study(level.id,project);
        };
      const item=card(levels,level.title,reason || level.detail || project.title,target,photo(level)||byId('explore-'+profile.id).querySelector('img').src,photo(project));
      item.dataset.level=level.id;
      if(reason){
        item.disabled=!canSolve;
        badge(item,canSolve?'Misión':'Bloqueado');
        item.classList.add('is-locked');
      }else if(level.done)badge(item,'Completada');
      if(level.id==='lobby'){
        item.id='module-lobby';
        item.classList.add('is-initial');
      }
    }
    if(!picker.open)picker.showModal();
    picker.scrollTop=0;
  }
  function projectCard(row) {
    const box=document.createElement('div');
    box.dataset.project=row.id;
    const size=row.levels?.length;
    box.dataset.category=row.kind?'Mis proyectos':size>1?'Con niveles':'Acceso directo';
    if(size)box.dataset.levels=row.levels.map(level=>level.title+' '+(level.detail||'')).join(' ');
    const first=row.levels?.[0];
    const direct=size===1 && (first.id==='lobby'||first.tool);
    const action=row.action || (!direct?()=>openLevels(row):first.tool?()=>tool(first.tool,row):()=>launch(current,undefined,row));
    const item=card(box,row.title,row.detail,action,photo(row));
    if(row.template){
      if(direct)item.id='module-lobby';
      item.classList.add('is-template');
      const base=document.createElement('button');
      base.type='button';base.className='project-action';base.textContent='Usar como base';
      base.onclick=()=>tab(true);
      box.append(base);
    }
    if(size && !direct){
      item.setAttribute('aria-haspopup','dialog');
      item.setAttribute('aria-controls','level-picker');
      badge(item,size+(size===1?' nivel':' niveles'));
    }else if(first?.id==='game')badge(item,'Studio');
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
    const rows=[lobby,...saved,...rest].filter(Boolean).map(projectCard);
    library.replaceChildren(...rows);
    const previous=category.value;
    const groups=[...new Set(rows.map(box=>box.dataset.category))];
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
      'Elige qué puertas azules abrirán otros proyectos del módulo. Deja sin enlace las que no necesites.':
      'Cuando tengas otro proyecto en el módulo, podrás enlazarlo aquí. Se mantienen las actividades originales.';
    if(!targets.length)return;
    current.stations.forEach((id,index)=>{
      const label=document.createElement('label'),select=document.createElement('select');
      label.textContent='Portal '+(index+1);
      const station=current.activities.find(item=>item.id===id);
      select.add(new Option(['warehouse','surface'].includes(station.tool)?station.title+' · Original':'Sin enlace adicional',''));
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
    if(manager.open)manager.close();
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
    manage.hidden=backend;
    builtins=publicProjects(profile,state(),studies);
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
    if (!current || state().backend)return;
    if(e.key===null || e.key==='smarttwin:library:'+current.id){
      if(picker.open)picker.close();
      builtins=publicProjects(current,state(),studies);
      render();
    }
    if(e.key===null || e.key?.startsWith(key('')))refreshLocal();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted && current && state().user) refreshStudio(current);
  });
  return {show, hide, openLevels, get current(){return current;}};
}
