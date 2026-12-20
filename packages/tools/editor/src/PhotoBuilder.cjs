'use strict';
const endpoint='/studio/photos';
const phase={
  upload:'Recibiendo fotografías',features:'Buscando detalles comunes',matching:'Comparando fotografías',
  mapping:'Calculando cámaras y geometría',undistort:'Corrigiendo la distorsión del objetivo',
  training:'Entrenando las gaussianas en la GPU',fitting:'Ajustando la ruta a la captura',
  insufficient:'Comprobando la cobertura',ready:'Recorrido listo',failed:'No se completó el recorrido'
};
const mb=n=>(n/1048576).toFixed(1)+' MiB';
const order=new Intl.Collator('es',{numeric:true});

module.exports=function photoBuilder({editor,container,box,assertCurrent,node,button,select,install}){
  const client=editor.projectClient,identity=client.scopeIdentity();
  const details=node('details',undefined,box);details.className='ed-photo-builder';
  node('summary','Crear recorrido desde fotografías',details);
  const panel=node('div',undefined,details);
  node('p','Camina con la cámara nivelada y avanza en pasos cortos. Mantén un 70–80 % de cada foto en la siguiente. Evita personas en movimiento y cambios de exposición. Para cubrir una habitación, recórrela en varias alturas.',panel);
  node('p','JPG y PNG · 5 a 160 fotos ordenadas por nombre. Studio las procesa en su servidor y descarta los originales tras el cálculo. El modelo y las fotos corregidas estarán disponibles una hora.',panel);
  const input=node('input',undefined,panel);
  Object.assign(input,{type:'file',multiple:true,accept:'.jpg,.jpeg,.png',name:'capture-photos'});
  input.setAttribute('aria-label','Fotografías de la ruta');
  const info=node('p','',panel);
  const profile=select(panel,'Calidad de reconstrucción',[
    {value:'proof',label:'Prueba · 1280 px · 1.000 pasos'},
    {value:'standard',label:'Estándar · 2048 px · 10.000 pasos'},
    {value:'fine',label:'Alta · 4096 px · 30.000 pasos'},
    {value:'native',label:'Original hasta 8K · 30.000 pasos'}
  ],'proof');
  profile.name='capture-quality';
  const memory=node('p','Conserva hasta 8192 px en el lado largo. El uso de memoria depende de las fotos y la GPU. Si se agota, selecciona Alta o reduce el lote.',panel);
  memory.hidden=true;profile.onchange=()=>{memory.hidden=profile.value!=='native';};
  const start=button(panel,'Procesar fotografías',()=>handle(upload));
  start.className='ed-photo-start';
  const status=node('p','',panel);status.setAttribute('role','status');
  const progress=node('progress',undefined,panel);
  progress.setAttribute('aria-label','Procesamiento de fotografías');
  const stats=node('p','',panel);
  const label=node('label',undefined,panel);label.className='ed-photo-keep';
  const keep=node('input',undefined,label);keep.type='checkbox';keep.checked=true;keep.name='capture-keep';
  const caption=node('span','',label);
  const use=button(panel,'Usar recorrido en este nivel',()=>handle(apply));
  use.className='ed-photo-use';
  const download=node('a','Descargar modelo PLY',panel);
  download.download='recorrido.ply';
  const discard=button(panel,'Cancelar lote',()=>handle(clear));
  discard.className='ed-photo-cancel';
  const retry=button(panel,'Consultar estado',()=>handle(refresh));
  let files=[],job,limits,enabled=false,closed=false,working=false,timer,request,version=0;
  function check(){
    assertCurrent();client.assertIdentity(identity);
  }
  function render(){
    start.disabled=working||!enabled||!!job||!files.length;
    input.disabled=profile.disabled=working||!!job||!enabled;
    label.hidden=!job?.result?.photos.length;keep.disabled=working;
    use.hidden=download.hidden=job?.state!=='ready';use.disabled=working;
    discard.hidden=!job;discard.disabled=working&&job?.state!=='upload';
    discard.textContent=job?.state==='ready'?'Descartar resultado temporal':job?.state==='failed'?'Volver a empezar':'Cancelar lote';
    progress.hidden=!job||['failed','ready'].includes(job.state);
    if(job?.state==='upload'){progress.max=job.total;progress.value=job.count;}
    else progress.removeAttribute('value');
    retry.hidden=working||!!timer||enabled&&!job;
    start.hidden=!!job;
  }
  function describe(value){
    clearTimeout(timer);timer=0;job=value;
    if(!job){
      status.textContent=enabled?'El modelo se calcula localmente en el servidor de Studio.':'En el servidor de Studio ejecuta npm run setup:photos y vuelve a consultar el estado.';
      stats.textContent='';download.removeAttribute('href');
    }else{
      const {state,count,total,result,error}=job;
      profile.value=job.profile;profile.onchange();
      status.textContent=error||phase[state]+' · '+count+' / '+total+' fotos';
      if(job.stats){
        const {aligned,points,errorPx}=job.stats;
        stats.textContent=aligned+' de '+total+' alineadas · '+points.toLocaleString('es-EC')+' puntos · Error de reproyección de '+errorPx+' px.'+
          (aligned<total?' Hay fotos sin alinear. Revisa los saltos de la ruta.':'')+
          (errorPx>1.5?' El ajuste tiene poca precisión. Revisa el enfoque y el solapamiento.':'');
      }
      if(result){
        caption.textContent='Guardar '+result.photos.length+' fotos corregidas para mejorar las paradas (+'+mb(result.photos.reduce((sum,p)=>sum+p.size,0))+')';
        stats.textContent+=' '+result.views.length+' vistas · '+result.splats.toLocaleString('es-EC')+' gaussianas · '+mb(result.size)+'.';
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
    try{check();await fn(token);}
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
    check();enabled=state.enabled;limits=state.limits;describe(state.job);
  }
  function remove(item){return client.request('DELETE',endpoint+'/'+item.id,{});}
  async function clear(){
    request?.abort();
    try{await remove(job);}catch(e){if(e.status!==404)throw e;}
    if(!closed){describe(null);info.textContent='';input.value='';files=[];}
  }
  async function upload(token){
    const total=files.length;
    if(total<limits.min||total>limits.max)throw Error('Selecciona entre '+limits.min+' y '+limits.max+' fotos.');
    if(files.some(f=>!f.size||f.size>limits.photo)||files.reduce((n,f)=>n+f.size,0)>limits.total)
      throw Error('Usa fotos de hasta 48 MiB y un lote de hasta 1,5 GiB.');
    const created=await client.request('POST',endpoint,{total,profile:profile.value});
    if(closed||token!==version){await remove(created);return;}
    request=new AbortController();describe(created);
    for(const file of files){
      check();
      const response=await fetch(client.base+endpoint+'/'+job.id+'/image',{method:'POST',credentials:'same-origin',
        headers:{'Content-Type':'application/octet-stream',...client.identityHeaders()},body:file,signal:request.signal});
      const data=await client.responseResult(response,identity);
      if(closed||token!==version)return;
      check();describe(data);
    }
    files=[];input.value='';request=null;
  }
  async function apply(){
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
    status.textContent='Incorporando el recorrido al proyecto…';
    if(!await install(batch,structuredClone(job.result.views),selected)){describe(job);return;}
    await remove(job).catch(()=>{});
    if(!closed){
      describe(null);info.textContent='';
      status.textContent='Modelo incorporado. Revisa las vistas en Editar nube y recorrido, aplica el entorno y guarda el proyecto.';
    }
  }
  input.onchange=()=>{
    files=Array.from(input.files).sort((a,b)=>order.compare(a.name,b.name));
    info.textContent=files.length?files.length+' fotos · '+mb(files.reduce((n,f)=>n+f.size,0))+' · '+files[0].name+' → '+files.at(-1).name:'';
    render();
  };
  details.ontoggle=()=>{if(details.open&&!working)handle(refresh);};
  container.addEventListener('studio-workspace-close',()=>{
    closed=true;clearTimeout(timer);request?.abort();
    if(job?.state==='upload'&&working)void remove(job).catch(()=>{});
  },{once:true});
  render();
  return {render};
};
