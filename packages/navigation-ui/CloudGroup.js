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
    this.action=dom.action(this.bar,'',()=>this.toggle());
  }
  toggle(){
    if(!this.roomId)return;
    if(this.host)this.leading=!this.leading;
    else if(this.guide){
      this.following=!this.following;
      this.ui.stop();this.lastView=null;
    }
    this.labels();
  }
  labels(){
    const {guide,host,action,following,leading}=this;
    action.hidden=!host&&!guide;
    action.textContent=host?(leading?'Dejar de guiar':'Guiar recorrido'):following?'Explorar por mi cuenta':'Seguir guía';
    action.setAttribute('aria-pressed',String(!!(host?leading:following)));
    this.count.textContent=(this.pins.size+1)+' en visita'+(guide?' · '+guide.name:'');
    this.count.title=Array.from(this.pins.values(),item=>item.name).join(', ');
  }
  release(){
    if(this.following){this.following=false;this.labels();}
  }
  presence(){
    const {room}=this.session();
    if(!room||room.id!==this.roomId)return;
    const camera=this.engine.pose();
    const compact=v=>v.map(x=>Number(x.toFixed(7)));
    try{
      return cloud.presence({id:this.engine.settings.asset,index:this.ui.index(),
        pos:compact(camera.pos),target:compact(camera.target),guide:!!this.leading},this.host);
    }catch{return undefined;}
  }
  update(dt){
    const {room,user}=this.session(),engine=this.engine;
    if(this.last!==room){
      this.last=room;
      if(this.roomId!==room?.id||this.host!==(room?.role==='host')){
        this.leading=this.following=false;this.lastView=null;
      }
      this.roomId=room?.id;this.host=room?.role==='host';
      const peers=cloud.group(room,engine.settings,user);
      this.guide=peers.find(p=>p.guide);
      if(!this.guide)this.following=false;
      this.bar.hidden=!room;
      for(const [id,pin] of this.pins)if(!peers.some(p=>p.user===id&&p.name===pin.name&&p.guide===pin.guide))this.remove(id,pin);
      for(const peer of peers){
        const pin=this.pins.get(peer.user)||this.marker(peer);
        pin.dest.fromArray(peer.pos);
      }
      this.labels();
    }
    const guide=this.guide;
    if(this.following&&guide){
      if(guide.index!==this.lastView){
        this.lastView=guide.index;
        this.ui.select(guide.index,!!engine.xr);
      }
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
    for(const [id,pin] of this.pins)this.remove(id,pin);
    this.bar.remove();
  }
}
