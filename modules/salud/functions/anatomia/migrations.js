import {cloneData, fail} from "../../../../packages/contracts/index.js";
import {validateSettings} from './schema.js';
export function migrateSettingsState(entry) {
  const value = cloneData(entry);
  if (value.schemaVersion !== 1) fail('state_migration_required', 'Add an explicit migration for this state version.');
  value.data = validateSettings(value.data); return value;
}
