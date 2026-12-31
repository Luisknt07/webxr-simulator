import * as THREE from 'three';
import {arrivalGuide} from '../../packages/navigation-ui/FloatingGuide.js';
import {PhotoWalk} from '../../modules/turismo/functions/museo/PhotoWalk.js';
import cloud from '../../packages/project-model/shared/point-cloud.cjs';
import features from '../../packages/project-model/shared/scene-features.cjs';
import IndustrialAudioSystem from '../../modules/logistica-industrial/functions/presentacion/runtime/IndustrialAudioSystem.js';
import {openCloudTour} from '../../packages/navigation-ui/CloudTour.js';
import {System, World} from 'ecsy';
import {browserVoicePort} from '../../packages/voice-assistant/BrowserVoicePort.js';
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
import XRSceneMenu from '../../packages/navigation-ui/XRSceneMenu.js';
import {museumTour,indoorTour} from '../../modules/turismo/functions/museo/TourStops.js';
import PanoramaTour from '../../modules/turismo/functions/museo/PanoramaTour.js';
import tour from '../../packages/project-model/shared/panorama-tour.cjs';
import museum from '../../modules/turismo/functions/museo/public-assets.cjs';
import * as hall from '../../modules/turismo/functions/museo/rooms/Hall.js';
import * as sound from '../../modules/turismo/functions/museo/rooms/Sound.js';
import * as photo from '../../modules/turismo/functions/museo/rooms/PhotogrammetryObject.js';
import * as vertigo from '../../modules/turismo/functions/museo/rooms/Vertigo.js';
import * as stereo from '../../modules/turismo/functions/museo/rooms/PanoramaStereo.js';
import * as panorama from '../../modules/turismo/functions/museo/rooms/Panorama.js';
import {mountPublicControls} from './PublicControls.js';
import SceneProgress from '../../packages/navigation-ui/SceneProgress.js';
import {installNativeBehaviorAdapters} from '../../packages/tools/editor/src/NativeBehaviorAdapters.js';
import surfaces from '../../packages/tools/collaboration/shared/workshop-surfaces.cjs';
import gallery from '../../packages/project-model/shared/original-gallery.cjs';
import {mountPublicWorkshop} from './PublicWorkshop.js';
import XRAccessDialog from './XRAccessDialog.js';

import {mountHallModules} from './HallModules.js';

const byId = id => document.getElementById(id);
const rooms = [hall, sound, photo, vertigo, stereo, ...Array(5).fill(panorama)];
const names = ['hall','sound','photogrammetry','vertigo','panoramastereo',...Array.from({length:5},(_,i)=>'panorama'+(i+1))];
const entry = [[-1.65,3.4,-.36], [.4,3,Math.PI], [1.5,0,Math.PI/2], [0,0,0]];
const bounds = [null,[-3,3,-3,4],[-3,3,-3,3],[-1.5,1.5,-2,2]];

const activities = [
  {id:'paint', label:'Pintar muro', position:[-.45,1.65,6.696], yaw:Math.PI, distance:.7},
  // Midpoint of the slanted left mallet shaft, above the rim of the stand.
  {id:'music', label:'Xilófono', position:[1.706,.99,-2.018], yaw:-Math.PI/2, distance:1.15}
];

const workshopHelp = {
  sketch:'En Taller, elige Sketch · Lápiz 3D para dibujar en el espacio o Pizarra para escribir sobre el tablero.',
  metro:'En Taller, pulsa Metro y cotas. Apunta a una superficie y confirma cada punto para continuar midiendo.',
  pizarra:'En Taller, elige Pizarra. Arrastra sobre el tablero para dibujar. Puedes cambiar el color, deshacer o borrar.',
  monitor:'En Taller, elige Monitor web. Pulsa Reproducir en el video. Para cambiar el enlace, selecciona el monitor en el editor.',
  muro:'En Taller, elige Pintar muro. Selecciona un color y mantén pulsado mientras mueves el aerosol sobre la pared.',
  xilofono:'En Taller, elige Xilófono. Toma una baqueta con Usar o con un clic y muévela sobre las láminas.'
};

const museumStops = [
  ['Sala principal','Acércate a los paneles y selecciona una puerta o una esfera para viajar. En Taller encontrarás la pizarra, el monitor web, la pintura del muro y el xilófono.'],
  ['Sala de sonido','Selecciona un instrumento para escucharlo. Prueba varios y compara sus sonidos.'],
  ['El Ángel · Fotogrametría','Rodea la escultura del Ángel para observar sus detalles desde distintos ángulos mientras escuchas la música de Chopin.'],
  ['Vértigo','Observa la altura desde la plataforma. Si te incomoda la vista, regresa a la sala.'],
  ['Panorama estéreo','Mira a tu alrededor. Con un visor puedes apreciar la profundidad del panorama.']
];

function museumGuide(ctx) {
  if(ctx.museum && !ctx.room)return ctx.museum.context();
  const profile=ctx.hallModules?.profile;
  if(profile && !ctx.room){
    const titles=profile.activities.filter(item=>!item.feature||ctx.sceneFeatures?.[item.feature]!==false).slice(0,3).map(a=>a.title).join(', ');
    return {title:profile.name,lastMessage:'Elige un portal en la sala o abre '+profile.name+' para ir a una actividad. '+titles+'.'};
  }
  const stop=tour.gallery[ctx.room-4];
  if (stop && ctx.sceneFeatures?.tour360!==false) {
    return {title:stop.title,lastMessage:'Pulsa las flechas para cambiar de panorama. El nombre abre la lista de paradas. Usa Salir para volver a la Sala principal.'};
  }
  const back = 'Pulsa Vista para volver a la Sala principal.';
  const [title, instruction] = museumStops[ctx.room] || ['Panorama ' + (ctx.room - 4), 'Gira la vista para explorar la imagen en 360 grados.'];
  const lastMessage = ctx.desktopFlight ? 'En el dron, usa Q y E o los controles táctiles para subir y bajar. Pulsa Dron para volver a caminar.'
    : ctx.room ? instruction + ' ' + back : instruction;
  return {title,lastMessage};
}

