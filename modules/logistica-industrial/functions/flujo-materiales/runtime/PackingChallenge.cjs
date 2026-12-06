'use strict';
const {isClosed} = require('../../../../../packages/physics/shared/packing-box.cjs');
const PackingBoxLid = require('./PackingBoxLid.cjs');

const transitions = new Map([
  ['closePackingBox', {from:'open', to:'closed', event:'packing-box-closed', message:'Solapas cerradas. Aplica cinta sobre la junta.'}],
  ['tapePackingBox', {from:'closed', to:'sealed', event:'packing-box-taped', message:'Caja precintada y lista para trasladar.'}],
  ['untapePackingBox', {from:'sealed', to:'closed', event:'packing-box-untaped', message:'Cinta retirada. Ya puedes abrir las solapas.'}],
  ['openPackingBox', {from:'closed', to:'open', event:'packing-box-opened', message:'Caja abierta. Puedes retirar las unidades.'}]
]);

// The queue component owns the stopwatch and registrations so the ordinary
// execution checkpoint replicates one authoritative attempt to every headset.
class PackingChallenge {
  constructor(THREE, runtime) {
    this.THREE = THREE;
    this.runtime = runtime;
    this.boxes = new Set();
    this.units = new Set();
    this.lids = new Map();
    this.movingLids = new Set();
  }

  bind() {
    this.stationId = null;
    this.boxes.clear();
    this.units.clear();
    for (const record of this.runtime.records.values()) {
      const config = record.components.palletQueue?.config;
      if (!config?.palletize || !config.packingBoxPrefix || !config.packingUnitPrefix || !this.runtime.records.get(config.packingRackId)?.components.palletQueue?.rack) continue;
      this.stationId = record.id;
      for (const product of this.runtime.products.values()) {
        const cfg = product.record?.components.product?.config;
        if (cfg?.sku?.startsWith(config.packingBoxPrefix) && product.packing) this.boxes.add(product.record.id);
        else if (cfg?.sku?.startsWith(config.packingUnitPrefix) && !product.packing) this.units.add(product.record.id);
      }
      record.components.palletQueue.packingAttempt = {phase:'ready', started:0, finished:0, scanned:[], sealed:[], palletId:''};
      break;
    }
    this.restoreLids();
  }

  get station() { return this.runtime.records.get(this.stationId)?.components.palletQueue; }
  get attempt() { return this.station?.packingAttempt; }
  get quota() { return this.station?.config.packingUnitsPerBox || 3; }

  product(id) {
    const object = this.runtime.records.get(id)?.object;
    return object && this.runtime.products.get(object);
  }

  start() { return this.stationId && this.runtime.command(this.stationId, 'startPackingChallenge'); }
  checkSupplies() {
    if (this.boxes.size < this.station.config.capacity || this.units.size < this.station.config.capacity * this.quota) throw Error('Faltan cajas o productos de la misión en esta instalación.');
    if ([...this.boxes].some(key => this.product(key)?.packing?.items.size)) throw Error('Vacía las cajas de la estación antes de iniciar el cronómetro.');
    if ([...this.boxes].some(key => isClosed(this.product(key)?.packing)) || this.station.queue.length) throw Error('Prepara las cajas abiertas y el pallet vacío antes de iniciar el cronómetro.');
  }
  scanRegister() {
    const attempt = this.attempt;
    if (attempt?.phase !== 'running') return null;
    return {stationId:this.stationId, started:attempt.started, scanned:attempt.scanned.slice()};
  }
  syncScanRegister(register) {
    const attempt = this.attempt;
    if (!register || attempt?.phase !== 'running' || register.stationId !== this.stationId ||
        register.started !== attempt.started || !Array.isArray(register.scanned)) return;
    attempt.scanned = [...new Set(register.scanned.filter(id => this.units.has(id)))];
  }
  registerScan(product) {
    const id = product?.record?.id;
    if (this.attempt?.phase !== 'running' || !this.units.has(id) || this.attempt.scanned.includes(id)) return false;
    return this.runtime.command(this.stationId, 'registerPackingScan', id);
  }
  isBoxAction(action) { return transitions.has(action); }

  requestBox(product, action) {
    if (!this.isBoxAction(action) || !product?.packing || this.product(product.record?.id) !== product) throw Error('Selecciona una caja de embalaje disponible.');
    const ctx = this.runtime.ctx;
    const eye = ctx.vrMode && ctx.renderer?.xr?.getCamera ? ctx.renderer.xr.getCamera(ctx.camera) : ctx.camera;
    if (eye) {
      product.object.updateWorldMatrix(true,false);
      const bounds = product.bounds.clone().applyMatrix4(product.object.matrixWorld);
      if (bounds.distanceToPoint(eye.getWorldPosition(new this.THREE.Vector3())) > 1.8) throw Error('Acércate a la caja para manipular las solapas o la cinta.');
    }
    return this.runtime.command(product.record.id, action);
  }

