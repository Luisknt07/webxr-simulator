import * as THREE from 'three';
import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';

const W=1024,H=800,bar=148,rad=Math.PI/180;
const stateName='panorama-controls';
const labels={always:'Siempre',focus:'Al señalar',hidden:'Solo iconos'};
const clock=seconds=>Number.isFinite(seconds)?Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0'):'–:––';

// One physical panel shared by both tours. Button bounds are in texture pixels
// for the controller ray, fingertip contact and optional head-directed dwell.
export default class PanoramaXR {
  constructor(nav){
    this.nav=nav;this.ctx=nav.ctx;
    this.regions=[];this.anchor=new THREE.Vector3();
    this.hovers=new Map();this.presses=new Set();
    this.ray=new THREE.Raycaster();
    this.page='bar';this.lastPress=-Infinity;this.nextFrame=0;
  }
  get expanded(){return this.page!=='bar';}
  get cards(){return this.nav.ui.cards;}
  ensure(){
    if(this.mesh)return;
    const canvas=document.createElement('canvas');
    canvas.width=W;canvas.height=H;
    this.pen=canvas.getContext('2d');
    const map=new THREE.CanvasTexture(canvas);
    map.encoding=THREE.sRGBEncoding;map.generateMipmaps=false;map.minFilter=THREE.LinearFilter;
    const mesh=this.mesh=new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),
      new THREE.MeshBasicMaterial({map,depthTest:false,depthWrite:false,transparent:true,toneMapped:false}));
    mesh.name='Visita 360° · controles';mesh.visible=false;mesh.renderOrder=10005;
    Object.assign(mesh.userData,{editorRuntimeHelper:true,editorNonCollidable:true});
    this.nav.group.add(mesh);
    const ring=this.ring=new THREE.Mesh(new THREE.RingBufferGeometry(.0035,.0055,48),
      new THREE.MeshBasicMaterial({color:0x95ffde,depthWrite:false,depthTest:false,transparent:true,toneMapped:false}));
    ring.visible=false;ring.renderOrder=10006;ring.raycast=()=>{};ring.userData.editorRuntimeHelper=true;
    this.nav.group.add(ring);
    this.state=this.ctx.raycontrol.addState(stateName,{
      panoramaTour:true,xrMenu:true,vrOnly:true,controller:'both',handTouchable:true,raycaster:true,
      consumeSelect:true,captureSelect:true,colliderMesh:mesh,
      isSelectable:hit=>this.nav.ready&&mesh.visible&&this.nav.group.visible&&!!this.region(hit),
      onHover:(hit,down,c)=>this.hover(c,this.region(hit)?.key),
      onHoverLeave:(hit,down,c)=>this.hover(c),
      onSelectStart:(hit,c)=>{
        if(this.presses.has(c))return;
        this.presses.add(c);this.activate(this.region(hit));
      },
      onSelectEnd:(_,c)=>this.presses.delete(c),
      onSelectCancel:(_,c)=>this.presses.delete(c)
    });
  }
  region(hit){
    if(!hit?.uv)return;
    const u=hit.uv.x*W,v=(1-hit.uv.y)*(this.expanded?H:bar);
    return this.regions.find(r=>u>=r.x&&u<=r.x+r.w&&v>=r.y&&v<=r.y+r.h);
  }
  hover(c,key){
    if(this.hovers.get(c)===key)return;
    if(key)this.hovers.set(c,key);else this.hovers.delete(c);
    this.dirty=true;
  }
  activate(region){
    const now=performance.now();
    if(!region||!this.nav.ready||now-this.lastPress<220)return;
    this.lastPress=now;this.cancelGaze();this.dirty=true;
    this.error='';
    try{
      const result=region.fn();
      if(result?.catch)result.catch(()=>{this.error='No se pudo reproducir. Prueba otra vez.';this.dirty=true;});
    }catch(e){this.error=e.message;}
  }
  reset(){
    this.page='bar';this.placed=false;this.error='';this.media=null;this.linesCache=null;
    this.regions.length=0;this.hovers.clear();this.presses.clear();
    this.cancelGaze();
    if(this.mesh){
      this.mesh.visible=false;
      this.ctx.raycontrol.deactivateState(stateName);
    }
  }
  dispose(){
    this.reset();
    if(this.state)delete this.ctx.raycontrol.states[stateName];
    // The tour disposes all meshes attached to its group.
  }
  open(page){
    if(page!=='card')this.cards.close();
    if(!this.expanded||page==='bar'||page==='card')this.placed=false;
    this.page=page;this.index=0;this.full=false;this.error='';
    this.regions.length=0;this.hovers.clear();this.cancelGaze();
    this.linesCache=null;
    this.media=this.cards.players?.find(p=>!p.paused)||this.cards.players?.[0];
    this.dirty=true;
  }
  place(yaw,pitch){
    const {distance}=this.nav.settings;
    this.yaw=yaw;
    const angle=yaw*rad,tilt=(this.expanded?THREE.Math.clamp(pitch,-14,10):-33)*rad;
    const mesh=this.mesh,h=this.expanded?H:bar;
    const width=distance*(this.expanded?1.16:1.06);
    mesh.scale.set(width,width*h/W,1);
    mesh.material.map.repeat.y=h/H;mesh.material.map.offset.y=1-h/H;
    mesh.rotation.set(tilt,-angle,0,'YXZ');
    this.anchor.set(0,0,-distance).applyQuaternion(mesh.quaternion).add(this.nav.group.position);
    this.placed=true;this.dirty=true;
  }
  box(x,y,w,h,color,r=19){
    const p=this.pen;
    p.fillStyle=color;p.beginPath();
    if(p.roundRect)p.roundRect(x,y,w,h,r);else p.rect(x,y,w,h);
    p.fill();
  }
  text(label,x,y,w,size=34,color='#f5fffb',align='left',weight=600){
    const p=this.pen;
    p.font=weight+' '+size+'px system-ui,sans-serif';p.textBaseline='middle';
    p.fillStyle=color;p.textAlign=align;p.fillText(label,x,y,w);
  }
  button(key,label,x,y,w,h,fn,active=false,dwell=true){
    if(fn)this.regions.push({key,x,y,w,h,fn,dwell});
    const selected=fn&&(this.aim===key||[...this.hovers.values()].includes(key));
    this.box(x,y,w,h,selected?'#abf7de':active?'#20675e':fn?'#214354':'#142e38');
    this.text(label,x+w/2,y+h/2,w-28,h>100?39:32,selected?'#08262c':active?'#acffec':fn?'#f5fffb':'#89a7b3','center');
  }
  paint(){
    const {nav,pen,page}=this,stop=nav.stops[nav.index],count=(nav.index+1)+' / '+nav.stops.length;
    this.dirty=false;this.regions.length=0;pen.clearRect(0,0,W,H);
    this.box(0,0,W,this.expanded?H:bar,'#071e2af7',34);
    if(!this.expanded){
      const go=d=>nav.move(tour.link(nav.index,d,nav.stops.length));
      this.button('prev','❮',17,18,118,112,()=>go(-1));
      this.button('menu',count+'   '+stop.title+'   ☰',145,18,308,112,()=>this.open('stops'),true);
      this.button('next','❯',463,18,108,112,()=>go(1));
      this.mapImage(582,20,166,108,true);
      this.button('audio','Audio',759,18,134,112,()=>this.open('audio'));
      this.button('exit','×',903,18,104,112,()=>nav.exit(),false,false);
    }else if(page==='card'&&this.cards.point)this.card();
    else{
      this.text(count+'   '+stop.title,34,57,716,42,'#a4efdc');
      this.button('close','Cerrar  ×',801,19,197,80,()=>this.open('bar'));
      ['Paradas','Puntos','Mapa','Audio','RV'].forEach((name,i)=>{
        const id=['stops','points','map','audio','vr'][i];
        this.button(id,name,26+i*197,118,184,80,()=>this.open(id),page===id);
      });
      if(page==='map')this.location();
      else if(page==='audio')this.audio();
      else if(page==='vr')this.options();
      else this.list();
      this.button('back','Regresar',26,684,257,89,nav.history.length?()=>nav.back():null);
      this.button('home','Vista inicial',295,684,335,89,()=>{nav.resetView();this.open('bar');});
      this.button('leave','Salir de la visita',642,684,356,89,()=>nav.exit(),false,false);
    }
    if(this.error){
      this.box(22,576,980,78,'#562d29');this.text(this.error,42,615,935);
    }
    this.mesh.material.map.needsUpdate=true;
  }
  mapImage(x,y,w,h,mini){
    const loc=this.nav.ui.location;
    this.mapCanvas??=document.createElement('canvas');
    loc.map.paint(this.mapCanvas,{width:w,height:h,small:mini,peers:loc.peers,yaw:this.nav.view().yaw});
    this.pen.drawImage(this.mapCanvas,x,y,w,h);
    if(mini){
      this.regions.push({key:'map',x,y,w,h,fn:()=>this.open('map'),dwell:true});
    }else{
      for(const pin of loc.map.pins.slice().reverse()){
        const px=x+pin.x-24,py=y+pin.y-24;
        this.regions.push({key:'pin'+pin.index,x:px,y:py,w:48,h:48,fn:()=>{if(!loc.map.expand(pin.index))loc.go(pin.index);},dwell:true});
      }
    }
  }
  location(){
    const loc=this.nav.ui.location,{map,session}=loc;
    this.mapImage(26,218,567,375,false);
    const active=map.geographic;
    this.button('minus','−',611,218,96,79,active?()=>map.magnify(-1):null);
    this.button('plus','+',718,218,96,79,active?()=>map.magnify(1):null);
    this.button('all','Ruta',825,218,173,79,()=>map.fit());
    this.button('stop','Parada',611,309,183,79,()=>map.home());
    this.button('local',loc.tracking?'Parar GPS':'Mi GPS',805,309,193,79,()=>loc.toggleGPS(),loc.tracking,false);
    this.button('streets',map.unavailable?'Sin conexión':'Calles · OpenStreetMap',611,400,387,79,
      active?()=>map.streetsLayer():null,map.streets,false);
    if(session){
      this.button('group',loc.groupText+' · '+(loc.peers.length+1),611,491,387,79,session.host||session.guide?()=>session.toggle():null,session.leading||session.following);
      const leader=session.guide,point=leader?.index===this.nav.index&&this.nav.points[leader.point];
      if(point)this.button('shared','Ficha · '+point.title,611,582,387,79,()=>this.nav.select(point));
      else if(leader)this.text('Guía · '+this.nav.stops[leader.index].title,626,625,346,28);
    }else this.text('El GPS es privado',620,532,365,30,'#9df7d6');
    this.text(loc.gpsText||loc.caption,28,636,560,27,'#ccfaf0');
  }
  list(){
    const {nav}=this,isStops=this.page==='stops';
    const rows=isStops?nav.stops:nav.points;
    if(!rows.length)this.text('Sin puntos en esta vista',44,345,865);
    rows.slice(this.index,this.index+4).forEach((p,j)=>{
      const i=this.index+j;
      const label=(isStops?String(i+1).padStart(2,'0'):tour.types[p.kind])+'   ·   '+p.title;
      this.button('item'+i,label,26,218+j*88,972,78,()=>{
        this.open('bar');
        if(isStops){if(i!==nav.index)nav.move(i);}
        else nav.select(p);
      },isStops&&nav.index===i);
    });
    this.pages(rows.length,4,576);
  }
  pages(total,step,y){
    if(total<=step)return;
    this.button('earlier','‹ Anterior',26,y,330,77,this.index?()=>{this.index-=step;}:null);
    this.text((1+this.index/step)+' / '+Math.ceil(total/step),W/2,y+38,265,33,'#aeebdc','center');
    this.button('later','Siguiente ›',668,y,330,77,this.index+step<total?()=>{this.index+=step;}:null);
  }
  audio(){
    const {nav}=this,m=nav.mixer,has=m?.hasAmbience;
    const change=delta=>{nav.ambientMix=THREE.Math.clamp(Math.round((nav.ambientMix+delta)*10)/10,0,1);};
    this.text('Fondo de la visita',36,261,800,32,'#a4efdc');
    this.button('mute',!has?'Sin ambiente':nav.soundOn?'Silenciar fondo':'Activar fondo',26,308,455,93,has?()=>nav.toggleSound():null,nav.soundOn);
    this.button('quieter','−',496,308,138,93,has&&nav.ambientMix>0?()=>change(-.1):null);
    this.text(Math.round(nav.ambientMix*100)+' %',746,354,175,39,'#fff','center');
    this.button('louder','+',860,308,138,93,has&&nav.ambientMix<1?()=>change(.1):null);
    const guide=nav.ui.narrator;
    this.button('guide',guide?'Escuchar · '+guide.title:'Sin audioguía en esta parada',26,429,972,98,guide?()=>nav.select(guide):null);
    this.button('master',m?.muted||!m?.volume?'Activar sonido general':'Silenciar sonido general',26,553,972,89,m?()=>{
      if(m.muted||!m.volume){if(!m.volume)m.setVolume(.5);return m.activate();}
      m.setMuted(true);
    }:null);
  }
  options(){
    const s=this.nav.settings;
    const set=(key,value)=>{this.nav.preferences[key]=s[key]=value;};
    const distance=d=>{set('distance',d);this.placed=false;};
    this.button('near','Tocar · 50 cm',26,234,470,90,()=>distance(.5),s.distance<=.6);
    this.button('far','Apuntar · 1 m',508,234,490,90,()=>distance(1),s.distance>.6);
    this.button('labels','Etiquetas · '+labels[s.labels],26,337,470,90,()=>{
      set('labels',{always:'focus',focus:'hidden',hidden:'always'}[s.labels]);
    });
    this.button('size','Puntos · '+Math.round(s.size*100)+' %',508,337,490,90,()=>{
      set('size',s.size>=1.5 ? .75 : Math.min(1.5,s.size+.25));
    });
    this.button('gaze',s.gaze?'Mirada · '+s.gaze+' s':'Activar selección con la mirada',26,440,972,88,()=>{
      set('gaze',s.gaze>=3?0:s.gaze?3:2);
    },!!s.gaze);
    this.text('Gatillo, pinza o toque con el índice. Para usar la mirada,',34,578,950,30);
    this.text('centra el aro en un botón y espera a que se complete.',34,622,950,30);
  }
  lines(body,width){
    if(this.linesCache?.width===width)return this.linesCache.lines;
    const p=this.pen,lines=[];
    p.font='500 32px system-ui,sans-serif';
    for(const paragraph of body.split('\n')){
      let line='';
      for(const word of paragraph.split(/\s+/)){
        const next=line?line+' '+word:word;
        if(p.measureText(next).width>width&&line){lines.push(line);line=word;}
        else line=next;
      }
      if(line)lines.push(line);
    }
    this.linesCache={lines,width};return lines;
  }
  card(){
    const {cards,media,full}=this,{point,dialog}=cards;
    this.text(point.title,33,60,737,40,'#a4efdc');
    this.button('dismiss','Cerrar  ×',792,20,204,82,()=>this.open('bar'));
    const visual=media?.tagName==='VIDEO'?media:dialog.querySelector('img');
    const body=point.body||'';
    const wide=full||!body;
    if(visual){
      const x=wide?26:542,w=wide?972:455,h=wide?431:329;
      this.box(x,120,w,h,'#06151d');
      const mw=visual.videoWidth||visual.naturalWidth,mh=visual.videoHeight||visual.naturalHeight;
      if(mw&&mh&&(!visual.readyState||visual.readyState>=2)){
        const z=Math.min(w/mw,h/mh);
        this.pen.drawImage(visual,x+(w-mw*z)/2,120+(h-mh*z)/2,mw*z,mh*z);
      }else this.text(visual.error?'No disponible':'Cargando…',x+20,266,w-40);
    }
    if(!full&&body){
      const width=visual?482:946;
      const lines=this.lines(body,width);
      lines.slice(this.index,this.index+7).forEach((line,i)=>this.text(line,36,146+i*46,width,32,'#f6fafa','left',500));
      this.pages(lines.length,7,469);
    }
    if(media){
      const jump=d=>{media.currentTime=THREE.Math.clamp(media.currentTime+d,0,media.duration);};
      const seek=Number.isFinite(media.duration);
      this.button('play',media.paused?'Reproducir':'Pausar',26,564,290,88,()=>media.paused?media.play():media.pause(),!media.paused);
      this.button('rewind','−10 s',326,564,163,88,seek?()=>jump(-10):null);
      this.button('forward','+10 s',498,564,163,88,seek?()=>jump(10):null);
      this.text(media.error?'No disponible':clock(media.currentTime)+' / '+clock(media.duration),831,610,290,31,'#fff','center');
    }else if(body){
      const listen=dialog.querySelector('.st-pano-listen');
      this.button('listen',listen?(cards.voice?'Detener lectura':'Escuchar texto'):'Voz no disponible',26,564,972,88,listen?()=>listen.click():null,!!cards.voice);
    }
    const actions=[];
    if(visual&&body)actions.push(['enlarge',full?'Mostrar texto':'Ampliar',()=>{this.full=!full;}]);
    if(cards.players.length>1)actions.push(['track',media.tagName==='VIDEO'?'Audioguía':'Vídeo',()=>{
      media.pause();this.media=cards.players.find(p=>p!==media);this.full=false;return this.media.play();
    }]);
    if(point.url)actions.push(['web','Navegador ↗ '+new URL(point.url).hostname,()=>dialog.querySelector('a').click()]);
    if(!actions.length)actions.push(['points','Ver puntos',()=>this.open('points')]);
    const w=982/actions.length;
    actions.forEach(([key,label,fn],i)=>this.button(key,label,26+w*i,675,w-10,96,fn,false,key!=='web'));
  }
  cancelGaze(){
    this.aim=null;this.releaseGaze=true;
    if(this.ring)this.ring.visible=false;
  }
  gaze(camera,now){
    const {nav,mesh,ring,ray}=this;
    if(!nav.ready||!nav.settings.gaze||this.presses.size){
      if(ring.visible)this.cancelGaze();
      return;
    }
    ray.ray.origin.copy(nav.group.position);
    ray.ray.direction.set(0,0,-1).transformDirection(camera.matrixWorld);
    ring.position.copy(ray.ray.direction).multiplyScalar(.36);
    ring.quaternion.setFromRotationMatrix(camera.matrixWorld);
    ring.visible=true;ring.updateMatrixWorld(true);
    const panel=ray.intersectObject(mesh,false)[0];
    const region=panel&&this.region(panel);
    const hotspot=!panel&&!this.expanded&&ray.intersectObjects(nav.targets,false).find(hit=>nav.markerHit(hit));
    const target=region?.dwell?region.key:hotspot?.object;
    if(!target)this.releaseGaze=false;
    if(this.aim!==target){this.aim=target;this.since=now;this.dirty=true;}
    const t=target&&!this.releaseGaze?(now-this.since)/(nav.settings.gaze*1000):0;
    ring.geometry.setDrawRange(0,6*Math.min(48,Math.ceil(4+44*t)));
    if(t>=1){
      this.cancelGaze();
      if(region)this.activate(region);
      else nav.choose(hotspot.object);
    }
  }
  tick(camera,now){
    this.ensure();
    const {mesh,nav,ctx}=this;
    ctx.raycontrol.activateState(stateName);
    mesh.visible=!nav.busy;
    if(!mesh.visible){this.cancelGaze();return;}
    const d=this.ray.ray.direction.set(0,0,-1).transformDirection(camera.matrixWorld);
    const yaw=Math.atan2(d.x,-d.z)/rad;
    // Only the folded bar reappears after a large turn. Never chase the
    // visitor's head while reaching for an item or reading a card.
    if(!this.placed||(!this.expanded&&!this.hovers.size&&!this.presses.size&&Math.abs(tour.offset(yaw-this.yaw))>64))
      this.place(yaw,Math.asin(THREE.Math.clamp(d.y,-1,1))/rad);
    mesh.position.copy(this.anchor).sub(nav.group.position);
    mesh.updateMatrixWorld(true);
    if(this.page==='card'&&!this.cards.point)this.open('bar');
    if(this.page==='card'&&now>=this.nextFrame){
      const image=this.cards.dialog.querySelector('img'),player=this.media;
      const state=[image?.naturalWidth,player?.currentTime,player?.readyState,player?.paused,!!player?.error,!!this.cards.voice].join('|');
      if(state!==this.lastCard){this.dirty=true;this.lastCard=state;}
      this.nextFrame=now+(player?.tagName==='VIDEO'&&!player.paused?50:300);
    }
    if(this.page==='audio'){
      const active=nav.soundOn;
      if(active!==this.audioOn){this.dirty=true;this.audioOn=active;}
    }
    if(this.dirty)this.paint();
    this.gaze(camera,now);
  }
}
