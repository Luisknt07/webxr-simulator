import cloud from '../project-model/shared/point-cloud.cjs';
import samples from '../project-model/shared/tour-samples.cjs';
import panoramaTour from '../project-model/shared/panorama-tour.cjs';
import dom from './TourMapDialog.cjs';

const {node,action}=dom;
function slider(parent,name,title,min,max,step,initial,change,unit=''){
  const row=node(parent,'label'),caption=node(row,'span',title),value=node(caption,'output');
  const input=node(row,'input');
  Object.assign(input,{type:'range',name:'cloud-'+name,min,max,step});
  input.setAttribute('aria-label',title);
  const display=n=>{
    input.value=n;
    value.textContent=Number(Number(n).toFixed(2))+unit;
  };
  input.oninput=()=>{display(input.valueAsNumber);change(input.valueAsNumber);};
  display(initial);
  return display;
}

const looks=[
  ['Natural',0,{}],
  ['Interior',.28,{shadows:.44,highlights:-.18,contrast:.13,saturation:.05}],
  ['Exterior',-.08,{shadows:.18,highlights:-.3,contrast:.26,saturation:.12}],
  ['Cálido',.08,{shadows:.14,contrast:.1,warmth:.36,saturation:-.05}]
];
export function lightRoom(parent,data,engine,edit){
  const panel=node(parent,'details',undefined,'scan-grade');
  node(panel,'summary','Luz y color · Tiempo real');
  const box=node(panel,'div',undefined,'scan-fields');
  const presets=node(box,'div',undefined,'scan-looks');
  const compare=node(box,'div',undefined,'scan-row');
  const fields=new Map();
  const history=[];
  const snapshot=()=>({exposure:data.exposure,grade:cloud.grade(data.grade)});
  let previous=snapshot();
  const update=()=>{
    original.setAttribute('aria-pressed','false');original.textContent='Ver original';engine()?.updateGrade();
    undo.disabled=!history.length;
  };
  const checkpoint=()=>{
    const next=snapshot();
    if(JSON.stringify(next)===JSON.stringify(previous))return;
    history.push(previous);if(history.length>24)history.shift();
    previous=next;undo.disabled=false;
  };
  const apply=state=>{
    data.exposure=state.exposure;data.grade={...state.grade};
    for(const [key,set] of fields)set(key==='exposure'?data.exposure:data.grade[key]);
    update();
  };
  for(const [title,exposure,grade] of looks){
    action(presets,title,()=>{
      apply({exposure,grade:cloud.grade({...grade,near:data.grade?.near})});
      checkpoint();
    });
  }
  const original=action(compare,'Ver original',()=>{
    const show=original.getAttribute('aria-pressed')!=='true';
    original.setAttribute('aria-pressed',String(show));engine()?.updateGrade(show);
    original.textContent=show?'Ver cambios':'Ver original';
  },'scan-compare');
  const undo=action(compare,'Deshacer',()=>{
    if(history.length){previous=history.pop();apply(previous);}
  },'scan-grade-undo');undo.disabled=true;
  for(const [key,title,limit] of [['exposure','Exposición',2],['shadows','Sombras'],['highlights','Luces'],
    ['contrast','Contraste'],['saturation','Saturación'],['warmth','Temperatura'],['near','Suavizar gaussianas cercanas',2]]){
    const near=key==='near';
    fields.set(key,slider(box,key,title,near?0:-(limit||1),limit||1,.01,key==='exposure'?data.exposure:previous.grade[key],n=>{
      if(key==='exposure')data.exposure=n;
      else data.grade={...cloud.grade(data.grade),[key]:n};
      update();
    },near?' m':key==='exposure'?' EV':''));
    if(near)box.lastElementChild.hidden=true;
  }
  box.addEventListener('change',checkpoint);
  node(box,'small',edit?'Guarda el recorrido para conservar los ajustes. Los archivos originales se mantienen intactos.':'Los ajustes se aplican solo durante esta visita.');
  return {
    appearance(mode){box.querySelector('[name=cloud-near]').parentElement.hidden=mode!=='gaussian';},
    restore:update
  };
}

