import movies from '../../../../packages/navigation-ui/LocalVideo.cjs';
import {loadPanorama,panoramaSphere} from '../../../../packages/render-three/src/PanoramaTexture.js';
import * as THREE from 'three';
import {museumTour} from './TourStops.js';
import PanoramaTour from './PanoramaTour.js';
import {openCloudTour} from '../../../../packages/navigation-ui/CloudTour.js';
import tour from '../../../../packages/project-model/shared/panorama-tour.cjs';
import {nativeBehavior} from '../../../../packages/tools/editor/src/NativeBehaviorAdapters.js';

// A project can override the built-in route with photos in one level. The
// original scene stays mounted, so leaving the tour restores the same room,
// camera rig, project, shared session and interactions.
export default class ProjectPanoramas {
  constructor(ctx,{go,unlock}) {
    this.ctx=ctx;
    this.serial=0;
    this.notice=message=>ctx.studio.message(message);
    this.nav=ctx.panoramaTour=new PanoramaTour(ctx,{
      navigate:index=>this.stops ? this.load(index) : go(tour.gallery[index].room),
      exit:()=>this.stops ? this.close() : go(this.portal),
      blocked:()=>this.blocked,unlock,notice:this.notice
    });
    const open=this.open=document.createElement('button');
    open.type='button';
    open.hidden=true;
    open.className='st-pano-open';
    open.textContent='Recorrido 360°';
    open.onclick=()=>{unlock();this.start();};
    document.body.appendChild(open);
    const scan=this.scanButton=document.createElement('button');
    scan.type='button';scan.hidden=true;scan.className='st-pano-open st-scan-open';
    scan.textContent='Recorrido 3D';scan.onclick=()=>this.showScan();document.body.appendChild(scan);
    this.xrRoots=new Map();
  }

  get blocked() {
    const ctx=this.ctx;
    return !!(this.viewer || ctx.editor.active || ctx.editor.loadingProject || ctx.roomTransition || ctx.drivingVehicle ||
      ctx.workshopToolActive || ctx.studioMenuOpen || ctx.voicePanelOpen || ctx.assistantPanelOpen ||
      ctx.externalDevicePanelOpen || ctx.practiceReadingPanelOpen || ctx.facilityLayoutOpen);
  }

  get view() {return this.overlay && !this.blocked ? this.overlay : null;}

  // A room pins one project revision and level. Stream only the visitor's
  // virtual index/card via the existing presence heartbeat, never the GPS fix.
  presence(){
    if(this.viewer)return this.viewer.presence();
    const {nav,group}=this;
    if(!nav.active||!group||group.roomId!==this.ctx.studio.room?.id)return;
    const point=nav.points.indexOf(nav.ui.cards.point);
    return tour.presence({route:group.route,index:nav.index,id:nav.stops[nav.index].id,
      guide:group.leading,point:point>=0?point:undefined},group.host);
  }
  stopFollowing(){
    if(!this.group?.following)return;
    this.group.following=false;this.nav.ui.location.updateGroup();
  }
  syncGroup(){
    const {room,client}=this.ctx.studio;
    if(!room||!this.stops){
      if(this.group){this.group=null;this.nav.ui.location.updateGroup();}
      return;
    }
    if(this.group?.roomId!==room.id||this.group.stops!==this.stops){
      const group=this.group={roomId:room.id,stops:this.stops,host:room.role==='host',
        route:this.stops===museumTour?'gallery':'project',peers:[],leading:false,following:false};
      group.toggle=()=>{
        if(this.group!==group)return;
        if(group.host)group.leading=!group.leading;
        else if(group.guide)group.following=!group.following;
        this.nav.ui.location.updateGroup();
      };
    }
    const {group,nav}=this;
    if(group.last!==room){
      group.last=room;
      const peers=tour.group(room,this.stops,group.route,client.user?.id);
      const signature=JSON.stringify(peers);
      if(signature!==group.signature){
        group.signature=signature;
        group.peers=peers;group.guide=peers.find(p=>p.guide);
        if(!group.guide)group.following=false;
        nav.ui.location.updateGroup();
      }
    }
    const dest=group.guide?.index;
    if(!this.viewer&&group.following&&dest!=null&&nav.ready&&!this.loading&&dest!==nav.index){
      nav.move(dest,undefined,undefined,false,true).then(()=>{
        if(nav.index!==dest&&this.group===group&&group.guide?.index===dest)this.stopFollowing();
      });
    }
  }
  // In shared sessions a public sphere opens as a texture in the current
  // room. It never switches the simulation or reads a different level's data.
  hasGallery(room){
    if(!this.ctx.studio.room||this.ctx.editor.transientPractice)return false;
    if(tour.gallery.some(s=>s.id===room))return true;
    if(room!=='hall')return false;
    const portals=new Set();
    this.ctx.editorRoots.hall?.traverseVisible(o=>{
      if(o.userData.panoId&&nativeBehavior(o,'portal')?.room===o.userData.panoId)portals.add(o.userData.panoId);
    });
    return tour.gallery.every(s=>portals.has(s.room));
  }
  openPortal(room){
    const index=tour.gallery.findIndex(s=>s.room===room);
    if(this.stops!==museumTour||index<0||this.overlay||this.blocked)return false;
    this.start(index);return true;
  }

