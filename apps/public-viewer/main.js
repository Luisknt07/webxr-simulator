import {publicProjects} from './ProjectPolicy.mjs';
import {lockReason} from '../../packages/project-model/shared/library-rules.mjs';
import {mountModuleProjects, localProject, localList} from './ModuleProjects.js';
import {lobbies} from '../../modules/lobbies.js';
import samples from '../../packages/project-model/shared/tour-samples.cjs';
import {mountGallery} from './Gallery.js';
import {PUBLIC_SCENE_ID, PUBLIC_SCENE_IDS, studyEntries} from './GalleryData.mjs';
import {createWelcomeNavigation} from './WelcomeNavigation.mjs';
import {connectExperienceHeader} from '../../packages/navigation-ui/ExperienceHeader.js';
import {setMenuActionLabel} from '../../packages/navigation-ui/ExperienceMenu.js';

const byId = id => document.getElementById(id);
const experienceHeader=connectExperienceHeader(document.querySelector('.viewer-header'),{
  brand:document.querySelector('.viewer-brand'),actions:document.querySelector('.header-actions'),
  controls:{home:'#home-link',scenes:'#back-scenes',rooms:'#rooms-access',overview:'#overview',xr:'#xr-action button',menu:'#viewer-menu-toggle',account:'#workspace-link'},
  passKey:code=>window.smartTwinViewer?.context.input?.isMovementKey(code),
  onInteract(){const c=window.smartTwinViewer?.context;c?.input?.reset();c?.desktopLook?.unlock();}
});
const configuration = window.SMARTTWIN_PUBLIC_VIEWER_CONFIG || {};
let activeBrowser = null, gallery = null, accessDialog = null, navigation = null, practiceURL = null;
let accountUserId = '', sceneFeatures = configuration.sceneFeatures || {};
const studies=studyEntries(configuration);
const playable=[...PUBLIC_SCENE_IDS,...studies.map(row=>row.id)];
let installed=configuration.modules;
const available=id=>!installed || installed.some(row=>row.lobby===id);
let projects, catalog, ensureProjects;
function catalogueFor(profile){
  return publicProjects(profile,catalog,studies);
}
function defaultLobby(profile){
  const rows=catalogueFor(profile);
  return rows.find(row=>row.template) || null;
}
function entry(profile,id,selection){
  const rows=catalogueFor(profile);
  const project=rows.find(row=>{
    if(selection && row.id!==selection.project)return false;
    const level=row.levels.find(l=>l.id===id);
    return level && !lockReason(row,level,selection?.inside);
  });
  if(!project)throw Error('Este nivel no está disponible. Accede desde la biblioteca de '+profile.name+'.');
  return project;
}
let loadingScene = null, warehouseFromLobby = false, warehouseOrigin;
async function travel(id, moduleId) {
  const ctx=activeBrowser?.context;
  if(!ctx || ctx.drivingVehicle || ctx.publicDialogOpen) return;
  ctx.desktopLook?.unlock();ctx.input.reset();
  try {
    const session=ctx.renderer.xr.getSession();
    if(session) await session.end();
    await ctx.workshop?.queue;
    if(activeBrowser?.context!==ctx)return;
    warehouseFromLobby=id==='vr-robot-dispatch';
    const project=ctx.hallModules?.project;
    if(warehouseFromLobby)warehouseOrigin={copy:ctx.lobbyCopy?.id,project:project?.id};
    const returning=moduleId==='industria' && id===PUBLIC_SCENE_ID;
    const copy=returning && warehouseOrigin?.copy && localProject(lobbies.find(p=>p.id===moduleId),warehouseOrigin.copy);
    const target=returning?warehouseOrigin?.project:project?.id;
    await navigation.changeDemo(id,moduleId,copy,target?{project:target,inside:!returning}:undefined);
  }catch{notice('No se pudo completar el traslado. Vuelve a intentarlo.');}
}
const captureSession = {};

