import tour from '../project-model/shared/panorama-tour.cjs';
import previews from './TourPreviews.cjs';
import movies from './LocalVideo.cjs';
import PanoramaLocation from './PanoramaLocation.js';
import PanoramaCards,{element} from './PanoramaCards.js';

const icons={
  portal:'M5 20V9a7 7 0 0 1 14 0v11m-15 0h16M9 12h6m-3-3 3 3-3 3',
  rotate:'M6 8C0 10 1 17 12 17c5 0 9-2 9-5s-4-5-9-5H6m3-3L6 7l3 3M12 14l3 3-3 3',
  back:'M19 12H5m6-6-6 6 6 6',prev:'M15 5l-7 7 7 7',next:'M9 5l7 7-7 7',exit:'M6 6l12 12M6 18L18 6',
  plus:'M12 4v16M4 12h16',minus:'M4 12h16',origin:'M12 2l8 19-8-4-8 4z',
  sound:'M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14',
  gallery:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  tools:'M3 6h11m4 0h3M3 12h3m4 0h11M3 18h8m4 0h6M14 4v4M10 10v4M11 16v4',
  web:'M10 5H4v15h15v-6M10 14 21 3M14 3h7v7',info:'M12 10v7m0-11v.7M10 10h2m-2 7h4',
  image:'M3 4h18v16H3zM3 16l5-5 5 5 3-3 5 5M15 8h1',
  video:'M6 4v16l14-8z',audio:'M3 16v-4a9 9 0 0 1 18 0v4M3 13h4v7H5a2 2 0 0 1-2-2zM21 13h-4v7h2a2 2 0 0 0 2-2z',
  label:'M4 4h9l8 8-9 9-8-8zM9 9h.1',link:'M4 17l8-6 8 6M4 10l8-6 8 6'
};
function button(parent,label,icon,fn,style){
  const b=element('button',parent,undefined,style);
  b.type='button';b.title=label;b.setAttribute('aria-label',label);
  if(icon){
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    path.setAttribute('d',icons[icon]);svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.appendChild(path);b.appendChild(svg);
  }
  b.onclick=fn;
  return b;
}

