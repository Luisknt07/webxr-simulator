export {validateSettings} from './schema.js';
// An application/API adapter must explicitly install this validator and authenticate its route.
export const authorizeSettingsEdit = (context, functionId) => !!context && context.authenticated === true && Array.isArray(context.permissions) && context.permissions.includes(functionId + '.write');
