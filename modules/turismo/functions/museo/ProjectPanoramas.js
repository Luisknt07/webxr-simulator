import * as THREE from 'three';
import PanoramaTour from './PanoramaTour.js';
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
    this.aim=new THREE.Vector3();
  }

  get blocked() {
    const ctx=this.ctx;
    return !!(ctx.editor.active || ctx.editor.loadingProject || ctx.roomTransition || ctx.drivingVehicle ||
      ctx.workshopToolActive || ctx.studioMenuOpen || ctx.voicePanelOpen || ctx.assistantPanelOpen ||
      ctx.externalDevicePanelOpen || ctx.practiceReadingPanelOpen || ctx.facilityLayoutOpen);
  }

  get view() {return this.overlay && !this.blocked ? this.overlay : null;}

  sync() {
    const {ctx}=this,{editor}=ctx;
    const enabled=!editor.active && !editor.loadingProject && ctx.sceneFeatures?.tour360!==false;
    const room=enabled && editor.roomId;
    const stops=room && editor.document?.studio?.environments?.find(e=>e.roomId===room)?.tour360;
    const index=tour.gallery.findIndex(s=>s.id===room);
    const native=index>=0 && !stops && !ctx.studio.room && ctx.editorRoots[room]?.children[0];
    const portal=native && native.visible && nativeBehavior(native,'portal');
    if(room!==this.room || this.version!==editor.projectGeneration || this.stops!==stops || this.portal!==portal){
      this.close();
      this.room=room;this.version=editor.projectGeneration;
      this.stops=stops;this.portal=portal;
      this.autoStart=!!stops;
      if(portal)this.nav.show(tour.gallery,index);
    }
    if(this.autoStart && !this.blocked)this.start();
    const hidden=!stops || !!this.overlay || this.loading || this.blocked || ctx.vrMode;
    if(this.open.hidden!==hidden)this.open.hidden=hidden;
  }

  start() {
    if(!this.stops || this.blocked || this.loading || this.overlay)return;
    this.autoStart=false;
    this.load(0).catch(error=>this.notice(error.message));
  }

  async load(index) {
    const {stops}=this, stop=stops[index], library=this.ctx.editor.library;
    const entry=library.getEntry(stop.asset);
    if(!entry?.id || entry.kind!=='image' || !tour.supported(entry.name))throw Error('Falta la foto de «'+stop.title+'».');
    const serial=++this.serial;
    this.loading=true;
    try {
      const image=new Image();
      image.src=library.getURL(entry);
      await image.decode();
      if(serial!==this.serial)return;
      tour.checkSize(image.naturalWidth,image.naturalHeight);
      if(this.overlay)await this.nav.cover();
      if(serial!==this.serial)return;
      const texture=new THREE.Texture(image);
      texture.encoding=THREE.sRGBEncoding;
      texture.minFilter=THREE.LinearFilter;
      texture.generateMipmaps=false;
      texture.needsUpdate=true;
      if(!this.overlay){
        this.overlay=new THREE.Scene();
        const geometry=new THREE.SphereBufferGeometry(50,64,40);
        geometry.scale(-1,1,1);
        this.photo=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({toneMapped:false}));
        this.photo.frustumCulled=false;
        this.overlay.add(this.photo);
        this.pointers=[];
      }
      const {photo}=this;
      photo.material.map?.dispose();
      photo.material.map=texture;
      const heading=this.nav.bearing();
      // The midline of this inverted sphere is at -X. Centre the chosen
      // longitude on the current gaze without turning the user's head.
      photo.rotation.y=(stop.heading-90)*Math.PI/180-heading;
      this.nav.show(stops,index,this.overlay,heading);
    } catch(error) {
      if(serial===this.serial)throw Error('No se pudo abrir «'+stop.title+'». '+error.message);
    } finally {
      if(serial===this.serial)this.loading=false;
    }
  }

  tick() {
    this.nav.tick();
    if(!this.view)return;
    this.photo.position.copy(this.nav.group.position);
    // The real controllers belong to the room scene. Project a reticle for
    // each tracked ray in the photo scene, at the same depth as the buttons.
    const {ctx,pointers}=this;
    for(const point of pointers)point.visible=false;
    if(!ctx.vrMode)return;
    let i=0;
    for(const {controller,enabled} of ctx.raycontrol.controllers){
      if(!enabled || controller.userData.isDesktop || !controller.visible || controller.userData.xrRaySuppressed)continue;
      const ray=controller.getObjectByName('raycasterContext');
      if(!ray)continue;
      if(!pointers[i]){
        const dot=new THREE.Mesh(new THREE.SphereBufferGeometry(.015,10,8),
          new THREE.MeshBasicMaterial({color:0xc1ffea,depthTest:false,transparent:true}));
        dot.renderOrder=100;
        this.overlay.add(dot);pointers.push(dot);
      }
      const point=pointers[i++];
      point.visible=true;
      ray.getWorldPosition(point.position);
      point.position.addScaledVector(ray.getWorldDirection(this.aim),-2.45);
    }
  }

  close() {
    ++this.serial;
    this.loading=false;
    this.nav.hide();
    if(!this.overlay)return;
    this.photo.material.map?.dispose();
    for(const mesh of [this.photo,...this.pointers]){
      mesh.geometry.dispose();mesh.material.dispose();
    }
    this.overlay=this.photo=this.pointers=null;
  }

  dispose() {
    this.close();this.open.remove();this.nav.dispose();
  }
}