function museumSnapshot(ctx, project) {
  const {title,lastMessage} = museumGuide(ctx);
  const roomId = ctx.roomId;
  const controls = ctx.room>=4 ? 'Gira la vista para explorar el panorama. Pulsa Vista para regresar.'
    : ctx.vrMode ? 'Apunta con el mando y pulsa el gatillo para seleccionar. Gira la cabeza para mirar.'
    : 'Camina con W, A, S y D y mira con el ratón. En móvil, usa el control izquierdo para moverte y desliza a la derecha para mirar. Toca Usar para interactuar.';
  return {
    projectId:project.id, roomId, sessionKey:project.id+':'+roomId+(ctx.museum?':'+ctx.museum.id:''), running:true,
    objective:ctx.museum ? title : ctx.room ? 'Explora la sala '+title+'.' : 'Recorre la Sala principal y descubre sus portales y las actividades del taller.',
    content:title+'. '+lastMessage, controls,
    guidance:{key:roomId+(ctx.desktopFlight?':flight':''), text:lastMessage},
    recommendation:ctx.museum ? 'Abre la ficha del museo y resuelve el reto de la sala.' : ctx.room ? 'Usa Vista para regresar.' : 'Abre Taller para ir directamente a una actividad.',
    safety:'En realidad virtual, mantén libre tu espacio físico y haz una pausa si sientes mareo.'
  };
}

// The gallery uses the same local save history as the warehouse. Keep
// simulation code and private room state out of the public museum bundle.
class MuseumProgress extends SceneProgress {
  constructor(ctx, project, go, active) {
    super(ctx);
    this.go = go;
    this.isCurrent = active;
    this.key = JSON.stringify(['local',project.id,project.revision,'museum']);
    this.description = 'Guarda en este navegador la vista, el mural y los paneles, dibujos y medidas de las salas visitadas.';
    this.states = new Map();
    this.pending = new Set();
    this.originalScope = this.key;
    this.original = {room:0,layout:{},drawings:[],measures:[],linked:{}};
  }

  scope() { return this.key; }

  remember() {
    const {workshop,roomId} = this.ctx;
    const layout = workshop.view.capturePanelLayout();
    if (this.ctx.room) {
      for (const [id,pose] of Object.entries(layout)) pose.mode = workshop.view.nodes.get(id)?.bar?.mode;
    }
    this.states.set(roomId,{layout,drawings:workshop.captureDrawings(),measures:workshop.captureMeasures(),
      canvases:workshop.sessionItems.filter(item=>item.canvasFormat),activeCanvas:workshop.art.activeCanvas});
    if (!workshop.storage) this.pending.add(roomId);
  }

  // Restore a saved level only after its own surfaces and storage key exist.
  async restorePending() {
    const {roomId,workshop} = this.ctx;
    if (!this.pending.has(roomId)) return;
    const {drawings,measures,canvases,activeCanvas} = this.states.get(roomId);
    await workshop.send('restore-local-drawings',{drawings,measures,canvases,activeCanvas});
    this.pending.delete(roomId);
  }

