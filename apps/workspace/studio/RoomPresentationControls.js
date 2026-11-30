export default function mountRoomPresentationControls(studio,parent){
 const media=studio.roomMedia,screen=media.screen,state=screen.state(),mine=studio.client.user.id,creator=studio.room.hostId===mine,person=studio.room.participants.find(p=>p.id===state.presenterId),section=document.createElement('section');section.className='studio-room-presentation';parent.appendChild(section);
 const add=(tag,text)=>{const n=document.createElement(tag);n.textContent=text;section.appendChild(n);return n;},action=(id,text,fn,disabled=false)=>{const b=add('button',text);b.type='button';b.dataset[id]='';b.disabled=disabled;b.addEventListener('click',()=>studio.guard(fn));return b;};
 add('strong','Presentación de pantalla');add('p',state.presenterId?(person&&person.displayName||'Un participante')+(state.trackSid?' está compartiendo pantalla.':' está preparando la presentación.'):'El monitor de la sala está disponible.').className='studio-muted';
 if(screen.canShare())action('roomScreenShare',screen.label(),()=>screen.toggle(),!!screen.pending||!!state.presenterId&&state.presenterId!==mine);else add('p','Puedes ver las presentaciones aquí. Para compartir una pantalla, usa un PC.').className='studio-muted';
 action('roomScreenView','Ampliar presentación',()=>studio.roomPresentation.openExpanded(),!state.trackSid);
 if(creator||state.presenterId===mine)action('roomScreenPlace','Colocar monitor frente a mí',()=>screen.place());
 if(creator&&state.presenterId&&state.presenterId!==mine)action('roomScreenStop','Detener presentación',()=>screen.stopPresentation());
 add('p','El navegador te permite elegir una pestaña, ventana o pantalla. Se comparte la imagen; usa tu micrófono para explicar.').className='studio-muted';
 if(screen.error){const p=add('p',screen.error);p.className='studio-error';p.setAttribute('role','status');}
}