export default class PanoramaNavigation {
  constructor(owner,unlock) {
    this.previews=new previews.TourPreviews();
    this.owner=owner;this.unlock=unlock;
    const root=this.root=element('section',document.body,undefined,'st-pano-ui');
    root.hidden=true;
    root.setAttribute('aria-label','Recorrido panorámico');
    const stage=this.stage=element('div',root,undefined,'st-pano-stage');
    const bar=element('nav',root,undefined,'st-pano');
    this.prev=button(bar,'Anterior','prev',()=>this.step(-1));
    this.title=button(bar,'Ver paradas','gallery',()=>this.toggle(this.drawer.hidden),'st-pano-current');
    const name=element('span',this.title);
    this.count=element('small',name);
    this.label=element('strong',name);this.label.setAttribute('aria-live','polite');
    const expand=element('i',this.title,undefined,'st-pano-expand');expand.setAttribute('aria-hidden','true');
    this.next=button(bar,'Siguiente','next',()=>this.step(1),'st-pano-next');
    this.leave=button(bar,'Salir del recorrido','exit',()=>owner.exit());
    const actions=element('div',root,undefined,'st-pano-actions');
    this.history=button(actions,'Volver a la vista anterior','back',()=>owner.back());
    this.history.hidden=true;
    this.compass=button(actions,'Vista inicial','origin',()=>owner.resetView());
    button(actions,'Acercar','plus',()=>owner.zoom(1.22));
    button(actions,'Alejar','minus',()=>owner.zoom(1/1.22));
    this.tools=button(actions,'Mostrar controles del escenario','tools',()=>{
      this.unlock();this.chrome=!this.chrome;this.syncChrome();
    });
    this.rotation=button(actions,'Activar autorrotación','rotate',()=>owner.toggleRotation(),'st-pano-rotate');
    this.sound=button(actions,'Sonido ambiental','sound',()=>owner.toggleSound());
    this.sound.dataset.industrialAudioToggle='';
    const film=this.film=element('div',root,undefined,'st-pano-film');film.hidden=true;
    this.filmResolution=element('span',film);
    this.playFilm=button(film,'Reproducir vídeo',null,()=>{
      const v=this.video;if(!v)return;
      if(v.paused)v.play().catch(()=>owner.notice('No se puede reproducir este vídeo.'));else v.pause();
    });
    this.muteFilm=button(film,'Sonido del vídeo',null,()=>{
      const v=this.video;if(!v)return;
      v.muted=!v.muted;
      if(!v.muted){this.unlock();v.play().catch(()=>{v.muted=true;owner.notice('Pulsa Reproducir para activar el audio del vídeo.');});}
    });
    this.guide=button(root,'Audioguía','audio',()=>owner.select(this.narrator),'st-pano-guide');
    element('span',this.guide,'Audioguía');
    button(root,'Explorar paradas','next',()=>this.toggle(true),'st-pano-open-tray');
    const drawer=this.drawer=element('aside',root,undefined,'st-pano-drawer');
    const tabs=element('div',drawer,undefined,'st-pano-tabs');
    this.zones=element('div',drawer,undefined,'st-pano-zones');
    this.zones.setAttribute('aria-label','Filtrar por zona');
    const rail=this.rail=element('div',drawer,undefined,'st-pano-rail');
    const scroll=delta=>this.list.scrollBy({left:delta*this.list.clientWidth*.83,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    this.before=button(rail,'Ver paradas anteriores','prev',()=>scroll(-1));
    this.list=element('div',rail,undefined,'st-pano-list');
    this.after=button(rail,'Ver más paradas','next',()=>scroll(1));
    this.list.onscroll=()=>this.track();
    this.resize=new ResizeObserver(()=>{
      const current=this.list.children[this.index];
      if(this.list.clientWidth&&current&&!current.hidden){
        const row=current.getBoundingClientRect(),list=this.list.getBoundingClientRect();
        this.list.scrollLeft+=row.left-list.left+(row.width-list.width)/2;
      }
      this.track();
    });
    this.resize.observe(this.list);
    for(const strip of [this.list,this.zones])strip.addEventListener('wheel',e=>{
      if(!e.deltaX&&strip.scrollWidth>strip.clientWidth&&!e.ctrlKey){
        e.preventDefault();strip.scrollLeft+=e.deltaY*(e.deltaMode===1?18:1);
      }
    },{passive:false});
    this.points=element('div',drawer,undefined,'st-pano-points');
    this.tabs=['Paradas','En esta vista'].map((text,i)=>{
      const tab=button(tabs,text,null,()=>this.tab(i));tab.textContent=text;return tab;
    });
    button(tabs,'Cerrar lista','exit',()=>this.toggle(false));
    this.cards=new PanoramaCards(owner.ctx,owner.notice);
    this.location=new PanoramaLocation(owner,root);
    this.edges=['prev','next'].map((icon,i)=>{
      const edge=button(root,'Girar la vista',icon,()=>owner.face(edge.spot),'st-pano-edge');
      edge.hidden=true;edge.dataset.side=i?'right':'left';return edge;
    });
    this.pointers=new Map();
    root.addEventListener('pointerdown',()=>owner.pauseRotation(),true);
    stage.addEventListener('pointermove',e=>{if(e.target.closest('.st-pano-pin'))owner.pauseRotation();});
    stage.onpointerdown=e=>{
      if(e.button!==0||owner.busy)return;
      if(!drawer.hidden){this.toggle(false);return;}
      const marker=e.target.closest('.st-pano-pin');
      if(this.pointers.size===0){this.origin={x:e.clientX,y:e.clientY};this.dragged=false;}
      else this.dragged=true;
      this.pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,marker});
      stage.setPointerCapture(e.pointerId);
    };
    stage.onpointermove=e=>{
      const current=this.pointers.get(e.pointerId);
      if(!current)return;
      const x=e.clientX,y=e.clientY;
      if(Math.hypot(x-this.origin.x,y-this.origin.y)>6)this.dragged=true;
      if(this.pointers.size===2){
        const other=Array.from(this.pointers.values()).find(p=>p!==current);
        const before=Math.hypot(current.x-other.x,current.y-other.y);
        if(before>6)owner.zoom(Math.hypot(x-other.x,y-other.y)/before);
      }else if(this.dragged)owner.pan(x-current.x,y-current.y,stage.clientHeight);
      current.x=x;current.y=y;
    };
    stage.onpointerup=e=>{
      const p=this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if(!this.dragged && p?.marker && Math.hypot(e.clientX-this.origin.x,e.clientY-this.origin.y)<9)p.marker.click();
    };
    stage.onlostpointercapture=stage.onpointercancel=e=>{this.dragged=true;this.pointers.delete(e.pointerId);};
    stage.addEventListener('wheel',e=>{e.preventDefault();owner.zoom(Math.exp(-Math.sign(e.deltaY)*.13));},{passive:false});
    for(const type of ['pointerdown','pointerup','mousedown','mouseup','click','wheel','touchstart']){
      root.addEventListener(type,e=>e.stopPropagation());
    }
    this.key=e=>{
      if(root.hidden||e.altKey||e.ctrlKey||e.metaKey||e.target.closest?.('input,textarea,select,[contenteditable=true],dialog'))return;
      if(e.key==='Escape'&&!drawer.hidden)this.toggle(false);
      else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){if(!e.repeat)this.step(e.key==='ArrowRight'?1:-1);}
      else if(e.key==='+'||e.key==='-')owner.zoom(e.key==='+'?1.2:1/1.2);
      else return;
      e.preventDefault();e.stopImmediatePropagation();
    };
    window.addEventListener('keydown',this.key,true);
  }
  edge(side,p){
    const button=this.edges[side];
    if(button.spot===p)return;
    button.spot=p;button.hidden=!p;
    if(p){
      button.title='Girar hacia '+p.title;
      button.setAttribute('aria-label',button.title);
    }
  }
  syncChrome(){
    document.body.classList.toggle('st-pano-focus',!this.root.hidden&&!this.chrome);
    this.root.classList.toggle('with-tools',!!this.chrome);
    this.tools.setAttribute('aria-pressed',String(!!this.chrome));
    this.tools.title=this.chrome?'Ocultar controles':'Mostrar controles del escenario';
  }
  set(stops,index,points) {
    this.cards.close();
    this.pointers.clear();this.stage.replaceChildren();
    this.index=index;this.stops=stops;this.location.set(stops,index);
    const stop=stops[index],style=tour.appearance(stop.appearance);
    this.previews.reset(this.previews.library!==this.owner.ctx.editor?.library);
    this.previews.library=this.owner.ctx.editor?.library;
    this.previews.style(this.root,style);
    this.syncRotation();
    this.count.textContent=(stop.zone||'360°')+'  ·  '+(index+1)+' / '+stops.length;
    this.label.textContent=stop.title;
    this.title.setAttribute('aria-label',stop.title+'. Ver paradas y puntos');
    this.history.hidden=!this.owner.history.length;
    this.narrator=points.find(p=>p.kind==='audio');
    this.guide.hidden=!this.narrator;
    for(const [b,delta] of [[this.prev,-1],[this.next,1]]){
      b.hidden=stops.length<2;
      b.title=(delta===1?'Siguiente':'Anterior')+' · '+stops[tour.link(index,delta,stops.length)].title;
      b.setAttribute('aria-label',b.title);
    }
    this.list.replaceChildren();this.zones.replaceChildren();
    const zoneOf=s=>s.zone||'Sin zona';
    const choices=[...new Set(stops.map(zoneOf))];
    this.filters=choices.length>1?[null,...choices].map(zone=>{
      const text=zone||'Todas';
      const filter=button(this.zones,text,null,()=>this.filter(zone));
      filter.textContent=text;filter.zone=zone;
      return filter;
    }):[];
    stops.forEach((s,i)=>{
      const row=button(this.list,s.title,null,()=>{this.toggle(false);if(i!==index)this.owner.move(i);});
      row.zone=zoneOf(s);
      row.setAttribute('aria-current',i===index?'step':'false');
      const pic=element('div',row,undefined,'st-pano-slide');
      element('span',row,s.title);
      this.previews.bind(pic,s);
    });
    this.filter(null);
    this.points.replaceChildren();
    this.pins=points.map(p=>{
      const action=()=>{this.toggle(false);this.owner.select(p);};
      const dest=p.preview||stops[p.target],access=previews.access(p,dest,style,stop);
      const icon=access==='portal'?'portal':p.kind;
      const pin=button(this.stage,p.title,icon,action,'st-pano-pin');
      pin.dataset.access=access;
      if(access!=='content')pin.setAttribute('aria-label',(access==='portal'?'Portal a ':'Avanzar a ')+p.title);
      pin.dataset.kind=p.kind;
      pin.removeAttribute('title');
      const image=previews.subject(p,dest,style,stop);
      if(access==='portal')this.previews.bind(pin,image,p.arrival);
      if(p.kind==='link'){
        pin.style.setProperty('--turn',(p.turn||0)+'deg');
        pin.style.setProperty('--tilt',Math.min(52,Math.max(18,48+p.pitch*.63))+'deg');
      }
      element('span',pin,p.title);
      const row=button(this.points,p.title,icon,action);
      this.previews.bind(row,image,p.arrival);
      const caption=element('span',row,p.title);
      element('small',caption,access==='portal'?'Portal':access==='step'?'Paso interior':tour.types[p.kind]);
      return pin;
    });
    this.tabs[1].disabled=!points.length;
    this.tab(0);this.toggle(false);
  }
  track(){
    const {scrollLeft,scrollWidth,clientWidth}=this.list;
    this.before.disabled=scrollLeft<=1;
    this.after.disabled=scrollWidth-clientWidth-scrollLeft<2;
  }
  filter(zone){
    for(const button of this.filters)button.setAttribute('aria-pressed',String(zone===button.zone));
    for(const row of this.list.children)row.hidden=zone!==null&&row.zone!==zone;
    this.list.scrollLeft=0;
    this.track();
  }
  tab(i){
    this.zones.hidden=i!==0||!this.filters.length;
    this.rail.hidden=i!==0;this.points.hidden=i===0;
    if(!i&&!this.drawer.hidden)this.track();
    this.tabs.forEach((b,n)=>b.setAttribute('aria-selected',String(n===i)));
  }
  toggle(open){
    if(open)this.unlock();
    this.location.mini.hidden=open;
    if(!open)this.location.invalidate();
    this.drawer.hidden=!open;this.title.setAttribute('aria-expanded',String(open));
    if(open){
      this.tab(0);this.filter(null);this.zones.scrollLeft=0;
      this.list.children[this.index]?.scrollIntoView?.({block:'nearest',inline:'center'});
      this.track();
    }
  }
  syncRotation(){
    const enabled=!!this.owner.rotationSpeed;
    this.rotation.setAttribute('aria-pressed',String(enabled));
    this.rotation.title=enabled?'Detener autorrotación':'Activar autorrotación';
    this.rotation.setAttribute('aria-label',this.rotation.title);
  }
  setVideo(video){
    this.video=video;this.film.hidden=!video;
    this.filmResolution.textContent=video?movies.resolution(video):'';
    if(video)this.updateVideo();
  }
  updateVideo(){
    const v=this.video;
    if(!v)return;
    const play=v.paused?'Reproducir':'Pausa',mute=v.muted?'Activar audio':'Silenciar';
    if(this.playFilm.textContent!==play){this.playFilm.textContent=play;this.playFilm.setAttribute('aria-label',play+' vídeo 360°');}
    if(this.muteFilm.textContent!==mute){this.muteFilm.textContent=mute;this.muteFilm.setAttribute('aria-label',mute+' del vídeo');}
  }
  step(delta){
    if(!this.root.hidden&&!this.next.disabled)this.owner.move(tour.link(this.index,delta,this.stops.length));
  }
  show(visible,busy){
    if(this.root.hidden===visible){
      this.root.hidden=!visible;this.syncChrome();
      if(!visible){this.pointers.clear();this.toggle(false);if(!this.owner.ctx.vrMode)this.cards.close();}
    }
    if(visible){
      this.updateVideo();
      const state=!this.owner.mixer?.hasAmbience?'none':this.owner.soundOn?'on':'off';
      if(this.sound.dataset.state!==state){
        this.sound.dataset.state=state;this.sound.hidden=state==='none';
        this.sound.title=state==='on'?'Silenciar ambiente':'Activar ambiente';
        this.sound.setAttribute('aria-label',this.sound.title);
        this.sound.setAttribute('aria-pressed',String(state==='on'));
      }
    }
    this.location.tick(visible);
    if(this.next.disabled===busy)return;
    this.root.setAttribute('aria-busy',String(busy));
    this.next.disabled=this.prev.disabled=this.title.disabled=busy;
    if(busy)this.toggle(false);
  }
  dispose(){
    window.removeEventListener('keydown',this.key,true);
    this.resize.disconnect();this.previews.reset(true);
    this.location.dispose();this.cards.dispose();this.root.remove();
    document.body.classList.remove('st-pano-focus');
  }
}
