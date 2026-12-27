import checks from '../../packages/scene-capture/SurveyChecks.cjs';
import twin from '../../packages/scene-capture/TwinWriter.cjs';
import assetLimits from '../../packages/render-three/schema/asset-limits.js';
import quality from '../../packages/scene-capture/CaptureQuality.cjs';
import planner from '../../packages/scene-capture/CapturePlanner.cjs';
import {sector,sparseSector} from '../../packages/scene-capture/ScanRepair.mjs';
import {photoDetail} from '../../packages/scene-capture/PhotoSurface.mjs';
import {saveScene,sceneCameras,textureChoice} from '../../packages/scene-capture/ScanScene.mjs';
import {liveSurfaceView} from './LiveSurface.js';
import {depthLibrary} from './DepthScan.js';
import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import {rebuild} from './ScanRebuild.js';
import {linkState,repairHint} from '../../packages/scene-capture/CaptureGuide.mjs';
import {sphereGuide} from './SphereGuide.js';
import {roomGuide} from './RoomGuide.js';
import {ScanProject} from './ScanProject.js';
import {pointView} from './LivePointCloud.js';
import {PhotoMap,cloudPoints,fusionSources,reconstructedGroup} from '../../packages/scene-capture/PointFusion.mjs';
import {cameraTrack,coverageHint} from '../../packages/scene-capture/ScanRoutes.mjs';

function node(tag,text,parent){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  parent.append(el);return el;
}
function button(parent,text,action){
  const el=node('button',text,parent);
  el.type='button';el.onclick=action;return el;
}
function select(parent,title,options,value){
  const label=node('label',title,parent),el=node('select',undefined,label);
  for(const item of options)node('option',item.label,el).value=item.value;
  el.value=value;return el;
}

function cloudHint(trace){
  return trace?'Posiciones estimadas · Inicio verde y final amarillo. Arrastra para girar.':
    'Arrastra para girar. Acerca con dos dedos o la rueda.';
}

