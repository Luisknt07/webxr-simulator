// A deck remains private to this browser until the presenter starts broadcasting.
export const blankSlide=()=>({title:'',body:'',image:''});

export function readSlides(text){
  const data=JSON.parse(text);
  if(data?.format!=='smarttwin.slides.1'||!Array.isArray(data.slides)||!data.slides.length)throw Error('Archivo de presentación no válido.');
  return data.slides.map(({title,body,image})=>{
    if(typeof title!=='string'||typeof body!=='string'||typeof image!=='string'||title.length>90||body.length>450||
      image&&!/^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(image))throw Error('Revisa el texto o las imágenes de las diapositivas.');
    return {title,body,image};
  });
}
export const serialize=slides=>JSON.stringify({format:'smarttwin.slides.1',slides});

function lines(g,text,x,y,width,height,size,bold){
  if(!text)return;
  let rows;
  do{
    g.font=(bold?'700 ':'400 ')+size+'px "Segoe UI",Arial,sans-serif';
    rows=[];
    for(const p of text.trim().split(/\n+/).slice(0,12)){
      let line='';
      for(const word of p.trim().split(/\s+/)){
        if(line && g.measureText(line+' '+word).width>width){rows.push(line);line='';}
        line+= (line?' ':'')+word;
      }
      rows.push(line);
    }
    if(rows.length*size*1.25<=height)break;
    size-=2;
  }while(size>18);
  const step=Math.min(size*1.25,height/rows.length);
  rows.forEach((row,i)=>g.fillText(row,x,y+step*i,width));
}

// The WebXR texture, live video and editing preview use the same composition.
// An image-only slide is letterboxed, never cropped (e.g. exported PowerPoint).
const painters=new WeakMap();
export function paintSlide(canvas,slide,index,count,refresh){
  const g=canvas.getContext('2d'),stamp={};
  painters.set(canvas,stamp);
  const full=slide.image&&!slide.title&&!slide.body;
  function draw(photo){
    if(painters.get(canvas)!==stamp)return;
    g.setTransform(canvas.width/1600,0,0,canvas.height/900,0,0);
    const bg=g.createLinearGradient(0,0,1600,900);
    bg.addColorStop(0,'#142e42');bg.addColorStop(1,'#04191f');
    g.fillStyle=bg;g.fillRect(0,0,1600,900);
    if(!full){
      g.textBaseline='top';g.textAlign='left';g.fillStyle='#85efd5';g.font='600 29px "Segoe UI",Arial';
      g.fillText('SMART-TWIN     /     PRESENTACIÓN',96,78);
      g.fillRect(96,168,100,9);
      const w=slide.image?644:1400;
      g.fillStyle='#f7fbfc';
      lines(g,slide.title,96,226,w,slide.body?211:480,slide.image?72:86,true);
      g.fillStyle='#ccdfeb';
      lines(g,slide.body,96,slide.title?463:223,w,slide.title?292:508,46,false);
      g.fillStyle='#324954';g.fillRect(96,818,1190,6);
      g.fillStyle='#85efd5';g.fillRect(96,818,1190*(index+1)/count,6);
      g.font='600 34px "Segoe UI",Arial';g.textAlign='right';g.fillText((index+1)+'  /  '+count,1504,796);
    }
    if(photo){
      const w=full?1600:706,h=full?900:650,scale=Math.min(w/photo.width,h/photo.height);
      const a=photo.width*scale,b=photo.height*scale;
      g.drawImage(photo,(full?800:1151)-a/2,(full?450:425)-b/2,a,b);
    }
    refresh?.();
  }
  draw();
  if(slide.image){
    const img=canvas.ownerDocument.createElement('img');
    img.onload=()=>draw(img);
    img.src=slide.image;
  }
}

async function resize(file,dom){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Elige una imagen JPG, PNG o WebP.');
  const img=dom.createElement('img'),url=URL.createObjectURL(file);
  try{
    img.src=url;await img.decode();
    const c=dom.createElement('canvas'),k=Math.min(1,1920/img.width,1080/img.height);
    c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    return c.toDataURL('image/jpeg',.91);
  }finally{URL.revokeObjectURL(url);}
}

