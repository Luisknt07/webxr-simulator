// Guides are local overlays. Only the artist's marks enter the canvas,
// workshop messages, eyedropper, saved copies and exported artwork.
function diagram(root,mode){
  const svg='http://www.w3.org/2000/svg';
  const node=root.ownerDocument.createElementNS(svg,'svg');
  const landscape=mode==='perspective';
  node.setAttribute('viewBox',landscape?'0 0 600 400':'0 0 350 460');
  node.setAttribute('preserveAspectRatio',landscape?'none':'xMidYMid meet');
  const path=(d,style='')=>{
    const part=root.ownerDocument.createElementNS(svg,'path');
    part.setAttribute('d',d);part.setAttribute('class',style);node.appendChild(part);
    return part;
  };
  if(landscape){
    path('M0 158H600 M293 158a7 7 0 1 0 14 0a7 7 0 1 0 -14 0');
    for(const x of [-800,-250,-40,100,200,300,400,500,640,850,1400]){
      path('M'+x+' 400L300 158L'+(300+(300-x)*.66)+' 0','construction');
    }
    for(const y of [170,185,208,241,294,382])path('M0 '+y+'H600','construction');
  }else{
    path('M175 12V448 M30 224H320 M42 300H308 M62 344H288 M39 147H311 M64 78H286','construction');
    path('M175 30C76 30 36 113 48 212L61 290Q66 338 108 377Q144 414 175 414Q206 414 242 377Q284 338 289 290L302 212C314 113 274 30 175 30Z');
    path('M48 212Q18 196 37 260Q43 286 61 290M302 212Q332 196 313 260Q307 286 289 290');
    for(const x of [75,115,155,195,235,275])path('M'+x+' 205v38','construction');
    if(mode!=='structure'){
      for(const flip of [false,true]){
        const side=(d,style)=>{
          const p=path(d,style);
          if(flip)p.setAttribute('transform','translate(350 0) scale(-1 1)');
        };
        side('M77 201Q106 181 150 201 M87 224Q114 202 145 225Q117 240 87 224Z M108 217a9 9 0 1 0 16 0 M161 223Q161 252 148 284Q143 299 158 298 M154 295Q165 292 175 302');
        side('M129 343Q147 340 165 331L175 335M129 343Q153 340 175 345M129 343Q146 359 175 359');
        if(mode==='values'){
          side('M61 255L106 287L131 341L119 363L82 327Z M73 205Q95 167 152 195L158 220Q110 199 73 205Z M124 343Q144 369 175 365L175 377Q143 376 124 343Z','values');
        }
      }
      if(mode==='values')path('M175 30Q302 29 302 208L277 199Q256 117 189 129L165 88Z M175 211L200 268L216 291L176 310L157 302L185 287Z M288 253Q275 352 198 407L214 370L248 328Z','values');
    }
  }
  root.appendChild(node);
}

// Render the same construction paths as the flat sheet on a separate,
// non-interactive local texture. No guide pixels enter a stroke or snapshot.
export function guideTexture(dom,aspect,mode,mirror,photo){
  const c=dom.createElement('canvas');
  c.width=Math.round(1536*Math.min(1,aspect));c.height=Math.round(1536*Math.min(1,1/aspect));
  const d=c.getContext('2d'),w=c.width,h=c.height;
  if(photo){
    const ratio=Math.min(w/photo.width,h/photo.height),x=photo.width*ratio,y=photo.height*ratio;
    d.globalAlpha=.45;d.drawImage(photo,(w-x)/2,(h-y)/2,x,y);d.globalAlpha=1;
  }
  d.lineWidth=2.4;d.strokeStyle='#116b89';
  if(mode==='grid'||mode==='thirds'){
    const n=mode==='thirds'?3:10;
    d.beginPath();
    for(let i=1;i<n;i++){
      d.moveTo(w*i/n,0);d.lineTo(w*i/n,h);d.moveTo(0,h*i/n);d.lineTo(w,h*i/n);
    }
    d.stroke();
  }else if(mode){
    const root=dom.createElement('div');diagram(root,mode);
    const scale=Math.min(w/350,h/460);
    d.save();
    if(mode==='perspective')d.scale(w/600,h/400);
    else{d.translate((w-350*scale)/2,(h-460*scale)/2);d.scale(scale,scale);}
    for(const path of root.querySelectorAll('path')){
      d.save();
      if(path.hasAttribute('transform')){d.translate(350,0);d.scale(-1,1);}
      const p=new Path2D(path.getAttribute('d'));
      d.lineWidth=path.classList.contains('construction')?.65:1.1;
      if(path.classList.contains('values')){d.fillStyle='rgba(11,43,59,.46)';d.fill(p);}
      else d.stroke(p);
      d.restore();
    }
    d.restore();
  }
  if(mirror){d.fillStyle='#da4651';d.fillRect(w/2-1,0,2,h);}
  return c;
}

