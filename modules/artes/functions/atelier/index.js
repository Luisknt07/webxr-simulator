import {defineFunction} from '../../../../packages/module-sdk/index.js';
import {atelierManifest} from './manifest.js';
import {activity} from './schema.js';
import {validateActivity} from './server.js';
import {migrateAtelierState} from './migrations.js';
import {atelierPanel} from './ui.js';

export default defineFunction({...atelierManifest, register(scope) {
  scope.register('components','exercise',{schemaVersion:1,validate:validateActivity});
  scope.register('commands','activity',{readOnly:true, validate:validateActivity, execute:input=>({...activity(input)})});
  scope.register('migrations','state',migrateAtelierState);
  scope.register('ui','atelier',atelierPanel);
}});
