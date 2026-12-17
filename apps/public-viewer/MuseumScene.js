import * as THREE from 'three';
import {System, World} from 'ecsy';
import {createBrowserHost} from '../../packages/render-three/BrowserHost.js';
import {loadAssets} from '../../packages/render-three/src/assetManager.js';
import {shaders} from '../../packages/render-three/src/shaders.js';
import RoomAssets from '../../packages/render-three/src/RoomAssets.js';
import CollisionWorld from '../../packages/render-three/src/CollisionWorld.js';
import bindDesktopPanelPointer from '../../packages/render-three/src/DesktopPanelPointer.cjs';
import {Text, Object3D} from '../../packages/render-three/ecs/components/index.js';
import {AreaCheckerSystem} from '../../packages/render-three/ecs/systems/AreaCheckerSystem.js';
import {ControllersSystem} from '../../packages/render-three/ecs/systems/ControllersSystem.js';
import TransformSystem from '../../packages/render-three/ecs/systems/TransformSystem.js';
import HierarchySystem from '../../packages/render-three/ecs/systems/HierarchySystem.js';
import SystemsGroup from '../../packages/render-three/ecs/systems/SystemsGroup.js';
import catalog from '../../modules/turismo/functions/museo/assets.js';
import museum from '../../modules/turismo/functions/museo/public-assets.cjs';
import * as hall from '../../modules/turismo/functions/museo/rooms/Hall.js';
import * as sound from '../../modules/turismo/functions/museo/rooms/Sound.js';
import * as photo from '../../modules/turismo/functions/museo/rooms/PhotogrammetryObject.js';
import * as vertigo from '../../modules/turismo/functions/museo/rooms/Vertigo.js';
import * as stereo from '../../modules/turismo/functions/museo/rooms/PanoramaStereo.js';
import * as panorama from '../../modules/turismo/functions/museo/rooms/Panorama.js';
import {mountTourShortcuts} from '../../packages/navigation-ui/ExperienceMenu.js';
import {installNativeBehaviorAdapters} from '../../packages/tools/editor/src/NativeBehaviorAdapters.js';
import surfaces from '../../packages/tools/collaboration/shared/workshop-surfaces.cjs';
import gallery from '../../packages/project-model/shared/original-gallery.cjs';
import {mountPublicWorkshop} from './PublicWorkshop.js';
import XRAccessDialog from './XRAccessDialog.js';

const byId = id => document.getElementById(id);
const rooms = [hall, sound, photo, vertigo, stereo, ...Array(5).fill(panorama)];
const names = ['hall','sound','photogrammetry','vertigo','panoramastereo',...Array.from({length:5},(_,i)=>'panorama'+(i+1))];
const entry = [[-1.65,3.4,-.36], [.4,3,Math.PI], [1.5,0,Math.PI/2], [0,0,0]];
const bounds = [null,[-3,3,-3,4],[-3,3,-3,3],[-1.5,1.5,-2,2]];

const stations = [
  ...gallery.workshopStations(),
  {id:'paint', label:'Pintar muro', position:[-.45,1.65,6.696], yaw:Math.PI, distance:.7},
  // Midpoint of the slanted left mallet shaft, above the rim of the stand.
  {id:'music', label:'Xilófono', position:[1.706,.99,-2.018], yaw:-Math.PI/2, distance:1.15}
];

