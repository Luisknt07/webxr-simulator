'use strict';
const survey=require('../project-model/shared/capture-survey.cjs');
const evidence=require('../project-model/shared/survey-evidence.cjs');
const {download}=require('./CaptureSurface.cjs');

function template(){
  const lines=['uso;desde;hasta;metros;zona'];
  for(let i=0;i<23;i++){
    const key=(i<3?'A':'C')+String(i<3?i+1:i-2).padStart(2,'0');
    lines.push([i<3?'ajuste':'control',key+'A',key+'B','',''].join(';'));
  }
  return lines.join('\r\n');
}
// A portable worksheet is a draft. Only the private job can register it
// against the input photographs, before processing starts.
function worksheet({node,button,select},parent){
  const form=node('fieldset',undefined,parent);form.className='ed-survey';
  node('legend','Registro previo',form);
  function field(title,key,attrs,container=form){
    const item=node('input',undefined,node('label',title,container));
    return Object.assign(item,{name:'survey-'+key},attrs);
  }
  const name=field('Captura','name',{maxLength:60,placeholder:'Identificador de la visita'});
  const site=select(form,'Espacio',[{value:'interior',label:'Interior'},{value:'exterior',label:'Exterior'}],'interior');
  const source=select(form,'Referencias',[{value:'trial',label:'Ensayo · Sin validez física'},{value:'field',label:'Medidas físicas en el lugar'}],'trial');
  site.name='survey-site';source.name='survey-source';
  const tolerance=field('Error máximo por distancia · mm','tolerance',{type:'number',min:.01,max:10000,step:'any',placeholder:'Definir antes del cálculo'});
  const meta=node('section',undefined,form);
  const fields={};
  for(const [key,title] of [['place','Código del lugar'],['operator','Código del operador'],['device','Cámara o equipo'],
    ['instrument','Instrumento de referencia'],['date','Fecha de captura'],['resolutionMm','Resolución del instrumento · mm'],
    ['conditions','Condiciones de captura']]){
    fields[key]=field(title,key,key==='date'?{type:'date'}:key==='resolutionMm'?{type:'number',min:.0001,step:'any'}:
      {maxLength:key==='conditions'?240:60},meta);
  }
  node('small','Repite el código del lugar en la segunda visita. Usa códigos sin información personal. Registra la resolución de lectura de la cinta o del medidor.',meta);
  node('small','Incluye varias alturas, direcciones y distancias. Cada extremo debe verse desde tres posiciones distintas.',form);
  node('small','Registra 3 distancias de ajuste y al menos 20 de control. Usa identificadores diferentes para ambos grupos. Completa los metros y la zona en cada fila.',form);
  button(form,'Descargar plantilla CSV',()=>download('\ufeff'+template(),'distancias.csv','text/csv;charset=utf-8'));
  const input=field('Cargar tabla CSV o TSV','file',{type:'file',accept:'.csv,.tsv,.txt'});
  const sheet=node('textarea',undefined,node('label','Uso · Desde · Hasta · Metros · Zona',form));
  Object.assign(sheet,{rows:6,name:'survey-sheet',maxLength:24000,placeholder:'ajuste;A1;A2;2,50;Fachada'});
  const hint=node('small','',form);hint.setAttribute('role','status');
  const load=field('Abrir ficha de campo JSON','load',{type:'file',accept:'.json'});
  const exportFile=button(form,'Guardar ficha JSON',()=>{
    try{download(JSON.stringify({version:1,plan:plan()},null,2),'ficha-captura.json');}
    catch(e){hint.textContent=e.message;}
  });
  exportFile.name='survey-export';
  function plan(){
    const info=source.value==='field'?Object.fromEntries(Object.entries(fields).map(([key,e])=>
      [key,e.type==='number'?e.valueAsNumber:e.value])):undefined;
    return survey.register({name:name.value,site:site.value,source:source.value,field:info,
      toleranceMm:tolerance.valueAsNumber,lines:survey.parseSheet(sheet.value)});
  }
  function validate(){
    meta.hidden=source.value!=='field';
    try{
      const p=plan();
      hint.textContent=p.lines.filter(l=>l.role==='check').length+' distancias reservadas. La ficha se fija al iniciar el cálculo en Studio.';
    }catch(e){hint.textContent=e.message;}
  }
  function clear(){
    name.value=tolerance.value=sheet.value='';
    source.value='trial';site.value='interior';
    for(const f of Object.values(fields))f.value='';
    meta.hidden=true;hint.textContent='';
  }
  meta.hidden=true;
  form.oninput=validate;
  site.onchange=source.onchange=()=>{tolerance.value='';validate();};
  tolerance.autocomplete='off';
  input.onchange=load.onchange=async e=>{
    const control=e.target,file=control.files[0];control.value='';
    if(!file||form.disabled)return;
    try{
      if(file.size>65536)throw Error('La ficha supera 64 KiB.');
      const text=await file.text();
      if(form.disabled||!form.isConnected)return;
      if(control===input)sheet.value=text;
      else{
        const record=JSON.parse(text);
        if(record.version!==1)throw Error('Selecciona una ficha previa, no un informe.');
        const p=survey.register(record.plan);
        clear();name.value=p.name;site.value=p.site;source.value=p.source;tolerance.value=p.toleranceMm;
        sheet.value=p.lines.map(l=>[l.role==='fit'?'ajuste':'control',l.a,l.b,l.meters,l.zone].join(';')).join('\n');
        for(const [key,f] of Object.entries(fields))f.value=p.field?.[key]??'';
      }
      validate();
    }catch(error){hint.textContent=error.message;}
  };
  return {form,plan,validate,clear};
}

