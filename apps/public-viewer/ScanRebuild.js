import {saveScene,sceneCameras} from '../../packages/scene-capture/ScanScene.mjs';
import {PhotoMap,cloudPoints} from '../../packages/scene-capture/PointFusion.mjs';
import {previewPly} from '../../packages/scene-capture/PreviewDepth.mjs';
import {pointView} from './LivePointCloud.js';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {exportSurface,photoRelief,surfaceViewer} from '../../packages/scene-capture/PhotoSurface.mjs';

// A separate pass over the originals. The quick preview and all the user's
// files stay intact when this dialog is cancelled or tracking is insufficient.
export function rebuild(session,{node,button},selected){
  const dialog=node('dialog',undefined,document.body);
  dialog.className='st-survey st-scan-preview scan-model';
  dialog.setAttribute('aria-label','Reconstruir con originales');
  const header=node('header',undefined,dialog),title=node('div',undefined,header);
  node('strong','Modelo 3D',title);
  node('small',session.route.name+' · '+session.shots.length+' fotos',title);
  button(header,'Cerrar',close);
  const main=node('main',undefined,dialog),bar=node('div',undefined,main);
  const parts=node('select',undefined,bar);
  parts.name='scan-parts';parts.setAttribute('aria-label','Superficie');
  button(bar,'−',()=>active()?.zoom(.8));
  button(bar,'+',()=>active()?.zoom(1.25));
  button(bar,'Centrar',()=>active()?.reset());
  const stage=node('section',undefined,main);
  const canvas=node('canvas',undefined,stage);
  const points=node('canvas',undefined,stage);
  const pointViewer=pointView(points),fusion=new PhotoMap();
  const active=()=>cloud?pointViewer:viewer;
  const loading=node('div',undefined,stage);loading.className='scan-building';
  const thumb=node('img',undefined,loading);thumb.alt='Foto de referencia';
  const label=node('p','',loading),progress=node('progress',undefined,loading);
  const hint=node('small','',main);
  const aside=node('aside',undefined,dialog),stats=node('strong','',aside);
  const detail=node('p','',aside);
  const toggle=button(aside,'Ver malla 3D',()=>{
    if(cloud){cloud=false;relief=false;}
    else relief=!relief;
    selectPart();
    void display();
  });
  toggle.name='scan-geometry';
  const showCloud=button(aside,'Ver nube de puntos',()=>{
    cloud=true;relief=false;selectPart();void display();
  });
  showCloud.name='scan-model-points';
  const scene=button(aside,'Guardar escena para Studio',async()=>{
    scene.disabled=true;
    try{
      const group=model.groups[component];
      const map=fusion.sync({parts:group.map(part=>({part,transform:{x:0,y:0,scale:1}}))});
      await saveScene(map,session,source,sceneCameras(group,true),controller.signal,text=>status.textContent=text);
    }catch(e){if(!controller.signal.aborted)status.textContent=e.message;}
    finally{scene.disabled=false;}
  });
  scene.name='scan-save-model';scene.className='primary';aside.insertBefore(scene,toggle);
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
  node('small','Para alinear todas las fotos posibles y entrenar gaussianas 3D, abre el ZIP en Studio. Las fotos siguen en tu dispositivo hasta que elijas procesarlas allí.',aside);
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
      const file=await exportSurface(model.groups[index],source,controller.signal);
      surface.download(file,'modelo-'+(index+1)+'.glb',file.type);
      status.textContent='Modelo en escala relativa. Comprueba la descarga.';
    }catch(e){status.textContent=e.message;}
    finally{save.disabled=false;}
  });
  save.name='scan-glb';save.className='primary';
  const exit=button(footer,'Volver',close);
  const source=i=>session.assets.get(session.shots[i]).file;
  const controller=new AbortController();
  let model,viewer,busy=false,component=0,cloud=false,relief=false,choices,reference;
  function close(){
    if(controller.signal.aborted)return;
    session.signal.removeEventListener('abort',close);
    controller.abort();viewer?.dispose();pointViewer.dispose();
    dialog.close();dialog.remove();session.render();
  }
  function showProgress({index,attempted,accepted,total,stage}){
    progress.max=total;progress.value=attempted+(stage==='depth' ? .55 : 0);
    thumb.src=session.assets.get(session.shots[index]).thumb;
    label.textContent=(stage==='depth'?'Calculando profundidad':'Buscando coincidencias')+' · Vista '+(index+1);
    stats.textContent=attempted+' de '+total+' zonas analizadas';
    detail.textContent=accepted+' superficies recuperadas. Puedes cancelar sin perder fotos.';
  }
  function selectPart(){
    choices=relief?model.groups.flat().sort((a,b)=>a.index-b.index):model.groups.map(g=>g[0]);
    parts.replaceChildren();
    choices.forEach((m,i)=>node('option',relief?'Foto '+(m.index+1)+' · Relieve':(cloud?'Nube ':'Malla ')+(i+1)+' · Vista '+(m.index+1),parts));
    parts.selectedIndex=relief?choices.indexOf(reference):component;
  }
  async function display(){
    reference=choices[parts.selectedIndex];
    component=model.groups.findIndex(g=>g.includes(reference));
    const group=model.groups[component];
    const count=group.reduce((sum,m)=>sum+m.triangles.length/3,0);
    const photos=new Set(group.flatMap(m=>m.refs));
    const area=Math.round(100*group.reduce((sum,m)=>sum+m.coverage,0)/group.length);
    stats.textContent=count.toLocaleString('es-EC')+' triángulos · '+photos.size+' fotos';
    detail.textContent='Cobertura media del encuadre '+area+' %. Se interpolan huecos pequeños entre profundidades compatibles. '+
      (model.groups.length>1?'Las partes sin enlace fiable se muestran por separado, en escala relativa.':'Escala relativa, sin calibración física.');
    hint.textContent='Arrastra para girar y usa dos dedos para acercar. Pulsa Centrar para volver al encuadre.';
    toggle.textContent=relief?'Ver malla 3D parcial':'Ver relieve fotográfico';
    save.textContent=relief?'GLB de la malla':'Descargar GLB';
    canvas.hidden=cloud;points.hidden=!cloud;
    scene.hidden=!group[0].rgb||!group[0].transform;
    showCloud.hidden=cloud||!group[0].rgb;
    if(cloud){
      const map=fusion.sync({parts:group.map(part=>({part,transform:{x:0,y:0,scale:1}}))});
      pointViewer.set(map,group[0]);
      stats.textContent=map.size.toLocaleString('es-EC')+' puntos · '+photos.size+' fotos';
      detail.textContent='Puntos con profundidad estimada en tres vistas. Escala relativa. '+
        (model.groups.length===1?'Una nube enlazada.':model.groups.length+' nubes sin unión fiable. Elige una en la lista.');
      toggle.textContent='Ver malla con textura';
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
      viewer??=surfaceViewer(canvas);
      await viewer.show(relief?[photoRelief(reference)]:group,source);
    }catch(e){status.textContent=e.message;}
  }
  parts.onchange=display;
  async function build(cached){
    if(busy)return;
    busy=true;
    run.disabled=zip.disabled=true;scene.hidden=showCloud.hidden=points.hidden=toggle.hidden=bar.hidden=canvas.hidden=save.hidden=true;
    exit.textContent='Cancelar cálculo';label.textContent='Preparando fotos…';
    loading.hidden=progress.hidden=thumb.hidden=false;
    status.textContent='Procesamiento local. Conserva abierta esta ventana.';
    hint.textContent='Se eligen referencias nítidas a lo largo de la ruta y se buscan otras vistas del mismo lugar.';
    try{
      if(cached&&session.model&&selected==null)model=session.model;
      else model=await session.reconstruct(controller.signal,showProgress,selected);
      if(controller.signal.aborted)return;
      component=0;
      reference=model.groups[0][0];
      cloud=!!reference.rgb;relief=false;
      selectPart();
      toggle.hidden=bar.hidden=canvas.hidden=save.hidden=false;loading.hidden=true;
      status.textContent=model.warning||(selected!=null?'Prueba de esta foto. Descarga el resultado para conservarlo.':
        model.accepted+' de '+model.attempted+' zonas con superficie · '+(session.store.temporary?'Temporal':'Guardado local'));
      await display();
    }catch(error){
      if(controller.signal.aborted)return;
      stats.textContent='Se conservan los originales';
      detail.textContent='Prueba con 5 a 12 fotos nítidas de una misma zona desde distintas posiciones. Evita reflejos y giros en el sitio.';
      status.textContent='';label.textContent=error.message;
      progress.hidden=thumb.hidden=true;
      hint.textContent='Toca una miniatura para reconstruir alrededor de una foto concreta.';
    }finally{
      run.disabled=zip.disabled=busy=false;
      exit.textContent='Volver';
    }
  }
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.oncancel=e=>{e.preventDefault();close();};
  session.signal.addEventListener('abort',close,{once:true});
  dialog.showModal();void build(true);
}