// The compact camera stays mounted underneath the route and cloud dialogs.
// Both manual and automatic shots commit through the same project writer.
function coveredSummary(progress,count){
  return progress.covered.size+'/'+count+' en vista rápida';
}
function mountCamera(session,ui){
  const {dialog,header,heading,strip,aside,surface:stage,footer,status,guide,connect,browse,
    modes,torch,camera,resolution,diagnostics,stillLabel,burstLabel,how,tips,shutter,refresh,stop}=ui;
  dialog.classList.add('st-guided');
  const saved=heading.querySelector('small');
  const manager=button(header,'Proyecto',()=>{stop();manage(session);});
  manager.name='scan-project';heading.after(manager);
  const route=node('select',undefined,strip);
  route.name='scan-route';route.setAttribute('aria-label','Ruta activa');
  const addRoute=button(strip,'+ Ruta',()=>{stop();manage(session,true);});
  addRoute.name='scan-add-route';
  strip.prepend(route,addRoute);
  const depth=depthLibrary(session,{node,button,strip,stop});
  const ghost=node('img',undefined,stage);ghost.alt='Referencia del recorrido';ghost.className='scan-ghost';
  const fusion=new PhotoMap();
  session.previewPoints=()=>session.autoModel?.partial||fusion.map;
  const mini=node('div',undefined,stage);mini.className='scan-mini';
  const overview=node('canvas',undefined,mini);
  const cloud=pointView(overview);
  const skin=node('canvas',undefined,mini);
  const mesh=liveSurfaceView(skin,session);
  const activeViewer=()=>skin.hidden?cloud:mesh;
  skin.hidden=true;
  const miniLabel=button(mini,'',expand);
  miniLabel.name='scan-live';miniLabel.setAttribute('aria-label','Ampliar nube 3D durante la captura');
  const actions=node('div',undefined,mini);
  const display=select(actions,'',[{value:'surface',label:'Textura'},{value:'rgb',label:'Puntos'},{value:'support',label:'Respaldo'}],'surface');
  display.name='scan-display';display.setAttribute('aria-label','Representación 3D en vivo');
  const caption=node('small','',mini);
  display.onchange=()=>{current=null;session.render();};
  button(actions,'−',()=>activeViewer().zoom(.82));
  button(actions,'+',()=>activeViewer().zoom(1.22));
  button(actions,'Centrar',()=>activeViewer().reset());
  button(actions,'Volver',expand);
  mini.onclick=e=>{if(!expanded&&e.target===caption)expand();};
  skin.onclick=overview.onclick=()=>{if(!expanded)expand();};
  let current,previousMap,expanded=false,summary='';
  function expand(){
    expanded=!expanded;
    mini.classList.toggle('is-open',expanded);
    if(session.previewPoints()&&skin.hidden){current=null;session.render();}
    miniLabel.setAttribute('aria-expanded',String(expanded));
    miniLabel.textContent=summary;
    miniLabel.setAttribute('aria-label',expanded?'Reducir la nube':'Ampliar la nube');
  }
  session.signal.addEventListener('abort',()=>{cloud.dispose();mesh.dispose();},{once:true});
  let pinned=false,link,guideIndex=-1,guideThumb;
  const reference=button(stage,'',()=>{pinned=!pinned;alignGuide();});
  reference.className='scan-reference';
  const lastView=node('img',undefined,reference);lastView.alt='Encuadre de referencia';
  const guideLabel=node('span','',reference);
  function alignGuide(){
    const number=session.sourceNumber(guideIndex);
    ghost.hidden=!pinned||!session.reference;
    guideLabel.textContent='Vista '+number+' · '+(pinned?'Ocultar':'Guía');
    reference.setAttribute('aria-pressed',String(!ghost.hidden));
  }
  const recall=node('small','',stage);recall.className='scan-recall';
  const toolbar=node('div',undefined,aside);toolbar.className='scan-toolbar';
  const report=node('strong','',toolbar);
  const reconstruct=button(toolbar,'Reconstruir 3D',()=>{stop();rebuild(session,{node,button});});
  reconstruct.className='primary';reconstruct.name='scan-rebuild';
  const config=button(toolbar,'Ajustes',()=>settings());config.name='scan-settings';
  const track=node('div',undefined,aside);track.className='scan-track';
  track.setAttribute('aria-label','Vistas de la ruta');
  const row=node('div',undefined,aside);row.className='scan-row';
  const end=button(row,'Seguir al final',async()=>{
    end.disabled=true;
    try{
      if(session.goal)await session.clearGoal();
      else{session.cursor=null;session.render(true);}
    }catch(e){session.message(e.message);}
    finally{end.disabled=busy;}
  });
  end.name='scan-end-guide';
  const tour=button(row,'Revisar fotos',()=>{stop();session.review('photos');});
  row.prepend(browse,connect);
  aside.prepend(toolbar,track,row);
  const details=node('dialog',undefined,document.body);details.className='scan-options';
  node('h2','Captura',details);
  const storage=node('small','',details);
  const autoLabel=node('label',undefined,details);
  const auto=node('input',undefined,autoLabel);
  auto.type='checkbox';auto.name='scan-auto-result';
  auto.checked=session.automaticFlow=true;
  node('span',' Guiar la captura, elegir fotos al importar y abrir el recorrido automáticamente',autoLabel);
  session.openResult=()=>rebuild(session,{node,button},undefined,true);
  node('p','Con dos vistas compatibles puedes ver un primer borrador. A partir de tres se contrasta la profundidad. Toca la miniatura para ampliar el avance. Al terminar el barrido o importar fotos, vídeo o ZIP se prepara el recorrido. Desactiva la apertura automática para revisar las tomas primero.',details);
  node('small','Interiores · Avanza en paralelo a la pared y repite desde otra altura. Exteriores · Rodea la fachada sin perder las esquinas. Objetos · Da una vuelta a su alrededor y otra desde más arriba. Mantén la lente y el zoom.',details);
  const plan=()=>planner.open({source:session.shots.map(id=>session.assets.get(id).file),signal:session.signal});
  button(details,'Planificar captura y revisar GPS',plan).name='scan-plan';
  details.append(camera.parentElement,resolution.parentElement,diagnostics,torch,stillLabel,burstLabel,how,tips);
  const performancePanel=node('details',undefined,details);
  node('summary','Prueba de cámara',performancePanel);
  const timing=node('p',undefined,performancePanel);
  timing.className='scan-camera-timing';
  function cameraReport(){
    const snapshot=ui.stats.report(),{events,video,writes}=snapshot;
    timing.textContent=[
      video?'Última señal '+video.width+' × '+video.height+(video.nominalFps?' · '+video.nominalFps+' fps nominales':''):'Aún sin señal de cámara',
      ...writes.map(r=>r.count+' vistas de '+(r.source==='sensor'?'sensor':'vídeo')+' · guardado P95 '+(r.p95Ms===10000?'≥ ':'')+r.p95Ms+' ms'),
      'Aperturas '+events.opened+' · Permisos denegados '+events.denied+' · Desconexiones '+events.disconnected+
      ' · Pausas en segundo plano '+events.background+' · Otros fallos '+(events.errors+events.unavailable)
    ].join(' · ');
    return snapshot;
  }
  performancePanel.ontoggle=()=>{if(performancePanel.open)cameraReport();};
  node('small','Esta sesión de cámara mide hasta guardar cada vista. El informe local excluye fotos, ubicación y archivos importados.',performancePanel);
  button(performancePanel,'Descargar prueba',()=>{
    surface.download(JSON.stringify(cameraReport(),null,2),'prueba-camara.json');
  }).name='scan-camera-report';
  button(details,'Volver',()=>details.close()).className='primary';
  details.onkeydown=e=>e.stopPropagation();
  function settings(){cameraReport();details.showModal();}
  modes.parentElement.hidden=true;
  modes.setAttribute('aria-label','Modo de captura');
  footer.insertBefore(modes,shutter);
  node('option','Guía 360°',modes).value='sphere';
  if((session.route.profile||'room')==='room'&&session.cursor===null&&session.route.log?.some(row=>row.sphere))modes.value='sphere';
  modes.options[0].textContent='Foto';modes.options[1].textContent='Libre';modes.options[2].textContent='Vídeo';
  const instructions=node('div',undefined,stage);instructions.className='scan-intro';
  const intro=node('b','',instructions);
  const description=node('p','',instructions);
  node('small','Las fotos se guardan en este navegador.',instructions);
  function explain(){
    const guided=session.automaticFlow&&(modes.value==='auto'||modes.value==='video');
    if(modes.value==='sphere'){
      intro.textContent='Guía 360°';
      description.textContent='Gira el móvil hasta que el aro blanco rodee el punto amarillo fijo. Mantén el móvil quieto para tomar la foto. El gris indica lo que falta. Sin sensor se activa el barrido libre.';
      return;
    }
    intro.textContent=guided?'Escaneo automático':modes.value==='native'?'Usa la cámara del dispositivo':modes.value==='video'?'Graba un desplazamiento corto':modes.value==='photo'?'Captura una vista a la vez':'Empieza con un barrido';
    description.textContent=guided?'Avanza de lado, primero al frente y luego hacia arriba y abajo. Se guardan vistas diferentes automáticamente. Toca el mapa para ver qué falta. Al terminar, pulsa Ver escena.':'Mantén un borde de la toma anterior en pantalla.';
  }
  auto.onchange=()=>{session.automaticFlow=auto.checked;explain();refresh();};
  modes.addEventListener('change',explain);explain();
  const more=node('details',undefined,instructions);more.className='scan-more';
  node('summary','Personalizar captura',more);
  button(more,'Planificar fotos o dron',plan).name='scan-plan-start';
  session.signal.addEventListener('abort',()=>{details.close();details.remove();},{once:true});
  session.sphere=sphereGuide(session,{node,button,stage,modes,guide,details,connect,shutter,shootTarget:ui.shootTarget});
  const drawRoom=roomGuide(session,{node,button,stage,details,instructions:more,resolution,refresh});
  let busy=false,live=false,lastLookup=0,routeId=null;
  session.setBusy=(locked,stream,automatic,writing)=>{
    if(busy!==locked)for(const tile of track.children)tile.disabled=locked;
    depth.lock(locked);
    busy=locked;live=stream;drawRoom(live);stage.classList.toggle('streaming',stream);
    session.sphere.running(automatic&&stream,writing);
    instructions.hidden=live||!!session.shots.length;
    manager.disabled=route.disabled=addRoute.disabled=locked;
    tour.disabled=end.disabled=locked;
    connect.hidden=!live;
    reconstruct.disabled=config.disabled=locked;
    if(!stream){recall.textContent='';pinned=false;ghost.hidden=true;}
    reference.hidden=!stream||!session.reference;
  };
  session.message=text=>{status.textContent=text;};
  session.guide=(sample,info,auto,recording)=>{
    const scanning=auto||recording,n=session.cursor??session.total;
    let action;
    if(scanning){
      const pending=session.pendingDepth;
      const active=recording?'Vídeo continuo':'Barrido continuo';
      const blocked=!info.ready&&(sample.detail<3||info.light<26||info.light>240||info.clipped>.55);
      const provisional=link?.provisional;
      const goal=session.goal;
      action=blocked||info.hold==='soft'?info.warning:goal?session.goalHint||repairHint(goal):
        session.roomHint||(info.reseed?'→ Continúa en la nueva zona':info.ready?active:'→ Desplázate de lado');
      const message=session.analysisError||session.retryReason||
        (provisional?'Tramo provisional · '+(link.anchor!=null?'Último enlace en vista '+session.sourceNumber(link.anchor):'Buscando enlace'):
          n<2?'Cambia de posición para captar profundidad.':n===2?'Una vista más para contrastar la profundidad.':
          pending?'Captura activa · '+pending+(pending===1?' tramo en cálculo':' tramos en cálculo'):
          'Captura activa · '+session.total+' vistas guardadas');
      if(status.textContent!==message)status.textContent=message;
    }else if(modes.value==='auto'){
      action=session.goal?session.goalHint||repairHint(session.goal):n?'Barrido en pausa · '+n+(n===1?' vista':' vistas'):'Listo para iniciar';
      guide.dataset.ready='false';
    }
    if(scanning&&session.freeNotice?.until>performance.now())status.textContent=session.freeNotice.text;
    if(action&&guide.textContent!==action)guide.textContent=action;
    if(session.shots.length>2&&Date.now()-lastLookup>1200){
      const seen=session.recall(sample.pixels);
      recall.textContent=seen===undefined?'':'Similar a la vista '+session.sourceNumber(seen);
      lastLookup=Date.now();
    }
    return !!action;
  };
  route.onchange=async()=>{
    stop();dialog.inert=true;route.disabled=true;
    try{await session.changeRoute(route.value);}
    catch(e){route.value=session.project.active;session.message(e.message);}
    finally{dialog.inert=false;route.disabled=false;}
  };
  session.review=(mode,index)=>review(session,mode,index);
  session.render=(changed=false)=>{
    if(session.signal.aborted)return;
    const progress=session.progress,n=session.shots.length;
    drawRoom(live,progress);
    link=linkState(session.shots,session.assets,session.cursor??n,session.joined,session.model);
    storage.textContent=session.total+' originales · '+n+' vistas en el móvil · '+(session.used/1048576).toFixed(1)+' / '+Math.floor(session.capacity/1048576)+' MiB';
    depth.refresh();
    const done=session.route.complete;
    const issues=progress.issues;
    saved.textContent=session.store.temporary?'Temporal · Descarga antes de salir':
      session.project.done?'Proyecto finalizado':session.project.revision?'Guardado en este navegador':'Solo en este navegador';
    if(session.total>n)saved.textContent=(session.store.temporary?'Temporal':'Guardadas')+' · '+session.total+' fotos · '+n+' en vista previa';
    if(changed){
      route.replaceChildren();
      for(const r of session.project.routes)node('option',(r.complete?'✓ ':'')+r.name,route).value=r.id;
      route.value=session.project.active;
      if(routeId!==route.value){
        if(routeId!==null&&['sphere','auto'].includes(modes.value)){
          modes.value=(session.route.profile||'room')==='room'&&session.cursor===null&&session.route.log?.some(row=>row.sphere)?'sphere':'auto';
          explain();
        }
        routeId=route.value;ghost.hidden=true;pinned=false;recall.textContent='';
      }
      const numbers=new Map(session.originals.map((key,i)=>[key,i+1]));
      const previous=new Map([...track.children].map(tile=>[tile.dataset.key,tile]));
      const tiles=[];
      for(const [index,key] of session.shots.entries()){
        const existing=previous.get(key);
        if(existing&&existing===track.children[index]&&existing.dataset.number===String(numbers.get(key))){tiles.push(existing);continue;}
        const tile=button(track,'',()=>{if(!busy){stop();session.review('photos',index);}});
        tiles.push(tile);tile.dataset.key=key;
        tile.dataset.number=numbers.get(key);
        tile.title='Revisar vista '+tile.dataset.number;
        const thumb=node('img',undefined,tile);
        thumb.alt='Vista '+(index+1);thumb.src=session.assets.get(key).thumb;
        node('small',tile.dataset.number,tile);
      }
      // Append without detaching and decoding the entire strip on every shot.
      const stable=tiles.length>=track.childElementCount&&
        [...track.children].every((tile,i)=>tile===tiles[i]);
      if(stable)track.append(...tiles.slice(track.childElementCount));
      else track.replaceChildren(...tiles);
      track.hidden=!n;
      const active=tiles[(session.cursor??n)-1];
      if(active){
        track.scrollLeft=active.offsetLeft-track.offsetLeft-track.clientWidth/2+30;
        track.scrollTop=active.offsetTop-track.offsetTop-track.clientHeight/2+30;
      }
    }
    guideIndex=session.goal?session.shots.indexOf(session.goal.anchor):
      link?.provisional&&link.anchor!=null?link.anchor:(session.cursor??n)-1;
    const ref=session.assets.get(session.shots[guideIndex]);
    if(guideThumb!==ref?.thumb){
      guideThumb=ref?.thumb;
      if(guideThumb){
        lastView.src=ghost.src=guideThumb;
        stage.style.setProperty('--last-shot','url("'+guideThumb+'")');
      }else{
        stage.style.removeProperty('--last-shot');ghost.removeAttribute('src');ghost.hidden=true;
      }
    }
    reference.hidden=!live||!ref;alignGuide();
    stage.classList.toggle('has-preview',!!session.reference);
    const registered=session.model?.registration;
    const used=new Set(registered?registered.flatMap(g=>g.stations.map(p=>p.index)):session.model?.groups.flat().flatMap(m=>m.refs));
    // Distinguish a missing link between coordinate frames from a bad
    // photograph. A useful view can participate in several windows.
    const flags=new Set(issues.map(v=>v.suspect??v.index+1).filter(i=>!used.has(i)&&!progress.covered.has(i)));
    const weak=registered?.flatMap(g=>g.stations.filter(c=>c.features<40).map(c=>c.index))||[];
    for(const i of weak)flags.add(i);
    const active=(session.cursor??n)-3;
    const resultAt=i=>i>=0?session.assets.get(session.shots.slice(i,i+3).join(':')):null;
    const recent=resultAt(active);
    [...track.children].forEach((tile,i)=>{
      tile.dataset.state=flags.has(i)?'gap':used.has(i)||progress.covered.has(i)?'ok':'pending';
      tile.classList.toggle('current',i===(session.cursor??n)-1);
      tile.disabled=busy;
      tile.setAttribute('aria-label','Vista '+tile.dataset.number+(flags.has(i)?', revisar enlace':used.has(i)?', en el modelo':progress.covered.has(i)?', con profundidad':', pendiente'));
    });
    tour.hidden=!n;end.hidden=session.cursor===null;
    end.textContent=session.goal?'Terminar refuerzo':'Seguir al final';
    const processed=progress.windows-progress.pending;
    report.textContent=done?'Ruta finalizada':progress.pending?'Construyendo · '+processed+' de '+progress.windows+' tramos':
      issues.length?issues.length+(issues.length===1?' tramo por revisar':' tramos por revisar'):progress.ready?'Ruta enlazada · '+n+' vistas':n+' de 3 vistas iniciales';
    reconstruct.hidden=n<3;
    reconstruct.textContent=session.model?'Ver modelo':issues.length&&n>=5?'Unir recorrido':'Reconstruir 3D';
    if(done)report.textContent=session.route.partial?'Cerrada con huecos':'Ruta finalizada';
    else if(session.model)report.textContent=registered?used.size+'/'+n+' cámaras · '+registered.length+(registered.length===1?' grupo':' grupos'):used.size+' fotos en mallas';
    else if(n>=3){
      if(issues.length)report.textContent=coveredSummary(progress,n);
      else if(progress.pending)report.textContent='Calculando '+processed+'/'+progress.windows;
    }
    const joined=!!session.model?.groups.length;
    const local=progress.groups.find(g=>g.first<=active&&active+2<=g.last)||progress.groups.at(-1);
    const joint=live&&!done?session.overview(progress):null;
    const combined=joint&&joint.indices.length>(local?.parts.length||0)+2;
    const pair=!joined&&!combined&&!local&&n<=5?session.pair:null;
    const group=joined?reconstructedGroup(fusionSources(session.model.groups[0],session.model.fused?.[0])):combined?reconstructedGroup(joint.meshes):
      pair?reconstructedGroup([pair]):local;
    const partial=session.autoModel?.partial;
    const map=partial||fusion.sync(group);
    mini.hidden=!map?.size;
    if(!map?.size){
      current=previousMap=null;
      if(expanded)expand();
      cloud.set(null);mesh.update(null);
    }else{
      const latest=partial?partial.frames:group.parts.at(-1).part;
      if(current!==latest||previousMap!==map){
        current=latest;previousMap=map;
        const anchor=partial?null:group.parts[0].part;
        const textured=!partial&&display.value==='surface'&&mesh.update(group);
        overview.hidden=textured;skin.hidden=!textured;
        if(!textured)cloud.set(map,expanded?null:anchor,display.value==='support'?'support':'rgb');
      }
      const many=progress.groups.length>1;
      summary=map.size.toLocaleString('es-EC')+' puntos';
      miniLabel.textContent=summary;
      if(partial)caption.textContent='Construyendo · '+partial.frames+(partial.frames===1?' superficie':' superficies');
      else if(pair)caption.textContent='Provisional · Vistas 1 y 2';
      else if(joined)caption.textContent=registered?'Modelo · '+registered[0].stations.length+' cámaras'+
        (registered.length>1?' · Grupo 1 de '+registered.length:''):'Modelo · Malla parcial';
      else if(combined)caption.textContent='Avance · '+joint.indices.length+' cámaras · Hasta la vista '+joint.end;
      else caption.textContent=(display.value==='support'?'Ámbar · un tramo. Verde · varios. ':skin.hidden?'Puntos · ':'Textura · ')+
        (group.first+1)+'–'+(group.last+1)+(many?' · '+progress.groups.length+' partes':'');
      if(pair)report.textContent='Borrador de 2 vistas';
      else if(combined)report.textContent=joint.indices.length+' cámaras enlazadas · Vista rápida';
      else if(!session.model&&!done&&!progress.pending){
        report.textContent=many?progress.groups.length+' partes · Revisar':progress.ready?(session.store.temporary?'Nube 3D temporal':'Nube 3D enlazada'):'Nube 3D parcial';
      }
    }
    if(session.autoModel){
      report.textContent=session.autoModel.label;
      reconstruct.textContent='Ver avance';
    }
    const cursor=session.cursor;
    status.textContent=session.analysisError||(session.autoModel?'Preparando la escena. Puedes reanudar el barrido.':'')||(session.goal?'Vista '+session.sourceNumber(guideIndex)+' · '+repairHint(session.goal):
      cursor!==null?'Añadiendo después de la vista '+session.sourceNumber(cursor-1)+'. Pulsa Seguir al final al terminar.':
      done?'Vuelve a Proyecto para abrir otra ruta.':
      weak.length?'Modelo guardado. Pocas referencias en '+(weak.length===1?'la vista ':'las vistas ')+weak.slice(0,6).map(i=>i+1).join(', ')+'. Comprueba el enfoque.':
      session.model?'Modelo guardado. Pulsa Ver modelo para abrirlo.':
      recent?.error&&recent.odd==null?'Foto guardada. Falta profundidad en la vista '+(active+2)+'. Prueba otra posición lateral.':
      recent?.count&&live?'Vista '+session.sourceNumber(active+1)+' con profundidad. Puedes continuar.':
      issues[0]?.suspect!=null?'La vista '+(issues[0].suspect+1)+' tiene otro formato. Tócala para sustituirla.':
      issues.length?'Vista rápida incompleta. Pulsa '+reconstruct.textContent+' para comprobar los enlaces con todas las fotos.':
      n<3?(n===2?'Una toma más para comprobar la profundidad.':'Cambia de posición para ver el primer avance con dos tomas.'):
      progress.pending?'Puedes seguir capturando mientras se calcula la nube.':
      coverageHint(group?.parts.at(-1).part.tiles)||'Vistas enlazadas. Sigue avanzando o finaliza la ruta en Proyecto.');
    if(session.used>session.capacity*.87&&!done)status.textContent=storage.textContent+' · Prepara otra ruta.';
    if(session.store.temporary)status.textContent='Sin guardado local. Descarga antes de salir.';
    refresh();
    session.redraw?.();
  };
  session.render(true);
}

