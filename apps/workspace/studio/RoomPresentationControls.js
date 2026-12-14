import workshop from '../../../packages/tools/collaboration/shared/workshop.cjs';

export default function mountRoomPresentationControls(studio,parent){
 const media=studio.roomMedia,screen=media.screen,state=screen.state(),mine=studio.client.user.id,creator=studio.room.hostId===mine,person=studio.room.participants.find(p=>p.id===state.presenterId),section=document.createElement('section');section.className='studio-room-presentation';parent.appendChild(section);
 const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;section.appendChild(n);return n;},action=(id,text,fn,disabled=false)=>{const b=add('button',text);b.type='button';b.dataset[id]='';b.disabled=disabled;b.addEventListener('click',()=>studio.guard(fn));return b;};
 const movable=workshop.ROOM_PRESENTATION_MONITOR_ID,currentId=state.monitor?.panelId;
 const targets=(studio.workshop?.items||[]).filter(workshop.isPresentationTarget);
 const current=targets.find(item=>item.id===currentId);
 add('strong','Presentación de pantalla');add('p',state.presenterId?(person&&person.displayName||'Un participante')+(state.trackSid?' está compartiendo pantalla.':' está preparando la presentación.'):'Lista para compartir.').className='studio-muted';
 if(current)add('p','Monitor seleccionado · '+(current.label||'Monitor web')).className='studio-muted';
 if(screen.canShare()) {
  if (!state.presenterId) {
   const label=add('label','Mostrar en');
   const select=document.createElement('select');select.dataset.roomScreenTarget='';select.disabled=!!screen.pending;
   const options=[['','Destino de la sala'],...targets.filter(item=>item.id!==movable).map(item=>[item.id,item.label||'Monitor web']),[movable,'Monitor móvil de la sala']];
   for(const [id,title] of options){
    const option=document.createElement('option');option.value=id;option.textContent=title;select.appendChild(option);
   }
   const desired=screen.targetPanelId===undefined ? currentId : screen.targetPanelId;
   select.value=options.some(([id])=>id===desired) ? desired : '';
   select.addEventListener('change',()=>{screen.targetPanelId=select.value||null;});label.appendChild(select);
  }
  action('roomScreenShare',screen.label(),()=>screen.toggle(),!!screen.pending||!!state.presenterId&&state.presenterId!==mine);
 } else add('p','Puedes ver las presentaciones aquí. Para compartir una pantalla, usa un PC.').className='studio-muted';
 action('roomScreenView','Ampliar presentación',()=>studio.roomPresentation.openExpanded(),!state.trackSid);
 if(creator||state.presenterId===mine)action('roomScreenPlace','Colocar monitor móvil frente a mí',async()=>{await screen.place();studio.close();});
 if(studio.workshop?.canMovePresentationMonitor(currentId))action('roomScreenMove','Mover monitor en la sala',()=>{studio.close();studio.workshop.movePresentationMonitor(currentId);});
 if(creator&&state.presenterId&&state.presenterId!==mine)action('roomScreenStop','Detener presentación',()=>screen.stopPresentation());
 add('p','El navegador te permite elegir una pestaña, ventana o pantalla. Se comparte la imagen; usa tu micrófono para explicar.').className='studio-muted';
 if(screen.error){const p=add('p',screen.error);p.className='studio-error';p.setAttribute('role','status');}
}
