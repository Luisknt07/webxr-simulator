// Optional assignments over the public demonstration's actual stock and machines.
// The demonstration also runs without an assignment.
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
    Array.isArray(a.scanned) && a.scanned.every(s=>incoming.includes(s)) && a.scanned.length<=2 &&
    Array.isArray(a.destinations) && a.destinations.length===(a.plan.route==='receiving'?2:0) &&
    a.destinations.every(d=>d && incoming.includes(d.sku) && textId(d.code) && textId(d.palletId)) &&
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
  cells(){return this.runtime.palletQueueRuntime.locations(this.operations.refs().rack);}
  receiptPreview(slots) {
    const {rack,vehicle}=this.operations.refs(), api=this.runtime.palletQueueRuntime;
    if(!rack || !vehicle?.object)return null;
    const stock=rack.components.palletQueue;
    let from=vehicle.object.getWorldPosition(vehicle.object.position.clone()),distance=0,height=0;
    for(const [i,sku] of incoming.entries()){
      const entry=[...this.runtime.sourceRuntime.entries].find(e=>e.spec.id===sku);
      const cell=api.rackCell(stock,slots[i]);
      if(!cell || !entry?.product?.object || entry.ownerId!==entry.product.record?.components.product.config.sourceId)return null;
      const pickup=entry.product.object.getWorldPosition(from.clone());
      const drop=rack.object.localToWorld(from.clone().fromArray(api.rackPoint(stock,cell)));
      distance+=Math.hypot(pickup.x-from.x,pickup.z-from.z)+Math.hypot(drop.x-pickup.x,drop.z-pickup.z);
      height=Math.max(height,drop.y);from=drop;
    }
    return {distance,height};
  }
  limits(route){
    const native=route==='packing' && this.runtime.packingChallenge?.status();
    return native?.available?{...rules.packing,quantity:native.requiredBoxes,seconds:native.targetSeconds}:rules[route];
  }
  start(selection) {
    if(this.active)throw Error('Ya hay una misión en curso.');
    const plan=copy(selection);
    if(!validPlan(plan))throw Error('Revisa la configuración de la misión.');
    if(!this.operations.refs().vehicle)throw Error('Esta misión necesita un montacargas en la instalación.');
    if(plan.route==='receiving' && plan.layout!=='custom')plan.slots=layouts[plan.layout].slots.slice();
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
        throw Error('Termina el lote en curso antes de preparar este pedido de cuatro cajas.');
      attempt.orderId=op.createOrder(plan.sku,attempt.target).id;
    }
    if(plan.route==='packing'){
      const challenge=this.runtime.packingChallenge, state=challenge?.status();
      if(!state?.available || state.phase!=='ready')throw Error('El puesto necesita un reto nuevo. Termina el empaque en curso o reinicia la demostración para repetirlo.');
      challenge.checkSupplies();
      if(!challenge.start())throw Error('El puesto de empaque no pudo iniciar el reto.');
    }
    this.active=attempt;
    this.operations.event('demo-mission-started','Misión iniciada · '+routes[plan.route]);
  }
  reserveIncoming(attempt) {
    const op=this.operations, rack=op.refs().rack, api=this.runtime.palletQueueRuntime, cells=this.cells();
    // Validate both loads before changing either reservation.
    const destinations=incoming.map((sku,i)=>{
      const entry=[...this.runtime.sourceRuntime.entries].find(e=>e.spec.id===sku);
      const p=entry?.product, dock=p?.record?.components.product.config.sourceId, cell=cells.find(c=>c.index===attempt.plan.slots[i]);
      if(!dock || entry.ownerId!==dock || p.vehicleOwnerId || p.heldBy || entry.units!==4)
        throw Error('La recepción necesita los dos pallets completos en REC-01. Reinicia la demostración para repetir con el mismo inventario.');
      const palletId=api.palletIdentity(p);
      if(!cell || cell.status!=='free' || api.plannedLocation(palletId))
        throw Error('Elige dos posiciones libres y comprueba que los pallets no tengan otra reserva.');
      return {sku,code:cell.code,palletId};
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
  registerScan(scan) {
    const a=this.active;
    if(a?.plan.route!=='receiving' || scan?.demoAttempt!==a.id || !incoming.includes(scan.code) ||
        scan.code!==scan.sku || scan.units!==4 || a.scanned.includes(scan.code))return;
    const entry=[...this.runtime.sourceRuntime.entries].find(e=>e.spec.id===scan.code && e.units===4);
    if(!entry)return;
    this.operations.inspect(entry.id);
    a.scanned.push(scan.code);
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
      const state=this.runtime.packingChallenge.status();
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
        if(!a.scanned.includes(d.sku))return false;
        const cell=cells.find(c=>c.code===d.code && c.palletId===d.palletId);
        if(!cell)return false;
        const entry=[...this.runtime.sourceRuntime.entries].find(e=>e.spec.id===d.sku);
        return entry?.ownerId===rack.id && entry.units===4 && entry.lineage?.includes(vehicle.id);
      }).map(d=>d.sku);
      if(a.delivered.length===a.target)this.finish();
    }else if(a.plan.route==='packing' && this.runtime.packingChallenge.status().phase==='completed')this.finish();
  }
  instruction(){
    const a=this.active;
    if(!a)return '';
    if(a.plan.route==='packing')return this.runtime.packingChallenge.status().instruction;
    if(a.plan.route==='receiving'){
      const d=a.destinations.find(d=>!a.delivered.includes(d.sku));
      if(!d)return 'Verifica la recepción en la tableta.';
      if(!a.scanned.includes(d.sku))return 'En REC-01, lee la etiqueta del pallet '+d.sku+' con el lector WMS.';
      return 'Conduce el montacargas y deposita '+d.sku+' en '+d.code+'.';
    }
    const order=this.operations.orders.find(o=>o.id===a.orderId);
    if(!order || order.cancelled)return 'El pedido fue cancelado. Finaliza el intento desde Misiones.';
    if(!order.authorized)return 'En el monitor junto a la banda, abre Recepción y autoriza el lote '+order.id+'.';
    const snapshot=this.operations, dispatch=snapshot.refs().dispatch;
    const pallet=[...this.runtime.sourceRuntime.entries].find(e=>e.members?.some(m=>snapshot.bindings.get(m.id)===a.orderId));
    if(pallet?.ownerId===dispatch.id)return 'En el monitor de Recepción, selecciona el pallet, inspecciónalo y confirma Expedir.';
    if(pallet)return 'Recoge el pallet del lote '+order.id+' en R1 y deposítalo en el camión DES-01.';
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
