import {defineModule, localFunction} from '../../packages/module-sdk/index.js';
import {atelierManifest, sectorManifest} from './manifest.js';

export function createArtsModule(extraFunctions = []) {
  return defineModule({...sectorManifest, functions:[
    localFunction(atelierManifest, () => import('./functions/atelier/index.js')), ...extraFunctions
  ]});
}
export default createArtsModule();
