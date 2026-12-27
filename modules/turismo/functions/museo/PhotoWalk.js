import * as THREE from 'three';
import samples from '../../../../packages/project-model/shared/tour-samples.cjs';
import {loadPanorama,panoramaSphere} from '../../../../packages/render-three/src/PanoramaTexture.js';

// The public example and authored tours share navigation, XR, color space,
// arrival angles and transition logic. Never put example stops in the gallery.
export class PhotoWalk {
  constructor(ctx){
    this.ctx=ctx;this.stops=samples.route().map(({asset,...stop})=>({...stop,gallery:stop.id}));this.serial=0;
  }
  async visit(index){
    const {ctx}=this,nav=ctx.panoramaTour,serial=++this.serial;
    const texture=await loadPanorama(samples.url(samples.photos[index]),ctx.renderer);
    if(this.serial!==serial){texture.dispose();return;}
    if(this.scene)await nav.cover();
    if(this.serial!==serial){texture.dispose();return;}
    if(!this.scene){
      this.scene=new THREE.Scene();
      this.photo=panoramaSphere();this.scene.add(this.photo);
      this.scene.add(new THREE.HemisphereLight(0xffffff,0xc4d5d6,1.2));
      this.home=ctx.camera.quaternion.clone();
      ctx.input.reset();
    }
    this.photo.material.map?.dispose();
    this.photo.material.map=texture;
    nav.show(this.stops,index,this.scene,this.photo);
    if(index===0)nav.setZoom(nav.homeZoom*.88);
    this.tick();
  }
  tick(){
    if(!this.scene)return;
    const {ctx}=this;
    if(ctx.vrMode&&ctx.cameraRig.parent===ctx.scene)this.scene.add(ctx.cameraRig);
    if(!ctx.vrMode&&ctx.cameraRig.parent===this.scene)ctx.scene.add(ctx.cameraRig);
    this.photo.position.copy(ctx.panoramaTour.group.position);
  }
  close(){
    ++this.serial;
    if(!this.scene)return;
    const {ctx}=this;
    if(ctx.cameraRig.parent===this.scene)ctx.scene.add(ctx.cameraRig);
    if(!ctx.vrMode)ctx.camera.quaternion.copy(this.home);
    ctx.panoramaTour.hide();ctx.input.reset();
    this.photo.material.map?.dispose();this.photo.material.dispose();this.photo.geometry.dispose();
    this.scene=this.photo=null;
  }
}
