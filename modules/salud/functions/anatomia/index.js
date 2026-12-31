import {defineFunction} from "../../../../packages/module-sdk/index.js";
import {organs,practice} from './catalog.js';
import {manifest} from './manifest.js';
import {validateSettings} from './schema.js';
import {createSettingsRuntime} from './runtime.js';
import {authorizeSettingsEdit} from './server.js';
import {migrateSettingsState} from './migrations.js';
import {settingsPanel} from './ui.js';

export default defineFunction({...manifest, register(scope) {
  const runtime = createSettingsRuntime(scope, {label: manifest.metadata.title, enabled: true});
  scope.register('commands', 'configure', {validate: input => {validateSettings(input); return true;}, execute(input) {
    const settings = runtime.configure(input);
    return settings;
  }});
  scope.register('commands', 'inspect', {readOnly: true, execute: () => runtime.inspect()});
  scope.register('commands','catalog',{readOnly:true,execute:()=>runtime.inspect().enabled ? organs.map(({id,title,field,parts})=>({id,title,field,structures:parts.map(([name])=>name)})):[]});
  scope.register('commands','assess',{readOnly:true,execute:input=>{
    const step=Object.hasOwn(practice,input?.track)&&practice[input.track].steps[input.index];
    if(!runtime.inspect().enabled||!Number.isInteger(input?.index)||!step||!Number.isInteger(input.answer)||!step[2][input.answer])throw Error('Ejercicio no disponible.');
    return {correct:input.answer===step[3],explanation:step[4]};
  }});
  scope.register('components', 'settings', {schemaVersion: 1, validate: input => {validateSettings(input); return true;}});
  scope.register('server-validators', 'configure', {validate: validateSettings, authorize: context => authorizeSettingsEdit(context, scope.id), permissions: [scope.id + '.write']});
  scope.register('migrations', 'state', migrateSettingsState);
  scope.register('ui', 'settings', settingsPanel);
}});