  async capture() {
    const {ctx} = this, {workshop} = ctx;
    await workshop.queue.catch(()=>{});
    const canvas = ctx.editorGraffitiArea.wall.material.map.image;
    this.remember();
    // Hall fields stay at the top level for compatibility with older saves.
    const {hall,...linked} = Object.fromEntries(this.states);
    const data = {room:ctx.room,...hall,linked};
    const paint = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!paint) throw Error('No se pudo guardar el mural.');
    return {...data,paint};
  }

  async restore(data, current) {
    const {ctx} = this, {workshop} = ctx;
    if (!Number.isInteger(data.room) || !rooms[data.room]) {
      throw Error('La vista guardada no es válida.');
    }
    const image = data.paint ? await createImageBitmap(data.paint) : null;
    try {
      if (!current()) return;
      await this.go(0);
      if (!current()) return;
      if (ctx.room) throw Error('No se pudo abrir el taller.');
      await workshop.send('restore-local-drawings',{drawings:data.drawings,measures:data.measures,canvases:data.canvases,activeCanvas:data.activeCanvas});
      if (!current()) return;
      workshop.view.restorePanelLayout(data.layout);
      if (data.linked) {
        for (const id of names.slice(1)) {
          const saved = data.linked[id];
          if (!saved && !this.states.has(id)) continue;
          this.states.set(id,saved || {layout:{},drawings:[],measures:[]});
          this.pending.add(id);
        }
      }
      const map = ctx.editorGraffitiArea.wall.material.map;
      const canvas = map.image, pen = canvas.getContext('2d');
      pen.fillStyle = '#fff';
      pen.fillRect(0,0,canvas.width,canvas.height);
      if (image) pen.drawImage(image,0,0);
      map.needsUpdate = true;
      if (data.room) await this.go(data.room);
      if (!current()) return;
      if (ctx.room !== data.room) throw Error('No se pudo abrir la sala guardada.');
    } finally {image?.close();}
  }
}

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
      const panel=ctx.workshop?.sketchPanel;
      if (panel?.wall) panel.setColor(color);
      else {
        const {r,g,b} = new THREE.Color(color);
        area.setColor({r:Math.round(255*r),g:Math.round(255*g),b:Math.round(255*b)});
      }
      for (const button of palette.children) button.setAttribute('aria-pressed',String(button === swatch));
    };
    palette.appendChild(swatch);
  }
  const sketch=document.createElement('button');
  sketch.type='button';sketch.textContent='Sketch';sketch.className='sk-wall';
  sketch.onclick=()=>ctx.workshop?.sketchPanel?.open();
  palette.appendChild(sketch);
  document.body.appendChild(palette);
  const wall = {
    planes:[area.wall],
    get active() {
      const w=ctx.workshop;
      if (ctx.room || ctx.vrMode || ctx.publicDialogOpen || w?.inputBlocked || w?.sketchPanel?.sheet) return false;
      // Board ink is surface-bound. Walking up to the wall can switch the
      // tip without cancelling a gesture or stealing the 3D pen or tape.
      if (ctx.workshopToolActive && !(['draw','erase'].includes(w?.mode) && !w.gesture && !w.panelGesture)) return false;
      return ctx.raycontrol.currentStates.includes(spray);
    }
  };
  // RayControl suppresses unrelated stations while Sketch is selected.
  // Use the same live eligibility for its centre ray and the mouse router.
  Object.defineProperty(spray,'workshopTool',{configurable:true,get:()=>wall.active});
  const inRange = hit => area.canPaint(hit,ctx.desktopController);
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
  browser.onDispose(()=>{
    unbind?.();
    delete spray.workshopTool;
    area.setDesktopCursor(false);
    palette.remove();
  });
  return (active = true) => {
    const target = ctx.desktopControllerData.currentIntersection;
    palette.hidden = !(active && wall.active && target?.state === spray && inRange(target.intersection));
    sketch.hidden = !ctx.workshop?.sketchEnabled;
    const panel = ctx.workshop?.sketchPanel;
    area.setDesktopCursor(!!panel && !sketch.hidden);
    panel?.showWall(palette.hidden || sketch.hidden ? null : area);
  };
}

// Keep the room origin and walking area of the shared hall. Its imported
// mesh contains baked furniture, so blank projects need their own geometry.
function emptyStudio(ctx) {
  const room=ctx.editorRoots.hall;
  ctx.assets.hall_model.scene.visible=false;
  const studio=new THREE.Group();
  studio.name='Estudio vacío';
  room.add(studio);
  function plane(name,width,height,x,y,z,rotationX,rotationY,map){
    const mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(width,height),new THREE.MeshBasicMaterial({map}));
    mesh.name=name;
    mesh.position.set(x,y,z);
    mesh.rotation.set(rotationX,rotationY,0);
    studio.add(mesh);
  }
  function finish(floor){
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=1024;
    const pen=canvas.getContext('2d');
    const light=floor ? pen.createRadialGradient(480,430,80,512,512,700) : pen.createLinearGradient(0,0,0,1024);
    if(floor){
      light.addColorStop(0,'#c6c8cb');light.addColorStop(1,'#80888f');
    }else{
      light.addColorStop(0,'#f6f9fa');light.addColorStop(.35,'#e5e8ec');
      light.addColorStop(.94,'#c5cbd1');light.addColorStop(1,'#a0aab4');
    }
    pen.fillStyle=light;pen.fillRect(0,0,1024,1024);
    if(floor){
      pen.fillStyle='rgba(58,72,88,.2)';
      for(let i=0;i<=1024;i+=128){pen.fillRect(i,0,1,1024);pen.fillRect(0,i,1024,1);}
    }else{
      pen.fillStyle='#81919a';pen.fillRect(0,1004,1024,20);
      pen.fillStyle='#ffffff';pen.fillRect(0,16,1024,9);
    }
    const map=new THREE.CanvasTexture(canvas);
    map.encoding=THREE.sRGBEncoding;
    return map;
  }
  const wall=finish(false);
  plane('Suelo',14,16,2.8,0,.75,-Math.PI/2,0,finish(true));
  plane('Fondo',14,4.8,2.8,2.4,-7.25,0,0,wall);
  plane('Frente',14,4.8,2.8,2.4,8.75,0,Math.PI,wall);
  plane('Izquierda',16,4.8,-4.2,2.4,.75,0,Math.PI/2,wall);
  plane('Derecha',16,4.8,9.8,2.4,.75,0,-Math.PI/2,wall);
}

