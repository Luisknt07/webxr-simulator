'use strict';

// The queue component owns the stopwatch and registrations so the ordinary
// execution checkpoint replicates one authoritative attempt to every headset.
class PackingChallenge {
  constructor(THREE, runtime) {
    this.THREE = THREE;
    this.runtime = runtime;
    this.boxes = new Set();
    this.units = new Set();
    this.lids = new Map();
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
  seal(product) {
    if (!product || !this.boxes.has(product.record?.id)) throw Error('Escanea la caja que quieres precintar.');
    const ctx = this.runtime.ctx;
    const eye = ctx.vrMode && ctx.renderer?.xr?.getCamera ? ctx.renderer.xr.getCamera(ctx.camera) : ctx.camera;
    if (eye) {
      product.object.updateWorldMatrix(true,false);
      const bounds = product.bounds.clone().applyMatrix4(product.object.matrixWorld);
      if (bounds.distanceToPoint(eye.getWorldPosition(new this.THREE.Vector3())) > 1.8) throw Error('Acércate a la caja para aplicar la cinta.');
    }
    return this.runtime.command(this.stationId, 'tapePackingBox', product.record.id);
  }

  allowsUnit(box, unit) {
    if (box.packing?.sealed) return false;
    if (this.attempt?.phase !== 'running' || !this.boxes.has(box.record?.id)) return true;
    return this.units.has(unit.record?.id) && this.attempt.scanned.includes(unit.record.id) && box.packing.items.size < this.quota;
  }

  allowsPallet(record, product) {
    return record.id !== this.stationId || (this.attempt?.phase === 'running' && !!product.packing?.sealed && this.attempt.sealed.includes(product.record?.id));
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
    if (action !== 'tapePackingBox' || !this.boxes.has(id)) return false;
    if (attempt.sealed.includes(id)) return true;
    if (!product?.packing || product.heldBy || product.packedInto || product.vehicleOwnerId || product.item?.palletOwnerId) throw Error('Apoya la caja sobre la mesa para precintarla.');
    const contents = [...product.packing.items.keys()];
    if (contents.length !== this.quota || !contents.every(unit => this.units.has(unit.record?.id) && attempt.scanned.includes(unit.record.id))) throw Error('La caja necesita '+this.quota+' productos escaneados dentro antes de aplicar la cinta.');
    product.packing.sealed = true;
    attempt.sealed.push(id);
    this.showLid(product);
    this.runtime.event(this.stationId,'packing-box-taped','Caja precintada con '+contents.length+' productos registrados.');
    return true;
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

  status() {
    const attempt = this.attempt;
    if (!attempt) return {available:false};
    const requiredBoxes = this.station.config.capacity, targetSeconds = this.station.config.packingTargetSeconds || 300;
    const elapsed = attempt.phase === 'ready' ? 0 : Math.max(0, (attempt.phase === 'completed' ? attempt.finished : this.runtime.time) - attempt.started);
    const palletized = attempt.phase === 'completed' ? requiredBoxes : this.palletized();
    const boxProgress = [...this.boxes].map(id => ({id, count:this.product(id)?.packing?.items.size || (attempt.sealed.includes(id) ? this.quota : 0), sealed:attempt.sealed.includes(id)}));
    const readyBoxId = boxProgress.find(row => !row.sealed && row.count === this.quota)?.id;
    let instruction = 'Inicia el cronómetro con las cajas vacías.';
    if (attempt.phase === 'completed') instruction = 'Pallet entregado. Tiempo final registrado.';
    else if (attempt.phase === 'running') {
      if (palletized >= requiredBoxes) instruction = 'Lleva el pallet con el montacargas a una ubicación libre de la estantería.';
      else if (readyBoxId) instruction = 'Escanea la caja llena y aplica la cinta.';
      else if (attempt.sealed.length > palletized) instruction = 'Toma la caja precintada y déjala en el pallet de suelo.';
      else instruction = 'Escanea y coloca '+this.quota+' productos en una caja.';
    }
    return {available:true, phase:attempt.phase, elapsed, targetSeconds, scanned:attempt.scanned.length, sealed:attempt.sealed.length, palletized,
      requiredBoxes, unitsPerBox:this.quota, readyBoxId, boxProgress, instruction};
  }

  showLid(product) {
    const object = product.object;
    if (this.lids.has(object)) return;
    const T = this.THREE, size = product.bounds.getSize(new T.Vector3()), center = product.bounds.getCenter(new T.Vector3());
    const lid = new T.Group(), geometry = new T.BoxGeometry(1,1,1);
    const board = new T.MeshStandardMaterial({color:0xbda177,roughness:.91}), adhesive = new T.MeshStandardMaterial({color:0xd7b677,roughness:.36});
    const piece = (mat,x,y,z,width,height,depth) => {
      const mesh = new T.Mesh(geometry,mat); mesh.position.set(x,y,z);mesh.scale.set(width,height,depth);lid.add(mesh);
    };
    const top = product.bounds.max.y;
    piece(board,center.x,top-.002,center.z,size.x,.004,size.z);
    piece(adhesive,center.x,top+.001,center.z,size.x*.14,.002,size.z);
    for(const side of [-1,1]) piece(adhesive,center.x,top-size.y*.10,center.z+side*(size.z/2+.0005),size.x*.14,size.y*.20,.001);
    lid.userData.editorRuntimeHelper = true;lid.name = 'Tapas y cinta de embalaje';
    object.add(lid);this.lids.set(object,{lid,geometry,board,adhesive});
  }
  restoreLids() {
    if (!this.stationId) return;
    const sealed = new Set();
    for (const products of [this.runtime.products,this.runtime.processorRuntime.archive]) {
      for (const product of products.values()) if (product.packing?.sealed) {
        sealed.add(product.object);
        this.showLid(product);
      }
    }
    for (const object of this.lids.keys()) if (!sealed.has(object)) this.removeLid(object);
  }
  removeLid(object) {
    const {lid,geometry,board,adhesive} = this.lids.get(object);
    object.remove(lid);geometry.dispose();board.dispose();adhesive.dispose();
    this.lids.delete(object);
  }
  clearLids() { for (const object of this.lids.keys()) this.removeLid(object); }
}
module.exports = PackingChallenge;
