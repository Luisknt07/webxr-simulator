import WarehouseOperations from './WarehouseOperations.js';
import WarehouseStationDisplay from './WarehouseStationDisplay.js';

function target(config, owner) {
  return config.targetId === 'self' ? owner?.userData.editorId : config.targetId;
}

export default class WarehouseMonitorRuntime {
  constructor(runtime, options = {}) {
    this.stations = new Map();
    const {document, roomId, records, packingChallenge} = runtime;
    const packingSupply = packingChallenge.supplyRecord?.id;
    for (const owner of document.getObjects(roomId)) {
      const config = document.getBehaviors(owner).find(value => value.type === 'lineMonitor' && value.enabled !== false);
      if (config?.stationView !== 'receiving') continue;
      const sourceId = target(config, owner);
      if (this.stations.has(sourceId) || sourceId === packingSupply || !records.get(sourceId)?.components.source) continue;
      const operations = new WarehouseOperations(runtime, {
        sourceId, receivingRackId: config.receivingRackId, receivingDockId: config.receivingDockId, dispatchId: config.dispatchId,
        isolated: true, createMissions: options.createMissions
      });
      this.stations.set(sourceId, new WarehouseStationDisplay(operations, options));
      if (!this.primary || (!this.primary.missions && operations.missions)) this.primary = operations;
    }
    if (packingChallenge.stationId) {
      const operations = this.operations || new WarehouseOperations(runtime, {sourceId: '', createMissions: options.createMissions});
      this.packing = new WarehouseStationDisplay(operations, options);
      this.packingSupply = packingSupply;
      this.primary ||= operations;
    }
  }

  get operations() {
    return this.primary;
  }

  forMonitor(config, owner) {
    const id = target(config, owner);
    if (config.stationView === 'packing') return id === this.packingSupply ? this.packing : null;
    if (!config.stationView || ['receiving', 'general'].includes(config.stationView)) return this.stations.get(id) || null;
    return null;
  }

  step(delta) {
    for (const display of this.stations.values()) display.step(delta);
    if (!this.stations.size) this.packing?.step(delta);
  }
  dispose() {
    for (const display of this.stations.values()) display.dispose();
    this.packing?.dispose();
  }

  exportLedger() {
    if (this.stations.size <= 1) return this.operations?.exportLedger();
    return {version: 2, stations: [...this.stations].map(([sourceId, entry]) => ({sourceId, ledger: entry.operations.exportLedger()}))};
  }

  applyLedger(data) {
    if (data?.version === 2 && Array.isArray(data.stations)) {
      for (const row of data.stations) this.stations.get(row?.sourceId)?.operations.applyLedger(row.ledger);
    } else this.operations?.applyLedger(data);
  }
}
