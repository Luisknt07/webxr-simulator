import PackingSupplyForm from './PackingSupplyForm.js';

export default class DemoOperationsPanel {
 constructor({document,window,operations,onOpen,onClose,onRestart,onStart,notify}){
  Object.assign(this,{document,window,operations,onOpen,onClose,onRestart,notify});this.opened=false;this.elapsed=0;
  const el=(tag,parent,text,cls)=>{const node=document.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;if(parent)parent.appendChild(node);return node;};
  this.dialog=el('dialog',document.body,null,'demo-operations');this.dialog.setAttribute('aria-label','Dashboard de operación de la instalación');
  const header=el('header',this.dialog,null,'demo-operations-header');el('h2',header,'Dashboard de operación');this.closeButton=el('button',header,'Cerrar');this.closeButton.type='button';this.closeButton.addEventListener('click',()=>this.close());
  el('p',this.dialog,'Llegada de cajas → Recepción → Paletizado → Recogida → Almacén o despacho','demo-operations-route');this.status=el('p',this.dialog,null,'demo-operations-status');
  const navigation=el('nav',this.dialog,null,'demo-operations-controls demo-operations-nav');navigation.setAttribute('aria-label','Secciones del panel');
  for(const [id,label]of [['reception','Recepción'],['packing-supply','Mesa de empaque'],['inspection','Inspección y salida'],['machines','Máquinas']]){
   const button=el('button',navigation,label);button.type='button';
   if(id==='packing-supply')this.packingNav=button;
   button.addEventListener('click',()=>this.dialog.querySelector('[data-section="'+id+'"]').scrollIntoView({block:'start'}));
  }
  const grid=el('div',this.dialog,null,'demo-operations-kpis');this.values=new Map();
  for(const [key,label]of [['generated','Unidades admitidas'],['arrived','Recibidas por el robot'],['waiting','Cajas en espera'],['palletized','Cajas paletizadas'],['pallets','Pallets terminados'],['ready','Pallets en recogida'],['stock','Ocupación del almacén'],['dispatched','Pallets en despacho'],['withdrawn','Retiradas de recepción'],['shipped','Pallets expedidos'],['shippedUnits','Unidades expedidas'],['partial','Cajas del pallet parcial']]){const card=el('div',grid);this.values.set(key,el('strong',card));el('span',card,label);}
  const action=(parent,label,run,key)=>{const b=el('button',parent,label);b.type='button';b.dataset.receiving=key;b.addEventListener('click',()=>{try{run();this.refresh();}catch(e){notify(e.message);}});return b;};
  const field=(parent,label,tag='input',attributes={})=>{const wrapper=el('label',parent,label+' '),input=el(tag,wrapper);Object.assign(input,attributes);return input;};
  const reception=el('section',this.dialog,null,'demo-reception');el('h3',reception,'1 · Recepción y autorización de entradas');
  reception.dataset.section='reception';
  el('p',reception,'Elige una tipología y cantidad, prepara el lote y autoriza su entrada. Pausar llegadas conserva los productos que ya están en proceso.');
  const form=el('form',reception,null,'demo-reception-form');this.sku=field(form,'Tipología','select');this.sku.dataset.receiving='sku';this.quantity=field(form,'Cantidad','input',{type:'number',min:1,max:16,step:1,value:4,required:true});this.quantity.dataset.receiving='quantity';
  const prepare=el('button',form,'Preparar lote');prepare.type='submit';prepare.dataset.receiving='prepare';form.addEventListener('submit',e=>{e.preventDefault();try{operations.createOrder(this.sku.value,Number(this.quantity.value));this.refresh();}catch(error){notify(error.message);}});
  const admission=el('div',reception,null,'demo-operations-controls');action(admission,'Autorizar entradas pendientes',()=>operations.authorize(),'authorize');this.receivingPause=action(admission,'Pausar llegadas',()=>operations.pauseReceiving(),'pause');
  this.receivingHold=action(admission,'Retener en recepción',()=>operations.holdReceiving(),'hold');el('p',reception,'Retener en recepción detiene la primera banda y deja las cargas disponibles para inspeccionar y retirar. Pulsa Liberar a línea para continuar.');
  this.orders=el('ul',reception,null,'demo-reception-orders');
  const details=el('details',reception);el('summary',details,'Registrar un nuevo producto');const productForm=el('form',details,null,'demo-reception-form');this.productFields={};
  for(const [key,label,type,value,min,max,step]of [['id','Código SKU','text','SKU-4'],['name','Nombre','text','Nuevo producto'],['mass','Masa (kg)','number',2,.01,10,.01],['color','Color','color','#8b9fbe']]){const input=field(productForm,label,'input',{type,value,required:true});if(min!==undefined)Object.assign(input,{min,max,step});input.name=key;this.productFields[key]=input;}
  el('p',details,'Los nuevos códigos usan el modelo de caja de esta célula (0,30 × 0,30 × 0,22 m). Elige cartón o plástico y declara su peso y estado.');
  this.productFields.type=field(productForm,'Tipo','select');for(const [value,label]of [['box','Caja de cartón'],['crate','Caja plástica retornable']]){const option=el('option',this.productFields.type,label);option.value=value;}
  this.productFields.quality=field(productForm,'Estado declarado','select');for(const [value,label]of [['good','Conforme'],['defective','Dañado · para inspección']]){const option=el('option',this.productFields.quality,label);option.value=value;}
  const add=el('button',productForm,'Registrar producto');add.type='submit';add.dataset.receiving='add-product';productForm.addEventListener('submit',e=>{e.preventDefault();try{const p=operations.addProduct(Object.fromEntries(Object.entries(this.productFields).map(([key,input])=>[key,input.value])));this.refresh();this.sku.value=p.id;this.productFields.id.value='SKU-'+(operations.catalog.length+1);details.open=false;}catch(error){notify(error.message);}});
  this.packingSupply=new PackingSupplyForm({root:this.dialog,el,field,action,operations,notify,refresh:()=>this.refresh()});
  const inspection=el('section',this.dialog,null,'demo-reception');inspection.dataset.section='inspection';el('h3',inspection,'2 · Inspección y salida de mercancías');this.load=field(inspection,'Carga real','select');this.load.dataset.receiving='load';this.load.addEventListener('change',()=>this.refresh());this.loadInfo=el('p',inspection,null,'demo-load-info');
  const loadActions=el('div',inspection,null,'demo-operations-controls');this.inspect=action(loadActions,'Inspeccionar',()=>operations.inspect(this.load.value),'inspect');this.withdraw=action(loadActions,'Retirar de recepción',()=>operations.withdraw(this.load.value),'withdraw');this.ship=action(loadActions,'Expedir desde despacho',()=>operations.ship(this.load.value),'ship');action(loadActions,'Cerrar pallet parcial',()=>operations.finishPallet(),'seal');
  el('p',inspection,'Las cargas en transporte se conservan. Para expedir, lleva el pallet con el montacargas a DESPACHO e inspecciónalo. Un pallet parcial conserva sus cajas y su masa reales.');this.shipments=el('p',inspection);
  el('h3',this.dialog,'3 · Control de máquinas').dataset.section='machines';
  const row=el('div',this.dialog,null,'demo-operations-target');const label=el('label',row,'Controlar ');this.target=el('select',label);this.target.setAttribute('aria-label','Equipo o línea completa');this.target.addEventListener('change',()=>this.refresh());
  const controls=el('div',this.dialog,null,'demo-operations-controls');this.buttons=new Map();
  for(const [action,label]of [['powerOn','Encender'],['start','Iniciar'],['stop','Detener'],['pause','Pausar'],['emergency','Emergencia'],['resetEmergency','Rearmar']]){const button=el('button',controls,label);button.type='button';button.dataset.operation=action;button.addEventListener('click',()=>{try{const result=operations.command(action,this.target.value);if(result===false)notify('Comprueba el estado del equipo antes de continuar.');else if(action==='start'&&onStart)onStart();this.refresh();}catch(error){notify(error.message);}});this.buttons.set(action,button);}
  el('p',this.dialog,'Rearmar no inicia la marcha. Las paradas conservan los productos y el avance del lote.','demo-operations-help');
  el('h3',this.dialog,'Estados y últimos eventos');this.states=el('p',this.dialog,null,'demo-operations-states');this.events=el('ol',this.dialog,null,'demo-operations-events');
  const footer=el('footer',this.dialog);const restart=el('button',footer,'Reiniciar escenario');restart.type='button';restart.addEventListener('click',()=>{onRestart();this.refresh();});
  this.dialog.addEventListener('cancel',event=>{event.preventDefault();this.close();});this.dialog.addEventListener('close',()=>this.closed());
 }
 open(){if(this.opened)return;this.onOpen();this.opened=true;this.dialog.showModal();this.refresh();this.closeButton.focus();}
 closed(){if(!this.opened)return;this.opened=false;this.onClose();}
 close(){if(!this.opened)return;this.dialog.close();this.closed();}
 step(delta){if(!this.opened)return;this.elapsed+=delta;if(this.elapsed>=.5){this.elapsed=0;this.refresh();}}
 refresh(){
  const s=this.operations.snapshot();this.status.textContent=s.instruction;this.status.dataset.tone=s.tone;
  this.packingSupply.refresh();
  this.packingNav.hidden=this.packingSupply.section.hidden;
  for(const [key,node]of this.values)node.textContent=key==='generated'?s.generated+' / '+s.total:key==='stock'?s.stock+' / '+s.slots:String(s[key]);
  const catalogSignature=JSON.stringify(s.catalog);if(this.catalogSignature!==catalogSignature){this.catalogSignature=catalogSignature;const selected=this.sku.value;this.sku.replaceChildren();for(const p of s.catalog){const option=this.document.createElement('option');option.value=p.id;option.textContent=p.id+' · '+p.name+' · '+(p.type==='crate'?'plástico':'cartón')+' · '+p.mass+' kg';this.sku.appendChild(option);}if(s.catalog.some(p=>p.id===selected))this.sku.value=selected;}
  const orderSignature=JSON.stringify(s.orders);if(this.orderSignature!==orderSignature){this.orderSignature=orderSignature;this.orders.replaceChildren();for(const order of s.orders){const li=this.document.createElement('li');li.textContent=order.id+' · '+order.sku+' · '+order.admitted+'/'+order.quantity+' admitidas · '+(order.cancelled?'Cancelado':order.admitted===order.quantity?'Admitido':order.authorized?'Autorizado':'Pendiente')+' ';if(!order.cancelled&&order.admitted<order.quantity){const cancel=this.document.createElement('button');cancel.type='button';cancel.textContent='Cancelar pendientes';cancel.dataset.order=order.id;cancel.addEventListener('click',()=>{try{this.operations.cancelOrder(order.id);this.refresh();}catch(e){this.notify(e.message);}});li.appendChild(cancel);}this.orders.appendChild(li);}}
  this.receivingPause.textContent=s.receivingPaused?'Continuar llegadas':'Pausar llegadas';
  this.receivingHold.textContent=s.receptionHeld?'Liberar a línea':'Retener en recepción';
  const loadSignature=s.loads.map(p=>p.id+':'+p.location+':'+p.inspected).join('|');if(this.loadSignature!==loadSignature){this.loadSignature=loadSignature;const selected=this.load.value;this.load.replaceChildren();for(const p of s.loads){const option=this.document.createElement('option');option.value=p.id;option.textContent=p.name+' · '+p.sku+' · '+p.location;this.load.appendChild(option);}if(s.loads.some(p=>p.id===selected))this.load.value=selected;}
  const load=s.loads.find(p=>p.id===this.load.value);this.loadInfo.textContent=load?[load.id,load.sku+' · '+load.type,load.units+' unidades · '+load.mass+' kg',load.width+' × '+load.depth+' × '+load.height+' m',load.quality==='defective'?'Dañado: '+load.defect:'Conforme',load.inspected?'Inspección registrada':'Pendiente de inspección',load.location,load.contents.length?'Contenido: '+load.contents.map(p=>p.sku+' ('+p.units+')').join(', '):''].filter(Boolean).join(' · '):'Aún no hay mercancía. Autoriza una entrada desde recepción.';
  this.inspect.disabled=!load;this.withdraw.disabled=!(load&&load.withdrawable);this.ship.disabled=!(load&&load.shippable);this.shipments.textContent=s.shipments.length?'Últimas salidas: '+s.shipments.map(p=>p.name+' · '+p.units+' ud. / '+p.mass+' kg').join(' · '):'Todavía no se han confirmado salidas.';
  const signature=s.machines.map(m=>m.id+':'+m.name).join('|');if(signature!==this.signature){const selected=this.target.value;this.signature=signature;this.target.replaceChildren();for(const row of [{id:'',name:'Línea completa'},...s.machines]){const option=this.document.createElement('option');option.value=row.id;option.textContent=row.name;this.target.appendChild(option);}if(s.machines.some(m=>m.id===selected))this.target.value=selected;}
  const selected=s.machines.find(m=>m.id===this.target.value);this.buttons.get('pause').textContent=(selected?selected.paused:s.paused)?'Continuar':'Pausar';this.states.textContent=s.machines.map(m=>m.name+': '+m.state).join(' · ');
  this.events.replaceChildren();for(const event of s.events){const item=this.document.createElement('li');item.textContent=Number(event.time).toFixed(1)+' s · '+event.message;this.events.appendChild(item);}
 }
 dispose(){this.close();this.dialog.remove();}
}
