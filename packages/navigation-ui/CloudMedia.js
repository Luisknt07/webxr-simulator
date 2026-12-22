import {CloudExhibits} from '../render-three/src/CloudExhibits.js';
import * as THREE from 'three';
import {loadPanorama,panoramaSphere} from '../render-three/src/PanoramaTexture.js';
import samples from '../project-model/shared/tour-samples.cjs';
import panoramaTour from '../project-model/shared/panorama-tour.cjs';
import media from '../project-model/shared/tour-media.cjs';
import PanoramaCards from './PanoramaCards.js';
import dom from './TourMapDialog.cjs';
import {createExperienceIcon} from './ExperienceHeader.js';

const {node,action}=dom;
const formats={image:'.jpg,.jpeg,.png,.webp',audio:'.ogg,.mp3,.wav,.m4a,.aac,.flac',video:'.mp4,.webm'};
const choices=(parent,name,label,items,value,change)=>{
  const el=node(node(parent,'label',label),'select');el.name='cloud-'+name;
  for(const [key,title] of items)node(el,'option',title).value=key;
  el.value=value;el.onchange=()=>change(el.value);
  return el;
};

export class CloudMedia {
  constructor({header,asset,library,mixer,room,notice,stop,importFile,edit}){
    Object.assign(this,{asset,library,mixer,room,notice,stop,importFile,edit});
    this.ctx={tourAssets:samples.media,editor:{library},sceneAudio:mixer,vrMode:false};
    this.cards=new PanoramaCards(this.ctx,notice);
    this.active=true;this.ui={cards:this.cards};
    if(mixer&&!edit)mixer.cloudTour=this;
    const menu=this.menu=node(header,'div',undefined,'scan-contents');
    const now=this.now=node(header.parentElement,'div',undefined,'scan-now');now.hidden=true;
    now.setAttribute('role','group');
    this.pause=action(now,'Ⅱ',()=>this.play(),'scan-inline-play');
    action(now,'Detalles',()=>this.show(this.index),'scan-inline-details');
    const dismiss=action(now,'×',()=>this.close(),'scan-inline-close');
    dismiss.setAttribute('aria-label','Cerrar contenido 3D');
    this.open=action(menu,'Multimedia',()=>{
      if(this.items.length===1)this.show(0);else this.list.hidden=!this.list.hidden;
      this.open.setAttribute('aria-expanded',String(!this.list.hidden));
    },'scan-info');
    this.sound=action(menu,'Ambiente',()=>this.toggle(),'scan-audio');
    this.list=node(menu,'div',undefined,'scan-content-list');this.list.hidden=true;
    this.open.hidden=this.sound.hidden=true;
    this.open.setAttribute('aria-expanded','false');
  }
  attach(engine){
    this.engine=engine;
    this.exhibits=engine.exhibits=new CloudExhibits(engine,this);
  }
  activate(index){
    if(this.placing||index==null||this.cards.point)return;
    this.show(index,false,true);
  }
  get player(){
    const {players,point}=this.cards;
    return players?.find(p=>p.tagName.toLowerCase()===point?.kind)||players?.[0];
  }
  play(){
    const player=this.player;
    if(!player)return;
    if(player.paused)player.play().catch(()=>this.notice('No se pudo reproducir este archivo.'));
    else player.pause();
  }
  cancelPlacement(){
    if(!this.placing)return false;
    this.placing=null;this.engine.stage.classList.remove('placing');
    this.engine.dirty=true;
    this.pinLabel?.();this.notice('Colocación cancelada.');
    return true;
  }
  place(x,y){
    if(!this.placing)return;
    const hit=this.engine.surfaceAt(x,y);
    if(!hit||hit.distanceTo(this.engine.camera.position)*this.engine.contacts.scale<.3){
      this.notice('Apunta a una superficie visible a más de 30 cm. Toca de nuevo o cancela.',true);
      return;
    }
    this.placing.pin=hit.toArray();this.placing=null;
    this.engine.stage.classList.remove('placing');
    this.pinLabel();this.exhibits.updateCards();
    this.notice('Punto anclado · Guarda el recorrido para conservarlo.');
  }
  pinEditor(form,card){
    const row=node(form,'div',undefined,'scan-row');
    const place=action(row,'Anclar en 3D',()=>{
      if(this.cancelPlacement())return;
      if(!this.engine?.drawn||this.engine.exporting)return this.notice('Espera a que termine de abrirse la captura.');
      this.stop();this.close();this.engine.interrupt();
      this.placing=card;this.engine.stage.classList.add('placing');
      this.pinLabel();
      this.notice('Toca el lugar de la ficha en el modelo. Arrastra para mirar.',true);
    },'scan-pin-place');
    const reset=action(row,'Automático',()=>{
      this.cancelPlacement();delete card.pin;this.pinLabel();this.exhibits.updateCards();
      this.notice('El punto vuelve a la posición automática de esta vista.');
    },'scan-pin-reset');
    const info=node(form,'small');
    this.pinLabel=()=>{
      place.textContent=this.placing?'Cancelar':card.pin?'Mover punto 3D':'Anclar en 3D';
      reset.hidden=!card.pin||!!this.placing;
      info.textContent=card.pin?'Punto fijo en la superficie de esta vista.':'Ubicación automática según la cámara. Elige una superficie para fijar la ficha allí.';
    };
    this.pinLabel();
  }
  get items(){return this.view?.cards||[];}
  toggle(){
    const m=this.mixer;
    if(!m?.hasAmbience)return;
    if(!m.volume)m.setVolume(.5);
    if(m.muted||!m.activated||m.context?.state!=='running'){
      m.activate();if(!m.ambienceMuted)return;
    }
    m.toggleAmbience();
  }
  change(view){
    if(view!==this.view){
      this.close();this.list.hidden=true;this.view=view;
      this.background=this.edit?null:media.audioTrack(view?.ambience);
      if(this.preview)this.mixer?.stopPreview();
    }
    this.exhibits?.updateCards();
    const items=this.items;
    this.open.hidden=!items.length;
    this.open.textContent=items.length===1?items[0].title:'Multimedia · '+items.length;
    this.list.replaceChildren();
    this.open.setAttribute('aria-expanded',String(!this.list.hidden));
    items.forEach((card,i)=>{
      const button=action(this.list,'',()=>this.show(i));
      button.dataset.kind=card.panorama?'panorama':card.kind;
      node(button,'small',card.panorama?'Panorama 360°':media.types[card.kind]);
      node(button,'span',card.title);
    });
    if(!items.length)this.list.hidden=true;
  }
  tick(){
    this.cards.syncSound(this.mixer);
    if(this.inline){
      const player=this.player;
      if(player&&player.paused!==this.paused){
        this.paused=player.paused;
        this.pause.textContent=this.paused?'▶':'Ⅱ';
        this.pause.setAttribute('aria-label',this.paused?'Reproducir':'Pausar');
      }
    }
    const m=this.mixer;
    this.sound.hidden=this.edit||!m?.hasAmbience;
    this.menu.hidden=this.sound.hidden&&this.open.hidden;
    if(!this.sound.hidden){
      const playing=!m.ambienceMuted&&!m.muted&&m.activated&&m.volume>0;
      if(this.playing!==playing){
        this.playing=playing;
        const label=playing?'Silenciar ambiente':'Activar ambiente';
        this.sound.title=label;this.sound.setAttribute('aria-label',label);
        this.sound.replaceChildren(createExperienceIcon(document,playing?'sound':'muted'));
        node(this.sound,'span',label);
        this.sound.setAttribute('aria-pressed',String(playing));
      }
    }
  }
  show(index,xr=false,inline=false){
    const card=this.items[index];if(!card)return;
    this.stop();this.close();this.engine?.interrupt();this.list.hidden=true;this.index=index;this.pages=0;this.display=null;
    this.open.setAttribute('aria-expanded','false');
    this.ctx.vrMode=xr||inline;this.cards.open(card);
    if(inline&&this.cards.point){
      this.inline=true;this.paused=null;
      this.now.hidden=false;this.now.setAttribute('aria-label',card.title);
      this.pause.hidden=!this.cards.players.length;
      this.engine.stage.dataset.playing=card.panorama?'panorama':card.kind;
      this.exhibits.open();
    }
  }
  close(){
    this.cancelPlacement();
    if(this.inline){
      this.now.hidden=true;this.inline=false;
      delete this.engine.stage.dataset.playing;
      this.exhibits.close();
    }
    this.cards.close();this.ctx.vrMode=false;
    if(this.board)this.board.visible=false;
    this.pendingSphere?.abort();this.pendingSphere=null;
    if(this.sphere){
      this.sphere.parent?.remove(this.sphere);this.sphere.material.map.dispose();
      this.sphere.material.dispose();this.sphere.geometry.dispose();this.sphere=null;
    }
  }
  dispose(){
    this.close();this.cards.dispose();this.active=false;
    if(this.mixer?.cloudTour===this)this.mixer.cloudTour=null;
    if(this.preview)this.mixer?.stopPreview();
    this.releaseBoard();this.exhibits?.dispose();
  }
  editView(parent,view){
    const section=node(parent,'details');section.className='scan-resources';
    const summary=node(section,'summary'),form=node(section,'div',undefined,'scan-fields');
    const update=()=>{
      if(this.inline)this.close();
      this.change(view);
      summary.textContent='Contenido y ambiente · '+this.items.length+' fichas';
    };
    const res=(key,label,obj,field=key,onSet=()=>{})=>{
      const examples=field==='asset'?[]:Array.from(samples.media.values()).filter(e=>e.tour===this.asset||e.id===obj[field]);
      const entries=[...examples,...(this.library?.imports||[])].filter(e=>media.media[key](e.name||e.path));
      const row=node(form,'div',undefined,'scan-resource');
      const set=id=>{if(id)obj[field]=id;else delete obj[field];onSet();update();};
      const control=choices(row,field,label,[['','Sin archivo'],...entries.map(e=>[e.id,e.name||e.path])],obj[field]||'',set);
      if(!this.importFile)return;
      const file=node(row,'input');file.type='file';file.hidden=true;file.accept=formats[key];file.name='cloud-upload-'+field;
      const add=action(row,'Subir',()=>file.click());
      file.onchange=async()=>{
        const asset=file.files[0];file.value='';if(!asset||this.loading)return;
        if(!media.media[key](asset.name))return this.notice('Usa uno de estos formatos · '+formats[key]);
        add.disabled=this.loading=true;add.textContent='…';
        try{
          if(field==='asset'&&this.mixer){
            if(asset.size>24*1048576)throw Error('El ambiente admite hasta 24 MiB.');
            await this.mixer.decodeClip(await asset.arrayBuffer());
          }
          if(!this.active||!row.isConnected)return;
          const entry=await this.importFile(asset);
          if(!row.isConnected||!this.active)return;
          node(control,'option',entry.name).value=entry.id;control.value=entry.id;set(entry.id);
        }catch(e){this.notice(e.message);}
        finally{this.loading=add.disabled=false;add.textContent='Subir';}
      };
    };
    const paint=index=>{
      this.cancelPlacement();form.replaceChildren();update();
      const add=action(form,'Añadir ficha',()=>{
        view.cards||=[];
        view.cards.push({kind:'info',title:view.name});
        paint(view.cards.length-1);
      },'scan-card-add');add.disabled=this.items.length>=12;
      const card=this.items[index];
      if(card){
        const list=choices(form,'card','Ficha',this.items.map((c,i)=>[i,c.title]),index,v=>paint(+v));
        const text=(name,label,max,tag='input')=>{
          const el=node(node(form,'label',label),tag);el.name='cloud-card-'+name;el.maxLength=max;el.value=card[name]||'';
          el.oninput=()=>{
            if(el.value||name==='title')card[name]=el.value;else delete card[name];
            if(name==='title')list.selectedOptions[0].textContent=el.value;
            update();
          };
        };
        text('title','Título',60);this.pinEditor(form,card);
        text('body','Información o guion para lectura en voz alta',1400,'textarea');
        const kind=()=>{card.kind=card.video?'video':card.audio?'audio':card.image?'image':'info';};
        let projection;
        res('image','Imagen',card,'image',()=>{
          kind();
          if(samples.tours.some(t=>t.sphere===card.image))card.panorama=true;
          else delete card.panorama;
          projection.checked=!!card.panorama;projection.disabled=!card.image;
        });
        const imageMode=node(form,'label',undefined,'scan-check');
        projection=node(imageMode,'input');projection.type='checkbox';projection.name='cloud-panorama';
        projection.checked=!!card.panorama;projection.disabled=!card.image;
        projection.onchange=async()=>{
          if(!projection.checked){delete card.panorama;update();return;}
          if(this.loading){projection.checked=false;this.notice('Espera a que termine la carga.');return;}
          const id=card.image;
          projection.disabled=this.loading=true;
          try{
            const image=new Image();
            image.src=this.cards.file(id,'image');
            await image.decode();
            panoramaTour.checkSize(image.naturalWidth,image.naturalHeight);
            if(this.active&&projection.isConnected&&id===card.image){card.panorama=true;update();}
          }catch(e){
            if(this.active&&projection.isConnected&&id===card.image){
              projection.checked=false;
              this.notice(e.name==='EncodingError'?'No se pudo leer esta imagen.':e.message);
            }
          }finally{this.loading=false;projection.disabled=!card.image;}
        };
        node(imageMode,'span','Imagen panorámica 360° · 2∶1');
        res('video','Vídeo',card,'video',kind);
        res('audio','Audioguía',card,'audio',kind);
        text('url','Enlace HTTPS opcional',2048);
        const actions=node(form,'div',undefined,'scan-row');
        action(actions,'Vista previa',()=>{try{media.content({cards:[card]});this.show(index);}catch(e){this.notice(e.message);}});
        action(actions,'Eliminar ficha',()=>{view.cards.splice(index,1);if(!view.cards.length)delete view.cards;paint(0);});
      }
      const mix=view.ambience;
      choices(form,'ambience','Sonido ambiental',Object.entries(media.backgrounds),mix?.source||'inherit',source=>{
        if(this.preview)this.mixer?.stopPreview();
        if(source==='inherit')delete view.ambience;
        else view.ambience={source,volume:.24,loop:true,rate:1};
        paint(index);
      });
      if(!mix||['inherit','off'].includes(mix.source))return;
      if(mix.source==='file')res('audio','Archivo de ambiente',mix,'asset');
      for(const [key,title,min,max] of [['volume','Volumen',0,1],['rate','Velocidad',.5,2]]){
        const row=node(form,'label'),txt=node(row,'span'),el=node(row,'input');
        Object.assign(el,{name:'cloud-'+key,type:'range',min,max,step:.05,value:mix[key]});
        el.oninput=()=>{mix[key]=+el.value;txt.textContent=title+' · '+Math.round(100*mix[key])+' %';};el.oninput();
      }
      const row=node(form,'label',undefined,'scan-check'),loop=node(row,'input');
      loop.type='checkbox';loop.checked=mix.loop;loop.onchange=()=>{mix.loop=loop.checked;};node(row,'span','Repetir ambiente');
      if(this.mixer){
        const listen=action(form,'Escuchar ambiente',async()=>{
          if(this.preview){this.mixer.stopPreview();return;}
          try{
            this.preview=true;listen.textContent='Detener ambiente';
            await this.mixer.previewTrack(media.audioTrack(mix),this.room,()=>{this.preview=false;listen.textContent='Escuchar ambiente';});
          }catch(e){this.preview=false;listen.textContent='Escuchar ambiente';this.notice(e.message);}
        });
      }
    };
    paint(0);
  }
  // XR cards remain in the scene. Use the same local players, text and
  // narration as the desktop card, and throttle canvas uploads on video.
  xrActions(){
    const point=this.cards.point,out=[];
    if(!point){
      if(this.items.length)out.push(['Fichas',()=>this.show(0,true)]);
      if(this.mixer?.hasAmbience)out.push([this.mixer.ambienceMuted?'Ambiente':'Silenciar',()=>this.toggle()]);
      return out;
    }
    if(this.items.length>1)out.push(['Otra ficha',()=>this.show((this.index+1)%this.items.length,true)]);
    for(const el of this.cards.players){
      out.push([(el.paused?'▶ ':'Ⅱ ')+(el.tagName==='AUDIO'?'Guía':'Vídeo'),()=>{
        if(el.paused)el.play().catch(()=>{});else el.pause();
      }]);
    }
    if(point.body&&!this.cards.players.length)out.push([this.cards.voice?'Detener':'Escuchar',()=>this.cards.speak(point.body)]);
    if(this.pages>1)out.push(['Más texto',()=>{this.page=(this.page+1)%this.pages;this.stamp=0;}]);
    out.push(['Cerrar ficha',()=>this.close()]);
    return out;
  }
  async openSphere(parent,eye,yaw,engine){
    this.pendingSphere?.abort();
    const token=this.pendingSphere=new AbortController();
    try{
      const texture=await loadPanorama(this.cards.file(this.cards.point.image,'image'),engine.renderer,4096,token.signal);
      if(token!==this.pendingSphere){texture.dispose();return;}
      // The scan shaders and renderer write photographic RGB directly.
      texture.encoding=THREE.LinearEncoding;
      const sphere=this.sphere=panoramaSphere();
      if(!engine.xr)sphere.scale.setScalar(.2);
      sphere.rotation.y=yaw-Math.PI/2;sphere.position.copy(eye);
      Object.assign(sphere.material,{map:texture,transparent:true,depthTest:false,depthWrite:false});
      sphere.renderOrder=999;parent.add(sphere);engine.dirty=true;
    }catch{
      if(token===this.pendingSphere){this.close();this.notice('No se pudo abrir el panorama 360°.');}
    }
  }
  drawXR(panel,now,xr){
    const point=this.cards.point;
    if(!point)return;
    if(point.panorama){
      if(this.sphere)this.sphere.position.copy(xr.head);
      else if(!this.pendingSphere)this.openSphere(panel.parent,xr.head,xr.panelYaw,xr.engine);
      if(!point.body&&!point.video)return;
    }
    if(!this.board){
      const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=560;
      this.pen=canvas.getContext('2d');
      const map=new THREE.CanvasTexture(canvas);map.minFilter=THREE.LinearFilter;map.generateMipmaps=false;
      this.board=new THREE.Mesh(new THREE.PlaneBufferGeometry(1.12,.612),
        new THREE.MeshBasicMaterial({map,transparent:true,depthTest:false,depthWrite:false}));
      this.board.position.set(0,.43,0);this.board.renderOrder=1000;panel.add(this.board);
    }
    this.board.visible=true;
    const p=this.cards.point,g=this.pen;
    if(this.display!==p){this.page=0;this.stamp=0;this.display=p;}
    if(this.stamp&&now-this.stamp<60)return;
    this.stamp=now;g.fillStyle='#0c2432';g.fillRect(0,0,1024,560);
    g.font='bold 38px sans-serif';g.fillStyle='#b5f3e0';g.fillText(p.title,32,58,950);
    const frame=this.cards.dialog.querySelector('video')||this.cards.dialog.querySelector('img');
    const w=frame?.videoWidth||frame?.naturalWidth,h=frame?.videoHeight||frame?.naturalHeight;
    if(w&&h){
      const k=Math.min((p.body?492:940)/w,430/h);
      g.drawImage(frame,32,90,w*k,h*k);
    }
    const x=w&&p.body?554:32,lines=[];g.font='29px sans-serif';g.fillStyle='white';
    let line='';
    for(const word of (p.body||'').split(/\s+/)){
      if(g.measureText(line+word).width>990-x&&line){lines.push(line);line='';}
      line+=word+' ';
    }
    lines.push(line);
    this.pages=Math.ceil(lines.length/11);
    lines.slice(this.page*11,(this.page+1)*11).forEach((s,i)=>g.fillText(s,x,119+i*38,990-x));
    if(this.pages>1)g.fillText((this.page+1)+' / '+this.pages,x,539);
    this.board.material.map.needsUpdate=true;
  }
  releaseBoard(){
    const b=this.board;if(!b)return;
    b.parent?.remove(b);b.material.map.dispose();b.material.dispose();b.geometry.dispose();
    this.board=this.pen=null;
  }
}
