import cloud from '../project-model/shared/point-cloud.cjs';
import dom from './TourMapDialog.cjs';
const {node,action}=dom;
const rates=[.25,.5,1,1.5,2];
const speedLabel=rate=>String(rate).replace('.',',')+'×';
const time=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

export function simulationPanel({header,scene,options,data,engine,edit,notice,stop,local}){
  const sim=()=>engine()?.simulation;
  const button=action(header,'En vivo',()=>expand(panel.hidden),'scan-live');
  const panel=node(scene,'section',undefined,'scan-director');
  button.title='Controlar la simulación 3D';button.hidden=panel.hidden=true;
  panel.setAttribute('aria-label','Reproducción de la simulación');
  const top=node(panel,'div',undefined,'scan-reading');
  const title=node(top,'strong'),status=node(top,'small');
  const close=action(top,'×',()=>expand(false));close.setAttribute('aria-label','Cerrar controles de simulación');
  const timebar=node(panel,'div',undefined,'scan-time');
  const elapsed=node(timebar,'span','0:00'),range=node(timebar,'input'),duration=node(timebar,'span');
  Object.assign(range,{type:'range',min:0,max:1000,step:1,name:'simulation-time'});
  range.setAttribute('aria-label','Instante de la simulación');
  range.oninput=()=>{local();sim().seek(range.valueAsNumber/1000);update(true);};
  const controls=node(panel,'div',undefined,'scan-director-controls');
  const play=action(controls,'Pausar',()=>{local();sim().toggle();update(true);},'primary scan-live-play');
  const rate=action(controls,'1×',()=>{
    local();data.simulation.rate=rates.find(speed=>speed>data.simulation.rate)??rates[0];
    if(tempo)tempo.value=data.simulation.rate;
    update(true);
  },'scan-live-rate');
  rate.setAttribute('aria-label','Cambiar velocidad de simulación');
  const follow=action(controls,'Enfocar',()=>{local();stop();sim().focus();update(true);},'scan-live-focus');
  follow.title='Seguir con el objetivo sin cambiar de posición';
  const trace=action(controls,'Ver ruta',()=>{sim().displayTrace(!sim().analysis);update(true);},'scan-live-trace');
  function expand(open){
    panel.hidden=!open;button.setAttribute('aria-expanded',String(open));
    scene.classList.toggle('directing',open);
    if(!open){sim()?.unfocus();sim()?.displayTrace(false);}
    else{stop();engine().clearMovement();}
    update(true);
  }
  const prefs=node(options,'details',undefined,'scan-simulation');
  node(prefs,'summary','Simulación 3D');
  const fields=node(prefs,'div',undefined,'scan-fields');
  const feedback=node(prefs,'small');
  const history=new Map();
  let pending,tempo,last=0;
  function update(force=false){
    const live=sim(),config=data.simulation,now=performance.now();
    if(!live||(!force&&now-last<130))return;
    last=now;
    const valid=!!live.track;
    button.hidden=!valid||!!live.hidden;
    if(!panel.hidden&&(button.hidden||engine().xr||engine().exhibits?.media.cards.point||engine().exhibits?.media.placing)){
      expand(false);return;
    }
    const label=live.playing?'En vivo':'En pausa';
    if(button.textContent!==label)button.textContent=label;
    button.classList.toggle('paused',!live.playing);
    prefs.hidden=!edit&&!config;
    const note=live.error||(valid?live.track.length.toFixed(2)+' m · '+time(live.track.duration)+' a velocidad normal.':'');
    if(feedback.textContent!==note)feedback.textContent=note;
    if(!valid||panel.hidden)return;
    title.textContent=cloud.actors[config.actor];
    status.textContent=live.yielding?'Cediendo el paso':(live.playing?live.pose.speed*(live.guideRate??config.rate):0).toFixed(2)+' m/s · '+live.track.length.toFixed(1)+' m';
    if(live.analysis&&live.returns)status.textContent=live.range==null?'Sin eco central':'Eco central ≈ '+live.range.toFixed(1)+' m';
    elapsed.textContent=time(live.elapsed);duration.textContent=time(live.track.duration);
    range.value=Math.round(live.phase*1000);
    play.textContent=live.playing?'Pausar':'Reproducir';
    rate.textContent=speedLabel(live.guideRate??config.rate);
    follow.textContent=live.follow?'Volver':'Enfocar';
    follow.setAttribute('aria-pressed',String(!!live.follow));
    trace.setAttribute('aria-pressed',String(!!live.analysis));
  }

  function check(label,checked,change){
    const row=node(fields,'label',undefined,'scan-check');
    const field=node(row,'input');field.type='checkbox';field.checked=checked;
    field.onchange=()=>change(field.checked);node(row,'span',label);
    return field;
  }
  function replace(config){
    if(config)data.simulation=cloud.simulation(config);
    else delete data.simulation;
    const live=sim();
    if(live){live.hidden=false;live.configure(true);}
    update(true);
  }
  function apply(path){
    const previous=data.simulation;
    try{
      replace({...previous,path});
      if(sim()?.error){
        const reason=sim().error;
        replace(previous);paint();throw Error(reason);
      }
      pending=null;paint();
      notice('Trayectoria aplicada. Pulsa En vivo o En pausa para verla.');
    }catch(error){notice(error.message);}
  }
  function paint(){
    fields.replaceChildren();tempo=null;
    const config=data.simulation;
    if(!edit){
      if(config)check('Mostrar simulación',true,value=>{
        const live=sim();if(!live)return;
        live.hidden=!value;live.refresh();update(true);
      });
      return;
    }
    const actor=node(node(fields,'label','Elemento animado'),'select');
    actor.name='simulation-actor';
    for(const [value,label] of Object.entries({'':'Ninguno',...cloud.actors})){
      node(actor,'option',label).value=value;
    }
    actor.value=config?.actor||'';
    actor.onchange=()=>{
      if(config)history.set(config.actor,config);
      pending=null;
      replace(actor.value&&(history.get(actor.value)||{actor:actor.value}));
      paint();
    };
    if(!config)return;
    const ground=config.actor==='robot';
    if(ground&&!data.indoor)node(fields,'small','Necesita una planta interior con suelo transitable.');
    const launch=check('Iniciar en movimiento',config.play,value=>{
      data.simulation.play=value;
      if(sim()?.track){sim().playing=value;sim().refresh();update(true);}
    });
    launch.name='simulation-play';
    tempo=node(node(fields,'label','Velocidad'),'select');
    tempo.name='simulation-rate';
    for(const value of [...new Set([...rates,config.rate])].sort((a,b)=>a-b)){
      node(tempo,'option',speedLabel(value)).value=value;
    }
    tempo.value=config.rate;
    tempo.onchange=()=>{data.simulation.rate=Number(tempo.value);update(true);};
    if(!pending){
      node(fields,'small',config.path.length?'Ruta de '+config.path.length+' posiciones':ground?'Ruta según las primeras vistas de la planta.':'Vuelo automático frente a la primera vista.');
      action(fields,'Trazar nueva ruta',()=>{pending=[];paint();},'scan-plot');
      if(config.path.length)action(fields,ground?'Usar vistas de la planta':'Vuelo automático',()=>apply([]));
      else if(!ground&&data.views.length>=2&&data.views.length<=16)action(fields,'Usar posiciones de las vistas',()=>apply(data.views.map(v=>v.pos)));
      return;
    }
    node(fields,'small',ground?'Camina hasta cada punto. El robot se ajusta al suelo libre.':'Usa Volar para situarte en cada punto. Comprueba que el vuelo quede libre de obstáculos.');
    node(fields,'strong',pending.length+' de 16 posiciones');
    const add=action(fields,'Añadir posición actual',()=>{
      const e=engine();
      if(!e?.drawn)return notice('Espera a que se abra la captura.');
      e.simulation.unfocus();
      const pos=e.pose().pos;
      if(ground&&!e.plan?.snap(pos[0],pos[2],.22))return notice('Elige suelo libre de la planta.');
      try{
        if(pending.length)cloud.simulation({...config,path:[pending.at(-1),pos]});
        pending.push(pos);paint();
      }catch(error){notice(error.message);}
    },'scan-plot-add');
    add.disabled=pending.length>=16;
    action(fields,'Deshacer posición',()=>{pending.pop();paint();}).disabled=!pending.length;
    action(fields,'Aplicar ruta',()=>apply(pending),'primary scan-plot-apply').disabled=pending.length<2;
    action(fields,'Cancelar trazado',()=>{pending=null;paint();});
  }
  function review(){
    prefs.open=true;update(true);
    prefs.scrollIntoView({block:'nearest'});
  }
  function validate(){
    if(pending||data.simulation&&sim()?.error)review();
    if(pending)throw Error('Aplica o cancela el trazado en Simulación 3D.');
    if(data.simulation&&sim()?.error)throw Error(sim().error);
  }
  paint();
  return {update,validate,review,close:()=>{if(panel.hidden)return false;expand(false);return true;}};
}
