'use strict';
const room=require('../../../scene-capture/RoomCapture.cjs');
const {selectViews}=require('../../../scene-capture/CaptureStations.cjs');
const endpoint='/studio/photos';
const phase={
  upload:'Recibiendo fotografías',features:'Buscando detalles comunes',matching:'Comparando fotografías',
  revisiting:'Buscando coincidencias entre pasadas y alturas',mapping:'Calculando cámaras y geometría',undistort:'Corrigiendo la distorsión del objetivo',
  control:'Comparando 1 de 2 · Entrenamiento con puntos triangulados',
  challenger:'Comparando 2 de 2 · Entrenamiento con apoyo de IA',comparing:'Evaluando las mismas vistas reservadas',
  objects:'Verificando objetos en varias cámaras',
  recognizing:'Segmentando objetos y verificando coincidencias entre cámaras',
  neural:'Estimando profundidad con cámaras calibradas',fusing:'Combinando superficies y color',
  validating:'Comparando vistas reservadas en cuatro etapas',
  densifying:'Calculando profundidad entre tres vistas',archiving:'Guardando cámaras y evidencia',training:'Entrenando las gaussianas en la GPU',fitting:'Ajustando la ruta a la captura',
  insufficient:'Comprobando la cobertura',ready:'Recorrido listo',failed:'No se completó el recorrido'
};
const mb=n=>(n/1048576).toFixed(1)+' MiB';
const order=new Intl.Collator('es',{numeric:true});