const css=`
dialog.st-deck{box-sizing:border-box;width:min(890px,94vw);max-height:92dvh;overflow:auto;margin:auto;padding:24px;background:#0e2935;color:#eefafa;border:1px solid #47717a;border-radius:20px;font:15px/1.45 "Segoe UI",Arial;box-shadow:0 22px 90px #0008}
dialog.st-deck::backdrop{background:#05171fcc;backdrop-filter:blur(4px)}
.st-deck .line{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:10px 0}
.st-deck h2{font-size:22px;margin:0 auto 0 0;color:#fff}
.st-deck p{color:#bfd8dd;margin:8px 0}
.st-deck :is(button,select,input,textarea){padding:9px 12px;border:1px solid #50757d;border-radius:9px;background:#173b48;color:#fff;font:inherit;min-height:42px;box-sizing:border-box}
.st-deck button{cursor:pointer;font-weight:600}
.st-deck :is(button:hover,button.em){color:#092331;background:#99edd7;border-color:#99edd7}
.st-deck button:disabled{opacity:.46;cursor:default}
.st-deck :focus-visible{outline:3px solid #ffd183;outline-offset:2px}
.st-deck label{display:block;font-weight:600}
.st-deck input,.st-deck textarea{display:block;margin:4px 0 10px;width:100%;background:#081e29}
.st-deck textarea{min-height:120px;resize:vertical}
.st-deck .pane{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:20px;margin:18px 0}
.st-deck canvas{position:static;display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:10px;box-shadow:0 0 0 1px #54717b}
.st-deck .notice{color:#ffcf89}
.st-deck .end{border-top:1px solid #31535d;padding-top:16px;margin-bottom:0}
.st-deck .em{margin-left:auto}
.st-deck [hidden]{display:none}
@media(max-width:690px){dialog.st-deck{padding:14px}.st-deck .pane{grid-template-columns:1fr;gap:10px}.st-deck canvas{max-width:375px;margin:auto}}
`;

