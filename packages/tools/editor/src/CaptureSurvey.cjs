'use strict';
const survey=require('../../../project-model/shared/capture-survey.cjs');
const digits=v=>Number.isFinite(v)?v.toLocaleString('es-EC',{maximumFractionDigits:3}):'—';
const kinds={hole:'Sin cobertura',distortion:'Deformación',estimated:'Reparación estimada',resolved:'Verificación física posterior'};
function download(data,name,type='application/json'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
function template(){
  const lines=['uso;desde;hasta;metros;zona'];
  for(let i=0;i<23;i++){
    const key=(i<3?'A':'C')+String(i<3?i+1:i-2).padStart(2,'0');
    lines.push([i<3?'ajuste':'control',key+'A',key+'B','',''].join(';'));
  }
  return lines.join('\r\n');
}

module.exports=function mount({panel,container,client,check,identity,endpoint,node,button,select,describe}){
  const flag=node('label',undefined,panel);flag.className='ed-photo-keep';
  const enabled=node('input',undefined,flag);
  Object.assign(enabled,{type:'checkbox',name:'survey-enabled'});
  node('span','Control dimensional y archivo de captura',flag);
  const form=node('fieldset',undefined,panel);form.className='ed-survey';form.hidden=true;
  node('legend','Registro previo',form);
  function field(title,key,attrs){
    const item=node('input',undefined,node('label',title,form));
    return Object.assign(item,{name:'survey-'+key},attrs);
  }
  const name=field('Captura','name',{maxLength:60,placeholder:'Identificador de la visita'});
  const site=select(form,'Espacio',[{value:'interior',label:'Interior'},{value:'exterior',label:'Exterior'}],'interior');
  const source=select(form,'Referencias',[{value:'trial',label:'Ensayo · Sin validez física'},{value:'field',label:'Medidas físicas en el lugar'}],'trial');
  site.name='survey-site';source.name='survey-source';
  const tolerance=field('Error máximo por distancia · mm','tolerance',{type:'number',min:.01,max:10000,step:'any',placeholder:'Definir antes del cálculo'});
  node('small','Registra 3 distancias de ajuste y al menos 20 de control. Usa identificadores diferentes para ambos grupos. Completa los metros y la zona en cada fila.',form);
  button(form,'Descargar plantilla CSV',()=>download('\ufeff'+template(),'distancias.csv','text/csv;charset=utf-8'));
  const input=field('Cargar tabla CSV o TSV','file',{type:'file',accept:'.csv,.tsv,.txt'});
  const sheet=node('textarea',undefined,node('label','Uso · Desde · Hasta · Metros · Zona',form));
  Object.assign(sheet,{rows:6,name:'survey-sheet',maxLength:24000,placeholder:'ajuste;A1;A2;2,50;Fachada'});
  const hint=node('small','',form);hint.setAttribute('role','status');
  node('small','Se guardará un ZIP privado con fotos enviadas, metadatos originales disponibles, cámaras y puntos. Caduca tras una hora de inactividad. Guarda por separado el vídeo y los originales que ajustes o conviertas.',form);
  const tools=node('div',undefined,panel);tools.className='ed-survey';
  const title=node('strong','',tools);
  const summary=node('p','',tools);
  const evidence=node('a','Descargar evidencia ZIP',tools);
  const open=button(tools,'Marcar puntos y comprobar distancias',inspect);
  const notice=node('p','',tools);notice.setAttribute('role','status');
  let job,close,closed=false,opening=false;
  function plan(){
    if(!enabled.checked)return;
    return survey.plan({name:name.value,site:site.value,source:source.value,toleranceMm:tolerance.valueAsNumber,lines:survey.parseSheet(sheet.value)});
  }
  function validate(){
    try{
      const p=plan();
      hint.textContent=p?p.lines.filter(l=>l.role==='check').length+' distancias reservadas. La ficha se fija al iniciar.':'';
    }catch(e){hint.textContent=e.message;}
  }
  enabled.onchange=()=>{form.hidden=!enabled.checked;validate();};
  form.oninput=validate;
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    input.value='';
    try{
      if(file.size>65536)throw Error('Usa una tabla de hasta 64 KiB.');
      const text=await file.text();
      if(!closed&&!job){sheet.value=text;validate();}
    }catch(e){hint.textContent=e.message;}
  };
  async function inspect(){
    opening=open.disabled=true;notice.textContent='';
    const path=endpoint+'/'+job.id;
    try{
      check();
      const record=await client.request('GET',path+'/review');
      if(closed)return;
      check();
      if(job?.id!==record.id)return;
      if(record.saved&&job.revision!==record.revision)describe({...job,receipt:record.saved.receipt,revision:record.revision});
      close=reviewDialog({node,button,select,record,check,client,identity,path,
        updated:r=>{job.revision=r.revision;job.receipt=r.receipt;describe(job);}});
    }catch(e){notice.textContent=e.message;}
    finally{opening=open.disabled=false;}
  }
  container.addEventListener('studio-workspace-close',()=>{closed=true;close?.();},{once:true});
  return {plan,render(current,locked){
    if(job&&!current){
      tolerance.value=name.value=sheet.value=notice.textContent='';
      source.value='trial';enabled.checked=false;
    }
    job=current;
    open.disabled=opening||locked||current?.state!=='ready';
    enabled.disabled=form.disabled=locked||!!job;
    flag.hidden=!!job;form.hidden=!!job||!enabled.checked;
    tools.hidden=!job?.plan;
    if(tools.hidden)return;
    const p=job.plan,a=job.receipt;
    title.textContent=p.name+' · '+p.site+' · ±'+p.toleranceMm+' mm';
    summary.textContent=(p.source==='trial'?'Ensayo':'Datos de campo')+' · '+
      (a?survey.states[a.result]+' · '+a.validation.count+' / '+a.validation.planned+' controles':'Ficha registrada');
    evidence.hidden=open.hidden=job.state!=='ready';
    evidence.href=client.base+endpoint+'/'+job.id+'/archive';
  }};
};

