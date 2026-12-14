// Optional assignments over the stock and equipment configured for a station.
export const routes = {
  receiving: 'Recepción en muelle',
  packing: 'Empaque manual',
  dispatch: 'Despacho con robot'
};
export const roles = {operator:'Operario', supervisor:'Jefe de turno', manager:'Gerente'};
export const goals = {service:'Cumplir el pedido', time:'Reducir el tiempo', distance:'Reducir el recorrido'};
export const layouts = {
  lower:{name:'Nivel inferior', slots:[1,6]},
  middle:{name:'Nivel intermedio', slots:[2,8]},
  together:{name:'Un solo módulo', slots:[1,2]},
  custom:{name:'Distribución propia'}
};
export const incoming = ['REC-01-P01','REC-01-P02'];
const rules = {
  receiving:{quantity:2,seconds:600,meters:180,unit:'pallets'},
  packing:{quantity:4,seconds:300,meters:100,unit:'cajas'},
  dispatch:{quantity:4,seconds:600,meters:150,unit:'cajas'}
};
const has = (options,key) => Object.prototype.hasOwnProperty.call(options,key);
const bounded = n => Number.isFinite(n) && n >= 0 && n <= 1e9;
const textId = id => typeof id === 'string' && id.length > 0 && id.length <= 128;
export const defaultPlan = () => ({route:'receiving',role:'operator',goal:'service',layout:'lower',slots:[1,6],sku:'demo-carton-natural'});

function validPlan(p) {
  return !!p && has(routes,p.route) && has(roles,p.role) && has(goals,p.goal) && has(layouts,p.layout) &&
    textId(p.sku) && Array.isArray(p.slots) && p.slots.length===2 && p.slots[0]!==p.slots[1] &&
    p.slots.every(n=>Number.isInteger(n) && n>=0 && n<128);
}
function validResult(r) {
  return validPlan(r?.plan) && r.rule===1 && textId(r.id) && bounded(r.elapsed) && bounded(r.distance) &&
    bounded(r.quantity) && bounded(r.target) && r.target>0 && bounded(r.seconds) && bounded(r.meters) &&
    ['passed','missed','stopped'].includes(r.outcome);
}
function validAttempt(a) {
  return validPlan(a?.plan) && textId(a.id) && bounded(a.started) && bounded(a.odometer) &&
    bounded(a.target) && a.target>0 && bounded(a.seconds) && bounded(a.meters) &&
    Array.isArray(a.delivered) && a.delivered.length<=16 && a.delivered.every(textId) &&
    Array.isArray(a.scanned) && a.scanned.every(textId) && a.scanned.length<=2 &&
    Array.isArray(a.destinations) && a.destinations.length===(a.plan.route==='receiving'?2:0) &&
    a.destinations.every(d=>d && textId(d.sku) && textId(d.code) && textId(d.palletId) &&
      (d.entryId===undefined || textId(d.entryId) && bounded(d.units) && d.units>0)) &&
    (a.plan.route!=='dispatch' || textId(a.orderId));
}
export function ruleText(route,goal,limits=rules[route]) {
  const rule=rules[route], count=limits.target??limits.quantity;
  const condition=goal==='time'?' en '+limits.seconds+' s o menos':goal==='distance'?' con un máximo de '+limits.meters+' m de montacargas':'';
  return 'Meta: '+count+' '+rule.unit+condition+'.';
}
function comparable(r,other) {
  return r.rule===other.rule && r.plan.route===other.plan.route && r.plan.goal===other.plan.goal &&
    r.target===other.target && r.seconds===other.seconds && r.meters===other.meters &&
    (r.plan.route!=='dispatch' || r.plan.sku===other.plan.sku);
}
export function comparableResults(results, reference) {
  return results.filter(row => comparable(row, reference));
}
export function bestResult(results,reference) {
  return results.filter(r=>r.outcome==='passed' && comparable(r,reference)).sort((a,b)=>
    reference.plan.goal==='distance'?a.distance-b.distance || a.elapsed-b.elapsed:a.elapsed-b.elapsed || a.distance-b.distance)[0];
}
function copy(value) {return JSON.parse(JSON.stringify(value));}

