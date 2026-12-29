import layers from '../shared/canvas-layers.cjs';

export default function mountLayers(panel,{add,button,range,pressed}){
  const w=panel.w,root=add(panel.panel,'section','sk-layers');
  const bar=add(root,'div','sk-row sk-layer-title');
  const toggle=button(bar,'Capas',()=>{body.hidden=!body.hidden;sync();},'layers',true);
  const title=add(toggle,'strong');
  const change=(...args)=>panel.run(()=>w.editLayer(...args));
  const set=(key,value)=>change('set',key,value);
  const plus=button(bar,'Nueva capa',()=>{body.hidden=false;return change('add');},'plus');
  const body=add(root,'div','sk-layer-body');body.hidden=true;
  const list=add(body,'div','sk-layer-list');
  const actions=add(body,'div','sk-row sk-layer-actions');
  const up=button(actions,'Subir capa',()=>change('up'),'up');
  const down=button(actions,'Bajar capa',()=>change('down'),'down');
  button(actions,'Duplicar capa',()=>change('duplicate'),'duplicate');
  const rename=button(actions,'Cambiar nombre',()=>{
    nameRow.hidden=false;name.value=w.activeLayer().name;name.focus();name.select();
  },'pencil');
  const remove=button(actions,'Eliminar capa',()=>change('remove'),'trash');
  const nameRow=add(body,'div','sk-row sk-layer-name');nameRow.hidden=true;
  const name=add(nameRow,'input');name.maxLength=48;name.setAttribute('aria-label','Nombre de capa');
  const save=()=>{if(name.value.trim()){nameRow.hidden=true;return set('name',name.value.trim());}};
  button(nameRow,'Aplicar nombre',save,'check');
  button(nameRow,'Cancelar nombre',()=>{nameRow.hidden=true;rename.focus();},'close');
  name.onkeydown=e=>{
    if(e.key==='Enter'){e.preventDefault();save();}
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();nameRow.hidden=true;rename.focus();}
  };
  const blend=add(add(body,'label','sk-select','Fusión'),'select');
  blend.setAttribute('aria-label','Fusión de capa');
  for(const [key,text] of Object.entries(layers.blends))add(blend,'option','',text).value=key;
  blend.onchange=()=>set('blend',blend.value);
  const opacity=range(body,'Opacidad de capa',0,100,1,n=>{
    opacity(n,' %');
    w.view.previewOpacity(w.selected(),w.activeLayer().id,n/100);
  });
  const slider=body.querySelector('input[type=range]');
  slider.onchange=()=>set('opacity',Number(slider.value)/100);
  slider.onpointercancel=()=>{w.view.previewOpacity(w.selected(),w.activeLayer().id,w.activeLayer().opacity);sync();};
  const header=add(body,'div','sk-mask-title','Máscara de capa');
  const maskRow=add(body,'div','sk-row sk-tabs');
  const maskButtons=[['','Pintar'],['hide','Ocultar'],['reveal','Recuperar']].map(([mode,label])=>
    [mode,button(maskRow,label,()=>w.setLayerMask(mode))]);
  const tools=add(body,'div','sk-row sk-mask-actions');
  const active=button(tools,'Aplicar máscara',()=>set('maskEnabled',!w.activeLayer().maskEnabled));
  const invert=button(tools,'Invertir',()=>set('inverted',!w.activeLayer().inverted));
  const clear=button(tools,'Restablecer máscara',()=>change('clearMask'),'undo');
  const hint=add(body,'div','sk-hint');
  let previous='',signature='';
  function sync(hidden=false,expand=false){
    if(expand)body.hidden=false;
    const board=w.selected(),layer=w.activeLayer(board);
    root.hidden=hidden||!layer;
    if(root.hidden)return;
    const stack=layers.stack(board),index=stack.indexOf(layer);
    const mode=w.maskTool?.mode||'';
    const percent=Math.round(layer.opacity*100);
    const state=layer.locked?'Bloqueada':!layer.visible||!percent?'Oculta':mode==='hide'?'Ocultar':mode?'Recuperar':percent+' %';
    title.textContent=layer.name+' · '+state;
    toggle.setAttribute('aria-expanded',String(!body.hidden));
    plus.disabled=!!w.gesture;
    const key=board.id+'/'+layer.id;
    const changed=key!==previous;
    if(changed){previous=key;nameRow.hidden=true;}
    if(body.hidden)return;
    const masked=new Set(w.items.filter(s=>s.boardId===board.id&&s.mask).map(layers.channel));
    const manage=w.canClearBoard(board.id);
    actions.hidden=maskRow.hidden=header.hidden=!manage;
    blend.parentElement.hidden=slider.parentElement.hidden=!manage;
    if(!manage)nameRow.hidden=true;
    const next=JSON.stringify([key,stack,[...masked],manage]);
    if(signature!==next){
      signature=next;const scroll=list.scrollTop;list.replaceChildren();
      for(const l of stack.slice().reverse()){
        const row=add(list,'div','sk-row sk-layer-row');
        row.dataset.active=String(l===layer);
        const update=(k,v)=>change('set',k,v,l.id);
        const eye=button(row,(l.visible?'Ocultar ':'Mostrar ')+l.name,()=>update('visible',!l.visible),l.visible?'eye':'blind');
        eye.dataset.visible=String(l.visible);eye.disabled=!manage;
        const select=button(row,l.name,()=>w.chooseLayer(l.id));
        select.className='sk-choose-layer';pressed(select,l===layer);
        const preview=add(select,'canvas','sk-layer-preview');
        preview.width=64;preview.height=48;preview.setAttribute('aria-hidden','true');
        if(masked.has(l.id)||l.inverted){
          const badge=add(select,'i');badge.title=l.maskEnabled?'Con máscara':'Máscara en pausa';
          badge.dataset.enabled=String(l.maskEnabled);
        }
        add(select,'small','',Math.round(l.opacity*100)+' %');
        button(row,(l.locked?'Desbloquear ':'Bloquear ')+l.name,()=>update('locked',!l.locked),l.locked?'locked':'unlocked').disabled=!manage;
      }
      list.scrollTop=scroll;
      const selected=list.children[stack.length-1-index];
      if(changed&&(selected.offsetTop<scroll||selected.offsetTop+selected.offsetHeight>scroll+list.clientHeight))
        list.scrollTop=selected.offsetTop;
    }
    const sheet=w.view.nodes.get(board.id)?.node.userData.boardCanvas;
    const thumbs=w.view.stack?.canvas===sheet?w.view.stack?.previews:null;
    for(const [i,l] of stack.entries()){
      const dest=list.children[stack.length-1-i].querySelector('canvas');
      const src=!board.layers&&!masked.size?sheet:thumbs?.get(l.id)?.thumb;
      if(!src||!src.width||!src.height){dest.width=64;continue;}
      if(dest.source===src&&dest.stamp===thumbs?.get(l.id))continue;
      const scale=Math.min(64/board.size[0],48/board.size[1]);
      const a=board.size[0]*scale,b=board.size[1]*scale;
      const d=dest.getContext('2d');d.clearRect(0,0,64,48);
      d.drawImage(src,(64-a)/2,(48-b)/2,a,b);
      if(src!==sheet){dest.source=src;dest.stamp=thumbs.get(l.id);}
    }
    up.disabled=index===stack.length-1;down.disabled=index===0;
    remove.disabled=layer.locked||stack.length===1;
    blend.value=layer.blend;opacity(percent,' %');
    const has=masked.has(layer.id)||layer.inverted;
    const blocked=layer.locked||!layer.visible||!percent;
    for(const [key,el] of maskButtons){
      pressed(el,key===mode&&(!w.erasing||!!key));
      el.disabled=!!key&&(blocked||!layer.maskEnabled);
    }
    tools.hidden=!manage||!has&&layer.maskEnabled;
    pressed(active,layer.maskEnabled);pressed(invert,layer.inverted);
    clear.disabled=layer.locked;invert.disabled=layer.locked;
    header.textContent=layer.maskEnabled?'Máscara de capa':'Máscara en pausa';
    hint.textContent=!manage?'Puedes pintar y crear capas. El anfitrión o el autor del lienzo gestionan las máscaras y el orden.':blocked?'Haz visible la capa y desbloquéala para editarla.':
      mode?'Frota el lienzo. Ajusta el diámetro con 1 y 2. Pulsa Pintar para volver al color.':
      'Ocultar y Recuperar conservan la pintura original.';
  }
  return sync;
}
