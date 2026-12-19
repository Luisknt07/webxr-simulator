'use strict';
const tour = require('../../../project-model/shared/panorama-tour.cjs');

const editPoints = require('./PanoramaMap.cjs');

const geo=require('../../../project-model/shared/panorama-geo.cjs');
const TourMapCanvas=require('../../../navigation-ui/TourMapCanvas.cjs');
const {node,action,shell}=require('../../../navigation-ui/TourMapDialog.cjs');

// Explicitly author a stop. Live GPS fixes from a visitor are never used here.
function editLocation({stops,index,assertCurrent,container,done}){
  const rows=stops.map(s=>({...s})),stop=rows[index];
  let timer=0,request=0;
  const map=new TourMapCanvas(()=>{
    if(!timer)timer=requestAnimationFrame(()=>{timer=0;ui.paint({});});
  });
  map.editor=true;map.set(rows,index);
  const dismiss=()=>ui.dialog.close();
  const ui=shell(map,'Ubicar parada',(_hit,point)=>{
    set(point);map.invalidate();
  },()=>{
    request++;container.removeEventListener('studio-workspace-close',dismiss);
    cancelAnimationFrame(timer);map.dispose();
  });
  container.addEventListener('studio-workspace-close',dismiss);
  const parent=ui.content;
  node(parent,'h3',stop.title);
  node(parent,'p','Pulsa el mapa, introduce las coordenadas o toma una lectura GPS en el lugar. Usa Calles para afinar la posición.');
  function number(label,name,min,max,value){
    const el=node(node(parent,'label',label),'input');
    Object.assign(el,{name:'tour-'+name,type:'number',min,max,step:'any',value:value??''});
    el.oninput=()=>{if(name!=='bearing')accuracy=null;request++;read(false);};
    return el;
  }
  let accuracy=stop.geo?.accuracy;
  const lat=number('Latitud','lat',-90,90,stop.geo?.lat);
  const lng=number('Longitud','lng',-180,180,stop.geo?.lng);
  const bearing=number('Rumbo de la foto a 0° · opcional','bearing',0,360,stop.geo?.bearing);
  node(parent,'small','Rumbo en grados desde el norte hacia el este. Deja vacío si no conoces la orientación.');
  const message=node(parent,'p','','st-atlas-note');message.setAttribute('role','status');
  function set(point){
    lat.value=point.lat.toFixed(7);lng.value=point.lng.toFixed(7);
    accuracy=point.accuracy;request++;read(false);
  }
  function read(focus){
    try{
      const value={lat:lat.valueAsNumber,lng:lng.valueAsNumber,accuracy};
      if(bearing.value!=='')value.bearing=bearing.valueAsNumber;
      stop.geo=geo.location(value);
      map.places[index]=geo.project(stop.geo);
      if(focus){map.focus(stop.geo,16);}
      message.textContent=accuracy!==undefined?'Precisión estimada ±'+accuracy+' m':'Ubicación manual · WGS84';
      map.invalidate();return true;
    }catch(error){message.textContent=error.message;return false;}
  }
  const tools=node(parent,'div',undefined,'st-atlas-row');
  action(tools,'Centrar',()=>read(true));
  action(tools,'Usar mi GPS',()=>{
    if(!window.isSecureContext||!navigator.geolocation){message.textContent='GPS no disponible. Usa HTTPS o localhost.';return;}
    const token=++request;message.textContent='Buscando ubicación…';
    navigator.geolocation.getCurrentPosition(pos=>{
      if(request!==token||!ui.dialog.open)return;
      try{set(geo.fix(pos));read(true);}catch(e){message.textContent=e.message;}
    },e=>{if(request===token)message.textContent=geo.failure(e);},geo.gpsOptions);
  });
  node(parent,'small','Guardar añade esta ubicación al proyecto. Será visible para los visitantes que tengan acceso al recorrido.');
  const actions=node(parent,'div',undefined,'st-atlas-row');
  action(actions,'Guardar ubicación',()=>{
    if(!read(false))return;
    try{assertCurrent();stops[index].geo=stop.geo;done();dismiss();}catch(e){message.textContent=e.message;}
  },'primary');
  if(stop.geo)action(actions,'Quitar ubicación',()=>{
    try{assertCurrent();delete stops[index].geo;done();dismiss();}catch(e){message.textContent=e.message;}
  });
  if(stop.geo)read(false);
  map.invalidate();
}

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
  const autoLabel=node('label',undefined,box);
  const autoGPS=node('input',undefined,autoLabel);
  autoGPS.type='checkbox';autoGPS.name='tour-import-gps';
  node('span','Usar el GPS de cada JPG para ubicar las paradas al importar',autoLabel);
  node('small','Las coordenadas añadidas al mapa serán visibles. El archivo original conserva sus metadatos.',box);
  const upload=button(box,'Importar fotos 360°…',()=>input.click());
  const example=button(box,'Probar plaza e interior 360°',()=>guard(async()=>{
    if(loading||stops.length)return;
    assertCurrent();loading=true;show(0);
    const sample=require('../../../project-model/shared/tour-samples.cjs');
    try{
      status.textContent='Importando la plaza y la nave…';
      const files=await Promise.all(sample.photos.map(async path=>{
        const response=await fetch(sample.url(path));
        if(!response.ok)throw Error('No se pudo cargar el ejemplo.');
        return new File([await response.blob()],path.split('/').pop(),{type:'image/webp'});
      }));
      assertCurrent();
      const entries=await editor.importFiles(files);
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();
      stops.push(...tour.normalize(sample.route(entries)));
      editor.renderAssets();refresh();
    }finally{loading=false;show(0);}
  }));
  example.className='ed-photo-example';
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
  const locate=button(detail,'Ubicar en mapa y GPS',()=>guard(()=>{
    assertCurrent();editLocation({stops,index,assertCurrent,container,done:()=>show(index)});
  }));
  locate.className='ed-tour-location';
  const coordinates=node('p','',detail);
  const info=node('p','',detail);
  node('p','Coloca accesos, tarjetas y audioguías. Abre «Ambiente y RV» en la foto para configurar el sonido y el visor. Al terminar, pulsa Aplicar entorno, guarda el proyecto y usa Probar.',detail);
  let index=0,loading=false;
  function show(next) {
    index=next;detail.hidden=!stops.length;
    current.replaceChildren();
    stops.forEach((s,i)=>node('option',(i+1)+' · '+s.title,current).value=i);
    example.hidden=!!stops.length;example.disabled=loading;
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
    locate.disabled=loading;
    coordinates.textContent=stop.geo?geo.coords(stop.geo)+(stop.geo.accuracy!==undefined?' · ±'+stop.geo.accuracy+' m':''):'Sin ubicación geográfica.';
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
  function append(files,locations=[]) {
    if(files.length+stops.length>tour.limit)throw Error('Se admiten hasta '+tour.limit+' fotos por nivel.');
    const first=stops.length;
    for(const file of files)stops.push({id:'p-'+Date.now().toString(36)+'-'+stops.length,points:[],asset:file.id,title:file.name.replace(/\.[^.]+$/,'').slice(0,60),heading:0,yaw:12,pitch:-10});
    locations.forEach((place,i)=>{if(place)stops[first+i].geo=place;});
    show(first);
    if(locations.length)status.textContent+=' GPS en '+locations.filter(Boolean).length+' de '+files.length+' fotos.';
  }
  input.onchange=()=>guard(async()=>{
    const files=Array.from(input.files);
    input.value='';
    if(!files.length || loading)return;
    assertCurrent();
    if(files.length+stops.length>tour.limit)throw Error('Se admiten hasta '+tour.limit+' fotos por nivel.');
    loading=upload.disabled=add.disabled=edit.disabled=locate.disabled=true;
    try{
      status.textContent='Comprobando panoramas…';
      const locations=[],useGPS=autoGPS.checked;
      for(const file of files){
        await inspect(file);
        if(!useGPS)continue;
        let position;
        if(/\.jpe?g$/i.test(file.name)){
          try{
            const result=await require('exifr/dist/mini.umd.cjs').gps(file);
            if(result)position=geo.location({lat:result.latitude,lng:result.longitude});
          }catch{/* Missing or malformed EXIF must not discard a usable photograph. */}
        }
        locations.push(position);
      }
      assertCurrent();
      const entries=await editor.importFiles(files);
      assertCurrent();
      editor.entries=await editor.library.getCatalog();
      assertCurrent();
      editor.renderAssets();refresh();append(entries,locations);
    }catch(error){status.textContent=error.message;throw error;}
    finally{
      loading=false;upload.disabled=stops.length>=tour.limit;
      add.disabled=upload.disabled||!library.value;
      edit.disabled=stops.length<2;locate.disabled=false;
    }
  });
  refresh();show(0);
  return {box, photos:()=>stops, apply(config){
    if(loading)throw Error('Espera a que se importen las fotos del recorrido.');
    if(stops.length){
      config.tour360=tour.normalize(stops);
      tour.validateFiles(config.tour360,new Map(editor.library.imports.map(e=>[e.id,e.path])));
    }
    else delete config.tour360;
  }};
};
