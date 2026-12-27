import {thumb as stickVector,TravelGesture,NavigationLog} from '../render-three/src/CloudMotion.mjs';
import cloud from '../project-model/shared/point-cloud.cjs';
import {anchorEditor,lightRoom} from './TwinStudio.js';
import samples from '../project-model/shared/tour-samples.cjs';
import {renderPhoto} from '../render-three/src/CloudExport.js';
import {Photogrammetry} from '../render-three/src/Photogrammetry.js';
import {mountCloudXR} from '../render-three/src/CloudXR.js';
import {createExperienceIcon} from './ExperienceHeader.js';
import {indoorMap} from './IndoorMap.js';
import {simulationPanel} from './TourSimulation.js';
import {CloudMedia} from './CloudMedia.js';
import {CloudGroup} from './CloudGroup.js';
import dom from './TourMapDialog.cjs';

const {node,action}=dom;
const amount=n=>n.toLocaleString('es-EC');
const names={rgb:'Color de la captura',height:'Altitud',gray:'Monocromo'};
const defaultTitle='Nube de puntos';
function select(parent,label,choices,initial,onChange){
  const item=node(parent,'label',label);
  const list=node(item,'select');
  for(const [key,text] of Object.entries(choices))node(list,'option',text).value=key;
  list.value=initial;list.onchange=()=>onChange(list.value);
  return list;
}

