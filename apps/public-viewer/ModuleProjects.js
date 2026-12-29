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

function localList(profile) {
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
  const sheet = byId('module-home'), form = byId('project-creation'), name = byId('new-project-name');
  const saved = byId('saved-projects'), category = byId('library-category'), library = byId('library-cards');
  const status = byId('projects-status'), error = byId('project-error'), create = form.querySelector('button');
  let current, request;
  function filter(input, target) {
    const search = byId(input);
    search.oninput = () => {
      const q = normalize(search.value.trim());
      let count=0;
      for (const row of target.children) {
        row.hidden = !normalize(row.textContent).includes(q) ||
          (target===library && category.value && category.value!==row.dataset.category);
        if(!row.hidden)count++;
      }
      if(target===library)byId('library-count').textContent=String(count);
      const empty=target===saved?'projects-empty':'library-empty';
      byId(empty).hidden=!!target.querySelector(':scope > :not([hidden])');
    };
  }
  filter('filter-projects', saved);
  filter('filter-library', library);
  category.onchange=()=>byId('filter-library').oninput();
  byId('first-project').onclick=()=>tab(true);
  function tab(creating) {
    byId('projects-show').setAttribute('aria-pressed', String(!creating));
    byId('projects-create').setAttribute('aria-pressed', String(creating));
    byId('module-list').hidden = creating; form.hidden = !creating;
    if (creating) name.focus();
  }
  byId('projects-show').onclick = () => tab(false);
  byId('projects-create').onclick = () => tab(true);
  byId('module-lobby').onclick = () => launch(current);
  function hide() {
    request?.abort(); current = null;
    sheet.hidden = true;
    byId('module-photo').removeAttribute('src');
    document.querySelector('.welcome-content').hidden = false;
    saved.replaceChildren(); library.replaceChildren();
  }
  function refreshLocal() {
    saved.replaceChildren();
    try {
      for (const row of localList(current)) {
        const label = row.base === 'empty' ? 'En blanco' : 'Lobby';
        card(saved, row.name, label + ' · Este navegador', () => launch(current, row),
          byId('module-photo').src);
      }
      byId('user-projects').hidden = !saved.childElementCount;
      byId('module-first').hidden=!!library.childElementCount || !!saved.childElementCount;
      byId('filter-projects').oninput();
    } catch { status.textContent = 'Para guardar proyectos locales permite el almacenamiento del navegador.'; }
  }
  async function refreshStudio(profile) {
    request?.abort();
    request = new AbortController();
    const {signal} = request;
    status.textContent = 'Consultando tus proyectos…';
    const results = await Promise.allSettled(['projects','framework/projects'].map(path => projects(path, signal)));
    if (signal.aborted) return;
    saved.replaceChildren();
    for (const [index, result] of results.entries()) {
      for (const row of result.value || []) {
        if (row.moduleId !== profile.sector || row.hidden || row.catalogOriginal || !validId.test(row.id)) continue;
        const label = index ? 'Proyecto modular' : row.access?.canEdit ? 'Proyecto de Studio' : 'Compartido';
        const target = index ? '/editor?modular=' + row.id : '/play?project=' + row.id;
        const box = document.createElement('div');
        card(box, row.name, label + ' · Rev. ' + row.revision, target, byId('module-photo').src);
        if (!index && row.access?.canEdit) {
          const edit = document.createElement('a');
          edit.textContent = 'Editar'; edit.href = '/editor?project=' + row.id + '&editScene=1';
          edit.setAttribute('aria-label','Editar ' + row.name); box.append(edit);
        }
        saved.append(box);
      }
    }
    byId('user-projects').hidden = !saved.childElementCount;
    byId('filter-projects').oninput();
    byId('module-first').hidden=!!library.childElementCount || !!saved.childElementCount || !state().user?.canEdit || results.some(r=>r.status==='rejected');
    status.textContent = results.some(r => r.status === 'rejected') ? 'No se pudieron consultar todos los proyectos. Vuelve a iniciar sesión en Studio.' : '';
  }
  function show(profile) {
    const {user, backend, scenes, sceneFeatures} = state();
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
    byId('user-projects').hidden = true;
    byId('filter-projects').value = ''; byId('filter-library').value = '';
    byId('project-location').textContent = !backend ?
      'Se guarda en este navegador. Usa Guardar para conservar la vista y el trabajo de la sala. Si borras los datos del sitio, perderás la copia.' :
      !user ? 'Inicia sesión en Studio para guardar el proyecto en tu cuenta.' :
      user.canEdit ? 'Studio guardará el proyecto en tu cuenta, dentro de ' + profile.name + '.' :
      'Tu cuenta necesita permiso de edición para crear proyectos.';
    create.disabled = !!(user && !user.canEdit);
    create.textContent = backend && !user ? 'Iniciar sesión' : 'Crear y abrir';
    name.required = !backend || !!user;
    library.replaceChildren();
    const add = (id,title,category,action,image) => {
      const item=card(library,title,category,action,image);
      item.dataset.category=category;
      item.dataset.scene=id;
      return item;
    };
    const cover=byId('module-photo').src;
    const scanner=byId('module-scanner');
    scanner.hidden=profile.id!=='turismo' || sceneFeatures?.tour360===false;
    scanner.onclick=()=>tool('scanner');
    // Tools belong in the workshop. Only actual destination scenes, tours
    // and authored art exercises belong in the catalogue.
    const seen=new Set();
    if(profile.id==='industria'){
      add('vr-robot-dispatch','Bodega','Logística y robótica',()=>tool('warehouse'),preview('vr-robot-dispatch'));
      const game=add('game','Modo juego','CEDI y Smart Factory',()=>tool('scenes'),'covers/industria.webp');
      const account=document.createElement('em');
      account.textContent='Studio';game.append(account);
      // Studio returns the user's authorised catalogue, including edited
      // originals. In the static build use only packaged, read-only studies.
      const industrial=user ? scenes.filter(s=>s.moduleId===profile.sector && !s.public) : studies;
      const order=['industrial-lab-complete','forklift-training','cedi-sorting-robotics','robot-handling-line'];
      const rank=id=>order.includes(id)?order.indexOf(id):order.length;
      for(const s of industrial.slice().sort((a,b)=>rank(a.id)-rank(b.id))){
        if(!validId.test(s.id) || seen.has(s.id) || s.id==='vr-robot-dispatch')continue;
        const included=studies.some(row=>row.id===s.id);
        add(s.id,s.title||s.name,s.collection||s.category||profile.name,
          user?'/play?libraryScene='+s.id:()=>study(s.id),included?preview(s.id):s.thumbnailURL||cover);
        seen.add(s.id);
      }
    }
    if(profile.id==='turismo' || profile.id==='artes'){
      const root='modules/turismo/assets/clouds/';
      const images={
        galeria:root+'parque.webp',plaza:root+'visita-exterior.webp',interior:root+'visita-interior.webp',
        retrato:cover,angel:'covers/artes.png',paisaje:'covers/artes-paisaje.png'
      };
      for(const item of profile.activities){
        if(item.feature && sceneFeatures?.[item.feature]===false)continue;
        const image=images[item.id] || (item.tool==='cloud' && root+'tours/'+item.sample+'-1.webp');
        if(!image)continue;
        add(item.id,item.title,item.detail||profile.name,()=>activity(profile,item),image);
        if(item.id==='angel')seen.add('original-photogrammetry');
        if(item.id==='galeria')seen.add('original-panoramastereo');
      }
    }
    for(const scene of scenes || []){
      if(seen.has(scene.id) || scene.public || scene.moduleId!==profile.sector || !validId.test(scene.id))continue;
      add(scene.id,scene.title,scene.category,'/play?libraryScene='+scene.id,scene.thumbnailURL||cover);
    }
    const categories=new Set([...library.children].map(child=>child.dataset.category));
    category.replaceChildren(new Option('Todas las categorías',''));
    for(const value of categories)category.add(new Option(value,value));
    category.hidden=library.childElementCount<7;
    byId('library-title').textContent=profile.id==='artes'?'Talleres y escenarios':profile.id==='turismo'?'Recorridos y escenarios':'Biblioteca de proyectos';
    byId('module-library').hidden=!library.childElementCount;
    byId('module-first').hidden=!!library.childElementCount || !!user;
    byId('filter-library').oninput();
    for (const field of form.querySelectorAll('label, input, fieldset'))field.hidden=!!(backend && !user);
    if (user) refreshStudio(profile);
    else if(!backend) refreshLocal();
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
    const row = {id:newId(), name:title, base:form.elements.base.value, moduleId:current.sector, created:Date.now()};
    try {
      if (backend) {
        if (!user.canEdit) return;
        // A one-use draft ties this explicit submission to this tab and account.
        sessionStorage.setItem('smarttwin:create:' + row.id, JSON.stringify({...row, user:user.id}));
        window.location.assign('/editor?crear=' + row.id);
      } else {
        localStorage.setItem(key(row.id), JSON.stringify(row));
        launch(current,row);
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