export function anchorEditor({parent,view,data,engine,library,importFile,showPhoto,notice,busy}){
  const panel=node(parent,'details',undefined,'scan-anchor');
  const title=node(panel,'summary','Alinear una foto 360°');
  const form=node(panel,'div',undefined,'scan-fields');
  if(view.photo&&!view.photo.angles){
    title.textContent='Referencia calibrada';
    node(form,'small','Esta cámara conserva la calibración del procesamiento. Guarda otra vista para alinear una panorámica manual.');
    return;
  }
  const list=node(node(form,'label','Panorama de esta posición'),'select');list.name='cloud-anchor';
  node(list,'option','Elige un archivo 2∶1').value='';
  for(const t of samples.tours)if(t.id===data.asset||view.photo?.asset===t.sphere)
    node(list,'option',t.title+' · '+t.panorama).value=t.sphere;
  for(const item of library?.imports||[])if(cloud.isPanorama(item.path))
    node(list,'option',item.name||item.path).value=item.id;

  const row=node(form,'div',undefined,'scan-row');
  const load=action(row,'Alinear aquí',()=>attach(list.value));
  const file=node(form,'input');file.type='file';file.accept='.jpg,.jpeg,.png,.webp';file.hidden=true;file.name='cloud-upload-anchor';
  const add=action(row,'Subir 360°',()=>file.click());add.hidden=!importFile;
  file.onchange=()=>{
    const f=file.files[0];file.value='';
    if(f)attach(null,f);
  };
  const status=node(form,'small','Utiliza una panorámica tomada desde la misma posición. Ajusta el encuadre hasta que coincidan los bordes.');
  const tools=node(form,'div',undefined,'scan-fields');
  function focus(){
    const e=engine();
    e.interrupt();e.fly(view,false);showPhoto();
    if(!e.photoStops.available())notice('Usa color original, representación automática y la captura sin recortes para visualizar la foto.');
    return e.photoStops;
  }
  async function attach(id,f){
    const e=engine();
    if(!e||busy.loading||(!id&&!f))return;
    if(id===view.photo?.asset){focus();return;}
    load.disabled=add.disabled=busy.loading=true;
    status.textContent='Comprobando la panorámica…';
    const url=f?URL.createObjectURL(f):null;
    try{
      const image=new Image();image.src=url||e.events.photoURL(id);
      await image.decode();panoramaTour.checkSize(image.naturalWidth,image.naturalHeight);
      if(!panel.isConnected||e.closed)return;
      if(f){
        const entry=await importFile(f);
        if(!panel.isConnected||e.closed)return;
        id=entry.id;node(list,'option',entry.name).value=id;
      }
      view.photo=cloud.anchor(id,[cloud.heading(view),0,0]);delete view.lens;
      e.photoStops.invalidate();focus();controls();
      status.textContent='Gira la imagen sobre el modelo. El control de mezcla solo afecta a esta prueba.';
    }catch(error){status.textContent=error.name==='EncodingError'?'No se pudo abrir la foto.':error.message;}
    finally{if(url)URL.revokeObjectURL(url);load.disabled=add.disabled=busy.loading=false;}
  }
  function controls(){
    tools.replaceChildren();
    list.value=view.photo?.asset||'';
    title.textContent=view.photo?'Panorama anclado · Ajustar':'Alinear una foto 360°';
    if(!view.photo)return;
    const blend=n=>{const p=engine()?.photoStops;if(p){p.opacity=n;engine().dirty=true;}};
    const mix=slider(tools,'opacity','Mezcla con el modelo',0,100,1,100,n=>blend(n/100),' %');
    for(const [i,label] of ['Dirección','Inclinación','Horizonte'].entries()){
      const max=i===0?180:90;
      slider(tools,'angle-'+i,label,-max,max,.1,view.photo.angles[i],n=>{
        const a=view.photo.angles.slice();a[i]=n;
        view.photo=cloud.anchor(view.photo.asset,a);
        const p=engine().photoStops;
        if(p.view===view&&p.uniforms.frameImage.value)p.connect(view,p.uniforms.frameImage.value);
      },'°');
    }
    const actions=node(tools,'div',undefined,'scan-row');
    action(actions,'Superponer',()=>{focus();mix(50);blend(.5);},'scan-overlay');
    action(actions,'Solo foto',()=>{focus();mix(100);blend(1);});
    action(tools,'Desvincular foto',()=>{
      delete view.photo;engine().photoStops.invalidate();blend(1);controls();
    },'scan-detach');
  }
  panel.ontoggle=()=>{if(!panel.open&&engine()?.photoStops){engine().photoStops.opacity=1;controls();}};
  controls();
}