  levelLinks() {
    const {ctx}=this, {editor}=ctx, {roomId,projectGeneration}=editor;
    if(ctx.studio.room || editor.active || !editor.document.getPortals || !editor.getSceneEntries)return [];
    const levels=new Map(editor.getSceneEntries().map(level=>[level.index,level]));
    const links=[], seen=new Set();
    for(const {object,config,visible} of editor.document.getPortals(roomId)){
      const level=levels.get(config.room);
      if(!visible || !config.enabled || config.destination!=='project' || !level || level.id===roomId)continue;
      const environment=editor.document.studio?.environments?.find(e=>e.roomId===level.id);
      const target=environment?.tour360;
      const stop=target && tour.arrival(target,config.stopId);
      const key=level.id+'/'+(stop?.id||'');
      if(seen.has(key))continue;
      seen.add(key);
      // Derive shortcuts at playback time. They never become saved photo hotspots.
      const cloud=environment?.pointCloud;
      const photo=cloud?.views?.find(view=>view.photo?.asset)?.photo?.asset;
      let preview=target?.[stop?.index??0];
      if(!preview&&cloud){
        preview=photo?{cover:photo}:cloud.panorama?{asset:cloud.panorama}:{sample:cloud.asset};
      }
      if(!preview&&!level.custom){
        if(level.id==='hall')preview={poster:'projects/smarttwin/previews/original-hall.png'};
        else if(tour.gallery.some(entry=>entry.id===level.id))preview={gallery:level.id};
      }
      links.push({object, preview, title:stop?level.name+' · '+stop.title:level.name, enter:()=>{
        if(ctx.studio.room || editor.active || ctx.roomTransition || editor.roomId!==roomId ||
          editor.projectGeneration!==projectGeneration || !editor.getSceneEntries().some(item=>item.id===level.id))return;
        ctx.goto={room:level.index,destination:'project',stopId:config.stopId};
      }});
    }
    return links;
  }
  addLevelPins(points,heading) {
    const links=this.levelLinks();
    if(!links.length)return;
    const {editor}=this.ctx, doc=editor.document;
    const spawn=doc.studio?.spawns?.find(item=>item.roomId===editor.roomId);
    const origin=spawn && doc.getObject(spawn.objectId);
    const eye=(origin || doc.getRoot(editor.roomId)).getWorldPosition(new THREE.Vector3());
    eye.y+=1.6;
    for(const {object,title,enter,preview} of links){
      const delta=object.getWorldPosition(new THREE.Vector3()).sub(eye);
      const bearing=tour.offset(heading+Math.atan2(delta.x,-delta.z)*180/Math.PI);
      const pitch=Math.max(-38,Math.min(32,Math.atan2(delta.y,Math.hypot(delta.x,delta.z))*180/Math.PI));
      let yaw=bearing;
      // Keep existing stops fixed when a portal points at an occupied direction.
      for(let i=1;i<=20 && points.some(p=>Math.abs(tour.offset(p.yaw-yaw))<16&&Math.abs(p.pitch-pitch)<12);i++)
        yaw=tour.offset(bearing+Math.ceil(i/2)*(i%2 ? 18 : -18));
      points.push({kind:'link', title:'Ir a '+title, yaw, pitch, preview, enterLevel:enter});
    }
  }
  enterProjectLevel(roomId,stopId) {
    // A missing or deleted arrival always falls back to the current first stop.
    this.arrival = {roomId,stopId,version:this.ctx.editor.projectGeneration};
  }
  showScan(){
    const ctx=this.ctx;
    if(!this.scan?.show||this.viewer||this.blocked||ctx.vrMode)return;
    this.nav.unlock();
    const photos=this.authored||[];
    this.viewer=openCloudTour({config:this.scan,library:ctx.editor.library,photos,levelLinks:this.levelLinks(),mixer:this.nav.mixer,room:ctx.editor.roomId,
      session:()=>({room:ctx.studio.room,user:ctx.studio.client.user?.id,health:ctx.studio.client.roomHealth}),
      onClose:()=>{this.viewer=null;ctx.input?.reset?.();},
      onPhoto:id=>{
        const index=photos.findIndex(p=>p.id===id);
        if(index<0||photos!==this.stops)return;
        if(this.overlay)this.nav.move(index);
        else this.start(index);
      }});
  }
  sync() {
    const {ctx}=this,{editor}=ctx;
    const enabled=!editor.active && !editor.loadingProject && ctx.sceneFeatures?.tour360!==false;
    const room=enabled && editor.roomId;
    const level=room&&editor.document?.studio?.environments?.find(e=>e.roomId===room);
    const authored=level?.tour360;
    if(this.scan!==level?.pointCloud){this.viewer?.close();this.scan=level?.pointCloud;}
    const session=ctx.studio.room?.id;
    if(room!==this.room||session!==this.session||this.version!==editor.projectGeneration||authored!==this.authored){
      this.gallery=!!(room&&!authored&&this.hasGallery(room));
      this.session=session;this.authored=authored;
    }
    const stops=authored||(this.gallery?museumTour:null);
    const index=tour.gallery.findIndex(s=>s.id===room);
    const native=index>=0 && !stops && !ctx.studio.room && ctx.editorRoots[room]?.children[0];
    const portal=native && native.visible && nativeBehavior(native,'portal');
    if(room!==this.room || this.version!==editor.projectGeneration || this.stops!==stops || this.portal!==portal){
      if(!portal||!this.portal||this.version!==editor.projectGeneration)this.close();
      this.room=room;this.version=editor.projectGeneration;
      this.stops=stops;this.portal=portal;
      this.autoStart=!!authored||!!this.gallery&&index>=0;
      if(portal)this.nav.show(museumTour,index);
    }
    this.syncGroup();
    let startIndex=this.stops===museumTour?Math.max(index,0):0;
    if(this.arrival && !ctx.roomTransition){
      const {roomId,version,stopId}=this.arrival;
      if(room!==roomId || version!==editor.projectGeneration)this.arrival=null;
      else if(authored){
        if(!this.blocked){
          const target=stopId&&tour.arrival(authored,stopId);
          if(target)startIndex=target.index;
          this.arrival=null;
        }
      }else if(ctx.vrMode || stops || !this.scan?.show)this.arrival=null;
      else if(!this.blocked){this.arrival=null;this.showScan();}
    }
    if(this.autoStart && !this.blocked)this.start(startIndex);
    const hidden=!stops || !!this.overlay || this.loading || this.blocked || ctx.vrMode;
    if(this.open.hidden!==hidden)this.open.hidden=hidden;
    const scanHidden=!this.scan?.show||this.blocked||this.loading||ctx.vrMode||!!this.nav.ui.location.view||!!this.nav.ui.cards.point||!!(this.nav.active&&!this.nav.ui.drawer.hidden);
    if(this.scanButton.hidden!==scanHidden)this.scanButton.hidden=scanHidden;
  }