function mountMuseumTools(browser, stations, options) {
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
      card.text = 'Acércate a los paneles. Elige una esfera o puerta para viajar.\n\nAbre Taller para usar la pizarra, el monitor o pintar el muro.';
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
  const mounts = stations.filter(s=>s.behavior).map(station=>({
    station, position:station.position, width:station.behavior.width
  }));
  const panels = mounts.map(({station:{objectId,position,yaw,behavior}}) => {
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
  // One workshop follows the visitor. Only a requested whiteboard is mounted
  // in a destination. It uses the same surfaces, grips, tools and storage as the hall.
  const portable = new THREE.Group();
  const boardId = surfaces.itemId('board','custom-portal-board');
  portable.userData.editorRuntimeHelper = true;
  portable.userData.editorId = 'custom-portal-board';
  portable.userData.editorBehaviors = [{...gallery.workshopStations()[0].behavior, width:1.2, title:'Pizarra de la sala'}];
  const model = {
    get roomId(){return ctx.roomId;},get root(){return ctx.editorRoots[ctx.roomId];},
    getObjects:id=>id==='hall'?panels:portable.parent?[portable]:[],
    getBehaviors:node=>node.userData.editorBehaviors
  };
  const {workshop,surface} = mountPublicWorkshop(browser, model, options);
  const editor = workshop.studio.editor;
  function bringBoard(focus = true) {
    if (!ctx.room || !workshop.editable) return;
    if (!portable.parent) {
      ctx.scene.add(portable);
      editor.changeVersion = (editor.changeVersion || 0) + 1;
      workshop.syncProjectSurfaces();
    }
    const panel = workshop.view.nodes.get(boardId);
    if (!panel) return;
    // The portable mount is the room origin. Reopen it through Taller or
    // Sketch, leaving no restore strip at the visitor's feet.
    panel.bar.restoreAtMount = false;
    const camera = ctx.vrMode ? ctx.renderer.xr.getCamera(ctx.camera) : ctx.camera;
    const eye = camera.getWorldPosition(new THREE.Vector3()), direction = camera.getWorldDirection(new THREE.Vector3());
    const distance = ctx.vrMode ? .78 : 1.05;
    const height = ctx.vrMode ? 0 : 2*distance*Math.tan(camera.fov*Math.PI/360)/camera.zoom;
    const width = ctx.vrMode ? 1.15 : Math.min(1.55,.875*height*camera.aspect,.86*height);
    const yaw = Math.atan2(-direction.x,-direction.z);
    // Keep the tray above the floor even if requested while looking down.
    const pitch = THREE.Math.clamp(Math.asin(THREE.Math.clamp(direction.y,-1,1)),-.31,.31);
    const position = eye.clone().addScaledVector(new THREE.Vector3(-Math.sin(yaw),0,-Math.cos(yaw)),distance);
    const floor = ctx.cameraRig.getWorldPosition(new THREE.Vector3()).y -
      (ctx.vrMode && ctx.xrReferenceSpaceType === 'local' ? 1.65 : 0);
    position.y = Math.max(floor+.52*width+.08, eye.y+distance*Math.tan(pitch));
    if (focus && !ctx.vrMode && Math.abs(direction.y)>.31) camera.lookAt(position);
    position.y += width * .06;
    // Save the pose relative to the scaled mount for capturePanelLayout.
    panel.node.updateWorldMatrix(true,false);
    workshop.view.restoreFrame(panel,{
      position:panel.node.worldToLocal(position).toArray(),
      quaternion:[0,Math.sin(yaw/2),0,Math.cos(yaw/2)],scale:width/1.2
    });
    workshop.selectedId = boardId;
    return boardId;
  }
  workshop.onRequestBoard = bringBoard;
  workshop.onRequestMeter = () => {
    if(options.empty)for(const panel of workshop.view.nodes.values())if(panel.bench)panel.bench.root.visible=true;
    // A spherical photo has no metric depth. Offer a scaled virtual surface.
    if (ctx.room >= 4 && workshop.view.nodes.get(boardId)?.bar.mode !== 'open') bringBoard();
  };
  return {
    // Keep focus, the shared workshop and the rendered surface on the same
    // mount. Restore the original pose when switching projects in this scene.
    placeStations(layout) {
      workshop.lobbyBench=layout?.board.bench;
      let changed=false;
      mounts.forEach(({station,position,width},i)=>{
        const mount=layout?.[station.id];
        const target=mount?.position||position, span=mount?.width||width;
        if(station.position===target && station.behavior.width===span)return;
        station.position=target;
        station.behavior.width=span;
        panels[i].position.fromArray(target);
        changed=true;
      });
      if(changed){
        editor.changeVersion=(editor.changeVersion||0)+1;
        workshop.syncProjectSurfaces();
      }
    },
    enter(state) {
      if (!ctx.room && !options.empty) for (const node of signs) {
        for (const config of node.userData.editorDefaultBehaviors) {
          if (config.enabled && (config.type === 'info' || config.type === 'billboard')) {
            messages.push(ctx.editorBehaviorAdapters[config.type](ctx,node,config));
          }
        }
      }
      workshop.blocked = false;
      workshop.syncContext();
      if (ctx.room && (state?.layout?.[boardId] || (state?.drawings || workshop.sessionItems).some(item=>item.boardId===boardId))) {
        bringBoard(false);
      }
      workshop.tick();
      if (!ctx.room && options.empty && !state?.layout) {
        for(const panel of workshop.view.nodes.values()){
          if(!panel.bar || !panel.item?.id || !workshop.projectSurfaces.has(panel.item.id))continue;
          if(panel.bench)panel.bench.root.visible=false;
          panel.bar.restoreAtMount=false;
          panel.bar.setMode('closed');
        }
      }
      if (state?.layout) {
        workshop.view.restorePanelLayout(state.layout);
        const mode = state.layout[boardId]?.mode;
        if (mode === 'closed' || mode === 'minimized') workshop.view.nodes.get(boardId)?.bar.setMode(mode);
      }
    },
    leave() {
      clearMessages();
      if (portable.parent) portable.parent.remove(portable);
      workshop.setMode('select');
      workshop.blocked = true;
      workshop.view.group.visible = false;
      updatePaint(false);
      workshop.monitorAddress?.close();
      surface.close();
      for (const id of workshop.view.videos.keys()) workshop.view.stopVideo(id);
    },
    focus(station) {
      if (ctx.room) {
        if (station?.id === 'board' && workshop.sketchEnabled) workshop.stationAction('draw',bringBoard());
        return;
      }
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
      if (ctx.room) portable.visible = workshop.sketchEnabled || ctx.room >= 4 && workshop.meterEnabled;
      else updatePaint();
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

const tours=new Map([['atelier',cloud.atelierTour],['apartamento',cloud.apartmentTour],['edificio',cloud.preset]]);

// A direct link owns the screen until the visitor explicitly returns to the
// museum. Keep the hall renderer, room assets, workshop and assistant dormant.
export async function visitLinkedTour({tour,snapshot,sceneFeatures,notice,signal}){
  if(snapshot.project?.id!=='public-original-hall')throw Error('La sala seleccionada no está disponible.');
  const preset=tours.get(tour.slug),model=snapshot.project.document;
  const hallSettings=model.studio?.environments?.find(entry=>entry.roomId==='hall');
  const policy=features.resolve(sceneFeatures,hallSettings?.features);
  if(!preset||!policy.tour360||signal.aborted)return;
  const ctx={roomId:'hall',sceneFeatures:policy,sceneFeaturePolicy:sceneFeatures,
    roomAmbience:museum.ambience,audioListener:new THREE.AudioListener()};
  const mixer=ctx.sceneAudio=new IndustrialAudioSystem(ctx,model,null,null,notice);
  let scan;
  const close=()=>scan?.close();
  const viewer=Object.freeze({context:ctx,dispose:close,getStats:()=>{
    const engine=mixer.cloudTour?.engine;
    return {app:'public-viewer',sceneId:'original-hall',roomId:ctx.roomId,tour:tour.slug,
      loading:!engine?.drawn,immersive:!!engine?.xr,render:{...ctx.renderer?.info.render}};
  }});
  try{
    await new Promise(resolve=>{
      scan=openCloudTour({config:preset(),mixer,onClose:resolve,onFrame:dt=>mixer.sync(ctx.roomId,dt)});
      const engine=mixer.cloudTour?.engine;
      if(engine){
        ctx.camera=engine.camera;ctx.renderer=engine.renderer;
        mixer.start(ctx.roomId);
      }
      signal.addEventListener('abort',close,{once:true});
      window.smartTwinViewer=viewer;
      byId('loading').hidden=true;
    });
  }finally{
    signal.removeEventListener('abort',close);
    close();
    mixer.dispose();
    ctx.audioListener.getInput().disconnect();
    if(window.smartTwinViewer===viewer)window.smartTwinViewer=null;
    if(!signal.aborted)byId('loading').hidden=false;
  }
}

export async function startDemo({configuration,snapshot,notice,onBrowser,openEditor,openRooms,getVoiceUserId,profile,travel,local,library}) {
  if (snapshot.project?.id !== 'public-original-hall') throw Error('La sala seleccionada no está disponible.');
  // Keep the original snapshot and its saved drawings separate from every copy.
  if(local)snapshot={...snapshot,project:{...snapshot.project,id:'local-'+local.id,name:local.name}};
  if(library?.id.startsWith('p-'))snapshot={...snapshot,project:{...snapshot.project,id:'catalogue-'+profile.id+'-'+library.id,name:library.title}};
  let stopped = false, loading = false, entered = false, time = 0, cancelLoad, tools, controls, progress;
  const browser = createBrowserHost({container:byId('viewer'), label:'Museo interactivo', fov:76, far:10000, notify:notice,
    inputBlocked:()=>loading || ctx.publicDialogOpen || !!ctx.panoramaTour?.focused && !ctx.vrMode,
    input:{desktopPointerLock:true,centerClick:true,flightCollisions:true,time:()=>time,canInteract:()=>!loading && !ctx.publicDialogOpen,
      consumeSelect:source=>{
        if (source || ctx.room !== 0 || ctx.workshopToolActive || ctx.publicDialogOpen || loading) return false;
        const hand = ctx.desktopController, prior = hand.userData.grabbing;
        hand.dispatchEvent({type:'griptoggle'});return !!(prior || hand.userData.grabbing);
      }}});
  const ctx = browser.context, retire = onBrowser(browser), events = new AbortController();
  const listen = (node,type,fn) => node.addEventListener(type,fn,{signal:events.signal});
  const help = new XRAccessDialog(ctx), hint = byId('navigation-hint'), reticle = byId('reticle');
  const coarse = matchMedia('(pointer: coarse)');
  function updateAim() {
    const desktop = !loading && !ctx.vrMode && !coarse.matches && ctx.room < 4 && !photos.scene && !ctx.panoramaTour?.focused;
    const state = desktop && !ctx.workshopToolActive && ctx.input.lookAllowed() && ctx.desktopControllerData.currentIntersection?.state;
    reticle.classList.toggle('hovering', !!state);
    if (!desktop) return;
    const locked = ctx.desktopLook.isLocked;
    const action = state?.name === 'module-portals' ? ctx.hallModules?.label(ctx.desktopControllerData.currentIntersection.intersection.object) :
      state?.name?.startsWith('floating-guide-') ? 'Consultar instrucciones' :
      state?.name === 'panoballs' ? 'Entrar al panorama' :
      state?.name === 'paintings' ? 'Ampliar el cuadro' :
      state && /^door/.test(state.name) ? 'Cruzar la puerta' : 'Interactuar';
    const click = state?.holdSelect ? 'Mantén pulsado' : 'Clic';
    const text = ctx.workshopToolActive ? 'WASD para caminar · Arrastra con el botón derecho para mirar' :
      state ? action + ' · ' + click + (locked ? ' · Esc para liberar el ratón' : ' sobre la mira') :
      locked ? 'WASD para caminar · Esc para liberar el ratón' :
      ctx.input.pointerLockUnavailable ? 'Arrastra para mirar · WASD para caminar' :
      'Clic en el fondo para mirar con el ratón · WASD para caminar';
    if (hint.textContent !== text) hint.textContent = text;
  }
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
  let levelGuide;
  const overview = byId('overview'), photos=new PhotoWalk(ctx);
  async function openPhotos(){
    if(ctx.hallModules?.allows('plaza')===false)return;
    if(loading||stopped||ctx.sceneFeatures?.tour360===false)return;
    if(ctx.room||inBuilding())await go(0);
    if(ctx.room||stopped||photos.scene)return;
    loading=true;notice('Abriendo la plaza en 360°…');
    try{await photos.visit(0);if(!stopped)notice('');}
    catch{if(!stopped)notice('No se pudo cargar la vista de la plaza.');}
    finally{loading=false;}
  }
  browser.onDispose(()=>{
    stopped = true; events.abort(); cancelLoad?.(); help.dispose();levelGuide?.dispose();
    reticle.classList.remove('hovering');
    ctx.xrSceneMenu?.dispose();
    photos.close();ctx.panoramaTour?.dispose();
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
    ctx.lobbyMeeting?.leave();
    let [x,z,yaw] = entry[index] || [0,0,0], pitch = index ? 0 : -.10;
    if(ctx.vrMode&&inBuilding()){
      const stop=indoorTour[ctx.panoramaTour.index];x=stop.x;z=stop.z;
    }
    if (!index && ctx.camera.aspect < .85 && !ctx.hallModules?.profile) yaw = -.14;
    if (!index && !station && ctx.hallModules?.profile){
      pitch=-.054;x=.32;z=4.38;yaw=-.108;
      if(ctx.camera.aspect<1.53){z=5.2;yaw=-.05;}
      if(ctx.camera.aspect<.86){z=5.83;x=.24;yaw=-.166;}
    }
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
    ctx.desktopFlight = false;ctx.desktopFlightAnchor = null;
    ctx.input.reset();ctx.resetCollisionPose();ctx.cameraRig.quaternion.set(0,0,0,1);
    if (ctx.vrMode) {
      ctx.cameraRig.position.y = base + (ctx.xrReferenceSpaceType === 'local' ? 1.65 : 0);
      // Turn the rig only on explicit modular visits. Keep the tracked pitch and roll.
      if(ctx.hallModules?.profile && index<4 && !inBuilding()){
        ctx.cameraRig.updateWorldMatrix(true,true);
        const e=ctx.renderer.xr.getCamera(ctx.camera).matrixWorld.elements;
        if(Math.hypot(e[8],e[10])>.01)ctx.cameraRig.rotation.y=yaw-Math.atan2(e[8],e[10]);
      }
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
    ctx.syncSceneFeatures?.();
    controls.syncTools();
    collision.setRoom(ctx.roomId);
    // Place a recovered portable board from the destination's eye position.
    // In the hall the authored panels must exist before focusing a station.
    if (index) pose(index);
    tools.enter(progress.states.get(ctx.roomId));
    if (!index) pose(index, station);
    levelGuide?.dispose();
    levelGuide=undefined;
    if(!index && local?.base==='empty'){
      levelGuide=arrivalGuide(ctx,ctx.scene,local.name,'Abre Taller para añadir una pizarra o un monitor. Guarda la vista y tus anotaciones para continuar en otro momento.');
    }else if(index===2 && ctx.hallModules?.profile?.id==='artes'){
      levelGuide=arrivalGuide(ctx,ctx.scene,'El Ángel',ctx.hallModules.profile.guide.angel);
    }
    if (index>=4 && ctx.sceneFeatures?.tour360!==false) ctx.panoramaTour.show(museumTour,index-4);
    else ctx.panoramaTour.hide();
    ctx.voiceAssistant?.syncContext();
    ctx.teleport.refreshSurfaces();
    roomAssets.setActiveRoom(ctx.roomId,ctx.editorRoots[ctx.roomId]);
    overview.textContent = index ? 'Volver a la sala' : 'Vista inicial';
    hint.textContent = index >= 4 ? 'Mira alrededor · Vista para volver' : coarse.matches ?
      'Desliza para mirar · Toca Usar para interactuar' : '';
  }
  let walk=null;
  // Between unobstructed stations the live scene can give us real parallax.
  // For a blocked path, a headset, or reduced motion, use a stationary change.
  function clearPath(a,b,distance){
    const check=new THREE.Vector3(),steps=Math.ceil(distance/.15);
    for(let i=0;i<=steps;i++){
      const f=i/steps;
      check.set(a.x+(b.x-a.x)*f,1.65,a.z+(b.z-a.z)*f);
      if(!collision.canOccupyCapsule(check,{eyeHeight:1.65,height:1.65,radius:.26}))return false;
    }
    return true;
  }
  function placeVisitor(){
    const nav=ctx.panoramaTour,s=indoorTour[nav.index];
    if(!walk){ctx.cameraRig.position.set(s.x,.002,s.z);return;}
    const {duration,dest,from,to,start}=walk;
    const t=Math.min(1,(performance.now()-start)/duration),f=t*t*(3-2*t);
    ctx.cameraRig.position.set(s.x+(dest.x-s.x)*f,.002,s.z+(dest.z-s.z)*f);
    nav.orient({yaw:from.yaw+tour.offset(to.yaw-from.yaw)*f,pitch:from.pitch+(to.pitch-from.pitch)*f});
  }
  function inBuilding(){
    return ctx.panoramaTour?.active && ctx.panoramaTour.stops===indoorTour;
  }
  async function visitInterior(index){
    if(ctx.museum?.id!=='museo-panorama' && ctx.hallModules?.allows('interior')===false)return;
    if(ctx.room!==0 || ctx.sceneFeatures?.tour360===false || loading)return;
    photos.close();
    const nav=ctx.panoramaTour,stop=indoorTour[index];
    let animated=false;
    if(inBuilding()){
      const generation=nav.generation,a=indoorTour[nav.index],distance=Math.hypot(stop.x-a.x,stop.z-a.z);
      if(!ctx.vrMode&&!nav.reduced&&distance>0&&clearPath(a,stop,distance)){
        const duration=Math.min(1150,370+125*distance);
        const to=nav.pending?.arrival||{yaw:stop.heading,pitch:stop.tilt};
        walk={duration,dest:stop,from:nav.view(),to,start:performance.now()};
        animated=true;
        await new Promise(resolve=>setTimeout(resolve,duration));
      }else await nav.cover();
      if(stopped||!inBuilding()||nav.generation!==generation)return;
      walk=null;
    }
    ctx.input.reset();
    ctx.desktopFlight=false;ctx.desktopFlightAnchor=null;
    if(ctx.vrMode){
      const eye=ctx.teleport.headPosition();
      ctx.cameraRig.position.x+=stop.x-eye.x;ctx.cameraRig.position.z+=stop.z-eye.z;
    }else{
      ctx.cameraRig.position.set(stop.x,.002,stop.z);ctx.camera.position.set(0,1.65,0);
      ctx.cameraRig.quaternion.set(0,0,0,1);
    }
    ctx.resetCollisionPose();ctx.cameraRig.updateWorldMatrix(true,true);
    nav.show(indoorTour,index);
    if(animated){nav.reveal=0;nav.fade.visible=false;}
  }
  async function go(index, station) {
    if (loading || stopped || !Number.isInteger(index) || !rooms[index]) return;
    const modules=ctx.hallModules;
    const destination=station?.id==='paint'?'mural':index===2?'angel':index>=4?'galeria':null;
    if(destination && modules?.allows(destination)===false)return notice('Nivel no disponible en este proyecto.');
    photos.close();
    if(!index&&!station)ctx.hallModules?.home();
    if (inBuilding()) {walk=null;ctx.panoramaTour.hide();}
    if (ctx.room === index) {notice('');pose(index, station);return;}
    loading = true;ctx.input.reset();notice('Preparando el recorrido…');
    try {
      await Promise.all([roomAssets.prepareRoom(names[index],ctx.editorRoots[names[index]],{signal:events.signal}),rooms[index].prepare?.(ctx)]);
      if (stopped) return;
      await ctx.workshop.queue.catch(()=>{});
      if (stopped) return;
      if (ctx.panoramaTour.busy) await ctx.panoramaTour.cover();
      if (stopped) return;
      progress.remember();
      tools.leave();
      rooms[ctx.room].exit(ctx);entered = false;
      ctx.raycontrol.deactivateAll();ctx.teleport.cancel();enter(index, station);
      await progress.restorePending();
      notice('');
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
    for (const room of [hall,panorama,stereo,photo,vertigo,sound]) room.setup(ctx);
    if(local?.base==='empty')emptyStudio(ctx);
    const stations = [...gallery.workshopStations(snapshot.project.document.rooms.hall), ...activities];
    ctx.panoramaTour = new PanoramaTour(ctx,{
      navigate:index=>photos.scene?photos.visit(index):inBuilding()?visitInterior(index):go(tour.gallery[index].room),exit:()=>go(0),notice,
      blocked:()=>!!(ctx.workshopToolActive || ctx.publicDialogOpen || ctx.voicePanelOpen),
      unlock:()=>{ctx.desktopLook.unlock();ctx.input.reset();}
    });
    ctx.xrSceneMenu=new XRSceneMenu(ctx,{
      tours:()=>{
        const nav=ctx.panoramaTour;
        const rows=[];
        if(nav.active){
          rows.push(['panels','Paradas y puntos',()=>nav.xr.open('stops')],['settings','Audio y ajustes RV',()=>nav.xr.open('audio')]);
          rows.push(['leave','Salir de la visita',()=>nav.exit()]);
        }else if(ctx.hallModules?.profile){
          return ctx.hallModules.xrRows();
        }else{
          if(!ctx.room)rows.push(...(ctx.hallModules?.xrRows()||[]));
          if(!ctx.room&&ctx.sceneFeatures?.tour360!==false)rows.push(['indoors','Visita interior',()=>visitInterior(0)]);
          if(ctx.sceneFeatures?.tour360!==false)rows.push(['photos','Plaza e interior 360°',openPhotos]);
          if(ctx.sceneFeatures?.tour360!==false)rows.push(['gallery','Panoramas 360°',()=>go(tour.gallery[0].room)]);
          if(ctx.room)rows.push(['hall','Volver a la sala',()=>go(0)]);
        }
        return rows;
      }
    });
    progress = new MuseumProgress(ctx,snapshot.project,go,()=>!stopped && !ctx.vrMode);
    let scan;
    browser.onDispose(()=>scan?.close());
    const openCloud=name=>{
      if(ctx.hallModules?.allows(name)===false)return;
      const preset=tours.get(name);
      if(!preset||stopped||scan||ctx.vrMode||loading||ctx.sceneFeatures?.tour360===false)return;
      ctx.publicDialogOpen=true;ctx.input.reset();
      scan=openCloudTour({config:preset(),mixer:ctx.sceneAudio,
        onRender:canvas=>ctx.sceneCapture?.afterRender(canvas),
        onClose:()=>{scan=null;ctx.publicDialogOpen=false;ctx.input.reset();}});
    };
    ctx.openCloudTour = openCloud;
    controls = mountPublicControls(browser,{
      openPhotos,openCloud,
      sceneId:'original-hall',notice,openEditor,progress:()=>progress,
      stations,visit:station=>ctx.room && station?.id==='board' ? tools.focus(station) : go(0,station),
      roomTitle:()=>museumGuide(ctx).title,
      openTour:()=>go(tour.gallery[0].room), openInterior:()=>visitInterior(0),
      openMonitor:id=>go(0,stations.find(s=>s.id===id)),
      blocked:()=>loading ? 'Espera a que termine la visita.' : ctx.room ? 'Vuelve a la Sala principal para volar.' : '',
      actions:[{id:'workshop',label:'Taller',icon:'edit',action:()=>controls.openMenu()}]
    });
    const host = await controls.connectScene({
      model:snapshot.project.document,
      voice:browserVoicePort(ctx,{
        backendAvailable:configuration.backendAvailable===true, getUserId:getVoiceUserId,
        getSnapshot:()=>museumSnapshot(ctx,snapshot.project),
        localHelp:query=>{
          if(ctx.museum && /pieza|museo|exposici|obra|maqueta|vitrina|escultura|vasija|tr.ptico|sala|reto|qu[eé] veo/i.test(query))return ctx.museum.context().lastMessage;
          const topic = Object.keys(workshopHelp).find(word=>query.includes(word));
          if (topic) {
            const feature = topic==='metro'?'meter':(topic==='pizarra'||topic==='sketch'?'sketch':null);
            if (feature && !ctx.workshop?.[feature+'Enabled']) return 'Esa herramienta está desactivada en esta sala.';
            return (ctx.room && !feature ? 'Vuelve a la Sala principal con Vista. ' : '') + workshopHelp[topic];
          }
        }
      }),
      getTourState:()=>museumGuide(ctx)
    });
    if (!host || stopped) return null;
    const close = controls.closeMenu;
    ctx.lobbyScope=profile && profile.id!=='artes'?profile.id:null;
    tools = mountMuseumTools(browser, stations, {notice,close,openRooms,project:snapshot.project,empty:local?.base==='empty'});
    enter(0);
    const modules=mountHallModules(browser,{
      initial:profile,local,travel,controls,stations,placeStations:tools.placeStations,notice,go,names,openRooms,openPhotos,visitInterior,openCloud,
      blocked:()=>stopped||loading||!!scan,pose:()=>pose(0)
    });
    if(modules.profile)pose(0);
    ctx.world.execute(0,0);
    listen(overview,'click',()=>go(0));
    let uiElapsed = 0;
    let centerXR = false;
    ctx.beforeXRInput = () => {if (centerXR) {centerXR = false;pose(ctx.room,modules.studyView);}};
    browser.mountXR(byId('xr-action'), {className:'viewer-xr-button',spawn:[entry[0][0],0,entry[0][1]],
      buttonOptions:{enterLabel:'Realidad virtual',exitLabel:'Salir de RV',retryLabel:'Reintentar RV',unavailableLabel:'Realidad virtual'},
      onUnavailable:(details,button)=>help.open(details,button),
      afterChange:active=>{document.body.classList.toggle('immersive',active);centerXR = active;if(!active)pose(ctx.room,modules.studyView);}});
    browser.setFrameHandler({suspended:()=>!!scan,renderScene:()=>photos.scene,before({delta}){
      if (stopped) return;
      if (loading) {ctx.panoramaTour.tick();return;}
      modules.update();
      levelGuide?.update(!ctx.publicDialogOpen&&!ctx.workshop?.gesture&&!ctx.panoramaTour?.active);
      ctx.xrSceneMenu.tick();
      const destination = ctx.goto;ctx.goto = null;
      if (destination != null) {go(typeof destination === 'object' ? destination.room : destination);return;}
      if(photos.scene){ctx.panoramaTour.tick();photos.tick();return;}
      if (ctx.vrMode) trackedHead = ctx.xrLocomotion.constrainHead(trackedHead);
      else if(inBuilding())placeVisitor();
      else if (ctx.room !== 0) {
        const [left,right,back,front] = bounds[ctx.room] || [0,0,0,0], rig = ctx.cameraRig.position;
        rig.x = THREE.Math.clamp(rig.x,left,right);rig.z = THREE.Math.clamp(rig.z,back,front);
      }
      if (!ctx.publicDialogOpen) host.step(delta);
      controls.beforeRender(performance.now());
      time += delta;ctx.world.execute(delta,time);rooms[ctx.room].execute(ctx,delta,time);
      tools.update();
      ctx.panoramaTour.tick();
    },after({delta}){
      if (!loading && !ctx.room && !photos.scene) tools.after();
      controls.afterRender(delta);
      updateAim();
      uiElapsed += delta;
      if (uiElapsed > .2) {uiElapsed = 0;controls.update();}
    }});
    window.smartTwinViewer = Object.freeze({
      context:ctx, dispose:()=>browser.dispose(),
      getStats() {
        const stats = browser.stats();
        return {...stats, app:'public-viewer',sceneId:'original-hall',roomId:ctx.roomId,loading,moduleId:modules.profile?.id||null,activityId:modules.activity?.id||null,
          activeFunctions:ctx.voiceAssistant ? ['assistant.voice'] : [],requestsAPI:configuration.backendAvailable===true,
          frameCount:stats.frames,render:{...ctx.renderer.info.render},memory:{...ctx.renderer.info.memory},immersive:ctx.vrMode};
      }
    });
    browser.start();
    return browser;
  } catch (error) {await browser.dispose();throw error;}
}