async function fetchPublicScene(id, signal) {
  const path = 'projects/smarttwin/scenes/' + id + '.json';
  const url = new URL(configuration.sceneURLs?.[id] || path, document.baseURI);
  const expected = new URL(path, document.baseURI);
  if (url.origin !== expected.origin || url.pathname !== expected.pathname) throw new Error('Dirección de demostración no válida.');
  const response = await fetch(url.href, {signal, credentials: 'omit'});
  if (!response.ok) throw new Error('No se pudo cargar la demostración (' + response.status + ').');
  const snapshot = await response.json();
  if (snapshot?.project?.publicSceneId !== id) throw new Error('La escena recibida no coincide con la seleccionada.');
  return snapshot;
}

function accountURL() {
  const configured = configuration.workspaceURL || (configuration.apiOrigin ? new URL('login?next=%2Fplay', configuration.apiOrigin.replace(/\/?$/, '/')).href : configuration.backendAvailable === true ? new URL('/login?next=%2Fplay', document.baseURI).href : '');
  if (!configured) return null;
  const url = new URL(configured, document.baseURI);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:') || url.username || url.password) throw new Error('La dirección de acceso debe ser HTTPS y no incluir credenciales.');
  return url.href;
}

function notice(message) {
  const element = byId('viewer-notice'); element.textContent = message || ''; element.classList.toggle('visible', !!message);
  clearTimeout(notice.timer); if (message) notice.timer = setTimeout(() => element.classList.remove('visible'), 6500);
}

function openAccess(purpose) {
  const ctx = activeBrowser && activeBrowser.context;
  if (ctx) {ctx.publicDialogOpen = true; ctx.input.reset();}
  if (!accessDialog) {
    accessDialog = document.createElement('dialog'); accessDialog.className = 'viewer-access-dialog'; accessDialog.id = 'workspace-access'; accessDialog.setAttribute('aria-labelledby', 'workspace-access-title');
    const title = document.createElement('h2'); title.id = 'workspace-access-title'; title.textContent = 'Tu espacio de trabajo privado';
    const text = document.createElement('p'); text.textContent = 'La demostración está abierta a todos. Para explorar más escenarios, crear y guardar proyectos, abre el servidor privado de tu organización. Solicita la dirección a su administrador.';
    const close = document.createElement('button'); close.type = 'button'; close.textContent = 'Volver';
    accessDialog.append(title, text, close); document.body.appendChild(accessDialog);
    const release = () => {const current = activeBrowser && activeBrowser.context; if (current) {current.publicDialogOpen = false; current.input.reset();}};
    accessDialog.addEventListener('close', release); accessDialog.addEventListener('cancel', release);
    close.addEventListener('click', () => {if (accessDialog.close) accessDialog.close(); else accessDialog.removeAttribute('open'); release();});
  }
  accessDialog.querySelector('h2').textContent=purpose==='rooms'?'Sala grupal':'Tu espacio de trabajo privado';
  accessDialog.querySelector('p').textContent=purpose==='rooms'?'Crea una sesión o únete con un código desde el servidor de SMART-TWIN de tu institución. Abre su dirección e inicia sesión para compartir el escenario y conversar con tu grupo.':'La demostración está abierta a todos. Para explorar más escenarios, crear y guardar proyectos, abre el servidor privado de tu organización. Solicita la dirección a su administrador.';
  if (purpose === 'game') {
    accessDialog.querySelector('h2').textContent='Modo juego';
    accessDialog.querySelector('p').textContent='Entra a Studio con tu cuenta para practicar los procesos de CEDI y Smart Factory de Industria y logística.';
  }
  if (purpose === 'edit') {
    accessDialog.querySelector('h2').textContent = 'Editar escenario';
    accessDialog.querySelector('p').textContent = 'Abre el servidor de SMART-TWIN de tu organización e inicia sesión con una cuenta de edición. Con Editar escenario puedes abrir el original disponible en tu espacio.';
  }
  if (accessDialog.showModal) accessDialog.showModal(); else accessDialog.setAttribute('open', '');
}

function openEditor(sceneId) {
  const access = accountURL();
  if (!access) return openAccess('edit');
  const url = new URL('/editor', access);
  url.searchParams.set(PUBLIC_SCENE_IDS.includes(sceneId)?'scene':'libraryScene', sceneId);
  url.searchParams.set('editScene', '1');
  window.location.assign(url.href);
}

