'use strict';
const {plan,reviewTrack}=require('./CapturePlan.cjs');
const gpsReader=require('exifr/dist/mini.umd.cjs');

function chart(canvas,p,track){
  const ctx=canvas.getContext('2d');
  const {width:w,height:h}=canvas;
  ctx.fillStyle='#071a23';ctx.fillRect(0,0,w,h);
  const list=track?track.path:p.points;
  if(!list.length)return;
  const xs=list.map(m=>m.x),ys=list.map(m=>m.y);
  const x0=Math.min(...xs),y0=Math.min(...ys),dx=Math.max(...xs)-x0,dy=Math.max(...ys)-y0;
  const scale=Math.min((w-56)/(dx||.001),(h-56)/(dy||.001));
  const project=(x,y)=>[w/2+(x-x0-dx/2)*scale,h/2-(y-y0-dy/2)*scale];
  if(track){
    const cw=Math.max(4,dx*scale/track.cols),ch=Math.max(4,dy*scale/track.rows);
    for(const c of track.cells){
      ctx.fillStyle=c.sure>=3?'#137f70':c.possible<3?'#aa4336':'#a47729';
      const [x,y]=project(c.x,c.y);ctx.fillRect(x-cw/2,y-ch/2,cw+1,ch+1);
    }
  }
  ctx.beginPath();
  for(const {x,y} of list)ctx.lineTo(...project(x,y));
  ctx.lineWidth=2;ctx.strokeStyle=track?'#fbf4cc':'#48d4c5';ctx.stroke();
  for(const [i,m] of list.entries()){
    const [x,y]=project(m.x,m.y);
    ctx.beginPath();ctx.arc(x,y,i===0?7:3.7,0,Math.PI*2);
    ctx.fillStyle=i===0?'#ffd179':'#e4faff';ctx.fill();
  }
  if(track)for(const [i,c] of track.priority.entries()){
    const [x,y]=project(c.x,c.y);
    ctx.fillStyle='#061720';ctx.beginPath();ctx.arc(x,y,14,0,2*Math.PI);ctx.fill();
    ctx.font='bold 18px sans-serif';ctx.textAlign='center';ctx.fillStyle='#ffebbd';ctx.fillText(String(i+1),x,y+6);
  }
}

async function readPositions(files,update,signal){
  if(files.length>160||files.length<3)throw Error('Selecciona de 3 a 160 JPG del mismo vuelo.');
  const rows=[];
  for(let i=0;i<files.length;i++){
    signal.throwIfAborted();
    update(i+1);
    const file=files[i];
    let tag;
    try{
      const bytes=await file.slice(0,256*1024).arrayBuffer();
      tag=await gpsReader.gps(bytes);
    }catch{/* A missing or broken tag stays unlocated. */}
    rows.push({id:i+1,latitude:tag?.latitude,longitude:tag?.longitude});
  }
  signal.throwIfAborted();
  return rows;
}

