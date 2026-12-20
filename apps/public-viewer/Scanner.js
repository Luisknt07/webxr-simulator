import scanner from '../../packages/scene-capture/CameraScanner.cjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import {ScanProject} from './ScanProject.js';
import {cameraTrack,coverageHint,worldPoints} from '../../packages/scene-capture/ScanRoutes.mjs';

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

function cloudView(canvas,points,path,colorMode,info){
  // Orbit around the registered group. The viewport handles pinch, wheel and resize.
  let yaw=0,pitch=0;
  const base=bounds(points),full=bounds([...points,...path]),frame={width:360,height:260};
  const {width,height}=frame;
  for(const p of points){
    p.rgb='rgb('+p.r+','+p.g+','+p.b+')';
    p.depth='hsl('+Math.min(232,Math.max(40,135-180*(p.z-base.z)/base.span))+' 95% 63%)';
  }
  const view=surface.viewport(canvas,(ctx,image,ox,oy,scale)=>{
    const box=colorMode.value==='path'?full:base;
    const focal=height*.85/box.span;
    const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    const size=Math.max(1.2,scale*2.3);
    for(const p of points){
      const x=p.x-box.x,y=p.y-box.y,z=p.z-box.z,u=cy*x+sy*z,v=cy*z-sy*x;
      p.dx=u;p.dy=cp*y-sp*v;p.d=-cp*v-sp*y;
    }
    points.sort((a,b)=>b.d-a.d);
    for(const p of points){
      const x=ox+(width/2+focal*p.dx)*scale,y=oy+(height/2-focal*p.dy)*scale;
      ctx.fillStyle=colorMode.value==='depth'?p.depth:p.rgb;
      ctx.fillRect(x-size/2,y-size/2,size,size);
    }
    if(colorMode.value==='path'){
      // Relative camera centres sit at z=0 in this parallel-camera model.
      // Connect only poses from the selected, registered group.
      const centers=path.map(p=>{
        const x=p.x-box.x,y=p.y-box.y,z=p.z-box.z;
        const u=cy*x+sy*z,v=cy*z-sy*x;
        return [ox+(width/2+focal*u)*scale,oy+(height/2-focal*(cp*y-sp*v))*scale];
      });
      ctx.save();
      ctx.beginPath();ctx.moveTo(...centers[0]);
      for(const xy of centers)ctx.lineTo(...xy);
      ctx.lineWidth=5;ctx.strokeStyle='#051920';ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle='#ffcb72';ctx.stroke();
      for(const [i,[x,y]] of centers.entries()){
        const endpoint=i===0||i===centers.length-1;
        ctx.beginPath();ctx.arc(x,y,endpoint?6:3,0,Math.PI*2);
        ctx.fillStyle=i===0?'#6bfbd1':'#ffcb72';ctx.fill();
        ctx.strokeStyle='#102633';ctx.stroke();
      }
      ctx.restore();
    }
  },()=>{},()=>true,(x,y)=>{
    const origin=yaw,elevation=pitch;
    return {move(a,b){
      yaw=origin+Math.PI*(a-x)/width;
      pitch=Math.max(-1.45,Math.min(1.45,elevation+Math.PI*(b-y)/height));
      view.draw();
    }};
  });
  function reset(){
    const trace=colorMode.value==='path';
    yaw=trace ? -.35 : 0;pitch=trace ? .4 : 0;
    info.textContent=cloudHint(trace);
    view.reset(frame);
  }
  colorMode.onchange=reset;reset();
  return {zoom:view.zoom,reset,disconnect:view.disconnect};
}