async function saveOriginals(session,all,notify){
  const file=await session.archive(all,notify);
  session.signal.throwIfAborted();
  surface.download(file,all?'proyecto-escaneo.zip':'ruta-escaneo.zip','application/zip');
  notify('Comprueba la descarga antes de borrar el proyecto.');
}

// Load a single original on demand, including shots omitted from the live model.
function originalBrowser(session,panel){
  const keys=session.originals;
  const viewer=node('details',undefined,panel);
  node('summary','Ver los '+keys.length+' originales',viewer);
  const controls=node('div',undefined,viewer);
  const prev=button(controls,'Anterior',()=>move(-1));
  const next=button(controls,'Siguiente',()=>move(1));
  const range=node('input',undefined,viewer);
  range.type='range';range.min=1;range.max=keys.length;range.value=keys.length;
  range.name='scan-original';range.setAttribute('aria-label','Número de foto original');
  const index=node('small','',viewer);
  const photo=node('img',undefined,viewer);photo.className='scan-original';
  let version=0,url;
  function clear(){
    version++;photo.removeAttribute('src');
    if(url)URL.revokeObjectURL(url);
    url=null;
  }
  async function draw(){
    clear();
    if(!viewer.open||!panel.isConnected)return;
    const n=Number(range.value),token=version;
    prev.disabled=n===1;next.disabled=n===keys.length;
    photo.alt='Foto '+n+' de '+keys.length;
    index.textContent=photo.alt;
    try{
      const [entry]=await session.store.read([keys[n-1]]);
      if(version!==token||!panel.isConnected)return;
      url=URL.createObjectURL(entry.file);
      photo.src=url;
      index.textContent+=session.shots.includes(keys[n-1])?' · En vista previa':' · Solo en originales';
    }catch{if(token===version)index.textContent='No se pudo abrir la foto '+n+'.';}
  }
  function move(step){range.value=Number(range.value)+step;draw();}
  range.oninput=viewer.ontoggle=draw;
  return clear;
}

