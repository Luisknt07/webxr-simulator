import {source} from './catalog.mjs';

// Keep a single cross-origin viewer alive. The tour provider owns the camera
// inside the frame. The lobby keeps its own pose and input on return.
export function openVisit(ctx,items,id){
  if(!items.some(item=>item.id===id))return;
  const dialog=document.createElement('dialog');
  dialog.className='egypt-tour';
  dialog.setAttribute('aria-label','Egipto monumental');
  function el(parent,tag,text){
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    parent.append(node);
    return node;
  }
  function action(parent,text,run){
    const node=el(parent,'button',text);
    node.type='button';
    node.onclick=run;
    return node;
  }
  function link(parent,text,href){
    const node=el(parent,'a',text);
    node.target='_blank';node.rel='noopener noreferrer';node.href=href;
    return node;
  }
  const bar=el(dialog,'header');
  const back=action(bar,'← Volver',close);
  const select=el(bar,'select');
  select.setAttribute('aria-label','Cambiar de visita');
  items.forEach((item,i)=>{
    el(select,'option',String(i+1).padStart(2,'0')+' · '+item.title).value=item.id;
  });
  const direct=link(bar,'Abrir original ↗',items[0].url);
  const stage=el(dialog,'section');
  const footer=el(dialog,'footer');
  const notes=el(footer,'div');
  const credit=el(notes,'strong'),tip=el(notes,'span');
  link(notes,'Fuente de la selección ↗',source);
  const prev=action(footer,'←',()=>show(select.selectedIndex-1));
  prev.setAttribute('aria-label','Visita anterior');
  const next=action(footer,'Siguiente →',()=>show(select.selectedIndex+1));
  let closed=false,timer;
  function close(){
    if(closed)return;
    closed=true;
    clearTimeout(timer);
    stage.replaceChildren();
    dialog.close();dialog.remove();
    ctx.publicDialogOpen=false;
    ctx.input.reset();
  }
  function show(index){
    const item=items[index];
    if(!item || closed)return;
    clearTimeout(timer);
    select.selectedIndex=index;
    direct.href=item.url;
    prev.disabled=index===0;
    next.disabled=index===items.length-1;
    credit.textContent=item.detail+' · '+item.provider;
    tip.textContent=item.guide;
    stage.replaceChildren();
    const status=el(stage,'div','Conectando con '+item.provider+'…');
    status.setAttribute('role','status');
    function retry(message){
      clearTimeout(timer);
      status.textContent=message;
      action(status,'Reintentar',()=>show(index));
    }
    if(!navigator.onLine){
      retry('Necesitas conexión a internet para abrir esta visita.');
      return;
    }
    const frame=document.createElement('iframe');
    frame.title=item.title+' · '+item.provider;
    frame.referrerPolicy='strict-origin-when-cross-origin';
    frame.allowFullscreen=true;
    frame.allow='fullscreen; xr-spatial-tracking; gyroscope; accelerometer';
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-pointer-lock');
    frame.onload=()=>{
      if(!frame.isConnected)return;
      clearTimeout(timer);
      status.remove();
    };
    frame.onerror=()=>{if(frame.isConnected)retry('El visor no respondió. También puedes abrir el original.');};
    timer=setTimeout(()=>retry('La carga tarda más de lo habitual. Puedes abrir el original.'),20000);
    frame.src=item.embed;
    stage.append(frame);
  }
  select.onchange=()=>show(select.selectedIndex);
  dialog.oncancel=event=>{event.preventDefault();close();};
  dialog.onclose=close;
  document.body.append(dialog);
  ctx.desktopLook.unlock();ctx.input.reset();ctx.publicDialogOpen=true;
  dialog.showModal();
  back.focus();
  show(items.findIndex(item=>item.id===id));
  return {close};
}