// The compact camera stays mounted underneath the route and cloud dialogs.
// Both manual and automatic shots commit through the same project writer.
function mountCamera(session,ui){
  const {dialog,header,heading,strip,aside,surface:stage,footer,status,guide,connect,browse,
    modes,torch,camera,resolution,stillLabel,how,tips,shutter,refresh,stop}=ui;
  dialog.classList.add('st-guided');
  const saved=heading.querySelector('small');
  const manager=button(header,'Proyecto',()=>{stop();manage(session);});
  manager.name='scan-project';heading.after(manager);
  const route=node('select',undefined,strip);
  route.name='scan-route';route.setAttribute('aria-label','Ruta activa');
  const addRoute=button(strip,'+ Ruta',()=>{stop();manage(session,true);});
  addRoute.name='scan-add-route';
  strip.prepend(route,addRoute);
  const ghost=node('img',undefined,stage);ghost.alt='Referencia del recorrido';ghost.className='scan-ghost';
  const mini=button(stage,'',()=>{stop();session.review();});
  mini.className='scan-mini';mini.setAttribute('aria-label','Abrir vista previa 3D');
  const overview=node('canvas',undefined,mini);overview.width=240;overview.height=144;
  const miniLabel=node('small','',mini);
  const reference=button(stage,'Superponer',()=>{
    ghost.hidden=!ghost.hidden;
    reference.textContent=ghost.hidden?'Superponer':'Ocultar guía';
  });
  reference.className='scan-reference';
  const recall=node('small','',stage);recall.className='scan-recall';
  const toolbar=node('div',undefined,aside);toolbar.className='scan-toolbar';
  const report=node('strong','',toolbar);
  const config=button(toolbar,'Ajustes',()=>settings());
  const track=node('div',undefined,aside);track.className='scan-track';
  track.setAttribute('aria-label','Vistas de la ruta');
  const row=node('div',undefined,aside);row.className='scan-row';
  const end=button(row,'Seguir al final',()=>{session.cursor=null;session.render(true);});
  const tour=button(row,'Ver recorrido',()=>{stop();session.review('photos');});
  row.prepend(browse,connect);
  aside.prepend(toolbar,track,row);
  const details=node('dialog',undefined,document.body);details.className='scan-options';
  node('h2','Captura',details);
  details.append(camera.parentElement,resolution.parentElement,torch,stillLabel,how,tips);
  button(details,'Volver',()=>details.close()).className='primary';
  details.onkeydown=e=>e.stopPropagation();
  function settings(){details.showModal();}
  modes.parentElement.hidden=true;
  modes.setAttribute('aria-label','Modo de captura');
  footer.insertBefore(modes,shutter);
  modes.options[0].textContent='Foto';modes.options[1].textContent='Barrido';modes.options[2].textContent='Vídeo';
  const instructions=node('div',undefined,stage);instructions.className='scan-intro';
  const intro=node('b','Empieza con un barrido',instructions);
  modes.addEventListener('change',()=>{
    intro.textContent=modes.value==='video'?'Graba un desplazamiento corto':modes.value==='photo'?'Captura una vista a la vez':'Empieza con un barrido';
  });
  node('p','Apunta a un objeto con textura. Muévete de lado en pasos cortos, sin girar el teléfono.',instructions);
  node('small','Las fotos se guardan en este navegador.',instructions);
  session.signal.addEventListener('abort',()=>{details.close();details.remove();},{once:true});
  let busy=false,live=false,lastLookup=0,routeId=null;
  session.setBusy=(locked,stream)=>{
    if(busy!==locked)for(const tile of track.children)tile.disabled=locked;
    busy=locked;live=stream;stage.classList.toggle('streaming',stream);
    instructions.hidden=live||!!session.shots.length;
    manager.disabled=route.disabled=addRoute.disabled=mini.disabled=locked;
    tour.disabled=end.disabled=locked;
    connect.hidden=!live;
    config.disabled=locked;
    if(!stream)recall.textContent='';
    reference.hidden=!stream||!session.reference;
  };
  session.message=text=>{status.textContent=text;};
  session.guide=(sample,info,auto,recording)=>{
    if(!info.warning)guide.textContent=auto||recording?'Avanza despacio · Captura activa':'Encuadre listo';
    if(session.shots.length>2&&Date.now()-lastLookup>1200){
      const seen=session.recall(sample.pixels);
      recall.textContent=seen===undefined?'':'Similar a la vista '+(seen+1);
      lastLookup=Date.now();
    }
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
    const done=session.route.complete;
    const issues=progress.issues;
    saved.textContent=session.store.temporary?'Temporal · Descarga antes de salir':
      session.project.done?'Proyecto finalizado':session.project.revision?'Guardado en este navegador':'Solo en este navegador';
    if(changed){
      route.replaceChildren();
      for(const r of session.project.routes)node('option',(r.complete?'✓ ':'')+r.name,route).value=r.id;
      route.value=session.project.active;
      if(routeId!==route.value){
        routeId=route.value;ghost.hidden=true;reference.textContent='Superponer';recall.textContent='';
      }
      const previous=new Map([...track.children].map(tile=>[tile.dataset.key,tile]));
      const tiles=[];
      for(const [index,key] of session.shots.entries()){
        const existing=previous.get(key);
        if(existing&&existing===track.children[index]){tiles.push(existing);continue;}
        const tile=button(track,'',()=>{if(!busy){stop();session.review('photos',index);}});
        tiles.push(tile);tile.dataset.key=key;
        tile.title='Revisar vista '+(index+1);
        const thumb=node('img',undefined,tile);
        thumb.alt='Vista '+(index+1);thumb.src=session.assets.get(key).thumb;
        node('small',String(index+1),tile);
      }
      if(tiles.length!==track.childElementCount)track.replaceChildren(...tiles);
      track.hidden=!n;
      const active=tiles[(session.cursor??n)-1];
      if(active){
        track.scrollLeft=active.offsetLeft-track.offsetLeft-track.clientWidth/2+30;
        track.scrollTop=active.offsetTop-track.offsetTop-track.clientHeight/2+30;
      }
      const ref=session.reference;
      if(ref){
        ghost.src=ref.thumb;stage.style.setProperty('--last-shot','url("'+ref.thumb+'")');
      }else{
        stage.style.removeProperty('--last-shot');ghost.removeAttribute('src');ghost.hidden=true;
      }
      reference.hidden=!ref;
    }
    stage.classList.toggle('has-preview',!!session.reference);
    const flags=new Set(issues.map(v=>v.suspect??v.index+1));
    [...track.children].forEach((tile,i)=>{
      tile.dataset.state=flags.has(i)?'gap':progress.covered.has(i)?'ok':'pending';
      tile.classList.toggle('current',i===(session.cursor??n)-1);
      tile.disabled=busy;
      tile.setAttribute('aria-label','Vista '+(i+1)+(flags.has(i)?', revisar enlace':progress.covered.has(i)?', enlazada':', pendiente'));
    });
    tour.hidden=!n;end.hidden=session.cursor===null;
    const processed=progress.windows-progress.pending;
    report.textContent=done?'Ruta finalizada':progress.pending?'Construyendo · '+processed+' de '+progress.windows+' tramos':
      issues.length?issues.length+(issues.length===1?' tramo por revisar':' tramos por revisar'):progress.ready?'Ruta enlazada · '+n+' vistas':n+' de 3 vistas iniciales';
    const group=progress.groups.at(-1);
    mini.hidden=!group;
    if(group){
      miniLabel.textContent=group.count.toLocaleString('es-EC')+' puntos · 3D';
      drawMini(overview,group);
    }
    const cursor=session.cursor;
    status.textContent=session.analysisError||(cursor!==null?'Añadiendo después de la vista '+cursor+'. Pulsa Seguir al final al terminar.':
      done?'Vuelve a Proyecto para abrir otra ruta.':
      issues[0]?.suspect!=null?'La vista '+(issues[0].suspect+1)+' tiene otro formato. Tócala para sustituirla.':
      issues.length?'Revisa la vista '+(issues[0].index+2)+' en ámbar. Añade una toma intermedia.':
      n<3?(n===2?'Falta 1 toma para ver profundidad.':'Faltan '+(3-n)+' tomas para ver profundidad.'):
      progress.pending?'Puedes seguir capturando mientras se calcula la nube.':
      coverageHint(group?.parts.at(-1).part.tiles)||'Vistas enlazadas. Sigue avanzando o finaliza la ruta en Proyecto.');
    if(session.store.temporary)status.textContent='Sin guardado local. Descarga antes de salir.';
    refresh();
    session.redraw?.();
  };
  session.render(true);
}

