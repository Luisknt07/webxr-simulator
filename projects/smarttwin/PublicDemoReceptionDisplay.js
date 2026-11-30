import {createCargoVisual} from '../../modules/logistica-industrial/functions/flujo-materiales/runtime/ProductPrefabs.js';
import illustration from '../../modules/logistica-industrial/functions/presentacion/runtime/NativeTechnicalIllustration.js';
import spatialPanel from '../../packages/render-three/src/SpatialPanel.cjs';

const CARD_COUNT=3, IMAGE_LIMIT=18;
const IMAGE_BUDGET={faces:1200,sourceFaces:3600,maxMeshes:48};
const accent='#72d9ed', secondary='#bccee2';
const browses=key=>key.startsWith('sku:')||key.startsWith('qty:')||['sku-prev','sku-next','load-prev','load-next'].includes(key);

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

/** Receipt and inspection occupy the same native monitor and reuse its ray and texture. */
export default class PublicDemoReceptionDisplay {
 constructor(operations,{canOperate=()=>true}={}){
  this.operations=operations;this.canOperate=canOperate;this.pageId='receiving';this.label='RECEPCIÓN';this.images=new Map();
 }
 matches(config){return config.targetId===this.operations.refs().source?.id;}
 signature(){return [this.operations.version,this.canOperate()];}
 step(delta){if(this.canOperate())this.operations.step(delta);}
 press(hmi,entry,key){
  if(!this.canOperate()&&!browses(key))return false;
  const o=this.operations,s=o.snapshot();
  const index=(entry.receptionSku||0)%s.catalog.length,sku=s.catalog[index];
  const selected=s.loads.find(load=>load.id===entry.receptionLoadId)||s.loads[0];
  if(key==='sku-prev'||key==='sku-next')entry.receptionSku=(index+(key==='sku-next'?1:-1)+s.catalog.length)%s.catalog.length;
  else if(key.startsWith('sku:')){
   const next=s.catalog.findIndex(item=>item.id===key.slice(4));
   if(next<0)return false;
   entry.receptionSku=next;
  }
  else if(key.startsWith('qty:'))entry.receptionQty=Math.max(1,Math.min(16,(entry.receptionQty||4)+Number(key.slice(4))));
  else if(key==='prepare')o.createOrder(sku.id,entry.receptionQty||4);
  else if(key==='authorize')o.authorize();
  else if(key==='pause')o.pauseReceiving();
  else if(key==='hold'){if(o.holdReceiving()===false)return false;}
  else if(key==='cancel'){
   const order=s.orders.find(row=>!row.cancelled&&row.admitted<row.quantity);
   if(order)o.cancelOrder(order.id);
  }
  else if(key==='new-sku'){
   o.addProduct({name:sku.name+' · nuevo SKU',type:sku.type,color:sku.color,mass:sku.mass,quality:sku.quality});
   entry.receptionSku=o.catalog.length-1;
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
  const state=this.operations.snapshot(),index=(entry.receptionSku||0)%state.catalog.length,sku=state.catalog[index];
  const qty=entry.receptionQty||4,load=state.loads.find(row=>row.id===entry.receptionLoadId)||state.loads[0];
  entry.receptionLoadId=load?.id;
  const text=(value,x,y,size=17,color='#ecf5fb',width=470)=>hmi.text(entry,value,x,y,size,color,width);
  const canOperate=this.canOperate();
  const button=(key,label,x,y,width,height=42,options={})=>hmi.button(entry,'receiving:'+key,label,x,y,width,height,{operation:key,fontSize:14,...options,disabled:options.disabled||!canOperate&&!browses(key)});
  const drawing=entry.drawing;
  const pageStart=Math.floor(index/CARD_COUNT)*CARD_COUNT;
  text('1 · PRODUCTOS Y LOTES',20,136,20,accent);
  state.catalog.slice(pageStart,pageStart+CARD_COUNT).forEach((product,slot)=>{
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
  text((index+1)+' / '+state.catalog.length+' · '+sku.name,130,295,14,secondary,248);
  button('new-sku','NUEVO SKU',381,274,119,31,{disabled:state.catalog.length>=8});
  text('Cantidad · '+qty+' unidades',20,331,16);
  [-4,-1,1,4].forEach((n,slot)=>button('qty:'+n,(n>0?'+':'')+n,20+slot*62,341,56,38,{disabled:n<0?qty===1:qty===16}));
  button('prepare','PREPARAR LOTE',276,341,224,38);
  const pending=state.orders.filter(order=>!order.cancelled&&order.admitted<order.quantity);
  text(pending.length+' lotes pendientes · '+state.generated+' entradas / '+state.total+' previstas',20,408,16,secondary);
  button('authorize','AUTORIZAR ENTRADAS',20,420,234,40,{disabled:!pending.length});
  button('pause',state.receivingPaused?'CONTINUAR LLEGADAS':'PAUSAR LLEGADAS',266,420,234,40,{active:state.receivingPaused});
  button('cancel','CANCELAR PENDIENTES',20,470,234,40,{disabled:!pending.length});
  button('seal','CERRAR PALLET PARCIAL',266,470,234,40,{disabled:!state.partial});
  text('Pallet parcial '+state.partial+'/4 · Retiradas '+state.withdrawn+' · Expedidos '+state.shipped,20,542,15,'#82e4b8');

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
  button('hold',state.receptionHeld?'LIBERAR A LÍNEA':'RETENER EN RECEPCIÓN',524,486,472,42,{active:state.receptionHeld});
 }

 dispose(){this.images.forEach(canvas=>{canvas.width=0;});this.images.clear();}
}
