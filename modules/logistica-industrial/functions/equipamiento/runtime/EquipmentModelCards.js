import catalog from '../schema/equipmentDesign.cjs';
import {createIndustrialPrefab,disposeDetached} from '../../presentacion/runtime/IndustrialPrefabs.js';
import {equipmentPhoto} from '../../../practices/configurable/runtime/WarehouseProductPhoto.js';

export default class EquipmentModelCards {
  constructor(terminal) {
    this.terminal=terminal;
    this.photos=new Map();
  }
  card(label,model,record,config) {
    if(!model && !record)return null;
    const {use,where}=catalog.application(model);
    return {label,title:model?.title||record.object.name,use,where,model,record,config,
      key:record?.object.uuid||[model.id,config?.catalogueToolId,config?.tool,config?.reach,config?.rackLevels,config?.rackBays].join('/')};
  }
  photo(card) {
    if(this.photos.has(card.key))return this.photos.get(card.key);
    const t=this.terminal;
    if(!t.ctx.renderer?.readRenderTargetPixels || t.ctx.renderer.getContext().isContextLost())return null;
    let preview;
    try {
      // Capture on first display only. Installed equipment uses the actual scene mesh.
      let object=card.record?.object;
      if(!object){
        const model=card.model;
        if(model.operationLevel==='attachment'){
          preview=createIndustrialPrefab('robot','articulated-general',{catalogueToolId:model.id,tool:model.toolType});
          preview.traverse(node=>{if(node.userData.robotRig?.toolAssembly)object=node.userData.robotRig.toolAssembly;});
        }else{
          preview=createIndustrialPrefab(model.nativeKind,model.nativeVariant,card.config);
          object=preview;
        }
      }
      const canvas=object?equipmentPhoto(t,object):null;
      if(canvas) {
        if(this.photos.size>=24)this.photos.delete(this.photos.keys().next().value);
        this.photos.set(card.key,canvas);
      }
      return canvas;
    } catch(error) {
      if(!t.ctx.renderer.getContext().isContextLost()){
        this.photos.set(card.key,null);
        console.warn('Vista previa de equipo no disponible',card.model?.id||card.title,error.message);
      }
      return null;
    } finally {
      if(preview)disposeDetached([preview],t.ctx.scene||t.runtime.document.getRoot(t.manifest.roomId));
    }
  }
  render(cards) {
    const t=this.terminal,wrap=t.dom.createElement('li');
    wrap.className='wms-equipment-models';
    for(const card of cards) {
      const figure=t.dom.createElement('figure'),caption=t.dom.createElement('figcaption');
      figure.dataset.equipmentModel=card.model?.id||'installed';
      const canvas=this.photo(card);
      if(canvas) {
        // Each display owns its element, including comparisons of the same model.
        const image=t.dom.createElement('canvas');image.width=canvas.width;image.height=canvas.height;
        image.getContext('2d').drawImage(canvas,0,0);image.setAttribute('role','img');image.setAttribute('aria-label',card.title);
        figure.appendChild(image);
      }else{
        const missing=t.dom.createElement('span');missing.className='wms-preview-unavailable';missing.textContent='Vista previa no disponible';figure.appendChild(missing);
      }
      for(const [tag,value] of [['small',card.label],['strong',card.title],['span',card.use],['span',card.where]]) {
        if(value){const line=t.dom.createElement(tag);line.textContent=value;caption.appendChild(line);}
      }
      figure.appendChild(caption);wrap.appendChild(figure);
    }
    t.list.insertBefore(wrap,t.list.firstChild);
  }
  draw(ctx,cards) {
    for(const [i,card] of cards.entries()) {
      const x=24+i*432,photo=this.photo(card);
      if(photo)ctx.drawImage(photo,x,76,138,91);
      ctx.fillStyle='#83e4c4';ctx.font='bold 20px sans-serif';ctx.fillText(card.label,x+148,101,269);
      ctx.fillStyle='#fff';ctx.font='bold 23px sans-serif';ctx.fillText(card.title,x+148,139,269);
      ctx.font='20px sans-serif';
      if(card.use)ctx.fillText(card.use,x,189,417);
      if(card.where)ctx.fillText(card.where,x,215,417);
    }
  }
}