export function editPresentation(deck,web=false){
  const {studio,dom}=deck.view,{ctx}=studio;
  if(ctx.vrMode)return studio.message('Prepara las diapositivas o comparte una ventana desde el PC. En el visor puedes pasar las páginas y ver la pantalla de la sala.');
  if(deck.dialog)return;
  const add=(parent,tag,text,cls)=>{
    const el=dom.createElement(tag);parent.appendChild(el);
    if(text)el.textContent=text;
    if(cls)el.className=cls;
    return el;
  };
  const button=(parent,label,action,cls)=>{
    const b=add(parent,'button',label,cls);b.type='button';b.onclick=action;return b;
  };
  const dialog=deck.dialog=add(dom.body,'dialog',null,'st-deck');
  add(dialog,'style',css);
  dialog.setAttribute('aria-label',web?'Proyectar página web':'Editar presentación');
  const head=add(dialog,'div',null,'line');
  add(head,'h2',web?'Página web en la pizarra':'Editar presentación');
  button(head,'Cerrar',()=>dialog.close());
  function field(parent,label,tag,value,maxLength){
    const input=add(add(parent,'label',label),tag);
    input.maxLength=maxLength;input.value=value;return input;
  }
  if(web){
    const url=field(dialog,'Dirección HTTPS','input',deck.site?.url||'',2048);
    url.placeholder='https://…';url.autofocus=true;
    add(dialog,'p','Vista local para sitios que permiten integrarse. Para mostrar una web al grupo o en realidad virtual, comparte la pestaña desde tu PC.');
    const notice=add(dialog,'div',null,'notice');
    const open=()=>{
      try{deck.openWeb(url.value);dialog.close();}
      catch(e){notice.textContent=e.message;}
    };
    button(dialog,'Mostrar en la pizarra',open,'em');
    url.onkeydown=e=>{if(e.key==='Enter')open();};
  }else{
    let slides=deck.slides.map(s=>({...s})),i=deck.index;
    const nav=add(dialog,'div',null,'line');
    const prev=button(nav,'←',()=>show(i-1)),current=add(nav,'strong'),next=button(nav,'→',()=>show(i+1));
    prev.setAttribute('aria-label','Anterior');next.setAttribute('aria-label','Siguiente');
    button(nav,'+ Nueva',()=>{slides.splice(i+1,0,blankSlide());show(i+1);});
    button(nav,'Duplicar',()=>{slides.splice(i+1,0,{...slides[i]});show(i+1);});
    const move=delta=>{
      const [slide]=slides.splice(i,1);slides.splice(i+delta,0,slide);show(i+delta);
    };
    const earlier=button(nav,'Mover ←',()=>move(-1)),later=button(nav,'Mover →',()=>move(1));
    button(nav,'Quitar',()=>{slides.splice(i,1);if(!slides.length)slides.push(blankSlide());show(Math.min(i,slides.length-1));});
    const pane=add(dialog,'div',null,'pane'),left=add(pane,'div'),right=add(pane,'div');
    const preview=add(left,'canvas');preview.width=960;preview.height=540;
    const text=field(right,'Título','input','',90),body=field(right,'Contenido','textarea','',450);
    body.rows=5;
    const pictures=add(left,'div',null,'line');
    const clear=button(pictures,'Quitar imagen',()=>{slides[i].image='';show(i);});
    const notice=add(dialog,'div',null,'notice');notice.setAttribute('role','status');
    const end=add(dialog,'div',null,'line end');
    function show(at){
      i=at;const slide=slides[i];
      current.textContent=(i+1)+' de '+slides.length;
      prev.disabled=earlier.disabled=i===0;next.disabled=later.disabled=i===slides.length-1;
      text.value=slide.title;body.value=slide.body;clear.hidden=!slide.image;
      paintSlide(preview,slide,i,slides.length);
    }
    text.oninput=body.oninput=()=>{
      Object.assign(slides[i],{title:text.value,body:body.value});
      paintSlide(preview,slides[i],i,slides.length);
    };
    function picker(row,label,accept,multiple,importFiles){
      const input=add(dialog,'input');input.type='file';input.hidden=true;input.accept=accept;input.multiple=multiple;
      input.onchange=async()=>{
        if(!input.files.length)return;
        const files=Array.from(input.files);input.value='';
        pane.inert=nav.inert=end.inert=true;notice.textContent='Preparando…';
        try{await importFiles(files);notice.textContent='';}
        catch(e){notice.textContent='No se pudo importar. '+e.message;}
        finally{pane.inert=nav.inert=end.inert=false;}
      };
      button(row,label,()=>input.click());
    }
    const formats='image/png,image/jpeg,image/webp';
    picker(pictures,'Añadir imagen',formats,false,async([file])=>{slides[i].image=await resize(file,dom);show(i);});
    picker(pictures,'Importar imágenes',formats,true,async files=>{
      const pages=[];
      for(const file of files){if(!dialog.open)return;pages.push({...blankSlide(),image:await resize(file,dom)});}
      const at=slides.length===1&&!Object.values(slides[0]).some(Boolean)?0:i+1;
      slides.splice(at,at===0?1:0,...pages);show(at);
    });
    add(left,'p','Cada imagen importada crea una página. Para PowerPoint, exporta las diapositivas como imágenes o usa Compartir para proyectar la ventana.');
    picker(end,'Abrir archivo','.json',false,async([file])=>{slides=readSlides(await file.text());show(0);});
    button(end,'Descargar copia',()=>{
      const a=dom.createElement('a');a.download='presentacion.smarttwin.json';
      a.href=URL.createObjectURL(new Blob([serialize(slides)],{type:'application/json'}));a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),15000);
    });
    if(deck.active)add(right,'p','La proyección sigue activa. El grupo verá los cambios cuando guardes.','notice');
    button(end,deck.active?'Guardar y proyectar':'Guardar y mostrar',()=>{deck.save(slides,i);dialog.close();},'em');
    show(i);
  }
  ctx.desktopLook?.unlock?.();studio.editor.hooks?.unlock?.();ctx.input?.reset?.();
  ctx.publicDialogOpen=true;
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.onclose=()=>{
    dialog.remove();deck.dialog=null;
    ctx.publicDialogOpen=!!dom.querySelector('dialog[open]');ctx.input?.reset?.();
  };
  dialog.showModal();
}
