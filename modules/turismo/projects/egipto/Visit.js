import {createExperienceIcon} from '../../../../packages/navigation-ui/ExperienceHeader.js';
import {cover} from './catalog.mjs';

// Keep a single cross-origin viewer alive. Opening the guide or the list must
// leave the visitor's camera and the provider's navigation state untouched.
export function openVisit(ctx,items,id){
  const initial=items.findIndex(item=>item.id===id);
  if(initial<0)return;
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
  const icon=name=>createExperienceIcon(document,name);
  const number=n=>String(n).padStart(2,'0');
  const stage=el(dialog,'section');
  const outside=el(dialog,'div');
  outside.className='visit-outside';
  outside.hidden=true;
  outside.onclick=()=>setPanel(null);
  const rail=el(dialog,'nav');
  rail.setAttribute('aria-label','Controles de Egipto');
  function shortcut(name,label,run){
    const button=action(rail,'',run);
    button.dataset.action=name;
    button.append(icon(name));
    el(button,'span',label);
    return button;
  }
  const back=shortcut('back','Volver',close);
  back.title='Volver a la recepción';
  const scenes=shortcut('scenes','Visitas',()=>toggle(scenes));
  const guide=shortcut('guide','Guía',()=>toggle(guide));
  const panel=el(dialog,'aside');
  panel.id='egypt-panel';
  panel.hidden=true;
  panel.setAttribute('aria-labelledby','egypt-panel-title');
  for(const button of [scenes,guide]){
    button.setAttribute('aria-controls',panel.id);
    button.setAttribute('aria-expanded','false');
  }
  const heading=el(panel,'header');
  const title=el(heading,'h2');
  title.id='egypt-panel-title';
  const count=el(heading,'span');
  const dismiss=action(heading,'×',()=>setPanel(null));
  dismiss.setAttribute('aria-label','Cerrar panel');
  const list=el(panel,'div');
  list.className='visit-list';
  const notes=el(panel,'article');
  notes.setAttribute('aria-live','polite');
  const place=el(notes,'h3'),detail=el(notes,'strong'),tip=el(notes,'p'),credit=el(notes,'small');
  const steps=el(panel,'footer');
  const prev=action(steps,'Anterior',()=>choose(current-1));
  prev.prepend(icon('back'));
  prev.setAttribute('aria-label','Visita anterior');
  const next=action(steps,'Siguiente',()=>choose(current+1));
  next.append(icon('back'));
  next.setAttribute('aria-label','Siguiente visita');

  let current=-1,opener=null,closed=false,timer;
  const choices=[];
  function choose(index){
    setPanel(null);
    if(index!==current)show(index);
  }
  function buildList(){
    for(const [index,item] of items.entries()){
      const row=action(list,'',()=>choose(index));
      row.dataset.visit=item.id;
      const image=el(row,'img');
      image.alt='';image.loading='lazy';image.referrerPolicy='no-referrer';
      image.onerror=()=>{image.onerror=null;image.src=cover;};
      image.src=item.preview||cover;
      el(row,'small',number(index+1));
      el(row,'span',item.title);
      choices.push(row);
    }
  }
  function toggle(button){
    setPanel(opener===button?null:button);
  }
  function setPanel(button){
    const previous=opener;
    opener=button;
    panel.hidden=outside.hidden=!button;
    stage.inert=!!button;
    scenes.setAttribute('aria-expanded',String(button===scenes));
    guide.setAttribute('aria-expanded',String(button===guide));
    if(!button){
      previous?.focus({preventScroll:true});
      return;
    }
    const browsing=button===scenes;
    title.textContent=browsing?'Visitas':'Guía de la visita';
    list.hidden=!browsing;
    notes.hidden=browsing;
    if(browsing){
      if(!choices.length)buildList();
      choices.forEach((row,i)=>row.setAttribute('aria-current',String(i===current)));
      list.scrollTop=0;
      choices[current].scrollIntoView({block:'nearest'});
      choices[current].focus({preventScroll:true});
    }else{
      notes.scrollTop=0;
      dismiss.focus({preventScroll:true});
    }
  }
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
    current=index;
    clearTimeout(timer);
    count.textContent=number(index+1)+' / '+number(items.length);
    scenes.title='Visitas · '+count.textContent+' · '+item.title;
    guide.title='Guía de '+item.title;
    prev.disabled=index===0;
    next.disabled=index===items.length-1;
    prev.title=items[index-1]?.title || '';
    next.title=items[index+1]?.title || '';
    place.textContent=item.title;
    detail.textContent=item.detail;
    tip.textContent=item.guide;
    credit.textContent=item.provider+' · Selección de Generación Estudiantil';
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
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-pointer-lock');
    frame.onload=()=>{
      if(!frame.isConnected)return;
      clearTimeout(timer);
      status.remove();
    };
    frame.onerror=()=>{if(frame.isConnected)retry('No se pudo cargar la visita. Comprueba tu conexión e inténtalo de nuevo.');};
    timer=setTimeout(()=>retry('La carga tarda más de lo habitual. Puedes esperar o volver a intentarlo.'),20000);
    frame.src=item.embed;
    stage.append(frame);
  }
  list.onkeydown=event=>{
    const index=choices.indexOf(event.target);
    const keys={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:choices.length-1};
    if(!Object.hasOwn(keys,event.key))return;
    event.preventDefault();
    choices[keys[event.key]]?.focus();
  };
  dialog.oncancel=event=>{
    event.preventDefault();
    if(opener)setPanel(null);
    else close();
  };
  dialog.onclose=close;
  document.body.append(dialog);
  ctx.desktopLook.unlock();ctx.input.reset();ctx.publicDialogOpen=true;
  dialog.showModal();
  back.focus();
  show(initial);
  return {close};
}
