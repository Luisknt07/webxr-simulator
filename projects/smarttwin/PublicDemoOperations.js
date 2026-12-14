import WarehouseOperations from '../../modules/logistica-industrial/runtime/WarehouseOperations.js';
import DemoMissions from './DemoMissions.js';

export default class PublicDemoOperations extends WarehouseOperations {
  constructor(runtime, options = {}) {
    super(runtime, {...options, createMissions: (operations, results, plans) => new DemoMissions(operations, results, plans)});
  }
}