function saveFile(file){
  const link=document.createElement('a');
  link.href=URL.createObjectURL(file);link.download=file.name;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

function navigationRecorder(parent,getEngine){
  const box=node(parent,'details',undefined,'scan-diagnostics');
  node(box,'summary','Prueba de navegación');
  const info=node(box,'p','Inicia el registro, recorre el lugar y vuelve aquí para detenerlo. Registra tiempos, capas dibujadas e interrupciones. Los resultados se quedan en este dispositivo.');
  let report;
  const toggle=action(box,'Iniciar registro',()=>{
    const engine=getEngine();
    if(!engine)return;
    if(!engine.recording){
      engine.recording=new NavigationLog(engine.mobile);
      toggle.textContent='Detener y ver resultados';download.hidden=true;
      info.textContent='Registro activo. Puedes cerrar los ajustes y entrar en RV. Detén el registro antes de salir del recorrido.';
    }else{
      report=engine.recording.report().filter(r=>r.intervals);engine.recording=null;
      toggle.textContent='Iniciar otro registro';download.hidden=!report.length;
      info.textContent=report.map(r=>[
        r.mode+(r.hz?' '+r.hz+' Hz':'')+' · '+Math.round(r.elapsedMs/1000)+' s',
        'Mediana '+r.medianMs+' ms', 'P95 '+(r.p95Ms===1000?'≥ ':'')+r.p95Ms+' ms', 'Máximo '+r.maxMs+' ms',
        r.budgetMs?r.overBudget+' de '+r.intervals+' por encima de '+r.budgetMs+' ms':'Frecuencia sin informar',
        r.hz?r.estimatedMissed+' refrescos perdidos estimados':r.over100Ms+' intervalos de más de 100 ms',
        Object.values(r.breaks).reduce((sum,n)=>sum+n,0)+' interrupciones',r.blocked+' avisos de paso bloqueado'
      ].join(' · ')).join(' / ')||'Sin cuadros registrados.';
    }
    toggle.setAttribute('aria-pressed',String(!!engine.recording));
  });
  const download=action(box,'Descargar resultados',()=>saveFile(new File(
    [JSON.stringify(report,null,2)],'navegacion.json',{type:'application/json'}
  )));
  download.hidden=true;
}

export function openCloudTour({config=cloud.preset(),library,photos=[],levelLinks=[],session,mixer,room,importFile,installRoute,openGeometry,editObjects,onSave,onClose,onPhoto,onFrame,onRender}={}){
  const data=cloud.normalize(config),sample=cloud.example(data.asset),edit=!!onSave;
  const entry=sample?null:library?.getEntry(data.asset);
  if(!sample&&!entry?.id)throw Error('Falta la nube. Impórtala de nuevo en Entorno.');
  const url=sample?sample.path:library.getURL(entry);
  const companion=data.surface&&library?.getEntry(data.surface);
  const surfaceURL=companion?library.getURL(companion):sample?.surface?cloud.sampleURL(sample.surface):null;
  const environments=new Map();
  for(const file of library?.imports||[])if(cloud.isPanorama(file.path))environments.set(file.id,file);
  const dialog=node(document.body,'dialog',undefined,'st-scan');
  dialog.setAttribute('aria-label',edit?'Editar recorrido 3D':'Recorrido 3D');
  const shell=node(dialog,'div',undefined,'scan-layout');
  const scene=node(shell,'div',undefined,'scan-viewport');
  scene.classList.toggle('visitor',!edit);
  const stage=node(scene,'div',undefined,'scan-stage');
  const header=node(scene,'header');
  const meta=node(header,'div',undefined,'scan-heading');
  node(meta,'strong',sample?sample.name+' · Captura 3D':entry.name);
  const status=node(meta,'small','Preparando la captura…');
  const controls=node(header,'div',undefined,'scan-tools');
  const tour=node(scene,'footer');
  const timeline=node(tour,'nav');timeline.setAttribute('aria-label','Paradas del recorrido');
  const bar=node(tour,'div',undefined,'scan-row');
  const hint=node(scene,'span','Arrastra para girar · Rueda o dos dedos para acercar · Doble toque para entrar','scan-hint');
  const help=node(scene,'aside',undefined,'scan-help');help.hidden=true;
  node(help,'strong','Explorar en 3D');
  node(help,'p','Arrastra para girar alrededor de un punto. Haz doble clic o doble toque sobre una superficie para cambiar el centro y acercarte.');
  node(help,'p','Desplázate con dos dedos o con el botón derecho. Con un dedo mueve la palanca y con el otro mira alrededor. En teclado usa W A S D. En Volar avanza hacia donde miras. Sube o baja con E y Q o con + y −. Mantén Mayús para ir más rápido.');
  node(help,'p','Al caminar, las colisiones dependen de la cobertura del escaneo y de las barreras del autor. Orbitar y saltar entre vistas permiten inspeccionar cualquier zona.');
  node(help,'p','En Caminar o Volar, apunta con el ratón o toca una vez para ver el avance. Haz doble clic o doble toque para ir. Toca de nuevo o pulsa Esc para frenar. En Movimiento y controles puedes ajustar el alcance y elegir teletransporte inmediato.');
  if(data.immersive&&!edit)node(help,'p','RV en visores compatibles · Apunta y pulsa el gatillo o haz una pinza. El mando izquierdo desplaza y el derecho gira por pasos y ajusta la altura en vuelo. Sin mandos, mira un botón durante 1,4 segundos.');
  if(data.indoor)node(help,'p','Interior · El plano indica tu posición y orientación. Marca una zona clara y confirma para caminar. En RV puedes agacharte y usar el mando izquierdo para avanzar a nivel del suelo.');
  if(session&&data.shared)node(help,'p','En sala grupal se comparte la posición virtual en la captura. Sigue al anfitrión para sincronizar las paradas y la simulación. Abre sus fichas cuando quieras. Muévete para explorar por tu cuenta. En RV solo se siguen las paradas.');
  node(help,'p','Toca un punto sobre el modelo para ver fotos, vídeos o panoramas y escuchar la guía. En RV apunta al punto con el mando o la mirada. En Multimedia tienes también la lista completa de esta vista.');
  if(edit||data.simulation)node(help,'p','En vivo permite pausar, mover el tiempo, ver la ruta y seguir el movimiento con la cámara. Pulsa Volver o mueve la vista para retomar el control.');
  const credits=node(help,'a',sample?sample.credit+' · CC BY 4.0 · Créditos':'Créditos de los lectores 3D');
  credits.href='modules/turismo/assets/clouds/NOTICE.txt';credits.target='_blank';credits.rel='noopener';
  const panel=node(shell,'aside',undefined,'scan-panel');
  const note=node(scene,'div','Abriendo datos…','scan-message');
  note.setAttribute('role','status');
  let cancelAim=()=>{};
  let engine,group,closeGeometry,objectPanel,disposed=false,ready=false,failed=false,current=0,playTimer=0,auto=false,visits,timeout=0;
  const cursor=()=>data.views[current];
  const close=()=>{if(dialog.open)dialog.close();dispose();};
  function dispose(){
    if(disposed)return;
    disposed=true;objectPanel?.dispose();closeGeometry?.();capture?.abort();clearTimeout(timeout);clearTimeout(playTimer);
    window.removeEventListener('blur',release);
    document.removeEventListener('visibilitychange',release);
    cancelAim();media.dispose();group?.dispose();engine?.dispose();dialog.remove();
    if(!document.querySelector('dialog.st-scan[open]'))document.body.classList.remove('st-scan-active');
    onClose?.();
  }
  dialog.onclose=dispose;
  const message=(text,persistent=false)=>{
    clearTimeout(timeout);note.textContent=text;note.hidden=false;
    if(!persistent)timeout=setTimeout(()=>{note.hidden=true;},3600);
  };
  function error(reason){
    failed=true;if(geometry)geometry.disabled=true;stop();status.textContent='No se pudo cargar';save&&(save.disabled=true);
    message(reason||'Error leyendo la captura.',true);
  }
  function togglePanel(open){
    if(open){director.close();map.reset();if(ready&&!failed)note.hidden=true;}
    shell.classList.toggle('editing',open);
    if(!open)objectPanel?.hide();
    panel.hidden=!open;panelBtn.setAttribute('aria-pressed',String(open));
    if(open&&!edit)hidePanel.focus({preventScroll:true});
    help.hidden=true;
  }
  const reset=action(controls,'Inicio',()=>{stop();if(cursor())go(0);else engine?.reset();});
  function enterWalk(){
    if(data.indoor||engine.flying){map.reset();return;}
    if(edit||current!==0||group?.following)return;
    const start=data.views.findIndex(v=>v.walkStart);
    if(start<0)return;
    stop();current=start;engine.fly(cursor(),false);renderViews();
  }
  const walkPad=node(scene,'div',undefined,'scan-walk');walkPad.hidden=true;
  const stick=node(walkPad,'div',undefined,'scan-stick');
  stick.setAttribute('aria-label','Desplazar en cualquier dirección');
  const thumb=node(stick,'span');
  let stickId=null,originX,originY,radius;
  function releaseStick(e){
    if(e&&e.pointerId!==stickId)return;
    if(engine){
      engine.stick=null;
      if(e&&e.type!=='pointerup')engine.drive.reset();
    }
    stickId=null;thumb.style.transform='';
  }
  stick.onpointermove=e=>{
    if(stickId!==e.pointerId||engine?.exporting)return;
    const x=e.clientX-originX,y=e.clientY-originY;
    const distance=Math.hypot(x,y),scale=Math.max(distance,radius);
    const input=stickVector(x/radius,-y/radius);
    engine.stick=input.x||input.y?input:null;
    thumb.style.transform='translate('+x/scale*radius+'px,'+y/scale*radius+'px)';
  };
  stick.onpointerdown=e=>{
    if(stickId!==null||!engine?.walking||engine.exporting||engine.xr||engine.dome||e.button!==0)return;
    if(media.cards.point&&!media.inline)return;
    e.preventDefault();stickId=e.pointerId;stick.setPointerCapture(stickId);
    // The first touch defines neutral, wherever the thumb lands.
    originX=e.clientX;originY=e.clientY;radius=Math.max(28,stick.clientWidth*.32);
    engine.interrupt();engine.drive.velocity.set(0,0,0);engine.drive.wheel=0;
  };
  stick.onlostpointercapture=stick.onpointerup=stick.onpointercancel=releaseStick;
  stick.oncontextmenu=e=>e.preventDefault();
  const map=indoorMap(scene,()=>engine,spot=>{
    const {x,y,z}=spot;
    engine.fly({pos:[x,y,z],target:[x,y,z-.1]},false);
    setWalk(true);
  },edit,go);
  function setWalk(active,flying=false){
    cancelAim();releaseStick();
    map.reset();
    if(active)objectPanel?.hide();
    if(active&&!flying&&data.indoor&&!engine.stand()){
      message('Elige una posición libre en el plano o revisa la cota de la planta.');
      return false;
    }
    engine.walkMode(active,flying);
    walkPad.classList.toggle('indoor',!flying);
    scene.classList.toggle('in-flight',flying);
    flight.textContent=edit&&flying?'Orbitar':'Volar';
    if(!edit){
      orbit.setAttribute('aria-pressed',String(!active));
      walk.title=active&&!flying?'Volver a orbitar':'Caminar';
      flight.title=flying?'Volver a orbitar':'Volar';
    }
    flight.setAttribute('aria-pressed',String(flying));
    walk.textContent=edit&&active&&!flying?'Orbitar':'Caminar';
    walk.setAttribute('aria-pressed',String(active&&!flying));
    walkPad.hidden=!active;hint.hidden=true;
    if(!active)hint.textContent='Arrastra para girar · Rueda o dos dedos para acercar · Doble toque para entrar';
    if(active){
      const gesture=engine.mobile?'Doble toque':'Doble clic';
      hint.textContent='Arrastra para mirar · '+(engine.drive.transfer==='off'?'Usa los controles para avanzar':gesture+' para '+(flying?'volar':'caminar'));
      hint.hidden=edit;
    }
    return true;
  }
  const walk=action(controls,'Caminar',()=>{
    if(!engine)return;
    if(engine.onFoot){setWalk(false);return;}
    if(data.indoor){
      if(!engine.stand()){
        const start=data.views.find(v=>v.walkStart)||cursor();
        if(start)engine.fly(start,false);
      }
      if(!setWalk(true))return;
    }else{setWalk(true);enterWalk();}
    if(!data.collisions)message('Paso libre · El autor desactivó las colisiones.');
  },'scan-walk-mode');
  const flight=action(controls,'Volar',()=>{
    if(!engine||!ready)return;
    group?.release();
    if(engine.flying){setWalk(false);return;}
    setWalk(true,true);
  },'scan-flight');
  flight.title='Vuelo libre en 3D con las colisiones del proyecto';
  for(const [code,label,name] of [['KeyQ','−','Bajar'],['KeyW','↑','Avanzar'],['KeyE','+','Subir'],
    ['KeyA','←','Izquierda'],['KeyS','↓','Retroceder'],['KeyD','→','Derecha']]){
    const b=action(walkPad,label,()=>{});b.dataset.code=code;b.setAttribute('aria-label',name);b.title=name;
    b.onpointerdown=e=>{
      e.preventDefault();b.setPointerCapture(e.pointerId);engine.interrupt();engine.keys.add(code);
    };
    b.onlostpointercapture=b.onpointercancel=b.onpointerup=()=>engine.keys.delete(code);
  }
  function icon(button,name,label){
    button.title=label;button.setAttribute('aria-label',label);
    button.replaceChildren(createExperienceIcon(document,name));
    button.classList.add('scan-icon');
  }
  const more=edit?null:action(controls,'',()=>toggleList(more,moreTools),'scan-more');
  const moreTools=edit?controls:node(controls,'div',undefined,'scan-choices');
  if(!edit)for(const link of levelLinks){
    const button=action(moreTools,'Ir a '+link.title,()=>{close();link.enter();},'scan-level-link');
    button.title=button.textContent;
  }
  const orbit=edit?null:action(moreTools,'Orbitar',()=>setWalk(false),'scan-orbit');
  const panelBtn=action(moreTools,edit?'Ajustes':'Vista y controles',()=>togglePanel(panel.hidden),'scan-settings');
  const leaveCinema=action(scene,'Salir de cine',()=>stop(),'scan-cinema-exit');
  leaveCinema.hidden=true;
  const cinema=action(moreTools,'Cine',()=>{
    if(!ready||engine.xr||data.views.length<2)return;
    director.close();media.close();stop();group?.release();map.reset();
    if(data.indoor){
      if(!engine.onFoot&&!setWalk(true))return;
    }else if(engine.walking)setWalk(false);
    togglePanel(false);hint.hidden=help.hidden=note.hidden=true;
    scene.classList.add('cinema');leaveCinema.hidden=false;
    leaveCinema.focus({preventScroll:true});
    if(data.indoor){
      const advance=i=>{
        if(i===data.views.length){stop();return;}
        if(!engine.navigate(data.views[i],()=>{current=i;renderViews();advance(i+1);})){
          stop();message('No hay paso libre hasta «'+data.views[i].name+'». Revisa la planta.');
        }
      };
      advance(0);return;
    }
    current=0;renderViews();
    const sequence=data.asset===cloud.sample&&!library?cloud.approach():data.views;
    engine.sweep(sequence,()=>{current=data.views.length-1;stop();renderViews();});
  },'scan-cinema');
  cinema.title='Ver la ruta con movimiento continuo de cámara';
  cinema.disabled=true;
  action(moreTools,edit?'?':'Ayuda',()=>{
    if(!help.hidden){help.hidden=true;return;}
    togglePanel(false);help.hidden=false;help.focus();
  }).title='Ayuda para moverse';
  help.tabIndex=-1;
  const dismiss=action(controls,'Cerrar ×',close,'scan-close');
  const prev=action(bar,'❮',()=>step(-1));
  const stops=edit?null:action(bar,'',()=>toggleList(stops,timeline),'scan-stops');
  const play=action(bar,'',()=>{
    if(auto)stop();
    else{auto=true;playLabel();go(current===data.views.length-1?0:current+1);}
  },'primary');
  const next=action(bar,'❯',()=>step(1));
  function playLabel(){
    const label=auto?'Pausa':'Recorrer';
    play.title=label;play.setAttribute('aria-label',label);
    play.classList.toggle('playing',auto);
    play.textContent=edit?(auto?'Ⅱ Pausa':'▶ Recorrer'):label;
  }
  playLabel();
  const photo=action(bar,'Abrir parada 360°',()=>{
    const id=cursor()?.stop;if(!id)return;close();onPhoto(id);
  },'scan-photo');
  const media=new CloudMedia({header,asset:data.asset,library,mixer,room,notice:message,stop:release,importFile,edit});
  const sphere=action(bar,'Ver 360°',()=>{
    const index=media.items.findIndex(card=>card.panorama);
    if(index>=0)media.show(index);
  },'scan-open-photos');
  sphere.hidden=true;
  // Keep editing tools in place in Studio. Visitors get a single stop
  // picker, with the same bookmarks, media and travel actions underneath.
  function fold(button,list,restore=false){
    if(!button||list.hidden)return false;
    list.hidden=true;button.setAttribute('aria-expanded','false');
    if(restore)button.focus({preventScroll:true});
    return true;
  }
  function toggleList(button,list){
    if(fold(button,list))return;
    fold(more,moreTools);fold(stops,timeline);fold(media.open,media.list);
    help.hidden=true;map.reset();hint.hidden=true;
    list.hidden=false;button.setAttribute('aria-expanded','true');
    const item=list.querySelector('[aria-current=true]')||list.querySelector('button:not(:disabled)');
    if(list===timeline)centerStop();
    item?.focus({preventScroll:true});
  }
  if(!edit){
    icon(reset,'home','Inicio');icon(more,'menu','Más opciones');
    dismiss.textContent='×';dismiss.setAttribute('aria-label','Cerrar recorrido');
    prev.setAttribute('aria-label','Parada anterior');next.setAttribute('aria-label','Parada siguiente');
    bar.insertBefore(next,play);
    photo.textContent=sphere.textContent='360°';
    for(const button of [photo,sphere])button.setAttribute('aria-label','Abrir panorama de 360°');
    orbit.setAttribute('aria-pressed','true');
    fold(more,moreTools);fold(stops,timeline);
    moreTools.addEventListener('click',e=>{
      if(e.target.closest('button'))fold(more,moreTools,moreTools.contains(document.activeElement));
    });
    action(help,'Entendido',()=>{help.hidden=true;more.focus();});
    dialog.addEventListener('pointerdown',e=>{
      if(!more.contains(e.target)&&!moreTools.contains(e.target))fold(more,moreTools);
      if(!stops.contains(e.target)&&!timeline.contains(e.target))fold(stops,timeline);
      if(!media.menu.contains(e.target))fold(media.open,media.list);
      if(!help.contains(e.target))help.hidden=true;
    },true);
  }
  if(sample){
    const by=node(scene,'a',sample.credit+' · CC BY 4.0','scan-credit');
    by.href=credits.href;by.target='_blank';by.rel='noopener';
  }
  function stop(){
    clearTimeout(playTimer);if(auto){auto=false;playLabel();}
    if(engine&&(data.indoor||!leaveCinema.hidden))engine.motion=null;
    if(!leaveCinema.hidden){
      leaveCinema.hidden=true;
      scene.classList.remove('cinema');(more||cinema).focus({preventScroll:true});
    }
  }
  function step(delta){
    if(!data.views.length)return;
    stop();go((current+delta+data.views.length)%data.views.length);
  }
  function go(index){
    objectPanel?.hide();
    director.close();group?.release();
    if(!data.views[index])return;
    if(media.inline)media.close();
    hint.hidden=true;
    const arrived=()=>{
      if(!auto)return;
      clearTimeout(playTimer);
      playTimer=setTimeout(()=>{if(current+1<data.views.length)go(current+1);else stop();},data.indoor?1500:5100);
    };
    map.reset();
    if(data.indoor&&engine.onFoot){
      if(!engine.navigate(data.views[index],arrived)){
        stop();message('No hay una ruta libre hasta esta vista en la planta actual.');return;
      }
    }else{engine?.fly(data.views[index]);arrived();}
    current=index;renderViews();
  }
  function centerStop(){
    const active=timeline.children[current];
    if(active&&!timeline.hidden)timeline.scrollLeft=active.offsetLeft-(timeline.clientWidth-active.clientWidth)/2;
  }
  function renderViews(){
    engine?.simulation.configure();
    if(engine?.photoStops)engine.photoStops.opacity=1;
    map.reset();
    timeline.replaceChildren();
    data.views.forEach((v,i)=>{
      const btn=action(timeline,'',()=>{fold(stops,timeline,true);stop();go(i);});
      node(btn,'b',String(i+1).padStart(2,'0'));node(btn,'span',v.name);
      btn.setAttribute('aria-current',String(i===current));
    });
    const active=timeline.children[current];
    if(stops&&active){
      stops.replaceChildren(...Array.from(active.children,el=>el.cloneNode(true)));
      stops.title='Paradas · '+(current+1)+' de '+data.views.length+' · '+cursor().name;
      stops.setAttribute('aria-label',stops.title);
    }
    centerStop();
    tour.hidden=!cursor();
    play.hidden=prev.hidden=next.hidden=data.views.length<2;
    cinema.hidden=data.views.length<2||matchMedia('(prefers-reduced-motion: reduce)').matches;
    media.change(cursor());
    const spherical=media.items.find(card=>card.panorama);
    sphere.hidden=!spherical||!!cursor()?.stop||edit;
    sphere.title=spherical?.title||'';
    photo.hidden=!onPhoto||!cursor()?.stop;
    if(!visits)return;
    visits.replaceChildren();
    const chosen=cursor();
    if(chosen){
      const field=node(node(visits,'label','Nombre de la vista'),'input');
      field.maxLength=60;field.name='cloud-view-name';field.value=chosen.name;
      field.oninput=()=>{
        chosen.name=field.value.trim()||('Vista '+(current+1));
        active.lastElementChild.textContent=chosen.name;
      };
      media.editView(visits,chosen);
      anchorEditor({parent:visits,view:chosen,data,engine:()=>engine,library,importFile,
        showPhoto:()=>{enhance.checked=true;enhance.onchange();},notice:message,busy:media});
      const start=node(visits,'label',undefined,'scan-check');
      const entry=node(start,'input');entry.type='checkbox';entry.name='cloud-entry';entry.checked=!!chosen.walkStart;
      node(start,'span','Entrada a pie y en RV');
      entry.onchange=()=>{
        for(const v of data.views)delete v.walkStart;
        if(entry.checked)chosen.walkStart=true;
      };
      const routes=Object.fromEntries(photos.filter(p=>p.id).map(p=>[p.id,p.title]));
      if(Object.keys(routes).length||chosen.stop){
        select(visits,'Enlazar parada 360°',{'':'Sin enlace',...routes},chosen.stop||'',id=>{
          if(id)chosen.stop=id;else delete chosen.stop;
        }).name='cloud-photo';
      }
      const row=node(visits,'div',undefined,'scan-row');
      action(row,'Actualizar cámara',()=>{
        stop();
        director.close();const next=engine.pose();
        if(chosen.photo&&chosen.pos.some((x,i)=>Math.abs(next.pos[i]-x)>.000005)){
          if(!window.confirm('Al mover esta cámara perderá su referencia fotográfica. La imagen seguirá en Recursos. ¿Continuar?'))return;
          delete chosen.photo;engine.photoStops.invalidate();
        }
        if(!chosen.photo)delete chosen.lens;
        Object.assign(chosen,next);renderViews();engine.dirty=true;message('Posición de cámara actualizada');
      },'scan-replace');
      action(row,'Quitar vista',()=>{
        stop();data.views.splice(current,1);current=Math.max(0,current-1);
        if(cursor())go(current);else renderViews();
      });
      const sort=node(visits,'div',undefined,'scan-row');
      for(const delta of [-1,1]){
        const index=current+delta;
        action(sort,delta<0?'← Adelantar':'Atrasar →',()=>{
          stop();data.views.splice(current,1);data.views.splice(index,0,chosen);current=index;renderViews();
        }).disabled=!data.views[index];
      }
    }else node(visits,'p','Coloca la cámara y añade la primera vista para iniciar el recorrido.');
  }
  const heading=node(panel,'header');
  node(heading,'strong',edit?'Editar recorrido':'Visualización');
  const hidePanel=action(heading,'×',()=>{togglePanel(false);(more||panelBtn).focus();});
  hidePanel.title='Ocultar ajustes';hidePanel.setAttribute('aria-label',hidePanel.title);
  const options=node(panel,'div',undefined,'scan-fields');
  const details=node(options,'small',defaultTitle);
  let geometry,refreshReceipt;
  if(edit&&openGeometry){
    geometry=action(options,'Editar geometría',()=>{
      if(!ready||failed||capture||closeGeometry)return;
      if(media.loading)return message('Espera a que termine la importación.');
      director.close();media.close();stop();setWalk(false);
      try{
        objectPanel?.hide();
        closeGeometry=openGeometry({engine,data,url,
          commit:(state,adjust)=>{
            if(failed||disposed)throw Error('Vuelve a abrir la captura para editarla.');
            const {clip,cuts,barriers}=data;
            const restore=()=>{Object.assign(data,{clip,cuts,barriers});engine.update();};
            try{Object.assign(data,state);engine.update();}catch(e){restore();throw e;}
            // Recheck the floor before releasing the draft and its undo stack.
            if(data.simulation&&engine.simulation.error){
              const reason=engine.simulation.error;
              if(!adjust){restore();return reason;}
              director.review();message('Revisa la ruta en Simulación 3D antes de guardar.');
            }else message('Geometría aplicada. Guarda el recorrido para conservar los cambios.');
            refreshReceipt?.();
          },
          closed:()=>{closeGeometry=null;}
        });
      }catch(e){message(e.message);}
    },'scan-geometry');
    geometry.disabled=true;
  }
  if(edit&&editObjects&&(data.volumes?.length||entry&&!sample)){
    objectPanel=editObjects({options,data,url,importFile,getEngine:()=>ready&&!failed?engine:null,
      attach(id){
        data.surface=id;data.finish='auto';data.style='rgb';
        representation.value='auto';options.querySelector('[name=cloud-style]').value='rgb';
        refreshReceipt?.();
      },
      prepare(){stop();director.close();media.close();setWalk(false);}});
  }
  const movement=node(options,'details',undefined,'scan-movement');
  node(movement,'summary','Movimiento y controles');
  const tuning=node(movement,'div',undefined,'scan-fields');
  for(const [key,label] of [['speed','Velocidad de recorrido'],['sensitivity','Sensibilidad de giro']]){
    const item=node(tuning,'label'),title=node(item,'span'),input=node(item,'input');
    Object.assign(input,{type:'range',name:'cloud-drive-'+key,min:.4,max:1.6,step:.05,value:1});
    input.oninput=()=>{
      const value=Number(input.value);
      title.textContent=label+' · '+Math.round(value*100)+' %';
      if(!engine)return;
      engine.drive[key]=value;
      if(key==='sensitivity')engine.control.rotateSpeed=.61*value;
    };
    input.oninput();
  }
  const transfer=select(tuning,'Doble clic o doble toque',{
    glide:'Desplazamiento suave',instant:'Teletransporte inmediato',off:'Desactivado'
  },matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'glide',value=>{
    cancelAim();engine.drive.transfer=value;reach.hidden=value==='off';
    if(engine.transferring)engine.interrupt();
  });
  transfer.name='cloud-transfer';
  if(transfer.value==='instant')transfer.options[0].disabled=true;
  const reach=node(tuning,'label'),reachTitle=node(reach,'span'),range=node(reach,'input');
  Object.assign(range,{type:'range',name:'cloud-range',min:1,max:8,step:.5,value:4});
  range.oninput=()=>{
    reachTitle.textContent='Alcance por avance · '+range.value.replace('.',',')+' m';
    if(engine)engine.drive.range=range.valueAsNumber;
  };
  range.oninput();
  node(tuning,'small','Apunta para ver la distancia. Confirma con doble clic o doble toque. Para detenerte toca la escena o usa Esc. Estos ajustes duran esta visita.');
  const pins=node(tuning,'label',undefined,'scan-check'),visible=node(pins,'input');
  visible.type='checkbox';visible.name='cloud-pins';visible.checked=true;
  node(pins,'span','Mostrar puntos multimedia en 3D');
  visible.onchange=()=>engine.exhibits.toggle(visible.checked);
  navigationRecorder(options,()=>engine);
  const grade=lightRoom(options,data,()=>engine,edit);
  const director=simulationPanel({header,scene,options,data,engine:()=>engine,edit,notice:message,stop,local:()=>group?.release()});
  const row=node(options,'label',undefined,'scan-check');
  row.hidden=!edit&&!data.views.some(v=>v.photo);
  const enhance=node(row,'input');enhance.type='checkbox';enhance.checked=data.enhance!==false;enhance.name='cloud-photos';
  node(row,'span','Detalle fotográfico en las paradas');
  enhance.onchange=()=>{
    if(edit)data.enhance=enhance.checked;
    if(engine?.photoStops)engine.photoStops.enabled=enhance.checked;
  };
  const output=node(options,'details');
  node(output,'summary',edit?'Crear parada 360° o exportar · 4K y 8K':'Exportar imagen · 4K y 8K');
  const fields=node(output,'div',undefined,'scan-fields');
  const format=select(fields,'Resultado',{
    ...(installRoute?{'route-2k':'Ruta ligera · Todas las vistas 2K','route-4k':'Ruta ligera · Todas las vistas 4K'}:{}),
    ...(edit&&importFile?{'anchor-4k':'Guardar parada 360° · 4K','anchor-8k':'Guardar parada 360° · 8K'}:{}),
    'photo-4k':'Vista · 3840 × 2160','photo-8k':'Vista 8K · 7680 × 4320',
    '360-4k':'Panorama 360° · 4096 × 2048','360-8k':'Panorama 360° 8K · 8192 × 4096'
  },matchMedia('(pointer: coarse)').matches?'photo-4k':'photo-8k',()=>{});
  format.name='cloud-export-format';
  const feedback=node(fields,'small','La vista usa un encuadre 16∶9. Para un panorama completo, captura también los laterales, el techo y el suelo.');
  feedback.setAttribute('role','status');
  let capture;
  const isAnchor=()=>format.value.startsWith('anchor');
  const isRoute=()=>format.value.startsWith('route');
  const exportTitle=()=>isRoute()?'Crear y guardar ruta 360°':isAnchor()?'Crear parada aquí':'Renderizar y descargar';
  format.onchange=()=>{
    download.textContent=exportTitle();
    feedback.textContent=isRoute()?'Crea una panorámica por vista con enlaces de ida y vuelta. Podrás abrir la ruta en el nivel sin cargar el modelo 3D.':isAnchor()?'Se guardará una panorámica desde la posición actual. El revelado se aplica durante la visita.':'Se descargará un JPEG con los ajustes actuales.';
  };
  const download=action(fields,'Renderizar y descargar',async()=>{
    if(capture){capture.abort();return;}
    if(!ready||failed||media.loading)return;
    objectPanel?.hide();
    group?.release();map.reset();
    director.close();
    const bind=isAnchor(),batch=isRoute(),pose=engine.pose();
    if(batch){
      try{director.validate();}catch(e){return message(e.message);}
      if(!data.views.length)return message('Guarda al menos una vista para crear la ruta.');
      if(photos.length&&!window.confirm('¿Sustituir la ruta 360° de este nivel con las vistas del modelo? Se conservarán los archivos en Recursos.'))return;
    }
    if(bind){
      if(data.views.length>=48)return message('Se admiten hasta 48 vistas.');
      if(!engine.photoStops.available())return message('Activa el detalle fotográfico, elige el color original y la representación automática y quita los recortes.');
      if(engine.photoStops.atCamera())return message('Ya hay una imagen en este punto. Desplázate para capturar otro lugar.');
    }
    media.close();capture=new AbortController();grade.restore();stop();engine.motion=null;engine.clearMovement();
    download.textContent='Cancelar';feedback.textContent='Preparando imagen…';
    const locked=[...shell.querySelectorAll('button,select,input,textarea')].filter(el=>!el.disabled&&el!==download&&!el.matches('.scan-close'));
    for(const el of locked)el.disabled=true;
    try{
      if(batch){
        const scan=cloud.normalize(data),files=[];
        const mode=format.value.replace('route','360');
        let totalBytes=0;
        for(const [i,v] of scan.views.entries()){
          if(disposed||capture.signal.aborted)throw Error('Creación cancelada.');
          engine.fly(v,false);
          const image=await renderPhoto(engine,mode,(n,total)=>{
            feedback.textContent='Vista '+(i+1)+' de '+scan.views.length+' · '+Math.round(n*100/total)+' % · '+v.name;
          },capture.signal);
          totalBytes+=image.size;
          if(totalBytes>256*1048576)throw Error('La ruta supera 256 MiB. Reduce el número de vistas o usa 2K.');
          files.push(new File([image],'parada-'+(i+1)+'-'+image.name,{type:image.type}));
        }
        if(disposed||capture.signal.aborted)return;
        download.disabled=true;feedback.textContent='Guardando las imágenes de la ruta…';
        const rows=await installRoute(scan,files,capture.signal);
        if(disposed)return;
        rows.forEach((r,i)=>{scan.views[i].stop=r.id;});
        onSave(scan,rows);close();return;
      }
      if(bind){
        engine.updateGrade(true);engine.photoStops.enabled=false;
      }
      const file=await renderPhoto(engine,format.value.replace('anchor','360'),(i,total)=>{
        feedback.textContent=i===total?'Codificando JPEG…':'Renderizando · '+Math.round(i*100/total)+' %';
      },capture.signal);
      if(bind){
        if(disposed||capture.signal.aborted)return;
        download.disabled=true;feedback.textContent='Añadiendo la panorámica al proyecto…';
        const id=data.views.length+1;
        const item=await importFile(new File([file],'vista-'+id+'-'+file.name,{type:file.type}));
        if(disposed)return;
        const view={name:'Panorama '+id,pos:pose.pos,target:pose.target,photo:cloud.anchor(item.id,[cloud.heading(pose),0,0])};
        data.views.push(view);current=data.views.length-1;enhance.checked=true;
        engine.fly(view,false);renderViews();
        feedback.textContent='Parada creada · '+item.name+' · Guarda el recorrido.';
        return;
      }
      saveFile(file);
      feedback.textContent=file.name+' · '+(file.size/1048576).toFixed(1)+' MiB';
    }catch(e){feedback.textContent=e.message;}
    finally{
      if(batch&&!disposed)engine.fly(pose,false);
      if(bind&&!disposed){engine.photoStops.enabled=enhance.checked;engine.updateGrade();}
      capture=null;download.textContent=exportTitle();download.disabled=failed;
      for(const el of locked)el.disabled=false;
    }
  },'scan-export');
  download.disabled=true;
  function change(key,val){data[key]=val;if(key==='up'){objectPanel?.hide();refreshReceipt?.();}engine?.update();}
  let save,add;
  if(edit){
    add=action(options,'+ Guardar vista actual',()=>{
      stop();
      if(data.views.length>=48)return message('Se admiten hasta 48 vistas.');
      director.close();data.views.push({name:'Vista '+(data.views.length+1),...engine.pose()});
      current=data.views.length-1;renderViews();
    },'scan-add');add.disabled=true;
    visits=node(options,'section',undefined,'scan-fields');
    save=action(panel,'Guardar recorrido 3D',()=>{
      if(!ready||failed)return;
      if(media.loading)return message('Espera a que termine la importación.');
      try{director.validate();onSave(cloud.normalize(data));close();}catch(e){message(e.message);}
    },'primary scan-save');save.disabled=true;
  }
  const modes={auto:surfaceURL?'Superficie fotográfica':'Automático',smooth:'Puntos continuos',points:'Puntos individuales'};
  const representation=select(options,'Representación',modes,data.finish,v=>change('finish',v));representation.name='cloud-finish';
  select(options,'Color',names,data.style,v=>change('style',v)).name='cloud-style';
  const dot=node(options,'label','Tamaño del punto'),size=node(dot,'input');
  Object.assign(size,{type:'range',name:'cloud-size',min:.35,max:3,step:.05,value:data.size});
  size.oninput=()=>change('size',Number(size.value));
  const lighting=node(options,'details');
  node(lighting,'summary','Entorno y reflejos');
  const groupFields=node(lighting,'div',undefined,'scan-fields');
  const choices={off:'Solo captura',park:'Parque · entorno de referencia'};
  for(const [id,file] of environments)if(edit||id===data.panorama)choices['file-'+id]=file.name||file.path;
  const backdrop=select(groupFields,'Fondo 360°',choices,data.background==='panorama'?'file-'+data.panorama:data.background,v=>{
    if(v.startsWith('file-')){data.panorama=v.slice(5);data.background='panorama';}
    else{delete data.panorama;data.background=v;}
    engine?.update();
  });
  backdrop.name='cloud-background';
  for(const [key,label,min,max,step] of [['rotation','Giro del entorno',-180,180,1],['reflection','Reflejo de los materiales',0,1,.05]]){
    const row=node(groupFields,'label'),value=node(row,'span'),slider=node(row,'input');
    Object.assign(slider,{type:'range',name:'cloud-'+key,min,max,step,value:data[key]});
    const display=()=>{value.textContent=label+' · '+(key==='rotation'?data[key]+'°':Math.round(data[key]*100)+' %');};
    slider.oninput=()=>{change(key,Number(slider.value));display();};display();
  }
  node(groupFields,'small','El parque es una ambientación. Los reflejos se aplican a materiales de vidrio y metal.'+(edit?' Puedes elegir una imagen 360° de Recursos.':''));
  if(edit){
    select(options,'Eje vertical',{'z':'Z · Topografía','y':'Y · Modelo 3D'},data.up,v=>change('up',v)).name='cloud-up';
    select(options,'Detalle al abrir',{'auto':'Adaptable','light':'Ligero','high':'Alto'},data.detail,v=>change('detail',v)).name='cloud-detail';
    const travel=node(options,'details');
    node(travel,'summary','Escala, colisiones y acceso');
    const rules=node(travel,'div',undefined,'scan-fields');
    const receipt=data.survey;
    if(receipt){
      const {validation:v}=receipt;
      const status=node(rules,'strong',cloud.surveyStates[receipt.result]);
      refreshReceipt=()=>{
        cloud.reviewGeometry(data);
        status.textContent=cloud.surveyStates[receipt.result];
        if(receipt.changed)message('La geometría cambió. Las medidas pasan a ser orientativas.');
      };
      node(rules,'small',receipt.site+' · Revisión '+receipt.revision+' · '+v.count+' / '+v.planned+
        ' controles · Tolerancia '+receipt.toleranceMm+' mm'+(v.count?' · Máximo '+v.maxMm.toFixed(2)+' mm':''));
    }
    if(receipt?.result==='passed'){
      node(rules,'small','Escala del ajuste original · '+receipt.scale.toPrecision(8)+' m por unidad de la captura');
    }else{
      const choices={'1':'Metro','0.01':'Centímetro','0.001':'Milímetro','0.3048':'Pie'};
      if(receipt?.changed&&!choices[data.units])choices[data.units]='Ajuste anterior · Orientativo';
      select(rules,'Unidad de la captura',choices,
        data.units,v=>change('units',Number(v))).name='cloud-units';
      if(receipt)node(rules,'small','Escala sin validar. Las distancias de esta visita son orientativas.');
    }
    for(const [key,label] of [['collisions','Colisiones al caminar'],['immersive','Permitir realidad virtual'],['shared','Compartir vistas en sala grupal']]){
      const line=node(rules,'label',undefined,'scan-check');
      const flag=node(line,'input');flag.type='checkbox';flag.checked=data[key];flag.name='cloud-'+key;
      node(line,'span',label);flag.onchange=()=>change(key,flag.checked);
    }
    const inside=node(rules,'label',undefined,'scan-check');
    const flag=node(inside,'input');flag.type='checkbox';flag.name='cloud-indoor';flag.checked=!!data.indoor;
    node(inside,'span','Recorrido interior a nivel de suelo');
    const floorFields=node(rules,'div',undefined,'scan-fields');
    floorFields.hidden=!data.indoor;
    flag.onchange=()=>{
      if(engine?.walking)setWalk(false);
      if(flag.checked)data.indoor=cloud.indoorSettings({});
      else delete data.indoor;
      floorFields.hidden=!flag.checked;engine?.update();refreshFloor();
    };
    const inputs=[];
    function refreshFloor(){
      for(const [input,key] of inputs)input.value=data.indoor?.[key]??'';
    }
    for(const [key,label,min,max,step] of [['floor','Cota del suelo · unidad de la captura',-1e13,1e13,'any'],
      ['eye','Altura de los ojos · m',1,2,.05],['speed','Velocidad · m/s',.4,2,.1]]){
      const input=node(node(floorFields,'label',label),'input');
      Object.assign(input,{name:'cloud-'+key,type:'number',min,max,step,placeholder:'Automática'});
      inputs.push([input,key]);
      input.onchange=()=>{
        if(key==='floor'&&!input.value&&!input.validity.badInput)delete data.indoor.floor;
        else if(!input.validity.valid||!Number.isFinite(input.valueAsNumber)){
          message('Revisa el valor de '+label+'.');refreshFloor();return;
        }else data.indoor[key]=input.valueAsNumber;
        engine?.interrupt();engine?.update();
      };
    }
    refreshFloor();
    node(floorFields,'small','Deja la cota vacía para detectar el suelo. En modo Orbitar, abre Plano y elige dónde empezar. En Caminar, comprueba el trayecto y guarda las vistas. Usa un nivel por planta.');
    node(rules,'small','Define barreras para vidrios y zonas sin puntos. Las cajas naranjas solo se ven en este editor.');
  }
  // Change audio and exhibits near another stop without steering the camera.
  let proximity=0;
  function nearby(dt){
    if(edit||auto||engine.motion||group?.following||!cursor()||!leaveCinema.hidden||
      !engine.onFoot&&!engine.flying||media.cards.point&&!media.inline||engine.dome)return;
    proximity-=dt;if(proximity>0)return;proximity=.18;
    const p=engine.camera.position,unit=engine.contacts.scale;
    const range=v=>Math.hypot(v.pos[0]-p.x,v.pos[1]-p.y,v.pos[2]-p.z)*unit;
    let best=Math.min(1.25,range(cursor())-.42),candidate=current;
    data.views.forEach((view,i)=>{
      const d=range(view);
      if(d>=best||engine.onFoot&&engine.plan&&!engine.plan.clear(p,{x:view.pos[0],z:view.pos[2]},true))return;
      best=d;candidate=i;
    });
    if(candidate!==current){current=candidate;renderViews();}
  }
  function release(){
    cancelAim();releaseStick();engine?.recording?.pause(document.hidden?'fondo':'foco');
    if(engine?.transferring)engine.interrupt();
    engine?.clearMovement();stop();
  }
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',release);
  function key(e){
    e.stopPropagation();if(!engine)return;
    if(engine.xr||engine.exporting||capture||media.cards.point&&!media.inline)return;
    if(e.type==='keydown'&&e.code==='Escape'&&(media.inline||media.placing)){
      e.preventDefault();media.close();return;
    }
    if(engine.dome)return;
    if(e.type==='keyup'){engine.keys.delete(e.code);return;}
    cancelAim();
    if(e.code==='Escape'&&!edit){
      if(fold(more,moreTools,true)||fold(stops,timeline,true)||fold(media.open,media.list,true)){
        e.preventDefault();return;
      }
      if(!help.hidden){help.hidden=true;more.focus();e.preventDefault();return;}
      if(!panel.hidden){togglePanel(false);more.focus();e.preventDefault();return;}
    }
    if(e.code==='Escape'&&engine.transferring){e.preventDefault();engine.interrupt();return;}
    if(e.code==='Escape'&&(director.close()||map.escape())){e.preventDefault();return;}
    if(!leaveCinema.hidden&&e.code==='Escape'){e.preventDefault();stop();return;}
    if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||e.ctrlKey||e.altKey||e.metaKey)return;
    if(['KeyA','KeyD','KeyS','KeyW','KeyQ','KeyE','ShiftLeft','ShiftRight'].includes(e.code)){
      e.preventDefault();engine.interrupt();engine.keys.add(e.code);
    }
    if(['ArrowLeft','ArrowRight'].includes(e.code)){e.preventDefault();step(e.code==='ArrowLeft'?-1:1);}
  }
  dialog.onkeydown=dialog.onkeyup=key;
  dialog.showModal();document.body.classList.add('st-scan-active');togglePanel(edit);renderViews();
  reset.disabled=walk.disabled=flight.disabled=true;
  try{
    engine=new Photogrammetry(stage,data,{url},{
      surfaceURL,
      photoURL:id=>samples.media.get(id)?.path||library?.getURL(library.getEntry(id)),
      panoramaURL:id=>environments.has(id)?library.getURL(environments.get(id)):null,
      lighting:mode=>{stage.dataset.environment=mode;},
      lightingError:reason=>message(reason),
      surfaceError:reason=>message('Se conservan los puntos. '+reason),
      appearance:mode=>{
        stage.dataset.appearance=mode;grade.appearance(mode);
        dot.hidden=mode==='surface'||mode==='gaussian';
        lighting.hidden=mode!=='surface';
        meta.querySelector('strong').textContent=sample?sample.name+(mode==='surface'?' · Textura real':mode==='gaussian'?' · 3DGS':' · Nube de puntos'):entry.name;
      },
      edit,interrupt:()=>{stop();group?.release();},error,
      plan:p=>{
        map.set(p);
        walkPad.classList.toggle('indoor',!engine?.flying);
        const base=details.textContent.split(' · Suelo')[0];
        details.textContent=p?base+' · Suelo '+Number(p.floor.toFixed(4))+' · Cuadrícula '+(p.cell*p.scale).toFixed(2)+' m':base;
      },
      releaseStick,look:()=>{cancelAim();hint.hidden=true;},
      rendered:onRender,
      frame:dt=>{onFrame?.(dt);if(ready){media.tick();director.update();group?.update(dt);nearby(dt);if(data.indoor&&!engine.flying)map.draw();}},
      blocked:()=>{
        engine?.recording?.blocked();
        if(ready&&!engine?.xr)message('Paso bloqueado · Rodea el obstáculo.');
      },
      meta:m=>{
        if(m.gaussian&&!surfaceURL)representation.options[0].textContent='Gaussian Splatting 3D';
        details.textContent=m.format+(m.gaussian?' · 3DGS'+(m.dcOnly?' · Color base':m.terms?' · Color direccional':''):'')+' · '+amount(m.count)+' puntos · '+m.extent.map(v=>(v*m.span).toFixed(2)).join(' × ')+' unidades';
      },
      progress:n=>{note.textContent='Leyendo captura · '+Math.floor(n*100)+' %';},
      status:(n,pending)=>{
        if(failed)return;
        status.textContent=amount(n)+(stage.dataset.appearance==='gaussian'?' gaussianas':' puntos cargados')+(pending?' · Refinando…':'');
        if(!ready&&n){
          ready=true;objectPanel?.refresh();download.disabled=reset.disabled=walk.disabled=flight.disabled=cinema.disabled=false;note.hidden=true;
          if(add)add.disabled=save.disabled=false;
          if(geometry)geometry.disabled=false;
          if((data.indoor||cursor()?.lens)&&cursor()&&!edit){
            const start=data.views.findIndex(v=>v.walkStart);
            if(start>0){current=start;engine.fly(cursor(),false);renderViews();}
            setWalk(true);
          }
        }
      }
    });
    engine.drive.transfer=transfer.value;
    media.attach(engine);
    if(session&&data.shared&&!edit)group=new CloudGroup(scene,engine,session,{
      media,index:()=>current,stop,select:(index,immersive)=>{
        current=index;renderViews();
        if(immersive&&cursor()){if(data.indoor&&engine.onFoot)engine.navigate(cursor());else engine.fly(cursor(),false);}
      }
    });
    if(data.immersive&&!edit){
      const enter=mountCloudXR(engine,{
        group,media,director,enterWalk,flight:()=>setWalk(true,!engine.flying),ready:()=>ready&&!failed,stop,step,home:()=>reset.click(),error,
        name:()=>cursor()?(current+1)+' / '+data.views.length+'   ·   '+cursor().name:'Recorrido 3D'
      });
      if(enter)controls.insertBefore(enter,controls.querySelector('.scan-close'));
    }
    // The marker is only a preview. Re-evaluate geometry on confirmation
    // because the camera, current point tiles or input mode may have changed.
    const gesture=new TravelGesture();
    const marker=node(stage,'div',undefined,'scan-destination');
    const caption=node(marker,'span');
    marker.hidden=true;
    let hover,fade;
    function hide(){
      clearTimeout(hover);clearTimeout(fade);marker.hidden=true;
    }
    cancelAim=()=>{gesture.reset();hide();};
    const canAim=()=>!disposed&&engine.walking&&!engine.xr&&!engine.dome&&!engine.exporting&&
      engine.drive.transfer!=='off'&&!media.placing&&(!media.cards.point||media.inline)&&!engine.simulation.follow&&
      !engine.keys.size&&stickId===null&&!capture&&leaveCinema.hidden;
    function aim(x,y,confirm=false){
      if(!canAim())return;
      const route=engine.pointAt(x,y),rect=stage.getBoundingClientRect();
      const label=engine.flying?'Volar':'Caminar';
      marker.classList.toggle('air',engine.flying);
      marker.classList.toggle('blocked',!route);
      marker.classList.toggle('confirmed',confirm&&!!route);
      marker.style.left=(x-rect.left)+'px';marker.style.top=(y-rect.top)+'px';
      caption.style.left=(Math.max(88,Math.min(rect.width-88,x-rect.left))-(x-rect.left))+'px';
      caption.textContent=route?(confirm?'Destino':label)+' · '+route.length.toFixed(1).replace('.',',')+' m':'Sin paso';
      marker.hidden=false;
      clearTimeout(fade);fade=setTimeout(hide,confirm?510:1560);
      if(confirm&&route)engine.transfer(route);
    }
    dialog.addEventListener('pointerdown',e=>{if(!stage.contains(e.target))cancelAim();},true);
    stage.onpointerdown=e=>{
      if(!leaveCinema.hidden)stop();
      hide();hint.hidden=true;
      if(stickId!==null||engine.keys.size)gesture.reset();
      else gesture.down(e);
    };
    stage.onpointercancel=cancelAim;
    stage.onpointermove=e=>{
      gesture.move(e);
      if(e.buttons||e.pointerType!=='mouse')return;
      const x=e.clientX,y=e.clientY,index=engine.exhibits.hit(x,y);
      engine.exhibits.highlight(index);hide();
      if(index==null&&canAim()&&!engine.motion&&!engine.drive.active){
        hover=setTimeout(()=>{if(!engine.motion&&!engine.drive.active)aim(x,y);},95);
      }
    };
    stage.onpointerleave=()=>{clearTimeout(hover);engine.exhibits.highlight();};
    stage.onpointerup=e=>{
      const first=gesture.first,taps=gesture.up(e),x=e.clientX,y=e.clientY;
      if(!taps||capture||engine.dome){cancelAim();return;}
      if(media.placing){cancelAim();media.place(x,y);return;}
      // Jitter on the second tap must not open a neighbouring exhibit.
      // A first tap on an exhibit already consumes and clears the pair.
      if(taps===2&&engine.walking){
        if(canAim())aim(first.x,first.y,true);else cancelAim();
        return;
      }
      const index=engine.exhibits.hit(x,y);
      if(index!=null){cancelAim();media.activate(index);return;}
      if(engine.walking){
        if(!canAim()){cancelAim();return;}
        aim(x,y);
      }else if(taps===2)engine.focusAt(x,y);
    };
    stage.onwheel=()=>{cancelAim();hint.hidden=true;};
    engine.canvas.focus({preventScroll:true});
  }catch(e){error(e.message);}
  return {close,dialog,presence:()=>ready&&!failed?group?.presence():undefined};
}
