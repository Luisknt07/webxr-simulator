import * as THREE from 'three';
import keyboard from '../../../navigation-ui/spatial-keyboard.cjs';
import spatialPanel from '../../../render-three/src/SpatialPanel.cjs';

const {width,height,worldWidth}=keyboard.addressPanel;

export default class WorkshopMonitorAddress {
  constructor(workshop) {
    this.workshop=workshop;
    this.hovers=new Map();
  }

  open(item, surface, note=false) {
    if (!surface) return;
    if (this.id===item.id && this.mesh) {
      keyboard.placeAddressPanel(this.mesh,this.workshop.ctx);
      return;
    }
    this.close();
    const canvas=this.workshop.dom.createElement('canvas');
    canvas.width=width;
    canvas.height=height;
    this.drawing=canvas.getContext('2d');
    if (!this.drawing) return;
    this.id=item.id;
    this.note=note;
    this.value=note?this.workshop.note?.label || '':'';
    this.cursor=this.value.length;
    this.shift=false;
    this.mode='letters';
    this.texture=this.workshop.view.texture(canvas);
    this.texture.generateMipmaps=false;
    this.texture.minFilter=THREE.LinearFilter;
    const geometry=new THREE.PlaneBufferGeometry(worldWidth,worldWidth*height/width);
    this.mesh=new THREE.Mesh(geometry,spatialPanel.material(this.texture));
    this.mesh.name=note?'Texto de la nota':'Dirección del monitor';
    this.mesh.userData={workshopMonitorAddress:true,editorRuntimeHelper:true,editorNonCollidable:true};
    this.workshop.view.group.add(this.mesh);
    keyboard.placeAddressPanel(this.mesh,this.workshop.ctx);
    this.paint();
    this.workshop.syncControlTargets();
  }

  close() {
    this.operation=null;
    if(this.mesh){
      const mesh=this.mesh;
      this.mesh=null;
      mesh.visible=false;
      mesh.parent?.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.texture.dispose();
      this.workshop.syncControlTargets();
    }
    this.mesh=this.id=this.texture=this.drawing=null;
    this.error=null;
    this.value='';
    this.hovers.clear();
    this.regions=[];
  }

  region(hit) {
    if (!this.mesh || (hit?.actualObject || hit?.object)!==this.mesh || !hit.uv) return;
    const x=hit.uv.x*width,y=(1-hit.uv.y)*height;
    return this.regions.find(button=>x>=button.x&&x<=button.x+button.width&&y>=button.y&&y<=button.y+button.height);
  }

  hover(hit, controller) {
    if (!this.mesh) return;
    const key=this.region(hit)?.key;
    if (key===this.hovers.get(controller)) return;
    if (key) this.hovers.set(controller,key);
    else this.hovers.delete(controller);
    this.paint();
  }

  press(hit) {
    const button=this.region(hit);
    if (!button || button.disabled) return;
    if (button.key==='close') this.close();
    else this.key(button.value);
  }

  key(value) {
    this.error=null;
    if (value==='done') { this.apply(); return; }
    if (value==='shift') this.shift=!this.shift;
    else if (value==='symbols') this.mode=this.mode==='symbols'?'letters':'symbols';
    else {
      const insert=this.shift&&value.length===1?value.toUpperCase():value;
      Object.assign(this,keyboard.edit(this.value,this.cursor,insert,this.note?100:2048));
      if (value.length===1 && value.toUpperCase()!==value.toLowerCase()) this.shift=false;
    }
    this.paint();
  }

  async apply() {
    if (this.operation) return;
    const operation=this.operation={},id=this.id;
    this.error=null;
    this.paint();
    try {
      if(this.note){
        const w=this.workshop;
        w.noteText=this.value.trim();
        const editing=w.note?.boardId===id;
        if(editing)await w.editNote(w.note);
        if(this.operation!==operation)return;
        this.close();w.paletteBoard=null;
        w.studio.message(editing?'Nota actualizada.':'Toca la pizarra para situar una nota.');return;
      }
      await this.workshop.setAddress(id,this.value);
      if (this.operation!==operation) return;
      const item=this.workshop.items.find(item=>item.id===id);
      this.close();
      if (['youtube','website'].includes(item?.type)) this.workshop.studio.message('Para ver esta página en RV, comparte la pestaña en el monitor desde un PC.');
    } catch (error) {
      if (this.operation===operation) this.error=error.message;
    } finally {
      if (this.operation===operation) { this.operation=null; this.paint(); }
    }
  }

  paint() {
    this.regions=keyboard.paintAddress(this.drawing,{value:this.value,cursor:this.cursor,mode:this.mode,shift:this.shift,
      note:this.note,done:this.note?'Listo':'Abrir',busy:Boolean(this.operation),error:this.error,hovered:[...this.hovers.values()]});
    this.texture.needsUpdate=true;
  }
}
