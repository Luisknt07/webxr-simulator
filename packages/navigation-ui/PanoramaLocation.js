import geo from '../project-model/shared/panorama-geo.cjs';
import TourMapCanvas from './TourMapCanvas.cjs';
import dialog from './TourMapDialog.cjs';

const {node,action,shell}=dialog;

export default class PanoramaLocation {
  constructor(nav,root){
    this.nav=nav;
    this.map=new TourMapCanvas(()=>this.invalidate());
    this.mini=action(root,'',()=>this.open(),'st-atlas-mini');
    this.mini.setAttribute('aria-label','Ampliar mapa del recorrido');
    this.canvas=node(this.mini,'canvas');
    this.title=node(this.mini,'span','Mapa  ↗');
    this.serial=0;this.message='';this.dirty=true;
    this.onHidden=()=>{if(document.hidden&&!nav.ctx.vrMode)this.stop();};
    document.addEventListener('visibilitychange',this.onHidden);
  }
  get session(){return this.nav.ctx.projectPanoramas?.group;}
  get peers(){return this.session?.peers||[];}
  get tracking(){return this.watch!=null;}
  get caption(){
    const {map}=this,stop=map.selected;
    if(stop.geo)return (stop.reference?'Referencia · ':'')+geo.coords(stop.geo)+(stop.geo.accuracy!==undefined?' · ±'+stop.geo.accuracy+' m':'');
    return map.local?'Plano interior · X '+stop.x+' m · Z '+stop.z+' m':'Esta foto no tiene coordenadas.';
  }
  get gpsText(){
    const p=this.map.fix;
    return p?'GPS · '+geo.coords(p)+' · ±'+p.accuracy+' m':this.message;
  }
  get groupText(){
    const session=this.session;
    if(!session)return '';
    return session.host?(session.leading?'Dejar de guiar':'Guiar al grupo'):
      session.following?'Dejar de seguir':session.guide?'Seguir al guía':'Sin guía activo';
  }
  invalidate(){
    this.dirty=true;
    if(this.nav.xr&&['bar','map'].includes(this.nav.xr.page))this.nav.xr.dirty=true;
  }
  set(stops,index){
    this.map.set(stops,index);this.invalidate();
    if(this.view?.dialog.open)this.build();
  }
  tick(visible){
    if(this.nav.ctx.vrMode&&this.view?.dialog.open)this.view.dialog.close();
    const vr=this.nav.ctx.vrMode;
    if(!this.nav.active||((!visible||this.mini.hidden)&&!vr))return;
    const stop=this.map.selected;
    if(stop?.geo?.bearing!==undefined||this.map.local){
      const yaw=Math.round(this.nav.view().yaw/3)*3;
      if(yaw!==this.yaw){this.yaw=yaw;this.invalidate();}
    }
    if(vr||!this.dirty)return;
    this.dirty=false;
    if(this.view?.dialog.open){this.view.paint({peers:this.peers,yaw:this.yaw});return;}
    const n=this.peers.length;
    this.title.textContent=(this.map.follow?'Mi GPS':this.map.local?'Plano':'Mapa')+(n?' · +'+n:'')+'  ↗';
    this.map.paint(this.canvas,{width:194,height:123,density:2,small:true,peers:this.peers,yaw:this.yaw});
  }
  toggleGPS(){
    if(this.tracking){this.stop();return;}
    const api=navigator.geolocation;
    if(!window.isSecureContext||!api){this.message='El GPS requiere HTTPS o localhost y un navegador compatible.';this.update();return;}
    const token=++this.serial;
    this.message='Buscando ubicación…';
    const fail=error=>{
      if(token!==this.serial)return;
      // A temporary signal loss can be followed by a new fix on the same watch.
      if(error?.code===2||error?.code===3){
        this.message='Sin señal de ubicación. Esperando una nueva lectura…';
        if(this.map.fix){this.map.fix=null;this.map.home();}
        this.update();
      }else this.stop(geo.failure(error));
    };
    try{
      const watch=api.watchPosition(pos=>{
        if(token!==this.serial||!this.nav.active)return;
        const first=!this.map.fix;
        try{this.map.fix=geo.fix(pos);}catch(e){fail(e);return;}
        this.message='';
        if(first||this.map.follow)this.map.locate();
        this.update();
      },fail,geo.gpsOptions);
      if(this.serial===token)this.watch=watch;
      else api.clearWatch(watch);
    }catch(e){fail(e);}
    this.update();
  }
  stop(message=''){
    ++this.serial;
    if(this.tracking)navigator.geolocation?.clearWatch(this.watch);
    this.watch=null;this.message=message;
    if(this.map.fix){this.map.fix=null;this.map.home();}
    this.update();
  }
  go(index){
    if(index==null)return;
    this.view?.dialog.close();
    if(this.nav.ctx.vrMode)this.nav.xr.open('bar');
    if(index!==this.nav.index)this.nav.move(index);
  }
  open(){
    if(!this.nav.ready||this.view?.dialog.open)return;
    this.nav.unlock();this.nav.ui.toggle(false);
    const view=this.view=shell(this.map,'Mapa del recorrido',i=>this.go(i),()=>{
      if(this.view===view)this.view=null;
      this.invalidate();
    });
    this.build();this.invalidate();
  }
  build(){
    const {content}=this.view;
    content.replaceChildren();
    node(content,'small','PARADA '+(this.nav.index+1)+' DE '+this.nav.stops.length);
    node(content,'h3',this.map.selected.title);
    node(content,'p',this.caption,'st-atlas-note');
    const tools=node(content,'div',undefined,'st-atlas-row');
    this.gps=action(tools,'Activar GPS',()=>this.toggleGPS(),'primary');
    this.center=action(tools,'Mi ubicación',()=>{this.map.locate();this.invalidate();});
    this.result=node(content,'p','','st-atlas-note');
    this.result.setAttribute('role','status');
    this.closest=action(content,'',()=>this.go(geo.nearest(this.nav.stops,this.map.fix)?.index),'st-atlas-nearest');
    node(content,'small','El punto azul indica tu posición y el círculo, la precisión estimada. Tu GPS no se comparte con la sala.');
    if(this.map.geographic)node(content,'small','Pulsa un grupo × para ampliar la zona o selecciona la parada por nombre.');
    this.room=node(content,'section',undefined,'st-atlas-group');
    this.list=node(content,'div',undefined,'st-atlas-list');
    this.rows=this.nav.stops.map((s,i)=>{
      const row=action(this.list,'',()=>this.go(i));
      row.setAttribute('aria-current',String(i===this.nav.index));
      node(row,'b',String(i+1));node(row,'span',s.title);
      return node(row,'small');
    });
    this.update();this.updateGroup();
  }
  update(){
    this.invalidate();
    if(!this.view?.dialog.open)return;
    const p=this.map.fix;
    this.gps.textContent=this.tracking?'Detener GPS':'Activar GPS';this.center.hidden=!p;
    this.result.hidden=!this.gpsText;this.result.textContent=this.gpsText;
    const near=p&&geo.nearest(this.nav.stops,p);
    this.closest.hidden=!near;
    if(near)this.closest.textContent='Más cercana · '+this.nav.stops[near.index].title+' · '+geo.meters(near.distance);
  }
  updateGroup(){
    this.invalidate();
    if(!this.view?.dialog.open)return;
    const session=this.session;
    this.rows.forEach((badge,i)=>{
      const peers=this.peers.filter(p=>p.index===i);
      badge.textContent=peers.length?'+'+peers.length:'';
      badge.parentNode.title=peers.map(p=>p.name).join(', ');
    });
    this.room.replaceChildren();this.room.hidden=!session;
    if(!session)return;
    const line=node(this.room,'div',undefined,'st-atlas-row');
    node(line,'strong','En sala · '+(session.peers.length+1));
    action(line,this.groupText,()=>session.toggle(),'primary').disabled=!session.host&&!session.guide;
    const guide=session.guide;
    for(const peer of this.peers){
      const stop=this.nav.stops[peer.index];
      action(this.room,(peer.guide?'Guía · ':'')+peer.name+' → '+stop.title,()=>this.go(peer.index));
    }
    const focus=guide?.index===this.nav.index&&this.nav.points[guide.point];
    if(focus)action(this.room,'Ver ficha del guía · '+focus.title,()=>{
      this.view.dialog.close();this.nav.select(focus);
    });
  }
  hide(){
    this.view?.dialog.close();this.stop();
    this.map.streets=false;this.map.dispose();
  }
  dispose(){
    this.hide();document.removeEventListener('visibilitychange',this.onHidden);
  }
}
