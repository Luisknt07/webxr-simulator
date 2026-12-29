import {publicSceneEntry, filterSceneEntries, DIFFICULTY_LABELS, MODE_LABELS} from '../../projects/smarttwin/SceneLibraryMetadata.mjs';
import publicExamples from '../../projects/smarttwin/public-scenes.js';
export {filterSceneEntries, DIFFICULTY_LABELS, MODE_LABELS};
export const PUBLIC_SCENE_IDS = publicExamples.PUBLIC_DEMO_IDS;
export const PUBLIC_SCENE_ID = PUBLIC_SCENE_IDS[0];

// Featured gallery and module studies share the player, but only approved,
// bundled industrial projects can be opened directly from a URL.
import studyIds from '../../modules/logistica-industrial/projects/public-studies.cjs';
export function studyEntries(configuration) {
  return (configuration.industrialStudies || []).filter(row=>studyIds.includes(row.id) &&
    !PUBLIC_SCENE_IDS.includes(row.id) && configuration.sceneURLs?.[row.id]);
}
const identifier = /^[a-z0-9][a-z0-9-]{0,79}$/;
const text = (value, fallback, length = 160) => typeof value === 'string' && value.trim() ? value.trim().slice(0, length) : fallback;

function galleryEntry(row) {
  const view = publicSceneEntry(row, row.included === true), open = PUBLIC_SCENE_IDS.includes(row.id);
  return {id: view.id, moduleId:row.moduleId, name: view.title, title: view.title, category: view.category, collection: view.category, description: view.description,
    objective: view.objective, tasks: view.tasks, difficulty: view.difficulty, mode: view.mode, searchable: view.searchable,
    included: row.included === true, original: row.original === true, templateId: typeof row.templateId === 'string' ? row.templateId.slice(0, 80) : '', public: open,
    thumbnailURL: view.thumbnail ? (open ? 'projects/smarttwin/previews/' : '/workspace/projects/smarttwin/previews/') + row.id + '.png' : null};
}
export const PUBLIC_SCENES = Object.freeze(publicExamples.PUBLIC_DEMOS.map(scene => Object.freeze(galleryEntry({
  roomId: 'hall', ...scene, collection: 'Demostración pública', included: true, public: true
}))));
export const PUBLIC_SCENE = PUBLIC_SCENES[0];

export function backendOrigin(configuration, baseURI) {
  if (configuration.backendAvailable !== true) return null;
  try {
    const page = new URL(baseURI), backend = new URL(configuration.apiOrigin || page.origin, page);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(backend.hostname);
    if (backend.origin !== page.origin || backend.username || backend.password || backend.protocol !== 'https:' && !(local && backend.protocol === 'http:')) return null;
    return backend.origin;
  } catch (_) {return null;}
}

export function sceneEntries(catalog, authenticated = false) {
  const scenes = PUBLIC_SCENES.map(scene => ({...scene}));
  if (!authenticated) return scenes;
  const rows = Array.isArray(catalog?.scenes) ? catalog.scenes : [], seen = new Set(PUBLIC_SCENE_IDS);
  for (const row of rows.slice(0, 128)) {
    if (!row || typeof row.id !== 'string' || !identifier.test(row.id) || seen.has(row.id)) continue;
    seen.add(row.id);
    scenes.push(galleryEntry(row));
  }
  // Match the in-world menu's source/category order. Alphabetical sorting puts
  // “Giro” before “Transferencia” and changes the compact lessons' progression.
  return scenes.slice(0, 128);
}

/** Pages never probes APIs. A server explicitly advertises a same-origin API;
 * only a confirmed session may request its authenticated scene catalogue. */
export async function loadGallery({configuration = {}, baseURI, fetcher, signal} = {}) {
  function visible(scenes,modules){
    if(!Array.isArray(modules))return scenes;
    const filtered=scenes.filter(scene=>scene.id===PUBLIC_SCENE_ID?modules.length:modules.some(row=>row.scenes?.includes(scene.id)));
    if(modules.some(row=>row.lobby==='turismo'))return filtered;
    return filtered.map(scene=>{
      if(scene.id!==PUBLIC_SCENE_ID)return scene;
      const {name,summary}=modules[0],title='Sala de '+name;
      return {...scene,name:title,title,category:name,collection:name,description:summary,
        objective:'Explora las estaciones del módulo.',tasks:['Elige una esfera para empezar.'],searchable:title+' '+summary};
    });
  }
  const origin = backendOrigin(configuration, baseURI), fallback = {scenes: visible(sceneEntries(),configuration.modules), user: null, backend: !!origin, unavailable: false};
  if (!origin) return fallback;
  let account = null;
  try {
    const options = {credentials: 'same-origin', cache: 'no-store', signal};
    const response = await fetcher(origin + '/api/studio/me', options);
    if (!response.ok) return {...fallback, unavailable: true};
    const profile = await response.json(), user = profile && profile.user;
    if(Array.isArray(profile?.capabilities?.modules)){
      fallback.modules=profile.capabilities.modules;
      fallback.scenes=visible(fallback.scenes,fallback.modules);
    }
    if (profile?.capabilities?.projectLibraries) fallback.projectLibraries = profile.capabilities.projectLibraries;
    if (profile?.capabilities?.sceneFeatures) fallback.sceneFeatures = profile.capabilities.sceneFeatures;
    if (!user || typeof user.id !== 'string' || !user.id) return fallback;
    account = {id: user.id, canEdit: !!user.permissions?.editor, name: text(user.displayName, text(user.username, 'Tu cuenta'), 80)};
    const catalogResponse = await fetcher(origin + '/api/library/scenes', options);
    if (!catalogResponse.ok) return {...fallback, user: account, unavailable: true};
    return {...fallback, scenes: visible(sceneEntries(await catalogResponse.json(), true),fallback.modules), user: account, backend: true, unavailable: false};
  } catch (error) {
    if (signal && signal.aborted) throw error;
    return {...fallback, user: account, unavailable: true};
  }
}

export function sceneURL(scene, origin, authenticated = false) {
  if (!scene || !identifier.test(scene.id)) throw new Error('El escenario no es válido.');
  if (PUBLIC_SCENE_IDS.includes(scene.id)) return null;
  if (!origin) throw new Error('Inicia sesión para abrir este escenario.');
  const url = new URL('/editor', origin); url.searchParams.set('libraryScene', scene.id); return url.href;
}