function mountPaintControls(browser) {
  const ctx = browser.context, area = ctx.editorGraffitiArea, spray = ctx.raycontrol.states.graffiti;
  const palette = document.createElement('div');
  palette.className = 'museum-paint';
  palette.hidden = true;
  palette.setAttribute('role','group');
  palette.setAttribute('aria-label','Color del aerosol');
  const colors = {'Azul':'#1268b5','Coral':'#dc4148','Verde':'#128461','Violeta':'#994ac4','Negro':'#162731','Blanco':'#ffffff'};
  for (const [name,color] of Object.entries(colors)) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.style.backgroundColor = color;
    swatch.title = name;
    swatch.setAttribute('aria-label',name);
    swatch.setAttribute('aria-pressed',String(name === 'Azul'));
    swatch.onclick = () => {
      const {r,g,b} = new THREE.Color(color);
      area.setColor({r:Math.round(255*r),g:Math.round(255*g),b:Math.round(255*b)});
      for (const button of palette.children) button.setAttribute('aria-pressed',String(button === swatch));
    };
    palette.appendChild(swatch);
  }
  document.body.appendChild(palette);
  const wall = {
    planes:[area.wall],
    get active() {return !ctx.room && !ctx.vrMode && !ctx.publicDialogOpen && !ctx.workshopToolActive && ctx.raycontrol.currentStates.includes(spray);}
  };
  const inRange = hit => hit?.distance < 1;
  const unbind = bindDesktopPanelPointer(ctx,[wall],(_,hit)=>inRange(hit),{
    whenLocked:true,
    stroke(_,hit,controller) {
      spray.onSelectStart(hit,controller);
      return {
        move:point=>inRange(point) ? spray.onHover(point,true,controller) : spray.onHoverLeave(),
        end:()=>spray.onSelectEnd()
      };
    }
  });
  browser.onDispose(()=>{unbind?.();palette.remove();});
  return (active = true) => {
    const target = ctx.desktopControllerData.currentIntersection;
    palette.hidden = !(active && wall.active && target?.state === spray && inRange(target.intersection));
  };
}

function mountHallTools(browser, options) {
  const ctx = browser.context, root = ctx.editorRoots.hall, signs = [], messages = [];
  const updatePaint = mountPaintControls(browser);
  // Only activate the two native display adapters. The full editor runtime
  // would pull industrial equipment and its CAD assets into the museum.
  installNativeBehaviorAdapters(ctx);
  root.traverse(node => {
    const card = node.userData.editorDefaultBehaviors?.find(b => b.type === 'info');
    if (!card) return;
    signs.push(node);
    if (card.messageType === 'welcome') {
      // The original welcome sign sits outside the portrait field of view at
      // the public spawn. Keep it below the spheres and clear of the reticle.
      node.position.set(-1.43,.96,1.41);
      node.scale.x *= 1.32;
      node.scale.y *= .85;
      card.title = 'Sala principal';
      card.text = 'Acércate a los paneles. Elige una esfera o puerta para viajar.\n\nAbre Taller para escribir en la pizarra, navegar o pintar el muro.';
      card.fontSize = .06;
    }
    if (node.name === 'infopanel002') {
      node.position.set(2.97,.72,.67);
      card.revealDistance = 6.3;
    }
    if (node.name === 'infopanel001') card.text = 'Acerca la mano a una baqueta y usa el gatillo, el clic o el botón Usar para agarrarla. Mueve la baqueta sobre las láminas.';
  });
  const clearMessages = () => messages.splice(0).forEach(message => message.dispose());
  browser.onDispose(clearMessages);
  const panels = stations.filter(s => s.behavior).map(({objectId,position,yaw,behavior}) => {
    const anchor = new THREE.Group();
    anchor.name = behavior.title;
    anchor.position.fromArray(position);
    anchor.rotation.y = yaw;
    // These screens sit on existing solid walls. Their controls must not
    // occlude their own interaction rays or add walkable surfaces.
    anchor.userData.editorRuntimeHelper = true;
    anchor.userData.editorId = objectId;
    anchor.userData.editorBehaviors = [behavior];
    root.add(anchor);
    return anchor;
  });
  const model = {roomId:'hall',root,getObjects:()=>panels,getBehaviors:node=>node.userData.editorBehaviors};
  const {workshop,surface} = mountPublicWorkshop(browser, model, options);
  return {
    enter() {
      for (const node of signs) {
        for (const config of node.userData.editorDefaultBehaviors) {
          if (config.enabled && (config.type === 'info' || config.type === 'billboard')) {
            messages.push(ctx.editorBehaviorAdapters[config.type](ctx,node,config));
          }
        }
      }
      workshop.blocked = false;
      workshop.tick();
    },
    leave() {
      clearMessages();
      workshop.setMode('select');
      workshop.blocked = true;
      workshop.view.group.visible = false;
      updatePaint(false);
      workshop.monitorAddress?.close();
      surface.close();
      for (const id of workshop.view.videos.keys()) workshop.view.stopVideo(id);
    },
    focus(station) {
      ctx.editorXylophone.releaseHeld();
      surface.closeAddress();
      workshop.setMode('select');
      if (!station?.behavior) return;
      const id = surfaces.itemId(surfaces.kindOf(station.behavior.type), station.objectId);
      const panel = workshop.view.nodes.get(id);
      if (panel) {
        workshop.view.restoreFrame(panel);
        panel.bar.setMode('open');
        if (station.id === 'board') workshop.stationAction('draw',id);
      }
    },
    update() {
      for (const message of messages) message.execute();
      workshop.tick();
      updatePaint();
    },
    after() { surface.tick(); }
  };
}

