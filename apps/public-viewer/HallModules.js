import {accessibleVisits,egyptHall} from '../../modules/turismo/projects/egipto/catalog.mjs';
import {openVisit} from '../../modules/turismo/projects/egipto/Visit.js';
import {lobbyPath} from './WelcomeNavigation.mjs';
import {museumVisit} from '../../packages/museography/MuseumVisit.js';
import {museumStop} from '../../packages/museography/catalog.mjs';
import {canVisit} from './ProjectPolicy.mjs';
import {destinations, hallId, lobbies, lobbyFor, stationSlots, projectSlots} from '../../modules/lobbies.js';
import {mountLobbyPortals} from '../../packages/navigation-ui/LobbyPortals.js';
import {reception} from '../../packages/navigation-ui/LobbyConsole.js';
import {openArtActivity} from '../../packages/tools/collaboration/src/WorkshopActivity.js';

const button=(parent,text,run)=>{
  const el=document.createElement('button');
  el.type='button';el.textContent=text;el.onclick=run;parent.append(el);return el;
};

export function warehouseReturn(browser,travel){
  const ctx=browser.context;
  const back=button(document.body,'← Volver al lobby',()=>travel(hallId,'industria'));
  back.className='lobby-return';
  browser.onDispose(()=>back.remove());
  return ()=>{
    const hidden=!!(ctx.drivingVehicle||ctx.publicDialogOpen||ctx.workshopToolActive);
    if(back.hidden!==hidden)back.hidden=hidden;
  };
}