// Work on calibrated photos at source resolution. A screen drag pans the
// photo, a click changes exactly one named observation in one station.
function reviewDialog({node,button,select,record,check,client,identity,path,updated}){
  const {plan,poses,coverage}=record;
  const dialog=node('dialog',undefined,document.body);dialog.className='st-survey';
  dialog.setAttribute('aria-label','Control dimensional');
  const header=node('header',undefined,dialog),heading=node('div',undefined,header);
  node('strong',plan.name+' · '+plan.site,heading);
  node('small',(plan.source==='trial'?'Ensayo':'Medidas de campo')+' · Tolerancia ±'+plan.toleranceMm+' mm',heading);
  const exit=button(header,'Cerrar',()=>dialog.requestClose?dialog.requestClose():requestClose());
  const main=node('main',undefined,dialog);
  const controls=node('div',undefined,main);
  const station=select(controls,'Fotografía',poses.map(c=>({value:c.index,label:'Foto '+(c.index+1)})),poses[0].index);
  station.name='survey-station';
  for(const [label,step] of [['‹',-1],['›',1]]){
    const b=button(controls,label,()=>{
      station.selectedIndex=(station.selectedIndex+step+poses.length)%poses.length;load();
    });
    b.setAttribute('aria-label',step<0?'Foto anterior':'Foto siguiente');
  }
  for(const [text,ratio] of [['−',.5],['+',2],['Ajustar',0]])button(controls,text,()=>zoom(ratio));
  const surface=node('section',undefined,main),canvas=node('canvas',undefined,surface);
  canvas.setAttribute('aria-label','Marca el punto seleccionado en la fotografía');
  const ctx=canvas.getContext('2d'),hint=node('small','',main);
  const aside=node('aside',undefined,dialog);
  const targets=[...new Set(plan.lines.flatMap(l=>[l.a,l.b]))];
  const point=select(aside,'Punto de referencia',targets,targets[0]);point.name='survey-point';
  const context=node('small','',aside),quality=node('p','',aside);
  const actions=node('div',undefined,aside);actions.className='st-survey-actions';
  const next=button(actions,'Siguiente pendiente',()=>{
    const i=point.selectedIndex;
    for(let j=1;j<targets.length;j++){
      const index=(i+j)%targets.length;
      if(point.options[index].dataset.missing){
        point.selectedIndex=index;refresh();draw();return;
      }
    }
  });
  const clear=button(actions,'Quitar marca',()=>{
    draft.marks=draft.marks.filter(m=>m.id!==point.value||m.index!==camera.index);changed();
  });
  const go=button(aside,'',()=>{station.value=go.dataset.frame;load();});
  const findings=node('details',undefined,aside);
  node('summary','Cobertura y superficies',findings);
  const zone=node('input',undefined,node('label','Zona',findings));zone.maxLength=48;
  const kind=select(findings,'Hallazgo',Object.entries(kinds).map(([value,label])=>({value,label})),'hole');
  const note=node('textarea',undefined,node('label','Observación o reparación',findings));note.maxLength=320;
  const add=button(findings,'Registrar en esta foto',()=>{
    if(!zone.value.trim()||!note.value.trim()){message.textContent='Indica la zona y describe el hallazgo.';return;}
    draft.issues.push({zone:zone.value.trim(),kind:kind.value,note:note.value.trim(),index:camera.index});
    note.value='';changed();
  });
  const list=node('div',undefined,findings);
  const ack=node('label',undefined,aside);ack.className='st-survey-check';
  const inspected=node('input',undefined,ack);inspected.type='checkbox';
  node('span','Revisé la cobertura, las superficies y las reparaciones estimadas.',ack);
  const summary=node('section',undefined,aside);summary.className='st-survey-report';
  const results=node('details',undefined,aside);node('summary','Distancias y desviaciones',results);
  const table=node('div',undefined,results);
  const footer=node('footer',undefined,dialog);
  const message=node('span','',footer);message.setAttribute('role','status');
  const resume=node('input',undefined,footer);resume.type='file';resume.accept='.json';resume.hidden=true;
  const restore=button(footer,'Importar marcas',()=>resume.click());
  const save=button(footer,'Evaluar y guardar',submit);save.className='primary';
  const report=button(footer,'Informe JSON',()=>download(JSON.stringify(saved,null,2),'control-'+record.id+'-r'+revision+'.json'));
  let revision=record.revision,saved=record.saved;
  let draft=saved?{marks:structuredClone(saved.marks),issues:structuredClone(saved.issues),inspected:saved.inspected}:
    {marks:[],issues:[],inspected:false};
  let camera,image,seq=0,offsetX=0,offsetY=0,scale=1,base=1,press,dirty=false,submitting=false;
  const observer=new ResizeObserver(()=>zoom(0));
  function close(){
    seq++;request?.abort();observer.disconnect();image?.close();
    if(dialog.open)dialog.close();dialog.remove();
  }
  function requestClose(){
    if(!submitting&&(!dirty||window.confirm('¿Cerrar sin guardar los cambios de esta revisión?')))close();
  }
  dialog.oncancel=e=>{e.preventDefault();requestClose();};
  dialog.onkeydown=e=>e.stopPropagation();
  inspected.onchange=()=>{draft.inspected=inspected.checked;changed(false);};
  point.onchange=()=>{refresh();draw();};
  station.onchange=load;
  let request;
  async function load(){
    const token=++seq;
    request?.abort();request=new AbortController();
    image?.close();image=null;press=null;
    camera=poses[station.selectedIndex];
    hint.textContent='Cargando foto…';refresh();draw();
    try{
      check();
      const response=await fetch(client.base+path+'/station-'+camera.index,{credentials:'same-origin',
        headers:client.identityHeaders(),signal:request.signal});
      if(!response.ok)return await client.responseResult(response,identity);
      const next=await createImageBitmap(await response.blob());
      if(token!==seq){next.close();return;}
      check();
      if(next.width!==camera.width||next.height!==camera.height){next.close();throw Error('Resolución de cámara incoherente.');}
      image=next;zoom(0);
    }catch(e){if(token===seq)hint.textContent=e.message;}
  }
  function zoom(factor,x=surface.clientWidth/2,y=surface.clientHeight/2){
    if(!image||!surface.clientHeight||!surface.clientWidth)return;
    base=Math.min(surface.clientWidth/image.width,surface.clientHeight/image.height);
    const next=factor?Math.max(base,Math.min(16,scale*factor)):base;
    offsetX=factor?x-(x-offsetX)*next/scale:(surface.clientWidth-image.width*base)/2;
    offsetY=factor?y-(y-offsetY)*next/scale:(surface.clientHeight-image.height*base)/2;
    scale=next;draw();
  }
  function draw(){
    const w=surface.clientWidth,h=surface.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);
    const width=Math.round(w*dpr),height=Math.round(h*dpr);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
    ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
    if(!image)return;
    const clip=(v,s)=>s>=0?s/2:Math.min(0,Math.max(s,v));
    offsetX=clip(offsetX,w-image.width*scale);offsetY=clip(offsetY,h-image.height*scale);
    ctx.drawImage(image,offsetX,offsetY,image.width*scale,image.height*scale);
    hint.textContent=image.width+' × '+image.height+' · '+Math.round(scale*100)+' % · Arrastra para mover. Toca para marcar '+point.value+'.';
    for(const m of draft.marks)if(m.index===camera.index){
      const x=m.x*scale+offsetX,y=m.y*scale+offsetY;
      ctx.strokeStyle=m.id===point.value?'#ffe094':'#71ffdd';ctx.lineWidth=2;
      ctx.beginPath();ctx.arc(x,y,10,0,2*Math.PI);ctx.moveTo(x-6,y);ctx.lineTo(x+6,y);
      ctx.moveTo(x,y-6);ctx.lineTo(x,y+6);ctx.stroke();
      ctx.font='bold 13px system-ui';ctx.fillStyle='#09202d';ctx.fillRect(x+10,y-24,ctx.measureText(m.id).width+10,20);
      ctx.fillStyle=ctx.strokeStyle;ctx.fillText(m.id,x+15,y-9);
    }
  }
  canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.8:1.25,e.offsetX,e.offsetY);};
  canvas.onpointerdown=e=>{
    if(!image||submitting||!e.isPrimary||e.button!==0){press=null;return;}
    canvas.setPointerCapture(e.pointerId);press={x:e.clientX,y:e.clientY,left:offsetX,top:offsetY,id:e.pointerId};
  };
  canvas.onpointermove=e=>{
    if(press?.id!==e.pointerId)return;
    const dx=e.clientX-press.x,dy=e.clientY-press.y;
    if(!press.moved&&Math.hypot(dx,dy)<5)return;
    press.moved=true;offsetX=press.left+dx;offsetY=press.top+dy;draw();
  };
  canvas.onpointercancel=canvas.onlostpointercapture=()=>{press=null;};
  canvas.onpointerup=e=>{
    const p=press;press=null;
    if(!image||!p||p.id!==e.pointerId||p.moved||Math.hypot(e.clientX-p.x,e.clientY-p.y)>=5)return;
    const box=canvas.getBoundingClientRect();
    const x=(e.clientX-box.left-offsetX)/scale,y=(e.clientY-box.top-offsetY)/scale;
    if(x<0||x>=image.width||y<0||y>=image.height)return;
    const id=point.value,index=camera.index;
    const marks=draft.marks.filter(m=>m.id!==id||m.index!==index);
    if(marks.length>=survey.maxMarks){message.textContent='Se alcanzó el límite de marcas.';return;}
    draft.marks=[...marks,{id,index,x,y}];changed();
  };
  function changed(reset=true){
    if(reset)draft.inspected=false;
    dirty=true;message.textContent='Cambios pendientes';refresh();draw();
  }
  function refresh(){
    const r=survey.review(plan,poses,draft,coverage);
    inspected.checked=draft.inspected;
    for(const [i,t] of r.targets.entries()){
      const option=point.options[i];
      option.textContent=t.id+' · '+t.views+(t.views===1?' vista':' vistas')+(t.reason?'':' ✓');
      option.dataset.missing=t.reason||'';
    }
    const t=r.targets[point.selectedIndex];
    next.disabled=!r.targets.some(v=>v.reason&&v!==t);
    const rows=plan.lines.filter(l=>l.a===t.id||l.b===t.id);
    context.textContent=(rows[0].role==='fit'?'Ajuste':'Control reservado')+' · '+
      [...new Set(rows.map(l=>l.zone))].join(', ')+' · '+r.targets.filter(v=>!v.reason).length+' de '+targets.length+' puntos';
    go.hidden=!t.reason||t.frame==null||t.frame===camera.index;
    if(!go.hidden){go.dataset.frame=t.frame;go.textContent='Revisar la foto '+(t.frame+1);}
    quality.textContent=(t.reason||'Punto reconstruido')+(t.reason&&t.frame!=null?' · Foto '+(t.frame+1):'')+
      (t.angle!=null?' · '+digits(t.angle)+'°':'')+(t.errorPx!=null?' · '+digits(t.errorPx)+' px':'')+
      (t.views<survey.limits.minViews?'. Marca el mismo detalle en al menos tres fotos.':'');
    clear.disabled=!draft.marks.some(m=>m.id===point.value&&m.index===camera.index);
    add.disabled=draft.issues.length>=96;
    list.replaceChildren();
    draft.issues.forEach((v,i)=>{
      const row=node('p','Foto '+(v.index+1)+' · '+v.zone+' · '+kinds[v.kind]+' · '+v.note,list);
      button(row,'Quitar',()=>{draft.issues.splice(i,1);changed();});
    });
    summary.replaceChildren();
    summary.dataset.result=r.result;
    node('strong',survey.states[r.result],summary);
    const stat=r.validation;
    node('p',stat.count+' / '+stat.planned+' controles · '+stat.over+' fuera de tolerancia',summary);
    node('p','Escala estimada · '+digits(r.scale)+' m/u · '+r.adjustment.over+' ajustes fuera de tolerancia',summary);
    if(stat.count)node('p','Error absoluto · Mediana '+digits(stat.medianMm)+' mm · Máximo '+digits(stat.maxMm)+' mm',summary);
    if(stat.count)node('p','P95 '+digits(stat.p95Mm)+' mm · Sesgo '+digits(stat.biasMm)+' mm',summary);
    if(coverage?.missing?.length||coverage?.weak?.length)node('p','Revisa '+coverage.missing.length+' fotos sin alinear y '+coverage.weak.length+' tramos débiles.',summary);
    table.replaceChildren();
    for(const z of r.zones)node('p',z.zone+' · '+z.count+' / '+z.planned+' controles'+
      (z.count?' · Máximo '+digits(z.maxMm)+' mm':''),table);
    for(const row of r.rows){
      const label=node('p',(row.role==='fit'?'Ajuste':'Control')+' · '+row.zone+' · '+row.a+' – '+row.b+' · '+digits(row.meters)+' m',table);
      node('small',row.missing?'Revisar '+row.missing.join(', '):row.errorMm==null?'Falta la escala':
        digits(row.measured)+' m · '+digits(row.errorMm)+' mm'+(row.within?'':' · Fuera de tolerancia'),label);
    }
    report.disabled=!saved||dirty;
  }
  async function submit(){
    submitting=true;restore.disabled=save.disabled=exit.disabled=true;main.inert=aside.inert=true;
    try{
      check();message.textContent='Guardando…';
      const result=await client.request('POST',path+'/review',{...draft,revision});
      if(!dialog.open)return;
      check();saved=result;revision=result.revision;dirty=false;updated(result);
      refresh();message.textContent='Revisión '+revision+' · Descarga el informe antes de descartar el lote.';
    }catch(e){message.textContent=e.message;}
    finally{submitting=false;restore.disabled=save.disabled=exit.disabled=false;main.inert=aside.inert=false;}
  }
  resume.onchange=async()=>{
    const file=resume.files[0];resume.value='';if(!file||submitting)return;
    try{
      if(file.size>2*1024*1024)throw Error('Informe demasiado grande.');
      const parsed=JSON.parse(await file.text());
      if(!dialog.open||submitting)return;
      if(parsed.id!==record.id)throw Error('Las marcas pertenecen a otro lote.');
      const next=survey.review(plan,poses,{marks:parsed.marks,issues:parsed.issues,inspected:false},coverage);
      draft={marks:next.marks,issues:next.issues,inspected:false};changed();
    }catch(e){message.textContent=e.message;}
  };
  if(saved)message.textContent='Revisión '+revision+' · Guardada en el lote temporal';
  dialog.showModal();observer.observe(surface);load();
  return close;
}
