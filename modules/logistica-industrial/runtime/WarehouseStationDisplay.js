import {createCargoVisual} from '../functions/flujo-materiales/runtime/ProductPrefabs.js';
import illustration from '../functions/presentacion/runtime/NativeTechnicalIllustration.js';
import spatialPanel from '../../../packages/render-three/src/SpatialPanel.cjs';

import supplies from '../functions/flujo-materiales/schema/packing-supplies.cjs';

const CARD_COUNT=3, IMAGE_LIMIT=18;
const IMAGE_BUDGET={faces:1200,sourceFaces:3600,maxMeshes:48};
const accent='#72d9ed', secondary='#bccee2';
const browses=key=>key.startsWith('provider:')||key.startsWith('receipt:')||key.startsWith('sku:')||key.startsWith('qty:')||['dest-line','dest-packing','sku-prev','sku-next','load-prev','load-next'].includes(key);
const sizes=[{label:'Compacto',scale:.85},{label:'Estándar',scale:1},{label:'Grande',scale:1.15}];
const finishes=[{label:'Azul',color:'#468ba7'},{label:'Ámbar',color:'#d8a441'},{label:'Verde',color:'#438e75'}];

function supplyVariant(sku,draft){
 const scale=sizes[draft.size].scale;
 const length=value=>Math.max(.05,Math.round(value*scale*1000)/1000);
 return {templateId:sku.templateId||sku.id,type:sku.type,color:draft.color,width:length(sku.width),depth:length(sku.depth),height:length(sku.height),
  mass:Math.max(.01,Math.round(sku.mass*scale**3*1000)/1000)};
}

function destination(entry,state,supply){
 const packing=Boolean(supply && (entry.config?.stationView==='packing' || (!entry.config?.stationView || entry.config.stationView==='general') && entry.packingMode));
 const catalog=packing?supply.catalog:state.catalog;
 const selection=packing?'packingSku':'receptionSku',quantity=packing?'packingQty':'receptionQty';
 const index=(entry[selection]||0)%catalog.length;
 return {packing,catalog,index,selection,quantity,sku:catalog[index],qty:entry[quantity]||(packing?1:4)};
}

function disposeProductPreview(object){
 const resources=new Set();
 object.traverse(node=>{
  if(node.geometry)resources.add(node.geometry);
  for(const material of [].concat(node.material||[])){
   resources.add(material);
   if(material.map&&!material.map.userData?.sharedIndustrialTexture)resources.add(material.map);
  }
 });
 resources.forEach(resource=>resource.dispose());
}

