import {side,cells,kinds,advice,exclude,inspectMaterial} from '../../packages/scene-capture/SurfaceMaterials.mjs';
import surface from '../../packages/scene-capture/CaptureSurface.cjs';

const colors=['','#64cdff','#ec89ff','#ff9258','#f9cb61','#59ddbb','#c099ff','#ff7a80','#74e297'];
const empty='0'.repeat(cells);

// Edits are local to this dialog until the new reconstruction and its
// undo record have both committed. Never modify the source pixels.
export function materialEditor({session,model,initial,node,button,close,apply,restore}){
  const box=node('dialog',undefined,document.body);
  box.className='scan-options material-review';
  box.setAttribute('aria-label','Materiales de la ruta');
  const header=node('div',undefined,box);
  node('h2','Materiales',header);
  const exit=button(header,'Volver',close);
  exit.name='material-close';
  box.oncancel=e=>{e.preventDefault();close();};
  box.onkeydown=e=>e.stopPropagation();
  const masks={...session.route.masks},history=[],modified=new Set();
  const editable=!session.locked&&model===session.model;
  const row=node('div',undefined,box);
  function select(parent,label,name){
    const el=node('select',undefined,parent);
    el.name='material-'+name;el.setAttribute('aria-label',label);return el;
  }
  const pick=select(row,'Foto de la ruta','view');
  const regions=[];
  for(const [i,id] of session.shots.entries()){
    const data=model.materials?.[i];
    if(data?.panels){
      const seen=new Set();
      data.panels.forEach((group,cell)=>{
        if(!group||seen.has(group))return;
        seen.add(group);
        regions.push({i,group,cell,view:session.sourceNumber(i)});
      });
    }
    const risk=data?.blocked.some(Boolean)||data?.kind.some(k=>k===6||k===7);
    node('option','Vista '+session.sourceNumber(i)+(masks[id]?' · editada':risk?' · revisar':''),pick).value=i;
  }
  pick.selectedIndex=Math.max(0,initial);
  const hide=button(row,'Solo foto',()=>{visible=!visible;draw();});
  hide.name='material-visibility';
  let targetRegion;
  const jump=button(box,'Ver paño',()=>{
    if(!targetRegion)return;
    pick.selectedIndex=targetRegion.i;current=targetRegion.cell;visible=true;
    load(false);
  });
  jump.name='material-next';
  const field=node('canvas',undefined,box),ctx=field.getContext('2d');
  field.tabIndex=0;
  field.setAttribute('aria-label','Mapa de materiales. Usa las flechas para moverte y espacio para marcar.');
  const tools=node('div',undefined,box);
  const brush=select(tools,'Material del pincel','brush');
  node('option','Inspeccionar',brush).value=-1;
  for(const [k,name] of kinds.entries())node('option',k?name:'Borrar marca',brush).value=k;
  const radius=select(tools,'Tamaño del pincel','size');
  for(let k=0;k<=2;k++)node('option',['Fino','Medio','Ancho'][k],radius).value=k;
  const panel=button(box,'Marcar el paño sugerido',()=>{
    const target=page.panels?.[current];
    if(!target||brush.value<0)return;
    remember();
    for(let k=0;k<cells;k++)if(page.panels[k]===target)manual[k]=+brush.value;
    sync();draw();
  });
  panel.name='material-panel';
  brush.onchange=()=>draw();
  const label=node('strong',undefined,box);
  label.setAttribute('role','status');
  const hint=node('small',undefined,box);
  const actions=node('div',undefined,box);
  const undo=button(actions,'Deshacer trazo',()=>{
    const item=history.pop();if(!item)return;
    if(item.value)masks[item.id]=item.value;else delete masks[item.id];
    if(masks[item.id]===session.route.masks?.[item.id])modified.delete(item.id);else modified.add(item.id);
    pick.value=item.index;load(false);
  });
  undo.name='material-undo';
  const save=button(actions,'Aplicar y recalcular',()=>apply(masks));
  save.name='material-apply';save.className='primary';
  const previous=button(box,'Restaurar modelo y marcas anteriores',restore);
  previous.hidden=!editable||!session.route.materialUndo;
  previous.name='material-restore';
  tools.hidden=actions.hidden=!editable;
  node('small',editable?'Elige un material y pinta sobre la foto. Marca las otras vistas donde se repite el reflejo. Al recalcular se reemplaza el modelo completo. Puedes restaurar la última versión.':
    'Vista de consulta. Para corregir, abre el modelo guardado en una ruta editable.',box);
  const more=node('details',undefined,box);
  node('summary','Leyenda y respaldo de cada zona',more);
  node('small','El contorno amarillo delimita el paño seleccionado. En blanco se delinean tus marcas. Vidrio, espejo, brillo, patrón repetido e incierto marcados a mano se excluyen de la geometría. Marco y mate conservan las observaciones válidas. Una pared lisa exige apoyo a ambos lados para mostrar relleno.',more);
  for(let k=1;k<kinds.length;k++){
    const item=node('span','● '+kinds[k],more);
    item.style.color=colors[k];
  }
  const report=button(more,'Guardar informe de materiales',()=>{
    const views=session.shots.map((id,i)=>{
      const p=model.materials?.[i];
      if(!p)return {view:session.sourceNumber(i),status:'sin analizar'};
      return {view:session.sourceNumber(i),manual:session.route.masks?.[id],kind:Array.from(p.kind),
        blocked:Array.from(p.blocked),confidence:Array.from(p.confidence),
        base:Array.from(p.base),variation:Array.from(p.variation),
        panels:p.panels&&Array.from(p.panels),depthSupport:p.support&&Array.from(p.support),
        peers:p.peers.map(a=>({view:session.sourceNumber(a.index),gain:a.gain,sample:Array.from(a.sample)}))};
    });
    const meshes=model.groups.flat().map(m=>({view:session.sourceNumber(m.index),
      highlights:m.highlights||0,withheld:m.withheld||0,withheldObserved:m.withheldObserved||0,observed:m.measured}));
    const json={version:1,solver:model.solver,side,kinds,relativeScale:true,views,meshes};
    surface.download(new Blob([JSON.stringify(json)],{type:'application/json'}),'materiales.json','application/json');
  });
  report.name='material-report';
  let id,page,manual,photo,current,visible=true,pointer,last;
  const source=document.createElement('canvas'),image=source.getContext('2d');
  function load(reset=true){
    const i=pick.selectedIndex;
    id=session.shots[i];photo=session.assets.get(id).small;
    page=model.materials?.[i]||inspectMaterial(photo,masks[id]);
    manual=Uint8Array.from(masks[id]||empty,Number);
    source.width=photo.width;source.height=photo.height;
    image.putImageData(photo,0,0);
    field.width=photo.width*3;field.height=photo.height*3;
    field.style.aspectRatio=photo.width+'/'+photo.height;
    field.style.setProperty('--ratio',photo.width/photo.height);
    if(reset){
      current=page.blocked.findIndex(Boolean);
      if(current<0)current=page.panels?.findIndex(Boolean);
    }
    if(!(current>=0))current=(side/2)*side+side/2;
    draw();
  }
  function draw(){
    const w=field.width/side,h=field.height/side;
    ctx.drawImage(source,0,0,field.width,field.height);
    hide.textContent=visible?'Solo foto':'Ver marcas';
    hide.setAttribute('aria-pressed',String(!visible));
    const region=page.panels?.[current];
    const at=region?regions.findIndex(r=>r.i===pick.selectedIndex&&r.group===region):-1;
    const next=(at+1)%Math.max(1,regions.length);
    targetRegion=regions[next];
    jump.hidden=!targetRegion;
    jump.disabled=at===next&&visible;
    if(targetRegion)jump.textContent='Ver paño '+(next+1)+' de '+regions.length+' · Vista '+targetRegion.view;
    if(visible){
      for(let k=0;k<cells;k++){
        const mark=manual[k],type=mark||(page.manual[k]?0:page.kind[k]);
        if(!type||!mark&&type===5)continue;
        const x=k%side*w,y=(k/side|0)*h;
        ctx.fillStyle=colors[type]+(mark?'88':page.blocked[k]?'90':'48');
        ctx.fillRect(x,y,w,h);
        if(mark){ctx.strokeStyle='#ffffffd0';ctx.lineWidth=1;ctx.strokeRect(x,y,w,h);}
      }
      // Outline exactly the connected cells the fill action would affect,
      // including openings within the suggested panel.
      if(region){
        ctx.beginPath();
        for(let k=0;k<cells;k++)if(page.panels[k]===region){
          const x=k%side*w,y=(k/side|0)*h;
          const edge=(j,a,b,c,d)=>{
            if(page.panels[j]===region&&Math.abs(j%side-k%side)<=1)return;
            ctx.moveTo(a,b);ctx.lineTo(c,d);
          };
          edge(k-1,x,y,x,y+h);edge(k+1,x+w,y,x+w,y+h);
          edge(k-side,x,y,x+w,y);edge(k+side,x,y+h,x+w,y+h);
        }
        ctx.strokeStyle='#061c27';ctx.lineWidth=6;ctx.stroke();
        ctx.strokeStyle='#ffe088';ctx.lineWidth=3;ctx.stroke();
      }
      const x=current%side*w,y=(current/side|0)*h;
      ctx.strokeStyle='#08212e';ctx.lineWidth=7;ctx.strokeRect(x,y,w,h);
      ctx.strokeStyle='#fff';ctx.lineWidth=3;ctx.strokeRect(x,y,w,h);
    }
    const k=current,type=manual[k]||(page.manual[k]?0:page.kind[k]);
    const count=page.peers.filter(a=>a.sample[k]>=0).length;
    const origin=manual[k]?'Manual':type?'Indicio '+page.confidence[k]+'/100':'Sin clasificar';
    const withheld=manual[k]?exclude(type):!page.manual[k]&&page.blocked[k];
    label.textContent=(type?kinds[type]+' · ':'')+origin+(withheld?' · Excluir':'')+' · '+count+' vistas de contraste';
    panel.hidden=!editable||!page.panels?.some(Boolean);
    panel.disabled=!region||brush.value<0||!visible;
    hint.textContent=region&&!manual[k]?'Hay un fondo detrás de cuatro bordes. Comprueba si es una abertura, vidrio o reflejo.':advice[type];
    undo.disabled=!history.length;save.disabled=!modified.size;
    report.disabled=!!modified.size;
  }
  function mark(x,y){
    current=x+y*side;
    if(brush.value<0||!editable)return;
    const r=+radius.value;
    for(let v=Math.max(y-r,0);v<=Math.min(y+r,side-1);v++)
      for(let u=Math.max(x-r,0);u<=Math.min(x+r,side-1);u++)manual[v*side+u]=+brush.value;
  }
  function sync(){
    const value=manual.join('');
    if(value===empty)delete masks[id];else masks[id]=value;
    if(masks[id]===session.route.masks?.[id])modified.delete(id);else modified.add(id);
    visible=true;
  }
  function stroke(e){
    const rect=field.getBoundingClientRect();
    const pos=n=>Math.min(side-1,Math.max(0,Math.floor(n*side)));
    const x=pos((e.clientX-rect.left)/rect.width),y=pos((e.clientY-rect.top)/rect.height);
    if(last){
      const n=Math.max(Math.abs(x-last.x),Math.abs(y-last.y));
      for(let j=1;j<n;j++)mark(Math.round(last.x+(x-last.x)*j/n),Math.round(last.y+(y-last.y)*j/n));
    }
    mark(x,y);last={x,y};if(brush.value>=0)sync();draw();
  }
  function remember(){
    if(brush.value<0||!editable)return;
    if(history.length>=48)history.shift();
    history.push({id,value:masks[id],index:pick.selectedIndex});
  }
  field.onpointerdown=e=>{
    if(pointer!=null||e.button!==0)return;
    pointer=e.pointerId;field.setPointerCapture(pointer);last=null;remember();stroke(e);
  };
  field.onpointermove=e=>{if(e.pointerId===pointer)stroke(e);};
  field.onpointerup=field.onpointercancel=field.onlostpointercapture=e=>{
    if(e.pointerId===pointer)pointer=null;
  };
  field.onkeydown=e=>{
    const delta={ArrowRight:1,ArrowLeft:-1,ArrowUp:-side,ArrowDown:side}[e.key];
    if(delta)current=Math.min(cells-1,Math.max(0,current+delta));
    else if(e.key===' '||e.key==='Enter'){remember();mark(current%side,current/side|0);if(brush.value>=0)sync();}
    else return;
    e.preventDefault();draw();
  };
  pick.onchange=()=>load();
  box.showModal();load();
  return ()=>{box.close();box.remove();};
}
