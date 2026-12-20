import * as THREE from 'three';

const V=THREE.Vector3;
const clip=(n,min,max)=>Math.min(max,Math.max(min,n));
const labels={image:'Foto',video:'Vídeo',info:'Información',audio:'Audioguía',panorama:'360°',web:'Enlace'};
const inks={audio:'#ace3fa',image:'#a1f4d5',panorama:'#fff1bd',video:'#ffc976',web:'#abdefd',info:'#a1f4d5'};
const paths={
  image:'M-12 -9H12V9H-12Z M-12 6L-5 -1L2 6L6 2L12 8 M5 -4h.5',
  video:'M-6 -10L10 0L-6 10Z',
  audio:'M-11 6V0A11 11 0 0 1 11 0V6 M-11 1H-6V10H-9Q-11 10 -11 7Z M11 1H6V10H9Q11 10 11 7Z',
  web:'M-1 -10H10V1 M10 -10L-3 3 M8 6V11H-11V-8H-5'
};
const kind=card=>card.panorama?'panorama':card.kind;
function badge(type){
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=192;
  const g=canvas.getContext('2d'),ink=inks[type];
  g.scale(2,2);g.translate(32,32);g.lineWidth=1.8;g.lineJoin=g.lineCap='round';
  const circle=(y,r,fill,stroke)=>{
    g.beginPath();g.arc(0,y,r,0,Math.PI*2);g.fillStyle=fill;g.fill();
    if(stroke){g.strokeStyle=stroke;g.stroke();}
  };
  g.shadowColor='#08182285';g.shadowBlur=7;g.shadowOffsetY=3;
  g.strokeStyle='#fff';g.beginPath();g.moveTo(0,20);g.lineTo(0,51);g.stroke();
  circle(52,4,ink,'#0a2736');circle(0,24,'#082631e8','#fffffff0');
  g.shadowColor='transparent';
  circle(0,20,type==='video'?ink:'#183c46',ink);
  g.fillStyle=g.strokeStyle=type==='video'?'#092934':ink;
  if(paths[type]){
    const path=new Path2D(paths[type]);
    if(type==='video')g.fill(path);else g.stroke(path);
  }else{
    g.font=type==='panorama'?'bold 14px sans-serif':'bold 25px serif';
    g.textAlign='center';g.fillText(type==='panorama'?'360°':'i',0,type==='panorama'?5:8);
  }
  const texture=new THREE.CanvasTexture(canvas);
  texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;
  return texture;
}

// A legacy card has no surface coordinate. Give it a stable 3D location in
// its saved camera's frame, never in the moving visitor's screen space.
const layout=[[-.27,-.105,.7],[.094,.188,.94],[.28,-.028,.81],[-.133,.106,.62],
  [.09,-.205,.65],[-.33,.228,.87],[.335,.246,.72],[-.13,-.255,.52],
  [.02,-.038,.73],[-.035,.29,.77],[.31,-.235,.62],[-.35,.07,.5]];
function anchor(view,card,index){
  if(card.pin)return new V().fromArray(card.pin);
  const eye=new V().fromArray(view.pos),f=new V().fromArray(view.target).sub(eye);
  const [x,y,d]=layout[index],depth=f.length()*d;
  f.normalize();
  const right=new V(-f.z,0,f.x).normalize();
  if(!right.lengthSq())right.x=1;
  const up=right.clone().cross(f);
  const lens=view.lens?Math.min(1,view.lens[0]*1.7,view.lens[1]*1.7):1;
  return eye.addScaledVector(f,depth).addScaledVector(right,x*depth*lens).addScaledVector(up,y*depth*lens);
}

function plane(map){
  return new THREE.Mesh(new THREE.PlaneBufferGeometry(1,1),new THREE.MeshBasicMaterial({
    map,transparent:true,depthTest:false,depthWrite:false,toneMapped:false
  }));
}
function release(mesh){
  mesh.parent?.remove(mesh);mesh.material.dispose();mesh.geometry.dispose();
}

