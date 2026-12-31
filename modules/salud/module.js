import {defineModule, localFunction} from '../../packages/module-sdk/index.js';
import {sectorManifest, manifest} from './manifest.js';
export default defineModule({...sectorManifest, functions: [localFunction(manifest, () => import('./functions/anatomia/index.js'))]});
