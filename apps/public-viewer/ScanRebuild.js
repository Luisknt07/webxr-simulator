import capturePlan from '../../packages/scene-capture/CapturePlan.cjs';
import {depthVersion} from '../../packages/scene-capture/ScanRoutes.mjs';
import {saveScene,sceneCameras,textureChoice} from '../../packages/scene-capture/ScanScene.mjs';
import {PhotoMap,cloudPoints,fusionSources,reconstructedGroup} from '../../packages/scene-capture/PointFusion.mjs';
import {previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import {scanPanorama} from '../../packages/scene-capture/ScanPanorama.mjs';
import {depthWorker} from './ScanProject.js';
import {scanWalk} from './ScanWalk.js';
import {materialEditor} from './ScanMaterials.js';
import {inspectCoverage} from './ScanCoverage.js';
import {bestRun} from '../../packages/scene-capture/SceneWalk.mjs';
import {pointView} from './LivePointCloud.js';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {exportSurface,observedSurface,photoDetail,photoRelief,surfaceViewer} from '../../packages/scene-capture/PhotoSurface.mjs';

// A separate pass over the originals. The quick preview and all the user's
// files stay intact when this dialog is cancelled or tracking is insufficient.
export function rebuild(session,{node,button},selected,automatic=false){
  const dialog=node('dialog',undefined,document.body);
  dialog.className='st-survey st-scan-preview scan-model';
  dialog.setAttribute('aria-label','Reconstruir con originales');
  const header=node('header',undefined,dialog),title=node('div',undefined,header);
  node('strong','Modelo 3D',title);
  node('small',session.route.name+' · '+session.shots.length+' fotos',title);
  button(header,'Cerrar',close);
  const main=node('main',undefined,dialog),bar=node('div',undefined,main);
  const mode=node('select',undefined,bar);
  mode.name='scan-view-mode';mode.setAttribute('aria-label','Representación del modelo');
  for(const [value,label] of [['scene','Entorno 3D'],['points','Puntos'],['mesh','Malla'],['observed','Malla observada'],['fused','Malla fusionada'],['fusedObserved','Fusión observada'],['gaussian','Gaussianas'],['hybrid','Híbrido']])
    node('option',label,mode).value=value;
  const parts=node('select',undefined,bar);
  parts.name='scan-parts';parts.setAttribute('aria-label','Superficie');
  const expandButton=button(header,'Ampliar',()=>expand(!expanded));
  expandButton.name='scan-expand';expandButton.hidden=true;
  button(bar,'−',()=>active()?.zoom(.8));
  button(bar,'+',()=>active()?.zoom(1.25));
  button(bar,'Centrar',()=>active()?.reset());
  const stage=node('section',undefined,main);
  const canvas=node('canvas',undefined,stage);
  const points=node('canvas',undefined,stage);
  const pointViewer=pointView(points),fusion=new PhotoMap();
  const active=()=>walk||(cloud?pointViewer:viewer);
  const loading=node('div',undefined,stage);loading.className='scan-building';
  const thumb=node('img',undefined,loading);thumb.alt='Foto de referencia';
  const label=node('p','',loading),progress=node('progress',undefined,loading);
  const rail=node('div',undefined,main);rail.className='scan-stations';rail.hidden=true;
  const back=button(rail,'‹',()=>move(-1));back.setAttribute('aria-label','Cámara anterior');
  const station=node('select',undefined,rail);station.name='scan-station';
  station.setAttribute('aria-label','Posición de cámara');
  const forward=button(rail,'›',()=>move(1));forward.setAttribute('aria-label','Cámara siguiente');
  const compare=button(rail,'Ver foto',()=>showPhoto(!picture.hidden));
  compare.name='scan-compare';compare.setAttribute('aria-pressed','false');
  const play=button(rail,'Recorrer',()=>{showPhoto(true);walk?.play();});
  play.name='scan-tour';play.className='primary';
  let walk,expanded=false,launch,interacted=false;
  for(const type of ['pointerdown','keydown','wheel'])dialog.addEventListener(type,()=>{interacted=true;},{once:true});
  function expand(value){
    expanded=value;
    dialog.classList.toggle('scan-touring',value);
    expandButton.textContent=value?(automatic?'Opciones':'Reducir'):'Ampliar';
    expandButton.setAttribute('aria-pressed',String(value));
  }
  function pauseTour(){walk?.pause();}
  function leaveTour(preserve=false){
    walk?.dispose();walk=null;viewer?.clearTour(preserve);pointViewer.navigate(null);
    delete canvas.dataset.gaussianLayer;
  }
  function openWalk(map,previous,panorama=false){
    if(!shown)return;
    const {stations}=shown;
    const photoLayer=mode.value==='scene'||mode.value==='hybrid';
    const target=cloud?points:canvas;
    target.setAttribute('aria-label','Entorno 3D. Flechas para girar, W y S para desplazarte y espacio para recorrer.');
    const previewLayer=mode.value==='gaussian'||mode.value==='hybrid';
    toggle.textContent=previewLayer?'Ver malla observada':photoLayer?
      (model.fused?.[component]?'Ver malla fusionada':'Ver solo malla'):cloud?'Ver malla con textura':'Ver relieve fotográfico';
    walk=scanWalk({stage,canvas:target,stations,map,initial:previous?.t??station.selectedIndex,
      overview:previous?.overview??!launch,restore:previous?.state,
      render:pose=>{
        if(cloud)pointViewer.navigate(pose);
        else viewer.navigate(photoLayer?pose:{...pose,mix:0},photoLayer?source:null,preview,stations);
      },
      change:(t,overview,playing)=>{
        const i=Math.round(t);
        if(station.selectedIndex!==i){station.selectedIndex=i;direction();}
        const text=playing?'Pausar':'Recorrer';
        if(play.textContent!==text)play.textContent=text;
        play.disabled=stations.length<2;
        if(!picture.hidden)return;
        const guidance=overview?(panorama?'Vista panorámica suavizada. Gira la escena o toca una parada para entrar.':'Gira el conjunto o toca un punto de la ruta para entrar.'):
          photoLayer?'Arrastra para mirar alrededor. Las fotos completan el fondo donde falta malla.':
          'Arrastra para mirar alrededor. Usa el mapa o la barra para desplazarte.';
        if(hint.textContent!==guidance)hint.textContent=guidance;
      }
    });
  }
  const picture=node('img',undefined,stage);picture.hidden=true;picture.alt='Fotografía de referencia';
  const detailZoom=photoDetail(stage,picture,button,pauseTour);
  let selectedCamera,photoURL,shown;
  function showPhoto(hide){
    walk?.show(hide);
    if(!hide)pauseTour();
    if(photoURL)URL.revokeObjectURL(photoURL);
    photoURL=null;
    picture.hidden=hide;compare.textContent=hide?'Ver foto':'Volver a 3D';
    compare.setAttribute('aria-pressed',String(!hide));
    if(hide)picture.removeAttribute('src');
    else{
      photoURL=URL.createObjectURL(original(selectedCamera.index));picture.src=photoURL;
    }
    detailZoom(!hide,true);
  }
  function move(delta){
    station.selectedIndex=Math.min(station.options.length-1,Math.max(0,station.selectedIndex+delta));
    station.onchange();
  }
  function direction(){
    const i=station.selectedIndex;
    back.disabled=i<=0;forward.disabled=i>=station.options.length-1;
    selectedCamera=shown.stations[i];
    hint.textContent=selectedCamera.features==null?'Vista '+(selectedCamera.index+1)+' · Arrastra para girar.':'Cámara '+(selectedCamera.index+1)+' · '+selectedCamera.features+' referencias verificadas'+
      (selectedCamera.features<40?' · Comprueba el enfoque de esta foto.':' · Arrastra para girar.');
  }
  station.onchange=()=>{
    direction();
    if(!picture.hidden)showPhoto(false);
    if(walk)walk.go(station.selectedIndex,picture.hidden);
    else if(cloud)pointViewer.set(fusion.map,selectedCamera);
    else viewer?.look(selectedCamera);
  };
  function cameras(group){
    const registered=model.registration?.[component];
    const aligned=relief?null:registered||(group.every(m=>m.transform?.offset)?
      {stations:[...group].sort((a,b)=>a.index-b.index)}:null);
    checkCoverage.hidden=!aligned?.stations.some(c=>c.evidence?.length===24);
    around.hidden=!aligned?.stations.length||!group.some(m=>m.triangles?.length);
    rail.hidden=!aligned;main.classList.toggle('has-stations',!!aligned);
    expandButton.hidden=!aligned;
    if(!aligned)expand(false);
    showPhoto(true);
    if(!aligned){shown=null;selectedCamera=null;return;}
    if(shown!==aligned){
      shown=aligned;
      station.replaceChildren();
      for(const {index,features} of aligned.stations)
        node('option','Vista '+(index+1)+(features<40?' · revisar':''),station).value=String(index);
      if(launch)station.selectedIndex=launch.start;
      else station.value=String(group[0].index);
    }
    direction();
    if(!registered)return;
    const n=aligned.stations.length;
    const weak=aligned.stations.filter(s=>s.features<40).map(s=>s.index+1);
    detail.textContent=n+' de '+session.shots.length+' cámaras en este grupo · error mediano de reproyección '+
      aligned.residual.toFixed(2)+' px a '+Math.max(selectedCamera.width,selectedCamera.height)+' px. Escala relativa.'+
      (weak.length?' Revisa las vistas con pocas referencias · '+weak.slice(0,8).join(', ')+'.':'')+
      (model.groups.length>1?' Hay otros grupos sin enlace confirmado.':'');
  }
  const hint=node('small','',main);
  const aside=node('aside',undefined,dialog),stats=node('strong','',aside);
  const detail=node('p','',aside);
  let closeChecks;
  const around=button(header,'360°',()=>{
    pauseTour();
    const destroy=inspectCoverage({node,button,session,model,component,stations:shown.stations,
      initial:walk?.t??station.selectedIndex,source:mode.value==='mesh'||mode.value==='observed',observedGroup,
      close:()=>closeChecks?.(),repair:()=>{close();session.render(true);},
      look:async(t,{yaw,pitch})=>{
        const fused=model.fused?.[component];
        const useFusion=!['mesh','observed'].includes(mode.value)&&fused?.every(m=>m.observed);
        cloud=relief=false;
        if(!observedGroup)mode.value=useFusion?'fused':'mesh';
        selectPart();
        const ready=display();
        walk?.inspect(t,yaw,pitch);
        await ready;
      }});
    closeChecks=()=>{destroy();closeChecks=null;};
  });
  around.name='scan-coverage360';around.hidden=true;
  around.title='Cobertura 360° de la malla';
  around.setAttribute('aria-label',around.title);
  const checkCoverage=button(aside,'Revisar zonas débiles',()=>{
    const ranked=capturePlan.weakViews(shown.stations);
    if(!ranked.length)return;
    const box=node('dialog',undefined,document.body);
    box.className='scan-options capture-plan';
    box.setAttribute('aria-label','Comprobar cobertura');
    const header=node('div',undefined,box);header.className='capture-plan-title';
    node('h2','Zonas por comprobar',header);
    closeChecks=()=>{box.close();box.remove();closeChecks=null;};
    button(header,'Volver',closeChecks);
    box.oncancel=e=>{e.preventDefault();closeChecks();};
    box.onkeydown=e=>e.stopPropagation();
    const pick=node('select',undefined,box);
    pick.name='scan-priority';pick.setAttribute('aria-label','Vistas por cobertura, de menor a mayor');
    for(const c of ranked)node('option','Vista '+session.sourceNumber(c.index)+' · '+c.covered+' de 24 zonas',pick).value=c.index;
    const image=node('canvas',undefined,box);
    image.style.cssText='max-height:43dvh;object-fit:contain';
    image.setAttribute('aria-label','Distribución de referencias verificadas en tres o más cámaras');
    node('small','Verde indica tres o más referencias en la celda. Ámbar indica una o dos y rojo ninguna. Puede faltar textura incluso en una superficie continua.',box);
    const advice=node('p','',box);advice.setAttribute('role','status');
    const cell=node('select',undefined,box);cell.name='scan-sector';
    cell.setAttribute('aria-label','Zona para refinar');
    for(let i=0;i<24;i++)node('option','Fila '+(Math.floor(i/6)+1)+' · Columna '+(1+i%6),cell).value=i;
    const local=button(box,'Refinar esta zona',()=>{
      const selection={group:component,index:Number(pick.value),region:Number(cell.value)};
      closeChecks();void build(false,model,selection);
    });
    local.name='scan-refine-sector';
    const note=node('small','',box);
    const records=node('details',undefined,box);
    const panel=node('summary','Control de geometría',records);
    const report=node('p','',records);
    const number=n=>n==null?'—':(100*n).toLocaleString('es-EC',{maximumFractionDigits:2})+' %';
    const download=button(records,'Guardar comparación JSON',()=>{
      const data={version:model.solver,relativeScale:true,group:component,
        deferred:model.fused?.[component]?.[0]?.deferred,
        cameras:groupForReview().map(m=>({view:session.sourceNumber(m.index),index:m.index,refs:m.refs,
          measured:m.measured,estimated:m.count-m.measured,patch:m.detailPatch})),
        review:model.review?.filter(a=>a.group===component)};
      surface.download(new Blob([JSON.stringify(data)],{type:'application/json'}),'geometria-'+(component+1)+'.json','application/json');
    });
    download.name='scan-geometry-report';
    const groupForReview=()=>model.groups[component];
    const recent=model.review?.find(a=>a.group===component&&a.accepted&&a.selected!=null);
    if(recent&&ranked.some(c=>c.index===recent.index))pick.value=recent.index;
    let selectedView;
    const go=button(box,'',async()=>{
      const pos=Number(pick.value);
      try{await session.clearGoal();}catch(e){advice.textContent=e.message;return;}
      session.cursor=Math.max(1,pos);
      close();
      session.render(true);
    });
    go.name='scan-priority-insert';go.className='primary';go.hidden=session.locked;
    function draw(){
      const index=Number(pick.value),camera=shown.stations.find(s=>s.index===index);
      const data=session.assets.get(session.shots[index]).small;
      const {width:w,height:h}=data;
      image.width=w;image.height=h;
      const ctx=image.getContext('2d');ctx.putImageData(data,0,0);
      const cells=camera.evidence,dark=cells.filter(n=>!n).length;
      for(const [i,count] of cells.entries()){
        const x=(i%6)*w/6,y=Math.floor(i/6)*h/4;
        ctx.fillStyle=!count?'#e3504880':count<3?'#e7a43077':'#36cf9d33';
        ctx.fillRect(x,y,w/6,h/4);
        ctx.strokeStyle='#f6ffff99';ctx.strokeRect(x,y,w/6,h/4);
        ctx.fillStyle='#081622dc';ctx.fillRect(x+1,y+1,26,15);
        ctx.fillStyle='white';ctx.font='bold 11px sans-serif';ctx.fillText(String(count),x+3,y+12);
      }
      const empty=cells.indexOf(Math.min(...cells));
      if(selectedView!==index){cell.value=recent?.index===index?recent.selected:empty;selectedView=index;}
      const region=Number(cell.value);
      ctx.strokeStyle='#fff';ctx.lineWidth=3;
      ctx.strokeRect(region%6*w/6+2,Math.floor(region/6)*h/4+2,w/6-4,h/4-4);
      const mesh=groupForReview().find(m=>m.index===index);
      const file=session.assets.get(session.shots[index]);
      const larger=mesh&&file.width*file.height>mesh.width*mesh.height;
      local.hidden=session.locked||selected!=null||!model.registration;
      local.disabled=!larger||!!mesh?.detailPatch||!!mesh?.refined;
      note.textContent=!mesh?'Usa otra referencia con malla o añade tomas.':
        mesh.detailPatch?'Detalle guardado en la zona '+(mesh.detailPatch.region+1)+'. Puedes deshacer el último refinado.':
        mesh.refined?'Esta vista ya se refinó.':!larger?'El original ya se usó a resolución completa. Añade otra perspectiva.':
        'Toca una celda para añadir detalle de las fotos originales. Se mantienen los límites del sector.';
      const result=model.review?.filter(a=>a.group===component&&a.index===index).at(-1);
      const stats=(result?.applied||result)?.zones[region];
      const deferred=model.fused?.[component]?.[0]?.deferred;
      const conflict=deferred?.find(row=>row.index===index);
      records.hidden=!model.review?.length&&!deferred?.length;
      panel.textContent='Control de geometría · Zona '+(region+1);
      report.textContent=!stats?'Sin comparación para esta vista.':
        (result.retained?.includes(region)?'Se conservó la zona anterior. ':result.accepted?'Refinado aceptado. ':'Se conservó la referencia. ')+
        (result.selected!=null&&region!==result.selected?'Esta zona quedó fuera del cambio. ':'')+
        (result.selected!=null?'Propuesta para la vista. ':'')+stats.common+' rayos comunes · '+stats.newRays+' muestras nuevas. Diferencia relativa de profundidad frente al cálculo anterior. Mediana '+
        number(stats.median)+' · P90 '+number(stats.p90)+' · Máxima '+number(stats.max)+' · Media del peor 10 % '+number(stats.worstTen)+'.';

      if(conflict){
        note.textContent='Profundidad en conflicto. Se conserva la foto y se excluye esta superficie de la fusión. Añade otra perspectiva.';
        report.textContent=conflict.blocked+' de '+conflict.samples+' muestras contradicen tres o más vistas en '+conflict.zones+' zonas. '+report.textContent;
      }
      const count=cells[region];
      advice.textContent=(count===1?'1 referencia':count+' referencias')+' en la selección. '+
        (count<3?'Incluye un borde común desde otra posición.':dark?dark+' zonas sin referencias.':'Comprueba la malla antes de repetir.');
      go.textContent='Añadir toma después de la vista '+session.sourceNumber(Math.max(0,index-1));
    }
    image.onclick=e=>{
      const rect=image.getBoundingClientRect(),scale=Math.min(rect.width/image.width,rect.height/image.height);
      const x=(e.clientX-rect.left-rect.width/2)/(image.width*scale)+.5;
      const y=(e.clientY-rect.top-rect.height/2)/(image.height*scale)+.5;
      if(x<0||x>=1||y<0||y>=1)return;
      cell.value=Math.floor(x*6)+6*Math.floor(y*4);draw();
    };
    cell.onchange=pick.onchange=draw;draw();box.showModal();
  });
  checkCoverage.name='scan-check-coverage';checkCoverage.hidden=true;
  const materials=button(aside,'Revisar materiales',()=>{
    if(!model||busy)return;
    pauseTour();
    const destroy=materialEditor({session,model,node,button,
      initial:selectedCamera?.index??reference.index,
      close:()=>closeChecks?.(),
      apply:masks=>{
        closeChecks?.();
        void build(false,undefined,undefined,{before:model,masks});
      },
      restore:async()=>{
        closeChecks?.();materials.disabled=true;materials.hidden=true;
        try{
          await session.restoreMaterials(model,controller.signal);
          if(!controller.signal.aborted)await build(true);
        }catch(error){status.textContent=error.message;materials.hidden=false;}
        finally{materials.disabled=false;}
      }});
    closeChecks=()=>{destroy();closeChecks=null;};
  });
  materials.name='scan-materials';materials.hidden=true;
  aside.insertBefore(materials,checkCoverage);
  const toggle=button(aside,'Ver malla 3D',()=>{
    if(mode.value==='hybrid'||mode.value==='gaussian'){
      relief=false;
      mode.value=model.fused?.[component]?.every(m=>m.observed)?'fusedObserved':'observed';
    }else if(mode.value==='scene'){
      relief=false;
      if(model.fused?.[component])mode.value='fused';
    }
    else if(cloud){cloud=false;relief=false;}
    else relief=!relief;
    selectPart();
    void display();
  });
  toggle.name='scan-geometry';
  const showCloud=button(aside,'Ver nube de puntos',()=>{
    cloud=true;relief=false;selectPart();void display();
  });
  showCloud.name='scan-model-points';
  const textures=textureChoice(node,aside,session);
  const scene=button(aside,'Guardar escena para Studio',async()=>{
    scene.disabled=true;
    try{
      const group=model.groups[component];
      const map=fusion.sync(reconstructedGroup(fusionSources(group,model.fused?.[component])));
      const native=textures.value==='original';
      await saveScene(map,session,native?original:source,sceneCameras(model.registration?.[component]?.stations||group,true),
        controller.signal,text=>status.textContent=text,!!model.refined,native);
    }catch(e){if(!controller.signal.aborted)status.textContent=e.message;}
    finally{scene.disabled=false;}
  });
  scene.name='scan-save-model';scene.className='primary';aside.insertBefore(scene,checkCoverage);
  scene.after(textures.parentElement);
  const refine=button(aside,'Refinar en alta calidad',()=>build(false,model));
  refine.name='scan-hq';refine.hidden=true;
  aside.insertBefore(refine,scene);
  const undo=button(aside,'Deshacer último refinado',async()=>{
    if(busy)return;
    undo.disabled=true;
    try{
      await session.restoreModel(model,controller.signal);
      if(!controller.signal.aborted)await build(true);
    }catch(e){status.textContent=e.message;}
    finally{undo.disabled=false;}
  });
  undo.name='scan-undo-detail';undo.hidden=true;aside.insertBefore(undo,scene);
  const run=button(aside,'Recalcular con originales',()=>build(false));run.name='scan-recalculate';
  const zip=button(aside,'Guardar ruta para Studio',async()=>{
    zip.disabled=true;
    try{
      const file=await session.archive(false,t=>status.textContent=t);
      if(!controller.signal.aborted){
        surface.download(file,'ruta-escaneo.zip','application/zip');
        status.textContent='En Studio, abre Crear recorrido desde fotos o vídeo y selecciona este ZIP.';
      }
    }catch(e){status.textContent=e.message;}
    finally{zip.disabled=false;}
  });
  zip.name='scan-model-zip';
  node('small','El ZIP conserva fotos y marcas para reabrir la ruta en el escáner. Studio entrena con las fotos originales, incluidas las zonas marcadas.',aside);
  const footer=node('footer',undefined,dialog);
  const status=node('span','',footer);status.setAttribute('role','status');
  const save=button(footer,'Descargar GLB',async()=>{
    if(cloud){
      surface.download(previewPly(cloudPoints(fusion.map),fusion.map.size),'nube-'+(component+1)+'.ply','application/octet-stream');
      return;
    }
    save.disabled=true;
    try{
      status.textContent='Preparando texturas…';
      const index=component;
      const native=textures.value==='original';
      const fused=(mode.value==='fused'||mode.value==='scene')&&model.fused?.[index];
      const subset=fused||observedGroup;
      const file=await exportSurface(subset||model.groups[index],native?original:source,controller.signal,native);
      surface.download(file,(fused?'fusion-':subset?'observado-':'modelo-')+(index+1)+'.glb',file.type);
      status.textContent='Modelo en escala relativa. Comprueba la descarga.';
    }catch(e){status.textContent=e.message;}
    finally{save.disabled=false;}
  });
  save.name='scan-glb';save.className='primary';
  const exit=button(footer,'Volver',close);
  const original=i=>session.assets.get(session.shots[i]).file;
  const preview=i=>session.assets.get(session.shots[i]).small;
  const source=i=>{
    const shot=session.assets.get(session.shots[i]);
    return shot.enhanced?.file||shot.file;
  };
  const controller=new AbortController();
  let model,viewer,busy=false,component=0,cloud=false,relief=false,choices,reference;
  function close(){
    if(controller.signal.aborted)return;
    ++displayId;closeChecks?.();session.signal.removeEventListener('abort',close);
    leaveTour();showPhoto(true);controller.abort();viewer?.dispose();pointViewer.dispose();
    dialog.close();dialog.remove();session.render();
  }
  let partial,initial;
  function previewWhileSolving(){
    if(partial||initial||selected!=null)return;
    const pointsSoFar=session.previewPoints?.();
    if(!pointsSoFar?.size)return;
    // A live segment may use a different coordinate frame. Replace it
    // completely once the first jointly registered surface is available.
    initial=true;
    pointViewer.set(pointsSoFar);
    thumb.hidden=true;points.hidden=false;loading.classList.add('has-geometry');
  }
  function showProgress({index,attempted,accepted,total,stage,partial:preview,aligned}){
    const stages={refine:'Verificando detalle en tres fotos',tracking:'Siguiendo detalles',revisit:'Buscando zonas repetidas',adjust:'Ajustando cámaras',fusion:'Uniendo superficies',consensus:'Verificando geometría entre cámaras',guided:'Contrastando la profundidad de IA con la malla',surface:'Fusionando superficies',depth:'Calculando profundidad'};
    progress.max=total;
    if(stage==='revisit'||stage==='adjust'||stage==='guided')progress.removeAttribute('value');
    else progress.value=attempted+(stage==='depth' ? .55 : 0);
    thumb.src=session.assets.get(session.shots[index]).thumb;
    previewWhileSolving();
    label.textContent=(initial&&!partial&&!preview?'Vista previa · ':'')+(stages[stage]||'Buscando coincidencias')+(stage==='adjust'?'…':' · Vista '+(index+1));
    if(preview){
      partial=preview;
      thumb.hidden=true;points.hidden=false;loading.classList.add('has-geometry');
      pointViewer.set(partial);
    }
    stats.textContent=aligned?aligned+' cámaras en este grupo':stage==='tracking'?index+1+' de '+total+' vistas':
      stage==='revisit'||stage==='adjust'?'Verificando la trayectoria':attempted+' de '+total+' zonas analizadas';
    detail.textContent=stage==='consensus'?'Comprobando superficie '+(attempted+1)+' de '+total+' con las fotos originales.':
      accepted+' superficies recuperadas. Puedes cancelar sin perder fotos.';
  }
  function selectPart(){
    choices=relief?model.groups.flat().sort((a,b)=>a.index-b.index):model.groups.map(g=>g[0]);
    parts.replaceChildren();
    choices.forEach((m,i)=>node('option',relief?'Foto '+(m.index+1)+' · Relieve':(cloud?'Nube ':'Malla ')+(i+1)+' · Vista '+(m.index+1),parts));
    parts.selectedIndex=relief?choices.indexOf(reference):component;
  }
  let displayId=0,observedGroup,observedSource;
  async function display(sceneView=false){
    const id=++displayId;
    const previous=walk&&{t:walk.t,overview:walk.overview,group:shown,state:walk.snapshot()};
    leaveTour(true);
    reference=choices[parts.selectedIndex];
    component=model.groups.findIndex(g=>g.includes(reference));
    const group=model.groups[component];
    const fused=model.fused?.[component];
    const eligible=!!model.registration?.[component]?.stations.length&&group.every(m=>m.observed&&m.uv&&m.triangles);
    const layer=eligible&&!sceneView&&!cloud&&!relief&&['gaussian','hybrid'].includes(mode.value)?mode.value:null;
    for(const option of mode.options)if(['gaussian','hybrid'].includes(option.value))
      option.hidden=option.disabled=!eligible;
    const measuredFusion=fused&&(layer||mode.value==='fusedObserved')&&fused.every(m=>m.observed);
    mode.options[5].hidden=mode.options[5].disabled=!fused?.every(m=>m.observed);
    mode.options[3].disabled=!group.every(m=>m.observed&&m.uv&&m.triangles);
    const cached=observedGroup;
    observedGroup=null;
    if((layer||measuredFusion||mode.value==='observed'&&!mode.options[3].disabled)&&!cloud&&!sceneView&&!relief){
      const sourceGroup=measuredFusion?fused:group;
      observedGroup=cached&&observedSource===sourceGroup?cached:sourceGroup.map(observedSurface).filter(Boolean);
      observedSource=sourceGroup;
      if(!observedGroup.length){
        observedGroup=null;cloud=true;
        status.textContent='Faltan triángulos con tres vértices observados. Revisa los puntos.';
      }
    }
    if(!observedGroup)observedSource=null;
    mode.options[4].hidden=mode.options[4].disabled=!fused;
    const merged=fused&&mode.value==='fused'&&!cloud&&!sceneView&&!relief;
    const visible=merged?fused:observedGroup||group;
    const count=visible.reduce((sum,m)=>sum+m.triangles.length/3,0);
    const photos=new Set(group.flatMap(m=>m.refs));
    const area=Math.round(100*visible.reduce((sum,m)=>sum+(m.coverage||0),0)/group.length);
    stats.textContent=count.toLocaleString('es-EC')+' triángulos · '+(model.registration?visible.length+' superficies':photos.size+' fotos');
    detail.textContent='Cobertura media del encuadre '+area+' %. Se interpolan huecos pequeños entre profundidades compatibles. '+
      (model.groups.length>1?'Las partes sin enlace fiable se muestran por separado, en escala relativa.':'Escala relativa, sin calibración física.');
    hint.textContent='Arrastra para girar y usa dos dedos para acercar. Pulsa Centrar para volver al encuadre.';
    toggle.textContent=relief?'Ver malla 3D parcial':'Ver relieve fotográfico';
    save.textContent=relief?'GLB de la malla':'Descargar GLB';
    canvas.hidden=cloud;points.hidden=!cloud;
    textures.parentElement.hidden=scene.hidden=!group[0].rgb||!group[0].transform;
    showCloud.hidden=cloud||!group[0].rgb;
    cameras(group);
    mode.options[0].disabled=!selectedCamera;
    mode.options[1].disabled=!group[0].rgb;
    mode.value=cloud?'points':sceneView&&selectedCamera?'scene':merged?'fused':
      layer||(observedGroup?(measuredFusion?'fusedObserved':'observed'):'mesh');
    parts.hidden=choices.length===1;
    if(shown&&mode.value!=='scene')detail.textContent+=' Malla en el '+area+' % de los encuadres de referencia.';
    if(group.every(m=>Number.isInteger(m.confirmed))){
      const checked=group.reduce((n,m)=>n+m.confirmed,0);
      const measured=group.reduce((n,m)=>n+m.measured-(m.detailPatch?m.count-m.detailPatch.start:0),0);
      const cells=group.reduce((n,m)=>n+m.rows*m.cols,0);
      if(measured&&cells)detail.textContent+=' Profundidad observada en el '+Math.round(100*measured/cells)+
        ' % de la cuadrícula. El '+Math.round(checked*100/measured)+' % de esas muestras coincide con otra superficie.';
    }
    if(observedGroup){
      save.textContent='GLB observado';
      detail.textContent=measuredFusion?'Fusión con tres vértices observados por triángulo. Escala relativa.':'Solo triángulos con tres vértices observados. Cobertura media del '+area+
        ' %. Escala relativa. La nube de puntos también conserva muestras sin triángulo.';
    }
    if(merged||mode.value==='scene'&&fused)save.textContent='GLB fusionado';
    if(merged){
      stats.textContent=count.toLocaleString('es-EC')+' triángulos · Malla fusionada';
      detail.textContent='Se unen superficies compatibles por zonas. Incluye estimaciones. Elige Fusión observada para ocultarlas. Escala relativa.';
    }
    if(!observedGroup&&!cloud&&!relief){
      const guided=group.filter(m=>m.neural).length;
      if(guided)detail.textContent+=' IA local en '+guided+' de '+group.length+' superficies. Malla observada excluye las estimaciones.';
    }
    if(model.refined){
      const n=group.filter(m=>m.refined||m.detailPatch).length;
      const blend=group.reduce((sum,m)=>sum+(m.blended||0),0);
      if(n)detail.textContent+=' Detalle mejorado en '+n+' de '+group.length+' superficies.';
      if(blend)detail.textContent+=' '+blend.toLocaleString('es-EC')+' colores combinados.';
      if(model.review?.length)detail.textContent+=' Comparación en Revisar zonas débiles.';
    }
    const withheld=group.reduce((n,m)=>n+(m.withheld||0),0);
    const protectedArea=withheld||model.registration?.[component]?.stations.some(s=>model.materials?.[s.index]?.blocked.some(Boolean));
    const accepted=fusionSources(group,fused);
    const excluded=fused?.[0]?.deferred;
    const message=excluded?.length?' Profundidad en conflicto en las vistas '+excluded.map(d=>session.sourceNumber(d.index)).join(', ')+'. Se excluyen de la fusión y los puntos. Puedes revisarlas en Malla.':'';
    const map=group[0].rgb?fusion.sync(reconstructedGroup(accepted)):null;
    const last=previous?.group===shown?previous:null;
    if(cloud){
      viewer?.clear();
      pointViewer.set(map,shown?null:selectedCamera||group[0]);
      openWalk(map,last);
      stats.textContent=map.size.toLocaleString('es-EC')+' puntos · '+(selectedCamera?group.length+' superficies':photos.size+' fotos');
      if(!selectedCamera)detail.textContent='Puntos con profundidad estimada en tres vistas. Escala relativa. '+
        (model.groups.length===1?'Una nube enlazada.':model.groups.length+' nubes sin unión fiable. Elige una en la lista.');
      toggle.textContent='Ver malla con textura';
      detail.textContent+=message;
      save.textContent='Descargar PLY';
      return;
    }
    if(relief){
      const percent=Math.round(reference.coverage*100);
      stats.textContent='Vista '+(reference.index+1)+' · Malla en '+percent+' % del encuadre';
      detail.textContent='Profundidad interpolada para la vista. El GLB exporta la malla parcial en escala relativa de la parte '+(component+1)+'.';
      hint.textContent='Arrastra para inclinar la vista. Cambia de foto en la lista superior.';
    }
    try{
      viewer??=surfaceViewer(canvas,depthWorker);
      if(shown)viewer.startWalk();
      const panorama=sceneView&&shown&&(fused||(!protectedArea&&scanPanorama(map,group,shown.stations)));
      let overlay;
      if(layer&&shown){
        const name=layer==='hybrid'?'Híbrido':'Gaussianas';
        stats.textContent=name+' · Preparando zonas';
        detail.textContent='Vista estimada sobre triángulos observados. '+(layer==='hybrid'?
          'El fondo fotográfico cubre huecos solo durante la visita. ':'Donde falta detalle se conserva la textura. ')+
          'El GLB guarda solo la malla observada. Escala relativa.';
        overlay={mode:layer,stations:shown.stations,
          report:data=>{
            if(id!==displayId)return;
            canvas.dataset.gaussianLayer=JSON.stringify(data);
            const value=name+' · '+data.count.toLocaleString('es-EC')+' muestras'+(data.ready?'':' · Cargando zonas');
            if(stats.textContent!==value)stats.textContent=value;
          },
          fallback:reason=>{
            if(id!==displayId)return;
            delete canvas.dataset.gaussianLayer;
            mode.value=measuredFusion?'fusedObserved':'observed';
            stats.textContent=mode.selectedOptions[0].textContent;
            detail.textContent=reason+' Se mantiene la malla observada.';
            if(layer==='hybrid')queueMicrotask(()=>{
              if(id!==displayId)return;
              status.textContent=reason+' Se mantiene la malla observada.';
              void display();
            });
          }};
      }
      const rendering=viewer.show(panorama||(relief?[photoRelief(reference)]:visible),source,selectedCamera,
        shown&&(mode.value==='scene'||layer)?accepted:[],preview,overlay);
      if(sceneView&&selectedCamera&&map){
        stats.textContent=map.size.toLocaleString('es-EC')+' puntos · '+area+' % de malla en los encuadres';
        detail.textContent+=' Pulsa 360° para revisar también los lados y la parte posterior.';
      }
      let bounds=map||{positions:group[0].positions,count:group[0].count};
      if(panorama&&!map){
        const count=panorama.reduce((n,m)=>n+m.count,0);
        const positions=new Float32Array(3*count);let k=0;
        for(const m of panorama){positions.set(m.positions,k);k+=m.positions.length;}
        bounds={positions,count};
      }
      if(panorama){
        detail.textContent+=fused?' El GLB conserva la superficie fusionada. Puntos excluye el relleno.':' Entorno 3D suaviza la profundidad para la visita. Malla y Puntos conservan la reconstrucción.';
      }
      if(!relief)detail.textContent+=message;
      if(protectedArea)detail.textContent+=' Hay zonas sin confirmar. Revísalas en Materiales.';
      if(launch&&shown)expand(true);
      openWalk(bounds,last,!!panorama);
      const run=launch;launch=null;
      await rendering;
      if(run&&run.end>run.start&&walk&&displayId===id&&!controller.signal.aborted&&
          !interacted&&!document.hidden&&!matchMedia('(prefers-reduced-motion: reduce)').matches)walk.play();
    }catch(e){
      if(controller.signal.aborted||id!==displayId)return;
      launch=null;status.textContent=e.message;
      if(group[0].rgb){cloud=true;relief=false;selectPart();await display();}
    }
  }
  canvas.addEventListener('webglcontextlost',e=>{
    if(controller.signal.aborted)return;
    e.preventDefault();
    // Cancel any pending decodes while the old GL handles are still inert.
    viewer?.dispose(true);viewer=null;
    if(!model||busy||cloud||!model.groups[component]?.[0]?.rgb)return;
    status.textContent='Se interrumpió la vista gráfica. Se conservan tus fotos y el modelo.';
    cloud=true;relief=false;selectPart();void display();
  },{signal:controller.signal});
  canvas.addEventListener('webglcontextrestored',()=>{
    status.textContent='Vista gráfica disponible. Elige la capa para continuar.';
  },{signal:controller.signal});
  mode.onchange=()=>{
    cloud=mode.value==='points';relief=false;selectPart();void display(mode.value==='scene');
  };
  parts.onchange=()=>display(mode.value==='scene');
  async function build(cached,base,selection,edit){
    if(busy)return;
    ++displayId;materials.hidden=around.hidden=checkCoverage.hidden=expandButton.hidden=true;leaveTour();expand(false);busy=true;showPhoto(true);rail.hidden=true;main.classList.remove('has-stations');
    observedSource=observedGroup=null;initial=false;partial=null;loading.classList.remove('has-geometry');
    textures.parentElement.hidden=refine.hidden=undo.hidden=true;
    run.disabled=zip.disabled=true;scene.hidden=showCloud.hidden=points.hidden=toggle.hidden=bar.hidden=canvas.hidden=save.hidden=true;
    exit.textContent='Cancelar cálculo';label.textContent='Preparando fotos…';
    loading.hidden=progress.hidden=thumb.hidden=false;
    status.textContent='Procesamiento local. Conserva abierta esta ventana.';
    hint.textContent=base?'Se reutilizan las cámaras alineadas. Puedes cancelar y volver al modelo guardado.':'Se eligen referencias nítidas a lo largo de la ruta y se buscan otras vistas del mismo lugar.';
    try{
      if(cached&&session.model&&selected==null)model=session.model;
      else{
        previewWhileSolving();
        model=await session.reconstruct(controller.signal,showProgress,selected,base,selection,edit);
      }
      if(controller.signal.aborted)return;
      partial=null;component=selection?.group??0;
      if(automatic&&cached&&model.registration){
        for(const [i,part] of model.registration.entries()){
          if(!model.groups[i]?.[0]?.transform||!part.stations?.length)continue;
          const run=bestRun(part.stations);
          if(!launch||run.score>launch.score){launch=run;component=i;}
        }
      }
      reference=model.groups[component][0];
      cloud=!reference.transform&&!!reference.rgb;relief=false;
      selectPart();
      toggle.hidden=bar.hidden=canvas.hidden=save.hidden=false;loading.hidden=true;
      status.textContent=model.warning||(model.solver!==depthVersion?'Modelo anterior. Usa Recalcular con originales para actualizar la geometría.':selected!=null?'Prueba de esta foto. Descarga el resultado para conservarlo.':
        model.accepted+' de '+model.attempted+' zonas con superficie · '+(session.store.temporary?'Temporal':'Guardado local'));
      await display(!cloud);
    }catch(error){
      if(controller.signal.aborted)return;
      points.hidden=true;loading.classList.remove('has-geometry');
      if(base||edit){
        partial=null;model=base||edit.before;loading.hidden=true;toggle.hidden=bar.hidden=save.hidden=false;
        selectPart();await display();status.textContent=error.message;return;
      }
      stats.textContent='Se conservan los originales';
      detail.textContent='Prueba con 5 a 12 fotos nítidas de una misma zona desde distintas posiciones. Evita reflejos y giros en el sitio.';
      status.textContent='';label.textContent=error.message;
      progress.hidden=thumb.hidden=true;
      hint.textContent='Toca una miniatura para reconstruir alrededor de una foto concreta.';
    }finally{
      const available=model?.registration?.length&&selected==null&&loading.hidden&&!session.locked;
      materials.hidden=selected!=null||!model||!loading.hidden;
      refine.hidden=!available||model.groups.every(g=>g.every(m=>m.refined||m.detailPatch));
      undo.hidden=!available||!model?.previous||session.model!==model;
      run.disabled=zip.disabled=busy=false;
      exit.textContent='Volver';
    }
  }
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.oncancel=e=>{e.preventDefault();if(expanded)expand(false);else if(walk&&!walk.overview)walk.outside();else close();};
  session.signal.addEventListener('abort',close,{once:true});
  dialog.showModal();void build(true);
}
