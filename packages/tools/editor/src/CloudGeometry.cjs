'use strict';
const {full}=require('../../../project-model/shared/point-cloud.cjs');
const {node,action}=require('../../../navigation-ui/TourMapDialog.cjs');
const {viewport,download}=require('../../../scene-capture/CaptureSurface.cjs');
const {inside,equal,sample,selected,history,islands,projection,filteredPLY}=require('./CloudSelection.cjs');

const fmt=n=>n.toLocaleString('es-EC',{maximumFractionDigits:4});
const row=parent=>node(parent,'div',undefined,'st-geo-row');
const corners=box=>Array.from({length:8},(_,i)=>[box[i&1?3:0],box[i&2?4:1],box[i&4?5:2]]);
const near=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const midpoint=b=>b.slice(0,3).map((v,i)=>(v+b[i+3])/2);
const axis='XYZ';

// Render from the frozen sample, outside the tour's WebGL context. Resize
// the depth and color buffers only when the viewport changes.
function rasterizer(){
  let pixels,zBuffer;
  return function raster(ctx,frame,left,top,scale,points,flags,box,proposals){
    const {width:w,height:h}=ctx.canvas;
    if(!w||!h)return;
    if(!pixels||pixels.width!==w||pixels.height!==h){
      pixels=ctx.createImageData(w,h);zBuffer=new Float32Array(w*h);
    }
    const {xyz,rgb,count}=points,{h:u,v,depth}=frame;
    const ratio=ctx.getTransform().a,k=scale*ratio;
    const cx=ratio*left+frame.width*k/2,cy=ratio*top+frame.height*k/2;
    const rgba=pixels.data;rgba.fill(0);zBuffer.fill(-Infinity);
    const radius=Math.min(3,Math.max(1,Math.round(Math.sqrt(w*h/count)*.45)));
    for(let i=0,j=0;i<count;i++,j+=3){
      if(flags&&!flags[i])continue;
      const a=xyz[j]-.5,b=xyz[j+1]-.5,c=xyz[j+2]-.5;
      const x=Math.round(cx+k*(u[0]*a+u[1]*b+u[2]*c));
      const y=Math.round(cy+k*(v[0]*a+v[1]*b+v[2]*c));
      if(x<0||y<0||x>=w||y>=h)continue;
      const selected=box&&inside(box,xyz[j],xyz[j+1],xyz[j+2]);
      const proposed=proposals?.[i];
      // Bring selected points to the front, even behind a roof or wall.
      const z=depth[0]*a+depth[1]*b+depth[2]*c+(proposed?6:selected?3:0);
      const r=proposed?255:selected?rgb[j]*.36:rgb[j];
      const g=proposed?89:selected?150+rgb[j+1]*.4:rgb[j+1];
      const blue=proposed?131:selected?140+rgb[j+2]*.4:rgb[j+2];
      for(let py=Math.max(0,y-radius);py<=Math.min(h-1,y+radius);py++){
        for(let px=Math.max(0,x-radius);px<=Math.min(w-1,x+radius);px++){
          const id=py*w+px;
          if(z<=zBuffer[id])continue;
          zBuffer[id]=z;
          rgba[4*id]=r;rgba[4*id+1]=g;rgba[4*id+2]=blue;rgba[4*id+3]=255;
        }
      }
    }
    ctx.putImageData(pixels,0,0);
  };
}

