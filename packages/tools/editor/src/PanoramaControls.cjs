'use strict';
const tour = require('../../../project-model/shared/panorama-tour.cjs');

const editPoints = require('./PanoramaMap.cjs');

async function inspect(file) {
  if (!tour.supported(file.name)) throw Error('Selecciona imágenes JPG, PNG o WebP.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    tour.checkSize(image.naturalWidth,image.naturalHeight);
  } catch (error) {
    throw Error(file.name+' · '+error.message);
  } finally { URL.revokeObjectURL(url); }
}

// Keep one preview decoded. Reordering a stop moves its heading and hotspot
// with it. Only project import IDs, never URLs or pixels, go into the level.
module.exports = function mountPanoramaControls({editor,environment,form,container,assertCurrent,guard,node,button,field,select}) {
  const stops = tour.editable(environment.tour360||[]);
  const box = node('fieldset',undefined,form);
  box.className='ed-tour360';
  node('legend','Recorrido 360°',box);
  node('p','Añade de 2 a '+tour.limit+' fotos 360° en orden de visita. Usa imágenes equirectangulares 2:1 en JPG, PNG o WebP.',box);
  const input=node('input',undefined,box);
  input.type='file';input.hidden=true;input.multiple=true;
  input.accept='.jpg,.jpeg,.png,.webp';input.name='tour360-files';
  const upload=button(box,'Importar fotos 360°…',()=>input.click());
  const library=select(box,'Imagen del proyecto',[]);
  const add=button(box,'Añadir parada',()=>guard(async()=>{
    const file=editor.library.getEntry(library.value);
    if(!file?.id)throw Error('Selecciona una imagen importada.');
    const image=new Image();
    image.src=editor.library.getURL(file);
    await image.decode();
    assertCurrent();
    tour.checkSize(image.naturalWidth,image.naturalHeight);
    append([file]);
  }));
  const status=node('p','',box);
  status.setAttribute('role','status');
  const detail=node('div',undefined,box);
  const current=select(detail,'Parada',[]);
  current.name='tour360-index';
  const actions=node('div',undefined,detail);
  actions.className='ed-tour-actions';
  const up=button(actions,'Subir',()=>move(-1));
  const down=button(actions,'Bajar',()=>move(1));
  button(actions,'Quitar',()=>{const links=stops.flatMap(s=>s.points).filter(p=>p.to===stops[index].id).length;
    if(links&&!window.confirm('Al quitar esta parada se retirarán también '+links+' enlaces que llegan aquí. ¿Continuar?'))return;
    tour.remove(stops,index);show(Math.max(0,Math.min(index,stops.length-1)));});
  const title=field(detail,'Nombre de la parada','');
  title.maxLength=60;title.name='tour360-title';
  const preview=node('div',undefined,detail);
  preview.className='ed-tour-preview';
  const photo=node('img',undefined,preview);
  photo.alt='Vista panorámica seleccionada';
  const edit=button(detail,'Editar puntos y vistas 360°',()=>guard(()=>{
    assertCurrent();
    editPoints({editor,stops,index,node,button,field,select,assertCurrent,container,allowAmbience:()=>box.dataset.ambience!=='false',
      save:(rows,i)=>{stops.splice(0,stops.length,...rows);show(i);},
      importMedia:async file=>{
        assertCurrent();
        const [entry]=await editor.importFiles([file]);
        assertCurrent();
        editor.entries=await editor.library.getCatalog();
        assertCurrent();
        editor.renderAssets();refresh();
        return entry;
      }
    });
  }));
  edit.className='ed-tour-edit';
  const info=node('p','',detail);
  node('p','Coloca accesos, tarjetas y audioguías. Abre «Ambiente y RV» en la foto para configurar el sonido y el visor. Al terminar, pulsa Aplicar entorno, guarda el proyecto y usa Probar.',detail);
  let index=0,loading=false;
  function show(next) {
    index=next;detail.hidden=!stops.length;
    current.replaceChildren();
    stops.forEach((s,i)=>node('option',(i+1)+' · '+s.title,current).value=i);
    upload.disabled=loading || stops.length>=tour.limit;
    add.disabled=upload.disabled || !library.value;
    status.textContent=stops.length===1?'Añade otra foto o quita esta parada para retirar la ruta.':stops.length?stops.length+' paradas en este nivel.':'Sin ruta propia.';
    if(!stops.length){photo.removeAttribute('src');return;}
    current.value=String(index);up.disabled=index===0;down.disabled=index===stops.length-1;
    const stop=stops[index],entry=editor.library.getEntry(stop.asset);
    if(entry?.id)photo.src=editor.library.getURL(entry);
    else {photo.removeAttribute('src');status.textContent='Falta la foto de esta parada. Quita la referencia y vuelve a importarla.';}
    title.value=stop.title;
    edit.disabled=stops.length<2||loading;
    info.textContent=stop.points.length+' puntos en esta foto. '+(stop.zone||'');
    for(const old of preview.querySelectorAll('b'))old.remove();
    stop.points.forEach((p,i)=>{
      const marker=node('b',String(i+1),preview);
      marker.style.left=(50+p.yaw/3.6)+'%';marker.style.top=(50-p.pitch/1.8)+'%';
    });
  }
  current.onchange=()=>show(Number(current.value));
  title.oninput=()=>{
    stops[index].title=title.value;
    current.options[index].textContent=(index+1)+' · '+title.value;
  };
  function move(delta) {
    const next=index+delta;
    if (!stops[next])return;
    [stops[index],stops[next]]=[stops[next],stops[index]];
    show(next);
  }
  function refresh() {
    library.replaceChildren();
    for(const entry of editor.entries||[]) {
      if(entry.id && entry.kind==='image' && tour.supported(entry.name))node('option',entry.name,library).value=entry.id;
    }
    if(!library.value)node('option','Importa tus fotos para empezar',library).value='';
  }
  function append(files) {
    if(files.length+stops.length>tour.limit)throw Error('Se admiten hasta '+tour.limit+' fotos por nivel.');
    const first=stops.length;
    for(const file of files)stops.push({id:'p-'+Date.now().toString(36)+'-'+stops.length,points:[],asset:file.id,title:file.name.replace(/\.[^.]+$/,'').slice(0,60),heading:0,yaw:12,pitch:-10});
    show(first);
  }
  input.onchange=()=>guard(async()=>{
    const files=Array.from(input.files);
    input.value='';
    if(!files.length || loading)return;
    assertCurrent();
    if(files.length+stops.length>tour.limit)throw Error('Se admiten hasta '+tour.limit+' fotos por nivel.');
    loading=upload.disabled=add.disabled=edit.disabled=true;
    try{
      status.textContent='Comprobando panoramas…';
      for(const file of files)await inspect(file);
      assertCurrent();
      const entries=await editor.importFiles(files);
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();
      editor.renderAssets();refresh();append(entries);
    }catch(error){status.textContent=error.message;throw error;}
    finally{
      loading=false;upload.disabled=stops.length>=tour.limit;
      add.disabled=upload.disabled||!library.value;
      edit.disabled=stops.length<2;
    }
  });
  refresh();show(0);
  return {box, apply(config){
    if(loading)throw Error('Espera a que se importen las fotos del recorrido.');
    if(stops.length){
      config.tour360=tour.normalize(stops);
      tour.validateFiles(config.tour360,new Map(editor.library.imports.map(e=>[e.id,e.path])));
    }
    else delete config.tour360;
  }};
};
