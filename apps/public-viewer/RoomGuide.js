import room from '../../packages/scene-capture/RoomCapture.cjs';

import {depthReferences,describe,goalCue,profiles,sectorPlan,zoneEvidence} from '../../packages/scene-capture/CaptureGuide.mjs';
const names=['Techo y parte alta','Paredes y objetos','Suelo y parte baja'];
const labels=['Sin foto','Visitado','Vistas distintas','Con profundidad'];

// A checklist of directions per walking zone. Device orientation is never a
// translation estimate. Only a photograph committed to storage adds a mark.
export function roomGuide(session,{node,button,stage,details,instructions,resolution,refresh}){
  const panel=node('dialog',undefined,document.body);panel.className='scan-options room-plan';
  const badge=button(stage,'',open);badge.className='room-compass';badge.name='room-coverage';badge.hidden=true;
  const caption=node('b','',badge);
  const miniature=node('div',undefined,badge);
  const dots=Array.from({length:36},()=>node('i','',miniature));
  const intro=button(instructions,'Guía de captura',open);intro.name='scan-room';
  const settings=button(details,'Guía de captura y cobertura',open);settings.name='room-settings';
  node('h2','Guía de captura',panel);
  const profile=node('select',undefined,panel);profile.name='room-profile';
  profile.setAttribute('aria-label','Tipo de recorrido');
  for(const [id,name] of [['room','Habitación · 3 alturas'],['object','Objeto · 2 vueltas'],['wall','Fachada · Frente y diagonales']])
    node('option',name,profile).value=id;
  const instructionsText=node('p','',panel);
  const zoneRow=node('div',undefined,panel);
  const zonePicker=node('select',undefined,zoneRow);zonePicker.setAttribute('aria-label','Zona de la habitación');
  const addZone=button(zoneRow,'+ Zona',()=>{
    if(zone>=room.archiveLimit)return;
    zone=Math.max(zone,lastZone())+1;current=12;automaticOrigin=origin=null;received=manual=false;enabled=true;draw(true);
  });
  const status=node('p','',panel);
  const actions=node('div',undefined,panel);
  const sensor=button(actions,'Usar orientación del móvil',activate);
  sensor.name='room-orientation';
  const start=button(actions,'Aplicar guía',async()=>{
    if(!manual&&!tracking&&!attempted&&window.DeviceOrientationEvent)await activate();
    if(!panel.open)return;
    enabled=true;optedOut=false;
    if((session.route.profile||'room')!==profile.value){
      start.disabled=true;
      try{await session.update((p,r)=>{r.profile=profile.value;});}
      catch(e){status.textContent=e.message;return;}
      finally{start.disabled=false;}
    }
    if(!session.total&&!live)resolution.value='4096';
    close();
  });
  start.name='room-apply';start.className='primary';
  const hint=node('small','',panel);
  node('small','Inicia el sensor frente a la referencia 1 de cada zona o toca un sector. Blanco indica la dirección actual y el contorno amarillo sugiere la siguiente.',panel);
  const blocks=[],groups=[];
  for(let row=0;row<3;row++){
    const title=node('b',names[row],panel);
    const grid=node('div',undefined,panel);grid.className='room-sectors';
    groups.push({title,grid});
    for(let k=0;k<12;k++){
      const i=row*12+k;
      const cell=button(grid,String(k+1),()=>{off();manual=true;enabled=true;current=i;draw(true);});
      blocks.push(cell);
    }
  }
  node('small','Gris · Sin foto. Ámbar · Visitado. Azul · Vistas distintas. Verde · Vistas distintas y profundidad en una referencia. Comprueba los huecos en Modelo 3D → 360°.',panel);
  const footer=node('div',undefined,panel);footer.className='room-actions';
  button(footer,'Sin guía',()=>{optedOut=true;enabled=false;off();close();});
  button(footer,'Volver',close);
  footer.append(start);
  let zone=1,enabled=false,current=12,origin=null,tracking=false,live=false,routeId,rev,last,received=false;
  let manual=false,attempted=false,timeout,depth=new Set(),evidence,goalKey,anchorAim,candidate,since;
  let authorizing=false,optedOut=false,automaticSensor=false,customResolution=false,sequence=0,automaticOrigin;
  resolution.addEventListener('change',()=>{customResolution=true;});
  const lastZone=()=>session.route.log?.reduce((n,r)=>Math.max(n,r.aim?.[0]||0),0)||0;
  const onOrientation=e=>{
    if(!tracking||!enabled)return;
    const {yaw,pitch}=room.viewDirection(e)||{};
    if(!Number.isFinite(pitch)||yaw==null&&origin==null)return;
    if(!received)clearTimeout(timeout);
    received=true;origin??=yaw;
    session.sphere?.orient(e,origin);
    const tilt=profile.value==='object'?(pitch< -21?30:0):pitch;
    const next=yaw==null?(tilt>0?0:24)+current%12:room.sectorOf({pitch:tilt,yaw},origin);
    // Suppress jitter on a boundary without delaying the first orientation.
    const now=performance.now();
    if(candidate==null)current=next;
    if(next!==candidate){candidate=next;since=now;}
    if(now-since>=110)current=next;
    draw();
  };
  function off(){
    ++sequence;
    clearTimeout(timeout);
    window.removeEventListener('deviceorientation',onOrientation);
    authorizing=tracking=received=false;origin=null;candidate=null;session.sphere?.lost();
  }
  async function activate(automatic=false){
    off();optedOut=false;enabled=true;manual=false;attempted=true;
    automaticSensor=automatic===true;authorizing=true;draw(true);
    const motion=window.DeviceOrientationEvent,id=session.route.id,token=sequence;
    try{
      if(!motion||motion.requestPermission&&await motion.requestPermission()!=='granted')throw Error();
      if(token!==sequence||session.signal.aborted||id!==session.route.id||(!panel.open&&!automaticSensor))return;
      if(automaticSensor)origin=automaticOrigin;
      authorizing=false;tracking=true;
      window.addEventListener('deviceorientation',onOrientation);
      timeout=setTimeout(()=>{if(!received){off();draw(true);}},2500);
    }catch{if(token!==sequence)return;off();}
    draw(true);
  }
  function open(){
    if(details.open)details.close();
    session.roomPaused=true;panel.showModal();draw(true);
  }
  function close(){
    session.roomPaused=false;panel.close();profile.value=session.route.profile||'room';draw(true);refresh();
  }
  panel.oncancel=e=>{e.preventDefault();close();};
  panel.onkeydown=e=>e.stopPropagation();
  session.signal.addEventListener('abort',()=>{off();panel.close();panel.remove();},{once:true});
  function draw(force=false){
    if(!session.route||session.signal.aborted)return;
    if(routeId!==session.route.id){
      off();automaticOrigin=null;manual=attempted=automaticSensor=optedOut=false;routeId=session.route.id;
      const previous=session.route.log?.findLast(r=>r.aim)?.aim;
      profile.value=session.route.profile||'room';
      enabled=!!previous;zone=previous?.[0]||1;current=previous?.[1]??12;
      goalKey=evidence=null;
    }
    if(goalKey!==session.goal?.anchor){
      anchorAim=null;
      goalKey=session.goal?.anchor;
      if(goalKey){
        const aim=anchorAim=session.route.log?.find(r=>r.id===goalKey)?.aim;
        if(aim&&aim[0]!==zone){off();manual=attempted=false;automaticOrigin=null;zone=aim[0];current=aim[1];}
        enabled=true;
      }
    }
    session.sphere?.sync({zone,profile:profile.value,manual,enabled,tracking,received,attempted,authorizing,live,depth});
    badge.hidden=!enabled||(!live&&!session.total);
    if(!enabled){session.roomHint='';session.goalHint='';session.priority=false;}
    if(!enabled&&!panel.open)return;
    const key=[zone,current,received,tracking,enabled,manual,profile.value].join(':');
    if(!force&&rev===session.project.revision&&key===last)return;
    if(force||!evidence||evidence.zone!==zone||rev!==session.project.revision){
      evidence={...zoneEvidence(session.route.log||[],zone,session.assets,depth),zone};
    }
    rev=session.project.revision;last=key;
    const {state,counts}=evidence;
    const plan=sectorPlan(state,current,profile.value);
    const ready=received||manual;
    const visited=plan.cells.filter(k=>state[k]>0).length;
    const summary=plan.confirmed+'/'+plan.cells.length+' con 3D';
    caption.textContent=ready?'Z'+zone+' · '+describe(current)+' · '+summary:tracking?'Buscando orientación…':'Toca para elegir dirección';
    session.priority=enabled&&ready&&plan.cells.includes(current)&&state[current]<2;
    session.roomHint=enabled&&ready?plan.advice:'';
    session.goalHint=enabled&&ready&&session.goal?goalCue(session.goal,anchorAim,zone,current,profile.value):'';
    badge.setAttribute('aria-label','Zona '+zone+' · '+(ready?describe(current)+' · '+labels[state[current]]:'Elige una dirección')+'. Ver cobertura.');
    for(let i=0;i<36;i++){
      const type=['empty','once','different','measured'][state[i]]+(i===current&&ready?' here':'')+
        (i===plan.target&&i!==current?' target':'')+(plan.cells.includes(i)?'':' outside');
      dots[i].className=type;
      if(panel.open){
        blocks[i].className=type;
        blocks[i].setAttribute('aria-pressed',String(i===current&&ready));
        blocks[i].setAttribute('aria-label',describe(i)+' · '+counts[i]+' tomas · '+labels[state[i]]+(i===plan.target?', siguiente':''));
      }
    }
    if(panel.open){
      const max=Math.max(lastZone(),zone);
      if(zonePicker.options.length!==max){
        zonePicker.replaceChildren();
        for(let k=1;k<=max;k++)node('option','Zona '+k,zonePicker).value=k;
      }
      zonePicker.value=zone;addZone.disabled=zone>lastZone()||zone>=room.archiveLimit;
      instructionsText.textContent=profiles[profile.value];
      groups.forEach(({title,grid},i)=>{
        title.hidden=grid.hidden=profile.value==='object'&&i===2;
        title.textContent=profile.value==='object'?['Vuelta alta · Apunta hacia abajo','Vuelta a media altura'][i]||'':names[i];
      });
      hint.textContent=visited+' con foto · '+plan.useful+' por triangular · '+summary+'. '+
        (ready?session.goalHint||plan.advice:'Selecciona un sector para empezar.');
      status.textContent=(tracking?received?'Sensor activo':'Esperando orientación. También puedes elegir a mano':manual?'Manual':'Selecciona una dirección o activa el sensor')+
        (ready?' · '+describe(current)+' · '+counts[current]+' fotos':'');
      sensor.textContent=tracking?'Recentrar en dirección 1':'Usar orientación del móvil';
      start.textContent=!manual&&!tracking&&!attempted&&window.DeviceOrientationEvent?'Iniciar con sensor'+(!session.total&&!live?' · 4:3':''):!session.total&&!live?'Aplicar guía · 4:3':'Aplicar guía';
    }
    intro.textContent=enabled?ready?'Guía activa · '+describe(current):'Guía · Elegir dirección':'Guía de captura';
  }
  profile.onchange=()=>{if(profile.value==='object'&&current>=24)current-=12;draw(true);};
  zonePicker.onchange=()=>{
    off();automaticOrigin=null;manual=attempted=false;
    zone=Number(zonePicker.value);enabled=true;draw(true);
  };
  // Only a shutter gesture can request sensor permission. A missing sensor
  // never blocks the camera or asks the visitor to classify every shot.
  session.beginGuide=running=>{
    const spherical=session.sphere?.requested();
    if(!spherical&&(!session.automaticFlow||optedOut))return;
    if(spherical)optedOut=false;
    if(!running&&!session.total&&!customResolution)
      resolution.value=navigator.deviceMemory<=2?'1920':'4096';
    enabled=true;draw(true);
    // A fresh session cannot infer the old north. Re-enable the compass
    // only with a known origin or a new zone. The shutter remains independent.
    if(!manual&&!tracking&&(!attempted||spherical)&&window.DeviceOrientationEvent&&
      (spherical||automaticOrigin!=null||!session.route.log?.some(r=>r.aim?.[0]===zone)))void activate(true);
  };
  session.roomSettings=open;
  session.captureAim=()=>enabled&&(manual||received)?[zone,current]:undefined;
  return (stream,progress)=>{
    if(live&&!stream&&automaticSensor&&!manual){
      // Keep north stable when resuming this zone after inspecting a preview.
      if(received)automaticOrigin=origin;
      off();attempted=false;
    }
    live=stream;
    if(progress)depth=depthReferences(session.shots,session.assets,session.model,session.route.log);
    draw(!!progress);
  };
}
