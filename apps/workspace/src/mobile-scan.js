// Private entry. The public camera has no API client, account or upload URL.
import {pointView} from '../../public-viewer/LivePointCloud.js';
import {ply} from '../../../packages/render-three/workers/PointCloudReader.mjs';
import StudioClient from '../studio/StudioClient.js';
import {openScanner} from '../../public-viewer/Scanner.js';
import depthCard from '../../../packages/scene-capture/DepthComparison.cjs';
import room from '../../../packages/scene-capture/RoomCapture.cjs';
import stations from '../../../packages/scene-capture/CaptureStations.cjs';

const client=new StudioClient();
const notice=document.querySelector('#start p'),open=document.querySelector('#start button');
let controller;
const phases={
  features:'Buscando detalles comunes',matching:'Verificando coincidencias',
  revisiting:'Enlazando pasadas',mapping:'Alineando cámaras',undistort:'Corrigiendo la lente',
  densifying:'Reconstruyendo superficies',neural:'Calculando profundidad en GPU',
  fusing:'Fusionando vistas',recognizing:'Comprobando objetos',fitting:'Preparando el recorrido',
  training:'Refinando el modelo',comparing:'Comparando ajustes',control:'Evaluando la geometría',
  objects:'Comprobando objetos en varias vistas',challenger:'Evaluando la profundidad neuronal',validating:'Validando el resultado'
};