function manage(session,add=false){
  const panel=node('dialog',undefined,document.body);panel.className='scan-options';
  const title=node('h2','Mi proyecto',panel);
  const name=node('input',undefined,node('label','Nombre del proyecto',panel));
  name.maxLength=60;name.value=session.project.name;
  const actions=node('div',undefined,panel);
  const saved=node('input',undefined,panel);
  saved.type='file';saved.accept='.stwin';saved.name='open-scan-twin';saved.hidden=true;
  button(panel,'Previsualizar escena de Studio (.stwin)',()=>saved.click()).name='scan-open-twin';
  saved.onchange=()=>{
    const file=saved.files[0];saved.value='';
    if(!file)return;
    run(async()=>{
      notify('Abriendo escena desde este dispositivo…');
      const bundle=await twin.unpack(file,assetLimits.MAX_ASSET_BYTES);
      const {previewTwin}=await import(/* webpackChunkName: "scan-twin" */ './ScanTwin.js');
      await previewTwin(bundle,{file,signal:session.signal});
      notify('Puedes elegir otra escena sin cambiar el proyecto actual.');
    });
  };
  const current=select(panel,'Proyectos en este navegador',session.projects.map(p=>({value:p.id,label:p.name})),session.project.id);
  current.name='project-list';
  current.hidden=session.projects.length<2;current.parentElement.hidden=current.hidden;
  checks.mobile({node,button,select},panel);
  const clear=session.total>session.shots.length?originalBrowser(session,panel):null;
  const close=()=>{clear?.();session.signal.removeEventListener('abort',close);session.redraw=null;panel.close();panel.remove();};
  const message=node('p','',panel);message.setAttribute('role','status');
  const notify=text=>{message.textContent=text;};
  let busy=false;
  const run=async(task,leave=false)=>{
    if(busy)return;
    busy=true;panel.inert=true;
    try{
      await task();
      if(leave)close();else render();
    }catch(e){notify(e.message);}
    finally{busy=false;panel.inert=false;}
  };
  button(actions,'Guardar nombre',()=>run(async()=>{
    if(!name.value.trim())throw Error('Escribe un nombre.');
    await session.update(p=>{p.name=name.value.trim();});
    notify('Nombre guardado.');
  }));
  button(actions,'Nuevo proyecto',()=>run(()=>session.changeProject(null,'Recorrido '+(session.projects.length+1)),true));
  current.onchange=()=>run(()=>session.changeProject(current.value),true);
  const zip=node('input',undefined,panel);
  zip.type='file';zip.accept='.zip,application/zip';zip.name='scan-open-zip';zip.hidden=true;
  const restore=button(panel,'Abrir copia ZIP',()=>zip.click());
  restore.name='project-restore';actions.after(restore);
  zip.onchange=()=>{
    const file=zip.files[0];zip.value='';
    if(file)run(async()=>{
      await session.importRoute(file,notify);
      session.prepareModel(true);
    },true);
  };
  const clips=session.route.clips.map(id=>session.assets.get(id)).filter(clip=>clip?.size);
  if(clips.length!==session.route.clips.length)notify('Faltan vídeos locales en esta ruta. Conserva la copia original.');
  let extract;
  if(clips.length){
    const list=select(panel,'Vídeos de la ruta',clips.map((clip,index)=>({
      value:String(index),label:'Vídeo '+(index+1)+' · '+(clip.size/1048576).toFixed(1)+' MiB'
    })),'0');
    list.name='project-clip';
    const clipActions=node('div',undefined,panel);clipActions.className='scan-exports';
    button(clipActions,'Guardar vídeo',()=>{
      const clip=clips[Number(list.value)];
      surface.download(clip,'Video-'+(Number(list.value)+1)+(clip.type.includes('mp4')?'.mp4':'.webm'),clip.type);
    });
    extract=button(clipActions,'Extraer fotos del vídeo',()=>run(async()=>{
      await session.import([clips[Number(list.value)]],true,true,notify);
      session.prepareModel();
    },true));
    extract.name='project-clip-extract';
  }
  const summary=node('strong','',panel);
  const routes=node('div',undefined,panel);routes.className='scan-routes';
  const routeName=node('input',undefined,node('label','Nombre de la ruta actual',panel));
  routeName.maxLength=60;routeName.value=session.route.name;
  const routeActions=node('div',undefined,panel);
  button(routeActions,'Renombrar ruta',()=>run(async()=>{
    if(!routeName.value.trim())throw Error('Escribe el nombre de la ruta.');
    await session.update((p,r)=>{r.name=routeName.value.trim();});
    notify('Nombre guardado.');
  }));
  const finish=button(routeActions,'Finalizar ruta',()=>run(async()=>{
    const partial=!session.route.complete&&!session.unified&&!session.progress.ready;
    if(partial&&(!session.model||session.progress.pending))throw Error('Revisa los tramos pendientes antes de finalizar.');
    if(partial&&!window.confirm('Quedan partes sin enlazar. ¿Cerrar la ruta con huecos y conservar todas las fotos para Studio?'))return;
    await session.update((p,r)=>{r.complete=!r.complete;r.partial=partial;p.done=false;});
    notify(session.route.complete?'Ruta finalizada. Puedes crear otra o terminar el proyecto.':'Puedes seguir capturando.');
  }));
  finish.name='route-finish';
  const removeRoute=button(panel,'Eliminar ruta actual',()=>{
    if(window.confirm('¿Eliminar la ruta «'+session.route.name+'» con todas sus fotos y vídeos?'))
      run(()=>session.removeRoute(),true);
  });
  removeRoute.name='route-remove';removeRoute.className='danger';
  const newName=node('input',undefined,node('label','Nueva ruta',panel));
  newName.maxLength=60;newName.placeholder='Ej. Pasillo, fachada o vista superior';
  button(panel,'Crear ruta',()=>run(()=>session.changeRoute(null,newName.value.trim()||'Ruta '+(session.project.routes.length+1)),true)).name='route-create';
  const complete=button(panel,'Finalizar proyecto',()=>run(async()=>{
    if(!session.project.routes.every(r=>r.complete))throw Error('Finaliza cada ruta primero.');
    await session.update(p=>{p.done=!p.done;});
    notify(session.project.done?'Proyecto finalizado. Descarga una copia de tus referencias.':'Proyecto abierto.');
  }));
  complete.className='primary';complete.name='project-finish';
  const downloads=node('div',undefined,panel);downloads.className='scan-exports';
  button(downloads,'Guardar proyecto ZIP',()=>run(()=>saveOriginals(session,true,notify))).name='project-backup';
  button(downloads,'Eliminar proyecto',()=>{
    if(window.confirm('¿Eliminar definitivamente «'+session.project.name+'» y todas sus fotos, rutas, nubes AR y vídeos locales?'))
      run(()=>session.erase(),true);
  }).className='danger';
  node('small','Solo se guarda en este navegador. Exporta las nubes AR por separado. Abrir un ZIP crea un borrador nuevo con fotos, vídeos, máscaras y rutas. La geometría se vuelve a calcular. Finalizar indica tu revisión, sin certificar medidas.',panel);
  button(panel,'Volver',close);
  panel.oncancel=e=>{e.preventDefault();if(!busy)close();};
  panel.onkeydown=e=>e.stopPropagation();
  function render(){
    const p=session.project,progress=session.progress;
    title.textContent=p.done?'Proyecto finalizado':'Mi proyecto';
    summary.textContent=p.routes.filter(r=>r.complete).length+' de '+p.routes.length+' rutas finalizadas';
    routes.replaceChildren();
    for(const r of p.routes){
      const line=button(routes,r.name+' · '+(r.log?.length??r.shots.length)+' vistas'+(r.clips.length?' · '+r.clips.length+' vídeos':'')+' · '+(r.partial?'Con huecos':r.complete?'Lista':'En curso'),
        ()=>run(()=>session.changeRoute(r.id),true));
      line.disabled=p.active===r.id;
    }
    if(extract)extract.hidden=session.locked;
    removeRoute.hidden=p.routes.length<2||session.locked;
    finish.textContent=session.route.complete?'Reabrir ruta':!session.unified&&!progress.ready&&session.model?'Cerrar con huecos':'Finalizar ruta';
    finish.disabled=!session.route.complete&&!session.unified&&!progress.ready&&(!session.model||!!progress.pending);
    complete.textContent=p.done?'Reabrir proyecto':'Finalizar proyecto';
    complete.disabled=!p.routes.every(r=>r.complete);
    if((!message.textContent||message.textContent==='Calculando…')&&!session.route.complete)notify(session.unified?'Cámaras enlazadas. Revisa la malla en Ver modelo antes de finalizar.':progress.pending?'Calculando…':progress.ready?
      'Comprueba el recorrido antes de cerrar la ruta.':'Faltan vistas o enlaces. Consulta Nube 3D.');
  }
  session.signal.addEventListener('abort',close,{once:true});
  session.redraw=render;render();panel.showModal();
  if(add)newName.focus();
}


