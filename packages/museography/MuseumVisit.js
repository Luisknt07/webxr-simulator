import {museumStop,eras,museumDoors} from './catalog.mjs';
import {lectern} from './Lectern.js';
import {exhibition} from './Exhibition.js';

const element=(parent,tag,text)=>{
  const node=document.createElement(tag);
  if(text)node.textContent=text;
  parent.append(node);return node;
};
const languages=['es','en','pt'];
export function museumVisit(ctx,options){
  const {rooms,move,portals,openPanorama,meet,notify}=options;
  const host=options.host!==false;
  const scope='smarttwin:museo:visita:1:'+(options.user||'local');
  let done=new Set();
  try{done=new Set(JSON.parse(localStorage.getItem(scope)||'[]'));}catch{/* Private browsing */}
  const progress=()=>rooms.filter(room=>done.has(room.id)).length+' de '+rooms.length+' retos';
  const container=element(document.body,'aside');
  container.className='museum-visit';container.setAttribute('aria-label','Guía del museo');
  const sheet=element(container,'section'),bar=element(container,'footer');
  let current,display,desk,utterance,language='es',era,angle,scale,cool,opened=false,compact=false,quiz=false,feedback='';
  let disposed=false;
  function silence(){
    if(!utterance)return;
    utterance.onend=utterance.onerror=null;utterance=null;
    window.speechSynthesis?.cancel();
  }
  function speak(){
    if(utterance){silence();paint();return;}
    if(!window.speechSynthesis||!window.SpeechSynthesisUtterance){
      notify('Este dispositivo no ofrece lectura en voz alta. Puedes leer el texto en la ficha.');return;
    }
    const line=utterance=new SpeechSynthesisUtterance(current.narration[language]);
    line.lang={es:'es-ES',en:'en-US',pt:'pt-BR'}[language];
    line.rate=.94;
    line.onend=line.onerror=e=>{
      if(utterance!==line)return;
      utterance=null;
      if(e.type==='error')notify('No hay voz disponible en ese idioma. El texto sigue en la ficha.');
      paint();
    };
    window.speechSynthesis.speak(line);paint();
  }
  function answer(index){
    if(index===current.correct){
      const updated=!done.has(current.id);
      done.add(current.id);
      if(updated)display.updateScore(progress());
      try{localStorage.setItem(scope,JSON.stringify([...done]));}catch{/* Session only */}
      feedback='¡Correcto! '+progress()+'.';
    }else feedback='Mira otra vez la pieza y vuelve a intentarlo.';
    paint();
  }
  function controls(){
    const actions=[];
    const btn=(id,text,run,on=false)=>({id,text,run,on});
    const index=rooms.indexOf(current);
    const skip=direction=>move(rooms[(index+direction+rooms.length)%rooms.length].id);
    const prev=btn('prev','← Anterior',()=>skip(-1)),next=btn('next',index===rooms.length-1?'Al inicio ↺':'Siguiente →',()=>skip(1),true);
    const nav=host&&rooms.length>1?[prev,next]:[];
    const {slug}=current;
    const examine=['arqueologia','esculturas','temporal','historia'].includes(slug);
    const label=(host?'VISITA':'VISITA CON GUÍA')+'   '+(index+1)+' / '+rooms.length+'     ·     '+progress();
    const solved=done.has(current.id);
    const title=quiz?current.question:current.object;
    let text=quiz?feedback|| (solved?'Reto completado. Puedes practicar de nuevo.':'Selecciona una respuesta.'):current.narration[language];
    if(quiz){
      actions.push(current.answers.map((a,i)=>btn('answer-'+i,a,()=>answer(i),solved && i===current.correct)));
    }else{
      if(slug==='historia'){
        if(language==='es')text=eras[era].text;
        if(host)actions.push(eras.map((entry,i)=>btn('era-'+i,entry.title,()=>set(current.id,i),era===i)));
        else text=eras[era].title+' · '+text;
      }
      if(examine){
        const adjust=(rotation,zoom,light=false)=>()=>{
          angle+=rotation;
          scale=Math.min(slug==='arqueologia'?1.33:slug==='historia'?1.11:1.39,Math.max(.62,scale+zoom));
          if(light)cool=!cool;
          display.adjust(angle,scale,cool);
          paint();
        };
        actions.push([btn('turn-left','↶ Girar',adjust(-Math.PI/8,0)),btn('turn-right','Girar ↷',adjust(Math.PI/8,0)),
          btn('smaller','−',adjust(0,-.1)),btn('larger','+',adjust(0,.1)),btn('light',cool?'Luz fría':'Luz cálida',adjust(0,0,true),cool)]);
      }
      if(slug==='panorama')actions.push([btn('panorama','Abrir panorama 360°',()=>{silence();opened=false;paint();openPanorama();},true)]);
      if(slug==='auditorio' || slug==='recepcion'){
        const row=[];
        if(meet)row.push(btn('group','Sala grupal',meet));
        if(slug==='auditorio' && host){
          const missing=rooms.find(room=>!done.has(room.id));
          if(missing)row.push(btn('review','Reto pendiente',async()=>{
            if(missing!==current)await move(missing.id);
            if(!disposed&&current===missing){quiz=true;opened=true;paint();}
          }));
        }
        if(row.length)actions.push(row);
      }
    }
    const tools=[btn('audio',utterance?'Detener':'▶ Escuchar',speak,!!utterance),
      btn('language',language.toUpperCase()+' ↻',()=>{
        silence();language=languages[(languages.indexOf(language)+1)%3];quiz=false;paint();
      }),btn('quiz',quiz?'Ver ficha':solved?'Reto ✓':'Reto',()=>{quiz=!quiz;feedback='';paint();},quiz)];
    return {label,title,text,actions,tools,nav,rows:[...actions,tools,...(nav.length?[nav]:[])]};
  }
  function paint(){
    if(disposed)return;
    const model=controls();
    desk.paint(model);
    const focus=container.contains(document.activeElement)?document.activeElement.dataset.museum:null;
    const button=(parent,item)=>{
      const node=element(parent,'button',item.text);node.type='button';node.dataset.museum=item.id;
      node.className=item.on?'active':'';
      node.onclick=item.run;
      const label={smaller:'Reducir pieza',larger:'Ampliar pieza',language:'Cambiar idioma de audioguía',prev:'Sala anterior',next:'Sala siguiente'}[item.id];
      if(label){node.title=label;node.setAttribute('aria-label',label);}
      return node;
    };
    sheet.hidden=!opened;sheet.replaceChildren();bar.replaceChildren();
    const inspection=!!model.actions.length&&!quiz;
    sheet.classList.toggle('compact',compact&&inspection);
    if(opened){
      const header=element(sheet,'header');
      element(header,'small',compact&&inspection?current.object:model.label);
      if(inspection)button(header,{id:'compact',text:compact?'Ver ficha':'Solo controles',run:()=>{compact=!compact;paint();}});
      button(header,{text:'×',id:'close',run:()=>{opened=false;paint();}}).setAttribute('aria-label','Cerrar ficha');
      element(sheet,'h2',model.title);
      if(!quiz)element(sheet,'em',current.medium);
      element(sheet,'p',model.text).setAttribute('aria-live','polite');
      for(const group of [...model.actions,model.tools]){
        const row=element(sheet,'div');
        for(const item of group)button(row,item);
      }
    }
    const [prev,next]=model.nav;
    if(prev)button(bar,{...prev,text:'←'});
    const toggle=button(bar,{id:'guide',text:current.title,run:()=>{
      opened=!opened;compact=false;quiz=false;feedback='';ctx.desktopLook?.unlock();ctx.input?.reset();paint();
    }});
    toggle.setAttribute('aria-expanded',String(opened));
    toggle.prepend(element(document.createDocumentFragment(),'small','GUÍA  ·  '+(rooms.indexOf(current)+1)+' / '+rooms.length));
    if(next)button(bar,{...next,text:'→'});
    if(focus)container.querySelector('[data-museum="'+focus+'"]')?.focus({preventScroll:true});
  }
  function set(id,stage=1){
    const target=museumStop(id);
    if(disposed||!rooms.includes(target)||!eras[stage]||current===target&&era===stage)return;
    if(current!==target){
      quiz=false;compact=false;feedback='';angle=0;scale=1;cool=false;silence();
      const doors=museumDoors(rooms,id);
      const remaining=rooms.filter(r=>r!==target && !doors.some(d=>d?.id===r.id));
      const preview=r=>'covers/museo-'+r.slug+'.webp';
      const gallery={order:rooms.map(r=>r.id),side:[],rearTitle:'Salas del museo',
        rear:remaining.map(r=>({id:r.id,title:r.title,preview:preview(r)}))};
      portals.set({museum:true,reception:id==='lobby',gallery,heading:target.title,welcome:target.text,inspect:()=>{
        if(ctx.vrMode){speak();return;}
        ctx.desktopLook?.unlock();ctx.input?.reset();opened=true;compact=false;quiz=false;paint();
      },instruments:id==='lobby'||id==='museo-pinturas',accent:'#edbe80',stations:[],guide:{}},doors.map(door=>door && {...door,preview:preview(museumStop(door.id))}));
    }
    current=target;era=stage;
    desk?.dispose();display?.dispose();
    display=exhibition(ctx,current,rooms.indexOf(current)+1,era,progress());
    display.adjust(angle,scale,cool);
    desk=lectern(ctx,display.root,display.work,()=>{
      if(ctx.vrMode){if(!utterance)speak();return;}
      ctx.desktopLook?.unlock();ctx.input?.reset();opened=true;compact=false;quiz=false;paint();
    });
    paint();ctx.voiceAssistant?.syncContext();
  }
  function show(visible){
    if(disposed)return;
    const active=visible&&!ctx.workshopToolActive&&!ctx.publicDialogOpen&&!ctx.studioMenuOpen&&!ctx.voicePanelOpen;
    if(container.hidden!==(!active||!!ctx.vrMode))container.hidden=!active||!!ctx.vrMode;
    desk.show(active,!!ctx.vrMode||!opened);
    display.root.visible=!!visible;
    if(!visible)silence();
  }
  const api={set,show,get id(){return current?.id;},get state(){return {id:current.id,era};},
    context:()=>({title:current.title,lastMessage:current.object+'. '+current.medium+'. '+current.text+
      (current.slug==='historia'?' '+eras[era].text:'')+' '+progress()+'.'}),
    xrRows:()=>{
      // Keep the wrist menu readable. The lectern also provides the full
      // dossier, language, inspection and challenge controls in the room.
      const {nav,tools,actions}=controls();
      return [...nav,...tools,...actions.flat()].filter(b=>b.id!=='group')
        .map(b=>['museum-'+b.id,b.text,b.run]);
    },
    dispose(){
      disposed=true;silence();desk.dispose();display.dispose();container.remove();
      if(ctx.museum===api)delete ctx.museum;
    }
  };
  set(options.start||rooms[0].id,options.era);
  ctx.museum=api;
  return api;
}
