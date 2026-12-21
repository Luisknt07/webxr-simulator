import room from '../../packages/scene-capture/RoomCapture.cjs';

const heights=['Arriba','Centro','Abajo'];
const names=['Techo y parte alta','Paredes y objetos','Suelo y parte baja'];
const describe=i=>heights[Math.floor(i/12)]+' · '+(i%12+1)+'/12';

// A checklist of directions per walking zone. Device orientation is never a
// translation estimate. Only a photograph committed to storage adds a mark.
export function roomGuide(session,{node,button,stage,details,instructions,resolution,refresh}){
  const panel=node('dialog',undefined,document.body);panel.className='scan-options room-plan';
  const badge=button(stage,'',open);badge.className='room-compass';badge.name='room-coverage';badge.hidden=true;
  const caption=node('b','',badge);
  const miniature=node('div',undefined,badge);
  const dots=Array.from({length:36},()=>node('i','',miniature));
  const intro=button(instructions,'Habitación · 3 alturas',open);intro.name='scan-room';
  const settings=button(details,'Habitación · Guía de cobertura',open);settings.name='room-settings';
  node('h2','Recorrer una habitación',panel);
  node('p','Haz tres pasadas caminando de lado. Enfoca al centro, arriba y abajo con un borde en común. Desde otra posición usa + Zona.',panel);
  const zoneRow=node('div',undefined,panel);
  const zonePicker=node('select',undefined,zoneRow);zonePicker.setAttribute('aria-label','Zona de la habitación');
  const addZone=button(zoneRow,'+ Zona',()=>{
    if(zone>=room.archiveLimit)return;
    zone=lastZone()+1;current=12;automaticOrigin=origin=null;enabled=true;draw(true);
  });
  const status=node('p','',panel);
  const actions=node('div',undefined,panel);
  const sensor=button(actions,'Usar orientación del móvil',activate);
  sensor.name='room-orientation';
  const start=button(actions,'Aplicar guía',async()=>{
    if(!manual&&!tracking&&!attempted&&window.DeviceOrientationEvent)await activate();
    if(!panel.open)return;
    enabled=true;
    if(!session.total&&!live)resolution.value='4096';
    close();
  });
  start.name='room-apply';start.className='primary';
  const hint=node('small','',panel);
  node('small','Apunta al frente para fijar la dirección 1. Sin sensor, toca cada sector a mano. El borde blanco indica adónde apuntas.',panel);
  const blocks=[];
  for(let row=0;row<3;row++){
    node('b',names[row],panel);
    const grid=node('div',undefined,panel);grid.className='room-sectors';
    for(let k=0;k<12;k++){
      const i=row*12+k;
      const cell=button(grid,String(k+1),()=>{off();manual=true;enabled=true;current=i;draw(true);});
      blocks.push(cell);
    }
  }
  node('small','Gris · Sin foto. Ámbar · Una foto. Verde · Varias fotos. El punto indica que una toma participó en un tramo con profundidad estimada. Revisa los huecos en 3D.',panel);
  button(panel,'Sin guía',()=>{optedOut=true;enabled=false;off();close();});
  button(panel,'Volver',close);
  let zone=1,enabled=false,current=12,origin=null,tracking=false,live=false,routeId,rev,last,received=false;
  let manual=false,attempted=false,timeout,depth=new Set();
  let optedOut=false,automaticSensor=false,customResolution=false,sequence=0,automaticOrigin;
  resolution.addEventListener('change',()=>{customResolution=true;});
  const lastZone=()=>session.route.log?.reduce((n,r)=>Math.max(n,r.aim?.[0]||0),0)||0;
  const onOrientation=e=>{
    if(!tracking||!enabled)return;
    const {yaw,pitch}=room.viewDirection(e)||{};
    if(!Number.isFinite(pitch)||yaw==null&&origin==null)return;
    if(!received)clearTimeout(timeout);
    received=true;origin??=yaw;
    current=yaw==null?(pitch>0?0:24)+current%12:room.sectorOf({pitch,yaw},origin);
    draw();
  };
  function off(){
    ++sequence;
    clearTimeout(timeout);
    window.removeEventListener('deviceorientation',onOrientation);
    tracking=received=false;origin=null;
  }
  async function activate(automatic=false){
    off();optedOut=false;enabled=true;manual=false;attempted=true;
    automaticSensor=automatic===true;
    const motion=window.DeviceOrientationEvent,id=session.route.id,token=sequence;
    try{
      if(!motion||motion.requestPermission&&await motion.requestPermission()!=='granted')throw Error();
      if(token!==sequence||session.signal.aborted||id!==session.route.id||(!panel.open&&!automaticSensor))return;
      if(automaticSensor)origin=automaticOrigin;
      tracking=true;
      window.addEventListener('deviceorientation',onOrientation);
      timeout=setTimeout(()=>{if(!received){off();if(automaticSensor)enabled=false;draw(true);}},2500);
    }catch{if(token!==sequence)return;if(automaticSensor)enabled=false;}
    draw(true);
  }
  function open(){
    if(details.open)details.close();
    session.roomPaused=true;panel.showModal();draw(true);
  }
  function close(){
    session.roomPaused=false;panel.close();draw(true);refresh();
  }
  panel.oncancel=e=>{e.preventDefault();close();};
  panel.onkeydown=e=>e.stopPropagation();
  session.signal.addEventListener('abort',()=>{off();panel.close();panel.remove();},{once:true});
  function draw(force=false){
    if(!session.route||session.signal.aborted)return;
    if(routeId!==session.route.id){
      off();automaticOrigin=null;manual=attempted=automaticSensor=optedOut=false;routeId=session.route.id;
      const previous=session.route.log?.findLast(r=>r.aim)?.aim;
      enabled=!!previous;zone=previous?.[0]||1;current=previous?.[1]??12;
    }
    badge.hidden=!enabled||(!live&&!session.total);
    if(!enabled)session.roomHint='';
    if(!enabled&&!panel.open)return;
    const key=[zone,current,received,tracking,enabled].join(':');
    if(!force&&rev===session.project.revision&&key===last)return;
    rev=session.project.revision;last=key;
    const {counts,complete,seen}=room.coverage(session.route.log||[],zone);
    const remaining=[1,0,2].find(row=>counts.slice(12*row,12*row+12).some(n=>n<2));
    const ready=received||manual;
    const supported=new Set();
    for(const r of session.route.log||[])if(r.aim?.[0]===zone&&depth.has(r.id))supported.add(r.aim[1]);
    caption.textContent=ready?'Z'+zone+' · '+describe(current)+' · '+complete+'/36':tracking?'Buscando orientación…':'Toca para elegir dirección';
    const row=Math.floor(current/12)*12;
    const next=Array.from({length:12},(_,i)=>row+(current+i+1)%12).find(i=>counts[i]<2);
    if(enabled)session.roomHint=!ready?'':counts[current]<1?'Mantén el encuadre':counts[current]===1?'Da un paso lateral':
      next!=null?(manual?'Marca ':'Sigue hacia ')+describe(next):
      remaining==null?'Revisa el modelo y cambia de zona':'Sigue con '+names[remaining].toLowerCase();
    badge.setAttribute('aria-label','Zona '+zone+' · '+describe(current)+' · '+counts[current]+' tomas. Ver cobertura.');
    for(let i=0;i<36;i++){
      const type=(counts[i]>=2?'twice':counts[i]?'once':'empty')+(i===current&&ready?' here':'')+(supported.has(i)?' measured':'');
      dots[i].className=type;
      if(panel.open){
        blocks[i].className=type;
        blocks[i].setAttribute('aria-label',describe(i)+' · '+counts[i]+' tomas'+(supported.has(i)?', con profundidad':''));
      }
    }
    if(panel.open){
      const max=Math.max(lastZone(),zone);
      if(zonePicker.options.length!==max){
        zonePicker.replaceChildren();
        for(let k=1;k<=max;k++)node('option','Zona '+k,zonePicker).value=k;
      }
      zonePicker.value=zone;addZone.disabled=zone>lastZone();
      hint.textContent=seen+' de 36 sectores fotografiados · '+complete+' con varias tomas · '+supported.size+' con apoyo 3D. '+
        (remaining==null?'Revisa el modelo antes de pasar a la siguiente zona.':'Repasa '+names[remaining].toLowerCase()+'.');
      status.textContent=(tracking?received?'Sensor activo':'Esperando orientación. También puedes elegir a mano':manual?'Manual':'Selecciona una dirección o activa el sensor')+
        (ready?' · '+describe(current)+' · '+counts[current]+' fotos':'');
      sensor.textContent=tracking?'Recentrar en dirección 1':'Usar orientación del móvil';
      start.textContent=!manual&&!tracking&&!attempted&&window.DeviceOrientationEvent?'Iniciar con sensor'+(!session.total&&!live?' · 4:3':''):!session.total&&!live?'Aplicar guía · 4:3':'Aplicar guía';
    }
    intro.textContent=enabled?ready?'Guía activa · '+describe(current):'Guía · Elegir dirección':'Habitación · 3 alturas';
  }
  zonePicker.onchange=()=>{zone=Number(zonePicker.value);enabled=true;draw(true);};
  // Only a shutter gesture can request sensor permission. A missing sensor
  // never blocks the camera or asks the visitor to classify every shot.
  session.beginGuide=running=>{
    if(!session.automaticFlow||optedOut)return;
    if(!running&&!session.total&&!customResolution)
      resolution.value=navigator.deviceMemory<=2?'1920':'4096';
    if(!manual&&!tracking&&!attempted&&window.DeviceOrientationEvent)void activate(true);
  };
  session.captureAim=()=>enabled&&(manual||received)?[zone,current]:undefined;
  return (stream,covered)=>{
    if(live&&!stream&&automaticSensor&&!manual){
      // Keep north stable when resuming this zone after inspecting a preview.
      if(received)automaticOrigin=origin;
      off();attempted=false;enabled=false;
    }
    live=stream;
    if(covered)depth=new Set([...covered].map(i=>session.shots[i]));
    draw(!!covered);
  };
}
