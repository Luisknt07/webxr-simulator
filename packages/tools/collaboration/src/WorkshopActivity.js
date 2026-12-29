// A portal chooses tools; the workshop remains the only owner of strokes,
// permissions, local drafts, shared boards and exported copies.
export async function openArtActivity(w,item,isCurrent=()=>true) {
  w.syncContext();
  await w.queue;
  if(!isCurrent())return;
  if(!w.sketchEnabled || !w.editable)throw Error('Esta sesión no permite editar obras.');
  if(item.tool==='surface'){
    w.setMode('pen3d');
    w.setSurfaceMode(true);
    w.shape='free';
  }else if(item.tool==='canvas'||item.tool==='study'){
    const format=item.format||'landscape';
    const existing=w.items.find(row=>row.canvasFormat===format && row.label===item.label);
    if(existing)w.art.focus(existing.id);
    else if(item.tool==='study')await w.art.openStudy();
    else await w.art.create(format,item.label);
  }else throw Error('Ejercicio de arte no disponible.');
  if(!isCurrent())return;
  w.setBrush(item.brush);
  if(w.ctx.vrMode)w.xrTools?.open('sketch');
  else if(w.sketchPanel){
    const panel=w.sketchPanel;
    if(panel.dom.defaultView?.matchMedia?.('(pointer: coarse), (max-width: 750px)').matches){
      panel.expanded=false;
      panel.sync();
    }else panel.open();
  }
}
