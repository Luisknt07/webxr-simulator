import {cloneData} from "../../../../packages/contracts/index.js";
import {validateSettings} from './schema.js';
// A portable function owns its state; it never creates a render loop or imports another sector.
export function createSettingsRuntime(scope, defaults) {
  let settings = validateSettings(scope.state.get() || defaults);
  scope.state.set(settings);
  return Object.freeze({
    inspect: () => cloneData(settings),
    configure(input) {const next = validateSettings(input); scope.state.set(next); settings = next; return cloneData(settings);}
  });
}