  start(index=0) {
    if(!this.stops || this.blocked || this.loading || this.overlay)return;
    this.autoStart=false;
    this.load(index).catch(error=>this.notice(error.message));
  }

  galleryRoute(id){return tour.galleryRoute(museumTour,id);}
  // Commit a new surface only after its image has loaded. This lets one route
  // alternate native stereo, regular photos and video without losing the old
  // scene on a load error or retaining its GPU resources.
  prepareSurface(){
    if(!this.overlay){
      this.overlay=new THREE.Scene();
      this.savedCamera=this.ctx.camera.quaternion.clone();
      this.mask=this.ctx.camera.layers.mask;
      this.overlay.add(new THREE.HemisphereLight(0xffffff,0xc4d5d6,1.2));
    }else this.releaseSurface();
  }
  releaseSurface(){
    this.releaseMovie();
    this.ctx.camera.layers.mask=this.mask;
    this.photo?.parent?.remove(this.photo);
    if(this.pin){
      for(const mesh of this.photo.children)mesh.material.dispose();
      this.geometry.dispose();this.geometry=null;
      this.pin.abort();this.pin=null;
    }else if(this.photo){
      this.photo.material.map?.dispose();
      this.photo.geometry.dispose();this.photo.material.dispose();
    }
    this.photo=null;
  }
  async loadGallery(index,native=index){
    const {ctx,nav,stops}=this,stop=museumTour[native];
    const request=new AbortController(),serial=++this.serial;
    this.request?.abort();this.request=request;this.loading=true;
    const photo=new THREE.Group();
    photo.userData.gallery=true;
    try{
      await ctx.roomAssets.prepareRoom(stop.id,photo,{signal:request.signal});
      if(serial!==this.serial)return;
      if(this.overlay)await nav.cover();
      if(serial!==this.serial)return;
      this.prepareSurface();
      this.geometry=new THREE.SphereBufferGeometry(50,64,40);
      const maps=native===0?[ctx.assets.stereopanoR,ctx.assets.stereopanoL]:[ctx.assets['pano'+(native+1)]];
      if(!native)ctx.camera.layers.enable(1);
      maps.forEach((map,i)=>{
        const face=new THREE.Mesh(this.geometry,new THREE.MeshBasicMaterial({map,side:THREE.BackSide}));
        if(!native)face.layers.set(i+1);
        photo.add(face);
      });
      this.pin=request;this.photo=photo;this.overlay.add(photo);
      nav.show(stops,index,this.overlay,photo);
      if(stops===museumTour)nav.background=ctx.roomAmbience?.(stop.id,false)||null;
    }catch(error){
      if(serial===this.serial)throw error;
    }finally{
      if(this.pin!==request)request.abort();
      if(serial===this.serial){this.loading=false;this.request=null;}
    }
  }

