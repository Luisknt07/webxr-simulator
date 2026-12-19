import * as THREE from 'three';
import {museumTour} from './TourStops.js';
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
    this.xrRoots=new Map();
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
      if(!portal||!this.portal||this.version!==editor.projectGeneration)this.close();
      this.room=room;this.version=editor.projectGeneration;
      this.stops=stops;this.portal=portal;
      this.autoStart=!!stops;
      if(portal)this.nav.show(museumTour,index);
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
        this.overlay.add(new THREE.HemisphereLight(0xffffff,0xc4d5d6,1.2));
      }
      const {photo}=this;
      photo.material.map?.dispose();
      photo.material.map=texture;
      if(!this.nav.active)this.savedCamera=this.ctx.camera.quaternion.clone();
      this.nav.show(stops,index,this.overlay,photo);
    } catch(error) {
      if(serial===this.serial)throw Error('No se pudo abrir «'+stop.title+'». '+error.message);
    } finally {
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
  tick(){
    this.showHands(!!this.view&&this.ctx.vrMode);
    this.nav.tick();
    if(this.view)this.photo.position.copy(this.nav.group.position);
  }

  close() {
    ++this.serial;
    this.loading=false;
    this.showHands(false);this.nav.hide();
    if(!this.overlay)return;
    if(this.savedCamera&&!this.ctx.vrMode)this.ctx.camera.quaternion.copy(this.savedCamera);
    this.savedCamera=null;
    this.photo.material.map?.dispose();
    this.photo.geometry.dispose();this.photo.material.dispose();
    this.overlay=this.photo=null;
  }

  dispose() {
    this.close();this.open.remove();this.nav.dispose();
  }
}