// ECS text is used for the ticker and the small panorama label.
// Use local canvas glyphs so neither a remote font nor an eval worker is needed.
class MuseumLabels extends System {
  execute() {
    for (const entity of this.queries.labels.results) {
      const data = entity.getComponent(Text), text = String(data.text || '');
      let mesh = entity.getComponent(Object3D)?.value;
      if (mesh && mesh.userData.text === text) continue;
      if (!mesh) {
        const canvas = document.createElement('canvas'), map = new THREE.CanvasTexture(canvas);
        map.encoding = THREE.sRGBEncoding;
        mesh = new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1), new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
        mesh.renderOrder = 1;
        mesh.geometry.translate(({left:.5,right:-.5})[data.anchor]||0,({top:-.5,bottom:.5})[data.baseline]||0,0);
        entity.addComponent(Object3D, {value:mesh});
      }
      mesh.userData.text = text;
      const canvas = mesh.material.map.image, pen = canvas.getContext('2d'), font = '600 48px sans-serif';
      pen.font = font;
      const width = Math.min(2048, Math.ceil((data.maxWidth / data.fontSize) * 48)), lines = [];
      for (const paragraph of text.split('\n')) {
        let line = '';
        for (const word of paragraph.split(/\s+/)) {
          const next = line ? line + ' ' + word : word;
          if (line && pen.measureText(next).width > width) {lines.push(line);line = word;}
          else line = next;
        }
        lines.push(line);
      }
      const height = Math.ceil(48 * (data.lineHeight || 1.16));
      canvas.width = Math.min(width,Math.ceil(Math.max(1,...lines.map(line=>pen.measureText(line).width)))+4);
      canvas.height = lines.length * height;
      pen.font = font; pen.textBaseline = 'middle';
      pen.fillStyle = typeof data.color === 'string' ? data.color : '#' + new THREE.Color(data.color).getHexString();
      lines.forEach((line,i)=>pen.fillText(line,2,(i+.5)*height));
      mesh.material.map.needsUpdate = true;
      mesh.scale.set(canvas.width * data.fontSize / 48,canvas.height * data.fontSize / 48,1);
    }
  }
}
MuseumLabels.queries = {labels:{components:[Text]}};

function releaseResources(ctx) {
  const materials = new Set(), textures = new Set(), meshes = new Set();
  const collect = node => {
    if (node.geometry) meshes.add(node.geometry);
    if (node.material) for (const material of [].concat(node.material)) materials.add(material);
    if (node.isAudio && node.isPlaying) node.stop();
  };
  for (const root of Object.values(ctx.editorRoots)) root.traverse(collect);
  for (const item of Object.values(ctx.assets)) {
    if (item?.isTexture) textures.add(item);
    if (item?.scene) item.scene.traverse(collect);
  }
  for (const material of materials) {
    for (const field of Object.values(material)) if (field?.isTexture) textures.add(field);
    material.dispose();
  }
  meshes.forEach(item => item.dispose()); textures.forEach(item => item.dispose());
}