export function mountHallModules(browser,options){
  const ctx=browser.context,w=ctx.workshop;
  const {controls,go,stations,notice,travel,local}=options;
  const empty=local?.base==='empty';
  const events=new AbortController(),signal=events.signal;
  const nav=document.createElement('nav'),menu=document.createElement('div');
  nav.className='lobby-nav';nav.setAttribute('aria-label','Salas y actividades');
  menu.className='lobby-choices';menu.id='lobby-choices';
  const back=button(nav,'',()=>select(profile?.id));
  const toggle=button(nav,'Módulos',()=>expand(menu.hidden));
  toggle.setAttribute('aria-controls',menu.id);
  nav.append(menu);document.body.append(nav);
  function expand(open){
    menu.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
    if(open){
      const desk=menu.querySelector('[data-guide="table"]');
      if(desk)desk.textContent=ctx.lobbyMeeting?.seat?'Levantarme':'Mesa de trabajo';
      ctx.input.reset();ctx.desktopLook.unlock();
    }
  }
  expand(false);
  document.addEventListener('pointerdown',event=>{if(!menu.hidden&&!nav.contains(event.target))expand(false);},{signal,capture:true});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!menu.hidden){expand(false);toggle.focus();}
  },{signal});

  let profile,activity,busy=false,featuresKey;
  const portals=mountLobbyPortals(ctx,visit,options.openRooms,true,options.placeStations);
  const features=()=>({...ctx.sceneFeatures,modules:ctx.installedModules,sketch:w.sketchEnabled,meter:w.meterEnabled});
  let project=ctx.libraryProject;
  const defaultProject=p=>ctx.defaultLobby?.(p);
  const profiles=()=>local?[profile]:lobbies.filter(p=>lobbyFor(p.id,features()) && (p===profile || defaultProject(p)!==null));
  let linked=[],museum,tour;
  const egypt=()=>profile?.id==='turismo' && project?.id==='egipto';
  const visits=()=>profile?.id==='turismo'?accessibleVisits(project,id=>canVisit(project,id)):[];
  const explore=button(nav,'Visitas',showLevels);
  explore.className='egypt-levels';
  explore.hidden=true;
  const museumRooms=()=>project.levels.filter(level=>canVisit(project,level.id) &&
    (level.id!=='museo-panorama'||ctx.sceneFeatures?.tour360!==false)).map(l=>museumStop(l.id)).filter(Boolean);
  function startMuseum(id){
    const rooms=museumRooms();
    museum=museumVisit(ctx,{rooms,portals,start:rooms.some(r=>r.id===id)?id:rooms[0]?.id,
      move:visit,notify:notice,meet:options.openRooms,openPanorama:()=>options.visitInterior(0)});
  }
  const entries=()=>[
    ...(project?.levels||[]).filter(level=>level.activity?.tool==='museum'&&canVisit(project,level.id)).map(l=>l.activity),
    ...visits(),
    ...linked,
    ...destinations(profile,features()).filter(row=>canVisit(project,row.id) &&
      (!empty || ['web','board','medicion'].includes(row.id)))
  ];
  function showLevels(){
    expand(false);
    ctx.desktopLook.unlock();ctx.input.reset();
    ctx.openProjectLevels(profile,project,(next,level)=>{
      if(project!==next){project=next;render();}
      if(!level)return;
      if(level.id==='lobby')return select(profile.id);
      if(!canVisit(project,level.id))return;
      if(level.activity)return visit(level.id);
      if(level.id==='game')return ctx.openModuleTool('game');
      return travel(level.id);
    });
  }
  function render(){
    const scope=profile && profile.id!=='artes'?profile.id:null;
    if(ctx.lobbyScope!==scope){
      // Keep pre-module artwork in Artes and in the original gallery.
      ctx.lobbyScope=scope;w.syncContext();
    }
    const slots=stationSlots(profile,features()).map(item=>item && canVisit(project,item.id)?item:undefined);
    const resolved=profile && local?.links && !empty
      ? projectSlots(slots,local.links,ctx.lobbyProjects?.(profile)||[],profile.sector,local.id) : slots;
    linked=resolved.filter(item=>item?.tool==='project');
    // Reserve the remaining doorways for full industrial scenes explicitly
    // assigned to this project. Never fill a door with a workshop tool.
    const extra=[];
    if(profile?.id==='industria' && project){
      for(const level of project.levels){
        if(level.tool || level.id==='lobby' || !canVisit(project,level.id))continue;
        extra.push({id:level.id,title:level.title,guide:level.detail,tool:'scene',scene:level.id,studio:level.studio});
      }
      linked.push(...extra);
    }
    const stop=museum?.id;
    museum?.dispose();museum=null;
    const hall=egypt()?egyptHall(visits()):null;
    if(profile?.id==='turismo' && project?.id==='museo' && museumRooms().length)startMuseum(stop);
    else if(hall){
      portals.set(hall.profile,hall.slots);
    }else if(profile?.id==='turismo' && project?.id==='tour360' && !local){
      // Keep the three panoramic spheres. Only the other authorised 3D
      // visits go on the wall, using the same stills as the level picker.
      const rear=entries().filter(row=>row.tool==='cloud').map(row=>({
        ...row,preview:'modules/turismo/assets/clouds/tours/'+row.sample+'-1.webp'
      }));
      const order=[...resolved.filter(Boolean),...rear].map(row=>row.id);
      portals.set({...profile,gallery:{order,rear,side:[],rearTitle:'Recorridos en 3D'}},resolved);
    }else if(profile?.id==='salud'){
      portals.set({...profile,activities:profile.activities.filter(item=>canVisit(project,item.id))},resolved,empty,extra);
    }else portals.set(profile,resolved,empty,extra);
    explore.textContent=project?.mode==='missions'?'Visitas y misiones':'Visitas';
    toggle.textContent=(local?.name||project?.title||profile?.name||'Módulos')+'  ▾';
    menu.replaceChildren();
    if(profile){
      const title=document.createElement('strong');title.textContent=profile.name;menu.append(title);
      if(project)button(menu,project.mode==='missions'?'Niveles y misiones':'Niveles del proyecto',showLevels).dataset.levels=project.id;
      button(menu,'Ver proyectos',()=>{
        if(ctx.publicCaptureSession?.current?.capture.getState().recording)return notice('Detén la grabación antes de salir.');
        window.location.hash='#proyectos/'+profile.id;
      }).dataset.projects=profile.id;
      if(!empty&&!museum){
        button(menu,'Guía de estaciones',guide).dataset.guide='reception';
        for(const [id,title,show] of exhibitLinks())button(menu,title,show).dataset.guide=id;
        button(menu,'Mesa de trabajo',table).dataset.guide='table';
      }
      const tool=profile.id==='turismo'?'scanner':profile.id==='industria'?'game':null;
      if(!local && !museum && !egypt() && tool && ctx.openModuleTool && (tool!=='game'||canVisit(project,'game'))){
        const link=button(menu,tool==='scanner'?'Escáner 3D':'Modo juego',()=>{
          expand(false);
          ctx.desktopLook.unlock();
          ctx.openModuleTool(tool);
        });
        link.dataset.activity=tool;
      }
      for(const item of entries()){
        if(item.tool==='egypt')continue; // All visits are in the level picker.
        const b=button(menu,item.title,()=>visit(item.id));b.dataset.activity=item.id;
        if(item.detail){const small=document.createElement('small');small.textContent=item.detail;b.append(small);}
      }
    }
    if(profiles().some(p=>p!==profile)){
    const label=document.createElement('strong');label.textContent=profile?'Cambiar de sala':'Salas por módulo';menu.append(label);
    for(const p of profiles())if(p!==profile)button(menu,p.name,()=>select(p.id)).dataset.module=p.id;
    }
    if(!local && profile && profiles().some(row=>row.id==='turismo'))button(menu,'Sala principal',()=>select()).dataset.module='hall';
    controls.syncTools();
    ctx.voiceAssistant?.syncContext();
  }
  function reset(){
    portals.wing?.close();
    activity=null;
    expand(false);
    controls.endFocus();
    w.sketchPanel?.closeSheet();
    w.setMode('select');
    ctx.desktopLook.unlock();ctx.input.reset();
  }
  async function run(fn){
    if(busy||signal.aborted||options.blocked()||ctx.publicDialogOpen||w.gesture||w.panelGesture)return;
    busy=true;
    try{
      await w.queue.catch(()=>{});
      if(!signal.aborted)await fn();
    }catch(error){if(!signal.aborted)notice(error.message||'No se pudo abrir la actividad.');}
    finally{busy=false;}
  }
  function select(id){
    return run(async()=>{
      const next=lobbyFor(id,features());
      if(id&&!next || !id&&!profiles().some(row=>row.id==='turismo'))return;
      if(next!==profile && (project?.id.startsWith('p-') || next && defaultProject(next)?.id.startsWith('p-'))){
        return ctx.switchLibrary(next);
      }
      reset();
      await go(0);
      if(signal.aborted||ctx.room)return;
      if(next!==profile){
        const row=next && defaultProject(next);
        if(row===null)return;
        project=row||null;
      }
      profile=next;museum?.dispose();museum=null;render();
      options.pose();
      if(!local)history.replaceState(history.state,'',profile?lobbyPath(profile.id,project?.id):'#demostracion');
    });
  }
  function visit(id){
    return run(async()=>{
      if(id==='lobby' && portals.wing){reset();await go(0);return;}
      if(id==='lobby' && museum && canVisit(project,id)){
        reset();
        if(project.id==='museo')museum.set(id);
        else render();
        await go(0);return;
      }
      const item=entries().find(row=>row.id===id);
      if(!item)return;
      if(ctx.vrMode && (item.screenOnly||item.tool==='egypt'))return notice('Sal de la sesión de realidad virtual y abre esta visita en el navegador.');
      reset();
      if(item.tool==='clinical' && portals.wing){
        portals.wing.open(id);
        await go(0,portals.wing.viewpoint());
        activity=item;return;
      }
      if(item.tool==='health' && portals.lab){
        portals.lab.open(id);
        await go(0,portals.lab.viewpoint());
        activity=item;
        return;
      }
      if(item.tool==='egypt'){
        tour=openVisit(ctx,visits(),id);
        return;
      }
      if(item.tool==='museum'){
        if(!museum)startMuseum(id);
        museum.set(id);
        const painting=id==='museo-pinturas';
        await go(0,painting?{id:'gallery',position:[8.1,1.66,-1.71],distance:2.65,yaw:-Math.PI/2}:undefined);
        activity=item;
        return;
      }
      if(museum&&project.id!=='museo')render();
      if(item.tool==='project'){
        if(!item.projectId || !ctx.openLobbyProject?.(profile,item.projectId))notice('Este proyecto ya no está disponible en el módulo.');
        return;
      }
      if(item.tool==='scene' && item.studio){
        window.location.assign('/play?libraryScene='+encodeURIComponent(item.scene));return;
      }
      if(item.tool==='warehouse'||item.tool==='scene')return travel(item.scene);
      if(item.tool==='board' && !ctx.room){
        const board=stations.find(s=>s.id==='board');
        if(board && w.sketchEnabled)await go(0,board);
        else notice('La pizarra no está disponible en esta sala.');
        return;
      }
      if(item.tool==='measure'){
        w.setMode('distance');
        notice('Marca dos puntos aquí mismo para medir la distancia.');
        return;
      }
      if(item.tool==='web'){
        if(stations.some(s=>s.id==='web'))await controls.focusMonitor();
        else notice('El monitor no está disponible en esta sala.');
        return;
      }
      const index=options.names.indexOf(item.room);
      if(index<0)throw Error('El destino de este portal no existe.');
      const stationKey={wall:'paint',board:'board'}[item.tool];
      const station=stations.find(s=>s.id===stationKey);
      const canvas=['canvas','study'].includes(item.tool);
      // Face the clear side of the hall, away from the portals and plinths.
      const target=canvas?{id:'easel',position:[-1.65,1.65,4.4],distance:1,yaw:Math.PI}:station;
      await go(index,target);
      if(signal.aborted||ctx.room!==index)return;
      activity=item;
      switch(item.tool){
        case 'canvas':case 'study':case 'surface':
          await openArtActivity(w,item,()=>!signal.aborted && ctx.room===index);
          break;
        case 'cloud':options.openCloud(item.sample);break;
        case 'photos':await options.openPhotos();break;
        case 'interior':await options.visitInterior(0);break;
        case 'wall':notice('Mantén pulsado sobre el muro y mueve el aerosol.');break;
      }
    });
  }
  function table(){
    expand(false);
    if(ctx.lobbyMeeting?.seat)return ctx.lobbyMeeting.leave();
    if(!ctx.room&&!activity&&!ctx.workshopToolActive)return ctx.lobbyMeeting?.sit();
    return run(async()=>{
      reset();await go(0);
      ctx.lobbyMeeting?.sit();
    });
  }
  function exhibitLinks(){
    return (portals.exhibits||[]).map(mount=>[mount.id,'Ver · '+mount.title,()=>run(async()=>{
      if(!portals.exhibits)return;
      if(ctx.lobbyMeeting?.seat)ctx.lobbyMeeting.leave();
      reset();
      await go(0,mount);
    })]);
  }
  function guide(){
    return run(async()=>{
      reset();
      const camera=ctx.camera;
      const width=1.54/(2*Math.tan(camera.fov*Math.PI/360)*camera.aspect);
      await go(0,{...reception,distance:ctx.vrMode?1.6:Math.min(3.4,Math.max(1.34,width))});
    });
  }
  function update(){
    const key=[w.sketchEnabled,w.meterEnabled,ctx.sceneFeatures?.tour360].join('|');
    if(featuresKey!==key){
      featuresKey=key;
      if(profile&&!lobbyFor(profile.id,features()))profile=null;
      render();
    }
    const away=!!(ctx.room || activity || ctx.workshopToolActive || ctx.panoramaTour?.active);
    // A local interaction does not leave the hall. Keep its exhibits visible.
    portals.show(!busy && !options.blocked() && !ctx.panoramaTour?.active);
    museum?.show(!ctx.room&&!busy&&!options.blocked()&&!ctx.panoramaTour?.active);
    const hidden=!!(ctx.vrMode||ctx.publicDialogOpen||ctx.panoramaTour?.active||options.blocked()||busy || (!profile && away));
    if(nav.hidden!==hidden)nav.hidden=hidden;
    if(nav.hidden && !menu.hidden)expand(false);
    const hideBack=!!museum||!profile||!away;
    if(back.hidden!==hideBack)back.hidden=hideBack;
    if(!back.hidden && back.textContent!=='← '+profile.name)back.textContent='← '+profile.name;
    if(toggle.hidden===hideBack)toggle.hidden=!hideBack;
    explore.hidden=!egypt()||!hideBack||ctx.watchingMonitor;
  }
  profile=lobbyFor(options.initial?.id,features());
  if(options.initial && !profile)notice('Activa Sketch en Taller para abrir la Sala de Artes.');
  const api={
    get project(){return project;},
    allows:id=>canVisit(project,id),
    get profile(){return profile;},get activity(){
      if(activity?.tool==='health')return entries().find(item=>item.id===portals.lab?.track) || activity;
      return activity;
    },
    get studyView(){return activity?.tool==='clinical'?portals.wing?.viewpoint():activity?.tool==='health'?portals.lab?.viewpoint():undefined;},
    select,visit,update,
    label(mesh){
      const id=portals.destination(mesh);
      if(id?.startsWith('sample-'))return 'Ver ficha · '+profile.exhibits[Number(id.slice(7))][0];
      if(id==='health-panel')return 'Laboratorio de salud';
      if(id==='health-part')return 'Explorar estructura';
      if(id==='guide')return 'Guía de estaciones';
      if(id==='sit'||id?.startsWith('seat-'))return ctx.lobbyMeeting?.team?'Ver pantalla':'Sentarme a la mesa';
      return id==='meet'?'Sala grupal':entries().find(row=>row.id===id)?.title||'Entrar';
    },
    home(){portals.wing?.close();activity=null;controls.endFocus();},
    xrRows(){
      if(museum)return museum.xrRows();
      if(ctx.lobbyMeeting?.seat)return [['table','Levantarme',table],['meet','Sala grupal',options.openRooms]];
      if(profile && (ctx.room||activity||ctx.workshopToolActive))return [['lobby','Volver a '+profile.title,()=>select(profile.id)]];
      return [...(profile&&!empty?[['reception','Guía de estaciones',guide],
        ...exhibitLinks(),['table','Mesa de trabajo',table]]:[]),
        ...entries().filter(item=>!item.screenOnly).map(item=>['activity-'+item.id,item.title,()=>visit(item.id)]),
        ...profiles().filter(p=>p!==profile).map(p=>['module-'+p.id,p.name,()=>select(p.id)]),
        ...(!local && profile && profiles().some(row=>row.id==='turismo')?[['module-hall','Sala principal',()=>select()]]:[])];
    }
  };
  ctx.hallModules=api;
  browser.onDispose(()=>{
    events.abort();tour?.close();nav.remove();museum?.dispose();portals.dispose();delete ctx.hallModules;
  });
  update();
  return api;
}