function mount(project,{aside,stop},{node,button}){
  const signal=project.signal;
  const launch=button(aside.querySelector('.scan-row'),'Studio',begin);
  launch.name='studio-link';
  const panel=node('dialog',undefined,document.body);panel.className='scan-options';
  node('h2','Procesar en Studio',panel);
  const title=node('strong','',panel);
  const note=node('small','',panel);
  const trial=node('label',undefined,panel);
  const pi=node('input',undefined,trial);
  pi.type='checkbox';pi.name='studio-pi3x';
  node('span',' Comparar DA3 y Pi3X · Dos pasadas de GPU. Solo investigación no comercial.',trial);
  const recognition=node('label',undefined,panel);
  const objects=node('input',undefined,recognition);
  objects.type='checkbox';objects.name='studio-objects';
  node('span',' Separar objetos en 3D para editar en Studio · Análisis adicional en el PC.',recognition);
  const status=node('p','',panel);status.setAttribute('role','status');
  const compare=depthCard(panel,node);
  const progress=node('progress',undefined,panel);
  const canvas=node('canvas',undefined,panel);
  canvas.setAttribute('aria-label','Nube de puntos de Studio. Arrastra para girar y usa dos dedos para acercar.');
  const caption=node('small','',panel);
  let cloud,sampleId,preview;
  function release(){
    compare(null);preview?.abort();cloud?.dispose();cloud=preview=sampleId=null;
    canvas.hidden=caption.hidden=true;
  }
  async function renderCloud(job,key){
    const snapshot=job.cloudSample;
    if(!snapshot||sampleId===snapshot.stage)return;
    preview?.abort();
    const request=preview=new AbortController();
    sampleId=snapshot.stage;
    try{
      const res=await fetch('/api/studio/photos/'+job.id+'/cloud-sample',{
        signal:request.signal,credentials:'same-origin',cache:'no-store',headers:{'X-Studio-User':client.user.id}
      });
      if(!res.ok||Number(res.headers.get('Content-Length'))>610000)throw Error();
      const bytes=new Uint8Array(await res.arrayBuffer());
      if(bytes.length>610000)throw Error();
      const data=await ply(async(a,b)=>bytes.subarray(a,b),bytes,bytes.length,40000,()=>{});
      if(preview!==request||!valid(key))return;
      canvas.hidden=caption.hidden=false;
      cloud??=pointView(canvas);
      cloud.set({positions:data.position,rgb:data.color,size:data.position.length/3});
      caption.textContent='Studio · '+(snapshot.stage==='anchors'?'Referencias trianguladas':'Muestra de la nube densa')+
        ' · '+data.count.toLocaleString('es-EC')+' puntos. Arrastra para girar.';
    }catch{
      if(preview!==request||!valid(key))return;
      sampleId=null;caption.hidden=false;caption.textContent='Vista temporal no disponible. El modelo se conserva en Studio.';
    }
  }
  const send=button(panel,'Enviar y procesar',upload);
  send.name='studio-send';
  const link=node('a','Abrir el editor',panel);link.href='/editor';
  const cancel=button(panel,'Volver a la cámara',dismiss);
  cancel.name='studio-back';
  let pending=false,timer,version=0,current,selection,settings;
  function dismiss(){
    if(pending)return;
    clearTimeout(timer);release();version++;selection=null;panel.close();
  }
  panel.oncancel=e=>{e.preventDefault();dismiss();};
  panel.onkeydown=e=>e.stopPropagation();
  signal.addEventListener('abort',()=>{
    clearTimeout(timer);release();version++;panel.close();panel.remove();
  },{once:true});
  const valid=key=>version===key&&!signal.aborted&&panel.open;
  function error(e){
    status.textContent=e.message||'Studio no respondió. Las fotos se conservan en el móvil.';
    progress.hidden=true;send.hidden=true;
  }
  async function begin(){
    stop();
    const key=++version;
    recognition.hidden=trial.hidden=true;objects.checked=pi.checked=false;
    release();current=null;send.hidden=link.hidden=progress.hidden=true;
    note.textContent='';title.textContent=project.route.name;
    status.textContent='Consultando la estación de trabajo…';
    panel.showModal();
    try{
      await project.chain;
      if(!valid(key))return;
      const state=await client.request('GET','/photos');
      if(!valid(key))return;
      if(state.job)return describe(state.job,key);
      if(!state.enabled||state.orientationVersion!==1)throw Error('Activa el motor fotográfico y actualiza el servidor de Studio.');
      const route=project.route;
      const rows=route.log||route.shots.map(id=>({id}));
      selection=stations.selectViews([{photos:rows.map(r=>r.id),aims:rows.map(r=>r.aim),spheres:rows.map(r=>r.sphere)}],state.limits.room);
      const {photos,originals,orientations,guided,stations:count}=selection,total=photos.length;
      title.textContent=route.name+' · '+total+(total<originals?' de '+originals:'')+' fotos';
      note.textContent='Solo se enviarán las fotos seleccionadas de esta ruta a '+location.host+
        '. '+guided+' orientadas · '+count+' posiciones de la guía. La copia local se conserva.';
      if(total<state.limits.min)throw Error('Guarda al menos '+state.limits.min+' fotos con solape y desplazamiento lateral.');
      const profile=state.neural?'neural':'standard';
      const output=state.neural?'gaussian':'points';
      settings={total,profile,mode:'photo',output,scan:true,orientations,longRoute:total>state.limits.max,
        sharedLens:rows.every(row=>project.assets.get(row.id)?.input)&&total===rows.length};
      status.textContent=count===1&&guided===total?
        'Solo hay una posición. Antes de enviar, usa Mapa → Otra posición y fotografía los mismos detalles desde otro lugar para obtener profundidad.':
        'Se calcularán las cámaras y la nube de puntos'+(state.neural?' con apoyo de profundidad neuronal.':'.');
      recognition.hidden=!state.objects;
      trial.hidden=!state.neural||!state.pi3x;
      send.hidden=false;
    }catch(e){if(valid(key))error(e);}
  }
  function describe(job,key){
    if(!valid(key))return;
    if(job.state==='failed')release();else void renderCloud(job,key);
    current=job;recognition.hidden=trial.hidden=send.hidden=progress.hidden=true;
    title.textContent='Lote en Studio · '+job.count+' de '+job.total+' fotos';
    note.textContent='Abre Fotogrametría en el editor del PC con esta misma cuenta para revisar el lote.';
    link.hidden=false;
    if(job.state==='upload'){
      status.textContent='Hay un envío pendiente. Termínalo en el dispositivo de origen o cancélalo en Studio.';
    }else if(job.state==='ready'){
      status.textContent='Listo · '+job.stats.aligned+' cámaras · '+job.stats.points.toLocaleString('es-EC')+' puntos.'+
        (job.stats.neuralFailed?' La IA no pudo refinar la nube. Se conserva la geometría verificada.':'');
      const analysis=job.stats.objects;
      if(analysis)status.textContent+=analysis.unavailable?' Falló la separación de objetos. Se conserva el modelo.':' '+analysis.accepted+' selecciones 3D en Studio.';
      compare(job,'/api/studio/photos');
    }else if(job.state==='failed'){
      status.textContent=job.error;
    }else{
      status.textContent=(phases[job.state]||'Procesando en Studio')+(job.stats?.objectProgress?' · '+job.stats.objectProgress.done+' / '+job.stats.objectProgress.total:'')+(job.stats?.depthPass?' · '+job.stats.depthPass:'')+'. Puedes seguir capturando en el móvil.';
      timer=setTimeout(async()=>{
        try{describe(await client.request('GET','/photos/'+job.id),key);}
        catch(e){if(valid(key))error(e);}
      },3000);
    }
  }
  async function upload(){
    if(pending||!selection||current)return;
    const key=version;
    if(!trial.hidden&&pi.checked)settings.profile='pi3x';
    if(!recognition.hidden&&objects.checked)settings.objects=true;
    recognition.hidden=trial.hidden=true;pending=true;send.disabled=cancel.disabled=true;progress.hidden=false;
    progress.max=settings.total;progress.value=0;
    status.textContent='Preparando envío privado…';
    try{
      current=await client.request('POST','/photos',settings);
      const jobId=current.id;
      for(const [i,id] of selection.photos.entries()){
        signal.throwIfAborted();
        const [entry]=await project.store.read([id]);
        if(!entry?.file?.size)throw Error('No se encontró la vista '+(i+1)+' en este navegador.');
        signal.throwIfAborted();
        status.textContent='Enviando foto '+(i+1)+' de '+settings.total+'…';
        current=await client.request('POST','/photos/'+jobId+'/image',entry.file,{binary:true});
        progress.value=current.count;
      }
      describe(current,key);
    }catch(e){
      // A lost final response may already have started a reconstruction.
      if(current?.state==='upload'){
        const endpoint='/photos/'+current.id;
        try{
          const job=await client.request('GET',endpoint);
          if(job.state!=='upload')return describe(job,key);
          await client.request('DELETE',endpoint);
        }catch{/* Studio expires unfinished uploads. */}
      }
      if(valid(key))error(e);
    }finally{
      pending=false;cancel.disabled=send.disabled=false;selection=null;
    }
  }
}

async function start(){
  open.hidden=true;
  const run=controller=new AbortController();
  try{
    const {user}=await client.me();
    if(!user?.permissions?.editor)throw Error('Necesitas una cuenta con permiso de edición para procesar capturas.');
    if(run.signal.aborted)return;
    notice.textContent='Las fotos se guardan en este navegador. Usa Studio en la cámara para procesar la ruta en tu equipo.';
    await openScanner(run.signal,()=>{run.abort();open.hidden=false;},{owner:user.id,mount});
  }catch(e){run.abort();notice.textContent=e.message;open.hidden=false;}
}
open.onclick=start;
window.addEventListener('pagehide',()=>controller?.abort());
window.addEventListener('pageshow',()=>{if(controller?.signal.aborted)open.hidden=false;});
void start();