export async function startDemo({snapshot,notice,onBrowser,openEditor,openRooms}) {
  if (snapshot.project?.id !== 'public-original-hall') throw Error('La sala seleccionada no está disponible.');
  let stopped = false, loading = false, entered = false, time = 0, cancelLoad, tools;
  const browser = createBrowserHost({container:byId('viewer'), label:'Museo interactivo', fov:76, far:10000, notify:notice,
    inputBlocked:()=>loading || ctx.publicDialogOpen,
    input:{desktopPointerLock:true,time:()=>time,canInteract:()=>!loading && !ctx.publicDialogOpen,
      consumeSelect:source=>{
        if (source || ctx.room !== 0 || ctx.workshopToolActive || ctx.publicDialogOpen || loading) return false;
        const hand = ctx.desktopController, prior = hand.userData.grabbing;
        hand.dispatchEvent({type:'griptoggle'});return !!(prior || hand.userData.grabbing);
      }}});
  const ctx = browser.context, retire = onBrowser(browser), events = new AbortController();
  const listen = (node,type,fn) => node.addEventListener(type,fn,{signal:events.signal});
  const menu = document.createElement('dialog'), help = new XRAccessDialog(ctx), hint = byId('navigation-hint');
  const assets = museum.resources(JSON.parse(JSON.stringify(catalog)));
  const roomAssets = new RoomAssets(ctx.renderer,assets,{getLimits:()=>ctx.graphics.getLimits()});
  ctx.roomAssets = roomAssets;ctx.assets = assets;ctx.shaders = shaders;ctx.editorRoots = {};
  // Use the same active native meshes as Play mode, including the pedestals
  // baked into hall.glb. Never collide with a room left behind by a portal.
  const collision = new CollisionWorld(ctx, {getRoot:id=>ctx.editorRoots[id]});
  ctx.collisionWorld = collision;
  ctx.teleport.requireGround = true;
  let trackedHead = null;
  ctx.resetCollisionPose = () => {trackedHead = null;};
  ctx.room = 0;ctx.roomId = names[0];ctx.world = new World();
  for (const system of [MuseumLabels,AreaCheckerSystem,ControllersSystem,TransformSystem,HierarchySystem]) ctx.world.registerSystem(system);
  ctx.systemsGroup = {roomHall:new SystemsGroup(ctx.world,[AreaCheckerSystem,ControllersSystem])};
  ctx.renderer.toneMapping = THREE.NoToneMapping;
  ctx.renderer.staticBasisWorker = true;
  const sun = new THREE.DirectionalLight(0xeeffff),fill = new THREE.DirectionalLight(0xfff0ee,.3);
  sun.position.set(.2,1,.1);fill.position.set(-.2,-1,-.1);ctx.scene.add(sun,fill);
  const overview = byId('overview'), toggle = byId('viewer-menu-toggle');
  const previousControls = toggle.getAttribute('aria-controls');
  browser.onDispose(()=>{
    stopped = true; events.abort(); cancelLoad?.(); help.dispose(); menu.remove();
    toggle.setAttribute('aria-controls',previousControls); toggle.setAttribute('aria-expanded','false');
    if (entered) rooms[ctx.room].exit(ctx);
    delete ctx.collisionWorld; delete ctx.resetCollisionPose; delete ctx.beforeXRInput;
    ctx.raycontrol.deactivateAll();
    roomAssets.dispose(); releaseResources(ctx);
    hint.textContent = ''; byId('loading-title').textContent = 'Preparando la instalación';
    byId('loading-detail').textContent = 'Cargando el escenario seleccionado.';
    if (window.smartTwinViewer?.context === ctx) window.smartTwinViewer = null;
    retire();
  });
  function pose(index, station) {
    let [x,z,yaw] = entry[index] || [0,0,0], pitch = index ? 0 : -.10;
    if (!index && ctx.camera.aspect < .85) yaw = -.14;
    if (!index) tools.focus(station);
    if (station) {
      const halfWidth = (station.behavior?.width || 0) / 2;
      const distance = station.distance ?? THREE.Math.clamp(halfWidth * 1.12 / (Math.tan(ctx.camera.fov * Math.PI / 360) * ctx.camera.aspect),1.9,3.85);
      yaw = station.yaw;
      x = station.position[0] + Math.sin(yaw) * distance;
      z = station.position[2] + Math.cos(yaw) * distance;
      pitch = Math.atan2(station.position[1] - 1.65 - (station.id === 'board' ? .15 : 0), distance);
    }
    const floor = collision.walkingSupport(new THREE.Vector3(x,1.65,z), {eyeHeight:1.65});
    const base = floor === null ? 0 : floor + .002;
    ctx.input.reset();ctx.resetCollisionPose();ctx.cameraRig.quaternion.set(0,0,0,1);
    if (ctx.vrMode) {
      ctx.cameraRig.position.y = base + (ctx.xrReferenceSpaceType === 'local' ? 1.65 : 0);
      const eye = ctx.teleport.headPosition();
      ctx.cameraRig.position.x += x - eye.x;ctx.cameraRig.position.z += z - eye.z;
    } else {
      ctx.cameraRig.position.set(x,base,z);ctx.camera.position.set(0,1.65,0);ctx.camera.rotation.set(pitch,yaw,0,'YXZ');
    }
    ctx.cameraRig.updateWorldMatrix(true,true);
  }
  function enter(index, station) {
    ctx.room = index;ctx.roomId = names[index];ctx.goto = null;
    rooms[index].enter(ctx); entered = true;
    if (!index) tools.enter();
    collision.setRoom(ctx.roomId);
    pose(index, station);
    ctx.teleport.refreshSurfaces();
    roomAssets.setActiveRoom(ctx.roomId,ctx.editorRoots[ctx.roomId]);
    overview.textContent = index ? 'Volver a la sala' : 'Vista inicial';
    hint.textContent = index >= 4 ? 'Mira alrededor · Selecciona para volver' : matchMedia('(pointer: coarse)').matches ?
      'Desliza para mirar · Toca Usar para interactuar' : 'WASD para caminar · Clic para interactuar · Esc para liberar el ratón';
  }
  async function go(index, station) {
    if (loading || stopped || !Number.isInteger(index) || !rooms[index]) return;
    if (ctx.room === index) {notice('');pose(index, station);return;}
    loading = true;ctx.input.reset();notice('Preparando el recorrido…');
    try {
      await Promise.all([roomAssets.prepareRoom(names[index],ctx.editorRoots[names[index]],{signal:events.signal}),rooms[index].prepare?.(ctx)]);
      if (stopped) return;
      if (!ctx.room) tools.leave();
      rooms[ctx.room].exit(ctx);entered = false;
      ctx.raycontrol.deactivateAll();ctx.teleport.cancel();enter(index, station);notice('');
    } catch (err) {
      if (!stopped) {if (!entered) enter(0);notice('No se pudo abrir el portal. Vuelve a intentarlo.');console.error(err);}
    } finally {loading = false;}
  }
  try {
    byId('loading-title').textContent = 'Preparando la Sala principal';
    const initial = roomAssets.initialAssets();
    await new Promise((resolve,reject)=>{
      const task = loadAssets(ctx.renderer,'modules/turismo/assets/',initial,resolve,count=>{
        byId('loading-detail').textContent = 'Museo · ' + count + ' de ' + Object.keys(initial).length + ' recursos';
      },false,reject);
      cancelLoad = ()=>{task.cancel();resolve();};
    });
    if (stopped) return null;
    cancelLoad = null; Object.assign(assets,initial);
    ctx.audioListener = new THREE.AudioListener();ctx.camera.add(ctx.audioListener);
    const resume = ()=>{if(ctx.audioListener.context.state === 'suspended')ctx.audioListener.context.resume().catch(()=>{});};
    listen(document,'pointerdown',resume);listen(document,'keydown',resume);
    for (const room of [hall,panorama,stereo,photo,vertigo,sound]) room.setup(ctx);
    const close = ()=>{menu.close();ctx.publicDialogOpen = false;toggle.setAttribute('aria-expanded','false');};
    tools = mountHallTools(browser, {notice,close,openRooms,project:snapshot.project});
    enter(0);ctx.world.execute(0,0);
    const shortcuts = mountTourShortcuts({document,onInteract(){ctx.input.reset();ctx.desktopLook.unlock();},actions:[
      {id:'scenes',label:'Escenarios',icon:'scenes',action:()=>byId('back-scenes').click()},
      {id:'overview',label:'Volver a la sala',icon:'overview',action:()=>go(0)},
      {id:'workshop',label:'Taller',icon:'edit',action:()=>toggle.click()}
    ]});
    shortcuts.root.querySelector('.st-tour-more').hidden = true;
    browser.onDispose(()=>shortcuts.dispose());
    listen(overview,'click',()=>go(0));
    menu.className = 'viewer-access-dialog museum-menu';menu.id = 'museum-menu';
    menu.setAttribute('aria-label','Menú del museo');document.body.appendChild(menu);
    const title = document.createElement('h2');title.textContent = 'Sala principal';menu.appendChild(title);
    const message = document.createElement('p');message.textContent = 'Acércate para leer los paneles. Elige una herramienta para ir al taller o explora las puertas y las esferas.';menu.appendChild(message);
    toggle.setAttribute('aria-controls',menu.id);
    const action = (label,run)=>{
      const button = document.createElement('button');button.type = 'button';button.textContent = label;
      listen(button,'click',()=>{close();run();});menu.appendChild(button);
    };
    action('Continuar',()=>{});action('Volver a la sala',()=>go(0));
    for (const station of stations) action(station.label,()=>go(0,station));
    action('Escenarios',()=>byId('back-scenes').click());
    action('Sala grupal',openRooms);action('Editar escenario',()=>openEditor('original-hall'));action('Inicio',()=>byId('home-link').click());
    listen(toggle,'click',()=>{ctx.input.reset();ctx.desktopLook.unlock();ctx.publicDialogOpen = true;menu.showModal();toggle.setAttribute('aria-expanded','true');});
    listen(menu,'cancel',close);
    let centerXR = false;
    ctx.beforeXRInput = () => {if (centerXR) {centerXR = false;pose(ctx.room);}};
    browser.mountXR(byId('xr-action'), {className:'viewer-xr-button',spawn:[entry[0][0],0,entry[0][1]],
      buttonOptions:{enterLabel:'Realidad virtual',exitLabel:'Salir de RV',retryLabel:'Reintentar RV',unavailableLabel:'Realidad virtual'},
      onUnavailable:(details,button)=>help.open(details,button),
      afterChange:active=>{document.body.classList.toggle('immersive',active);centerXR = active;if(active)resume();else pose(ctx.room);}});
    browser.setFrameHandler({before({delta}){
      if (stopped || loading) return;
      const destination = ctx.goto;ctx.goto = null;
      if (destination != null) {go(typeof destination === 'object' ? destination.room : destination);return;}
      if (ctx.vrMode) trackedHead = ctx.xrLocomotion.constrainHead(trackedHead);
      else if (ctx.room !== 0) {
        const [left,right,back,front] = bounds[ctx.room] || [0,0,0,0], rig = ctx.cameraRig.position;
        rig.x = THREE.Math.clamp(rig.x,left,right);rig.z = THREE.Math.clamp(rig.z,back,front);
      }
      time += delta;ctx.world.execute(delta,time);rooms[ctx.room].execute(ctx,delta,time);
      if (!ctx.room) tools.update();
    },after(){if (!loading && !ctx.room) tools.after();}});
    window.smartTwinViewer = Object.freeze({
      context:ctx, dispose:()=>browser.dispose(),
      getStats() {
        const stats = browser.stats();
        return {...stats, app:'public-viewer',sceneId:'original-hall',roomId:ctx.roomId,loading,
          frameCount:stats.frames,render:{...ctx.renderer.info.render},memory:{...ctx.renderer.info.memory},immersive:ctx.vrMode};
      }
    });
    browser.start();return browser;
  } catch (error) {await browser.dispose();throw error;}
}
