'use strict';
const geo=require('../project-model/shared/panorama-geo.cjs');

function node(parent,tag,text,style){
  const el=document.createElement(tag);
  if(text!==undefined)el.textContent=text;
  if(style)el.className=style;
  parent.appendChild(el);
  return el;
}
function action(parent,title,fn,style){
  const el=node(parent,'button',title,style);
  el.type='button';el.onclick=fn;
  return el;
}
function shell(model,title,select,close){
  const dialog=node(document.body,'dialog',undefined,'st-atlas-dialog');
  dialog.setAttribute('aria-label',title);
  const grid=node(dialog,'div',undefined,'st-atlas-grid');
  const header=node(grid,'header');
  node(header,'strong',title);
  const tools=node(header,'nav');
  const center=action(tools,'Parada',()=>{model.home();model.invalidate();});
  action(tools,'Ruta',()=>{model.fit();model.invalidate();});
  const streets=action(tools,'Calles',()=>model.streetsLayer());
  streets.title='Cargar la zona visible desde OpenStreetMap';
  action(header,'Cerrar ×',()=>dialog.close());
  const area=node(grid,'main');
  const canvas=node(area,'canvas');
  canvas.setAttribute('aria-label','Mapa interactivo del recorrido');
  model.interact(canvas,select);
  const zoom=node(area,'div',undefined,'st-atlas-zoom');
  for(const step of [1,-1])action(zoom,step===1?'+':'−',()=>model.magnify(step)).title=step===1?'Acercar':'Alejar';
  const status=node(area,'small','', 'st-atlas-status');
  const side=node(grid,'aside');
  const content=node(side,'section');
  const credit=node(side,'footer');
  node(credit,'span','Calles solicita la zona visible a ');
  const source=node(credit,'a','© OpenStreetMap contributors');
  source.href='https://www.openstreetmap.org/copyright';source.target='_blank';source.rel='noopener noreferrer';
  const observer=new ResizeObserver(()=>model.invalidate());
  observer.observe(area);
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.onclose=()=>{observer.disconnect();dialog.remove();close();};
  dialog.showModal();
  function paint(options){
    if(!dialog.open)return;
    streets.setAttribute('aria-pressed',String(!!model.streets));
    center.disabled=!model.selected.geo&&model.editor;
    streets.hidden=zoom.hidden=credit.hidden=!model.geographic;
    model.paint(canvas,{width:area.clientWidth,height:area.clientHeight,density:Math.min(2,Math.ceil(window.devicePixelRatio||1)),...options});
    status.textContent=model.unavailable&&model.streets?'Calles sin conexión · vista local':model.geographic?
      (model.streets?'Mapa de calles':model.zoom>7?'Vista local · activa Calles para ver detalles':'Mapa de referencia'):
      model.local?'Plano interior · metros':'Esquema de paradas · sin coordenadas';
  }
  return {dialog,content,paint};
}
module.exports={node,action,shell};