function openGeometry({engine,data,url,commit,closed}){
  const points=sample(engine),edits=history(data,points),original=edits.current;
  let selection=data.clip.slice(),frame,pan=false,yaw=.57,pitch=.42,proposals=[],marked;
  let ticket,exporting,conflict=false;
  const raster=rasterizer(),dialog=node(document.body,'dialog',undefined,'st-survey st-geometry');
  dialog.setAttribute('aria-label','Editar geometría de la captura');
  const header=node(dialog,'header'),title=node(header,'div');
  node(title,'strong','Editar geometría');
  node(title,'small',fmt(points.count)+' puntos de muestra · '+fmt(engine.meta.count)+' en origen');
  const undo=action(header,'Deshacer',()=>step(-1)),redo=action(header,'Rehacer',()=>step(1));
  undo.title='Ctrl + Z';redo.title='Ctrl + Mayús + Z';
  const main=node(dialog,'main'),tools=node(main,'div');
  const plane=node(node(tools,'label','Vista'),'select');plane.name='geometry-plane';
  for(const [id,text] of [['top','Planta'],['front','Frente'],['side','Perfil'],['orbit','Órbita 3D']])
    node(plane,'option',text).value=id;
  plane.onchange=resetView;
  const move=action(tools,'Mover vista',()=>{
    pan=!pan;move.setAttribute('aria-pressed',String(pan));help();
  });
  for(const [label,n,help] of [['−',.75,'Alejar'],['+',1.35,'Acercar'],['Encajar',0,'Encajar en pantalla']])
    action(tools,label,()=>view.zoom(n)).setAttribute('aria-label',help);
  const compare=action(tools,'Original',()=>{
    compare.setAttribute('aria-pressed',String(!comparing()));help();invalidate();
  });
  compare.setAttribute('aria-pressed','false');
  const comparing=()=>compare.getAttribute('aria-pressed')==='true';
  const trace=engine.simulation.track?.trace?.map(({x,y,z})=>{
    const p=data.up==='z'?[x,-z,y]:[x,y,z];
    return p.map((v,i)=>.5+v/(engine.contacts.scale*Math.max(1e-7,points.extent[i])));
  });
  const area=node(main,'section'),canvas=node(area,'canvas');
  canvas.setAttribute('aria-label','Nube de puntos. Selecciona un rectángulo o escribe los límites de cada eje.');
  const hint=node(main,'small');
  const aside=node(dialog,'aside'),caption=row(aside);
  node(caption,'strong','Volumen seleccionado');
  action(caption,'Todo',()=>select(full));
  const dimensions=node(aside,'div',undefined,'st-geo-size');
  const stats=node(aside,'small');
  let showPath;
  if(trace?.length){
    const label=node(aside,'label',undefined,'st-survey-check st-geo-trace');
    showPath=node(label,'input');showPath.type='checkbox';showPath.checked=true;
    showPath.onchange=invalidate;
    node(label,'span','Ruta actual de la simulación');
  }
  const controls=row(aside);
  const keep=action(controls,'Conservar',()=>apply('clip'),'primary');
  const hide=action(controls,'Ocultar zona',()=>apply('hide'));
  const limits=node(aside,'div',undefined,'st-geo-limits'),inputs=[];
  for(const label of ['Eje','Mínimo %','Máximo %'])node(limits,'small',label);
  for(let i=0;i<3;i++){
    node(limits,'strong',axis[i]);
    for(const j of [i,i+3]){
      const input=inputs[j]=node(limits,'input');
      Object.assign(input,{name:'cloud-limit-'+j,type:'number',min:0,max:100,step:'any',inputMode:'decimal'});
      input.setAttribute('aria-label',axis[i]+(j<3?' mínimo':' máximo')+' en porcentaje');
      input.onchange=()=>{
        const b=selection.slice();b[j]=input.valueAsNumber/100;
        if(!input.validity.valid||!Number.isFinite(b[j])||b[i]>=b[i+3]){
          input.value=percent(selection[j]);notice('Comprueba el intervalo de '+axis[i]+' entre 0 y 100 %.');return;
        }
        select(b);
      };
    }
  }
  const extra=row(aside);
  const reset=action(extra,'Quitar recorte',()=>apply('reset'));
  const barrier=action(extra,'Crear barrera',()=>apply('barrier'),'scan-add-barrier');
  const review=node(aside,'details',undefined,'st-geo-review');
  node(review,'summary','Limpieza de puntos aislados');
  node(review,'p','Busca grupos pequeños separados del conjunto principal. Revisa en otra vista si son detalles reales antes de ocultarlos.');
  const sensitivity=node(node(review,'label','Separación entre grupos'),'select');
  for(const [value,label] of [[48,'Grande'],[72,'Media'],[112,'Pequeña']])
    node(sensitivity,'option',label).value=value;
  sensitivity.value=72;sensitivity.onchange=clearProposals;
  action(review,'Buscar grupos aislados',search);
  const findings=node(review,'div');
  const list=node(aside,'details'),summary=node(list,'summary'),zones=node(list,'div');
  const scale=data.survey?.result==='passed'?'Escala verificada. Las dimensiones de la selección son estimaciones.':
    'Escala sin validar. Las dimensiones se estiman con la unidad elegida para la visita.';
  node(aside,'small',scale);
  if(engine.meta.format==='PLY'){
    const file=node(aside,'details');
    node(file,'summary','Exportar nube filtrada');
    node(file,'p','Copia todos los vértices visibles del PLY binario sin caras. Conserva los atributos originales. El recorrido y las barreras se guardan en el proyecto.');
    action(file,'Descargar copia PLY',exportCopy,'st-geo-export');
  }
  const footer=node(dialog,'footer'),status=node(footer,'span');status.setAttribute('role','status');
  action(footer,'Cancelar',close);
  const save=action(footer,'Aplicar al recorrido',()=>{
    if(exporting)return notice('Espera a que termine la copia o cancélala.');
    try{
      const reason=commit(edits.current,conflict);
      if(reason){
        conflict=true;save.textContent='Aplicar y revisar ruta';
        notice(reason+' Deshaz el cambio o ajusta la ruta antes de guardar.');return;
      }
      close();
    }catch(e){notice(e.message);}
  },'primary');
  const view=viewport(canvas,draw,pick,()=>true,gesture);
  dialog.oncancel=e=>{e.preventDefault();close();};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(!(e.ctrlKey||e.metaKey)||e.target.tagName==='INPUT')return;
    if(e.code==='KeyZ'||e.code==='KeyY'){e.preventDefault();step(e.shiftKey||e.code==='KeyY'?1:-1);}
  };
  dialog.onkeyup=e=>e.stopPropagation();
  dialog.showModal();resetView();refresh();
  return close;

  function close(){
    if(!dialog.isConnected)return;
    exporting?.abort();cancelAnimationFrame(ticket);view.disconnect();canvas.width=canvas.height=1;
    dialog.close();dialog.remove();closed();
  }
  function help(){
    canvas.style.cursor=pan||plane.value==='orbit'?'grab':'crosshair';
    const axes=frame.axes.map(i=>axis[i]).join(' / ');
    hint.textContent=comparing()?'Captura original sin recortes ni barreras. Pulsa Original para volver.':
      pan?'Arrastra para mover la vista. Desactiva Mover vista para editar.':
      plane.value==='orbit'?'Arrastra para girar. Selecciona en Planta, Frente o Perfil para ajustar el volumen.':
      axes+' · Arrastra un rectángulo o sus esquinas. Cambia de vista para ajustar la profundidad.';
  }
  function resetView(){
    frame=projection(plane.value,data.up,points.extent,yaw,pitch);
    pan=false;move.setAttribute('aria-pressed','false');
    view.reset(frame);help();
  }
  function gesture(x,y,zoom){
    if(pan)return;
    if(plane.value==='orbit'){
      const a=yaw,b=pitch;
      return {move(u,v){
        yaw=a-(u-x)*zoom*.009;pitch=Math.max(-1.55,Math.min(1.55,b+(v-y)*zoom*.009));
        frame=projection('orbit',data.up,points.extent,yaw,pitch);invalidate();
      }};
    }
    if(comparing())return;
    const initial=selection.slice(),start=[x,y],p=frame.project(initial),q=frame.project(initial.slice(3));
    for(const i of [0,1])for(const j of [0,1]){
      if(near([x,y],[i?p[0]:q[0],j?p[1]:q[1]])*zoom<=15){
        start[0]=i?q[0]:p[0];start[1]=j?q[1]:p[1];
      }
    }
    return {move:(u,v)=>select(frame.rect(initial,start,[u,v])),cancel:()=>select(initial)};
  }

  function invalidate(){
    if(!ticket)ticket=requestAnimationFrame(()=>{ticket=null;view.draw();});
  }
  function draw(ctx,image,left,top,scale){
    const before=comparing(),{flags,remaining}=edits.coverage;
    const box=before||equal(selection,full)||equal(selection,edits.current.clip)?null:selection;
    raster(ctx,frame,left,top,scale,points,before?null:flags,box,before?null:marked);
    if(before){stats.textContent='Muestra original · '+fmt(points.count)+' puntos';return;}
    const screen=p=>{
      const [x,y]=frame.project(p);return [left+x*scale,top+y*scale];
    };
    function outline(b,color,handles){
      ctx.strokeStyle=color;ctx.lineWidth=handles?2:1.4;
      ctx.beginPath();
      if(frame.axes.length){
        const [x,y]=screen(b),[u,v]=screen(b.slice(3));
        ctx.rect(x,y,u-x,v-y);ctx.stroke();
        if(handles)for(const px of [x,u])for(const py of [y,v]){
          ctx.beginPath();ctx.arc(px,py,5,0,2*Math.PI);ctx.fillStyle='#0d2931';ctx.fill();ctx.stroke();
        }
      }else{
        const nodes=corners(b).map(screen);
        nodes.forEach((point,i)=>{
          for(const bit of [1,2,4])if(!(i&bit)){ctx.moveTo(...point);ctx.lineTo(...nodes[i|bit]);}
        });
        ctx.stroke();
      }
    }
    if(!equal(edits.current.clip,full)){
      ctx.setLineDash([6,5]);outline(edits.current.clip,'#eafcff');ctx.setLineDash([]);
    }
    if(showPath?.checked){
      ctx.beginPath();ctx.moveTo(...screen(trace[0]));
      for(const p of trace)ctx.lineTo(...screen(p));
      ctx.lineWidth=5;ctx.strokeStyle='#09315e';ctx.stroke();
      ctx.lineWidth=2.5;ctx.strokeStyle='#77bcff';ctx.stroke();
    }
    for(const b of edits.current.barriers)outline(b,'#ffba63');
    outline(selection,'#78f8d9',true);
    proposals.forEach(({box:b},i)=>{
      outline(b,'#ff638b');
      // A one-cell outlier at the edge of a large scan can be subpixel.
      // Match its marker to the review list, even at the initial zoom.
      const [x,y]=screen(midpoint(b));
      ctx.fillStyle='#ff93af';ctx.strokeStyle='#341926';ctx.lineWidth=1.5;
      ctx.beginPath();ctx.arc(x,y,9,0,Math.PI*2);ctx.fill();ctx.stroke();
      ctx.fillStyle='#341926';ctx.font='bold 12px system-ui';ctx.textAlign='center';
      ctx.fillText(String(i+1),x,y+4);
    });
    const n=box?selected(points,flags,box):remaining;
    stats.textContent=fmt(n)+' seleccionados de '+fmt(remaining)+' visibles en la muestra';
  }
  function notice(text){status.textContent=text;}
  function percent(v){return String(Number((v*100).toFixed(6)));}
  function select(box){
    selection=box.slice();
    if(comparing()){compare.setAttribute('aria-pressed','false');help();}
    inputs.forEach((el,i)=>{el.value=percent(selection[i]);});
    const sizes=points.extent.map((v,i)=>v*(selection[i+3]-selection[i])*points.span*data.units);
    dimensions.textContent=sizes.map((v,i)=>axis[i]+' '+fmt(v)).join('  ×  ')+' m';
    keep.disabled=equal(selection,edits.current.clip);
    hide.disabled=barrier.disabled=equal(selection,full);
    invalidate();
  }
  function pick(x,y,zoom){
    if(pan||comparing())return;
    let closest,threshold=20;
    for(const {box} of proposals){
      const distance=near([x,y],frame.project(midpoint(box)))*zoom;
      if(distance<threshold){closest=box;threshold=distance;}
    }
    if(closest)focus(closest);
  }
  function focus(box){
    select(box);
    const projected=corners(box).map(frame.project);
    const spans=[0,1].map(i=>{
      const coords=projected.map(p=>p[i]);
      return Math.max(...coords)-Math.min(...coords);
    });
    const center=frame.project(midpoint(box));
    view.focus(...center,Math.max(80,spans[0]*1.6),Math.max(80,spans[1]*1.6));
  }
  function clearProposals(){
    proposals=[];marked=null;findings.replaceChildren();invalidate();
  }
  function search(){
    clearProposals();
    if(comparing()){compare.setAttribute('aria-pressed','false');help();}
    const {cuts}=edits.current;
    if(cuts.length>=8)return notice('Recupera una zona para liberar espacio.');
    proposals=islands(points,edits.coverage,Number(sensitivity.value)).slice(0,8-cuts.length);
    if(!proposals.length)return notice('No se encontraron grupos aislados con esta separación.');
    const {xyz,count}=points;
    marked=new Uint8Array(count);
    for(const {box} of proposals)for(let i=0,j=0;i<count;i++,j+=3){
      if(inside(box,xyz[j],xyz[j+1],xyz[j+2]))marked[i]=1;
    }
    notice('Pulsa un grupo para acercarte. Revisa cada zona rosa antes de ocultarla.');
    proposals.forEach(({box,size},i)=>{
      const group=row(findings);
      action(group,'Grupo '+(i+1)+' · '+fmt(size)+' pt',()=>focus(box));
      action(group,'Ocultar',()=>apply('hide',box));
    });
    if(proposals.length>1)action(findings,'Ocultar los '+proposals.length+' grupos',()=>apply('clean',proposals.map(p=>p.box)));
    action(findings,'Descartar sugerencias',clearProposals);
    findings.scrollIntoView({block:'start'});invalidate();
  }
  function apply(type,box=selection){
    try{
      if(edits.change(type,box))refresh();
    }catch(e){notice(e.message);}
  }
  function step(delta){
    if(delta<0?!edits.back:!edits.forward)return;
    edits.step(delta);refresh();
  }
  function refresh(){
    conflict=false;save.textContent='Aplicar al recorrido';clearProposals();
    const {clip,cuts,barriers}=edits.current;
    undo.disabled=!edits.back;redo.disabled=!edits.forward;
    reset.disabled=equal(clip,full);save.disabled=!!exporting||JSON.stringify(original)===JSON.stringify(edits.current);
    select(clip);
    zones.replaceChildren();
    list.hidden=!cuts.length&&!barriers.length;
    summary.textContent='Zonas ocultas '+cuts.length+'/8 · Barreras '+barriers.length+'/32';
    for(const [items,label,type] of [[cuts,'Zona','restore'],[barriers,'Barrera','remove']]){
      items.forEach((box,i)=>{
        const line=row(zones),title=label+' '+(i+1);
        action(line,title,()=>focus(box)).title='Acercar y seleccionar volumen';
        const verb=type==='restore'?'Recuperar':'Eliminar';
        action(line,verb,()=>apply(type,i)).setAttribute('aria-label',verb+' '+title);
      });
    }
    notice(save.disabled?'Selecciona y usa Conservar u Ocultar zona.':'Revisa el resultado y aplícalo al recorrido. El archivo original se conserva.');
  }
  async function exportCopy(event){
    const button=event.currentTarget;
    if(exporting){exporting.abort();return;}
    const {meta}=engine;
    exporting=new AbortController();
    const {signal}=exporting,initial=edits.current;
    save.disabled=true;button.textContent='Cancelar copia';
    try{
      notice('Leyendo el PLY original…');
      const file=await filteredPLY({url:new URL(url,document.baseURI)},meta,initial,signal,f=>notice('Filtrando puntos · '+Math.round(f*100)+' %'));
      signal.throwIfAborted();
      download(file,'captura-filtrada.ply',file.type);
      notice('Copia creada con los filtros activos al iniciar la descarga.');
    }catch(e){notice(signal.aborted?'Copia cancelada.':e.message);}
    finally{
      exporting=null;button.textContent='Descargar copia PLY';
      save.disabled=JSON.stringify(original)===JSON.stringify(edits.current);
    }
  }
}

module.exports=openGeometry;