function review(session,mode='cloud',index=session.shots.length-1){
  const dialog=node('dialog',undefined,document.body);
  dialog.className='st-survey st-scan-preview';
  dialog.setAttribute('aria-label','Vista previa del escáner');
  const head=node('header',undefined,dialog),title=node('div',undefined,head);
  node('strong',session.route.name,title);
  const caption=node('small','',title);
  const toggle=button(head,'',()=>{
    pause();mode=mode==='photos'?'cloud':'photos';render();
  });
  toggle.name='scan-toggle';
  button(head,'Cerrar',close);
  const main=node('main',undefined,dialog),strip=node('div',undefined,main);
  const colors=select(strip,'Vista',[{label:'Color original',value:'rgb'},{label:'Profundidad',value:'depth'},
    {label:'Trayecto',value:'path'}],'rgb');
  const controls=[button(strip,'−',()=>view.zoom(.8)),button(strip,'+',()=>view.zoom(1.25)),button(strip,'Centrar',()=>view.reset())];
  const tour=node('div',undefined,main);
  button(tour,'Anterior',()=>{pause();step(-1);});
  const play=button(tour,'Recorrer',()=>{
    if(timer){pause();return;}
    play.textContent='Pausar';timer=setInterval(()=>step(1),1400);step(1);
  });
  play.name='scan-play';
  button(tour,'Siguiente',()=>{pause();step(1);});
  const stage=node('section',undefined,main),canvas=node('canvas',undefined,stage);
  const photo=node('img',undefined,stage);photo.alt='Foto del recorrido';
  const detailZoom=photoDetail(stage,photo,button,pause);
  const overlay=node('canvas',undefined,stage);
  overlay.className='scan-density';overlay.width=600;overlay.height=400;
  overlay.setAttribute('aria-hidden','true');
  const coverage=button(stage,'Cobertura',()=>{
    pause();showCoverage=!showCoverage;render();
  });
  coverage.name='scan-coverage';
  let inspected,selectedSector;
  overlay.onclick=e=>{
    const box=overlay.getBoundingClientRect();
    const scale=Math.min(box.width/overlay.width,box.height/overlay.height);
    const u=.5+(e.clientX-box.left-box.width/2)/(overlay.width*scale);
    const v=.5+(e.clientY-box.top-box.height/2)/(overlay.height*scale);
    if(u>=0&&v>=0&&u<=1&&v<=1){
      pause();selectedSector=sector(u,v);render();
    }
  };
  function showDensity(part){
    coverage.hidden=mode!=='photos'||!part;
    overlay.hidden=coverage.hidden||!showCoverage;
    coverage.textContent=showCoverage?'Ocultar cobertura':'Cobertura';
    repairArea.hidden=overlay.hidden||session.locked||!part?.observed||!part.uv;
    if(overlay.hidden)return;
    if(inspected!==index){
      inspected=index;selectedSector=part.patch?.region??sparseSector(part)??14;
    }
    area.value=String(selectedSector);
    undo.hidden=!part.patch;
    improve.textContent=part.patch?'Sustituir mejora de esta vista':'Reconstruir zona';
    const corrected=part.patch&&part.patch.region===selectedSector;
    areaInfo.textContent=corrected?'Zona reforzada · '+(part.count-part.patch.count)+' muestras nuevas. Guarda desde Nube 3D.':
      'Fila '+(1+Math.floor(selectedSector/6))+' · columna '+(1+selectedSector%6)+' · '+part.tiles[selectedSector]+' muestras.';
    overlay.height=Math.round(overlay.width*part.height/part.width);
    const ctx=overlay.getContext('2d');
    const w=overlay.width/6,h=overlay.height/4;
    const threshold=Math.max(3,[...part.tiles].sort((a,b)=>a-b)[12]*.2);
    for(const [cell,value] of part.tiles.entries()){
      const x=(cell%6)*w,y=Math.floor(cell/6)*h;
      ctx.fillStyle=value<threshold?'#ffaf4077':'#50ffcd24';
      ctx.fillRect(x,y,w,h);
      ctx.strokeStyle=value<threshold?'#ffca76':'#b2ffea99';
      ctx.lineWidth=1.5;ctx.strokeRect(x+1,y+1,w-2,h-2);
      if(selectedSector===cell&&!repairArea.hidden){
        ctx.lineWidth=5;ctx.strokeStyle='#fff';ctx.strokeRect(x+3,y+3,w-6,h-6);
      }
    }
  }
  const loading=node('p','',stage);loading.setAttribute('role','status');
  const hint=node('small','',main);
  const side=node('aside',undefined,dialog);
  const stats=node('strong','',side);
  const repairArea=node('fieldset',undefined,side);
  repairArea.className='scan-repair-area';
  node('legend','Mejorar una zona',repairArea);
  const area=select(repairArea,'Zona',Array.from({length:24},(_,i)=>({
    value:String(i),label:'Fila '+(Math.floor(i/6)+1)+' · columna '+(i%6+1)
  })),'0');
  area.name='scan-sector';
  area.onchange=()=>{pause();selectedSector=Number(area.value);render();};
  const areaInfo=node('small','',repairArea);
  async function revise(region){
    pause();
    improve.disabled=undo.disabled=erase.disabled=area.disabled=true;
    notify('Comparando otros ángulos de la vista '+(index+1)+'…');
    try{
      const n=await session.improve(index,region,saving.signal);
      notify(n?'Se añadieron '+n+' muestras en la nube. Guarda la escena desde Nube 3D.':'Se restauró la zona original.');
    }catch(e){if(!saving.signal.aborted)notify(e.message);}
    finally{improve.disabled=undo.disabled=erase.disabled=area.disabled=false;}
  }
  const improve=button(repairArea,'Reconstruir zona',()=>revise(selectedSector));
  improve.name='scan-refine';improve.className='primary';
  const undo=button(repairArea,'Deshacer mejora',()=>revise(null));
  undo.name='scan-restore';
  const build=button(side,'Reconstruir en 3D',()=>{
    const target=mode==='photos'?index:undefined;
    close();rebuild(session,{node,button},target);
  });
  build.className='primary';build.name='scan-rebuild-preview';
  const groups=select(side,'Nubes enlazadas por separado',[],'');
  groups.onchange=()=>{part=Number(groups.value);render();};
  const feedback=node('p','',side);
  const retry=button(side,'Buscar enlaces en tomas anteriores',async()=>{
    retry.disabled=true;
    try{await session.retryLinks();}catch(e){notify(e.message);}finally{retry.disabled=false;}
  });
  retry.name='scan-retry-links';
  const repair=button(side,'',()=>{pause();mode='photos';index=issue.suspect??issue.index;render();});
  repair.name='scan-repair';
  const insert=button(side,'Añadir después de esta vista',async()=>{
    try{await session.clearGoal();}catch(e){notify(e.message);return;}
    session.cursor=index+1;session.render(true);close();
  });
  insert.className='primary';insert.name='scan-insert';
  const erase=button(side,'Eliminar esta vista',async()=>{
    pause();
    if(!window.confirm('¿Eliminar la vista '+(index+1)+' de esta ruta y recalcular los tramos afectados?'))return;
    erase.disabled=true;
    try{await session.remove(index);}
    catch(e){notify(e.message);}
    finally{erase.disabled=false;}
  });
  erase.name='scan-remove';
  node('small','Profundidad relativa, sin escala física. Cada nube reúne solo los tramos que se pudieron enlazar.',side);
  const textures=textureChoice(node,side,session);
  const scene=button(side,'Guardar escena para Studio',async()=>{
    if(!group||scene.disabled)return;
    scene.disabled=true;
    const native=textures.value==='original';
    const refs=session.shots.map(id=>session.assets.get(id));
    try{await saveScene(fusion.sync(group),session,i=>native?refs[i].file:refs[i].enhanced?.file||refs[i].file,
      sceneCameras(group.parts),saving.signal,notify,false,native);}
    catch(e){if(!saving.signal.aborted)notify(e.message);}
    finally{scene.disabled=false;}
  });
  scene.name='scan-save-scene';scene.className='primary';
  const saving=new AbortController();
  side.insertBefore(scene,build);
  scene.after(textures.parentElement);
  const originals=button(side,'Guardar ruta ZIP',async()=>{
    originals.disabled=true;
    try{await saveOriginals(session,false,notify);}
    catch(e){notify(e.message);}
    finally{originals.disabled=false;}
  });
  const clip=session.lastClip;
  if(clip)button(side,'Guardar último vídeo',()=>surface.download(clip,clip.name,clip.type));
  const footer=node('footer',undefined,dialog),status=node('span','',footer);status.setAttribute('role','status');
  const notify=text=>{status.textContent=text;};
  const fusion=new PhotoMap();
  const ply=button(footer,'Descargar PLY',()=>{
    const map=fusion.sync(group);
    surface.download(previewPly(cloudPoints(map),map.size),'escaneo-relativo.ply','application/octet-stream');
  });
  ply.name='preview-ply';
  button(footer,'Volver a la cámara',close).className='primary';
  const view=pointView(canvas);
  colors.onchange=render;
  let timer,url,shown,group,issue,part=0,showCoverage=false;
  function step(delta){
    index=(index+delta+session.shots.length)%session.shots.length;
    render();
  }
  function pause(){clearInterval(timer);timer=null;play.textContent='Recorrer';}
  function close(){
    session.signal.removeEventListener('abort',close);
    session.redraw=null;
    pause();saving.abort();view.dispose();
    if(url)URL.revokeObjectURL(url);
    dialog.close();dialog.remove();
  }
  function render(){
    const n=session.shots.length;
    if(!n&&!session.lastClip){close();return;}
    if(!n)mode='cloud';
    toggle.hidden=!n;
    build.hidden=n<3;
    build.textContent=mode==='photos'?'Reconstruir desde esta foto':session.model?'Ver modelo con textura':n>=5&&session.progress.issues.length?'Unir recorrido':'Reconstruir con originales';
    index=Math.min(index,n-1);
    const {groups:list,issues,pending,windows,covered}=session.progress;
    part=Math.min(part,Math.max(0,list.length-1));
    const pair=n===2&&session.pair;
    const next=pair?reconstructedGroup([pair]):list[part],photos=mode==='photos';
    const map=fusion.sync(next);
    toggle.textContent=photos?'Nube 3D':'Ver fotos';
    strip.hidden=photos;tour.hidden=photo.hidden=!photos;
    insert.hidden=erase.hidden=!photos||session.locked;
    groups.parentElement.hidden=photos||list.length<2;
    groups.replaceChildren();
    list.forEach(({first,last},i)=>node('option','Vistas '+(first+1)+' a '+(last+1),groups).value=i);
    groups.value=String(part);
    issue=issues.find(i=>(i.suspect??i.index+1)===index)||issues[0];
    retry.hidden=!issue||session.locked||!!pending||photos;
    repair.hidden=!issue||session.locked;
    if(issue)repair.textContent=issue.suspect!=null?'Revisar vista '+(issue.suspect+1):'Revisar vistas '+(issue.index+1)+' a '+(issue.index+3);
    const message=session.analysisError||(pair?'Profundidad provisional. Añade una tercera toma para comprobar los puntos.':issue?'Vista '+((issue.suspect??issue.index+1)+1)+'. '+issue.message:
      pending?'Construyendo la nube…':n<3?'Necesitas tres vistas distintas.':'Vistas enlazadas. Comprueba que se ve todo lo que querías capturar.');
    caption.textContent=photos?'Vista '+(index+1)+' de '+n:pair?'Borrador de 2 vistas':'Vista rápida · '+(windows-pending)+' / '+windows;
    const original=photos&&session.assets.get(session.shots[index]);
    stats.textContent=photos?(original?.width?quality.dimensions(original.width,original.height)+' · ':'')+covered.size+' de '+n+' vistas con profundidad':
      pair?map.size.toLocaleString('es-EC')+' puntos provisionales':next?map.size.toLocaleString('es-EC')+' puntos · Vistas '+(next.first+1)+' a '+(next.last+1):'Sin puntos todavía';
    feedback.textContent=issues.length&&!photos?coveredSummary(session.progress,n)+'. Prueba la reconstrucción con originales antes de repetir fotos.':message;
    canvas.hidden=photos||!next;loading.hidden=photos||!!next;
    loading.textContent=pending?'Calculando…':'Añade vistas con más detalle y desplazamiento lateral.';
    textures.parentElement.hidden=scene.hidden=photos||!!pair||!map?.size;
    colors.disabled=ply.disabled=!!pair||!map?.size;ply.hidden=photos||!!pair;
    controls.forEach(b=>b.disabled=!next);
    if(photos){
      const key=session.shots[index];
      const changed=shown!==key;
      if(changed){
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(session.assets.get(key).file);photo.src=url;shown=key;
      }
      const partIndex=list.findIndex(g=>g.first<index&&index<g.last);
      if(partIndex>=0)part=partIndex;
      const section=list[partIndex]?.parts.find(p=>p.index+1===index);
      showDensity(section?.part);detailZoom(overlay.hidden,changed);
      hint.textContent=!overlay.hidden?'Ámbar indica poco detalle. Toca la zona que quieras mejorar.':
        coverageHint(section?.part.tiles)||(session.locked?'Ruta cerrada. Puedes reabrirla en Proyecto.':
        'Elige la referencia anterior al hueco y pulsa Añadir después.');
    }else{
      showDensity(null);detailZoom(false);
      hint.textContent=!next?'Revisa las fotos o sigue capturando.':cloudHint(colors.value==='path');
      view.set(map,next?.parts[0].part,pair?'rgb':colors.value,next&&!pair?cameraTrack(next):[]);
      group=pair?null:next;
    }
  }
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onkeydown=e=>e.stopPropagation();
  session.signal.addEventListener('abort',close,{once:true});
  session.redraw=render;dialog.showModal();render();
}

export async function openScanner(signal,exit,adapter){
  const project=new ScanProject(signal);
  await project.init(adapter?.owner);
  if(signal.aborted)return;
  project.mount=ui=>{
    mountCamera(project,ui);
    adapter?.mount(project,ui,{node,button});
  };
  const dispose=scanner.open({node,button,select,project,onDismiss:exit,check:()=>signal.throwIfAborted()});
  signal.addEventListener('abort',dispose,{once:true});
}
