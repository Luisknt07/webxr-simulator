import room from '../../packages/scene-capture/RoomCapture.cjs';
import {angle,attitude,chooseTarget,field,frame,hold,pendingTargets,planSphere,project,ray,ringOffset,SphereMap} from '../../packages/scene-capture/SphereCapture.mjs';

// One optical centre per station. Reusing a zone meridian is useful for
// guidance only. The reconstruction still has to match actual photographs.
export function sphereGuide(session,{node,button,stage,modes,guide,details,connect,shutter,shootTarget}){
  const requested=()=>modes.value==='sphere';
  const camera=stage.querySelector('video');
  const skin=node('div',undefined,stage);skin.className='sphere-view';skin.hidden=true;
  const surround=node('canvas',undefined,skin),background=surround.getContext('2d');
  const border=node('div',undefined,skin);border.className='sphere-frame';
  const ring=node('div',undefined,skin);ring.className='sphere-reticle';
  const point=node('i',undefined,skin);point.className='sphere-point';
  const arrow=node('i','↑',ring);arrow.className='sphere-arrow';
  const live=node('b','En vivo',skin);live.className='sphere-live';
  const dialog=stage.closest('.st-guided');
  const controls=connect.parentElement,afterConnect=connect.nextSibling;
  const tools=node('div',undefined,skin);tools.className='sphere-tools';tools.hidden=true;
  const take=button(tools,'Tomar foto',()=>{if(!writing&&!session.roomPaused)shootTarget();});
  take.name='sphere-take';take.className='primary';
  const deferred=new Set();
  const keyFor=t=>t.yaw+'/'+t.pitch;
  const skip=button(tools,'Siguiente →',()=>{
    if(writing||!target||session.roomPaused)return;
    // A postponed view stays unfilled, including after reloading the route.
    deferred.add(keyFor(target));
    for(const t of pending)if(angle(target.axis,t.axis)<5)deferred.add(keyFor(t));
    forced=target=steady=null;skip.disabled=take.disabled=true;
    arrow.hidden=true;ring.style.removeProperty('--hold');
    delete summary.dataset.count;
  });
  skip.name='sphere-skip';skip.title='Dejar este objetivo pendiente y apuntar a otro';
  ring.onclick=point.onclick=()=>{if(!tools.hidden&&!take.disabled)take.click();};
  const preview=button(skin,'',open);preview.name='sphere-map';preview.className='sphere-badge';
  const tile=node('canvas',undefined,preview);tile.width=160;tile.height=80;
  const summary=node('b','',preview);
  const reference=node('img',undefined,skin);reference.hidden=true;reference.alt='Alinea esta foto de referencia con la cámara';
  const align=button(skin,'Alinear aquí',()=>{
    if(!anchor||!angles||performance.now()-updated>1500)return;
    offset+=anchor.sphere[1]-angles[0];aligned=true;reference.hidden=align.hidden=true;
    steady=null;angles=[anchor.sphere[1],angles[1],angles[2]];
  });
  align.hidden=true;align.name='sphere-align';
  const panel=node('dialog',undefined,document.body);panel.className='scan-options sphere-panel';
  const title=node('h2','Cobertura fotográfica',panel);
  const map=node('canvas',undefined,panel);
  map.width=512;map.height=256;
  map.setAttribute('aria-label','Vista de la posición actual. Toca una zona para dirigir la mira.');
  const mapContext=map.getContext('2d');
  const stats=node('p','',panel);
  const note=node('small','',panel);
  const instruction=node('p','',panel);
  const next=button(panel,'Ya me desplacé · Otra posición',()=>{
    if(writing||!saved.length||station>=room.archiveLimit)return;
    station++;anchor=null;aligned=true;resetMap();close();
  });next.name='sphere-next';next.className='primary';
  const actions=node('div',undefined,panel);actions.className='sphere-actions';
  const repair=button(actions,'Apuntar al hueco',()=>{
    const gap=atlas?.gap();
    if(gap){forced=gap;steady=null;close();}
  });repair.name='sphere-gap';
  const retry=button(actions,'Repetir última',()=>{
    if(!saved.length)return;
    const p=saved.at(-1).sphere;
    forced={axis:ray(p[1],p[2]),yaw:p[1],pitch:p[2],retry:true};
    steady=null;close();
  });retry.name='sphere-retry';
  const undo=button(actions,'Deshacer última',async()=>{
    const id=saved.at(-1)?.id;
    if(writing||!id||id!==session.shots.at(-1)||!window.confirm('¿Eliminar la última foto guardada de esta posición?'))return;
    undo.disabled=true;
    try{
      await session.remove(session.shots.length-1);
      if(!session.signal.aborted){forced=null;resetMap();prepare();paintPanel();}
    }catch(error){note.textContent=error.message;}
  });undo.name='sphere-undo';
  const calibrate=button(actions,'Alinear de nuevo',()=>{
    if(!anchor)return;
    aligned=false;close();
  });calibrate.name='sphere-recenter';
  const hapticLabel=node('label',undefined,panel);hapticLabel.className='st-survey-check';
  const haptic=node('input',undefined,hapticLabel);haptic.type='checkbox';haptic.checked=true;
  node('span','Vibrar al guardar si el dispositivo lo permite',hapticLabel);
  hapticLabel.hidden=typeof navigator.vibrate!=='function';
  const control=node('div',undefined,panel);control.className='sphere-actions';
  button(control,'Zonas y perfiles',()=>{close();session.roomSettings();});
  const free=button(control,'Barrido libre',()=>{close();fallback();});
  free.name='sphere-free';
  const proceed=button(control,'Continuar',()=>{
    if(forced||deferred.size)target=null;
    forced=null;deferred.clear();close();
  });
  proceed.className='primary';proceed.name='sphere-continue';
  panel.oncancel=e=>{e.preventDefault();close();};
  panel.onkeydown=e=>e.stopPropagation();
  map.onclick=e=>{
    const box=map.getBoundingClientRect(),yaw=360*(e.clientX-box.left)/box.width-180;
    const pitch=90-180*(e.clientY-box.top)/box.height;
    forced={yaw,pitch,axis:ray(yaw,pitch),retry:true};steady=null;close();
  };
  // The optional calibration applies to the width of the live video, not
  // the viewport. Never infer focal length from resolution alone.
  const setting=node('label','Ángulo horizontal de la cámara · Guía 360°',details);
  const horizontal=node('input',undefined,setting);
  horizontal.type='number';horizontal.min=20;horizontal.max=120;
  horizontal.name='sphere-fov';horizontal.placeholder='Automático · grados';
  node('small','Opcional. Si se desconoce la óptica, el encuadre y el porcentaje son estimados.',setting);

  let zone,profile,active=false,state,angles,updated,offset=0,station=1,routeId;
  let anchor,aligned=true,started=0,writing=false,steady,target,forced,motion;
  let atlas,saved=[],rendered=[],targets=[],visited=0,pending=[],layout,planKey='',coverageKey='';
  let feedback=0,rejected=false,positioned=false,weak=new Set(),references=0;
  let restoreCount=0,failed=0,source,sourceZone,zoneRows;
  const canvas=document.createElement('canvas');
  canvas.width=512;canvas.height=256;
  const texture=canvas.getContext('2d');
  function resetMap(){
    atlas=null;saved=[];rendered=[];pending=[];targets=[];target=forced=steady=null;
    feedback=0;rejected=positioned=false;restoreCount=failed=0;layout=null;coverageKey=planKey='';
    texture.clearRect(0,0,canvas.width,canvas.height);
    deferred.clear();tools.hidden=true;motion=null;
    delete summary.dataset.count;point.hidden=arrow.hidden=align.hidden=reference.hidden=true;
    skin.classList.remove('saved');ring.style.removeProperty('--hold');
    summary.textContent='Mapa · 0 %';tile.getContext('2d').clearRect(0,0,160,80);
  }
  function sync(value){
    state=value;profile=value.profile;
    if(routeId!==session.route.id||zone!==value.zone){
      routeId=session.route.id;zone=value.zone;angles=null;offset=0;anchor=null;
      const rows=stationRows();
      station=rows.reduce((n,row)=>Math.max(n,row.sphere[0]),1);
      aligned=!rows.length;resetMap();
    }
    if(value.manual||!value.enabled||profile!=='room'||session.cursor!==null){
      if(active)fallback();
    }
  }
  function stationRows(){
    if(source!==session.route?.log||zone!==sourceZone){
      source=session.route?.log;sourceZone=zone;
      zoneRows=(source||[]).filter(row=>row.aim?.[0]===zone&&room.validSphere(row.sphere));
    }
    return zoneRows||[];
  }
  function orient(event,origin){
    if(!requested())return;
    const rotation=window.screen?.orientation?.angle??window.orientation??0;
    angles=attitude(event,origin+offset,rotation);
    if(angles)updated=performance.now();
  }
  function lost(){
    angles=steady=null;
    if(saved.length||stationRows().length)aligned=false;
  }
  function running(on,busy){
    const visible=on&&requested();
    writing=!!busy;
    if(writing)take.disabled=skip.disabled=true;
    if(visible===active)return;
    active=visible;
    skin.hidden=!active;
    stage.classList.toggle('is-spherical',active);
    dialog.classList.toggle('sphere-active',active);
    if(active)shutter.before(connect);
    else controls.insertBefore(connect,afterConnect);
    stage.classList.remove('sphere-aligning','sphere-wide');
    started=performance.now();steady=null;positioned=false;
    if(active){
      tools.hidden=point.hidden=arrow.hidden=true;
      session.freeNotice=null;
    }else{
      if(panel.open)close();
      layout=null;
      guide.dataset.ready='false';
      camera.style.removeProperty('--sphere-w');camera.style.removeProperty('--sphere-h');
      if(!state?.live)resetMap();
    }
  }
  function fallback(reason){
    modes.value='auto';
    running(false,false);
    modes.dispatchEvent(new Event('change'));
    if(reason){session.message(reason);session.freeNotice={text:reason,until:performance.now()+3800};}
    return null;
  }
  // Retired keyframes have no decoded preview. Reproject their originals
  // serially on resume, releasing each bitmap before reading the next.
  async function restore(rows,destination){
    const buffer=document.createElement('canvas'),ctx=buffer.getContext('2d',{willReadFrequently:true});
    restoreCount=rows.length;
    for(const row of rows){
      let bitmap;
      try{
        const [record]=await session.store.read([row.id]);
        if(destination!==atlas||session.signal.aborted)return;
        bitmap=await createImageBitmap(record.file,{resizeWidth:160,imageOrientation:'from-image'});
        if(destination!==atlas||session.signal.aborted)return;
        const scale=Math.min(1,192/Math.max(bitmap.width,bitmap.height));
        buffer.width=Math.max(1,Math.round(scale*bitmap.width));
        buffer.height=Math.max(1,Math.round(scale*bitmap.height));
        ctx.drawImage(bitmap,0,0,buffer.width,buffer.height);
        destination.add(row.sphere,ctx.getImageData(0,0,buffer.width,buffer.height));
      }catch{
        if(destination!==atlas||session.signal.aborted)return;
        failed++;
      }finally{bitmap?.close();}
      restoreCount--;
      if(!restoreCount||restoreCount%5===0){
        texture.putImageData(new ImageData(atlas.pixels,atlas.width,atlas.height),0,0);
        planKey='';layout=null;delete summary.dataset.count;
        if(panel.open)paintPanel();
      }
    }
  }
  function prepare(){
    const rows=stationRows();
    saved=rows.filter(row=>row.sphere[0]===station);
    const usable=row=>Math.abs(row.sphere[2])<55&&session.assets.get(row.id)?.thumb;
    anchor=saved.find(usable)||rows.find(usable);
    if(!anchor)aligned=true;
    const changed=rendered.length!==saved.length||rendered.some((key,i)=>saved[i]?.id!==key);
    if(!atlas||rendered.some((key,i)=>saved[i]?.id!==key)){
      atlas=new SphereMap();rendered=[];layout=null;restoreCount=failed=0;
    }
    const retired=[];
    for(const row of saved.slice(rendered.length)){
      const thumb=session.assets.get(row.id)?.small;
      if(thumb?.data)atlas.add(row.sphere,thumb);
      else retired.push(row);
      rendered.push(row.id);
    }
    if(retired.length)void restore(retired,atlas);
    if(changed||!positioned){
      texture.putImageData(new ImageData(atlas.pixels,atlas.width,atlas.height),0,0);
      planKey='';positioned=true;layout=null;
    }
    references=rows.filter(row=>state.depth.has(row.id)).length;
    // A depth window is evidence for its reference only. Skip earlier
    // directions during reinforcement only if two stations have evidence.
    const key=[station,saved.length,references,targets.length,session.project.revision].join(':');
    if(key!==coverageKey||!planKey){
      coverageKey=key;
      weak.clear();
      if(station>1){
        const known=rows.filter(row=>row.sphere[0]<station&&state.depth.has(row.id)).map(row=>frame(row.sphere));
        for(const t of targets){
          const seen=new Set(known.filter(cam=>project(cam,t.axis).error<12).map(cam=>cam.station));
          if(seen.size<2)weak.add(t);
        }
      }
    }
  }
  function drawMap(ctx,w,h){
    ctx.fillStyle='#626262';ctx.fillRect(0,0,w,h);ctx.drawImage(canvas,0,0,w,h);
    if(w>200){
      for(const t of pending){
        ctx.beginPath();ctx.arc((t.yaw+180)*w/360,Math.max(4,Math.min(h-4,(90-t.pitch)*h/180)),3.5,0,2*Math.PI);
        ctx.strokeStyle='#e3efff';ctx.lineWidth=1.6;ctx.stroke();
      }
      for(const row of saved){
        if(!state.depth.has(row.id))continue;
        const [,yaw,pitch]=row.sphere;
        ctx.beginPath();ctx.arc((yaw+180)*w/360,Math.max(5,Math.min(h-5,(90-pitch)*h/180)),5,0,2*Math.PI);
        ctx.fillStyle='#6dffce';ctx.fill();ctx.strokeStyle='#103139';ctx.lineWidth=1;ctx.stroke();
      }
    }
    if(!target)return;
    const x=(target.yaw+180)*w/360,y=(90-target.pitch)*h/180;
    const radius=w>200?6:4;
    ctx.fillStyle='#ffb540';ctx.strokeStyle='#14252e';ctx.lineWidth=1.5;
    for(const dx of [-w,0,w]){
      ctx.beginPath();ctx.arc(x+dx,Math.max(radius,Math.min(y,h-radius)),radius,0,Math.PI*2);
      ctx.fill();ctx.stroke();
    }
  }
  function open(){
    if(!active||panel.open||writing)return;
    session.roomPaused=true;steady=null;prepare();paintPanel();panel.showModal();
  }
  function paintPanel(){
    title.textContent='Posición '+station+' · '+atlas.percent+' % de la esfera';
    stats.textContent=saved.length+' fotos aquí · '+references+' referencias con profundidad en la zona';
    note.textContent='Cobertura estimada. Gris indica huecos, blanco los objetivos, naranja el siguiente y verde las referencias con profundidad. Toca el mapa para apuntar.';
    drawMap(mapContext,map.width,map.height);
    if(restoreCount)note.textContent+=' Recuperando '+restoreCount+' fotos…';
    if(failed)note.textContent+=' '+failed+' fotos sin vista previa.';
    instruction.textContent='Para captar profundidad, da un paso lateral y apunta al mismo detalle. Inicia otra posición cuando estés quieto. Intenta ver cada zona desde tres lugares.';
    next.disabled=!saved.length||station>=room.archiveLimit;
    retry.disabled=!saved.length;calibrate.disabled=!anchor;
    proceed.textContent=deferred.size?'Retomar pendientes':forced?'Seguir guía':'Continuar';
    undo.disabled=!saved.length||saved.at(-1).id!==session.shots.at(-1);
    repair.disabled=!saved.length||atlas.percent===100||restoreCount>0;
  }
  function close(){
    if(panel.open)panel.close();
    session.roomPaused=false;steady=null;
  }
  function drawView(video,goal,pose){
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    const ratio=video.videoWidth/video.videoHeight;
    const fw=Math.min(w*.69,h*ratio*.62),fh=fw/ratio;
    if(!layout||layout.w!==w||layout.h!==h||layout.ratio!==ratio){
      const scale=Math.min(1,640/Math.max(w,h));
      surround.width=Math.max(1,Math.round(w*scale));surround.height=Math.max(1,Math.round(h*scale));
      const wide=w>=520&&h<365;
      stage.classList.toggle('sphere-wide',wide);
      layout={w,h,fw,fh,ratio,wide,screen:background.createImageData(surround.width,surround.height)};
      for(const item of [border,camera,reference]){
        item.style.setProperty('--sphere-w',fw+'px');
        item.style.setProperty('--sphere-h',fh+'px');
      }
    }
    // Reproject committed photos once per target. Unobserved rays are
    // transparent over the grey stage, never filled from the live video.
    const pivot=goal?[station,goal.yaw,goal.pitch,0,pose[4],pose[5]]:saved.at(-1)?.sphere||pose;
    const key=pivot.join('/');
    if(layout.projection===key)return;
    layout.projection=key;
    const image=layout.screen;
    atlas.view(image.data,image.width,image.height,frame(pivot),fw*image.width/w,fh*image.height/h);
    background.putImageData(image,0,0);
  }
  function cue(cam,goal,tolerance,now){
    const {w,h}=layout;
    const limit=Math.max(36,Math.min(w*.36,h*.32,h/2-(layout.wide?42:101)));
    motion=ringOffset(cam,goal,limit,tolerance,motion,now);
    const {dx,dy}=motion;
    ring.style.transform='translate(-50%,-50%) translate('+dx.toFixed(1)+'px,'+dy.toFixed(1)+'px)';
    const far=Math.hypot(dx,dy)>(arrow.hidden?49:41);
    arrow.hidden=!far;
    if(far)arrow.style.transform='translate(-50%,-50%) rotate('+(Math.atan2(-dy,-dx)+Math.PI/2)+'rad)';
    return Math.abs(dx)>Math.abs(dy)?dx>0?'Gira a la izquierda':'Gira a la derecha':dy>0?'Apunta más arriba':'Apunta más abajo';
  }
  function sample(video,track,info,now,tap=false){
    if(!active||state?.manual||!state?.enabled||profile!=='room'||session.cursor!==null)return fallback();
    if(session.roomPaused||stage.querySelector('.scan-mini.is-open')){
      tools.hidden=true;steady=null;return {hint:'Guía en pausa',status:'Vuelve a la cámara para continuar.'};
    }
    if(state.authorizing)return {hint:'Esperando permiso de movimiento',status:'Activa la orientación para usar la mira.'};
    const settings=track.getSettings?.()||{};
    if(!window.DeviceOrientationEvent||settings.facingMode==='user'||
       (!angles&&(now-started>3000||state.attempted&&!state.tracking))){
      return fallback('Sin orientación trasera · Barrido libre activo.');
    }
    if(!angles)return {hint:'Mira al frente',status:'Buscando orientación del móvil…'};
    if(now-updated>1600){
      steady=null;tools.hidden=!target;take.disabled=true;skip.disabled=writing;ring.style.removeProperty('--hold');
      return {hint:'Mueve un poco el móvil',status:'Orientación en pausa · Puedes cambiar a Libre desde el mapa.'};
    }
    const manual=horizontal.valueAsNumber;
    const fov=field(video.videoWidth,video.videoHeight,{
      horizontal:horizontal.validity.valid&&manual||settings.fieldOfView,
      focal35:session.reference?.focal35,zoom:settings.zoom
    });
    const pose=[station,...angles,...fov];
    if(!room.validSphere(pose))return fallback('Encuadre demasiado estrecho · Barrido libre activo.');
    const cam=frame(pose);
    prepare();
    stage.classList.toggle('sphere-aligning',!aligned);
    reference.hidden=align.hidden=aligned;
    live.hidden=!aligned;
    if(!aligned){
      drawView(video,null,pose);
      tools.hidden=true;
      const tilt=anchor.sphere[2]-angles[1];
      align.disabled=Math.abs(tilt)>12;
      const src=session.assets.get(anchor?.id)?.thumb;
      if(src&&reference.getAttribute('src')!==src)reference.src=src;
      point.hidden=arrow.hidden=true;
      return {hint:align.disabled?tilt>0?'Sube la mira':'Baja la mira':'Alinea la foto con la cámara',status:'Haz coincidir el detalle de referencia o inicia otra zona en el mapa.'};
    }
    const key=fov.join('/')+'-'+(station>1?references:0);
    if(planKey!==key){
      planKey=key;
      targets=planSphere(...fov);
      pending=pendingTargets(targets,saved.map(s=>s.sphere));
      visited=targets.length-pending.length;
      coverageKey='';prepare();
      if(station>1)pending=pending.filter(t=>weak.has(t));
      if(!pending.length&&station===1&&!restoreCount){
        const gap=atlas.gap();
        if(gap)pending.push(gap);
      }
    }
    const prior=target;
    const available=deferred.size?pending.filter(t=>!deferred.has(keyFor(t))):pending;
    target=forced||chooseTarget(available,target);
    if(prior!==target){rejected=false;motion=null;steady=null;}
    const hit=now<feedback;
    drawView(video,hit?null:target,pose);
    if(!layout)return {hint:'Ajustando la vista',status:''};
    if(prior!==target||!summary.dataset.count||summary.dataset.count!==String(saved.length)){
      summary.dataset.count=String(saved.length);
      drawMap(tile.getContext('2d'),160,80);
      summary.textContent='Mapa · '+atlas.percent+' %';
      preview.setAttribute('aria-label','Abrir mapa de la posición '+station+' · '+atlas.percent+' % de cobertura fotográfica estimada');
    }
    point.hidden=!target&&!hit;
    skin.classList.toggle('saved',hit);
    tools.hidden=!target;
    skip.disabled=writing||hit;
    if(hit)take.disabled=true;
    const status='Posición '+station+' · '+visited+'/'+targets.length+' objetivos · '+references+' con profundidad';
    if(!target&&restoreCount)return {hint:'Recuperando el mapa…',status:restoreCount+' fotos pendientes'};
    if(!target||hit){
      arrow.hidden=true;motion=null;ring.style.removeProperty('transform');
      ring.style.removeProperty('--hold');
      if(hit)return {hint:'✓ Foto guardada',status};
      if(pending.length)return {hint:'Mapa → Retomar pendientes',status:'Quedan '+pending.length+' objetivos por fotografiar.'};
      return {hint:'Toca el mapa para cambiar de posición',status:station===1?'Vuelta completa · Desplázate para captar profundidad.':'Refuerzo terminado · Revisa el mapa o añade otra posición.'};
    }
    const width=Math.min(...fov),tolerance=Math.min(7,width*.17);
    const direction=cue(cam,target,tolerance,now);
    const stable=hold(steady,cam,target,now,tolerance);
    const alignedNow=stable.reason!=='align';
    const canTap=stable.miss<=Math.min(10,width*.24)&&info.manual;
    take.disabled=writing||!canTap;
    const cooldown=rejected&&now-feedback<1500;
    steady=alignedNow&&info.ready&&!cooldown?stable:null;
    ring.style.setProperty('--hold',Math.round(360*(steady?.progress||0))+'deg');
    if(tap&&canTap)return {hint:'Capturando…',status,pose};
    if(!alignedNow)return {hint:direction+' · '+Math.round(stable.miss)+'°',status};
    if(cooldown)return {hint:session.retryReason||'Mueve un poco el encuadre',status};
    if(!info.ready)return {hint:info.warning||'Poco detalle · Pulsa Tomar foto',status};
    return {hint:'Mantén la mira estable',holding:true,status,pose:steady.progress===1?pose:null};
  }
  function committed(ok){
    feedback=performance.now()+(ok?460:0);steady=null;rejected=!ok;
    if(!ok)return;
    if(target)deferred.delete(keyFor(target));
    target=forced=null;motion=null;
    if(haptic.checked&&typeof navigator.vibrate==='function'){
      try{navigator.vibrate(28);}catch{/* Optional on supported phones. */}
    }
  }
  session.signal.addEventListener('abort',()=>{
    panel.close();panel.remove();atlas=layout=null;skin.remove();
  },{once:true});
  return {requested,sync,orient,lost,running,sample,committed};
}