  applyBox(product, action) {
    const transition = transitions.get(action);
    if (!this.runtime.running || !transition || !product?.packing) return false;
    const packing = product.packing, id = product.record.id;
    const state = packing.sealed ? 'sealed' : isClosed(packing) ? 'closed' : 'open';
    if (state === transition.to) return true;
    if (state !== transition.from) throw Error(state === 'sealed' ? 'Retira la cinta antes de abrir las solapas.' :
      state === 'open' ? 'Cierra las solapas antes de aplicar la cinta.' : 'Comprueba el estado de la caja.');
    if (product.heldBy || product.packedInto || product.palletAssemblyOwner || product.vehicleOwnerId || product.vehicleReservedBy ||
        product.robotOwnerId || product.robotReservedBy || product.processorLocked || product.item?.palletOwnerId || product.item?.beltId ||
        this.runtime.records.get(product.sourceEntry?.ownerId)?.components.palletQueue) throw Error('Deja la caja en la mesa para manipularla.');
    const scored = this.attempt?.phase === 'running' && this.boxes.has(id);
    if (scored && (action === 'closePackingBox' || action === 'tapePackingBox') &&
        (packing.items.size !== this.quota || ![...packing.items.keys()].every(unit => this.units.has(unit.record?.id) && this.attempt.scanned.includes(unit.record.id)))) {
      throw Error('La caja necesita '+this.quota+' productos escaneados dentro para precintarla.');
    }
    packing.closed = transition.to !== 'open';
    packing.sealed = transition.to === 'sealed';
    if (scored && packing.sealed && !this.attempt.sealed.includes(id)) this.attempt.sealed.push(id);
    if (scored && action === 'untapePackingBox') this.attempt.sealed = this.attempt.sealed.filter(key => key !== id);
    this.syncLid(product, false);
    if (action === 'closePackingBox' || action === 'openPackingBox') {
      this.runtime.manualProducts.rigidWorld.remove(product);
      this.runtime.invalidateCollision(product.object);
    }
    this.runtime.event(id, transition.event, transition.message);
    return true;
  }

  allowsUnit(box, unit) {
    if (isClosed(box.packing)) return false;
    if (this.attempt?.phase !== 'running' || !this.boxes.has(box.record?.id)) return true;
    return this.units.has(unit.record?.id) && this.attempt.scanned.includes(unit.record.id) && box.packing.items.size < this.quota;
  }

  allowsPallet(record, product) {
    if (record.id !== this.stationId) return true;
    const id = product.record?.id;
    return this.boxes.has(id) && !!product.packing?.sealed && (this.attempt?.phase === 'ready' || this.attempt?.sealed.includes(id));
  }

  perform(action, id) {
    const attempt = this.attempt;
    if (!attempt) return false;
    if (action === 'startPackingChallenge') {
      if (attempt.phase === 'running') return true;
      if (attempt.phase === 'completed') throw Error('Reinicia el escenario para medir un nuevo intento con las cajas vacías.');
      this.checkSupplies();
      attempt.phase = 'running';
      attempt.started = this.runtime.time;
      this.runtime.event(this.stationId,'packing-started','Comienza el reto de empaque.');
      return true;
    }
    if (attempt.phase !== 'running') return false;
    const product = this.product(id);
    if (action === 'registerPackingScan') {
      if (!this.units.has(id) || !product || product.packedInto) return false;
      if (!attempt.scanned.includes(id)) attempt.scanned.push(id);
      return true;
    }
    return action === 'tapePackingBox' && this.boxes.has(id) && this.applyBox(product, action);
  }

  palletized() {
    const attempt = this.attempt;
    if (!attempt) return 0;
    if (attempt.palletId) {
      const pallet = [...this.runtime.sourceRuntime.entries].find(entry => entry.id === attempt.palletId);
      return (pallet?.members || []).filter(member => attempt.sealed.includes(member.product?.record?.id)).length;
    }
    return this.station.queue.filter(entry => attempt.sealed.includes(entry.product?.record?.id)).length;
  }

  update() {
    const attempt = this.attempt;
    if (attempt?.phase !== 'running') return;
    const station = this.station;
    if (!attempt.palletId && station.pallets[0].sealed) attempt.palletId = station.pallets[0].assemblyProduct?.sourceEntry?.id || '';
    if (!attempt.palletId) return;
    const rack = this.runtime.records.get(station.config.packingRackId)?.components.palletQueue;
    const delivery = rack?.queue.find(entry => entry.id === attempt.palletId);
    if (delivery && delivery.members?.length === station.config.capacity && delivery.members.every(member => attempt.sealed.includes(member.product?.record?.id)) &&
        delivery.lineage.some(id => this.runtime.records.get(id)?.components.vehicle)) {
      attempt.phase = 'completed';
      attempt.finished = this.runtime.time;
      this.runtime.event(this.stationId,'packing-completed','Reto completado: pallet entregado en la estantería.');
    }
  }