function drawMini(canvas,group){
  const ctx=canvas.getContext('2d'),points=[...worldPoints(group,3500)];
  const box=bounds(points);
  ctx.fillStyle='#081a22';ctx.fillRect(0,0,240,144);
  const k=120/box.span;
  for(const p of points){
    ctx.fillStyle='rgb('+p.r+','+p.g+','+p.b+')';
    const x=p.x-box.x,y=p.y-box.y,z=p.z-box.z;
    ctx.fillRect(120+k*(x+.22*z),72-k*(y-.15*z),2,2);
  }
}

function bounds(points){
  let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity,near=-Infinity,far=Infinity;
  for(const p of points){
    left=Math.min(left,p.x);right=Math.max(right,p.x);top=Math.max(top,p.y);
    bottom=Math.min(bottom,p.y);near=Math.max(near,p.z);far=Math.min(far,p.z);
  }
  return {x:(left+right)/2,y:(top+bottom)/2,z:(near+far)/2,span:Math.max(.01,right-left,top-bottom,near-far)};
}


async function saveOriginals(session,all,notify){
  const file=await session.archive(all,notify);
  session.signal.throwIfAborted();
  surface.download(file,all?'proyecto-escaneo.zip':'ruta-escaneo.zip','application/zip');
  notify('Comprueba la descarga antes de borrar el proyecto.');
}

