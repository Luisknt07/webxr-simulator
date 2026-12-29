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

function card(parent, title, detail, action, image, symbol) {
  const item = document.createElement(typeof action === 'string' ? 'a' : 'button');
  if (typeof action === 'string') item.href = action;
  else { item.type = 'button'; item.onclick = action; }
  const icon = document.createElement('i'), label = document.createElement('span');
  icon.textContent = symbol || '◇';
  if (image) {
    const photo = document.createElement('img');
    photo.loading = 'lazy'; photo.alt = ''; photo.src = image;
    photo.onerror = () => photo.remove();
    icon.append(photo);
  }
  const name = document.createElement('strong'), note = document.createElement('small');
  name.textContent = title; note.textContent = detail;
  label.append(name, note); item.append(icon, label); parent.append(item);
  return item;
}

async function projects(path, signal) {
  const response = await fetch('/api/' + path, {credentials:'same-origin', cache:'no-store', signal});
  if (!response.ok) throw Error('No se pudo actualizar la lista de Studio.');
  return (await response.json()).projects;
}

export function mountModuleProjects({state, launch, activity, tool, preview, workspaceURL}) {
  const sheet = byId('module-home'), form = byId('project-creation'), name = byId('new-project-name');
  const saved = byId('saved-projects'), examples = byId('example-projects'), library = byId('library-cards');
  const status = byId('projects-status'), error = byId('project-error'), create = form.querySelector('button');
  let current, request;
  function filter(input, target) {
    const search = byId(input);
    search.oninput = () => {
      const q = normalize(search.value.trim());
      for (const row of target.children) row.hidden = !normalize(row.textContent).includes(q);
      const empty=target===saved?'projects-empty':'library-empty';
      byId(empty).hidden=!!target.querySelector(':scope > :not([hidden])');
    };
  }
  filter('filter-projects', saved);
  filter('filter-library', library);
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
          row.base === 'lobby' ? byId('module-photo').src : null, '□');
      }
      byId('user-projects').hidden = !saved.childElementCount;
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
        card(box, row.name, label + ' · Rev. ' + row.revision, target, null, index ? '◫' : '◇');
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
    status.textContent = results.some(r => r.status === 'rejected') ? 'No se pudieron consultar todos los proyectos. Vuelve a iniciar sesión en Studio.' : '';
  }
  function show(profile) {
    const {user, backend, scenes, sceneFeatures} = state();
    current = profile;
    const module = byId('explore-' + profile.id);
    document.querySelector('.welcome-content').hidden = true;
    sheet.hidden = false;
    sheet.style.setProperty('--accent',profile.accent);
    byId('module-photo').src = module.querySelector('img').src;
    byId('module-heading').textContent = profile.heading;
    byId('module-intro').textContent = profile.subtitle;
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
    examples.replaceChildren(); library.replaceChildren();
    if (profile.id === 'industria') {
      card(examples, 'Bodega', 'Logística y robótica', () => tool('warehouse'), preview('vr-robot-dispatch'));
      card(examples, 'Modo juego', 'CEDI y Smart Factory · Studio', () => tool('scenes'), null, '⚑');
    }
    if (profile.id === 'turismo') card(examples, 'Escáner 3D', 'Captura con la cámara', () => tool('scanner'), null, '◎');
    for (const item of profile.activities) {
      if (item.tool === 'warehouse' || item.feature && sceneFeatures?.[item.feature] === false) continue;
      card(examples, item.title, item.detail || profile.name, () => activity(profile,item),
        null, ({measure:'↔',web:'▣',board:'✎',canvas:'✎',study:'✎',surface:'◈',gallery:'◉',photos:'▧'})[item.tool]);
    }
    for (const scene of scenes || []) {
      if (scene.public || scene.moduleId !== profile.sector || !validId.test(scene.id)) continue;
      card(library, scene.title, scene.category, '/play?libraryScene=' + scene.id, scene.thumbnailURL);
    }
    byId('module-library').hidden = !library.childElementCount;
    byId('library-empty').hidden = true;
    for (const field of form.querySelectorAll('label, input, fieldset'))field.hidden=!!(backend && !user);
    if (user) refreshStudio(profile);
    else {
      if (!backend) refreshLocal();
      if (profile.id === 'industria') {
        status.textContent = 'Los estudios de Fundamentos, Aplicaciones avanzadas y CEDI se consultan con tu cuenta de Studio.';
      }
    }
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