// Separate pass on flat screens keeps UI out of point blending, 8K exports
// and photo alignment. In a headset use the metre-scaled stereo scene.
export class CloudExhibits {
  constructor(engine,media){
    this.engine=engine;this.media=media;this.overlay=new THREE.Scene();
    this.root=new THREE.Group();this.overlay.add(this.root);
    this.textures=new Map();this.markers=[];this.enabled=true;
    this.updateCards();
  }
  updateCards(){
    const {media,engine}=this,view=media.view;
    this.highlight();
    this.markers.forEach(release);
    this.markers=media.items.map((card,i)=>{
      const type=kind(card);
      if(!this.textures.has(type))this.textures.set(type,badge(type));
      const marker=plane(this.textures.get(type));marker.geometry.translate(0,-1/6,0);marker.visible=false;
      marker.renderOrder=810+i;
      marker.userData={anchor:anchor(view,card,i),title:labels[type]+' · '+card.title};
      this.root.add(marker);
      return marker;
    });
    engine.dirty=true;
  }
  toggle(enabled){this.enabled=enabled;this.engine.dirty=true;}
  highlight(index){
    if(this.focus===index)return;
    this.focus=index;this.engine.dirty=true;
    if(this.engine.xr)return;
    this.engine.canvas.title=this.markers[index]?.userData.title||'';
    this.engine.canvas.classList.toggle('over-media',index!=null);
  }
  hit(x,y){
    if(!this.root.visible)return;
    const box=this.engine.canvas.getBoundingClientRect();
    let best=Infinity,hit;
    this.markers.forEach((m,i)=>{
      if(!m.visible)return;
      const {sx,sy,radius}=m.userData;
      const distance=Math.hypot(x-box.left-sx,y-box.top-sy);
      if(distance<=radius&&distance<best){hit=i;best=distance;}
    });
    return hit;
  }
  ray(origin,dir){
    if(!this.root.visible)return;
    const point=new V(),scale=this.engine.xr.scale;
    let hit,best=Infinity;
    this.markers.forEach((m,i)=>{
      if(!m.visible)return;
      point.copy(m.position).multiplyScalar(scale).sub(origin);
      const depth=point.dot(dir);
      if(depth<.12||depth>=best)return;
      const radius=.47*m.scale.x*scale;
      if(point.addScaledVector(dir,-depth).lengthSq()<radius*radius){hit=i;best=depth;}
    });
    return hit;
  }
  update(now){
    const {engine:e,media,root}=this,{camera,xr,canvas}=e;
    if(xr&&root.parent!==e.scene){e.scene.add(root);root.scale.setScalar(xr.scale);}
    if(!xr&&root.parent!==this.overlay){this.overlay.add(root);root.scale.setScalar(1);}
    if(!xr&&media.inline)this.present(now);
    const show=this.enabled&&!e.simulation?.follow&&!media.cards.point&&!media.placing&&!e.motion&&!!e.drawn&&
      !e.stage.parentElement.classList.contains('cinema')&&(!e.photoStops||e.photoStops.opacity===1);
    if(root.visible!==show){root.visible=show;e.dirty=true;this.highlight();if(!show)e.stage.dataset.exhibits='0';}
    if(!show||!this.markers.length||(!xr&&!e.dirty))return;
    camera.updateMatrixWorld();
    const w=canvas.clientWidth,h=canvas.clientHeight;
    const focal=h*camera.projectionMatrix.elements[5]*.5;
    const unit=e.contacts.scale,point=new V(),up=new V(0,1,0).applyQuaternion(camera.quaternion);
    const source=new V().fromArray(media.view.pos),eye=camera.position;
    const inRoom=!e.onFoot||!e.plan||eye.distanceTo(source)*unit<.6||e.plan.clear(eye,source,true);
    let visible=0;
    this.markers.forEach((m,index)=>{
      const a=m.userData.anchor;
      const depth=-point.copy(a).applyMatrix4(camera.matrixWorldInverse).z;
      const distance=eye.distanceTo(a),range=Math.max(4/unit,a.distanceTo(source)*1.7);
      const alpha=clip((range-distance)/(.18*range),0,1);
      m.visible=inRoom&&depth>0&&distance*unit>.28&&alpha>.03;
      if(!m.visible)return;
      // Pins face the photographed side of the surface and disappear when
      // the visitor crosses behind it. The map also checks room visibility.
      if(a.clone().sub(eye).dot(point.copy(a).sub(source))<0){m.visible=false;return;}
      const k=this.focus===index?1.17:1;
      const width=xr?distance*.119*k:depth/focal*clip(Math.min(w,h)*.073,53,60)*k;
      m.position.copy(a).addScaledVector(up,width*.8125);
      m.scale.set(width,width*1.5,1);m.quaternion.copy(camera.quaternion);
      m.material.opacity=alpha;
      if(!xr){
        point.copy(m.position).project(camera);
        const sx=(point.x+1)*w/2,sy=(1-point.y)*h/2;
        Object.assign(m.userData,{sx,sy,radius:Math.max(24,width*focal/depth*.42)});
        m.visible=point.z>=-1&&point.z<=1&&sx>0&&sx<w&&sy>0&&sy<h;
      }
      if(m.visible)visible++;
    });
    if(!xr&&e.stage.dataset.exhibits!==String(visible))e.stage.dataset.exhibits=String(visible);
  }
  render(){
    if(!this.root.visible&&!this.media.inline)return;
    const {renderer,camera}=this.engine,clear=renderer.autoClear;
    try{renderer.autoClear=false;renderer.render(this.overlay,camera);}
    finally{renderer.autoClear=clear;}
  }
  open(){
    const {engine:e,media}=this,{camera}=e;
    if(media.cards.point.panorama){
      e.dome=true;e.control.enabled=false;
      this.pose=e.pose();
      const yaw=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ').y;
      media.openSphere(this.overlay,camera.position,yaw,e);
      return;
    }
    if(!this.board){
      const canvas=document.createElement('canvas');canvas.width=960;canvas.height=600;
      this.pen=canvas.getContext('2d');
      const tex=new THREE.CanvasTexture(canvas);tex.minFilter=THREE.LinearFilter;tex.generateMipmaps=false;
      this.board=plane(tex);this.overlay.add(this.board);
    }
    const board=this.board,marker=this.markers[media.index];
    camera.updateMatrixWorld();
    const depth=-marker.position.clone().applyMatrix4(camera.matrixWorldInverse).z;
    const w=e.canvas.clientWidth,h=e.canvas.clientHeight;
    const unit=2*depth/(h*camera.projectionMatrix.elements[5]);
    const width=Math.min(560,w*.85,h*.73);
    // Open adjacent to the pin. Clamp the starting frame once, then leave it
    // fixed in the room for parallax while the visitor walks around it.
    const margin=Math.min((w-width)*.35,w*.16);
    const x=clip(marker.userData.sx-w/2,-margin,margin);
    const y=clip(h/2-marker.userData.sy,-h*.28+width*.3125,h*.28-width*.3125);
    board.position.set(x*unit,y*unit,-depth).applyMatrix4(camera.matrixWorld);
    board.quaternion.copy(camera.quaternion);
    board.scale.set(width*unit,width*unit*.625,1);
    this.mediaWidth=width*unit;this.started=performance.now();
    board.visible=true;this.stamp=this.frame=null;e.dirty=true;
  }
  present(now){
    const {engine:e,media,board}=this;
    if(e.dome||!board?.visible)return;
    if(this.started){
      const t=e.drive.reduced?1:clip((now-this.started)/220,0,1);
      const width=this.mediaWidth*(1-.22*(1-t)**3);
      board.scale.set(width,width*.625,1);board.material.opacity=1-(1-t)**3;
      if(t>=1)this.started=null;
      e.dirty=true;
    }
    if(this.stamp&&now-this.stamp<41)return;
    this.stamp=now;
    const {point:p,dialog}=media.cards;
    if(!p)return;
    const player=media.player,video=dialog.querySelector('video');
    const source=video?.readyState>=2?video:dialog.querySelector('img');
    const w=source?.videoWidth||source?.naturalWidth,h=source?.videoHeight||source?.naturalHeight;
    const frame=[w,h,video?.currentTime,player?.currentTime,player?.paused,player?.error?.code].join('/');
    if(this.frame===frame)return;
    this.frame=frame;
    const g=this.pen,ink=inks[kind(p)];
    g.clearRect(0,0,960,600);
    g.save();
    g.beginPath();
    if(g.roundRect)g.roundRect(4,4,952,592,33);else g.rect(4,4,952,592);
    g.clip();
    g.fillStyle='#09232df7';g.fillRect(0,0,960,600);
    if(w&&h){
      const k=Math.min(952/w,505/h);
      g.drawImage(source,(960-w*k)/2,4+(505-h*k)/2,w*k,h*k);
    }else{
      const status=player?.error?'No se pudo reproducir':labels[kind(p)];
      g.font='bold 32px sans-serif';g.fillStyle=ink;g.fillText(status,46,76,880);
      const lines=[];let line='';g.font='36px sans-serif';g.fillStyle='#f1fbff';
      for(const word of (p.body||'').split(/\s+/)){
        if(g.measureText(line+word).width>856&&line){lines.push(line);line='';}
        line+=word+' ';
      }
      lines.push(line);
      lines.slice(0,7).forEach((l,j)=>g.fillText(j===6&&lines.length>7?l.trimEnd()+'…':l,46,145+j*49,860));
    }
    if(player){
      g.fillStyle='#587077';g.fillRect(0,498,960,10);
      g.fillStyle=ink;g.fillRect(0,498,960*(player.currentTime/player.duration||0),10);
    }
    g.fillStyle=ink;g.font='bold 38px sans-serif';g.fillText(p.title,37,565,883);
    g.restore();g.strokeStyle='#c6e9e1';g.lineWidth=4;g.stroke();
    board.material.map.needsUpdate=true;e.dirty=true;
  }
  close(){
    const e=this.engine;
    if(this.board)this.board.visible=false;
    if(this.pose){
      e.dome=false;e.control.enabled=!e.walking;
      e.fly(this.pose,false);this.pose=null;
    }
    e.dirty=true;
  }
  dispose(){
    this.root.parent?.remove(this.root);
    this.markers.forEach(release);
    for(const texture of this.textures.values())texture.dispose();
    if(this.board){this.board.material.map.dispose();release(this.board);}
  }
}