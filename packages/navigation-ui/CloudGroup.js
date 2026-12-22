import * as THREE from 'three';
import cloud from '../project-model/shared/point-cloud.cjs';
import dom from './TourMapDialog.cjs';

// Use Studio's authenticated presence channel. A scan has its own coordinate
// frame, so never write a visitor's camera back to their room avatar.
export class CloudGroup {
  constructor(parent,engine,session,ui){
    this.engine=engine;this.session=session;this.ui=ui;this.pins=new Map();
    this.bar=dom.node(parent,'div',undefined,'scan-group');this.bar.hidden=true;
    this.count=dom.node(this.bar,'span');
    this.card=dom.action(this.bar,'Ver ficha',()=>this.openCard());
    this.card.hidden=true;
    this.action=dom.action(this.bar,'',()=>this.toggle());
  }
  toggle(){
    if(!this.roomId)return;
    if(this.host)this.leading=!this.leading;
    else if(this.guide){
      if(this.following)this.release();
      else{
        this.ui.stop();this.lastView=null;this.following=true;
        this.engine.simulation.unfocus();
      }
    }
    this.labels();
  }
  labels(){
    const {guide,host,action,following,leading}=this;
    action.hidden=!host&&!guide;
    action.textContent=host?(leading?'Dejar de guiar':'Guiar recorrido'):following?'Explorar por mi cuenta':'Seguir guía';
    action.setAttribute('aria-pressed',String(!!(host?leading:following)));
    this.card.hidden=!this.hasCard();
    this.count.textContent=(this.pins.size+1)+' en visita'+(guide?' · '+guide.name:'');
    this.count.title=Array.from(this.pins.values(),item=>item.name).join(', ');
  }
  hasCard(){return this.following&&this.guide?.card!=null&&this.guide.index===this.ui.index();}
  openCard(){
    if(!this.hasCard())return;
    // Only an explicit local gesture may open the authored card.
    this.ui.media.show(this.guide.card,!!this.engine.xr);
  }
  release(){
    this.engine.simulation.guideRate=undefined;
    this.synced=null;
    if(this.following){this.following=false;this.labels();}
  }
  syncClock(guide,now){
    const live=this.engine.simulation;
    if(!guide.clock||!live.track){
      live.guideRate=undefined;this.synced=null;return;
    }
    if(this.synced===guide)return;
    const {clock}=guide;
    const elapsed=cloud.guideTime(clock,live.track.duration,guide.ageMs+now-this.received,
      clock.rate,this.synced&&live.playing?live.elapsed:undefined);
    this.synced=guide;live.guideRate=clock.rate;
    if(live.elapsed!==elapsed||live.playing!==clock.playing){
      live.elapsed=elapsed;live.playing=clock.playing;live.refresh();
    }
  }
  presence(){
    const {room}=this.session();
    if(!room||room.id!==this.roomId)return;
    const camera=this.engine.pose(),live=this.engine.simulation,media=this.ui.media;
    const clock=this.leading&&live.track?{actor:live.config.actor,phase:live.phase,rate:live.config.rate,
      playing:live.playing&&!live.yielding&&!live.suspended}:undefined;
    const card=this.leading&&media.cards.point?media.index:undefined;
    const compact=v=>v.map(x=>Number(x.toFixed(7)));
    try{
      return cloud.presence({id:this.engine.settings.asset,index:this.ui.index(),
        pos:compact(camera.pos),target:compact(camera.target),guide:!!this.leading,clock,card},this.host);
    }catch{return undefined;}
  }
  update(dt){
    const {room,user,health}=this.session(),engine=this.engine;
    const now=performance.now();
    if(this.last!==room){
      this.last=room;this.received=now;
      if(this.roomId!==room?.id||this.host!==(room?.role==='host')){
        this.release();this.leading=false;this.lastView=null;
      }
      this.roomId=room?.id;this.host=room?.role==='host';
      const peers=cloud.group(room,engine.settings,user);
      this.guide=peers.find(p=>p.guide);
      if(!this.guide)this.release();
      engine.recording?.poll(room?.pollMs,this.guide?.ageMs,health);
      this.bar.hidden=!room;
      for(const [id,pin] of this.pins)if(!peers.some(p=>p.user===id&&p.name===pin.name&&p.guide===pin.guide))this.remove(id,pin);
      for(const peer of peers){
        const pin=this.pins.get(peer.user)||this.marker(peer);
        pin.dest.fromArray(peer.pos);
      }
      this.labels();
    }
    if(this.guide&&now-this.received+this.guide.ageMs>=cloud.guideTimeout){
      this.guide=null;this.release();this.labels();
      const pin=this.pins.get(room.hostId);
      if(pin)this.remove(room.hostId,pin);
    }
    const guide=this.guide;
    if(this.following&&guide){
      if(guide.index!==this.lastView){
        this.lastView=guide.index;
        this.ui.select(guide.index,!!engine.xr);this.labels();
      }
      this.syncClock(guide,now);
      // Only authored stops move an immersive visitor. Never drive their head.
      if(!engine.xr)engine.follow(guide,dt);
    }
    for(const {sprite,dest} of this.pins.values()){
      if(sprite.position.distanceToSquared(dest)>1e-12){
        sprite.position.lerp(dest,1-Math.exp(-11*dt));engine.dirty=true;
      }
      const distance=sprite.position.distanceTo(engine.camera.position);
      sprite.visible=distance*engine.contacts.scale>.45;
      const width=Math.min(1.6/engine.contacts.scale,distance*.17);
      sprite.scale.set(width,width*.25,1);
    }
  }
  marker(peer){
    const canvas=document.createElement('canvas');canvas.width=384;canvas.height=96;
    const g=canvas.getContext('2d');
    g.fillStyle=peer.guide?'#ffe099':'#aaffdf';
    g.beginPath();if(g.roundRect)g.roundRect(0,0,384,76,30);else g.rect(0,0,384,76);g.fill();
    g.beginPath();g.moveTo(174,74);g.lineTo(192,96);g.lineTo(210,74);g.fill();
    g.fillStyle='#082c34';g.textAlign='center';g.font='bold 34px sans-serif';
    g.fillText((peer.guide?'Guía · ':'')+peer.name,192,50,348);
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(canvas),depthWrite:false}));
    sprite.center.set(.5,0);sprite.position.fromArray(peer.pos);
    const pin={sprite,name:peer.name,guide:peer.guide,dest:sprite.position.clone()};
    this.pins.set(peer.user,pin);this.engine.content.add(sprite);this.engine.dirty=true;
    return pin;
  }
  remove(id,{sprite}){
    this.pins.delete(id);this.engine.content.remove(sprite);
    sprite.material.map.dispose();sprite.material.dispose();this.engine.dirty=true;
  }
  dispose(){
    this.release();
    for(const [id,pin] of this.pins)this.remove(id,pin);
    this.bar.remove();
  }
}