export default function mountGuides({w,bar,frame,guide,stage,add,button,pressed,range}){
  const guides=add(bar,'select','sk-guides');
  guides.setAttribute('aria-label','Guía de composición');
  for(const [id,label] of [['','Sin guía'],['structure','1 · Proporción'],['portrait','2 · Rostro'],['values','3 · Sombras'],['perspective','Perspectiva'],['thirds','Tercios'],['grid','Cuadrícula']]){
    add(guides,'option','',label).value=id;
  }
  const axis=add(frame,'div','sk-axis');
  const mirror=button(bar,'Espejo',()=>{
    w.mirror=!w.mirror;pressed(mirror,w.mirror);axis.hidden=!w.mirror;
  });
  mirror.title='Repetir cada nuevo trazo y borrado al otro lado del eje';
  pressed(mirror,false);axis.hidden=true;
  const photo=add(frame,'img','sk-reference');
  photo.alt='';photo.hidden=true;photo.draggable=false;frame.insertBefore(photo,guide);
  const settings=add(stage,'aside','sk-guide-settings');
  settings.hidden=true;
  const show=on=>{settings.hidden=!on;pressed(adjust,on);};
  const adjust=button(bar,'Referencia',()=>show(settings.hidden));
  const top=add(settings,'div','sk-guide-row');
  add(top,'strong','','Ayudas de dibujo');
  button(top,'Cerrar ayudas',()=>show(false),'close');
  const info=add(settings,'p');
  const opacity=range(settings,'Guía',0,100,1,n=>{guide.style.opacity=n/100;opacity(n,' %');});
  opacity(52,' %');guide.style.opacity=.52;
  const hints={
    structure:'Traza el óvalo y la mandíbula. Usa las divisiones de la línea de ojos para comparar las distancias.',
    portrait:'Dibuja un ojo con Espejo. Desactívalo para variar los párpados y la expresión.',
    values:'Practica luces y sombras con luz desde la izquierda. Prueba Sombra suave y después Veladura de color.',
    perspective:'Alinea las líneas de profundidad con el punto de fuga en el horizonte.'
  };
  guides.onchange=()=>{
    const mode=guides.value;
    guide.replaceChildren();guide.dataset.grid=mode;
    if(hints[mode])diagram(guide,mode);
    info.textContent=hints[mode]||'';info.hidden=!info.textContent;
    guides.blur();
    // Keep the lower half of the model visible on phones and narrow sheets.
    show(!!mode&&stage.clientWidth>=1000&&stage.clientHeight>=560);
  };
  info.hidden=true;
  const file=add(settings,'input');
  file.type='file';file.accept='image/png,image/jpeg,image/webp';file.hidden=true;
  const load=button(settings,'Cargar foto',()=>file.click(),'plus',true);
  const options=add(settings,'div');
  options.hidden=true;
  const grey=button(options,'Blanco y negro',()=>{
    const mono=grey.getAttribute('aria-pressed')!=='true';
    pressed(grey,mono);photo.style.filter=mono?'grayscale(1)':'';
  });
  for(const [label,prop,initial,low,high] of [['Foto','opacity',35,0,100],['Escala','scale',100,10,300],['Horizontal','left',0,-100,100],['Vertical','top',0,-100,100]]){
    const change=n=>{photo.style[prop]=prop==='opacity'?n/100:n+'%';set(n,' %');};
    const set=range(options,label,low,high,1,change);change(initial);
  }
  let url;
  const clear=()=>{
    if(url)URL.revokeObjectURL(url);
    url=null;photo.removeAttribute('src');photo.hidden=options.hidden=true;file.value='';
  };
  const status=add(settings,'small','','La foto y las guías solo se ven aquí. El espejo sí pinta en la obra.');
  button(options,'Usar en RV',()=>{
    const c=w.dom.createElement('canvas'),ratio=Math.min(1,1536/Math.max(photo.naturalWidth,photo.naturalHeight));
    c.width=Math.round(photo.naturalWidth*ratio);c.height=Math.round(photo.naturalHeight*ratio);
    c.getContext('2d').drawImage(photo,0,0,c.width,c.height);
    w.xrTools.reference=c;w.xrTools.photoVisible=true;
    status.textContent='Referencia privada lista. En RV, abre Sketch → Guías.';
  });
  button(options,'Quitar foto',()=>{clear();w.xrTools.reference=null;w.xrTools.photoVisible=false;});
  file.onchange=()=>{
    const source=file.files[0];
    if(!source)return;
    clear();
    if(!['image/png','image/jpeg','image/webp'].includes(source.type)){
      status.textContent='Elige una foto PNG, JPEG o WebP.';return;
    }
    photo.onload=()=>{photo.hidden=options.hidden=false;status.textContent='Referencia local. La foto y las guías quedan fuera del PNG.';};
    photo.onerror=()=>{clear();status.textContent='No se pudo abrir la foto.';};
    photo.src=url=URL.createObjectURL(source);
    load.blur();
  };
  return ()=>{photo.onload=photo.onerror=null;clear();w.mirror=false;};
}
