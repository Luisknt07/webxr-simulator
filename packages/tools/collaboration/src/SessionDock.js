import {createExperienceIcon} from '../../../navigation-ui/ExperienceHeader.js';

/** Persistent in-session controls. Capture devices still require a click. */
export default class SessionDock {
 constructor(studio,dom=document){
  this.studio=studio;this.dom=dom;this.root=dom.createElement('nav');this.root.className='studio-session-dock';this.root.setAttribute('aria-label','Controles de la sesión grupal');this.root.hidden=true;this.buttons={};
  const actions=[['reconnect','Reconectar audio y video','restart',()=>studio.roomMedia.reconnect()],['screen','Compartir pantalla','screen',()=>studio.roomMedia.screen.toggle()],['camera','Cámara en directo','camera',()=>studio.roomMedia.camera()],['microphone','Micrófono','microphone',()=>studio.roomMedia.microphone()],['hand','Levantar la mano','hand',()=>studio.roomMedia.hand()],['listen','Escuchar sala','sound',()=>studio.roomMedia.listen()],['participants','Participantes','rooms',()=>studio.open('participants')],['chat','Chat','chat',()=>studio.open('chat')],['session','Administrar mi sesión','menu',()=>studio.open('rooms')],['leave','Salir de la sala','leave',()=>studio.exitRoom()]];
  for(const [id,label,icon,action]of actions){const button=dom.createElement('button');button.type='button';button.dataset.sessionAction=id;button.appendChild(createExperienceIcon(dom,icon));const copy=dom.createElement('span');copy.className='studio-session-tooltip';copy.textContent=label;button.appendChild(copy);button.addEventListener('click',()=>studio.guard(action));this.root.appendChild(button);this.buttons[id]=button;}
  for(const type of ['pointerdown','pointerup','click','keydown','keyup'])this.root.addEventListener(type,event=>{event.stopPropagation();if(type==='pointerdown'||type==='keydown'){studio.editor.hooks.unlock();studio.editor.hooks.clearKeyboard();}});
  this.status=dom.createElement('span');this.status.className='studio-session-status';this.status.setAttribute('role','status');this.root.prepend(this.status);dom.body.appendChild(this.root);
 }
 update(){
  const s=this.studio,room=s.room,m=s.roomMedia,visible=!!room&&!s.editor.active&&!s.ctx.vrMode;if(this.root.hidden===visible)this.root.hidden=!visible;if(this.active!==!!room){this.active=!!room;this.dom.body.classList.toggle('studio-in-room',!!room);}if(!visible)return;
  this.root.classList.toggle('studio-session-panel-open',!s.drawer.hidden&&['rooms','participants','chat','avatar'].includes(s.page));
  const voice=m.voiceState(),id=s.client.user.id,online=room.participants.filter(p=>p.online).length,raised=voice.requests.includes(id);
  const reconnecting=!!(m.reconnectRequest&&m.reconnectRequest.roomId===room.id),signature=[room.id,voice.revision,m.status,m.muted,m.cameraEnabled,m.deafened,m.playbackBlocked,m.screen.enabled,!!m.screen.pending,m.screen.canShare(),reconnecting,online,s.page,s.drawer.hidden,m.unread,m.canChat].join('|');if(signature===this.signature)return;this.signature=signature;
  const statuses={unconfigured:'Audio y video no disponibles en este servidor',error:'No se pudo conectar audio y video · pulsa Reconectar',disconnected:'Audio y video desconectados · pulsa Reconectar',reconnecting:'Reconectando audio y video…',connecting:'Conectando audio y video…'};
  this.status.textContent=m.status==='connected'?(m.playbackBlocked?'Pulsa Escuchar para activar el audio':m.muted?'Sala conectada · micrófono apagado':'Sala conectada · micrófono encendido'):statuses[m.status]||'Conectando voz…';
  const set=(key,label,pressed,disabled=false)=>{const b=this.buttons[key];b.setAttribute('aria-label',label);b.title=label;b.setAttribute('aria-pressed',String(!!pressed));b.disabled=disabled;b.querySelector('span').textContent=label;};
  this.buttons.reconnect.hidden=['connected','unconfigured'].includes(m.status);set('reconnect',reconnecting?'Reconectando audio y video…':'Reconectar audio y video',false,reconnecting);
  this.buttons.screen.hidden=!m.screen.canShare();set('screen',m.screen.label(),m.screen.enabled,m.status!=='connected'||!!m.screen.pending||!!m.screen.state().presenterId&&m.screen.state().presenterId!==id);
  set('camera',m.cameraLabel(),m.cameraEnabled,m.status!=='connected');
  set('microphone',m.microphoneLabel(),!m.muted,m.status!=='connected');this.buttons.microphone.dataset.muted=String(m.muted);
  set('hand',raised?'Bajar la mano':'Levantar la mano',raised);
  set('listen',m.listenLabel(),!m.deafened&&!m.playbackBlocked,m.status!=='connected');set('participants','Participantes · '+online,s.page==='participants'&&!s.drawer.hidden);this.buttons.participants.dataset.count=String(online);
  set('chat',m.unread?'Chat de la sala · Sin leer '+m.unread:'Chat de la sala',s.page==='chat'&&!s.drawer.hidden,!m.canChat);
  if(m.unread)this.buttons.chat.dataset.count=String(m.unread);else delete this.buttons.chat.dataset.count;
  set('session',room.role==='host'?'Administrar mi sesión':'Detalles de la sesión',s.page==='rooms'&&!s.drawer.hidden);set('leave','Salir de la sala',false);
 }
 dispose(){this.root.remove();this.dom.body.classList.remove('studio-in-room');}
}