/** Station-specific purchasing and receiving actions use the native monitor controls. */
export default class WarehouseStationDisplay {
 constructor(operations,{canOperate=()=>true}={}){
  this.operations=operations;this.canOperate=canOperate;this.pageId='receiving';this.label='RECEPCIÓN';this.images=new Map();
 }
 matches(config){
  if(config.stationView==='packing')return config.targetId===this.operations.packingChallenge?.supplyRecord?.id;
  if(config.stationView==='receiving')return config.targetId===this.operations.refs().source?.id;
  return (!config.stationView||config.stationView==='general')&&config.targetId===this.operations.refs().source?.id;
 }
 labelFor(config){return config.stationView==='packing'?'ABASTECIMIENTO':this.label;}
 signature(){
  const supply=this.operations.packingChallenge?.supplyStatus();
  return [this.operations.version,this.canOperate(),supply?.queued,supply?.stock,supply?.tapeRemaining,supply?.catalog.length,supply?.purchases?.length];
 }
 step(delta){if(this.canOperate())this.operations.step(delta);}
 press(hmi,entry,key){
  if(!this.canOperate()&&!browses(key))return false;
  const o=this.operations,s=o.snapshot();
  const challenge=o.packingChallenge,supply=challenge?.supplyStatus();
  if(entry.config?.stationView==='packing'&&!supply)return false;
  const {packing,catalog,index,sku,qty,quantity,selection}=destination(entry,s,supply);
  if(!sku)return false;
  const selected=s.loads.find(load=>load.id===entry.receptionLoadId)||s.loads[0];
  if(key.startsWith('dest-')||key.startsWith('sku:')||key==='sku-prev'||key==='sku-next'){
   entry.supplyDraft=null;entry.supplyNotice='';
  }
  if(key==='dest-line'||key==='dest-packing'){
   if(['packing','receiving'].includes(entry.config?.stationView)||key==='dest-packing'&&!supply)return false;
   entry.packingMode=key==='dest-packing';
  }
  else if(key==='sku-prev'||key==='sku-next')entry[selection]=(index+(key==='sku-next'?1:-1)+catalog.length)%catalog.length;
  else if(key.startsWith('sku:')){
   const next=catalog.findIndex(item=>item.id===key.slice(4));
   if(next<0)return false;
   entry[selection]=next;
  }
  else if(key.startsWith('qty:'))entry[quantity]=Math.max(1,Math.min(16,qty+Number(key.slice(4))));
  else if(packing&&key.startsWith('provider:')){
   const provider=key.slice(9);
   if(!challenge.article(sku.id)?.offers.some(row=>row.supplierId===provider))return false;
   entry.supplierId=provider;
  }
  else if(packing&&key.startsWith('receipt:')){
   entry.receiptOffset=Math.max(0,Math.min(supply.purchases.length-1,(entry.receiptOffset||0)+Number(key.slice(8))));
  }
  else if(key==='prepare'){
   if(packing){
    if(!challenge.orderSupply(sku.id,qty,entry.supplierId))return false;
    entry.receiptOffset=0;
    entry.supplyNotice=qty+' × '+sku.name+' en la bandeja de la mesa.';
   }else o.createOrder(sku.id,qty);
  }
  else if(key==='refill-tape'&&packing){
   challenge.refillTape(entry.supplierId);entry.receiptOffset=0;entry.supplyNotice='Rollo nuevo colocado en el dispensador.';
  }
  else if(key==='authorize')o.authorize();
  else if(key==='pause')o.pauseReceiving();
  else if(key==='hold'){if(o.holdReceiving()===false)return false;}
  else if(key==='cancel'){
   const order=s.orders.find(row=>!row.cancelled&&row.admitted<row.quantity);
   if(order)o.cancelOrder(order.id);
  }
  else if(key==='new-sku'){
   if(packing){
    if(sku.type==='tote'||!supply.canCreate)return false;
    entry.supplyDraft={size:1,color:sku.color};
   }else{
    o.addProduct({templateId:sku.id,name:sku.name+' · nuevo SKU'});
    entry.receptionSku=o.catalog.length-1;
   }
  }
  else if(packing&&entry.supplyDraft&&(key.startsWith('size:')||key.startsWith('color:')||key==='save-sku'||key==='cancel-sku')){
   const draft=entry.supplyDraft;
   if(key.startsWith('size:')&&sizes[Number(key.slice(5))])draft.size=Number(key.slice(5));
   else if(key.startsWith('color:')&&finishes[Number(key.slice(6))])draft.color=finishes[Number(key.slice(6))].color;
   else if(key==='save-sku'){
    const created=challenge.createSupplyProduct(supplyVariant(sku,draft));
    entry[selection]=catalog.length;
    entry.supplyNotice=created.id+' creado. Elige la cantidad y envíala a la mesa.';
    entry.supplyDraft=null;
   }else if(key==='cancel-sku')entry.supplyDraft=null;
  }
  else if((key==='load-prev'||key==='load-next')&&selected){
   const at=s.loads.indexOf(selected)+(key==='load-next'?1:-1)+s.loads.length;
   entry.receptionLoadId=s.loads[at%s.loads.length].id;
  }
  else if(key==='inspect'&&selected)o.inspect(selected.id);
  else if(key==='withdraw'&&selected)o.withdraw(selected.id);
  else if(key==='ship'&&selected)o.ship(selected.id);
  else if(key==='seal')o.finishPallet();
  entry.notice='';entry.dirty=true;
  return true;
 }

 image(entry,product,inventory=false){
  const key=JSON.stringify([inventory,product.id,product.type,product.variant,product.color,product.width,product.height,product.depth,product.units,product.quality,product.defect]);
  const cached=this.images.get(key);
  if(cached){this.images.delete(key);this.images.set(key,cached);return cached;}
  const canvas=entry.canvas.ownerDocument?.createElement('canvas');
  if(!canvas)return null;
  canvas.width=184;canvas.height=128;
  const drawing=canvas.getContext('2d');
  if(!drawing)return null;
  const live=inventory?this.operations.entry(product.id).product?.object:null;
  const object=live||createCargoVisual(product);
  try{
   const model=illustration.build(illustration.capture(object,IMAGE_BUDGET),[],0,'isometric',IMAGE_BUDGET);
   const {minX,maxX,minY,maxY}=model.bounds;
   const scale=Math.min(168/Math.max(.04,maxX-minX),112/Math.max(.04,maxY-minY));
   model.project=point=>({x:92+(point.x-(minX+maxX)/2)*scale,y:64+(point.y-(minY+maxY)/2)*scale});
   illustration.paint(drawing,model);
  }finally{if(!live)disposeProductPreview(object);}
  this.images.set(key,canvas);
  if(this.images.size>IMAGE_LIMIT){const oldest=this.images.keys().next().value;this.images.get(oldest).width=0;this.images.delete(oldest);}
  return canvas;
 }

