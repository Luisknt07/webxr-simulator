'use strict';
const {isClosed} = require('../../../../../packages/physics/shared/packing-box.cjs');
const PackingBoxLid = require('./PackingBoxLid.cjs');
const {normalizeCatalog} = require('../schema/productSources.js');
const {matches, articleFor} = require('../schema/packing-supplies.cjs');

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
    this.generated = new Map();
    this.lids = new Map();
    this.movingLids = new Set();
  }

  bind() {
    this.stationId = null;
    this.supplyRecord = null;
    this.baseCatalog = [];
    this.generated.clear();
    this.boxes.clear();
    this.units.clear();
    for (const record of this.runtime.records.values()) {
      const config = record.components.palletQueue?.config;
      const legacy = config && config.packingEnabled === undefined && config.packingBoxPrefix && config.packingUnitPrefix;
      if (!config?.palletize || (!config.packingEnabled && !legacy)) continue;
      this.stationId = record.id;
      const tray = this.runtime.records.get(config.packingSupplySourceId);
      if (tray?.components.source) {
        this.supplyRecord = tray;
        this.baseCatalog = normalizeCatalog(tray.components.source.config.catalog);
      }
      for (const product of this.runtime.products.values()) {
        const productConfig = product.record?.components.product?.config;
        if (!productConfig) continue;
        const linked = productConfig.packingStationId === record.id;
        const legacyProduct = legacy && !productConfig.packingStationId;
        if (product.packing) {
          if (linked || legacyProduct && productConfig.sku?.startsWith(config.packingBoxPrefix)) this.boxes.add(product.record.id);
        } else if (linked || legacyProduct && (productConfig.sku?.startsWith(config.packingUnitPrefix) ||
          this.baseCatalog.some(spec => spec.type !== 'tote' && matches(productConfig.sku,spec.id)))) this.units.add(product.record.id);
      }
      record.components.palletQueue.packingAttempt = {phase:'ready', started:0, finished:0, scanned:[], sealed:[], palletId:''};
      break;
    }
    this.restoreLids();
  }

  get station() { return this.runtime.records.get(this.stationId)?.components.palletQueue; }
  get attempt() { return this.station?.packingAttempt; }
  get quota() { return this.station?.config.packingUnitsPerBox || 3; }
  get tapePerRoll() { return this.station?.config.packingTapePerRoll || 6; }
  get tapeRemaining() { return this.attempt?.tapeRemaining ?? this.tapePerRoll; }

  idOf(product) { return product?.record?.id || product?.sourceEntry?.id; }

  product(id) {
    const object = this.runtime.records.get(id)?.object;
    return (object && this.runtime.products.get(object)) || this.generated.get(id);
  }

  materialized(entry, product = entry?.product) {
    if (!this.supplyRecord || entry?.originId !== this.supplyRecord.id || !product) return;
    this.generated.set(entry.id, product);
    if (entry.spec.type === 'tote') {
      this.runtime.manualProducts.enablePacking(product);
      this.boxes.add(entry.id);
      if (!this.lids.has(product.object)) this.syncLid(product, true);
    } else this.units.add(entry.id);
  }

  forgetGenerated(entry) {
    const product = this.generated.get(entry.id);
    if (!product) return;
    this.generated.delete(entry.id);
    this.units.delete(entry.id);
    this.boxes.delete(entry.id);
    if (this.lids.has(product.object)) this.removeLid(product.object);
  }

  supplyStatus() {
    if (!this.supplyRecord || !this.attempt) return null;
    const source = this.supplyRecord.components.source;
    const catalog = this.baseCatalog.concat(this.attempt.extraCatalog || []);
    const purchases = this.attempt.purchases || [];
    const stock = Object.fromEntries(catalog.map(spec => [spec.id, {ordered:0, available:0, pending:0}]));
    for (const order of purchases) if (stock[order.sku]) stock[order.sku].ordered += order.quantity;
    for (const entry of source.queue) {
      if (!entry.product?.object.visible && stock[entry.spec.id]) stock[entry.spec.id].pending += entry.units;
    }
    for (const group of [this.units, this.boxes]) for (const id of group) {
      const product = this.product(id);
      if (!this.isLoose(id) || product.heldBy || product.packing?.items.size || (product.packing && isClosed(product.packing))) continue;
      const sku = product.sourceEntry?.spec.id || catalog.find(spec => matches(product.record?.components.product?.config.sku, spec.id))?.id;
      if (stock[sku]) stock[sku].available += product.sourceEntry?.units || 1;
    }
    return {catalog, stock, purchases, queued:source.queue.length, capacity:source.config.capacity, front:source.queue[0]?.spec.name,
      canCreate:(this.attempt.extraCatalog || []).length < 4, tapeRemaining:this.tapeRemaining, tapePerRoll:this.tapePerRoll};
  }

  requireFit(spec) {
    if (spec.type === 'tote') return;
    const size = new this.THREE.Vector3(spec.width,spec.height,spec.depth);
    const carton = this.baseCatalog.find(row => row.type === 'tote');
    if (!carton || this.runtime.manualProducts.cartonCapacity(carton,size) < this.quota) throw Error('Las dimensiones no permiten colocar '+this.quota+' unidades en la caja de empaque.');
    if (spec.mass * this.quota + carton.mass > 25) throw Error('La caja llena superaría los 25 kg de manipulación manual.');
  }

  createSupplyProduct(values) {
    const supply = this.supplyStatus();
    if (!supply || !this.runtime.running) throw Error('La mesa de empaque está inactiva.');
    if (!supply.canCreate) throw Error('Ya hay cuatro referencias personalizadas en este intento.');
    const template = this.baseCatalog.find(row => (values?.templateId ? row.id === values.templateId : row.type === values?.type) && row.type !== 'tote');
    if (!template) throw Error('Elige un tipo de producto de la mesa.');
    let number = 1;
    while (supply.catalog.some(row => row.id === 'EMP-'+number)) number++;
    const row = {...template, id:values.id || 'EMP-'+number, name:values.name ?? template.name+' '+number};
    for (const key of ['width','height','depth','color','mass']) if (values[key] !== undefined) row[key] = values[key];
    const spec = normalizeCatalog([row])[0];
    if (!spec || spec.id === 'PACK-TAPE' || supply.catalog.some(item => item.id === spec.id)) throw Error('La referencia ya existe o es inválida.');
    spec.templateId = template.id;
    this.requireFit(spec);
    this.attempt.extraCatalog = [...(this.attempt.extraCatalog || []),spec];
    this.runtime.event(this.stationId,'packing-sku-created','Nuevo SKU de empaque: '+spec.name+' ('+spec.id+').');
    return spec;
  }

  article(id) {
    const extra = this.attempt?.extraCatalog?.find(row => row.id === id);
    return articleFor(id, extra?.templateId || (extra && this.baseCatalog.find(row => row.type === extra.type)?.id));
  }

  purchase(id, name, quantity, supplierId) {
    const article = this.article(id);
    if (!article) throw Error('La referencia carece de ficha de abastecimiento.');
    const offer = article.offers.find(row => row.supplierId === (supplierId ?? article.offers[0].supplierId));
    if (!offer) throw Error('Selecciona un proveedor de esta referencia.');
    const attempt = this.attempt;
    if (!attempt.purchaseSeries) attempt.purchaseSeries = this.THREE.Math.generateUUID().slice(0,8).toUpperCase();
    const ref = attempt.purchaseSeries + '-' + String((attempt.purchases?.length || 0) + 1).padStart(4,'0');
    return {id:'OC-'+ref, lot:'LT-'+ref, sku:id, name, quantity, category:article.category, brand:article.brand,
      origin:article.origin, ...offer, totalCents:quantity * offer.unitPriceCents, time:this.runtime.time};
  }

  recordPurchase(order) {
    if (!this.attempt.purchases) this.attempt.purchases = [];
    this.attempt.purchases.push(order);
    this.runtime.event(this.stationId, 'packing-purchased', order.id+' · '+order.quantity+' × '+order.sku+' · '+order.lot);
  }

  purchaseFor(product) {
    const id = product?.sourceEntry?.purchaseId;
    return id ? this.attempt?.purchases?.find(order => order.id === id) : undefined;
  }

  orderSupply(id, quantity, supplierId) {
    const spec = this.supplyStatus()?.catalog.find(row => row.id === id);
    if (!spec || !this.runtime.running) throw Error('Elige una referencia disponible para la mesa.');
    this.requireFit(spec);
    const order = this.purchase(id,spec.name,quantity,supplierId);
    if (!this.runtime.sourceRuntime.generateBatch(this.supplyRecord,spec,quantity,order.id)) return false;
    this.recordPurchase(order);
    return true;
  }

  refillTape(supplierId) {
    if (!this.supplyRecord || !this.runtime.running || !this.attempt) throw Error('La mesa de empaque está inactiva.');
    if (this.tapeRemaining > 0) throw Error('El rollo todavía tiene cinta para '+this.tapeRemaining+' cierres.');
    const order = this.purchase('PACK-TAPE','Rollo de cinta',1,supplierId);
    this.recordPurchase(order);
    this.attempt.activeTapeLot = order.lot;
    this.attempt.tapeRemaining = this.tapePerRoll;
    this.runtime.event(this.stationId,'packing-tape-refilled','Rollo nuevo en el dispensador de la mesa.');
    return true;
  }

  start() { return this.stationId && this.runtime.command(this.stationId, 'startPackingChallenge'); }
  isLoose(id) {
    const p = this.product(id);
    return p && p.object.visible && this.runtime.products.has(p.object) && !p.packedInto && !p.palletAssemblyOwner && !p.item?.palletOwnerId;
  }
  checkSupplies() {
    if (this.station.queue.length) throw Error('Deja vacío el pallet de la estación antes de iniciar el cronómetro.');
    const empty = [...this.boxes].filter(id => this.isLoose(id) && !this.product(id).packing.items.size && !isClosed(this.product(id).packing));
    const loose = [...this.units].filter(id => this.isLoose(id));
    const queued = this.supplyRecord?.components.source.queue.filter(entry => !entry.product) || [];
    const pendingBoxes = queued.filter(entry => entry.spec.type === 'tote').length;
    const required = this.station.config.capacity;
    if (empty.length + pendingBoxes < required || loose.length + queued.length - pendingBoxes < required * this.quota) {
      throw Error('Prepara '+required+' cajas abiertas y '+(required*this.quota)+' productos sueltos.'+
        (this.supplyRecord ? ' Puedes reponerlos en el panel de la mesa de empaque.' : ''));
    }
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
    const id = this.idOf(product);
    if (this.attempt?.phase !== 'running' || !this.units.has(id) || this.attempt.scanned.includes(id)) return false;
    return this.runtime.command(this.stationId, 'registerPackingScan', id);
  }
  isBoxAction(action) { return transitions.has(action); }

  requestBox(product, action) {
    const id = this.idOf(product);
    if (!this.isBoxAction(action) || !product?.packing || this.product(id) !== product) throw Error('Selecciona una caja de embalaje disponible.');
    const ctx = this.runtime.ctx;
    const eye = ctx.vrMode && ctx.renderer?.xr?.getCamera ? ctx.renderer.xr.getCamera(ctx.camera) : ctx.camera;
    if (eye) {
      product.object.updateWorldMatrix(true,false);
      const bounds = product.bounds.clone().applyMatrix4(product.object.matrixWorld);
      if (bounds.distanceToPoint(eye.getWorldPosition(new this.THREE.Vector3())) > 1.8) throw Error('Acércate a la caja para manipular las solapas o la cinta.');
    }
    return product.record ? this.runtime.command(id, action) : this.runtime.command(this.stationId, action, id);
  }

  applyBox(product, action) {
    const transition = transitions.get(action);
    if (!this.runtime.running || !transition || !product?.packing) return false;
    const packing = product.packing, id = this.idOf(product);
    const state = packing.sealed ? 'sealed' : isClosed(packing) ? 'closed' : 'open';
    if (state === transition.to) return true;
    if (state !== transition.from) throw Error(state === 'sealed' ? 'Retira la cinta antes de abrir las solapas.' :
      state === 'open' ? 'Cierra las solapas antes de aplicar la cinta.' : 'Comprueba el estado de la caja.');
    if (product.heldBy || product.packedInto || product.palletAssemblyOwner || product.vehicleOwnerId || product.vehicleReservedBy ||
        product.robotOwnerId || product.robotReservedBy || product.processorLocked || product.item?.palletOwnerId || product.item?.beltId ||
        this.runtime.records.get(product.sourceEntry?.ownerId)?.components.palletQueue) throw Error('Deja la caja en la mesa para manipularla.');
    const scored = this.attempt?.phase === 'running' && this.boxes.has(id);
    if (scored && (action === 'closePackingBox' || action === 'tapePackingBox') &&
        (packing.items.size !== this.quota || ![...packing.items.keys()].every(unit => this.units.has(this.idOf(unit)) && this.attempt.scanned.includes(this.idOf(unit))))) {
      throw Error('La caja necesita '+this.quota+' productos escaneados dentro para precintarla.');
    }
    if (action === 'tapePackingBox' && this.supplyRecord && this.boxes.has(id)) {
      if (!this.tapeRemaining) throw Error('Cinta agotada. Repón el rollo en el panel de empaque.');
      this.attempt.tapeRemaining = this.tapeRemaining - 1;
      if (!this.attempt.boxTapeLots) this.attempt.boxTapeLots = {};
      this.attempt.boxTapeLots[id] = this.attempt.activeTapeLot || 'Existencias iniciales';
    }
    if (action === 'untapePackingBox' && this.attempt?.boxTapeLots) delete this.attempt.boxTapeLots[id];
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
    if (this.attempt?.phase !== 'running' || !this.boxes.has(this.idOf(box))) return true;
    const id = this.idOf(unit);
    return this.units.has(id) && this.attempt.scanned.includes(id) && box.packing.items.size < this.quota;
  }

  allowsPallet(record, product) {
    if (record.id !== this.stationId) return true;
    const id = this.idOf(product);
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
    const product = this.product(id);
    if (this.isBoxAction(action)) return this.boxes.has(id) && this.applyBox(product, action);
    if (attempt.phase !== 'running') return false;
    if (action === 'registerPackingScan') {
      if (!this.units.has(id) || !product || product.packedInto) return false;
      if (!attempt.scanned.includes(id)) attempt.scanned.push(id);
      return true;
    }
    return false;
  }

  palletized() {
    const attempt = this.attempt;
    if (!attempt) return 0;
    if (attempt.palletId) {
      const pallet = [...this.runtime.sourceRuntime.entries].find(entry => entry.id === attempt.palletId);
      return (pallet?.members || []).filter(member => attempt.sealed.includes(this.idOf(member.product || member.archivedProduct))).length;
    }
    return this.station.queue.filter(entry => attempt.sealed.includes(this.idOf(entry.product || entry.archivedProduct))).length;
  }

  update() {
    const attempt = this.attempt;
    if (attempt?.phase !== 'running') return;
    const station = this.station;
    if (!attempt.palletId && station.pallets[0].sealed) attempt.palletId = station.pallets[0].assemblyProduct?.sourceEntry?.id || '';
    if (!attempt.palletId) return;
    const rack = this.runtime.records.get(station.config.packingRackId)?.components.palletQueue;
    const delivery = rack?.queue.find(entry => entry.id === attempt.palletId);
    const stored = delivery && delivery.members?.length === station.config.capacity &&
      delivery.members.every(member => attempt.sealed.includes(this.idOf(member.product || member.archivedProduct))) &&
      delivery.lineage.some(id => this.runtime.records.get(id)?.components.vehicle);
    if (stored || !station.config.packingRackId) {
      attempt.phase = 'completed';
      attempt.finished = this.runtime.time;
      this.runtime.event(this.stationId, 'packing-completed', stored ? 'Reto completado. Pallet entregado en la estantería.' : 'Reto completado. Pallet listo para retirar.');
    }
  }

  nextTask(boxProgress, readyBoxId, palletized) {
    const attempt = this.attempt;
    if (attempt.phase === 'ready') return {step:'start', instruction:'Pulsa el reloj de la mesa para iniciar el reto.'};
    if (attempt.phase === 'completed') return {step:'done', instruction:this.station.config.packingRackId ? 'Pallet entregado. Tiempo final registrado.' : 'Pallet listo. Tiempo final registrado.'};
    if (palletized >= this.station.config.capacity) return {step:'deliver', targetId:this.station.config.packingRackId, instruction:'Lleva el pallet con el montacargas a la estantería.'};
    const full = boxProgress.find(row => row.id === readyBoxId);
    if (full?.closed && this.supplyRecord && !this.tapeRemaining) return {step:'supply', instruction:'Cinta agotada. Repón el rollo en el panel de empaque.'};
    if (full?.closed) return {step:'tape', targetId:full.id, instruction:'Toma la cinta y recorre la junta de extremo a extremo.'};
    if (full) return {step:'fold', targetId:full.id, instruction:'Toca una solapa de la caja llena para cerrarla.'};
    const looseBox = boxProgress.find(row => row.sealed && this.product(row.id) && !this.station.queue.some(entry => this.idOf(entry.product || entry.archivedProduct) === row.id));
    if (looseBox && attempt.sealed.length > palletized) {
      if (this.product(looseBox.id).heldBy) return {step:'stack',targetId:this.stationId,instruction:'Suelta la caja en el pallet de suelo.'};
      return {step:'pallet', targetId:looseBox.id, instruction:'Toma la caja precintada y llévala al pallet de suelo.'};
    }
    const openBoxes = boxProgress.filter(row => !row.closed && row.count < this.quota && this.isLoose(row.id));
    const box = openBoxes.find(row => row.count > 0) || openBoxes[0];
    const queue = this.supplyRecord?.components.source.queue;
    if (!box && queue) return {step:'supply',targetId:this.supplyRecord.id,instruction:queue.some(entry=>entry.spec.type==='tote')
      ? 'Hay cajas pendientes. Recoge los artículos que salen primero en la bandeja.'
      : 'Necesitas una caja abierta. Pídela en el panel de empaque.'};
    const looseUnits = attempt.scanned.filter(id=>this.isLoose(id)).map(id=>this.product(id));
    if (looseUnits.some(unit => unit.heldBy)) {
      return {step:'insert',targetId:box?.id,instruction:'Suelta el producto dentro de una caja abierta.'};
    }
    if (looseUnits.length) return {step:'pack', targetId:this.idOf(looseUnits[0]), instruction:'Toma el producto registrado para llevarlo a la caja.'};
    const targetId = [...this.units].find(id => !attempt.scanned.includes(id) && this.isLoose(id));
    if (!targetId && queue) return {step:'supply',targetId:this.supplyRecord.id,instruction:queue.some(entry=>entry.spec.type!=='tote')
      ? 'Hay productos pendientes. Recoge los artículos que salen primero en la bandeja.'
      : 'Se acabaron los productos sueltos. Pide un lote en el panel de empaque.'};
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
      requiredBoxes, unitsPerBox:this.quota, readyBoxId, boxProgress, tapeRemaining:this.supplyRecord ? this.tapeRemaining : undefined, ...this.nextTask(boxProgress,readyBoxId,palletized)};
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
    for (const id of this.generated.keys()) { this.boxes.delete(id); this.units.delete(id); }
    this.generated.clear();
    for (const products of [this.runtime.products,this.runtime.processorRuntime.archive]) {
      for (const product of products.values()) {
        this.materialized(product.sourceEntry,product);
        if (!product.packing) continue;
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
