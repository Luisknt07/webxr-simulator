import PracticeWarehouseTerminal from '../../modules/logistica-industrial/practices/configurable/runtime/PracticeWarehouseTerminal.js';
import data from '../../modules/logistica-industrial/practices/configurable/PracticeWarehouseData.cjs';
import photos from './DemoProductPhotos.cjs';
import supplies from '../../modules/logistica-industrial/functions/flujo-materiales/schema/packing-supplies.cjs';
import {publicDemoWarehouseScans} from '../../modules/logistica-industrial/scenarios/DemoWarehouseJournal.js';
import DemoMissionTablet from './DemoMissionTablet.js';

// The same native entry survives the source, belt, robot, vehicle and dispatch.
// Manual cartons already have an individual SKU that survives unpacking.
function entryCode(entry,object) {
  const sku=entry?.spec?.id||'';
  if(/^(?:REC-01-P\d+|DEMO-STOCK-\d+)(?:-C\d+)?$/.test(sku))return sku;
  const id=entry?.id||object.userData.editorId;
  const authored=/^custom-public-(\d+)$/.exec(id);
  if(authored)return 'DEM-A'+authored[1];
  const match=/^custom-public-(\d+):(\d+):(\d+)(?::cargo(\d+))?$/.exec(id);
  if(match)return 'DEM-'+match[1]+'-'+match[2]+'-'+match[3]+(match[4]===undefined?'':'-C'+(Number(match[4])+1));
  return data.identity({record:{id},object},{}).code;
}
function stamp(seconds){return Math.floor(seconds||0)+' s';}

