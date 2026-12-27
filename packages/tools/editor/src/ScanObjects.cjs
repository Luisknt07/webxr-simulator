'use strict';

const cloud=require('../../../project-model/shared/point-cloud.cjs');
const {node,action}=require('../../../navigation-ui/TourMapDialog.cjs');
const {download}=require('../../../scene-capture/CaptureSurface.cjs');
const {filteredPLY}=require('./CloudSelection.cjs');
const {editMesh}=require('./ScanMeshControls.cjs');

// Work on a tour draft. Only Save tour commits the boxes, never the source PLY.
module.exports=function editObjects({options,data,url,getEngine,prepare,importFile,attach}){
  let room=false,launch=false;
  const buildRoom=action(options,'Reconstruir entorno 3D',()=>{
    if(!getEngine()||disposed)return;
    room=true;launch=true;isolated=false;prepare();
    if(panel.open)refresh();
    else panel.open=true;
  },'scan-room-build');
  buildRoom.disabled=true;
  const panel=node(options,'details',undefined,'scan-volumes');
  const title=node(panel,'summary');
  const fields=node(panel,'div',undefined,'scan-fields');
  const items=data.volumes||[];
  let mesh,current=0,isolated=false,exporting,disposed=false;
  const undo=[];
  function preview(){
    const engine=getEngine();
    if(!engine)return;
    engine.inspectVolume(panel.open&&!room?items[current]:null,isolated);
  }
  function hide(){
    if(!panel.open)return;
    mesh?.dispose();mesh=null;isolated=room=launch=false;panel.open=false;preview();
  }
  function snapshot(){
    undo.push([structuredClone(items),current]);
    if(undo.length>24)undo.shift();
  }
  function refresh(){
    mesh?.dispose();mesh=null;
    const engine=getEngine(),item=items[current];
    fields.replaceChildren();
    buildRoom.disabled=!engine||room&&panel.open;
    buildRoom.hidden=!!engine&&engine.meta?.format!=='PLY';
    panel.hidden=!items.length&&!room;
    title.textContent=room?'Entorno completo':'Objetos del escaneo · '+items.length;
    if(!engine){node(fields,'small','Cargando la nube…');return;}
    preview();
    if(room){
      if(items.length)action(fields,'Ver objetos del escaneo',()=>{room=launch=false;refresh();},'room-objects');
      node(fields,'small','Incluye la nube completa con los recortes actuales. La IA contrasta paredes, suelo y techo con las fotos disponibles.');
      if(!panel.open)return;
      const area={kind:'room',label:'Entorno',center:[0,0,0],size:[1.001,1.001,1.001],yaw:0,mesh:data.roomMesh};
      mesh=editMesh({fields,item:area,engine,url,data,prepare,importFile,restore:preview,attach,
        update(patch){data.roomMesh=area.mesh=cloud.meshOptions(patch.mesh);return true;}
      });
      if(launch){
        launch=false;
        mesh?.build();
        buildRoom.scrollIntoView({block:'start'});
      }
      return;
    }
    if(!item){
      node(fields,'small','Sin selecciones. El modelo original sigue intacto.');
      if(undo.length)action(fields,'Deshacer',restore);
      return;
    }
    const list=node(fields,'select');
    list.name='scan-volume';list.setAttribute('aria-label','Objeto del escaneo');
    items.forEach((o,i)=>node(list,'option',(i+1)+' · '+o.label+(o.locked?' · Bloqueado':'')).value=String(i));
    list.value=String(current);
    list.onchange=()=>{current=Number(list.value);refresh();if(isolated)focus();};
    node(fields,'small','Propuesta inicial · '+item.support+' referencias en '+item.views+' vistas'+
      (item.kind==='plane'?'. Comprueba que sea una pared.':'.')+' Revisa los bordes antes de extraer.');
    const tools=node(fields,'div',undefined,'scan-row');
    function focus(){prepare();engine.focusVolume(items[current]);}
    action(tools,'Centrar',focus);
    const isolate=action(tools,isolated?'Ver entorno':'Aislar',()=>{
      isolated=!isolated;if(isolated)focus();refresh();
    },'volume-isolate');
    isolate.setAttribute('aria-pressed',String(isolated));
    if(item.mask){
      const filter=action(fields,item.mask.enabled?'Silueta activa · Ver caja completa':'Aplicar silueta de '+item.mask.views+' vistas',()=>{
        if(item.locked)return;
        if(!isolated){isolated=true;focus();}
        update({mask:{...item.mask,enabled:!item.mask.enabled}});refresh();
      },'volume-mask');
      filter.setAttribute('aria-pressed',String(item.mask.enabled));filter.disabled=item.locked;
      node(fields,'small','La silueta cruza '+item.mask.views+' fotos. Aísla el objeto para revisarla. El filtro permanece fijo al ajustar la caja.');
    }
    if(panel.open)mesh=editMesh({fields,item,engine,url,data,prepare,update,importFile,restore:preview,
      expand(patch){if(update(patch)){refresh();mesh?.build();}}
    });
    const name=node(node(fields,'label','Nombre'),'input');
    Object.assign(name,{name:'volume-label',value:item.label,maxLength:60,disabled:item.locked});
    const notice=node(fields,'small','');
    notice.setAttribute('role','status');
    let undoButton;
    function update(patch){
      try{
        const value=cloud.volume({...item,...patch});
        snapshot();undoButton.disabled=false;Object.assign(item,value);
        if(patch.center||patch.size||'yaw' in patch)mesh?.invalidate();
        if(!patch.mesh&&!patch.label)preview();
        notice.textContent='Guarda el recorrido para conservar los cambios.';
        list.selectedOptions[0].textContent=(current+1)+' · '+item.label;
      }catch{
        notice.textContent='Revisa el nombre, los límites o el giro.';
        return false;
      }
      return true;
    }
    name.onchange=()=>{update({label:name.value});name.value=item.label;};
    node(fields,'small','Coordenadas relativas al centro. El lado mayor de la nube equivale al 100 %.');
    for(const [key,labels] of [['center',['Centro X','Centro Y','Centro Z']],['size',['Ancho','Alto','Fondo']],['yaw',['Giro en Y (°)']]]){
      const grid=key==='yaw'?fields:node(fields,'div',undefined,'volume-grid');
      labels.forEach((text,i)=>{
        const input=node(node(grid,'label',text+(key==='yaw'?'':' %')),'input');
        const angle=key==='yaw';
        const value=()=>Number((angle?item.yaw:item[key][i]*100).toFixed(5));
        Object.assign(input,{type:'number',name:'volume-'+key+'-'+i,value:value(),step:angle?1:.01,
          min:angle?-360:key==='size'?.00001:-200,max:angle?360:key==='size'?400:200,disabled:item.locked});
        input.onchange=()=>{
          const n=input.valueAsNumber;
          if(angle)update({yaw:n});
          else{
            const next=item[key].slice();next[i]=n/100;
            update({[key]:next});
          }
          input.value=value();
        };
      });
    }
    const row=node(fields,'div',undefined,'scan-row');
    action(row,item.visible?'Ocultar caja':'Mostrar caja',()=>{
      update({visible:!item.visible});refresh();
    },'volume-visible');
    action(row,item.locked?'Desbloquear':'Bloquear',()=>{
      update({locked:!item.locked});refresh();
    },'volume-lock');
    action(fields,'Quitar selección',()=>{
      if(item.locked)return;
      snapshot();items.splice(current,1);current=Math.max(0,Math.min(current,items.length-1));
      isolated=false;refresh();
    },'volume-remove').disabled=item.locked;
    undoButton=action(fields,'Deshacer',restore,'volume-undo');undoButton.disabled=!undo.length;
    node(fields,'small',item.mask?.enabled?'La copia usa la caja y la silueta. Si faltan detalles, prueba con la caja completa.':
      'La copia incluye los puntos visibles dentro de la caja, incluso si pertenecen al fondo. Se conserva el PLY original.');
    const extract=action(fields,exporting?'Cancelar extracción':'Descargar objeto PLY',async()=>{
      if(exporting){exporting.abort();return;}
      const controller=exporting=new AbortController();
      const {signal}=controller;
      const {clip,cuts}=data;
      const selection=structuredClone({clip,cuts,volume:item});
      extract.textContent='Cancelar extracción';
      try{
        const file=await filteredPLY({url:new URL(url,document.baseURI)},engine.meta,selection,signal,
          f=>{notice.textContent='Extrayendo puntos · '+Math.round(f*100)+' %';});
        signal.throwIfAborted();
        download(file,selection.volume.label.replace(/[^\p{L}\p{N}-]/gu,'-')+'.ply',file.type);
        notice.textContent='Copia lista en las coordenadas de la captura.';
      }catch(e){notice.textContent=signal.aborted?'Copia cancelada.':e.message;}
      finally{
        exporting=null;
        if(extract.isConnected)extract.textContent='Descargar objeto PLY';
        else if(!disposed)refresh();
      }
    },'volume-extract');
  }
  function restore(){
    if(!undo.length)return;
    const [previous,index]=undo.pop();
    items.splice(0,items.length,...previous);current=index;
    isolated=false;refresh();
  }
  panel.ontoggle=()=>{
    if(panel.open&&getEngine())prepare();
    if(!panel.open)room=launch=isolated=false;
    refresh();
  };
  refresh();
  return {hide,refresh,dispose(){disposed=true;buildRoom.disabled=true;mesh?.dispose();panel.ontoggle=null;exporting?.abort();}};
};