 draw(hmi,entry){
  const state=this.operations.snapshot(),supply=this.operations.packingChallenge?.supplyStatus();
  if(entry.config?.stationView==='packing'&&!supply){hmi.text(entry,'Abastecimiento de empaque inactivo',24,150,22,'#83dde3');return;}
  const {packing,catalog,index,sku,qty}=destination(entry,state,supply);
  if(!sku){hmi.text(entry,'Configura el equipo y su catálogo en el inspector.',24,150,22,'#83dde3');return;}
  const load=state.loads.find(row=>row.id===entry.receptionLoadId)||state.loads[0];
  entry.receptionLoadId=load?.id;
  const text=(value,x,y,size=17,color='#ecf5fb',width=470)=>hmi.text(entry,value,x,y,size,color,width);
  const canOperate=this.canOperate();
  const button=(key,label,x,y,width,height=42,options={})=>hmi.button(entry,'receiving:'+key,label,x,y,width,height,{operation:key,fontSize:14,...options,disabled:options.disabled||!canOperate&&!browses(key)});
  const drawing=entry.drawing;
  const pageStart=Math.floor(index/CARD_COUNT)*CARD_COUNT;
  if(entry.config?.stationView==='packing')text('1 · CATÁLOGO DE EMPAQUE',20,136,20,accent);
  else if(entry.config?.stationView==='receiving')text('1 · RECEPCIÓN EN BANDA',20,136,20,accent);
  else if(supply){
   text('1 · DESTINO',20,135,18,accent,121);
   button('dest-line','BANDA',143,112,118,31,{active:!packing});
   button('dest-packing','MESA DE EMPAQUE',271,112,229,31,{active:packing});
  }else text('1 · PRODUCTOS Y LOTES',20,136,20,accent);
  catalog.slice(pageStart,pageStart+CARD_COUNT).forEach((product,slot)=>{
   const x=20+slot*161,y=151,selected=product.id===sku.id,key='sku:'+product.id;
   button(key,'',x,y,154,112,{active:selected});
   const image=this.image(entry,product);
   if(image)drawing.drawImage(image,x+20,y+3,114,77);
   const ink=selected||hmi.buttonConfirmed(entry,'receiving:'+key)?'#102d31':'#edf4fa';
   text(product.name,x+8,y+92,14,ink,138);
   text(product.mass+' kg',x+8,y+108,12,ink,132);
  });
  button('sku-prev','◀',20,274,46,31);
  button('sku-next','▶',74,274,46,31);
  text((index+1)+' / '+catalog.length+' · '+sku.name,130,295,14,secondary,248);
  button('new-sku','NUEVO SKU',381,274,119,31,{disabled:packing?!supply.canCreate||sku.type==='tote':catalog.length>=8});
  if(packing&&entry.supplyDraft){
   const draft=entry.supplyDraft,variant=supplyVariant(sku,draft);
   text('Nueva referencia · '+sku.name,20,333,17,accent);
   sizes.forEach(({label},i)=>button('size:'+i,label,20+i*161,348,154,36,{active:draft.size===i}));
   finishes.forEach(({label,color},i)=>button('color:'+i,label,20+i*161,395,154,36,{active:draft.color===color}));
   text([variant.width,variant.depth,variant.height].map(n=>Math.round(n*1000)/10).join(' × ')+' cm · '+variant.mass+' kg',20,463,16,secondary);
   button('cancel-sku','VOLVER',20,485,154,44);
   button('save-sku','GUARDAR REFERENCIA',184,485,316,44);
  }else{
   text('Cantidad · '+qty+' unidades',20,331,16);
   [-4,-1,1,4].forEach((n,slot)=>button('qty:'+n,(n>0?'+':'')+n,20+slot*62,341,56,38,{disabled:n<0?qty===1:qty===16}));
   button('prepare',packing?'COMPRAR Y RECIBIR':'PREPARAR LOTE',276,341,224,38,{disabled:packing&&qty+supply.queued>supply.capacity});
  }
  if(packing&&!entry.supplyDraft){
   const stock=supply.stock[sku.id];
   text('Pedido acumulado · '+stock.ordered+' ud.   Disponible · '+stock.available+' ud.',20,407,17,accent);
   text('Por colocar · '+stock.pending+' ud.   Bandeja · '+supply.queued+' / '+supply.capacity,20,437,15,secondary);
   text('Cinta para '+supply.tapeRemaining+' cierres',20,487,16,supply.tapeRemaining?secondary:'#ffcd83',226);
   button('refill-tape','REPONER ROLLO',266,456,234,42,{disabled:supply.tapeRemaining>0});
   const tapeOffers=this.operations.packingChallenge.article('PACK-TAPE').offers;
   const roll=tapeOffers.find(row=>row.supplierId===entry.supplierId)||tapeOffers[0];
   text('Rollo · '+supplies.money(roll.unitPriceCents)+' · '+roll.supplier,20,518,14,secondary);
   if(entry.supplyNotice)text(entry.supplyNotice,20,539,14,'#82e4b8');
  }else if(!packing){
  const pending=state.orders.filter(order=>!order.cancelled&&order.admitted<order.quantity);
  text(pending.length+' lotes pendientes · '+state.generated+' entradas / '+state.total+' previstas',20,408,16,secondary);
  button('authorize','AUTORIZAR ENTRADAS',20,420,234,40,{disabled:!pending.length});
  button('pause',state.receivingPaused?'CONTINUAR LLEGADAS':'PAUSAR LLEGADAS',266,420,234,40,{active:state.receivingPaused});
  button('cancel','CANCELAR PENDIENTES',20,470,234,40,{disabled:!pending.length});
  button('seal','CERRAR PALLET PARCIAL',266,470,234,40,{disabled:!state.partial});
  text('Pallet parcial '+state.partial+'/4 · Retiradas '+state.withdrawn+' · Expedidos '+state.shipped,20,542,15,'#82e4b8');
  }

  if(packing){
   const article=this.operations.packingChallenge.article(sku.id);
   if(!article){text('Referencia sin ficha de compra',524,136,18,accent);return;}
   text('2 · FICHA Y COMPRA',524,136,20,accent);
   text(sku.id+' · '+article.category,524,169,18);
   text('Marca · '+article.brand,524,198);
   text('Origen · '+article.origin,524,225);
   text('Proveedor y precio por unidad',524,261,16,secondary);
   const offer=article.offers.find(row=>row.supplierId===entry.supplierId)||article.offers[0];
   article.offers.forEach((row,i)=>button('provider:'+row.supplierId,row.supplier+' · '+supplies.money(row.unitPriceCents),524,270+i*39,472,34,{active:row===offer}));
   text('Total de '+qty+' ud. · '+supplies.money(qty*offer.unitPriceCents),524,372,18,accent);
   const offset=Math.min(entry.receiptOffset||0,supply.purchases.length-1),receipt=supply.purchases[supply.purchases.length-1-offset];
   text('COMPRAS RECIBIDAS · '+supply.purchases.length,524,414,16,accent);
   if(receipt){
    text(receipt.id+' · '+receipt.lot,524,441,15);
    text(receipt.quantity+' × '+receipt.name+' · '+supplies.money(receipt.totalCents),524,466,16);
    text(receipt.supplier+' · '+receipt.origin,524,489,14,secondary);
    button('receipt:1','◀ ANTERIOR',524,499,225,37,{disabled:offset>=supply.purchases.length-1});
    button('receipt:-1','MÁS RECIENTE ▶',759,499,237,37,{disabled:offset<=0});
   }else text('Al recibir el primer pedido aparecerá aquí su lote.',524,449,15,secondary);
   return;
  }
  text('2 · INSPECCIÓN DE CARGAS',524,136,20,accent);
  spatialPanel.round(drawing,524,151,171,136,12,'rgba(17,32,46,.71)','rgba(212,235,249,.24)');
  if(load){
   const image=this.image(entry,load,true);
   if(image)drawing.drawImage(image,529,159,160,119);
   text(load.name,707,172,16,'#ecf5fb',285);
   text(load.sku+' · '+load.type,707,197,14,secondary,285);
   text(load.units+' ud. · '+load.mass+' kg',707,223,16,'#ecf5fb',285);
   text(load.quality==='defective'?'DAÑADO · '+load.defect:load.inspected?'CONFORME · INSPECCIONADO':'CONFORME · POR INSPECCIONAR',707,249,14,load.quality==='defective'?'#ffcd83':'#82e4b8',287);
   text(load.location,707,276,14,secondary,285);
   text(load.width+' × '+load.depth+' × '+load.height+' m',524,311,15,secondary,461);
  }else text('Sin mercancía admitida',707,177,17,secondary,285);
  button('load-prev','◀ CARGA',524,322,192,38,{disabled:state.loads.length<2});
  text(load?(state.loads.indexOf(load)+1)+' / '+state.loads.length:'0 / 0',736,346,15,secondary,74);
  button('load-next','CARGA ▶',804,322,192,38,{disabled:state.loads.length<2});
  button('inspect','INSPECCIONAR',524,376,230,42,{disabled:!load,active:!!load?.inspected});
  button('withdraw','RETIRAR RECEPCIÓN',766,376,230,42,{disabled:!load?.withdrawable});
  button('ship','EXPEDIR DESDE DESPACHO',524,432,472,42,{disabled:!load?.shippable});
  if(state.canHold)button('hold',state.receptionHeld?'LIBERAR A LÍNEA':'RETENER EN RECEPCIÓN',524,486,472,42,{active:state.receptionHeld});
 }

 dispose(){this.images.forEach(canvas=>{canvas.width=0;});this.images.clear();}
}
