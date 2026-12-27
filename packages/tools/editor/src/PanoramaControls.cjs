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

const movies=require('../../../navigation-ui/LocalVideo.cjs');
async function checkMedia(url,name,limit){
  if(tour.media.video(name)){
    const clip=await movies.open(url);
    try{tour.checkSize(clip.videoWidth,clip.videoHeight,limit);}finally{movies.release(clip);}
  }else{
    const image=new Image();image.src=url;
    await image.decode();tour.checkSize(image.naturalWidth,image.naturalHeight);
  }
}
async function inspect(file,limit) {
  if(!tour.supported(file.name)&&!tour.media.video(file.name))throw Error('Selecciona JPG, PNG, WebP, MP4 o WebM.');
  const url = URL.createObjectURL(file);
  try {
    await checkMedia(url,file.name,limit);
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
  const sources=node('details',undefined,box);
  sources.className='ed-tour-sources';
  node('summary','Añadir o reemplazar panorámicas',sources);
  const limit=editor.ctx.renderer?.capabilities?.maxTextureSize;
  const maxBytes=editor.serverLimits?.maxAssetBytes;
  node('p','Fotos o vídeos 360° equirectangulares en proporción 2:1. Hasta '+tour.limit+' paradas por nivel.',sources);
  node('small','MP4 o WebM · 4K y 8K según el dispositivo.'+(maxBytes?' Máximo '+Math.floor(maxBytes/1048576)+' MiB por archivo.':''),sources);
  const input=node('input',undefined,sources);
  input.type='file';input.hidden=true;input.multiple=true;
  input.accept='.jpg,.jpeg,.png,.webp,.mp4,.webm';input.name='tour360-files';
  const change=node('input',undefined,sources);
  change.type='file';change.hidden=true;change.accept=input.accept;change.name='tour360-replacement';
  const autoLabel=node('label',undefined,sources);
  const autoGPS=node('input',undefined,autoLabel);
  autoGPS.type='checkbox';autoGPS.name='tour-import-gps';
  node('span','Usar el GPS de cada JPG para ubicar las paradas al importar',autoLabel);
  node('small','Las coordenadas añadidas al mapa serán visibles. El archivo original conserva sus metadatos.',sources);
  const upload=button(sources,'Importar fotos o vídeos 360°…',()=>input.click());
  const replaceFile=button(sources,'Reemplazar desde archivo…',()=>change.click());
  const example=button(sources,'Probar plaza e interior 360°',()=>guard(async()=>{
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
  const library=select(sources,'Panorámica o recorrido',[]);
  library.name='tour360-source';
  const add=button(sources,'Añadir parada',()=>guard(()=>pick(false)));
  const replace=button(sources,'Reemplazar imagen actual',()=>guard(()=>pick(true)));
  replace.className='ed-tour-replace';
  node('small','Reemplazar conserva el nombre, los puntos, la orientación y los enlaces de la parada. Revisa su posición en la nueva imagen.',sources);
  const status=node('p','',box);
  status.setAttribute('role','status');
  const detail=node('div',undefined,box);
  const current=select(detail,'Parada',[]);
  current.name='tour360-index';
  const actions=node('div',undefined,detail);
  actions.className='ed-tour-actions';
  const up=button(actions,'Subir',()=>move(-1));
  const down=button(actions,'Bajar',()=>move(1));
  const duplicate=button(actions,'Duplicar',()=>guard(()=>{
    assertCurrent();
    const first=tour.appendCopies(stops,[stops[index]]);
    stops[first].title=(stops[first].title.slice(0,52)+' · copia').trim();
    show(first);
  }));
  const remove=button(actions,'Eliminar',()=>guard(()=>{
    assertCurrent();
    const stop=stops[index],views=cloudViews();
    const links=stops.flatMap(s=>s.points).filter(p=>p.kind==='link'&&p.to===stop.id).length;
    const count=views.filter(view=>view.stop===stop.id).length;
    const message='¿Eliminar «'+stop.title+'» del recorrido?'+
      (links?' Se quitarán '+links+' enlaces de otras paradas.':'')+
      (count?' Se desvincularán '+count+' vistas 3D.':'')+
      (stops.length===1?' El nivel quedará sin recorrido 360°.':'')+
      ' Los archivos y las demás vistas se conservarán.';
    if(!window.confirm(message))return;
    tour.remove(stops,index,views);
    show(Math.max(0,Math.min(index,stops.length-1)));
  }));
  remove.className='ed-tour-remove';
  const title=field(detail,'Nombre de la parada','');
  title.maxLength=60;title.name='tour360-title';
  const preview=node('div',undefined,detail);
  preview.className='ed-tour-preview';
  const photo=node('img',undefined,preview);
  photo.alt='Vista panorámica seleccionada';
  const resolution=node('small','',detail);
  let thumbnail;
  container.addEventListener('studio-workspace-close',()=>thumbnail?.abort(),{once:true});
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
  node('p','Personaliza accesos, portadas y carrusel en «Diseño de esta vista». Abre «Ambiente y RV» en la vista para configurar el sonido y el visor. Al terminar, pulsa Aplicar entorno, guarda el proyecto y usa Probar.',detail);
  let index=0,loading=false,cloudViews=()=>[];
  function selectStop(event){
    if(loading)return;
    const choice=event.detail;
    const next=choice.id?stops.findIndex(s=>s.id===choice.id):choice.index;
    if(stops[next])show(next);
  }
  box.addEventListener('studio-select-stop',selectStop);
  function show(next) {
    index=next;detail.hidden=!stops.length;
    current.replaceChildren();
    stops.forEach((s,i)=>node('option',(i+1)+' · '+s.title,current).value=i);
    sources.open=!stops.length;
    example.hidden=!!stops.length;
    availability();
    status.textContent=stops.length===1?'Una parada. Puedes añadir fichas, ambiente o una segunda vista.':stops.length?stops.length+' paradas en este nivel.':'Sin ruta propia.';
    thumbnail?.abort();photo.removeAttribute('src');resolution.hidden=true;
    if(!stops.length)return;
    current.value=String(index);up.disabled=index===0;down.disabled=index===stops.length-1;
    const stop=stops[index],entry=stop.asset&&editor.library.getEntry(stop.asset);
    const item=stop.gallery&&tour.catalog.find(value=>value.id===stop.gallery);
    preview.classList.toggle('ed-tour-native',item?.native!==undefined);
    if(item)photo.src=item.preview||item.url;
    else if(entry?.id&&stop.movie){
      thumbnail=new AbortController();
      const {signal}=thumbnail;
      movies.poster(editor.library.getURL(entry),signal,video=>{
        if(signal.aborted)return;
        resolution.textContent='Vídeo 360° · '+movies.resolution(video);
        resolution.hidden=false;
        tour.checkSize(video.videoWidth,video.videoHeight,limit);
      }).then(canvas=>{
        if(!signal.aborted)photo.src=canvas.toDataURL('image/jpeg',.84);
      }).catch(e=>{if(!signal.aborted)status.textContent=e.message;});
    }else if(entry?.id)photo.src=editor.library.getURL(entry);
    else {photo.removeAttribute('src');status.textContent='Falta el archivo de esta parada. Reemplázalo desde Añadir o reemplazar panorámicas.';}
    title.value=stop.title;
    edit.disabled=loading;
    locate.disabled=loading;
    coordinates.textContent=stop.geo?geo.coords(stop.geo)+(stop.geo.accuracy!==undefined?' · ±'+stop.geo.accuracy+' m':''):'Sin ubicación geográfica.';
    info.textContent=stop.points.length+' puntos en esta parada. '+(stop.zone||'');
    for(const old of preview.querySelectorAll('b'))old.remove();
    if(item?.native!==undefined)return;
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
  function availability(){
    const full=stops.length>=tour.limit;
    const route=library.value.startsWith('route:');
    add.textContent=route?'Añadir recorrido':'Añadir parada';
    upload.disabled=loading||full;
    add.disabled=upload.disabled||!library.value;
    library.disabled=loading;
    duplicate.disabled=loading||full;
    replace.hidden=!stops.length||route;
    replace.disabled=loading||!library.value;
    replaceFile.hidden=!stops.length;
    replaceFile.disabled=loading;
    detail.inert=loading;
    example.disabled=loading;
    edit.disabled=locate.disabled=loading;
  }
  library.onchange=availability;
  function refresh(){
    const saved=library.value;
    library.replaceChildren();
    const group=text=>{const list=node('optgroup',undefined,library);list.label=text;return list;};
    const originals=group('Galería de la sala principal');
    node('option','Galería completa · 6 paradas',originals).value='route:gallery';
    const examples=group('Otros recorridos incluidos');
    for(const item of tour.catalog)node('option',item.title,item.native!==undefined?originals:examples).value='gallery:'+item.id;
    const levels=group('Copiar recorridos de este proyecto');
    for(const level of editor.studioTools?.tourLevels?.()||[]){
      if(level.id===editor.roomId)continue;
      const route=editor.document.studio?.environments?.find(e=>e.roomId===level.id)?.tour360;
      if(route?.length)node('option',level.name+' · '+route.length+' paradas',levels).value='route:'+level.id;
    }
    const files=group('Archivos del proyecto');
    for(const entry of editor.library.imports)if(tour.supported(entry.path)||tour.media.video(entry.path))
      node('option',entry.name,files).value='file:'+entry.id;
    if(saved && Array.from(library.options).some(option=>option.value===saved))library.value=saved;
    availability();
  }
  async function pick(replacing){
    if(loading)return;
    assertCurrent();
    const [type,id]=library.value.split(':');
    if(type==='route'){
      if(replacing)return;
      const rows=id==='gallery'?editor.ctx.projectPanoramas.galleryRoute():
        editor.studioTools.tourLevels().some(item=>item.id===id)&&editor.document.studio?.environments?.find(item=>item.roomId===id)?.tour360;
      if(!rows?.length)throw Error('El recorrido de origen ya no está disponible.');
      show(tour.appendCopies(stops,rows));
      return;
    }
    loading=true;availability();
    try{
      let source;
      if(type==='gallery'){
        const item=tour.catalog.find(entry=>entry.id===id);
        if(!item)throw Error('Elige una panorámica del catálogo.');
        source=item.native!==undefined?editor.ctx.projectPanoramas.galleryRoute(id)[0]:
          {id, gallery:id, title:item.title, points:[],heading:0};
      }else{
        const file=editor.library.getEntry(id);
        if(!file?.id)throw Error('Selecciona una imagen importada.');
        await checkMedia(editor.library.getURL(file),file.path,limit);
        assertCurrent();
        source=photoStop(file);
      }
      if(replacing){tour.replaceSource(stops[index],source);show(index);}
      else show(tour.appendCopies(stops,[source]));
    }catch(error){status.textContent=error.message;throw error;}
    finally{loading=false;availability();}
  }
  function photoStop(file){
    return {id:'p-'+Date.now().toString(36)+'-'+stops.length,points:[],asset:file.id,
      ...(tour.media.video(file.path||file.name)?{movie:true}:{}),title:file.name.replace(/\.[^.]+$/,'').slice(0,60),heading:0,yaw:12,pitch:-10};
  }
  function append(files,locations=[]){
    const first=tour.appendCopies(stops,files.map((file,i)=>({...photoStop(file),...(locations[i]?{geo:locations[i]}:{})})));
    show(first);
    if(locations.length)status.textContent+=' GPS en '+locations.filter(Boolean).length+' de '+files.length+' fotos.';
  }
  input.onchange=()=>guard(()=>importPhotos(input,false));
  change.onchange=()=>guard(()=>importPhotos(change,true));
  async function importPhotos(control,replacing){
    const files=Array.from(control.files);
    control.value='';
    if(!files.length || loading)return;
    assertCurrent();
    if(!replacing&&files.length+stops.length>tour.limit)throw Error('Se admiten hasta '+tour.limit+' paradas por nivel.');
    loading=true;availability();
    try{
      status.textContent='Comprobando panoramas…';
      const locations=[],useGPS=!replacing&&autoGPS.checked;
      for(const file of files){
        if(maxBytes&&file.size>maxBytes)throw Error(file.name+' supera el límite de '+Math.floor(maxBytes/1048576)+' MiB por archivo.');
        await inspect(file,limit);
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
      editor.renderAssets();refresh();
      if(replacing){tour.replaceSource(stops[index],photoStop(entries[0]));show(index);}
      else append(entries,locations);
    }catch(error){status.textContent=error.message;throw error;}
    finally{loading=false;availability();}
  }
  refresh();show(0);
  return {box, photos:()=>stops, bindViews(read){cloudViews=read;}, replace(rows){
    if(loading)throw Error('Espera a que se importen los panoramas.');
    if(rows)stops.splice(0,stops.length,...tour.editable(rows));
    refresh();show(rows?0:index);
  }, apply(config){
    if(loading)throw Error('Espera a que se importen los archivos del recorrido.');
    if(stops.length){
      config.tour360=tour.normalize(stops);
      tour.validateFiles(config.tour360,new Map(editor.library.imports.map(e=>[e.id,e.path])));
    }
    else delete config.tour360;
  }};
};