function open({source=[],mode='aerial',signal}={}){
  const box=document.createElement('dialog'),life=new AbortController();
  box.className='scan-options capture-plan';box.setAttribute('aria-label','Plan de captura');
  const add=(tag,parent=box,text='')=>{
    const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  };
  const btn=(text,fn,parent)=>{
    const b=add('button',parent,text);b.type='button';b.onclick=fn;return b;
  };
  function close(){
    if(life.signal.aborted)return;
    life.abort();signal?.removeEventListener('abort',close);
    box.close();box.remove();
  }
  if(signal?.aborted)return;
  signal?.addEventListener('abort',close,{once:true});
  box.oncancel=e=>{e.preventDefault();close();};
  box.onkeydown=e=>e.stopPropagation();
  const title=add('div');title.className='capture-plan-title';
  add('h2',title,'Plan de captura');btn('Cerrar',close,title);
  const kind=add('select');kind.name='plan-mode';kind.setAttribute('aria-label','Tipo de captura');
  for(const [key,text] of [['aerial','Dron · terreno desde arriba'],['wall','Interior o fachada · pasadas paralelas'],['object','Objeto · vueltas a varias alturas']])
    add('option',kind,text).value=key;
  kind.value=mode;
  const advice=add('small');
  const grid=add('div');grid.className='capture-fields';
  const inputs={},labels={};
  function field(parent,key,label,min,max,value){
    const row=add('label',parent);
    labels[key]=add('span',row,label);
    const input=add('input',row);
    inputs[key]=input;
    Object.assign(input,{type:'number',name:'plan-'+key,step:'any',min,max,value,required:true});
    input.oninput=render;
  }
  field(grid,'width','Ancho (m)',.05,50000,100);
  field(grid,'length','Largo (m)',.05,50000,150);
  field(grid,'distance','Altura sobre terreno (m)',.05,5000,40);
  field(grid,'fov','Ángulo horizontal (°)',10,150,74);
  const tools=add('details');add('summary',tools,'Resolución, solape y movimiento');
  const settings=add('div',tools);settings.className='capture-fields';
  field(settings,'px','Ancho de foto (px)',240,16384,4000);
  field(settings,'py','Alto de foto (px)',240,16384,3000);
  field(settings,'front','Solape frontal (%)',60,95,80);
  field(settings,'side','Solape lateral (%)',50,95,70);
  field(settings,'speed','Desplazamiento (m/s)',0,100,4);
  field(settings,'shutter','Exposición 1 / (s)',1,64000,800);
  const headline=add('strong');headline.setAttribute('role','status');
  const detail=add('div');
  const canvas=add('canvas');canvas.width=640;canvas.height=300;canvas.setAttribute('aria-label','Esquema de posiciones relativas');
  const note=add('small');
  const download=btn('Descargar plan relativo CSV',()=>{
    if(!current?.points.length)return;
    const lines=current.points.map((p,i)=>[i+1,p.row,p.x.toFixed(3),p.y.toFixed(3),p.z?.toFixed(3)??''].join(','));
    const file=new Blob([['foto,pasada,x_m,y_m,altura_objeto_m',...lines].join('\r\n')],{type:'text/csv'});
    const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download='plan-'+kind.value+'.csv';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  });
  download.name='plan-csv';download.className='primary';
  const gps=add('details');gps.name='plan-gps';add('summary',gps,'Revisar un vuelo con las etiquetas GPS');
  add('small',gps,'Solo para terreno plano, misma altura sobre el suelo y cámara vertical. Ajusta arriba la lente, el formato y la altura reales. Se leen las posiciones en el dispositivo. La revisión no envía fotos ni genera coordenadas de vuelo.');
  const pick=add('input',gps);pick.type='file';pick.multiple=true;pick.accept='.jpg,.jpeg';pick.name='plan-files';
  pick.setAttribute('aria-label','JPG originales del vuelo');
  let rows,waiting=false,current;
  const go=btn('Leer GPS de las fotos',async()=>{
    if(waiting)return;
    const files=pick.files.length?[...pick.files].sort((a,b)=>a.name.localeCompare(b.name,'es',{numeric:true})):source;
    go.disabled=pick.disabled=waiting=true;rows=null;result.textContent='';map.hidden=legend.hidden=true;
    try{
      rows=await readPositions(files,n=>result.textContent='Leyendo posición '+n+' de '+files.length,life.signal);
      render();
    }catch(e){result.textContent=e.message;}
    finally{go.disabled=pick.disabled=waiting=false;}
  },gps);
  go.name='plan-audit';
  if(source.length)add('small',gps,'Si no eliges archivos se usan las '+source.length+' fotos de la selección actual, en orden de captura.');
  const result=add('p',gps);result.setAttribute('role','status');
  const map=add('canvas',gps);map.width=640;map.height=380;map.hidden=true;
  map.setAttribute('aria-label','Cobertura estimada de las posiciones GPS. Norte hacia arriba.');
  const legend=add('small',gps);legend.hidden=true;
  pick.onchange=()=>{rows=null;map.hidden=legend.hidden=true;result.textContent='';};
  function render(){
    current=null;
    headline.textContent=detail.textContent=note.textContent='';
    map.hidden=legend.hidden=canvas.hidden=download.disabled=true;
    if(rows)result.textContent='';
    const values={mode:kind.value};
    for(const [k,input] of Object.entries(inputs)){
      if(!input.checkValidity()){headline.textContent='Revisa '+labels[k].textContent;return;}
      values[k]=input.valueAsNumber;
    }
    const f=x=>x.toLocaleString('es-EC',x&&Math.abs(x)<.1?{maximumSignificantDigits:2}:{maximumFractionDigits:2});
    try{
      const p=current=plan(values),lens=p.lens;
      headline.textContent=p.total+' fotos · '+p.rows+(p.turn?' vueltas':' pasadas')+' de '+p.per+' · '+(lens.pixel*100).toLocaleString('es-EC',{maximumSignificantDigits:3})+' cm/px';
      detail.textContent='Cada toma abarca unos '+f(lens.width)+' × '+f(lens.height)+' m en el plano de referencia. '+
        (p.turn?'Paso angular de '+f(p.turn)+'°. ':('Separación de '+f(p.step)+' m entre fotos y '+f(p.gap)+' m entre pasadas. '))+
        (kind.value==='aerial'?'Orientación sugerida a lo '+(p.turned?'ancho':'largo')+'. ':'')+
        (p.interval?'Intervalo máximo '+f(p.interval)+' s. Desenfoque por movimiento estimado '+f(p.blur)+' px. ':'')+
        (p.blur>1?'Puede perder detalle. Prueba menor velocidad o exposición más corta. ':'')+
        (p.tooWide?'El objeto puede quedar recortado. Revisa la distancia. ':'')+
        (p.total>160?'Supera las 160 vistas por lote. Divide en zonas con solape.':'');
      download.disabled=canvas.hidden=!p.points.length;
      if(p.points.length)chart(canvas,p);
      note.textContent='Valores de ejemplo editables. La resolución de la foto y el solape previstos no garantizan precisión física. '+
        (p.turn?'Las vueltas se superponen en planta. ':'')+'El CSV sirve como guía visual. No controla el dron ni evalúa obstáculos.';
      if(!rows||gps.hidden)return;
      const t=reviewTrack(rows,lens);
      chart(map,null,t);map.hidden=legend.hidden=false;
      result.textContent=t.sites+' posiciones distintas · '+t.missing+' sin GPS · '+t.jumps.length+' saltos mayores que la diagonal de una foto. '+
        (t.jumps.length?'Revisa '+t.jumps.slice(0,4).map(([a,b])=>a+'–'+b).join(', ')+'. ':'')+
        (t.priority.length?'Zonas por comprobar cerca de '+t.priority.map((a,i)=>'marca '+(i+1)+' (foto '+a.id+')').join(', ')+'.':'Todas las celdas tienen tres posiciones teóricas o más.');
      legend.textContent='Norte arriba. Se evalúa el rectángulo de posiciones, que puede incluir zonas ajenas al vuelo. Verde indica tres o más encuadres previstos, ámbar depende de la orientación y rojo tiene menos de tres incluso en el mejor caso. El GPS puede tener error. Confirma con la reconstrucción.';
    }catch(e){if(current)result.textContent=e.message;else headline.textContent=e.message;}
  }
  kind.onchange=()=>{
    const aerial=kind.value==='aerial',object=kind.value==='object';
    gps.hidden=!aerial;
    labels.width.textContent=object?'Diámetro (m)':'Ancho (m)';
    labels.length.textContent=aerial?'Largo (m)':'Alto (m)';
    labels.distance.textContent=aerial?'Altura sobre terreno (m)':'Distancia al frente (m)';
    advice.textContent=aerial?'Usa el ángulo horizontal del recorte activo y altura sobre el terreno. Para paredes cambia a Fachada.':
      object?'Rodea el objeto inmóvil desde varias alturas. Mantén la lente y el objeto en cuadro.':
      'Mantén la cámara de frente y avanza de lado. Repite desde otra altura con referencias comunes en las esquinas.';
    const sample=aerial?[100,150,40,4]:object?[.5,.7,.9,.15]:[6,3,2,.4];
    ['width','length','distance','speed'].forEach((k,i)=>inputs[k].value=sample[i]);
    render();
  };
  kind.onchange();
  document.body.append(box);box.showModal();
  return close;
}
module.exports={open,readPositions};