export default class DemoWarehouseTerminal extends PracticeWarehouseTerminal {
  constructor(ctx,sceneDocument,operations,options={}) {
    const dom=ctx.renderer.domElement.ownerDocument;
    const controller={editor:{ctx,document:sceneDocument},runtime:operations.simulation,manifest:{roomId:operations.simulation.roomId},
      options:{...options,onWarehouseScans:options.onWarehouseScans||publicDemoWarehouseScans},current:()=>!this.disposed&&(!options.current||options.current())};
    super(controller,dom);this.operations=operations;this.loadIndex=new Map();this.codes=new Map();this.boxSignatures=new WeakMap();
    if(operations.missions)this.missionTablet=new DemoMissionTablet(this,options.historyScope||'public');
  }
  identity(product) {
    const entry=product.sourceEntry,object=product.object,sku=product.record?.components?.product?.config?.sku;
    const code=/^(?:REC-01-P\d+|DEMO-STOCK-\d+)$/.test(sku||'')?sku:entryCode(product.record?{id:product.record.id}:entry,object);
    const boxes=(entry?.members||[]).map(child=>{
      const match=/:cargo(\d+)$/.exec(child.id);
      return {boxId:entryCode(child,object),entryId:child.id,name:child.spec.name,sku:child.spec.id,unitMassKg:child.spec.mass,lotId:this.operations.bindings.get(child.id)||'',
        quality:child.spec.quality,defect:child.spec.defect,...(match?{contactIndex:Number(match[1])}:{})};
    });
    // Native carton entries are allocated when a hand first comes close. The
    // authored pallet already specifies their identities, count and unit mass.
    if(!entry?.members&&entry&&product.record?.components.product?.config.manualUnpacking&&entry.units<=64){
      for(let i=0;i<entry.units;i++){
        const boxId=code+'-C'+(i+1);
        boxes.push({boxId,entryId:entry.id+':cargo'+i,contactIndex:i,name:'Caja '+(i+1)+' · '+code,sku:boxId,unitMassKg:entry.spec.mass,lotId:'',quality:entry.spec.quality,defect:entry.spec.defect});
      }
    }
    return {code,objectId:entry?.id||product.record?.id,boxes};
  }
  reconcile(){
    for(const [product,label] of this.labels){
      const signature=product.sourceEntry?.members?.map(m=>m.id).join('|')||'';
      if(this.boxSignatures.get(product)!==signature){this.boxSignatures.set(product,signature);
        // Keep the pallet's front labels and replace the carton atlas after a pick.
        if(label.composition!==undefined&&label.composition!==signature)this.removeLabel(product);
      }
    }
    super.reconcile();
    for(const [product,label] of this.labels)label.composition=this.boxSignatures.get(product)??(product.sourceEntry?.members?.map(m=>m.id).join('|')||'');
  }
  refresh(){
    if(!this.opened)return;
    this.nativeLoads=this.operations.loads();this.loadIndex=new Map(this.nativeLoads.map(row=>[row.id,row]));
    super.refresh();
    this.missionTablet?.render();
  }
  packingTrace(product) {
    const challenge=this.runtime?.packingChallenge;
    if (!challenge) return null;
    const purchase=challenge.purchaseFor(product);
    if (purchase) return {purchase,lot:purchase.lot,orders:purchase.id};
    const id=challenge.idOf(product);
    if (!challenge.units.has(id) && !challenge.boxes.has(id)) return null;
    const sku=product.record?.components.product?.config.sku || product.sourceEntry?.spec.id;
    const model=challenge.baseCatalog.find(spec=>supplies.matches(sku,spec.id));
    return model ? {article:challenge.article(model.id),lot:'INI-'+model.id} : null;
  }
  describe(product,box) {
    const entry=product.sourceEntry,id=this.identity(product),native=this.loadIndex.get(entry?.id),row=data.describe(this.runtime,{},product);
    if(id.objectId)this.codes.set(id.objectId,id.code);
    for(const item of id.boxes)this.codes.set(item.entryId,item.boxId);
    const orders=[...new Set([this.operations.bindings.get(entry?.id),...id.boxes.map(b=>b.lotId)].filter(Boolean))].join(', ');
    const place=product.heldBy?'En mano':native?.location||row.place;
    Object.assign(row,{code:id.code,objectId:id.objectId,place,sku:native?.sku||row.sku,name:native?.name||row.name,type:native?.type||row.type,
      lot:orders,orders,contents:id.boxes.map(b=>b.boxId),quality:native?.quality||row.quality,defect:native?.defect||row.defect});
    if(!box){
      Object.assign(row,this.packingTrace(product));
      if (product.packing?.items.size) {
        row.packedLots=[...product.packing.items.keys()].map(unit=>{
          const label=this.identity(unit).code,trace=this.packingTrace(unit);
          return trace?.lot ? label+' · '+trace.lot : label;
        });
      }
      const tapeLot=this.runtime?.packingChallenge?.attempt?.boxTapeLots?.[id.objectId];
      if(tapeLot)row.tapeLot=tapeLot;
      return row;
    }
    const packed=product.packing && [...product.packing.items.keys()].find(unit=>unit.sourceEntry?.id===box.entryId);
    if (packed) return {...this.describe(packed),place:id.code+' · '+place};
    return {...row,code:box.boxId,traceId:box.entryId,name:box.name,sku:box.sku,type:'Caja',units:1,massKg:Number(box.unitMassKg)||0,orders:box.lotId,lot:box.lotId,
      quality:box.quality||row.quality,defect:box.defect||row.defect,contents:[],place:id.code+' · '+place};
  }
  catalogPhoto(row,box) {
    if(!box && (row.contents?.length || row.units!==1 || /^pallet$/i.test(row.type)))return null;
    return photos.forSku(row.sku);
  }
  sections(rows,selected){
    const op=this.operations,inspections=Object.fromEntries(op.inspections);
    const pages=data.terminalPages({},rows,selected,[],{inspections}).filter(page=>page.name!=='Trazabilidad');
    const order=selected?.purchase,reading=pages.find(page=>page.name==='Lectura');
    if(order && reading)reading.lines.splice(1,0,order.brand+' · '+order.category,'Origen · '+order.origin,'Proveedor · '+order.supplier,order.id+' · '+order.lot,'Precio unitario · '+supplies.money(order.unitPriceCents));
    if(selected?.article && reading){
      const article=selected.article;
      reading.lines.splice(1,0,article.brand+' · '+article.category,'Origen · '+article.origin,'Existencia inicial · '+selected.lot,
        ...article.offers.map(offer=>'Reposición · '+offer.supplier+' · '+supplies.money(offer.unitPriceCents)));
    }
    if(selected?.packedLots?.length && reading)reading.lines.push('Unidades empacadas',...selected.packedLots);
    if(selected?.tapeLot && reading)reading.lines.push('Lote de cinta · '+selected.tapeLot);
    const supply=this.runtime?.packingChallenge?.supplyStatus?.();
    if(supply)pages.push({name:'Compras de empaque',lines:supply.purchases?.length?[...supply.purchases].reverse().map(o=>o.id+' · '+o.lot+' · '+o.quantity+' × '+o.name+' · '+o.supplier+' · '+supplies.money(o.totalCents)):['Las compras se registran al recibir material en la mesa.']});
    if(this.missionTablet)pages.splice(1,0,...this.missionTablet.pages());
    // Queued units can have no mesh yet. Include their native quantity exactly once.
    const seen=new Set(rows.map(row=>row.objectId));
    const physical=rows.concat(this.nativeLoads.filter(o=>!seen.has(o.id)).map(o=>({sku:o.sku,place:o.location,units:o.units,ownerId:o.location})));
    pages.find(page=>page.name==='Existencias físicas').lines=data.physicalInventory(physical).map(o=>o.sku+' · '+o.quantity+' ud · '+o.place);
    const unit=id=>this.codes.get(id)||id;
    if(selected)pages.push({name:'Recorrido de la carga',lines:op.movements.filter(o=>o.id===(selected.traceId||selected.objectId)).slice().reverse().map(o=>o.kind+' · '+o.place+' · '+stamp(o.time))});
    pages.push({name:'Recepción y lotes',lines:op.orders.map(o=>o.id+' · '+o.sku+' · '+o.admitted+'/'+o.quantity+' admitidas · '+(o.cancelled?'Cancelado':o.admitted===o.quantity?'Completo':o.authorized?'Autorizado':'Por autorizar'))},
      {name:'Catálogo',lines:op.catalog.map(p=>p.id+' · '+p.name+' · '+p.mass+' kg')},
      {name:'Inspecciones',lines:[...op.inspections].reverse().map(([id,i])=>unit(id)+' · '+(i.quality==='good'?'Conforme':i.quality)+' · '+i.defect+' · '+stamp(i.time))},
      {name:'Expediciones',lines:op.shipments.slice().reverse().map(s=>unit(s.id)+' · '+s.sku+' · '+s.units+' ud · '+stamp(s.time))},
      {name:'Movimientos',lines:op.movements.slice().reverse().map(o=>unit(o.id)+' · '+o.kind+' · '+o.place+' · '+stamp(o.time)+(o.orderId?' · '+o.orderId:''))},
      {name:'Trazabilidad',lines:this.logs.slice().reverse().map(o=>o.code+' · '+o.place+' · '+(o.lot?o.lot+' · ':'')+stamp(o.time)+' · '+(o.savedAt?new Date(o.savedAt).toLocaleString('es')+' · '+o.actor:'Pendiente de guardar'))});
    return pages;
  }
  toggle(followNearby=true){this.loaded=false;this.nextRead=Date.now()+5000;return super.toggle(followNearby);}
  openMissions(){this.missionTablet?.open();}
  pressScreen(uv){if(this.opened && this.missionTablet?.press(uv))return;super.pressScreen(uv);}
  tagScan(event,product,box){
    const m=this.operations.missions,a=m?.active;
    if(a?.plan.route!=='receiving' || box)return;
    const traceId=product?.sourceEntry?.id || event.objectId;
    const destination=m.scanDestination({...event,traceId});
    if(!destination)return;
    const dock=this.operations.refs().dock;
    if(!dock?.components.palletQueue.queue.some(entry=>entry.id===destination.entryId || !destination.entryId && entry.spec.id===event.sku))return;
    if(traceId)event.traceId=traceId;
    event.demoAttempt=a.id;
    if(this.missionTablet?.authority)m.registerScan(event);
  }
  async load(){
    await super.load();
    const m=this.operations.missions;
    if(this.controller.current() && this.missionTablet?.authority && m?.active?.plan.route==='receiving')
      for(const scan of this.logs)m.registerScan(scan);
  }
  update(){
    const now=Date.now(),m=this.operations.missions;
    const awaitRoomScans=this.missionTablet?.room && this.missionTablet.authority && m?.active?.plan.route==='receiving' && m.active.scanned.length<2;
    if((this.opened || awaitRoomScans) && now>=(this.nextRead||0)){this.nextRead=now+(awaitRoomScans?2000:5000);this.loaded=false;this.load();}
    super.update();
    if(this.missionTablet && now>=(this.nextMissionUpdate||0)){this.nextMissionUpdate=now+250;this.missionTablet.tick();}
  }
  dispose(){this.missionTablet?.dispose();this.disposed=true;super.dispose();}
}

