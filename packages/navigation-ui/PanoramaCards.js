import tour from '../project-model/shared/panorama-tour.cjs';
import viewport from './PanoramaViewport.cjs';

export function element(tag,parent,text,className) {
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(className)node.className=className;
  if(parent)parent.appendChild(node);
  return node;
}

// Only resolve media owned by this project. External sites require an explicit
// action, including for a preview. Stop playback on close, navigation or unload.
export default class PanoramaCards {
  constructor(ctx,notice){
    this.ctx=ctx;
    this.notice=notice;
    const dialog=this.dialog=element('dialog',document.body,undefined,'st-pano-card');
    dialog.setAttribute('aria-label','Información del recorrido');
    dialog.oncancel=e=>{e.preventDefault();this.close();};
    dialog.onclick=e=>{if(e.target===dialog)this.close();};
    dialog.onkeydown=e=>e.stopPropagation();
  }
  file(id,kind) {
    const sample=this.ctx.tourAssets?.get(id);
    if(sample&&tour.media[kind](sample.name))return sample.path;
    const library=this.ctx.editor?.library;
    const entry=library?.getEntry(id);
    if(!entry?.id||!tour.media[kind](entry.name))throw Error('Falta el recurso multimedia del proyecto.');
    return library.getURL(entry);
  }
  get playing(){
    return !!this.voice || !!this.players?.some(player=>!player.paused&&!player.ended);
  }
  syncSound(mixer){
    if(!this.point||!mixer)return;
    if(this.voice&&(mixer.muted||!mixer.volume)){
      this.stopVoice();
      const listen=this.dialog.querySelector('.st-pano-listen');
      if(listen)listen.textContent='Escuchar';
    }
    for(const player of this.players){
      if(player.muted!==mixer.muted)player.muted=mixer.muted;
      if(Math.abs(player.volume-mixer.volume)>.001)player.volume=mixer.volume;
    }
  }
  stopVoice(){
    if(this.voice){
      this.voice.onend=this.voice.onerror=null;
      this.voice=null;
      window.speechSynthesis.cancel();
    }
  }
  speak(body,button) {
    if(this.voice){
      this.stopVoice();
      if(button)button.textContent='Escuchar';
      return;
    }
    if(!window.speechSynthesis || !window.SpeechSynthesisUtterance){
      this.notice('No hay voz disponible en este dispositivo. Puedes leer el texto de la guía.');
      return;
    }
    const mixer=this.ctx.sceneAudio||this.ctx.editor?.industrialAudio;
    if(mixer&&(mixer.muted||!mixer.volume)){
      this.notice('Activa el sonido para escuchar la guía.');return;
    }
    const utterance=this.voice=new SpeechSynthesisUtterance(body);
    utterance.lang='es-ES';
    utterance.rate=.96;
    utterance.volume=mixer?.volume??1;
    utterance.onend=utterance.onerror=()=>{
      this.voice=null;
      if(button)button.textContent='Escuchar';
    };
    if(button)button.textContent='Detener lectura';
    window.speechSynthesis.speak(utterance);
  }
  openPanorama(panel,point){
    const host=element('div',panel,undefined,'st-card-sphere');
    const status=element('small',panel,'Cargando panorama…');
    const view=this.panorama=viewport(host);
    view.canvas.tabIndex=0;view.canvas.setAttribute('aria-label','Panorama interactivo. Arrastra o usa las flechas para mirar.');
    const actions=element('footer',panel);
    const turn=(yaw,pitch=0)=>view.center({yaw:tour.offset(view.view.yaw+yaw),pitch:Math.max(-85,Math.min(85,view.view.pitch+pitch))});
    for(const [text,title,fn] of [['←','Mirar a la izquierda',()=>turn(-35)],['→','Mirar a la derecha',()=>turn(35)],
      ['Centrar','Restablecer la vista',()=>view.reset()],['−','Alejar',()=>view.zoom(.8)],['+','Acercar',()=>view.zoom(1.25)]]){
      const key=element('button',actions,text);key.type='button';key.title=title;key.setAttribute('aria-label',title);key.onclick=fn;
    }
    view.canvas.onkeydown=e=>{
      const d={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,12],ArrowDown:[0,-12]}[e.key];
      if(d){e.preventDefault();turn(...d);}
    };
    view.load(this.file(point.image,'image'),{yaw:0,pitch:0}).then(()=>{
      if(this.panorama===view)status.textContent='Arrastra para mirar. Amplía con dos dedos o con la rueda.';
    }).catch(error=>{
      if(this.panorama===view){view.dispose();this.panorama=null;host.hidden=actions.hidden=true;status.textContent=error.message;}
    });
  }
  close(){
    this.panorama?.dispose();this.panorama=null;
    this.stopVoice();
    for(const player of this.dialog.querySelectorAll('audio,video')){
      player.pause();player.removeAttribute('src');player.load();
    }
    if(this.dialog.open)this.dialog.close();
    this.dialog.replaceChildren();
    this.point=null;this.players=[];
  }
  open(point){
    this.close();
    this.point=point;
    const {dialog}=this;
    try {
      const panel=element('article',dialog);
      const top=element('header',panel);
      element('small',top,point.panorama?'Panorama 360°':tour.types[point.kind]);
      const close=element('button',top,'×');
      close.setAttribute('aria-label','Cerrar ficha');close.onclick=()=>this.close();
      element('h2',panel,point.title);
      if(point.panorama){
        if(!this.ctx.vrMode)this.openPanorama(panel,point);
      }else if(point.image || point.poster){
        const img=element('img',panel);
        img.alt=point.title;
        img.src=point.poster||this.file(point.image,'image');
        img.onclick=()=>img.classList.toggle('expanded');
        img.onerror=()=>img.replaceWith(document.createTextNode('Imagen no disponible.'));
      }
      if(point.body)element('p',panel,point.body);
      for(const type of ['audio','video']){
        if(!point[type])continue;
        const player=element(type,panel);
        this.players.push(player);
        this.syncSound(this.ctx.sceneAudio||this.ctx.editor?.industrialAudio);
        player.controls=true;player.playsInline=true;
        player.preload='metadata';player.src=this.file(point[type],type);
        player.onplay=()=>{
          this.stopVoice();
          for(const other of panel.querySelectorAll('audio,video'))if(other!==player)other.pause();
        };
        player.onerror=()=>{
          if(player.isConnected)element('p',panel,'El navegador no puede reproducir este archivo.');
        };
        const primary=point.kind==='audio'&&point.audio?'audio':point.video?'video':'audio';
        if(type===primary&&(point.kind===type||this.ctx.vrMode))player.play().catch(()=>{});
      }
      if(point.url){
        const url=tour.website(point.url);
        const links=element('footer',panel);
        const preview=element('button',links,'Vista previa');
        const outside=element('a',links,'Abrir '+new URL(url).hostname+' ↗');
        outside.href=url;outside.target='_blank';outside.rel='noopener noreferrer';
        preview.onclick=()=>{
          const frame=element('iframe',panel);
          frame.title=point.title;frame.referrerPolicy='no-referrer';
          frame.setAttribute('sandbox','allow-scripts');
          frame.src=url;
          preview.remove();
          element('small',panel,'Si el sitio impide la vista previa, ábrelo en otra pestaña.');
        };
      }
      if(point.body && !point.audio && !point.video && window.speechSynthesis){
        const button=element('button',panel,'Escuchar','st-pano-listen');
        button.onclick=()=>this.speak(point.body,button);
        if(point.kind==='audio')button.click();
      }
      if(!this.ctx.vrMode)dialog.showModal();
    }catch(error){this.close();this.notice(error.message);}
  }
  dispose(){this.close();this.dialog.remove();}
}
