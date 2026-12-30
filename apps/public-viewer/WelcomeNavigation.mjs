import {hallId, lobbies, lobbyFor} from '../../modules/lobbies.js';

export function lobbyPath(id,project){
  const scoped=project?.startsWith('p-') || (id==='turismo' && ['museo','egipto'].includes(project));
  return '#demostracion/'+id+(scoped?'/'+project:'');
}

const HASHES = Object.freeze({welcome: '#inicio', gallery: '#escenarios', demo: '#demostracion'});

/** A history traversal restores the catalogue without restarting the GPU.
 * Only an exact public deep link on initial load can request a demo. */
export function screenFromHash(hash) {
  if (hash === HASHES.gallery || hash === HASHES.demo) return 'gallery';
  return 'welcome';
}

export function createWelcomeNavigation({demoIds = ['primary'], showScreen, startDemo, stopDemo, writeHistory, focusScreen = () => {}, onFailure = () => {}}) {
  // Resolve links against the curated list. Never use a URL fragment as a file path.
  const demoHash = id => id === demoIds[0] ? HASHES.demo : HASHES.demo + '/' + id;
  const routes = new Map(demoIds.map(id => [demoHash(id), id]));
  if (demoIds.includes(hallId)) {
    routes.set(HASHES.demo+'/principal',hallId);
    for (const profile of lobbies) routes.set(HASHES.demo+'/'+profile.id, hallId);
  }
  let screen = 'welcome', loading = false, pending = false, sequence = 0, closed = false, teardown = null;
  const history = (name, mode) => {if (mode !== 'none') writeHistory(HASHES[name], mode);};
  const current = token => !closed && token === sequence;
  function stop() {
    // A browser history traversal may emit both popstate and hashchange. Both
    // callers must wait for the same XR/GPU cleanup before another launch.
    if (!teardown) {
      const operation = Promise.resolve().then(stopDemo); teardown = operation;
      const clear = () => {if (teardown === operation) teardown = null;}; operation.then(clear, clear);
    }
    return teardown;
  }
  async function show(name, options = {}) {
    if (closed) return false;
    name = name === 'gallery' ? 'gallery' : 'welcome';
    const token = ++sequence; screen = name; loading = false;
    history(name, options.history || 'push'); showScreen(name, {loading: false});
    await stop();
    if (current(token)) focusScreen(name);
    return current(token);
  }
  async function launch(id, moduleId, replace, project, standard=false, selection) {
    if (closed || pending || (!replace && screen === 'demo') || !demoIds.includes(id)) return false;
    const profile = id === hallId && lobbyFor(moduleId);
    if (moduleId && !profile) return false;
    pending = true; const token = ++sequence; screen = 'demo'; loading = true;
    writeHistory(standard ? HASHES.demo+'/principal' : project && profile ? '#proyectos/'+profile.id+'/'+project.id : profile ? lobbyPath(profile.id,selection?.project) : demoHash(id), replace ? 'replace' : 'push'); showScreen('demo', {loading: true});
    try {
      await stop(); if (!current(token)) return false;
      const handle = await startDemo(() => current(token), id, profile || undefined, project, standard, selection);
      if (!current(token)) {if (handle && typeof handle.dispose === 'function') await handle.dispose(); return false;}
      if (!handle) return false;
      loading = false; showScreen('demo', {loading: false}); focusScreen('demo'); return true;
    } catch (error) {
      if (current(token)) {await show('gallery', {history: 'replace'}); onFailure(error);}
      return false;
    } finally {pending = false;}
  }
  function restore(hash) {
    if (routes.has(hash)) return show('gallery', {history: 'replace'});
    return show(screenFromHash(hash), {history: Object.values(HASHES).includes(hash) ? 'none' : 'replace'});
  }
  return Object.freeze({
    home: options => show('welcome', options),
    gallery: options => show('gallery', options),
    standard: () => launch(hallId,undefined,false,undefined,true),
    openDemo: (id=demoIds[0],moduleId,project,selection) => launch(id,moduleId,false,project,false,selection),
    changeDemo: (id,moduleId,project,selection) => screen==='demo' ? launch(id,moduleId,true,project,false,selection) : Promise.resolve(false),
    initial(hash) {
      const tourism=/^#demostracion\/turismo\/(museo|egipto)$/.exec(hash);
      if(tourism && routes.has('#demostracion/turismo'))
        return launch(hallId,'turismo',false,undefined,false,{project:tourism[1]});
      const custom=/^#demostracion\/([a-z]+)\/(p-[a-f0-9-]{36})$/.exec(hash);
      if(custom && routes.has(HASHES.demo+'/'+custom[1]))return launch(hallId,custom[1],false,undefined,false,{project:custom[2]});
      if(!routes.has(hash)) return restore(hash);
      const profile=lobbies.find(item=>hash===HASHES.demo+'/'+item.id);
      return launch(routes.get(hash),profile?.id,false,undefined,hash===HASHES.demo+'/principal');
    },
    restore,
    getStats: () => ({screen, loading, pending, closed}),
    async dispose() {if (closed) return; closed = true; sequence++; loading = false; await stop();}
  });
}
