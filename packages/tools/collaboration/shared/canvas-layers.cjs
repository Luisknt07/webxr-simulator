'use strict';

// A plain canvas has an implicit base. Only canvases edited with layers
// need extra metadata. The stack runs bottom to top, like the compositor.
const blends={normal:'Normal',multiply:'Multiplicar',screen:'Trama',overlay:'Superponer',
  'soft-light':'Luz suave','hard-light':'Luz fuerte',darken:'Oscurecer',lighten:'Aclarar',color:'Color',luminosity:'Luminosidad'};
const fresh=(id,name)=>({id,name,visible:true,locked:false,opacity:1,blend:'normal',maskEnabled:true,inverted:false});
const base=Object.freeze([Object.freeze(fresh('base','Capa 1'))]);
const stack=board=>board?.layers||base;
const channel=s=>s.layerId??'base';
const valid=id=>typeof id==='string'&&/^[\w-]{1,80}$/.test(id);
function validate(value){
  if(!Array.isArray(value)||!value.length)throw Error('El lienzo necesita al menos una capa.');
  const ids=new Set();
  return value.map(layer=>{
    if(!layer||!valid(layer.id)||ids.has(layer.id)||typeof layer.name!=='string'||!layer.name.trim()||layer.name.length>48||
      typeof layer.blend!=='string'||!Object.hasOwn(blends,layer.blend)||
      !Number.isFinite(layer.opacity)||layer.opacity<0||layer.opacity>1)throw Error('Capa no válida.');
    ids.add(layer.id);
    const out={id:layer.id,name:layer.name.trim(),opacity:layer.opacity,blend:layer.blend};
    for(const k of ['visible','locked','maskEnabled','inverted']){
      if(typeof layer[k]!=='boolean')throw Error('Estado de capa no válido.');
      out[k]=layer[k];
    }
    return out;
  });
}
function stroke(input,out){
  if(input.layerId!==undefined){
    if(!out.boardId||!valid(input.layerId))throw Error('Destino de pintura no válido.');
    out.layerId=input.layerId;
  }
  if(input.mask!==undefined){
    if(!out.layerId||out.brush!=='eraser'||!['hide','reveal'].includes(input.mask))throw Error('Máscara no válida.');
    out.mask=input.mask;
  }
}
function target(board,s,writing=false){
  if(!board?.canvasFormat){
    if(s.layerId||s.mask)throw Error('Elige un lienzo para usar capas.');
    return;
  }
  const layer=stack(board).find(l=>l.id===channel(s));
  if(!layer)throw Error('La capa ya no existe.');
  if(!writing)return;
  if(layer.locked)throw Error('Desbloquea la capa para editarla.');
  if(!layer.visible||!layer.opacity)throw Error('Haz visible la capa antes de pintar.');
  if(s.mask&&!layer.maskEnabled)throw Error('Activa la máscara antes de retocarla.');
}
function edit(items,board,data,uuid){
  if(!board?.canvasFormat)throw Error('Elige un lienzo para usar capas.');
  const layers=stack(board).slice(),i=layers.findIndex(l=>l.id===data.layer);
  if(i<0)throw Error('La capa ya no existe.');
  const src=layers[i],belongs=s=>s.boardId===board.id&&channel(s)===src.id;
  let selected=src.id;
  const op=data.op;
  if(src.locked&&(['remove','clearMask','clear'].includes(op)||op==='set'&&data.key==='inverted'))throw Error('Desbloquea la capa antes de editarla.');
  switch(op){
    case 'add':
    case 'duplicate':{
      selected=uuid();
      let number=layers.length+1;
      while(layers.some(l=>l.name==='Capa '+number))number++;
      const layer=op==='add'?fresh(selected,'Capa '+number):
        {...src,id:selected,name:src.name.slice(0,39)+' · copia',locked:false,visible:true};
      layers.splice(i+1,0,layer);
      if(op==='duplicate'){
        const groups=new Map();
        for(const s of items.filter(belongs)){
          const copy={...s,id:uuid(),layerId:selected,revision:1};
          if(s.strokeGroup){
            if(!groups.has(s.strokeGroup))groups.set(s.strokeGroup,uuid());
            copy.strokeGroup=groups.get(s.strokeGroup);
          }
          items.push(copy);
        }
      }
      break;
    }
    case 'remove':
      if(layers.length===1)throw Error('Conserva al menos una capa.');
      layers.splice(i,1);selected=layers[Math.max(0,i-1)].id;
      items=items.filter(s=>!belongs(s));break;
    case 'clearMask':
    case 'clear':
      items=items.filter(s=>!belongs(s)||(op==='clearMask'&&!s.mask));
      layers[i]={...src,inverted:false,maskEnabled:true};break;
    case 'up':
    case 'down':{
      const j=i+(op==='up'?1:-1);
      if(!layers[j])throw Error('La capa ya está en el extremo.');
      [layers[j],layers[i]]=[src,layers[j]];break;
    }
    case 'set':{
      if(!['name','opacity','visible','locked','blend','maskEnabled','inverted'].includes(data.key))throw Error('Ajuste de capa no válido.');
      if(layers.some(l=>l.id===data.active))selected=data.active;
      layers[i]={...src,[data.key]:data.value};break;
    }
    default:throw Error('Acción de capa no válida.');
  }
  const next={...board,layers:validate(layers),revision:board.revision+1};
  items[items.findIndex(s=>s.id===board.id)]=next;
  return {items,selected};
}
module.exports={blends,stack,channel,validate,stroke,target,edit};