  nextTask(boxProgress, readyBoxId, palletized) {
    const attempt = this.attempt;
    if (attempt.phase === 'ready') return {step:'start', instruction:'Pulsa el reloj de la mesa para iniciar el reto.'};
    if (attempt.phase === 'completed') return {step:'done', instruction:'Pallet entregado. Tiempo final registrado.'};
    if (palletized >= this.station.config.capacity) return {step:'deliver', targetId:this.station.config.packingRackId, instruction:'Lleva el pallet con el montacargas a la estantería.'};
    const full = boxProgress.find(row => row.id === readyBoxId);
    if (full?.closed) return {step:'tape', targetId:full.id, instruction:'Toma la cinta y recorre la junta de extremo a extremo.'};
    if (full) return {step:'fold', targetId:full.id, instruction:'Toca una solapa de la caja llena para cerrarla.'};
    const looseBox = boxProgress.find(row => row.sealed && this.product(row.id) && !this.station.queue.some(entry => entry.product?.record?.id === row.id));
    if (looseBox && attempt.sealed.length > palletized) {
      if (this.product(looseBox.id).heldBy) return {step:'stack',targetId:this.stationId,instruction:'Suelta la caja en el pallet de suelo.'};
      return {step:'pallet', targetId:looseBox.id, instruction:'Toma la caja precintada y llévala al pallet de suelo.'};
    }
    const looseUnits = attempt.scanned.map(id => this.product(id)).filter(unit => unit && !unit.packedInto);
    if (looseUnits.some(unit => unit.heldBy)) {
      const box = boxProgress.find(row => !row.closed && row.count > 0 && row.count < this.quota) || boxProgress.find(row => !row.closed);
      return {step:'insert',targetId:box?.id,instruction:'Suelta el producto dentro de una caja abierta.'};
    }
    if (looseUnits.length) return {step:'pack', targetId:looseUnits[0].record.id, instruction:'Toma el producto registrado para llevarlo a la caja.'};
    const targetId = [...this.units].find(id => !attempt.scanned.includes(id) && this.product(id));
    return {step:'scan',targetId,instruction:'Usa el lector de la mesa para escanear un producto.'};
  }

  status() {
    const attempt = this.attempt;
    if (!attempt) return {available:false};
    const requiredBoxes = this.station.config.capacity, targetSeconds = this.station.config.packingTargetSeconds || 300;
    const elapsed = attempt.phase === 'ready' ? 0 : Math.max(0, (attempt.phase === 'completed' ? attempt.finished : this.runtime.time) - attempt.started);
    const palletized = attempt.phase === 'completed' ? requiredBoxes : this.palletized();
    const boxProgress = [...this.boxes].map(id => {
      const packing = this.product(id)?.packing;
      return {id, count:packing?.items.size ?? (attempt.sealed.includes(id) ? this.quota : 0),
        closed:!!packing && isClosed(packing), sealed:attempt.sealed.includes(id)};
    });
    const readyBoxId = boxProgress.find(row => !row.sealed && row.count === this.quota)?.id;
    return {available:true, phase:attempt.phase, elapsed, targetSeconds, scanned:attempt.scanned.length, sealed:attempt.sealed.length, palletized,
      requiredBoxes, unitsPerBox:this.quota, readyBoxId, boxProgress, ...this.nextTask(boxProgress,readyBoxId,palletized)};
  }

  syncLid(product, snap) {
    let lid = this.lids.get(product.object);
    if (!lid) {
      lid = new PackingBoxLid(this.THREE, product);
      this.lids.set(product.object, lid);
    }
    lid.closed = isClosed(product.packing);
    lid.sealed = Boolean(product.packing.sealed);
    if (snap) {
      lid.snap(lid.closed, lid.sealed);
      this.movingLids.delete(lid);
    } else this.movingLids.add(lid);
  }
  updateLids(seconds) {
    for (const lid of this.movingLids) if (lid.step(lid.closed, lid.sealed, seconds)) this.movingLids.delete(lid);
  }
  restoreLids(animate = false) {
    const seen = new Set();
    for (const products of [this.runtime.products,this.runtime.processorRuntime.archive]) {
      for (const product of products.values()) if (product.packing) {
        seen.add(product.object);
        const lid = this.lids.get(product.object);
        if (!animate || !lid) this.syncLid(product, true);
        else if (lid.closed !== isClosed(product.packing) || lid.sealed !== Boolean(product.packing.sealed)) this.syncLid(product, false);
      }
    }
    for (const object of this.lids.keys()) if (!seen.has(object)) this.removeLid(object);
  }
  removeLid(object) {
    const lid = this.lids.get(object);
    this.movingLids.delete(lid);
    lid.dispose();
    this.lids.delete(object);
  }
  clearLids() { for (const object of this.lids.keys()) this.removeLid(object); }
}
module.exports = PackingChallenge;