module.exports=function photoBuilder({editor,container,box,assertCurrent,node,button,select,install}){
  const client=editor.projectClient,identity=client.scopeIdentity();
  const details=node('details',undefined,box);details.className='ed-photo-builder';
  node('summary','Crear recorrido desde fotos o vídeo',details);
  const panel=node('div',undefined,details);
  node('p','JPG, PNG, WebP, vídeo o ZIP del escáner · De 5 a 640 vistas de perspectiva en orden de nombre. Para dron y 360°, hasta 160. Studio descarta las fotos enviadas tras el cálculo salvo si activas el archivo de captura. Los resultados temporales caducan tras una hora de inactividad.',panel);
  const mobile=node('a','Escanear con el móvil y procesar en Studio',panel);
  mobile.href='/captura';mobile.target='_blank';mobile.rel='noopener';mobile.hidden=true;
  const input=node('input',undefined,panel);
  Object.assign(input,{type:'file',multiple:true,accept:'.jpg,.jpeg,.png',name:'capture-photos'});
  input.setAttribute('aria-label','Fotografías de la ruta');
  const info=node('p','',panel);
  const capture=require('./CaptureSources.cjs').mount({editor,container,panel,input,node,button,select,assertCurrent:check,selected:chooseFiles,
    onScan(){
      sharedLens.checked=true;
      recommend(files.length);render();
      // The capture dialog closes after the batch has been accepted.
      requestAnimationFrame(()=>{
        if(!closed&&details.open&&!capture.video())profile.scrollIntoView({block:'center'});
      });
    }});
  const autoLabel=node('label',undefined,panel);autoLabel.className='ed-photo-keep';
  const automatic=node('input',undefined,autoLabel);
  Object.assign(automatic,{type:'checkbox',name:'capture-automatic',checked:true});
  node('span','Automático · Omitir fotos repetidas y elegir el ajuste según las vistas y la GPU',autoLabel);
  const scanLabel=node('label',undefined,panel);scanLabel.className='ed-photo-keep';
  const scan=node('input',undefined,scanLabel);scan.type='checkbox';scan.name='capture-scan';
  node('span','Escáner 3D · Profundidad multivista y medición',scanLabel);
  const scanInfo=node('small','Usa fotos o vídeo de perspectiva normal. El escáner busca detalles comunes en tres cámaras y descarta puntos aislados. Para validar metros activa también el control dimensional. La medición usa la nube triangulada, incluso con IA multivista.',panel);
  scan.onchange=render;
  const objectLabel=node('label',undefined,panel);objectLabel.className='ed-photo-keep';
  const objects=node('input',undefined,objectLabel);objects.type='checkbox';objects.name='capture-objects';
  const objectTip=node('span','',objectLabel);
  let objectsAvailable=false;
  const lensLabel=node('label',undefined,panel);lensLabel.className='ed-photo-keep';
  const sharedLens=node('input',undefined,lensLabel);
  sharedLens.type='checkbox';sharedLens.name='capture-shared-lens';
  node('span','Lente fija · Solo si todas las tomas tienen el mismo objetivo, zoom y orientación',lensLabel);
  const gpsLabel=node('label',undefined,panel);gpsLabel.className='ed-photo-keep';
  const gps=node('input',undefined,gpsLabel);gps.type='checkbox';gps.name='capture-flight-gps';
  node('span','Cruzar pasadas por GPS de los JPG · Desde 33 fotos. Solo orienta la búsqueda. Las fotos retocadas pueden perder sus etiquetas.',gpsLabel);
  const output=select(panel,'Resultado',[
    {value:'gaussian',label:'Modelo fotográfico 3D + nube de puntos'},
    {value:'points',label:'Nube de puntos y cámaras · Geometría por CPU'}
  ],'gaussian');
  output.name='capture-output';output.onchange=render;
  const profile=select(panel,'Calidad de reconstrucción',[
    {value:'proof',label:'Prueba · 1280 px · 1.000 pasos'},
    {value:'neural',label:'IA multivista · Vista rápida 3D · Experimental'},
    {value:'pi3x',label:'Comparar DA3 y Pi3X · Investigación no comercial'},
    {value:'neuralFit',label:'IA · Comparar y refinar · Desde 10 vistas'},
    {value:'few',label:'Pocas vistas · Ágil · 5 a 24 fotos'},
    {value:'sweep',label:'Barrido validado · Hasta 640 fotos interiores'},
    {value:'sweepDetail',label:'Barrido · Detalle · 3072 px'},
    {value:'fewDetail',label:'Pocas vistas · Detalle · 5 a 24 fotos'},
    {value:'standard',label:'Estándar · 2048 px · 10.000 pasos'},
    {value:'fine',label:'Alta · 4096 px · 30.000 pasos'},
    {value:'native',label:'Original hasta 8K · 30.000 pasos'}
  ],'proof');
  profile.name='capture-quality';
  const labels=Array.from(profile.options,o=>o.textContent);
  const fewMode=()=>['few','fewDetail'].includes(profile.value);
  const sweepMode=()=>['sweep','sweepDetail'].includes(profile.value);
  const fewInfo=node('small','Barrido · Detalle conserva hasta 3072 px y requiere más memoria de GPU. Los demás perfiles validados usan hasta 1600 px. Ágil y Barrido comparan hasta 3000 pasos y Detalle hasta 6000. Con 10 o más vistas alineadas se reservan fotos para elegir la duración del entrenamiento y se ajusta el modelo final con todas. Con menos de 10 se usan todas desde el inicio. Hace falta desplazamiento real entre tomas.',panel);
  fewInfo.hidden=true;
  const neuralInfo=node('small','La GPU del servidor calcula la profundidad en hasta 64 vistas clave a 504 px. La ajusta a los puntos triangulados y genera gaussianas sin entrenar por escena. Puede haber huecos o bordes borrosos. Para detalles finos prueba Barrido · Detalle. La IA solo sirve para visualización.',panel);
  neuralInfo.hidden=true;
  const piInfo=node('small','Dos pasadas de GPU con las mismas cámaras. Se conserva DA3 salvo que Pi3X mejore la profundidad sin perder vistas ni degradar el P90. Puedes descargar ambos modelos. Solo para investigación sin fines comerciales. Sin control dimensional.',panel);
  piInfo.hidden=true;
  const compareInfo=node('small','Dos pruebas de 1.500 pasos a 1600 px. En automático se intenta un ajuste final de 6.000 pasos hasta 3072 px. En manual se usan 1.500 pasos. Usa IA solo si mejora los promedios de color y estructura y gana en la mayoría de las vistas en cada indicador. Requiere al menos 10 vistas alineadas y puede tardar varios minutos.',panel);
  compareInfo.hidden=true;
  const memory=node('p','Conserva hasta 8192 px en el lado largo. El uso de memoria depende de las fotos y la GPU. Si se agota, selecciona Alta o reduce el lote.',panel);
  memory.hidden=true;profile.onchange=()=>{piInfo.hidden=profile.value!=='pi3x';compareInfo.hidden=profile.value!=='neuralFit';neuralInfo.hidden=profile.value!=='neural';memory.hidden=profile.value!=='native';fewInfo.hidden=!fewMode()&&!sweepMode();};
  const survey=require('./CaptureSurvey.cjs')({panel,container,client,check,identity,endpoint,node,button,select,describe});
  const start=button(panel,'Procesar fotografías',()=>handle(upload));
  start.className='ed-photo-start';
  const status=node('p','',panel);status.setAttribute('role','status');
  const progress=node('progress',undefined,panel);
  progress.setAttribute('aria-label','Procesamiento de fotografías');
  const compareDepth=require('../../../scene-capture/DepthComparison.cjs')(panel,node);
  const stats=node('p','',panel);
  const comparison=trainingCard(panel,node,button,client,check);
  const detections=objectReview(panel,node,button,client,check);
  const label=node('label',undefined,panel);label.className='ed-photo-keep';
  const keep=node('input',undefined,label);keep.type='checkbox';keep.checked=true;keep.name='capture-keep';
  const caption=node('span','',label);
  const use=button(panel,'Usar recorrido en este nivel',()=>handle(apply));
  use.className='ed-photo-use';
  const download=node('a','Descargar modelo PLY',panel);
  download.download='recorrido.ply';
  const alternate=node('a','',panel);alternate.hidden=true;
  const points=node('a','Descargar nube de puntos triangulados',panel);
  points.download='puntos.ply';
  const inspect=button(panel,'Ver profundidad y medir en 3D',()=>handle(measure));inspect.className='ed-inspect-scan';
  const discard=button(panel,'Cancelar lote',()=>handle(clear));
  discard.className='ed-photo-cancel';
  const retry=button(panel,'Consultar estado',()=>handle(refresh));
  let selection,orientationVersion;
  let neuralAvailable=false,piAvailable=false,compareAvailable=false,flightAvailable=false,fewAvailable=false,sweepAvailable=false,sweepDetailAvailable=false,detailAvailable=false,scanVersion,closeInspector,surveyVersion,training=true,preparing=false,files=[],job,limits,enabled=false,closed=false,working=false,timer,request,version=0;
  function recommend(count){
    if(!automatic.checked||job||!enabled||!count)return;
    const perspective=capture.mode()!=='sphere',depth=neuralAvailable&&perspective;
    scan.checked=perspective&&scanVersion===1;
    output.value=training||depth?'gaussian':'points';
    if(depth)profile.value=count>=10&&compareAvailable&&training?'neuralFit':'neural';
    else if(training&&perspective&&sweepAvailable)
      profile.value=count<=24&&fewAvailable&&capture.mode()==='photo'?'few':'sweep';
    else profile.value='standard';
    profile.onchange();
  }
  automatic.onchange=()=>{recommend(files.length);render();};
  for(const field of [profile,output,scan])field.addEventListener('change',()=>{automatic.checked=false;});
  function check(){
    assertCurrent();client.assertIdentity(identity);
  }
  function render(){
    start.disabled=working||!enabled||!!job||!files.length;
    input.disabled=working||!!job;profile.disabled=output.disabled=working||!!job||!enabled;
    routeInput.disabled=input.disabled||!!job;
    capture.lock(input.disabled);survey.render(job,working);
    autoLabel.hidden=!!job;automatic.disabled=working||!!job||!enabled;
    objectLabel.hidden=!!job||capture.mode()!=='photo'||!objectsAvailable;
    objects.disabled=objectLabel.hidden||working;
    scanLabel.hidden=!!job||capture.mode()==='sphere';
    scan.disabled=scanLabel.hidden||working;scanInfo.hidden=scanLabel.hidden||!scan.checked;
    lensLabel.hidden=scanInfo.hidden||capture.mode()!=='photo';
    sharedLens.disabled=working||lensLabel.hidden;
    gpsLabel.hidden=!flightAvailable||!!job||capture.mode()!=='aerial'||capture.video()||files.length<=32;
    gps.disabled=working||gpsLabel.hidden;
    inspect.hidden=!job?.scan||job.state!=='ready';inspect.disabled=working;
    const canEstimate=neuralAvailable&&capture.mode()!=='sphere';
    output.options[0].disabled=!training&&!canEstimate;
    if(!job&&output.options[0].disabled)output.value='points';
    const gaussian=output.value==='gaussian';
    const optionIA=profile.querySelector('[value=neural]');
    optionIA.disabled=!canEstimate||!gaussian;
    optionIA.hidden=!neuralAvailable&&!job?.stats?.neural;
    const pi=profile.querySelector('[value=pi3x]');
    pi.hidden=!piAvailable&&job?.profile!=='pi3x';
    pi.disabled=!piAvailable||!canEstimate||!gaussian;
    const optionFit=profile.querySelector('[value=neuralFit]');
    optionFit.hidden=!compareAvailable;
    optionFit.disabled=!compareAvailable||!canEstimate||!gaussian||!capture.video()&&files.length>0&&files.length<10;
    for(const id of ['proof','standard','fine','native'])profile.querySelector('[value='+id+']').disabled=gaussian&&!training;
    const fewOption=profile.querySelector('[value=few]');
    fewOption.disabled=!training||!fewAvailable||output.value!=='gaussian'||capture.mode()!=='photo'||
      !capture.video()&&files.length>24;
    profile.querySelector('[value=fewDetail]').disabled=fewOption.disabled||!detailAvailable;
    profile.querySelector('[value=sweep]').disabled=!training||!sweepAvailable||output.value!=='gaussian'||capture.mode()==='sphere';
    profile.querySelector('[value=sweepDetail]').disabled=!training||!sweepDetailAvailable||output.value!=='gaussian'||capture.mode()==='sphere';
    if(!job&&profile.selectedOptions[0]?.disabled){profile.value=gaussian&&!training?'neural':'standard';profile.onchange();}
    for(const [i,option] of Array.from(profile.options).entries()){
      const text=output.value==='points'?labels[i].replace(/ · [0-9.]+ pasos$/,''):labels[i];
      if(option.textContent!==text)option.textContent=text;
    }
    alternate.hidden=job?.state!=='ready'||!job?.stats?.depthComparison?.models;
    if(!alternate.hidden){
      const other=job.stats.neural.model==='Pi3X'?'DA3':'Pi3X';
      alternate.href=client.base+endpoint+'/'+job.id+'/alternative';
      alternate.download=other.toLowerCase()+'.ply';
      alternate.textContent='Descargar alternativa · '+other+' PLY';
    }else alternate.removeAttribute('href');
    points.hidden=job?.state!=='ready'||job?.output==='points';
    if(!points.hidden)points.href=client.base+endpoint+'/'+job.id+'/points';
    label.hidden=!job?.result?.photos.length;keep.disabled=working;
    use.hidden=download.hidden=job?.state!=='ready';use.disabled=working;
    discard.hidden=!job&&!preparing;discard.disabled=working&&!preparing&&job?.state!=='upload';
    discard.textContent=job?.state==='ready'?'Descartar resultado temporal':job?.state==='failed'?'Volver a empezar':'Cancelar lote';
    progress.hidden=!preparing&&(!job||['failed','ready'].includes(job.state));
    if(job?.state==='upload'){progress.max=job.total;progress.value=job.count;}
    else progress.removeAttribute('value');
    retry.hidden=working||!!timer;
    start.hidden=!!job;
  }
  function describe(value){
    clearTimeout(timer);timer=0;job=value;void comparison.update(job);detections.update(job);
    compareDepth(job,client.base+endpoint);
    if(!job){
      status.textContent=enabled?'El modelo se calcula localmente en el servidor de Studio.':'En el servidor de Studio ejecuta npm run setup:photos y vuelve a consultar el estado.';
      stats.textContent='';download.removeAttribute('href');
    }else{
      const {state,count,total,result,error}=job;
      profile.value=job.profile;profile.onchange();output.value=job.output;
      if(capture.mode()!==job.mode)capture.restore(job.mode);
      status.textContent=error||phase[state]+' · '+count+' / '+total+' fotos';
      if(job.stats){
        const {aligned,points,errorPx}=job.stats;
        stats.textContent=aligned+' de '+total+' alineadas · '+points.toLocaleString('es-EC')+' puntos · Error de reproyección de '+errorPx+' px.'+
          (aligned<total?' Hay fotos sin alinear. Revisa los saltos de la ruta.':'')+
          (errorPx>1.5?' El ajuste tiene poca precisión. Revisa el enfoque y el solapamiento.':'');
      }
      if(job.stats?.scan){
        const {anchors,added,isolated,attempts,matchingPx,calibratedPx}=job.stats.scan;
        stats.textContent+=' '+anchors.toLocaleString('es-EC')+' referencias · '+added.toLocaleString('es-EC')+
          ' puntos adicionales · '+isolated.toLocaleString('es-EC')+' aislados descartados.';
        if(calibratedPx)stats.textContent+=' Fotos calibradas de hasta '+calibratedPx+' px de lado mayor.';
        if(attempts>1)stats.textContent+=' Se recuperó la alineación al buscar coincidencias a '+matchingPx+' px.';
        if(!added)stats.textContent+=' No hubo coincidencias adicionales seguras. Revisa el solape y la iluminación.';
      }
      const sphere=job.stats?.spherical;
      if(sphere){
        stats.textContent+=sphere.added?
          ' Detalle 360° · '+sphere.added.toLocaleString('es-EC')+' puntos adicionales en '+sphere.directions+
          ' de 6 direcciones. Cada punto nuevo se contrastó desde tres posiciones.'+
          (sphere.confirmed?' En '+sphere.confirmed.toLocaleString('es-EC')+' coincidió otro grupo de cámaras.':'')+
          ' Comprueba la cobertura al recorrer.':
          ' Nube inicial 360°. Falta coincidencia entre tres posiciones. Añade panoramas con desplazamiento lateral.';
      }
      const guided=job.stats?.guidance;
      if(guided)stats.textContent+=' Guía 360° · '+guided.views+' fotos orientadas en '+guided.stations+
        ' posiciones · '+guided.supported+' de '+guided.candidates+' pares entre posiciones con respaldo geométrico.';
      const perf=job.stats?.performance;
      if(perf)stats.textContent+=' Alineación en '+perf.seconds+' s · '+perf.device+' · '+perf.threads+' hilos.';
      const repeat=job.stats?.revisits;
      if(repeat)stats.textContent+=' Pasadas · '+repeat.supported+' de '+repeat.candidates+' pares distantes con al menos 20 coincidencias geométricas.';
      const flight=job.stats?.flight;
      if(flight){
        stats.textContent+=' GPS en '+flight.located+' de '+total+' fotografías. '+(flight.pairs?
          flight.pairs+' pares propuestos. '+(flight.fallback?'Se amplió la búsqueda por falta de enlaces.':'Los pares se verificaron con coincidencias visuales.'):
          'Se usó la secuencia de archivos por falta de posiciones fiables.');
      }
      const validation=job.stats?.validation;
      if(validation){
        stats.textContent+=' Validación de color · '+validation.reserved+' vistas reservadas · '+validation.psnr+' dB PSNR medio'+(validation.ssim!=null?' · SSIM por bloques '+validation.ssim.toFixed(3):'')+'. La vista '+validation.weakest+' fue la menos fiel. Revisa esa zona.';
      }else if(job.stats?.validationUnavailable){
        stats.textContent+=' No se pudo validar el color. Se usa la duración predeterminada.';
      }
      if(job.stats?.trainingSteps&&(fewMode()||sweepMode()||profile.value==='neuralFit'))stats.textContent+=' Ajuste final · '+job.stats.trainingSteps+' pasos con todas las vistas alineadas.';
      const progress3D=job.stats?.depthProgress;
      if(state==='neural'&&progress3D)status.textContent=phase.neural+' · '+progress3D.done+' / '+progress3D.total+' vistas clave';
      if(job.stats?.depthPass&&!['ready','failed'].includes(state))status.textContent+=' · '+job.stats.depthPass;
      const report=job.stats?.neural;
      if(report){
        stats.textContent+=' IA multivista · '+report.used+' de '+report.selected+' vistas clave · '+report.seconds+' s en la fase de profundidad.';
        if(report.adjustedMedian!=null)stats.textContent+=' Discrepancia mediana de profundidad frente a la triangulación en '+report.observations+' observaciones reservadas, de '+report.rawMedian+' % a '+report.adjustedMedian+' % tras el ajuste. El 90 % queda en '+report.adjustedP90+' % o menos. No certifica medidas físicas.';
        else stats.textContent+=' Referencias insuficientes para comparar la profundidad.';
        if(report.missing.length)stats.textContent+=' Sin apoyo suficiente para la superficie en las fotos '+report.missing.join(', ')+'.';
      }
      if(report?.revisitPairs)stats.textContent+=' Se comprobaron '+report.revisitPairs+' pares de cámaras no consecutivas.';
      const stage=job.stats?.objectProgress,analysis=job.stats?.objects;
      if(state==='objects'&&stage)status.textContent=phase.objects+' · '+stage.done+' / '+stage.total;
      if(analysis?.unavailable)stats.textContent+=' Falló el análisis de objetos. Se conserva el modelo.';
      else if(analysis&&state==='ready'){
        stats.textContent+=' '+analysis.accepted+' selecciones 3D en '+analysis.frames+' vistas. '+
          (analysis.accepted?'Revísalas en Editar nube y recorrido → Objetos del escaneo.':'Faltan puntos compartidos para delimitar objetos.');
        if(analysis.samFailed)stats.textContent+=' SAM 3 no estuvo disponible. Se usó Boxer con OWLv2.';
        else if(analysis.masked)stats.textContent+=' '+analysis.masked+' máscaras de SAM 3.';
        if(analysis.instances)stats.textContent+=' '+analysis.instances+' máscaras de Mask R-CNN.';
      }
      const vision=report?.vision;
      if(vision?.unavailable)stats.textContent+=' El detector no estuvo disponible. Se calculó la profundidad sin máscaras.';
      if(vision?.objects){
        const names=[...new Set(vision.objects.map(o=>o.label))];
        stats.textContent+=' '+vision.objects.length+' objetos propuestos en '+vision.frames+' vistas'+(names.length?' · '+names.join(', '):'')+'.';
        if(vision.flat?.length)stats.textContent+=' Solo en las fotos, sin posición 3D fiable · '+vision.flat.join(', ')+'.';
        if(vision.pins!=null)stats.textContent+=' '+vision.pins+' fichas 3D editables. Comprueba sus etiquetas y posiciones.';
      }
      if(job.stats?.compactFallback)stats.textContent+=' Se usó el ajuste compacto al fallar el de mayor detalle.';
      const paired=job.stats?.comparison;
      if(paired){
        const format=row=>row[0].toFixed(2)+' dB PSNR y '+row[1].toFixed(4)+' SSIM';
        stats.textContent+=' Comparación en '+paired.views+' vistas reservadas. Base · '+format(paired.baseline)+'. Con IA · '+format(paired.candidate)+'. La IA mejoró el color en '+paired.improved[0]+' vistas y la estructura en '+paired.improved[1]+'. Se eligió '+(paired.seeded?'el ajuste con IA.':'el ajuste base.');
        if(paired.worstDelta[0]<0)stats.textContent+=' En la vista con mayor pérdida, la IA redujo el PSNR en '+(-paired.worstDelta[0]).toFixed(2)+' dB.';
      }
      if(job.stats?.comparisonUnavailable)stats.textContent+=' No se pudo comparar con suficientes vistas comunes. Se usa el ajuste base con todas las cámaras alineadas.';
      if(job.stats?.neuralFailed)stats.textContent+=' No se completó la superficie de IA. Se conserva la nube triangulada y la ruta. Revisa el solape entre cámaras y la instalación de CUDA.';
      if(job.stats?.trainingFailed)stats.textContent+=' Falló el entrenamiento en GPU. Se conserva la nube de puntos y sus cámaras. Prueba un perfil menor para obtener gaussianas.';
      const coverage=job.stats?.coverage;
      if(coverage){
        stats.textContent+=' Mínimo de puntos comunes entre tomas consecutivas alineadas · '+coverage.minShared+'.';
        if(coverage.missing.length)stats.textContent+=' Sin alinear (orden del lote) · '+coverage.missing.join(', ')+'.';
        if(coverage.weak.length)stats.textContent+=' Revisa si necesitas vistas intermedias entre '+
          coverage.weak.slice(0,10).map(([a,b,n])=>a+' y '+b+' ('+n+' puntos)').join(', ')+(coverage.weak.length>10?' y otros '+(coverage.weak.length-10)+' tramos':'')+'.';
      }
      if(result){
        download.textContent=job.output==='points'?'Descargar nube de puntos PLY':'Descargar modelo PLY'+(job.stats?.depthComparison?' · '+report.model:'');
        caption.textContent='Guardar '+result.photos.length+' fotos corregidas para mejorar las paradas (+'+mb(result.photos.reduce((sum,p)=>sum+p.size,0))+')';
        stats.textContent+=' '+result.views.length+' vistas · '+result.splats.toLocaleString('es-EC')+(job.output==='points'?' puntos · ':' gaussianas · ')+mb(result.size)+'.';
        download.href=client.base+endpoint+'/'+job.id+'/model';
      }else if(!['upload','failed'].includes(state)){
        timer=setTimeout(()=>handle(refresh),2400);
      }
    }
    render();
  }
  async function handle(fn){
    const token=++version;
    clearTimeout(timer);timer=0;working=true;render();
    try{check();await fn(token);return !closed&&version===token;}
    catch(e){
      if(!closed&&version===token){
        status.textContent=e.message;
        if(fn===upload&&job?.state==='upload')await remove(job).catch(()=>{});
        if(fn===upload)job=null;
        retry.hidden=false;
      }
    }finally{if(!closed&&version===token){working=false;render();}}
  }
  async function refresh(token){
    const state=await client.request('GET',endpoint);
    if(closed||version!==token)return;
    check();orientationVersion=state.orientationVersion;
    mobile.hidden=orientationVersion!==1||!state.enabled;
    objectsAvailable=state.objects===true;
    objectTip.textContent='Separar objetos en 3D · Boxer'+(state.sam3?' y SAM 3':' y OWLv2')+' · Análisis adicional en la GPU del PC';
    neuralAvailable=state.neural===true;piAvailable=state.pi3x===true;compareAvailable=state.neuralFit===true;flightAvailable=!!state.aerialGPS;fewAvailable=!!state.fewViews;sweepAvailable=!!state.sweepValidation;sweepDetailAvailable=!!state.sweepDetail;detailAvailable=!!state.detailValidation;scanVersion=state.scanVersion;surveyVersion=state.surveyVersion;enabled=state.enabled;training=state.training!==false;if(!training&&!neuralAvailable)output.value='points';limits=state.limits;describe(state.job);if(!job){recommend(files.length);render();}
  }
  function remove(item){return client.request('DELETE',endpoint+'/'+item.id,{});}
  async function clear(){
    request?.abort();
    if(!job){preparing=false;status.textContent='Preparación cancelada.';return;}
    if(job.plan&&job.state==='ready'&&!window.confirm('Se borrarán las fotos, el ZIP y las revisiones temporales. ¿Descartar el lote?'))return;
    try{await remove(job);}catch(e){if(e.status!==404)throw e;}
    if(!closed){describe(null);input.value='';chooseFiles([]);}
  }
  async function upload(token){
    const plan=survey.plan(),mode=capture.mode();
    if(plan&&profile.value==='pi3x')throw Error('Elige un perfil convencional para el control dimensional o desactiva la ficha de campo para este ensayo.');
    if(plan&&surveyVersion!==1)throw Error('El servidor aún no admite el control dimensional. Actualiza y reinicia Studio antes de enviar las fotos.');
    const maximum=mode==='photo'&&limits.room?limits.room:limits.max;
    if(!capture.video()&&(files.length<limits.min||files.length>maximum))throw Error('Selecciona de 5 a '+maximum+' fotos.');
    request=new AbortController();preparing=true;render();
    let batch;
    const filterPhotos=automatic.checked&&!plan&&!selection&&mode!=='aerial';
    try{batch=await capture.batch(request.signal,msg=>{if(token===version)status.textContent=msg;},limits.total,maximum,filterPhotos);}
    finally{if(token===version)preparing=false;}
    if(closed||token!==version)return;
    check();
    const total=batch.length;
    if(total<limits.min||total>maximum)throw Error('Selecciona entre '+limits.min+' y '+maximum+' fotos.');
    if(batch.some(f=>!f.size||f.size>limits.photo)||batch.reduce((n,f)=>n+f.size,0)>limits.total)
      throw Error('Usa fotos de hasta 48 MiB y un lote de hasta 1,5 GiB.');
    if(capture.video()||total!==files.length)
      info.textContent=total+' vistas seleccionadas'+(capture.video()?' del vídeo':' de '+files.length+' fotos')+' · '+mb(batch.reduce((n,f)=>n+f.size,0));
    recommend(total);
    const scanning=scan.checked&&mode!=='sphere';
    if(scanning&&scanVersion!==1)throw Error('Actualiza y reinicia el servidor de Studio para usar el escáner 3D.');
    if(profile.value==='few'&&sweepAvailable&&capture.video()&&total>24){profile.value='sweep';profile.onchange();}
    if(profile.value==='neuralFit'&&total<10)throw Error('Selecciona 10 vistas o más para comparar, o usa IA multivista · Vista rápida 3D.');
    if(fewMode()&&total>24)throw Error('Elige hasta 24 vistas o cambia al perfil Estándar.');
    const aerialGPS=gps.checked&&!gpsLabel.hidden;
    const fixed=scanning&&mode==='photo'&&sharedLens.checked;
    const orientations=scanning&&mode==='photo'&&!capture.video()?selection?.orientations:undefined;
    if(orientations&&(orientationVersion!==1||orientations.length!==total))
      throw Error('Actualiza Studio y vuelve a cargar el ZIP para conservar la dirección de cada foto.');
    const created=await client.request('POST',endpoint,{total,orientations,profile:profile.value,mode,output:output.value,plan,scan:scanning,...(objectsAvailable&&mode==='photo'&&objects.checked?{objects:true}:{}),...(automatic.checked&&profile.value==='neuralFit'?{autoDetail:true}:{}),...(total>limits.max?{longRoute:true}:{}),sharedLens:fixed,...(aerialGPS?{aerialGPS}:{})});
    if(closed||token!==version){await remove(created);return;}
    if(scanning&&!created.scan){await remove(created);throw Error('El servidor no admite escaneo. No se enviaron las fotos.');}
    if(aerialGPS&&!created.aerialGPS){await remove(created);throw Error('Actualiza el servidor de Studio para cruzar pasadas. No se enviaron las fotos.');}
    if(fixed&&!created.sharedLens){await remove(created);throw Error('Reinicia el servidor actualizado para calibrar una sola lente. No se enviaron las fotos.');}
    if(plan&&!created.plan){
      await remove(created);
      throw Error('El servidor no registró el control dimensional. No se enviaron las fotos.');
    }
    describe(created);
    for(const file of batch){
      check();
      const response=await fetch(client.base+endpoint+'/'+job.id+'/image',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/octet-stream',...client.identityHeaders()},body:file,signal:request.signal});
      const data=await client.responseResult(response,identity);
      if(closed||token!==version)return;
      check();describe(data);
    }
    input.value='';chooseFiles([]);request=null;
  }
  async function measure(){
    closeInspector=require('./ScanInspector.cjs').open({node,button,select,job,client,check,identity,endpoint});
  }
  async function apply(){
    if(job.plan&&!job.receipt)throw Error('Abre Marcar puntos y selecciona Evaluar y guardar. Una revisión incompleta solo permite uso visual.');
    const response=await fetch(download.href,{credentials:'same-origin',headers:client.identityHeaders()});
    if(!response.ok)return client.responseResult(response,identity);
    const blob=await response.blob();
    if(blob.size!==job.result.size)throw Error('Descarga incompleta. Vuelve a intentarlo.');
    check();
    const name='Recorrido-'+job.id.slice(0,8),batch=[new File([blob],name+'.ply',{type:'application/octet-stream'})];
    const selected=keep.checked?job.result.photos:[];
    for(const item of selected){
      status.textContent='Preparando fotografías · '+batch.length+' / '+selected.length;
      const r=await fetch(client.base+endpoint+'/'+job.id+'/frame-'+item.index,{credentials:'same-origin',headers:client.identityHeaders()});
      if(!r.ok)return client.responseResult(r,identity);
      const picture=await r.blob();check();
      if(picture.size!==item.size)throw Error('Foto incompleta. Inténtalo de nuevo.');
      batch.push(new File([picture],name+'-'+(item.index+1)+'.'+item.ext,{type:picture.type}));
    }
    if(job.plan){
      await require('../../../project-model/shared/survey-evidence.cjs').checkFile(job.receipt,blob);
      check();
      const latest=await client.request('GET',endpoint+'/'+job.id);
      check();
      if(latest.revision!==job.revision){
        describe(latest);
        throw Error('La revisión cambió. Comprueba el resultado antes de incorporarlo.');
      }
    }
    status.textContent='Incorporando el recorrido al proyecto…';
    if(!await install(batch,detections.selected(job.result.views),selected,job.receipt,detections.volumes(job.result.volumes))){describe(job);return;}
    if(!job.plan&&!job.scan)await remove(job).catch(()=>{});
    if(!closed){
      if(!job.plan&&!job.scan)describe(null);
      info.textContent='';
      status.textContent='Modelo incorporado. Revisa las vistas en Editar nube y recorrido, aplica el entorno y guarda el proyecto.'+
        (job?.plan?' Descarga el ZIP y el informe antes de descartar el lote.':job?.scan?' El escaneo sigue disponible para medir.':'');
    }
  }
  let routeFiles=[];
  const routeInput=select(panel,'Ruta del escáner',[],'');
  routeInput.name='capture-route';routeInput.parentElement.hidden=true;
  panel.insertBefore(routeInput.parentElement,info);
  function useRoute(){
    const all=routeInput.value==='all'&&routeFiles.filter(r=>r.id!=null);
    const route=all?all[0]:routeFiles[Number(routeInput.value)];
    if(!route)return;
    if(route.clip){
      selection=undefined;
      capture.restore('video');
      chooseFiles([route.clip],true);
      status.textContent='Vídeo recuperado del ZIP. Selecciona el tramo para extraer los fotogramas en este dispositivo.';
      return;
    }
    capture.restore('photo');
    const max=limits?.room??room.previewLimit;
    selection=selectViews(all||[route],max);
    chooseFiles(selection.photos,true);
    status.textContent=routeInput.value==='all'?
      'Mantén el orden entre rutas. El final de cada una debe solaparse con el inicio de la siguiente. Se conservará el bloque alineado más grande.':
      'ZIP verificado. Las fotos se quedan en este dispositivo hasta pulsar Procesar fotografías.';
    if(selection.originals>max)status.textContent+=' Se seleccionaron '+max+' vistas distribuidas entre las '+selection.originals+' originales. Puedes elegir un tramo completo en Ruta del escáner.';
    if(selection.guided)info.textContent+=' · '+selection.guided+' orientadas · '+selection.stations+' posiciones';
    if(!automatic.checked&&profile.value!=='native')status.textContent+=' Para trabajar con hasta 8192 px por foto elige Original hasta 8K.';
  }
  routeInput.onchange=useRoute;
  input.onchange=()=>{
    const list=Array.from(input.files);
    if(!list.some(f=>/\.zip$/i.test(f.name))){chooseFiles(list);return;}
    return handle(async token=>{
      if(list.length!==1)throw Error('Selecciona un solo ZIP del escáner.');
      input.value='';
      request=new AbortController();
      const routes=await require('../../../scene-capture/ScanArchive.cjs').readRoutes(list[0],request.signal,
        (i,n)=>{if(version===token)status.textContent='Verificando ZIP · '+i+' / '+n;});
      if(closed||token!==version)return;
      check();request=null;
      const max=limits?.room??room.previewLimit;
      const photos=routes.filter(r=>r.photos.length);
      routeFiles=[...photos];
      routeInput.replaceChildren();
      const label=r=>'Ruta '+r.id+(r.name&&r.name!=='Ruta '+Number(r.id)?' · '+r.name:'');
      for(const [i,r] of photos.entries())node('option',label(r)+' · '+r.photos.length+(r.photos.length===1?' foto':' fotos'),routeInput).value=i;
      const count=routes.reduce((n,r)=>n+r.photos.length,0);
      for(const r of routes)if(r.photos.length>max){
        for(let first=0;first<r.photos.length;first+=max-12){
          const end=Math.min(first+max,r.photos.length);
          routeFiles.push({photos:r.photos.slice(first,end)});
          node('option','Ruta '+r.id+' · Fotos '+(first+1)+' a '+end,routeInput).value=routeFiles.length-1;
          if(end===r.photos.length)break;
        }
      }
      for(const r of routes)for(const [i,clip] of r.clips.entries()){
        routeFiles.push({clip});
        node('option',label(r)+' · Vídeo '+(i+1),routeInput).value=routeFiles.length-1;
      }
      if(photos.length>1)
        node('option','Unir rutas con solape · '+count+' fotos',routeInput).value='all';
      const current=routes.find(r=>r.active);
      const first=routeFiles.findIndex(r=>r===current||r.clip&&current?.clips.includes(r.clip));
      routeInput.value=String(Math.max(0,first));
      routeInput.parentElement.hidden=routeFiles.length<2;
      useRoute();
    });
  };
  function chooseFiles(list,fromArchive=false){
    if(!fromArchive){selection=undefined;routeFiles=[];routeInput.parentElement.hidden=true;routeInput.replaceChildren();}
    // The archive index is authoritative for camera directions, not filename sorting.
    files=fromArchive?list:list.sort((a,b)=>order.compare(a.name,b.name));
    gps.checked=false;capture.use(files);
    recommend(files.length);
    sharedLens.checked=fromArchive||!!capture.video();
    info.textContent=files.length&&capture.video()?files[0].name+' · '+mb(files[0].size):files.length?files.length+' fotos · '+mb(files.reduce((n,f)=>n+f.size,0))+' · '+files[0].name+' → '+files.at(-1).name:'';
    render();
  };
  let requested=false;
  async function showBuilder(openCamera){
    const loaded=await handle(refresh);
    if(!openCamera||closed||!details.open||!loaded||working||box.disabled)return;
    if(job||!enabled||scanVersion!==1){
      status.scrollIntoView({block:'center'});
      editor.toast(job?'Ya tienes un lote de fotos. Revisa su estado antes de iniciar otra captura.':
        'Revisa el motor de fotografía del servidor de Studio antes de escanear.');
      return;
    }
    capture.openCamera();
  }
  function launch(event){
    // Only the form mounted for the current level can handle this request.
    try{check();}catch{return;}
    event.preventDefault();
    if(box.disabled){
      const control=container.querySelector('[name=feature-tour360]');
      control?.scrollIntoView({block:'center'});
      editor.toast(control?.disabled?'La administración ha bloqueado Recorrido 360°.':'Activa Recorrido 360° en Funciones del escenario para poder escanear.');
      return;
    }
    if(working)return editor.toast('Espera a que termine la operación actual.');
    if(details.open)void showBuilder(true);
    else{requested=true;details.open=true;}
    details.scrollIntoView({block:'start'});
  }
  details.ontoggle=()=>{
    const openCamera=requested;requested=false;
    if(details.open&&!working)void showBuilder(openCamera);
  };
  container.addEventListener('studio-open-scanner',launch);
  container.addEventListener('studio-workspace-close',()=>{
    container.removeEventListener('studio-open-scanner',launch);
    closed=true;detections.close();comparison.close();closeInspector?.();clearTimeout(timer);request?.abort();
    if(job?.state==='upload'&&working)void remove(job).catch(()=>{});
  },{once:true});
  render();
  return {render};
};

// Review is optional. Load just one corrected stop from this private job at a time.
function objectReview(panel,node,button,client,check){
  const box=node('details',undefined,panel);box.hidden=true;
  node('summary','Revisar objetos y fichas 3D',box);
  const list=node('div',undefined,box);
  const message=node('small','',box);
  const figure=node('figure',undefined,box);figure.className='ed-detection';figure.hidden=true;
  const photo=node('img',undefined,figure),mark=node('span',undefined,figure);
  let current,controller,url;
  const choices=new Map();
  function close(){
    controller?.abort();controller=null;
    if(url)URL.revokeObjectURL(url);
    url=null;figure.hidden=true;photo.removeAttribute('src');message.textContent='';
  }
  box.ontoggle=()=>{if(!box.open)close();};
  async function preview(id,view,uv,title){
    close();
    const request=controller=new AbortController();
    try{
      check();
      message.textContent='Cargando referencia…';
      const response=await fetch(client.base+endpoint+'/'+id+'/frame-'+view,
        {credentials:'same-origin',headers:client.identityHeaders(),signal:request.signal});
      if(!response.ok)throw Error();
      const blob=await response.blob();
      if(controller!==request)return;
      check();
      photo.src=url=URL.createObjectURL(blob);
      photo.alt=title;
      await photo.decode();
      if(controller!==request)return;
      check();
      mark.style.left=uv[0]*100+'%';mark.style.top=uv[1]*100+'%';
      message.textContent='Marca propuesta · '+title;
      figure.hidden=false;
    }catch{
      if(controller===request){close();message.textContent='No se pudo abrir la referencia.';}
    }
  }
  function update(job){
    const result=job?.state==='ready'&&job.result;
    const id=result?.markers?.length||result?.volumes?.length?job.id:null;
    if(current===id)return;
    close();box.open=false;current=id;choices.clear();list.replaceChildren();
    box.hidden=!id;
    if(!id)return;
    if(result.volumes?.length){
      node('strong','Selecciones de la nube',list);
      node('small','Conserva las que quieras ajustar o extraer. Cada caja puede incluir puntos del fondo.',list);
      result.volumes.forEach((o,i)=>{
        const row=node('label',undefined,list);row.className='ed-photo-keep';
        const keep=node('input',undefined,row);keep.type='checkbox';keep.checked=true;
        choices.set('volume-'+i,keep);
        node('span',o.label+' · '+o.support+' puntos · '+o.views+' vistas',row);
      });
    }
    if(!result.markers?.length)return;
    node('small','Desmarca las fichas que no quieras agregar. Puedes cambiar sus nombres en Editar nube y recorrido.',list);
    for(const {view,index,uv} of result.markers){
      const stop=result.views[view],card=stop.cards[index];
      const row=node('div',undefined,list);row.className='ed-detection-row';
      const label=node('label',undefined,row);label.className='ed-photo-keep';
      const include=node('input',undefined,label);include.type='checkbox';include.checked=true;
      node('span',card.title,label);choices.set(view+'-'+index,include);
      if(uv&&result.photos.some(p=>p.index===view))
        button(row,stop.name,()=>preview(id,view,uv,card.title+' · '+stop.name));
    }
  }
  function selected(views){
    return structuredClone(views).map((view,i)=>{
      if(view.cards){
        view.cards=view.cards.filter((c,j)=>choices.get(i+'-'+j)?.checked!==false);
        if(!view.cards.length)delete view.cards;
      }
      return view;
    });
  }
  const volumes=rows=>rows?.filter((v,i)=>choices.get('volume-'+i)?.checked!==false);
  return {update,selected,volumes,close};
}

// One image per completed validation stage, restricted to the current job.
// A late fetch must never replace a newer stage or survive a user change.
function trainingCard(panel,node,button,client,check){
  const card=node('div',undefined,panel);
  card.className='ed-training-frame';card.hidden=true;
  const title=node('strong','',card),canvas=node('canvas',undefined,card);
  canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Predicción sobre una foto reservada');
  const hint=node('small','',card);
  let show=true,frame,controller,stamp;
  const toggle=button(card,'Ocultar diferencias',()=>{show=!show;draw();});
  toggle.name='capture-error-grid';
  function draw(){
    if(!frame)return;
    const {image,sample,quality}=frame;
    const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
    ctx.drawImage(image,0,0,w,h);
    title.textContent='Validación · vista '+(sample.index+1)+' · '+sample.step.toLocaleString('es-EC')+' pasos';
    const cells=quality?.residuals;
    toggle.hidden=cells?.length!==24;
    hint.textContent=toggle.hidden?'Predicción intermedia. La imagen cambia al completar cada etapa.':
      'Mayor diferencia en la fila '+(Math.floor(quality.region/6)+1)+', columna '+(quality.region%6+1)+
      '. Comprueba iluminación, movimiento y solape en esa zona.';
    if(toggle.hidden)return;
    toggle.textContent=show?'Ocultar diferencias':'Mostrar diferencias';
    if(!show)return;
    const max=Math.max(.04,...cells);
    for(const [i,value] of cells.entries()){
      const x=i%6*w/6,y=Math.floor(i/6)*h/4;
      ctx.fillStyle='rgba(255,145,34,'+(.52*value/max)+')';
      ctx.fillRect(x,y,w/6,h/4);
      if(i===quality.region){
        ctx.lineWidth=4;ctx.strokeStyle='white';ctx.strokeRect(x+2,y+2,w/6-4,h/4-4);
      }
    }
  }
  function close(){
    controller?.abort();controller=null;stamp=null;
    frame?.image.close();frame=null;card.hidden=true;canvas.width=canvas.height=1;
  }
  async function update(job){
    const sample=job?.preview;
    if(!sample||job.state==='failed'){close();return;}
    const key=[job.id,sample.step,sample.index,sample.selected].join('-');
    if(stamp===key)return;
    close();stamp=key;
    controller=new AbortController();
    const {signal}=controller;
    let bitmap;
    try{
      check();
      const response=await fetch(client.base+endpoint+'/'+job.id+'/preview',{
        signal,credentials:'same-origin',cache:'no-store',headers:client.identityHeaders()
      });
      if(!response.ok)throw Error('preview');
      bitmap=await createImageBitmap(await response.blob());
      signal.throwIfAborted();check();
      const s=Math.min(1,720/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.round(s*bitmap.width);canvas.height=Math.round(s*bitmap.height);
      frame={image:bitmap,sample,quality:sample.selected?job.stats?.validation:null};
      card.hidden=false;draw();
    }catch{
      bitmap?.close();
      if(!signal.aborted)close();
    }
  }
  return {update,close};
}