const mm=n=>Number.isFinite(n)?n.toLocaleString('es-EC',{maximumFractionDigits:3})+' mm':'—';
const summary=v=>'Mediana '+mm(v.medianMm)+' · P95 '+mm(v.p95Mm)+' · Máximo '+mm(v.maxMm);
async function openReport(file,current){
  if(!file||file.size>4*1024*1024)throw Error('Selecciona un informe JSON de hasta 4 MiB.');
  return evidence.read(JSON.parse(await file.text()),current);
}

function comparePanel({node,button},parent){
  const box=node('details',undefined,parent);box.className='ed-survey survey-compare';
  node('summary','Comparar dos capturas',box);
  node('small','Usa dos informes JSON de Studio del mismo lugar con los mismos puntos. Cambia el recorrido y el operador o el equipo. Esta comparación se procesa en tu dispositivo.',box);
  const files=['Primera captura','Segunda captura'].map((name,i)=>{
    const f=node('input',undefined,node('label',name,box));
    Object.assign(f,{type:'file',accept:'.json',name:'survey-report-'+i});return f;
  });
  const status=node('p','',box);status.setAttribute('role','status');
  const result=node('section',undefined,box);
  let version=0;
  for(const f of files)f.onchange=async()=>{
    const run=++version;
    result.replaceChildren();
    if(files.some(e=>!e.files.length)){status.textContent='Selecciona los dos informes.';return;}
    status.textContent='Comprobando las dos revisiones…';
    try{
      const [a,b]=await Promise.all(files.map(input=>openReport(input.files[0])));
      if(run!==version||!box.isConnected)return;
      const diff=evidence.compare(a,b),v=diff.validation;
      status.textContent=diff.status==='repeat'?'Repite con otra persona o equipo.':survey.states[diff.status];
      for(const [i,r] of [a,b].entries()){
        node('strong',(i?'B':'A')+' · '+r.plan.name+' · Revisión '+r.revision+' · ±'+mm(r.plan.toleranceMm),result);
        node('small',survey.states[r.result]+' · '+summary(r.validation),result);
        if(r.support)node('small','Vértices a ≤ '+mm(r.support.radiusMm)+' de las marcas · '+r.support.nearby+' de '+r.support.tested,result);
      }
      node('p','Diferencia B − A · '+v.count+' de '+v.planned+' controles · '+v.over+' fuera del margen común de ±'+mm(diff.toleranceMm),result);
      node('small',summary(v)+' · Sesgo '+mm(v.biasMm),result);
      node('small','Se usa la menor tolerancia registrada para comparar las distancias marcadas. Cada captura conserva su límite. La precisión de la superficie completa queda pendiente de un control propio.',result);
      const rows=node('details',undefined,result);
      node('summary','Diferencias por distancia',rows);
      for(const r of diff.rows)node('p',r.a+' – '+r.b+' · '+r.zone+' · '+(r.errorMm==null?'Pendiente':mm(r.errorMm)+
        (r.within?'':' · Fuera de margen'))+(Math.abs(r.referenceChangeMm)>.000001?' · Cambio de referencia '+mm(r.referenceChangeMm):''),rows);
      button(result,'Guardar comparación JSON',()=>download(JSON.stringify(diff,null,2),'comparacion-capturas.json'));
    }catch(error){if(run===version)status.textContent=error.message;}
  };
}

function mobile(ui,parent){
  const {node}=ui;
  const box=node('details',undefined,parent);box.className='survey-field';
  node('summary','Control dimensional',box);
  node('small','Prepara la ficha y guárdala por separado. Ábrela con tus fotos en Studio antes de calcular. La vista rápida del móvil sigue en escala relativa.',box);
  comparePanel(ui,box);
  const draft=node('details',undefined,box);node('summary','Preparar ficha de captura',draft);
  worksheet(ui,draft);
}

module.exports={worksheet,comparePanel,mobile,openReport};