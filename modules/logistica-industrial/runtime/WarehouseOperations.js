import schema from '../contracts/behaviors.js';

/** Orders schedule the native source; inventory and dispatch keep native custody. */
export default class WarehouseOperations {
 get packingChallenge(){return this.simulation.packingChallenge;}
 constructor(simulation, options = {}) {this.simulation=simulation;this.options=options;this.run=-1;this.reset();}
 refs() {
  const {records:registry, lineLookup, runSequence}=this.simulation;
  if(this.referenceCache && this.referenceCache.lookup===lineLookup && this.referenceCache.run===runSequence)return this.referenceCache.refs;
  const supply=this.packingChallenge?.supplyRecord;
  const record=(id,type)=>{const candidate=registry.get(id);return candidate?.components[type] ? candidate : undefined;};
  const all=[...registry.values()].filter(row=>row!==supply&&['source','robot','conveyor','palletQueue','vehicle','processor'].some(type=>row.components[type]));
  const source=this.options.sourceId !== undefined ? record(this.options.sourceId,'source') :
    all.find(row=>row.components.source?.config.delivery==='automatic');
  const members=lineLookup?.get(source?.id)?.members;
  const line=members ? all.filter(row=>members.has(row.id)) : source ? [source] : [];
  const robot=line.find(row=>row.components.robot), robotConfig=robot?.components.robot.config;
  const arrival=record(robotConfig?.sourceId,'source');
  const assembly=record(robotConfig?.outputId,'palletQueue');
  const outlets=new Set();
  const pending=assembly ? this.simulation.machineLinks(assembly).map(link=>link.id) : [];
  while(pending.length){
   const id=pending.shift(),outlet=registry.get(id);
   if(outlets.has(id)||!outlet?.components.conveyor&&!outlet?.components.palletQueue)continue;
   outlets.add(id);
   pending.push(...this.simulation.machineLinks(outlet).map(link=>link.id));
  }
  const vehicle=all.find(row=>outlets.has(row.components.vehicle?.config.sourceId)) || line.find(row=>row.components.vehicle);
  const pickupId=vehicle?.components.vehicle.config.sourceId || [...outlets].at(-1);
  const pickup=record(pickupId,'conveyor') || record(pickupId,'palletQueue');
  const dispatch=record(this.options.dispatchId || vehicle?.components.vehicle.config.outputId,'palletQueue');
  const racks=all.filter(row=>row.components.palletQueue?.rack);
  const rack=record(this.options.receivingRackId,'palletQueue') ||
    record(this.packingChallenge?.station?.config.packingRackId,'palletQueue') || (racks.length===1 ? racks[0] : undefined);
  const storageOrigins=new Set([...registry.values()].flatMap(row=>row.components.product?.config.sourceId || []));
  const docks=all.filter(row=>row!==dispatch&&row.components.palletQueue?.config.acceptsPallets&&!row.components.palletQueue.rack&&storageOrigins.has(row.id));
  const dock=record(this.options.receivingDockId,'palletQueue') || (docks.length===1 ? docks[0] : undefined);
  const records=[...new Set([...line,rack,dock,dispatch,vehicle].filter(Boolean))];
  const refs={records,source:source===supply?undefined:source,robot,arrival,assembly,pickup,rack,dispatch,dock,vehicle};
  this.referenceCache={lookup:lineLookup,run:runSequence,refs};
  return refs;
 }
 supportsReception(){return Boolean(this.refs().source);}
 reset(){
  const config=this.refs().source?.components.source.config;
  this.run=this.simulation.runSequence;
  this.catalog=config && config.generationMode!=='single' ? schema.productSources.normalizeCatalog(config.catalog) : [];
  if(config&&!this.catalog.length)this.catalog.push(schema.productSources.singleSpec(config));
  this.orders=[];this.inspections=new Map();this.shipments=[];this.withdrawn=0;this.receivingPaused=false;this.elapsed=3;this.sequence=0;this.version=0;
  this.bindings=new Map();this.movements=[];this.custody=new Map();this.nextObservation=0;this.shippedCount=0;this.shippedUnits=0;
  this.missions=this.options.createMissions?.(this,this.missions?.results,this.missions?.plans);
 }
 exportLedger(){
  this.syncRun();if(!this.orders)return undefined;
  return {version:1,missions:this.missions?.exportState(),orders:this.orders.map(o=>({...o})),catalog:this.catalog.map(p=>({...p})),
   inspections:[...this.inspections].slice(-128).map(([id,row])=>({id,...row})),shipments:this.shipments.slice(-64).map(({id,name,sku,units,mass,time})=>({id,name,sku,units,mass,time})),
   bindings:[...this.bindings].slice(-128).map(([id,orderId])=>({id,orderId})),movements:this.movements.slice(-128),withdrawn:this.withdrawn,receivingPaused:this.receivingPaused,sequence:this.sequence,shippedCount:this.shippedCount,shippedUnits:this.shippedUnits};
 }
 applyLedger(ledger){
  this.syncRun();if(!this.orders||!ledger||ledger.version!==1)return;
  const rows=(key,n)=>Array.isArray(ledger[key])?ledger[key].slice(-n).filter(v=>v&&typeof v==='object'):[];
  const str=(s,n=128)=>typeof s==='string'?s.slice(0,n):'';
  const num=(v,max=1e9)=>Number.isFinite(v)?Math.min(max,Math.max(0,v)):0;
  const catalog=rows('catalog',8);if(catalog.length)this.catalog=schema.productSources.normalizeCatalog(catalog);
  this.orders=rows('orders',32).map(o=>({id:str(o.id),sku:str(o.sku),quantity:Math.floor(num(o.quantity,16)),admitted:Math.floor(num(o.admitted,num(o.quantity,16))),authorized:o.authorized===true,cancelled:o.cancelled===true}));
  this.inspections=new Map(rows('inspections',128).map(o=>[str(o.id),{time:num(o.time),quality:str(o.quality,32),defect:str(o.defect,64)}]));
  this.shipments=rows('shipments',64).map(o=>({id:str(o.id),sku:str(o.sku),name:str(o.name),units:num(o.units),mass:num(o.mass),time:num(o.time)}));
  this.bindings=new Map(rows('bindings',128).map(o=>[str(o.id),str(o.orderId)]));
  this.movements=rows('movements',128).map(o=>({id:str(o.id),sku:str(o.sku),kind:str(o.kind,40),place:str(o.place,180),time:num(o.time),orderId:str(o.orderId)}));
  this.custody.clear();for(const o of this.movements)this.custody.set(o.id,o.place);
  this.shippedCount=Math.max(this.shipments.length,num(ledger.shippedCount));this.shippedUnits=Math.max(this.shipments.reduce((sum,row)=>sum+row.units,0),num(ledger.shippedUnits));
  this.sequence=Math.max(Math.floor(num(ledger.sequence)),...this.orders.map(o=>/^L\d{1,9}$/.test(o.id)?Number(o.id.slice(1)):0));this.receivingPaused=ledger.receivingPaused===true;this.withdrawn=num(ledger.withdrawn);this.version++;
  this.missions?.restore(ledger.missions);
 }
 trace(row,kind){
  const place=row.location||'';this.custody.set(row.id,place);
  this.movements.push({id:row.id,sku:row.sku,kind,place,time:this.simulation.time,orderId:this.bindings.get(row.id)||''});
  if(this.movements.length>128)this.movements.shift();
 }
 observeCustody(){
  const time=this.simulation.time;if(time<this.nextObservation)return;
  this.nextObservation=time+.5;
  const live=new Set();for(const row of this.loads()){
   live.add(row.id);
   if(this.custody.get(row.id)!==row.location)this.trace(row,this.custody.has(row.id)?'Traslado':'Ingreso');
   for(const child of row.contents){
    live.add(child.id);const location=row.sku+' · '+row.location;
    if(this.custody.get(child.id)!==location)this.trace({...child,location},'Dentro de carga');
   }
  }
  for(const id of this.custody.keys())if(!live.has(id))this.custody.delete(id);
  this.missions?.observe();
  for(const history of [this.inspections,this.bindings])if(history.size>128){
   for(const id of history.keys()){if(history.size<=128)break;if(!live.has(id))history.delete(id);}
  }
 }
 syncRun(){if(this.run!==this.simulation.runSequence)this.reset();}
 event(type,message){this.version++;const id=this.refs().source?.id || this.packingChallenge?.stationId;if(id)this.simulation.event(id,type,message);}
 addProduct(values){
  this.syncRun();if(this.catalog.length>=8)throw Error('El catálogo admite ocho tipologías por sesión.');
  const {templateId,...properties}=values;
  const type=properties.type||'box',template=this.catalog.find(spec=>spec.id===templateId)||this.catalog.find(spec=>spec.type===type);
  if(!template)throw Error('Selecciona una tipología existente en el catálogo de recepción.');
  let next=this.catalog.length+1;while(this.catalog.some(p=>p.id==='SKU-'+next))next++;
  const spec=schema.productSources.normalizeCatalog([{...template,...properties,id:properties.id||'SKU-'+next,name:properties.name||'Nuevo producto '+next}])[0];
  if(this.catalog.some(p=>p.id===spec.id))throw Error('Ese código de producto ya existe.');
  const {source,robot}=this.refs();
  if(!source)throw Error('Vincula un generador al monitor de recepción.');
  schema.productSources.assertLoadCompatible(spec,source.components.source.config);
  const payload=robot?.components.robot.config.payloadKg;
  if(payload<spec.mass)throw Error('La carga supera la capacidad de '+payload+' kg del robot vinculado.');
  this.catalog.push(spec);this.event('catalog-added','Producto registrado: '+spec.id+' · '+spec.name);return spec;
 }
 createOrder(sku,quantity){
  this.syncRun();quantity=Number(quantity);if(!this.catalog.some(p=>p.id===sku))throw Error('Selecciona una tipología registrada.');
  if(!Number.isInteger(quantity)||quantity<1||quantity>16)throw Error('Elige entre 1 y 16 unidades por lote.');
  const planned=this.orders.reduce((sum,o)=>sum+o.admitted+(o.cancelled?0:o.quantity-o.admitted),0);
  const limit=this.refs().source?.components.source.config.totalLimit;
  if(this.orders.length>=32||limit&&planned+quantity>limit)throw Error('El lote supera el límite configurado del generador o el historial de 32 órdenes.');
  const order={id:'L'+String(++this.sequence).padStart(3,'0'),sku,quantity,admitted:0,authorized:false,cancelled:false};this.orders.push(order);
  this.event('receiving-order',order.id+' preparado: '+quantity+' × '+this.catalog.find(p=>p.id===sku).name);return order;
 }
 authorize(id){this.syncRun();const selected=this.orders.filter(o=>(!id||o.id===id)&&!o.cancelled&&o.admitted<o.quantity);if(!selected.length)throw Error('Prepara un lote pendiente antes de autorizar la entrada.');for(const order of selected)order.authorized=true;this.receivingPaused=false;this.elapsed=3;this.event('receiving-authorized','Entrada autorizada: '+selected.map(o=>o.id).join(', '));}
 cancelOrder(id){const o=this.orders.find(row=>row.id===id);if(!o||o.admitted>=o.quantity||o.cancelled)throw Error('Ese lote ya no tiene unidades pendientes.');o.cancelled=true;this.event('receiving-cancelled',o.id+': canceladas '+(o.quantity-o.admitted)+' unidades pendientes; las admitidas se conservan.');}
 pauseReceiving(){this.receivingPaused=!this.receivingPaused;this.event('receiving-paused',this.receivingPaused?'Llegadas pausadas.':'Llegadas habilitadas.');}
 receptionBelt(){const belt=this.simulation.records.get(this.refs().source?.components.source.config.outputId);return belt?.components.conveyor ? belt : undefined;}
 holdReceiving(){const belt=this.receptionBelt();if(!belt)return false;const release=!belt.components.conveyor.running;const result=this.simulation.command(belt.id,release?'start':'stop',undefined,'module');this.event('receiving-hold',release?'Recepción liberada a la línea.':'Recepción retenida para inspección y retirada.');return result;}
 step(delta){
  this.syncRun();
  this.observeCustody();
  const {source}=this.refs();if(!source)return;const c=source.components.source;this.elapsed=Math.min(120,this.elapsed+delta);
  if(this.receivingPaused||!c.enabled||!c.running||c.paused||c.emergency||this.elapsed<c.interval)return;
  const order=this.orders.find(o=>o.authorized&&!o.cancelled&&o.admitted<o.quantity);if(!order)return;
  if(this.simulation.sourceRuntime.generate(source,this.catalog.find(p=>p.id===order.sku))){
   const entry=c.queue[c.queue.length-1];if(entry)this.bindings.set(entry.id,order.id);
   order.admitted++;this.elapsed=0;this.version++;this.simulation.refreshVariables();
  }
 }
 command(action,targetId){
  if(!['powerOn','start','stop','pause','emergency','resetEmergency'].includes(action))throw Error('Mando no disponible.');
  const {records,source}=this.refs(),target=targetId?records.find(r=>r.id===targetId):source;if(!target)throw Error('Selecciona un equipo disponible.');
  if(action==='emergency'&&targetId&&this.simulation.machineComponent(target).emergency)return true;
  return this.simulation.command(target.id,action,undefined,targetId?'module':'line');
 }
 entry(id){const entry=[...this.simulation.sourceRuntime.entries].find(row=>row.id===id);if(!entry)throw Error('La carga ya no está en la instalación.');return entry;}
 loads(){
  const s=this.simulation,r=this.refs(),records=new Map(r.records.map(row=>[row.id,row]));
  return [...s.sourceRuntime.entries].filter(entry=>(entry.units>0||entry.product&&entry.product.packing)&&
   (!this.options.isolated||records.has(entry.ownerId)||records.has(entry.originId))).map(entry=>{
   const p=entry.product,meta=p?s.productMetadata(p):entry.spec,item=p&&p.item,owner=records.get(p&&(p.vehicleOwnerId||p.robotOwnerId)||item&&(item.palletOwnerId||item.beltId)||entry.ownerId),spec=entry.spec,inspection=this.inspections.get(entry.id);
   const reserved=!!(p&&(p.heldBy||p.robotOwnerId||p.robotReservedBy||p.vehicleOwnerId||p.vehicleReservedBy));
   const damaged=(entry.members||[]).find(m=>m.spec.quality==='defective');
   const packing=p&&p.packing;
   return{id:entry.id,sku:spec.id,name:packing?'Caja de embalaje · '+entry.units+' unidades':entry.members?'Pallet · '+entry.units+' unidades':spec.name,type:packing?'tote':entry.members?'pallet':spec.type,units:entry.units,mass:meta.mass===undefined?schema.productSources.entryMass(entry):meta.mass,width:meta.width||spec.width,depth:meta.depth||spec.depth,height:meta.height||spec.height,quality:damaged?'defective':meta.quality||spec.quality||'good',defect:damaged?damaged.spec.defect:meta.defect||spec.defect||'none',location:p&&p.heldBy?'En mano':packing?'Mesa de embalaje':owner?owner.object.name:p&&!entry.ownerId&&!p.freeMotion?'En el piso':'En transferencia',inspected:!!inspection,inspection,withdrawable:Boolean(entry.ownerId&&(entry.ownerId===r.source?.id||entry.ownerId===r.arrival?.id)&&!reserved),shippable:Boolean(r.dispatch&&entry.ownerId===r.dispatch.id&&!reserved&&inspection),contents:(entry.members||[]).map(m=>({id:m.id,sku:m.spec.id,name:m.spec.name,units:m.units,mass:schema.productSources.entryMass(m),quality:m.spec.quality,defect:m.spec.defect}))};
  });
 }
 inspect(id){const row=this.loads().find(p=>p.id===id);if(!row)throw Error('La carga no está disponible en esta estación.');this.inspections.set(id,{time:this.simulation.time,quality:row.quality,defect:row.defect});this.trace(row,'Inspección');this.event('load-inspected','Inspeccionada '+id+' · '+row.name+' · '+row.quality);return {...row,inspected:true,inspection:this.inspections.get(id)};}
 withdraw(id){
  const row=this.loads().find(load=>load.id===id);if(!row||!row.withdrawable)throw Error('Solo se retiran cargas libres de recepción; las cargas en proceso se conservan.');
  const e=this.entry(id),record=this.simulation.records.get(e.ownerId),units=e.units;
  if(!this.simulation.sourceRuntime.remove(record,e,'retirada de recepción'))throw Error('La carga cambió de propietario.');
  this.simulation.processorRuntime.consume(e);this.simulation.sourceRuntime.materialize(record);this.withdrawn+=units;this.trace(row,'Retirada');this.event('receiving-withdrawn','Retiradas '+units+' unidades de recepción.');
 }
 finishPallet(){const r=this.refs(),robot=r.robot?.components.robot;if(!r.assembly)throw Error('Vincula un puesto de paletizado a la línea.');if(robot&&(robot.entry||!['idle','return','wait-output'].includes(robot.phase)))throw Error('Espera a que el robot libere la carga antes de cerrar el pallet parcial.');const result=this.simulation.palletQueueRuntime.command(r.assembly,'sealPallet');if(!result)throw Error('No hay un pallet parcial libre para cerrar.');return result;}
 ship(id){
  const row=this.loads().find(load=>load.id===id);if(!row||!row.shippable)throw Error('Deposita la carga en DESPACHO e inspecciónala antes de confirmar la salida.');
  const entry=this.entry(id),r=this.refs().dispatch,index=entry.product.item.palletIndex;
  if(!this.simulation.palletQueueRuntime.releasePallet(r,index))throw Error('Despeja la carga y habilita despacho para expedir.');
  this.shipments.push({...row,time:this.simulation.time});if(this.shipments.length>64)this.shipments.shift();this.shippedCount++;this.shippedUnits+=row.units;this.trace(row,'Expedición');this.event('shipment-confirmed','Expedido '+row.id+' · '+row.units+' unidades / '+row.mass+' kg.');
  this.missions?.shipment(row);
 }
 snapshot(){
  this.syncRun();const r=this.refs(),s=this.simulation,c=r.source?.components.source,arrival=r.arrival?.components.source,assembly=r.assembly?.components.palletQueue,rack=r.rack?.components.palletQueue,dispatch=r.dispatch?.components.palletQueue;
  const waitingAtPickup=r.pickup?.components.conveyor?.packages || r.pickup?.components.palletQueue?.queue || [];
  const ready=waitingAtPickup.filter(item=>item.product&&s.productMetadata(item.product).loadMode==='pallet').length,loads=this.loads();
  const belt=this.receptionBelt();
  const machines=r.records.map(record=>{const c=s.machineComponent(record),v=record.variables;return{id:record.id,name:record.object.name,state:c.emergency?'Emergencia':c.paused?'Pausa':c.powered===false?'Apagado':!c.running?'Detenido':v.blocked||v.transferBlocked?'Esperando':'En marcha',paused:!!c.paused,emergency:!!c.emergency};});
  let instruction='Inicio: prepara una tipología y cantidad en RECEPCIÓN y autoriza la entrada. Fin: deposita en DESPACHO, inspecciona y confirma Expedir.',tone='live';
  if(machines.some(m=>m.emergency)){tone='danger';instruction='Emergencia enclavada. Revisa el área, pulsa Rearmar y después Iniciar.';}
  else if(this.missions?.active)instruction=this.missions.instruction();
  else if(c&&!c.running){tone='stopped';instruction='Línea detenida. Pulsa Iniciar para continuar las cargas y los lotes existentes.';}
  else if(ready){tone='ready';instruction='Pallet disponible en '+r.pickup.object.name+'. Recógelo con el montacargas y deposítalo en el destino.';}
  else if(!this.orders.some(o=>o.authorized&&!o.cancelled&&o.admitted<o.quantity)&&!c?.generatedUnits)instruction='Recepción espera tu orden: elige producto y cantidad, pulsa Preparar lote y después Autorizar entradas.';
  else if(assembly?.queue.length&&!r.robot?.components.robot.entry)instruction='Puedes completar el pallet con otro lote o pulsar Cerrar pallet parcial.';
  return{time:s.time,tone,instruction,paused:!!(r.source&&s.getPanelSnapshot(r.source.id,'line')?.variables.paused),receivingPaused:this.receivingPaused,canHold:Boolean(belt),receptionHeld:Boolean(belt&&!belt.components.conveyor.running),catalog:this.catalog.map(p=>({...p})),orders:this.orders.map(o=>({...o})),loads,shipments:this.shipments.slice(-8),withdrawn:this.withdrawn,shipped:this.shippedCount,shippedUnits:this.shippedUnits,generated:c?.generatedUnits||0,total:this.orders.reduce((n,o)=>n+(o.cancelled?o.admitted:o.quantity),0),arrived:arrival?.receivedUnits||0,waiting:arrival?.queue.length||0,palletized:r.robot?.components.robot.completed||0,pallets:assembly?.assembly?.completed||0,partial:assembly?.pallets[0]?.sealed?0:assembly?.pallets[0]?.items.length||0,ready,stock:rack?.queue.length||0,slots:rack?.rack?.layout.cells.length||0,dispatched:dispatch?.queue.length||0,machines,events:s.events.filter(e=>r.records.some(row=>row.id===e.objectId)).slice(-6).reverse()};
 }
}