export function syncWorkspaceDemoWarehouse(editor){
  const operations=editor.lineMonitors?.extension?.operations,studio=editor.ctx.studio,client=studio?.client;
  const userId=client?.user?.id||'',roomId=studio?.room?.id||'',run=editor.simulation.runSequence;
  const level=editor.simulation.roomId,project=editor.currentProject?.id||'', generation=editor.projectGeneration;
  const same=()=>!editor.active&&editor.simulation.running&&editor.simulation.roomId===level&&editor.projectGeneration===generation&&
    editor.lineMonitors?.extension?.operations===operations&&editor.simulation.runSequence===run&&
    (editor.ctx.studio?.client?.user?.id||'')===userId&&(editor.ctx.studio?.room?.id||'')===roomId;
  if(editor.demoWarehouse&&!editor.demoWarehouse.controller.current()){editor.demoWarehouse.dispose();editor.demoWarehouse=null;}
  if(!editor.simulation.running||editor.active||editor.practiceController?.warehouse)return;
  if(!editor.demoWarehouse){
    if(!operations && editor.warehouseDockRun!==run){
      editor.warehouseDockRun=run;
      editor.hasWarehouseDock=Array.from(editor.simulation.records.values()).some(record=>
        record.components.warehouseScanner||editor.simulation.machineComponent?.(record));
    }
    if(!operations&&!editor.hasWarehouseDock)return;
    const accountJournal=userId && (roomId || operations);
    const options={current:same,canRecord:()=>studio?.room?.role!=='observer',historyScope:JSON.stringify([userId,project,level]),
      onRestartTurn:studio && (()=>{
        if(!same())return;
        if(!studio.room)return studio.restartSimulationTurn();
        if(studio.room.role==='host')return studio.connection.action({type:'simulation',action:'reset'});
      }),
      savedMessage:roomId?'Lectura guardada en la sala.':accountJournal?'Lectura guardada en tu cuenta.':'Lectura guardada en este navegador.',
      onWarehouseScans:accountJournal?event=>client.demoWarehouseScans(event,roomId):operations?publicDemoWarehouseScans:
        event=>publicDemoWarehouseScans(event,JSON.stringify([userId,project,level]),client?.user?.displayName||'Visitante')
    };
    if(operations)editor.demoWarehouse=new DemoWarehouseTerminal(editor.ctx,editor.document,operations,options);
    else editor.demoWarehouse=new PracticeWarehouseTerminal({editor,runtime:editor.simulation,manifest:{roomId:level},options,current:same},editor.ctx.renderer.domElement.ownerDocument);
  }
  editor.demoWarehouse.update();
}
