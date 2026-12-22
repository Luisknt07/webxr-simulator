import {coverageSummary,directions} from '../../packages/scene-capture/ScanCoverage.mjs';
import {anchorDirection,repairHint} from '../../packages/scene-capture/CaptureGuide.mjs';
import {track} from '../../packages/scene-capture/SceneWalk.mjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';
import {depthWorker} from './ScanProject.js';

const pct=(n,total)=>(100*n/total).toLocaleString('es-EC',{maximumFractionDigits:1})+' %';
const heading=a=>a===0?'Frente':a===180?'Atrás':Math.abs(a)+'° '+(a<0?'izq.':'der.');
const caption=({yaw,pitch})=>Math.abs(pitch)===90?(pitch>0?'Cenit':'Nadir'):
  heading(yaw)+(pitch>0?' · 30° arriba':pitch<0?' · 30° abajo':'');
const colors=[[27,46,61],[104,229,197],[248,185,91]];

export function inspectCoverage({node,button,session,model,component,stations,initial,source,observedGroup,close,look,repair}){
  const box=node('dialog',undefined,document.body);
  box.className='scan-options coverage-inspector';
  box.setAttribute('aria-label','Cobertura 360°');
  const header=node('div',undefined,box);
  node('h2','Cobertura 360°',header);
  button(header,'Volver',close);
  box.oncancel=e=>{e.preventDefault();close();};
  box.onkeydown=e=>e.stopPropagation();
  const fused=model.fused?.[component],group=model.groups[component];
  const useFusion=!source&&fused?.every(m=>m.observed);
  const layers=observedGroup||(useFusion?fused:group);
  const kind=observedGroup?(useFusion?'Fusión observada':'Malla observada'):
    useFusion?'Malla fusionada':'Malla de las cámaras';
  node('small',kind+' · Grupo '+(component+1)+' · Sin fotos de fondo',box);
  const position=node('select',undefined,box);
  position.name='coverage-position';position.setAttribute('aria-label','Posición del recorrido');
  const canvas=node('canvas',undefined,box);
  canvas.setAttribute('aria-label','Mapa de la malla alrededor de esta posición. Elige una dirección en la lista o en el mapa.');
  const axes=node('div',undefined,box);axes.className='coverage-axes';
  for(const text of ['Atrás','Izq.','Frente','Der.','Atrás'])node('span',text,axes);
  const sector=node('select',undefined,box);
  sector.name='coverage-direction';sector.setAttribute('aria-label','Dirección respecto a la cámara');
  directions.forEach((angle,i)=>node('option',caption(angle),sector).value=i);
  const legend=node('div',undefined,box);legend.className='coverage-numbers';
  const values=['Observada','Estimada','Sin malla'].map((title,i)=>{
    const item=node('span',title,legend);
    const value=node('b','—',item);value.style.color=i===2?'#fff':'rgb('+colors[i]+')';return value;
  });
  const info=node('small','Calculando la posición seleccionada…',box);
  info.setAttribute('role','status');
  const actions=node('div',undefined,box);
  const show=button(actions,'Ver en 3D',()=>{close();look(current,directions[sector.selectedIndex]);});
  show.name='coverage-look';show.disabled=true;
  const worst=button(actions,'Mayor hueco',()=>{
    const index=sector.selectedIndex;
    const target=coverageSummary([...results.values()])[index].worst;
    if(target!=null)select(target);
  });
  worst.disabled=true;
  const goal=session.goal||session.route.lastGoal;
  const anchor=goal?stations.findIndex(s=>session.shots[s.index]===goal.anchor):-1;
  const focus=goal?directions.findIndex(d=>d.yaw===goal.yaw&&d.pitch===goal.pitch):-1;
  const resume=anchor>=0&&focus>=0;
  const note=node('small','',box);
  const add=button(box,'Añadir tomas aquí',async()=>{
    if(add.disabled||disposed)return;
    add.disabled=true;
    const t=Math.floor(current),i=stations[t].index;
    const angle=localDirection();
    const before=results.get(t)?.counts[directions.indexOf(angle)];
    const baseline=before?{missing:before.missing,pixels:settings.pixels,kind,focal:settings.focal}:undefined;
    try{
      await session.setGoal(i,angle,baseline);
      if(!disposed)repair();
    }catch(e){note.textContent=e.message;add.disabled=false;}
  });
  add.name='coverage-add';add.className='primary';add.hidden=session.locked;add.disabled=true;
  const progress=node('progress',undefined,box);
  progress.setAttribute('aria-label','Posiciones analizadas');
  const summary=node('small','Preparando el recorrido…',box);
  const links=model.registration?.[component]?.revisits;
  if(links?.length){
    const count=links.filter(r=>!r.reason).length;
    node('small',count+' enlaces de revisita aceptados · '+(links.length-count)+' descartados.',box);
  }
  const download=button(box,'Guardar informe de cobertura',exportReport);
  download.name='coverage-report';download.disabled=true;
  const help=node('details',undefined,box);
  node('summary','Cómo leer este mapa',help);
  node('small','El centro apunta al frente de la cámara. Ambos extremos se unen detrás. Arriba y abajo ves el techo y el suelo. Toca el mapa para elegir un ángulo. Los porcentajes corresponden a una ventana vertical de referencia en esa dirección.',help);
  node('small','Verde indica triángulos con respaldo multivista en los tres vértices. Ámbar incluye estimaciones. El fondo oscuro queda sin malla. Las superficies ocultas se revisan desde otra posición. En objetos y fachadas, un hueco también puede ser espacio exterior.',help);
  const results=new Map();
  if(resume)sector.selectedIndex=focus;
  let current=resume?anchor:Math.round(initial*2)/2,worker,settings,picture,busy=false,cursor=0,disposed=false,saving=false;

  function localDirection(){
    const dir=directions[sector.selectedIndex];
    if(Number.isInteger(current))return dir;
    // Choose the previous real station even if this virtual step has no frame.
    const t=Math.floor(current),basis=results.get(t)?.pose||track(stations).sample(t);
    return anchorDirection(results.get(current).pose,basis,dir);
  }
  function render(){
    const row=results.get(current),dir=sector.selectedIndex;
    if(!row||picture?.t!==current){
      add.disabled=show.disabled=true;canvas.hidden=true;note.textContent='';
      for(const value of values)value.textContent='—';
      info.textContent='Calculando la posición seleccionada…';return;
    }
    const {seen,estimated,missing,occluded}=row.counts[dir],{pixels,side}=settings;
    [seen,estimated,missing].forEach((n,i)=>values[i].textContent=pct(n,pixels));
    if(!settings.observedMask)values[0].textContent=values[1].textContent='Sin datos';
    info.textContent=(missing>pixels*.05?'Falta superficie en esta dirección. ':estimated>seen?'Predomina la estimación. ':'')+
      (settings.observedMask?'Malla en '+pct(pixels-missing,pixels)+'. ':'Modelo sin etiquetas de profundidad. Recalcula con originales. ')+
      'Con otra capa detrás · '+pct(occluded,pixels)+'.';
    add.disabled=show.disabled=false;
    const before=goal?.baseline;
    const same=resume&&current===anchor&&dir===focus&&before?.kind===kind&&
      before.pixels===pixels&&Math.abs(before.focal-settings.focal)<.0001;
    const comparison=same?'Sin malla antes '+pct(before.missing,pixels)+' · ahora '+pct(missing,pixels)+'. ':'';
    note.textContent=comparison+(session.locked?'Reabre la ruta para añadir fotos.':
      'Desde la vista '+session.sourceNumber(stations[Math.floor(current)].index)+' · '+repairHint(localDirection()));
    canvas.hidden=false;
    const w=canvas.width=4*side,h=canvas.height=2*side;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(w,h);
    for(let k=0;k<w*h;k++){
      const color=colors[picture.map[k]];
      image.data[k*4]=color[0];image.data[k*4+1]=color[1];image.data[k*4+2]=color[2];image.data[k*4+3]=255;
    }
    ctx.putImageData(image,0,0);
    ctx.strokeStyle='#ecffff42';ctx.lineWidth=1;
    for(let i=1;i<12;i++)ctx.strokeRect(i*w/12,0,w,h);
    for(let j=1;j<6;j++)ctx.strokeRect(0,j*h/6,w,h);
    const {yaw,pitch}=directions[dir];
    const x=(yaw/360+.5)*w,y=(.5-pitch/180)*h;
    for(const p of [x,x-w,x+w]){
      ctx.beginPath();ctx.arc(p,y,7,0,Math.PI*2);ctx.strokeStyle='#001518';ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
    }
  }
  canvas.onclick=event=>{
    const r=canvas.getBoundingClientRect();
    const x=Math.round(((event.clientX-r.left)/r.width-.5)*24);
    const p=(.5-(event.clientY-r.top)/r.height)*180;
    sector.selectedIndex=Math.abs(p)>60?(p>0?72:73):(x+24)%24+(p>15?24:p< -15?48:0);
    render();
  };
  sector.onchange=render;
  function select(t){current=t;position.value=String(t);render();pump();}
  position.onchange=()=>select(Number(position.value));
  function pump(){
    if(busy||!settings||disposed)return;
    while(cursor<settings.positions.length&&results.has(settings.positions[cursor]))cursor++;
    const withMap=picture?.t!==current,t=withMap?current:settings.positions[cursor];
    if(t==null)return;
    busy=true;worker.postMessage({coverage:{t,withMap}});
  }
  function receive({data}){
    if(disposed)return;
    if(data.error){fail(data.error);return;}
    if(data.settings){
      settings=data.settings;
      for(const t of settings.positions){
        const a=session.sourceNumber(stations[Math.floor(t)].index),b=session.sourceNumber(stations[Math.ceil(t)].index);
        node('option',a===b?'Vista '+a:'Entre vistas '+a+' y '+b,position).value=t;
      }
      position.value=String(current);
      progress.max=settings.positions.length;
    }
    const {map,...sample}=data.sample;
    results.set(sample.t,sample);busy=false;
    if(map){picture={t:sample.t,map};render();}
    progress.value=results.size;
    summary.textContent=results.size+' de '+settings.positions.length+' posiciones analizadas';
    const complete=results.size===settings.positions.length;
    if(complete){
      worst.disabled=false;download.disabled=saving;
      const averages=[0,6,12,18].map(i=>{
        let sum=0;
        for(const row of results.values())sum+=row.counts[i].missing;
        return heading(directions[i].yaw)+' '+pct(results.size*settings.pixels-sum,results.size*settings.pixels);
      });
      summary.textContent+=' · Malla media por dirección · '+averages.join(' · ')+
        (settings.breaks.length?' · '+settings.breaks.length+' saltos sin interpolar':'');
    }
    pump();
  }
  async function exportReport(){
    if(saving)return;
    download.disabled=saving=true;
    try{
      const samples=settings.positions.map(t=>results.get(t));
      const captures=[];
      // Hash originals only on explicit export, one at a time. Never send
      // images, names, EXIF or locations to the worker or the report.
      for(const {index,width,height,focal} of stations){
        if(disposed)return;
        const item=session.assets.get(session.shots[index]);
        const file=item?.file;
        let digest=null;
        if(file&&crypto.subtle){
          const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
          digest=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
        }
        captures.push({index,width,height,focal,nativeWidth:item?.width,nativeHeight:item?.height,sha256:digest});
        download.textContent='Verificando fotos · '+captures.length+'/'+stations.length;
      }
      if(disposed)return;
      const report={format:'smart-twin-coverage/1',solver:model.solver,refined:!!model.refined,
        component,deferred:useFusion?fused[0].deferred:undefined,layer:useFusion?'fused':'original',observedOnly:!!observedGroup,settings,captures,
        revisits:links,summary:coverageSummary(samples),samples};
      surface.download(new Blob([JSON.stringify(report)],{type:'application/json'}),'cobertura-360.json','application/json');
    }catch{summary.textContent='No se pudo generar el informe. El proyecto se conserva.';}
    finally{download.disabled=saving=false;download.textContent='Guardar informe de cobertura';}
  }
  function fail(message){
    worker?.terminate();busy=true;
    info.textContent=message;summary.textContent='Vuelve al modelo para intentarlo otra vez.';
    add.disabled=position.disabled=sector.disabled=show.disabled=worst.disabled=download.disabled=true;
  }
  box.showModal();
  try{
    worker=depthWorker();
    worker.onerror=()=>fail('Se interrumpió el análisis local.');
    worker.onmessage=receive;
    busy=true;
    const meshes=layers.map(({positions,triangles,observed})=>({positions,triangles,observed}));
    worker.postMessage({coverage:{meshes,stations,t:current,withMap:true}});
  }catch{fail('No se pudo iniciar el análisis local.');}
  return ()=>{disposed=true;worker?.terminate();box.close();box.remove();};
}
