import {cloneData, fail} from '../../../../packages/contracts/index.js';
export function migrateAtelierState(entry) {
  if (entry.schemaVersion !== 1) fail('state_migration_required','Unsupported atelier version.');
  return cloneData(entry);
}