function demoPlayURL(base, id) {
  const url = new URL('/play', base);
  url.searchParams.set(PUBLIC_SCENE_IDS.includes(id)?'scene':'libraryScene', id);
  return url;
}

async function openRooms(id){
  const access=accountURL();
  const ctx=activeBrowser&&activeBrowser.context,session=ctx&&ctx.renderer.xr.getSession();
  if(ctx){ctx.input.reset();if(ctx.desktopLook)ctx.desktopLook.unlock();}
  if(session&&session.end)try{await session.end();}catch(_){notice('Sal de RV antes de abrir la sala grupal.');return;}
  if(!access){openAccess('rooms');return;}
  const target=demoPlayURL(access,id);target.searchParams.set('panel','rooms');
  if(id===PUBLIC_SCENE_ID && ctx?.hallModules?.profile)target.searchParams.set('lobby',ctx.hallModules.profile.id);
  if(ctx?.hallModules?.project?.id==='museo')target.searchParams.set('museum','1');
  window.location.assign(target.href);
}
byId('rooms-access').addEventListener('click',()=>openRooms(activeBrowser?.context.publicSceneId || PUBLIC_SCENE_ID));

function selectedTour(){
  const key=new URLSearchParams(window.location.search).get('recorrido');
  return samples.tours.find(t=>t.slug===key);
}

function clearTourLink(){
  if(!selectedTour())return;
  const clean=new URL(window.location.href);
  clean.searchParams.delete('recorrido');
  window.history.replaceState(window.history.state,'',clean);
}