  async load(index) {
    if(this.stops===museumTour)return this.loadGallery(index);
    const {stops}=this, stop=stops[index], library=this.ctx.editor.library;
    const gallery=stop.gallery && tour.catalog.find(item=>item.id===stop.gallery);
    if(gallery?.native!==undefined)return this.loadGallery(index,gallery.native);
    const entry=!gallery && library.getEntry(stop.asset);
    if(!gallery&&!((entry?.id)&&(stop.movie?tour.media.video:tour.supported)(entry.name)))throw Error('Falta el recurso de «'+stop.title+'».');
    const serial=++this.serial;
    this.loading=true;
    this.request?.abort();this.request=new AbortController();
    let video,texture;
    try {
      if(stop.movie){
        video=await movies.open(library.getURL(entry),this.request.signal);
        tour.checkSize(video.videoWidth,video.videoHeight);
        if(video.videoWidth>this.ctx.renderer.capabilities.maxTextureSize)throw Error('El vídeo supera la resolución de esta GPU.');
        video.loop=true;texture=new THREE.VideoTexture(video);texture.encoding=THREE.sRGBEncoding;
        texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;
      }else texture=await loadPanorama(gallery?.url||library.getURL(entry),this.ctx.renderer,8192,this.request.signal);
      if(serial!==this.serial)return;
      if(this.overlay)await this.nav.cover();
      if(serial!==this.serial)return;
      this.prepareSurface();
      const photo=this.photo=panoramaSphere();
      this.overlay.add(photo);
      photo.material.map=texture;texture=null;
      if(video){
        this.movie=video;video=null;
        this.nav.ui.setVideo(this.movie);this.movie.play().catch(()=>{});
      }
      this.nav.show(stops,index,this.overlay,photo);
    } catch(error) {
      if(serial===this.serial)throw Error('No se pudo abrir «'+stop.title+'». '+error.message);
    } finally {
      texture?.dispose();if(video)movies.release(video);
      if(serial===this.serial)this.loading=false;
    }
  }

  // Both scenes have identity root transforms. Keep the real tracked rig and
  // wrist controls (including actual hit depth) in the scene being rendered.
  showHands(visible){
    const {ctx,overlay,xrRoots}=this;
    if(!visible){
      for(const [root,parent] of xrRoots)if(root.parent===overlay)parent.add(root);
      xrRoots.clear();return;
    }
    const studio=ctx.studio;
    for(const root of [ctx.cameraRig,studio?.wristConsole?.group,studio?.immersiveMenu?.handLauncher?.mesh]){
      // In Studio the camera rig is a sibling of the editor's content root.
      if(root?.parent && (root.parent===ctx.scene||root.parent===ctx.scene.parent)){
        xrRoots.set(root,root.parent);overlay.add(root);
      }
    }
  }
  releaseMovie(){
    if(this.movie)movies.release(this.movie);
    this.movie=null;this.resumeMovie=false;this.nav.ui.setVideo(null);
  }
  tick(){
    if(this.movie){
      const v=this.movie,audio=this.nav.mixer;
      const paused=document.hidden||!this.view||!!this.nav.ui.cards.point;
      if(paused&&!v.paused){this.resumeMovie=true;v.pause();}
      else if(!paused&&this.resumeMovie){this.resumeMovie=false;v.play().catch(()=>{});}
      const gain=audio?.muted?0:audio?.volume??1;
      if(v.volume!==gain)v.volume=gain;
    }
    this.showHands(!!this.view&&this.ctx.vrMode);
    this.nav.tick();
    if(this.view)this.photo.position.copy(this.nav.group.position);
  }

  close() {
    ++this.serial;
    this.loading=false;
    this.request?.abort();this.request=null;
    if(this.group){this.group.following=false;this.group.leading=false;}
    this.showHands(false);this.nav.hide();
    if(!this.overlay)return;
    if(this.savedCamera&&!this.ctx.vrMode)this.ctx.camera.quaternion.copy(this.savedCamera);
    this.savedCamera=null;
    this.releaseSurface();
    this.overlay=null;
  }

  dispose() {
    this.viewer?.close();this.scanButton.remove();this.close();this.open.remove();this.nav.dispose();
  }
}
