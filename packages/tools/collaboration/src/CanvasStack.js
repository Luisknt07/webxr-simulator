import layers from '../shared/canvas-layers.cjs';
import {rubMask} from './SketchRender.js';

// Keep transparent colour and the visibility mask separate. An eraser
// removes only colour underneath it. A mask affects the whole layer,
// including paint added after the mask was drawn.
export default class CanvasStack {
  constructor(view){
    this.view=view;
    this.cache=new Map();
    this.previews=new Map();
  }
  preview(layer,output,ink,masks,size){
    const previous=this.previews.get(layer.id);
    if(previous?.ink===ink&&previous.inverted===layer.inverted&&previous.enabled===layer.maskEnabled&&
      previous.masks.length===masks.length&&masks.every((s,i)=>s===previous.masks[i]))return;
    const thumb=previous?.thumb||this.view.dom.createElement('canvas');
    const scale=64/Math.max(...size);
    thumb.width=Math.round(size[0]*scale);thumb.height=Math.round(size[1]*scale);
    const small=thumb.getContext('2d');
    small.imageSmoothingQuality='high';
    small.drawImage(output.canvas,0,0,thumb.width,thumb.height);
    this.previews.set(layer.id,{thumb,ink,masks,inverted:layer.inverted,enabled:layer.maskEnabled});
  }
  context(canvas,w,h){
    const surface=this.view.dom.createElement('canvas');
    surface.width=canvas.width;surface.height=canvas.height;
    const d=surface.getContext('2d',{willReadFrequently:true});
    d.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    return d;
  }
  render(item,d,strokes,w,h,live){
    const view=this.view,canvas=d.canvas;
    if(this.canvas!==canvas){
      this.cache.clear();this.previews.clear();this.canvas=canvas;this.matte=this.copy=this.underlay=null;
    }
    // Cap the cache by pixels, not the number of editable layers.
    // Large PNG exports reuse one working sheet.
    const limit=canvas.isArtwork?Math.max(1,Math.floor(12582912/(canvas.width*canvas.height))):1;
    const stack=layers.stack(item);
    const buckets=new Map(stack.map(layer=>[layer.id,{ink:[],masks:[]}]));
    for(const s of strokes){
      const list=buckets.get(layers.channel(s));
      if(list)(s.mask?list.masks:list.ink).push(s);
    }
    for(const id of this.cache.keys())if(!buckets.has(id))this.cache.delete(id);
    for(const id of this.previews.keys())if(!buckets.get(id)?.ink.length)this.previews.delete(id);
    // On large works cache the composite below the active layer. Thousands
    // of unchanged background strokes should not replay on every pointer move.
    const active=canvas.isArtwork&&(live?layers.channel(live):view.workshop.activeLayer(item)?.id);
    const split=active&&stack.length>limit?stack.findIndex(l=>l.id===active):0;
    let backdrop,reuse=false;
    if(split>0){
      const lower=stack.slice(0,split),ids=new Set(lower.map(l=>l.id));
      const marks=strokes.filter(s=>ids.has(layers.channel(s)));
      const key=JSON.stringify(lower),old=this.underlay;
      reuse=old?.key===key&&marks.length===old.marks.length&&marks.every((s,i)=>s===old.marks[i]);
      backdrop=this.underlay={key,marks,ctx:old?.ctx||this.context(canvas,w,h)};
    }else this.underlay=null;
    if(reuse){
      d.save();d.setTransform(1,0,0,1,0,0);d.drawImage(backdrop.ctx.canvas,0,0);d.restore();
    }else view.ground(item,d,w,h);
    for(const [index,layer] of stack.entries()){
      if(reuse&&index<split)continue;
      if(!reuse&&backdrop&&index===split){
        const bg=backdrop.ctx;
        bg.save();bg.setTransform(1,0,0,1,0,0);bg.drawImage(canvas,0,0);bg.restore();
      }
      if(!layer.visible||!layer.opacity)continue;
      const {ink,masks}=buckets.get(layer.id);
      const editing=live&&layers.channel(live)===layer.id;
      if(!ink.length&&(!editing||live.mask))continue;
      // Preserve the woven ground and blending of pre-layer paintings.
      const paper=index===0&&layer.id==='base'&&layer.blend==='normal';
      const sheet=paper?item:{...item,transparentInk:true};
      let entry=this.cache.get(layer.id);
      if(!entry){
        if(this.cache.size>=limit){
          // Reuse the overflow sheet instead of evicting every cached layer
          // in sequence when a large stack exceeds the working pixel budget.
          const ids=[...this.cache.keys()];
          const id=ids.reverse().find(id=>id!==active)??ids[0];
          entry={ctx:this.cache.get(id).ctx};this.cache.delete(id);
        }else entry={ctx:this.context(canvas,w,h)};
      }
      this.cache.delete(layer.id);this.cache.set(layer.id,entry);
      const ctx=entry.ctx,old=entry.ink;
      const same=entry.paper===paper&&old&&old.length<=ink.length&&old.every((s,i)=>s===ink[i]);
      if(!same||old.length!==ink.length){
        const more=same&&ink.slice(old.length);
        if(same&&!entry.notes&&!more.some((s,i)=>s.brush==='eraser'&&(view.studio.room||s.inkAuthor)||s.strokeGroup&&s.strokeGroup===ink[old.length+i-1]?.strokeGroup)){
          for(const s of more)view.paintMark(sheet,ctx,s,w,h);
        }else view.paintFlat(sheet,ctx,ink,w,h);
        entry.ink=ink;entry.paper=paper;entry.notes=ink.some(s=>s.shape==='note');
      }
      if(editing&&live.mask)masks.push(live);
      const masked=layer.maskEnabled&&(layer.inverted||masks.length);
      let output=ctx;
      if(editing&&!live.mask||masked){
        output=this.copy ||= this.context(canvas,w,h);
        output.save();output.setTransform(1,0,0,1,0,0);
        output.globalCompositeOperation='copy';output.drawImage(ctx.canvas,0,0);output.restore();
        if(editing&&!live.mask){
          if(entry.notes||live.shape==='note'||live.partSaved||live.brush==='eraser'&&view.studio.room){
            view.paintFlat(sheet,output,[...ink,live],w,h);
          }else view.paintMark(sheet,output,live,w,h,ctx);
        }
        if(masked){
          const matte=this.matte ||= this.context(canvas,w,h);
          matte.save();matte.fillStyle='#000';matte.fillRect(0,0,w,h);
          for(const mask of masks){
            matte.globalCompositeOperation=mask.mask==='hide'?'destination-out':'source-over';
            rubMask(matte,mask,w,h,item.size);
          }
          matte.restore();
          output.save();output.setTransform(1,0,0,1,0,0);
          output.globalCompositeOperation=layer.inverted?'destination-out':'destination-in';
          output.drawImage(matte.canvas,0,0);output.restore();
        }
      }
      if(!live&&canvas.isArtwork)this.preview(layer,output,entry.ink,masks,item.size);
      d.save();d.setTransform(1,0,0,1,0,0);
      d.globalCompositeOperation=layer.blend==='normal'?'source-over':layer.blend;
      d.globalAlpha=layer.opacity;
      d.drawImage(output.canvas,0,0);d.restore();
    }
  }
}
