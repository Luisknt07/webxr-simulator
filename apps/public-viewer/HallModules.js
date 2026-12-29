import {destinations, hallId, lobbies, lobbyFor} from '../../modules/lobbies.js';
import {mountLobbyPortals} from '../../packages/navigation-ui/LobbyPortals.js';
import {openArtActivity} from '../../packages/tools/collaboration/src/WorkshopActivity.js';

const button=(parent,text,run)=>{
  const el=document.createElement('button');
  el.type='button';el.textContent=text;el.onclick=run;parent.append(el);return el;
};

export function warehouseReturn(browser,travel){
  const ctx=browser.context;
  const back=button(document.body,'← Industria y logística',()=>travel(hallId,'industria'));
  back.className='lobby-return';
  browser.onDispose(()=>back.remove());
  return ()=>{
    const hidden=!!(ctx.drivingVehicle||ctx.publicDialogOpen||ctx.workshopToolActive);
    if(back.hidden!==hidden)back.hidden=hidden;
  };
}

export function mountHallModules(browser,options){
  const ctx=browser.context,w=ctx.workshop,root=ctx.editorRoots.hall;
  const {controls,go,stations,notice,travel}=options;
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
    if(open){ctx.input.reset();ctx.desktopLook.unlock();}
  }
  expand(false);
  document.addEventListener('pointerdown',event=>{if(!menu.hidden&&!nav.contains(event.target))expand(false);},{signal,capture:true});
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!menu.hidden){expand(false);toggle.focus();}
  },{signal});

  let profile,activity,busy=false,featuresKey,ballsSuspended=false;
  const portals=mountLobbyPortals(ctx,visit);
  const originals=[];
  let wallSign,wallVisible;
  root.traverse(node=>{
    if(node.name==='infopanel013'){wallSign=node;wallVisible=node.visible;}
    if(node.userData.panoId!==undefined || ['infopanel000','infopanel002'].includes(node.name) ||
        node.userData.editorDefaultBehaviors?.some(b=>b.messageType==='welcome'))originals.push([node,node.visible]);
  });
  const features=()=>({...ctx.sceneFeatures,sketch:w.sketchEnabled,meter:w.meterEnabled});
  const profiles=()=>lobbies.filter(p=>lobbyFor(p.id,features()));
  const entries=()=>destinations(profile,features());
  const actions=()=>entries().filter(item=>profile.activities.includes(item));
  function render(){
    const rows=actions();
    portals.set(rows.slice(0,3));
    for(const [node,visible] of originals)node.visible=!profile && visible;
    toggle.textContent=(profile?.name||'Módulos')+'  ▾';
    menu.replaceChildren();
    if(profile){
      const title=document.createElement('strong');title.textContent=profile.name;menu.append(title);
      for(const item of entries()){
        const b=button(menu,item.title,()=>visit(item.id));b.dataset.activity=item.id;
        if(item.detail){const small=document.createElement('small');small.textContent=item.detail;b.append(small);}
      }
    }
    const label=document.createElement('strong');label.textContent=profile?'Cambiar de sala':'Salas por módulo';menu.append(label);
    for(const p of profiles())if(p!==profile)button(menu,p.name,()=>select(p.id)).dataset.module=p.id;
    if(profile)button(menu,'Sala principal',()=>select()).dataset.module='hall';
    controls.syncTools();
    ctx.voiceAssistant?.syncContext();
  }
  function reset(){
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
      if(id&&!next)return;
      reset();
      await go(0);
      if(signal.aborted||ctx.room)return;
      profile=next;render();
      options.pose();
      history.replaceState(history.state,'','#demostracion'+(profile?'/'+profile.id:''));
    });
  }
  function visit(id){
    return run(async()=>{
      const item=entries().find(row=>row.id===id);
      if(!item || item.screenOnly && ctx.vrMode)return;
      reset();
      if(item.tool==='warehouse')return travel(item.scene);
      const index=options.names.indexOf(item.room);
      if(index<0)throw Error('El destino de este portal no existe.');
      const stationKey={wall:'paint',web:'web',board:'board',measure:'board'}[item.tool];
      const station=stations.find(s=>s.id===stationKey);
      const canvas=['canvas','study'].includes(item.tool);
      // Face the clear side of the hall, away from the portals and plinths.
      const target=canvas?{id:'easel',position:[-1.65,1.65,4.4],distance:1,yaw:Math.PI}:station;
      await go(index,item.tool==='measure' && target?{...target,id:'bench'}:target);
      if(signal.aborted||ctx.room!==index)return;
      activity=item;
      switch(item.tool){
        case 'canvas':case 'study':case 'surface':
          await openArtActivity(w,item,()=>!signal.aborted && ctx.room===index);
          break;
        case 'cloud':options.openCloud(item.sample);break;
        case 'photos':await options.openPhotos();break;
        case 'interior':await options.visitInterior(0);break;
        case 'measure':
          if(ctx.vrMode||controls.frameBench()){
            w.setMode('distance');
            notice('Marca dos puntos para medir la distancia o elige Objeto para comprobar las muestras.');
          }
          break;
        case 'web':controls.framePlayer();break;
        case 'wall':notice('Mantén pulsado sobre el muro y mueve el aerosol.');break;
      }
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
    const enabled=!!profile&&!away&&!busy&&!options.blocked();
    portals.show(enabled);
    if(wallSign)wallSign.visible=wallVisible && activity?.tool!=='canvas' && activity?.tool!=='study';
    if(!ctx.room){
      const ray=ctx.raycontrol,balls=ray.states.panoballs;
      if(profile && ray.currentStates.includes(balls)){ray.deactivateState('panoballs');ballsSuspended=true;}
      else if(!profile && ballsSuspended){
        if(ctx.sceneFeatures?.tour360!==false)ray.activateState('panoballs');
        ballsSuspended=false;
      }
    }
    const hidden=!!(ctx.vrMode||ctx.publicDialogOpen||ctx.panoramaTour?.active||options.blocked()||busy || (!profile && away));
    if(nav.hidden!==hidden)nav.hidden=hidden;
    if(nav.hidden && !menu.hidden)expand(false);
    const hideBack=!profile||!away;
    if(back.hidden!==hideBack)back.hidden=hideBack;
    if(!back.hidden && back.textContent!=='← '+profile.name)back.textContent='← '+profile.name;
    if(toggle.hidden===hideBack)toggle.hidden=!hideBack;
  }
  profile=lobbyFor(options.initial?.id,features());
  if(options.initial && !profile)notice('Activa Sketch en Taller para abrir la Sala de Artes.');
  const api={
    get profile(){return profile;},get activity(){return activity;},
    select,visit,update,
    home(){activity=null;controls.endFocus();},
    xrRows(){
      if(profile && (ctx.room||activity||ctx.workshopToolActive))return [['lobby','Volver a '+profile.title,()=>select(profile.id)]];
      return [...entries().filter(item=>!item.screenOnly).map(item=>['activity-'+item.id,item.title,()=>visit(item.id)]),
        ...profiles().filter(p=>p!==profile).map(p=>['module-'+p.id,p.name,()=>select(p.id)]),
        ...(profile?[['module-hall','Sala principal',()=>select()]]:[])];
    }
  };
  ctx.hallModules=api;
  browser.onDispose(()=>{
    events.abort();nav.remove();portals.dispose();delete ctx.hallModules;
    if(wallSign)wallSign.visible=wallVisible;
    for(const [node,visible] of originals)node.visible=visible;
  });
  update();
  return api;
}