function showTours(screen){
  for (const row of lobbies) {
    const link=byId('explore-'+row.id);
    if(link)link.hidden=!available(row.id) || !!row.feature && sceneFeatures[row.feature]===false;
  }
  byId('standard-hall').hidden=installed?.length===0;
  const count=lobbies.filter(row=>!byId('explore-'+row.id).hidden).length;
  byId('no-modules').hidden=count>0;
  document.querySelector('.welcome-demos').setAttribute('data-count',count);
  const host=document.querySelector('#'+screen+' .tour-picks');
  if(!host)return;
  host.hidden=!available('turismo') || sceneFeatures?.tour360===false;
  if(host.hidden||host.childElementCount)return;
  const heading=document.createElement('h2');heading.textContent='Recorridos 3D';host.append(heading);
  const detail=document.createElement('small');detail.textContent='360° · Vídeo · Audioguía';heading.append(detail);
  for(const t of samples.tours){
    const link=document.createElement('a'),img=document.createElement('img');
    const title=document.createElement('strong'),description=document.createElement('span');
    link.href='?recorrido='+t.slug+'#demostracion';link.dataset.tour=t.slug;
    img.alt='';img.loading='lazy';img.decoding='async';img.src=t.poster;
    title.textContent=t.title;description.textContent=t.subtitle;
    link.addEventListener('click',event=>{
      if (!captureSession.current?.capture.getState().recording || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return;
      // Preserve the active encoder instead of navigating to a new document.
      event.preventDefault();
      navigation.openDemo(PUBLIC_SCENE_ID).then(opened=>{
        if (opened) activeBrowser?.context.openCloudTour?.(t.slug);
      }).catch(fail);
    });
    link.append(img,title,description);host.append(link);
  }
}

async function start(isCurrent, id = PUBLIC_SCENE_ID, profile, local, standard=false, selection) {
  if(id==='vr-robot-dispatch'){
    byId('loading-title').textContent='Preparando Bodega Industrial';
    byId('loading-detail').textContent='Cargando las líneas de transporte, los robots y la simulación.';
  }
  if (!playable.includes(id)) throw new Error('Esta demostración no está publicada.');
  await gallery.ready;
  if (!isCurrent()) return null;
  if(!standard && !profile && id===PUBLIC_SCENE_ID && !available('turismo')) profile=lobbies.find(row=>available(row.id));
  if(profile && !available(profile.id) || id!==PUBLIC_SCENE_ID && !available('industria') || id===PUBLIC_SCENE_ID && !profile && !standard && !available('turismo'))
    throw Error('El módulo no está disponible en esta instalación.');
  if(profile?.feature && sceneFeatures[profile.feature]===false) throw Error('Este módulo está desactivado en esta instalación.');
  const industry=lobbies.find(p=>p.id==='industria');
  const selected=profile && !local ? entry(profile,selection?.level || 'lobby',selection) : null;
  if(id!==PUBLIC_SCENE_ID && industry && catalog && (catalog.projectLibraries?.industria || !catalog.backend && typeof localStorage!=='undefined'))
    entry(industry,id,selection);
  const tourRequested=available('turismo') && !profile && id===PUBLIC_SCENE_ID && sceneFeatures.tour360!==false && selectedTour();
  if (accountUserId && !standard && !tourRequested && !profile && !warehouseFromLobby) {
    // The workspace player and editor resolve the same account original. It can
    // contain assets that the static viewer is deliberately unable to render.
    window.location.replace(demoPlayURL(document.baseURI, id).href);
    return null;
  }
  // Tours also use the bundled public snapshot when signed in. Start loading
  // in parallel and avoid allocating a WebGL context after cancellation.
  const controller = new AbortController();
  loadingScene = controller;
  try {
    const [{startDemo,visitLinkedTour}, snapshot] = await Promise.all([
      id === 'original-hall'
        ? import(/* webpackChunkName: "museum-scene" */ './MuseumScene.js')
        : import(/* webpackChunkName: "demo-scene" */ './DemoScene.js'),
      fetchPublicScene(id, controller.signal)
    ]);
    if (!isCurrent()) return null;
    if(tourRequested && visitLinkedTour){
      await visitLinkedTour({tour:tourRequested, snapshot, sceneFeatures, notice, signal:controller.signal});
      if(!isCurrent())return null;
      clearTourLink();
    }
    return await startDemo({configuration, snapshot, notice, profile, library:selected, travel, local, warehouseFromLobby, openRooms: () => openRooms(id), openEditor, getVoiceUserId: () => accountUserId, onBrowser(browser) {
      browser.context.installedModules=installed;
      browser.context.libraryProject=selected;
      browser.context.defaultLobby=defaultLobby;
      browser.context.switchLibrary=p=>navigation.changeDemo(PUBLIC_SCENE_ID,p?.id,undefined,p && {project:defaultLobby(p)?.id});
      browser.context.openProjectLevels=(profile,row,choose)=>{
        const picker=byId('level-picker'),ctx=browser.context;
        ctx.publicDialogOpen=true;
        const release=()=>{
          // The selected level may open another dialog before the queued close event.
          picker.removeEventListener('close',release);
          ctx.publicDialogOpen=false;
          ctx.input.reset();
        };
        picker.addEventListener('close',release,{once:true});
        ensureProjects().openLevels(row,profile,(next,level)=>{
          if(level)release();
          choose(next,level);
        });
      };
      if(local && !catalog.backend){
        browser.context.lobbyCopy=local;
        browser.context.lobbyProjects=localList;
        browser.context.openLobbyProject=(source,target)=>{
          if(!localProject(source,target) || target===local.id)return false;
          window.location.hash='#proyectos/'+source.id+'/'+target;
          return true;
        };
      }
      browser.context.openModuleTool=tool=>{
        if(captureSession.current?.capture.getState().recording)return notice('Detén la grabación antes de cambiar de herramienta.');
        if(tool==='game')return practiceURL?window.location.assign(practiceURL):openAccess('game');
        if(tool==='scanner')window.location.hash='#escaner';
      };
      browser.context.sceneFeaturePolicy = sceneFeatures;
      browser.context.publicSceneId = id;
      browser.context.publicCaptureSession = captureSession;
      activeBrowser = browser;
      return () => {if (activeBrowser === browser) activeBrowser = null;};
    }});
  } finally {
    controller.abort();
    if (loadingScene === controller) loadingScene = null;
  }
}

function fail(error) {
  byId('loading').hidden = true;
  notice(error && error.message || 'No se pudo completar la acción. Vuelve a intentarlo.');
  console.error('Public viewer:', error);
}
byId('retry').addEventListener('click', () => window.location.reload());
try {
  const workspaceURL = accountURL();
  practiceURL=workspaceURL;
  const accessLinks = [byId('workspace-link')];
  accessLinks.forEach(link => {link.href = workspaceURL || '#workspace-access'; if (!workspaceURL) link.addEventListener('click', event => {event.preventDefault(); openAccess();});});
  const editorLink = byId('editor-access');
  if(workspaceURL){const target=new URL(workspaceURL);target.pathname='/login';target.search='?next=%2Feditor';target.hash='';editorLink.href=target.href;}
  else editorLink.addEventListener('click',event=>{event.preventDefault();openAccess();});
  gallery = mountGallery({document, configuration, baseURI: document.baseURI, fetcher: (url, options) => fetch(url, options), workspaceURL, onAccess: openAccess,
    onStateChange(state) {
      catalog=state;
      installed=state.modules || configuration.modules;
      sceneFeatures = {...(state.sceneFeatures || configuration.sceneFeatures || {}),...(!available('turismo')?{tour360:false}:{})};
      if(navigation)showTours(navigation.getStats().screen);
      accountUserId = state.backend && state.user ? state.user.id : '';
      const target = state.user && state.backend ? new URL('/play', document.baseURI).href : workspaceURL || '#workspace-access';
      practiceURL=state.backend?target:workspaceURL;
      accessLinks.forEach(link => {link.href = target;});
      if(state.user&&state.backend)editorLink.href=new URL('/editor',document.baseURI).href;
      byId('workspace-link').textContent = state.user ? 'Mi espacio ↗' : workspaceURL ? 'Iniciar sesión ↗' : 'Acceder al espacio ↗';
      setMenuActionLabel(byId('menu-account'),state.user?'Mi espacio':workspaceURL?'Iniciar sesión':'Mi espacio');
    },
    async onStart(scene) {return navigation.openDemo(scene.id);}});
  navigation = createWelcomeNavigation({
    demoIds: playable,
    showScreen(screen, {loading}) {
      projects?.hide();
      if (screen==='demo' || window.location.hash==='#inicio') projectHash=null;
      document.querySelector('.viewer-header').dataset.screen=screen;
      if(screen!=='demo'){
        warehouseFromLobby=false;
        warehouseOrigin=null;
        clearTourLink();
        showTours(screen);
      }
      gallery.hide(); byId('welcome').hidden = screen !== 'welcome';
      document.body.classList.remove('welcome-open', 'gallery-open', 'scene-active', 'ready', 'driving', 'immersive');
      byId('loading').hidden = !loading; byId('loading').classList.remove('failed'); byId('retry').hidden = true;
      if (screen === 'welcome') document.body.classList.add('welcome-open');
      else if (screen === 'gallery') gallery.show({focus: false});
      else {document.body.classList.add('scene-active'); if (!loading) document.body.classList.add('ready');}
    },
    startDemo: start,
    async stopDemo() {
      if (loadingScene) loadingScene.abort();
      const browser = activeBrowser;
      if (browser) {
        captureSession.current?.leaveScene();
        await browser.dispose();
      }
      window.smartTwinViewer = null;
    },
    writeHistory(hash, mode) {if (window.location.hash !== hash) window.history[mode === 'replace' ? 'replaceState' : 'pushState']({screen: hash}, '', hash);},
    focusScreen(screen) {byId(screen === 'welcome' ? 'welcome-title' : screen === 'gallery' ? 'gallery-title' : 'overview').focus({preventScroll: true});},
    onFailure(error) {gallery.setStatus(error && error.message || 'No se pudo abrir la demostración. Vuelve a intentarlo.');}
  });
  window.smartTwinGallery = Object.freeze({getStats: () => ({...gallery.getStats(), screen: navigation.getStats().screen}), ready: gallery.ready});
  const follow = action => Promise.resolve(action()).catch(fail);
  const options=byId('sector-options');
  const closeOptions=()=>{if(options.open)options.close();};
  let chosen;
  const launch = (profile,local,row) => follow(()=>navigation.openDemo(PUBLIC_SCENE_ID,profile.id,local,row && {project:row.id}));
  function activity(profile,item,row){
    return follow(async()=>{
      closeOptions();
      if(await navigation.openDemo(PUBLIC_SCENE_ID,profile.id,undefined,row && {project:row.id,level:item.id})){
        await activeBrowser?.context.hallModules?.visit(item.id);
      }
    });
  }
  ensureProjects = () => projects ||= mountModuleProjects({
      state:()=>catalog, workspaceURL, launch, activity, studies,
      study:(id,row)=>follow(()=>navigation.openDemo(id,undefined,undefined,{project:row.id})),
      tool:(id,row)=>{
        if(id!=='warehouse')return byId('explore-'+id).click();
        warehouseFromLobby=!!row.template;
        warehouseOrigin={project:row.template?row.id:undefined};
        return follow(()=>navigation.openDemo('vr-robot-dispatch',undefined,undefined,{project:row.id}));
      },
      preview:id=>'projects/smarttwin/previews/'+id+'.png?v='+(configuration.previewVersions?.[id]||'1')
    });
  function projectPage(profile) {
    ensureProjects().show(profile);
  }
  function openOptions(profile) {
    chosen=profile;
    byId('sector-title').textContent=profile?.heading || 'Cómo empezar';
    byId('sector-guide').textContent=profile?.subtitle || 'Puedes explorar las salas sin iniciar sesión.';
    byId('welcome-steps').hidden=!!profile;
    byId('sector-start').hidden=!profile;
    for(const group of options.querySelectorAll('[data-tools]'))group.hidden=group.dataset.tools!==profile?.id;
    const list=byId('sector-activities');
    list.replaceChildren();
    const managed=profile && catalogueFor(profile).every(row=>row.mode);
    byId('enter-lobby').textContent=managed?'Ver proyectos':'Entrar al lobby';
    if(managed)for(const group of options.querySelectorAll('[data-tools]'))group.hidden=true;
    for(const item of managed?[]:profile?.activities || []){
      if(item.tool==='warehouse' || item.feature && sceneFeatures[item.feature]===false)continue;
      const link=document.createElement('button');
      link.type='button';
      link.textContent=item.title;
      if(item.detail){
        const detail=document.createElement('small');
        detail.textContent=item.detail;
        link.append(detail);
      }
      link.dataset.activity=item.id;
      link.onclick=()=>activity(profile,item);
      list.append(link);
    }
    options.showModal();
  }
  options.addEventListener('click',event=>{
    if(event.target!==options)return;
    const rect=options.getBoundingClientRect();
    if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)closeOptions();
  });
  byId('welcome-help').addEventListener('click',()=>openOptions());
  byId('standard-hall').addEventListener('click',()=>follow(()=>navigation.standard()));
  byId('enter-lobby').addEventListener('click',()=>{closeOptions();
    if(catalogueFor(chosen).every(row=>row.mode)){window.location.hash='#proyectos/'+chosen.id;return;}
    return launch(chosen);
  });
  for(const profile of lobbies){
    const button=byId('explore-'+profile.id);
    button.addEventListener('click',()=>{window.location.hash='#proyectos/'+profile.id;});
    button.parentElement?.querySelector('.sector-more')?.addEventListener('click',()=>openOptions(profile));
  }
  byId('explore-scanner').addEventListener('click',closeOptions);
  byId('explore-demo').addEventListener('click',()=>{closeOptions();return follow(()=>navigation.openDemo());});
  byId('explore-warehouse').addEventListener('click',()=>{
    closeOptions();
    warehouseFromLobby=true;
    warehouseOrigin=undefined;
    return follow(()=>navigation.openDemo('vr-robot-dispatch'));
  });
  byId('demo-gallery').addEventListener('click', () => follow(() => navigation.gallery()));
  byId('explore-scenes').addEventListener('click',()=>{
    closeOptions();
    if(practiceURL)window.location.assign(practiceURL);
    else openAccess('game');
  });
  byId('back-scenes').addEventListener('click', () => follow(() => navigation.gallery()));
  byId('home-link').addEventListener('click', () => follow(() => navigation.home()));
  const brand = document.querySelector('.viewer-brand');
  if (brand) brand.addEventListener('click', event => {event.preventDefault(); follow(() => navigation.home());});
  // The Tourism scanner owns the camera after leaving WebGL. Never resolve it as a Studio
  // project, even with an active session or on a direct GitHub Pages link.
  let scanner, scannerModule, projectHash;
  function closeScanner() {
    scanner?.abort();
    scanner = null;
  }
  async function route(initial) {
    closeOptions();
    if(initial){
      const returned=new URL(window.location.href);
      const module=returned.searchParams.get('modulo');
      if(!returned.hash && module && lobbies.some(item=>item.id===module)){
        returned.searchParams.delete('modulo');
        returned.hash='#proyectos/'+module;
        window.history.replaceState(null,'',returned.href);
      }
    }
    const hash = window.location.hash;
    const match=/^#proyectos\/([a-z]+)(?:\/([a-f0-9]{32}))?$/.exec(hash);
    if(match){
      if(projectHash===hash)return;
      projectHash=hash;
      closeScanner();
      await gallery.ready;
      if(window.location.hash!==hash)return;
      const profile=lobbies.find(row=>row.id===match[1] && available(row.id) && (!row.feature || sceneFeatures[row.feature]!==false));
      if(!profile)return navigation.home({history:'replace'});
      const local=match[2] && !catalog.backend && localProject(profile,match[2]);
      if(local){
        // A portal and the browser Back button both reload the addressed copy.
        if(!initial && !await navigation.home({history:'none'}))return;
        if(window.location.hash===hash)return launch(profile,local);
        return;
      }
      if(match[2])window.history.replaceState(null,'','#proyectos/'+profile.id);
      if(await navigation.home({history:'none'}) && window.location.hash==='#proyectos/'+profile.id){
        projectPage(profile);
        if(match[2] && !local)notice('Esta copia solo está disponible en el navegador donde se creó.');
      }
      return;
    }
    projectHash=null;
    if (hash !== '#escaner') {
      closeScanner();
      return initial ? navigation.initial(hash) : navigation.restore(hash);
    }
    await gallery.ready;
    if(window.location.hash!==hash)return;
    if(!available('turismo') || sceneFeatures.tour360===false)return navigation.home({history:'replace'});
    if (scanner) return; // popstate and hashchange can describe the same visit
    scannerModule=projects?.current?.id;
    const fromLobby=activeBrowser?.context.hallModules?.profile?.id==='turismo';
    const session = scanner = new AbortController();
    const exit = () => {
      if (session.signal.aborted) return;
      closeScanner();
      if(scannerModule==='turismo'){
        window.history.replaceState(null,'','#proyectos/turismo');
        return follow(()=>route(false));
      }
      if(fromLobby){
        window.history.replaceState(window.history.state,'','#demostracion/turismo');
        follow(()=>navigation.openDemo(PUBLIC_SCENE_ID,'turismo'));
      }
      else follow(async()=>{
        if(await navigation.home({history:'replace'})){
          byId('explore-turismo').focus({preventScroll:true});
          openOptions(lobbies.find(row=>row.id==='turismo'));
        }
      });
    };
    try {
      await navigation.home({history: 'none'});
      if (session.signal.aborted) return;
      const {openScanner} = await import(/* webpackChunkName: "camera-scanner" */ './Scanner.js');
      if (!session.signal.aborted) await openScanner(session.signal, exit);
    } catch (error) {
      if (!session.signal.aborted) {exit(); throw error;}
    }
  }
  const restore = () => follow(() => route(false));
  window.addEventListener('popstate', restore); window.addEventListener('hashchange', restore);
  window.addEventListener('pagehide', closeScanner);
  window.addEventListener('pageshow', event => {if (event.persisted && window.location.hash === '#escaner') restore();});
  follow(() => route(true));
  window.addEventListener('pagehide', event => {if (!event.persisted) {captureSession.current?.dispose();experienceHeader.dispose();navigation.dispose().catch(() => {}); gallery.dispose(); if (accessDialog) accessDialog.remove();}}, {once: true});
} catch (error) {fail(error);}