export default class DemoMissions {
  constructor(operations,history=[],plans=[]) {
    this.operations=operations;
    this.results=history.slice(-32);
    this.active=null;
    this.plans=plans.slice(-8);
  }
  get runtime(){return this.operations.simulation;}
  odometer(){return this.operations.refs().vehicle?.components.vehicle.distance || 0;}
  cells(){const rack=this.operations.refs().rack;return rack?this.runtime.palletQueueRuntime.locations(rack):[];}
  incomingStock() {
    const {dock}=this.operations.refs();
    if(!dock)return [];
    return dock.components.palletQueue.queue.filter(entry=>entry.product && entry.units>0 &&
      this.runtime.productMetadata(entry.product).loadMode==='pallet').sort((a,b)=>a.spec.id.localeCompare(b.spec.id)).slice(0,2);
  }
  availableRoutes() {
    const {dock,rack,vehicle,assembly,dispatch}=this.operations.refs();
    return Object.fromEntries(Object.entries(routes).filter(([route])=>({
      receiving:dock&&rack&&vehicle, packing:this.operations.packingChallenge?.stationId,
      dispatch:assembly?.components.palletQueue.config.palletize&&vehicle&&dispatch
    })[route]));
  }
  initialPlan() {
    const plan=defaultPlan();
    plan.route=Object.keys(this.availableRoutes())[0] || 'receiving';
    plan.sku=this.operations.catalog[0]?.id || 'PACK';
    plan.slots=this.layoutSlots(plan.layout) || plan.slots;
    return plan;
  }
  layoutSlots(id) {
    const preferred=layouts[id]?.slots;
    if(!preferred)return null;
    const free=this.cells().filter(cell=>cell.status==='free');
    if(preferred.every(index=>free.some(cell=>cell.index===index)))return preferred.slice();
    if(id==='middle')free.sort((a,b)=>b.level-a.level||a.index-b.index);
    if(id==='together'){
      const pair=free.find(cell=>free.some(other=>other!==cell&&other.bay===cell.bay));
      if(pair)return [pair.index,free.find(other=>other!==pair&&other.bay===pair.bay).index];
    }
    return free.length>=2 ? free.slice(0,2).map(cell=>cell.index) : null;
  }
  incomingLabel(index) {return this.incomingStock()[index]?.spec.id || 'Pallet '+(index+1);}
  receiptPreview(slots) {
    const {rack,vehicle}=this.operations.refs(), api=this.runtime.palletQueueRuntime;
    if(!rack || !vehicle?.object)return null;
    const stock=rack.components.palletQueue;
    const incoming=this.incomingStock();
    if(incoming.length<2)return null;
    let from=vehicle.object.getWorldPosition(vehicle.object.position.clone()),distance=0,height=0;
    for(const [i,entry] of incoming.entries()){
      const cell=api.rackCell(stock,slots[i]);
      if(!cell || !entry.product?.object)return null;
      const pickup=entry.product.object.getWorldPosition(from.clone());
      const drop=rack.object.localToWorld(from.clone().fromArray(api.rackPoint(stock,cell)));
      distance+=Math.hypot(pickup.x-from.x,pickup.z-from.z)+Math.hypot(drop.x-pickup.x,drop.z-pickup.z);
      height=Math.max(height,drop.y);from=drop;
    }
    return {distance,height};
  }
  limits(route){
    const native=route==='packing' && this.operations.packingChallenge?.status();
    if(route==='dispatch'){
      const capacity=this.operations.refs().assembly?.components.palletQueue.config.capacity;
      return {...rules.dispatch,quantity:Math.min(capacity || rules.dispatch.quantity,16)};
    }
    return native?.available?{...rules.packing,quantity:native.requiredBoxes,seconds:native.targetSeconds}:rules[route];
  }
  start(selection) {
    if(this.active)throw Error('Ya hay una misión en curso.');
    const plan=copy(selection);
    if(!validPlan(plan))throw Error('Revisa la configuración de la misión.');
    if(!has(this.availableRoutes(),plan.route))throw Error('Vincula los equipos necesarios para esta operación.');
    if(plan.route==='receiving' && plan.layout!=='custom'){
      plan.slots=this.layoutSlots(plan.layout);
      if(!plan.slots)throw Error('Elige dos posiciones libres en el rack.');
    }
    const limits=this.limits(plan.route);
    const attempt={id:globalThis.crypto?.randomUUID?.()||'demo-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
      plan,started:this.runtime.time,odometer:this.odometer(),target:limits.quantity,seconds:limits.seconds,meters:limits.meters,
      destinations:[],scanned:[],delivered:[]};
    if(plan.route==='receiving')this.reserveIncoming(attempt);
    if(plan.route==='dispatch'){
      const op=this.operations, refs=op.refs(),assembly=refs.assembly.components.palletQueue;
      const line=new Set(refs.records.filter(r=>r.components.source||r.components.conveyor||r.components.robot).map(r=>r.id));
      const activeBoxes=[...op.simulation.sourceRuntime.entries].some(entry=>op.bindings.has(entry.id) && line.has(entry.ownerId));
      if(activeBoxes || assembly.pallets.some(p=>p.items?.length) || op.orders.some(o=>!o.cancelled && o.admitted<o.quantity))
        throw Error('Termina el lote en curso antes de preparar este pedido.');
      attempt.orderId=op.createOrder(plan.sku,attempt.target).id;
    }
    if(plan.route==='packing'){
      const challenge=this.operations.packingChallenge, state=challenge?.status();
      if(!state?.available || state.phase!=='ready')throw Error('El puesto necesita un reto nuevo. Termina el empaque en curso o reinicia la simulación para repetirlo.');
      challenge.checkSupplies();
      if(!challenge.start())throw Error('El puesto de empaque no pudo iniciar el reto.');
    }
    this.active=attempt;
    this.operations.event('demo-mission-started','Misión iniciada · '+routes[plan.route]);
  }
  reserveIncoming(attempt) {
    const op=this.operations, rack=op.refs().rack, api=this.runtime.palletQueueRuntime, cells=this.cells();
    const incoming=this.incomingStock();
    if(incoming.length<2)throw Error('La recepción necesita dos pallets en el muelle vinculado.');
    // Validate both loads before changing either reservation.
    const destinations=incoming.map((entry,i)=>{
      const p=entry.product,cell=cells.find(c=>c.index===attempt.plan.slots[i]);
      if(p.vehicleOwnerId || p.heldBy)throw Error('Apoya los pallets del muelle antes de iniciar.');
      const palletId=api.palletIdentity(p);
      if(!cell || cell.status!=='free' || api.plannedLocation(palletId))
        throw Error('Elige dos posiciones libres y comprueba que los pallets no tengan otra reserva.');
      return {entryId:entry.id,sku:entry.spec.id,units:entry.units,code:cell.code,palletId};
    });
    try{
      for(const d of destinations){
        api.assignLocation(rack,{locationCode:d.code,palletId:d.palletId});
        attempt.destinations.push(d);
      }
    }catch(error){this.releaseReservations(attempt);throw error;}
  }
  releaseReservations(a) {
    const api=this.runtime.palletQueueRuntime,rack=this.operations.refs().rack;
    for(const d of a.destinations){
      const existing=api.plannedLocation(d.palletId);
      if(existing?.record===rack && existing.locationCode===d.code)api.clearLocationAssignment(rack,d.code);
    }
  }
  scanDestination(scan) {
    const identity=scan.traceId || scan.objectId;
    return this.active?.destinations.find(d=>scan.sku===d.sku && scan.units===(d.units ?? 4) &&
      (identity && d.entryId ? identity===d.entryId : scan.code===d.sku));
  }
  registerScan(scan) {
    const a=this.active;
    if(a?.plan.route!=='receiving' || scan?.demoAttempt!==a.id)return;
    const destination=this.scanDestination(scan),id=destination?.entryId || destination?.sku;
    if(!id || a.scanned.includes(id))return;
    const entry=[...this.runtime.sourceRuntime.entries].find(e=>destination.entryId ? e.id===destination.entryId : e.spec.id===destination.sku);
    if(!entry || entry.ownerId!==this.operations.refs().dock?.id)return;
    this.operations.inspect(entry.id);
    a.scanned.push(id);
  }
  shipment(row) {
    const a=this.active;
    if(a?.plan.route!=='dispatch')return;
    for(const member of row.contents){
      if(this.operations.bindings.get(member.id)===a.orderId && !a.delivered.includes(member.id))a.delivered.push(member.id);
    }
    if(a.delivered.length>=a.target)this.finish();
  }
  quantity(a=this.active) {
    if(!a)return 0;
    if(a.plan.route==='packing'){
      const state=this.operations.packingChallenge.status();
      return state.phase==='completed'?a.target:Math.min(a.target,state.palletized);
    }
    return a.delivered.length;
  }
  observe() {
    const a=this.active;
    if(!a)return;
    if(a.plan.route==='receiving'){
      const cells=this.cells(),{vehicle,rack}=this.operations.refs();
      a.delivered=a.destinations.filter(d=>{
        if(!a.scanned.includes(d.entryId || d.sku))return false;
        const cell=cells.find(c=>c.code===d.code && c.palletId===d.palletId);
        if(!cell)return false;
        const entry=[...this.runtime.sourceRuntime.entries].find(e=>d.entryId ? e.id===d.entryId : e.spec.id===d.sku);
        return entry?.ownerId===rack.id && entry.units===(d.units ?? 4) && entry.lineage?.includes(vehicle.id);
      }).map(d=>d.entryId || d.sku);
      if(a.delivered.length===a.target)this.finish();
    }else if(a.plan.route==='packing' && this.operations.packingChallenge.status().phase==='completed')this.finish();
  }
  instruction(){
    const a=this.active;
    if(!a)return '';
    if(a.plan.route==='packing')return this.operations.packingChallenge.status().instruction;
    if(a.plan.route==='receiving'){
      const d=a.destinations.find(d=>!a.delivered.includes(d.entryId || d.sku));
      if(!d)return 'Verifica la recepción en la tableta.';
      if(!a.scanned.includes(d.entryId || d.sku))return 'Lee la etiqueta del pallet '+d.sku+' en '+this.operations.refs().dock.object.name+'.';
      return 'Conduce el montacargas y deposita '+d.sku+' en '+d.code+'.';
    }
    const order=this.operations.orders.find(o=>o.id===a.orderId);
    if(!order || order.cancelled)return 'El pedido fue cancelado. Finaliza el intento desde Misiones.';
    if(!order.authorized)return 'En el monitor junto a la banda, abre Recepción y autoriza el lote '+order.id+'.';
    const snapshot=this.operations, dispatch=snapshot.refs().dispatch;
    const pallet=[...this.runtime.sourceRuntime.entries].find(e=>e.members?.some(m=>snapshot.bindings.get(m.id)===a.orderId));
    if(pallet?.ownerId===dispatch.id)return 'En el monitor de Recepción, selecciona el pallet, inspecciónalo y confirma Expedir.';
    if(pallet)return 'Recoge el pallet del lote '+order.id+' y deposítalo en '+dispatch.object.name+'.';
    return 'Arranca la línea en el panel y supervisa al robot. Entradas del pedido: '+order.admitted+'/'+order.quantity+'.';
  }
  finish(stopped=false) {
    const a=this.active;if(!a)return;
    const elapsed=Math.max(0,this.runtime.time-a.started),distance=Math.max(0,this.odometer()-a.odometer);
    const quantity=this.quantity(a);
    const met=quantity>=a.target && (a.plan.goal==='service' || (a.plan.goal==='time'?elapsed<=a.seconds:distance<=a.meters));
    const result={id:a.id,rule:1,plan:a.plan,target:a.target,seconds:a.seconds,meters:a.meters,quantity,elapsed,distance,
      outcome:stopped?'stopped':met?'passed':'missed'};
    if(a.plan.route==='receiving')this.releaseReservations(a);
    if(stopped && a.plan.route==='dispatch'){
      const order=this.operations.orders.find(o=>o.id===a.orderId);
      if(order && !order.cancelled && order.admitted<order.quantity)this.operations.cancelOrder(order.id);
    }
    this.results=[...this.results.slice(-31),result];this.active=null;
    this.operations.event('demo-mission-finished','Misión finalizada · '+routes[a.plan.route]);
    return result;
  }
  savePlan(plan){
    if(!validPlan(plan))throw Error('Revisa el plan antes de guardarlo.');
    const samePlan=p=>JSON.stringify(p)===JSON.stringify(plan);
    if(!this.plans.some(samePlan))this.plans=[...this.plans.slice(-7),copy(plan)];
  }
  exportState(){return copy({active:this.active,results:this.results,plans:this.plans});}
  restore(state){
    this.active=validAttempt(state?.active)?copy(state.active):null;
    this.results=Array.isArray(state?.results)?copy(state.results.filter(validResult).slice(-32)):[];
    this.plans=Array.isArray(state?.plans)?copy(state.plans.filter(validPlan).slice(-8)):[];
  }
  mergeHistory(rows){
    if(!Array.isArray(rows))return;
    this.results=[...new Map([...rows.filter(validResult),...this.results].map(row=>[row.id,row])).values()].slice(-32);
  }
}