function manage(session,add=false){
  const panel=node('dialog',undefined,document.body);panel.className='scan-options';
  const title=node('h2','Mi proyecto',panel);
  const name=node('input',undefined,node('label','Nombre del proyecto',panel));
  name.maxLength=60;name.value=session.project.name;
  const actions=node('div',undefined,panel);
  const current=select(panel,'Proyectos en este navegador',session.projects.map(p=>({value:p.id,label:p.name})),session.project.id);
  current.hidden=session.projects.length<2;current.parentElement.hidden=current.hidden;
  const close=()=>{session.signal.removeEventListener('abort',close);session.redraw=null;panel.close();panel.remove();};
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
    if(!session.route.complete&&!session.progress.ready)throw Error('Revisa los tramos pendientes antes de finalizar.');
    await session.update((p,r)=>{r.complete=!r.complete;p.done=false;});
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
  const downloads=node('div',undefined,panel);
  button(downloads,'Guardar proyecto ZIP',()=>run(()=>saveOriginals(session,true,notify)));
  button(downloads,'Eliminar proyecto',()=>{
    if(window.confirm('¿Eliminar definitivamente «'+session.project.name+'» y todas sus fotos, rutas y vídeos locales?'))
      run(()=>session.erase(),true);
  }).className='danger';
  node('small','Solo se guarda en este navegador. El ZIP contiene las imágenes, vídeos y el orden de las rutas. Finalizar indica tu revisión, sin certificar medidas.',panel);
  button(panel,'Volver',close);
  panel.oncancel=e=>{e.preventDefault();if(!busy)close();};
  panel.onkeydown=e=>e.stopPropagation();
  function render(){
    const p=session.project,progress=session.progress;
    title.textContent=p.done?'Proyecto finalizado':'Mi proyecto';
    summary.textContent=p.routes.filter(r=>r.complete).length+' de '+p.routes.length+' rutas finalizadas';
    routes.replaceChildren();
    for(const r of p.routes){
      const line=button(routes,r.name+' · '+r.shots.length+' vistas · '+(r.complete?'Lista':'En curso'),
        ()=>run(()=>session.changeRoute(r.id),true));
      line.disabled=p.active===r.id;
    }
    removeRoute.hidden=p.routes.length<2||session.locked;
    finish.textContent=session.route.complete?'Reabrir ruta':'Finalizar ruta';
    finish.disabled=!session.route.complete&&!progress.ready;
    complete.textContent=p.done?'Reabrir proyecto':'Finalizar proyecto';
    complete.disabled=!p.routes.every(r=>r.complete);
    if((!message.textContent||message.textContent==='Calculando…')&&!session.route.complete)notify(progress.pending?'Calculando…':progress.ready?
      'Comprueba el recorrido antes de cerrar la ruta.':'Faltan vistas o enlaces. Consulta Ver avance.');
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
  const overlay=node('canvas',undefined,stage);
  overlay.className='scan-density';overlay.width=600;overlay.height=400;
  overlay.setAttribute('aria-hidden','true');
  const coverage=button(stage,'Cobertura',()=>{
    showCoverage=!showCoverage;render();
  });
  coverage.name='scan-coverage';
  function showDensity(part){
    coverage.hidden=mode!=='photos'||!part;
    overlay.hidden=coverage.hidden||!showCoverage;
    coverage.textContent=showCoverage?'Ocultar cobertura':'Cobertura';
    if(overlay.hidden)return;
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
    }
  }
  const loading=node('p','',stage);loading.setAttribute('role','status');
  const hint=node('small','',main);
  const side=node('aside',undefined,dialog);
  const stats=node('strong','',side);
  const groups=select(side,'Nubes independientes',[],'');
  groups.onchange=()=>{part=Number(groups.value);render();};
  const feedback=node('p','',side);
  const repair=button(side,'',()=>{pause();mode='photos';index=issue.suspect??issue.index;render();});
  repair.name='scan-repair';
  const insert=button(side,'Añadir después de esta vista',()=>{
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
  const ply=button(footer,'Descargar PLY',()=>{
    surface.download(previewPly(worldPoints(group),group.count),'escaneo-relativo.ply','application/octet-stream');
  });
  ply.name='preview-ply';
  button(footer,'Volver a la cámara',close).className='primary';
  let view,timer,url,shown,group,issue,part=0,showCoverage=false;
  function step(delta){
    index=(index+delta+session.shots.length)%session.shots.length;
    render();
  }
  function pause(){clearInterval(timer);timer=null;play.textContent='Recorrer';}
  function close(){
    session.signal.removeEventListener('abort',close);
    session.redraw=null;
    pause();view?.disconnect();
    if(url)URL.revokeObjectURL(url);
    dialog.close();dialog.remove();
  }
  function render(){
    const n=session.shots.length;
    if(!n&&!session.lastClip){close();return;}
    if(!n)mode='cloud';
    toggle.hidden=!n;
    index=Math.min(index,n-1);
    const {groups:list,issues,pending,windows,covered}=session.progress;
    part=Math.min(part,Math.max(0,list.length-1));
    const next=list[part],photos=mode==='photos';
    toggle.textContent=photos?'Nube 3D':'Ver fotos';
    strip.hidden=photos;tour.hidden=photo.hidden=!photos;
    insert.hidden=erase.hidden=!photos||session.locked;
    groups.parentElement.hidden=photos||list.length<2;
    groups.replaceChildren();
    list.forEach(({first,last},i)=>node('option','Vistas '+(first+1)+' a '+(last+1),groups).value=i);
    groups.value=String(part);
    issue=issues.find(i=>(i.suspect??i.index+1)===index)||issues[0];
    repair.hidden=!issue||session.locked;
    if(issue)repair.textContent=issue.suspect!=null?'Revisar vista '+(issue.suspect+1):'Revisar vistas '+(issue.index+1)+' a '+(issue.index+3);
    const message=session.analysisError||(issue?'Vista '+((issue.suspect??issue.index+1)+1)+'. '+issue.message:
      pending?'Construyendo la nube…':n<3?'Necesitas tres vistas distintas.':'Vistas enlazadas. Comprueba que se ve todo lo que querías capturar.');
    caption.textContent=photos?'Vista '+(index+1)+' de '+n:(windows-pending)+' de '+windows+' tramos analizados';
    stats.textContent=photos?covered.size+' de '+n+' vistas con profundidad':
      next?next.count.toLocaleString('es-EC')+' puntos · Vistas '+(next.first+1)+' a '+(next.last+1):'Sin puntos todavía';
    feedback.textContent=message;
    canvas.hidden=photos||!next;loading.hidden=photos||!!next;
    loading.textContent=pending?'Calculando…':'Añade vistas con más detalle y desplazamiento lateral.';
    colors.disabled=ply.disabled=!next;ply.hidden=photos;
    controls.forEach(b=>b.disabled=!next);
    if(photos){
      const key=session.shots[index];
      if(shown!==key){
        if(url)URL.revokeObjectURL(url);
        url=URL.createObjectURL(session.assets.get(key).file);photo.src=url;shown=key;
      }
      const section=list.find(g=>g.first<index&&index<g.last)?.parts.find(p=>p.index+1===index);
      showDensity(section?.part);
      hint.textContent=!overlay.hidden?'Ámbar indica pocas coincidencias en esta foto. Verde indica mayor cobertura.':
        coverageHint(section?.part.tiles)||(session.locked?'Ruta cerrada. Puedes reabrirla en Proyecto.':
        'Elige la referencia anterior al hueco y pulsa Añadir después.');
    }else{
      showDensity(null);
      hint.textContent=!next?'Revisa las fotos o sigue capturando.':cloudHint(colors.value==='path');
      if(!view||group?.parts[0].part!==next?.parts[0].part||group?.last!==next?.last){
        view?.disconnect();
        view=next?cloudView(canvas,[...worldPoints(next,40000)],cameraTrack(next),colors,hint):null;
      }
      group=next;
    }
  }
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onkeydown=e=>e.stopPropagation();
  session.signal.addEventListener('abort',close,{once:true});
  session.redraw=render;dialog.showModal();render();
}

export async function openScanner(signal,exit){
  const project=new ScanProject(signal);
  await project.init();
  if(signal.aborted)return;
  project.mount=ui=>mountCamera(project,ui);
  const dispose=scanner.open({node,button,select,project,onDismiss:exit,check:()=>signal.throwIfAborted()});
  signal.addEventListener('abort',dispose,{once:true});
}
