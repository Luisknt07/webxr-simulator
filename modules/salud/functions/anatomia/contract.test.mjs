import test from 'node:test';
import assert from 'node:assert/strict';
import {validateSettings} from './schema.js';
import {authorizeSettingsEdit} from './server.js';
test('settings are bounded data and writes need explicit application permission', () => {
  assert.deepEqual(validateSettings({label: 'Example', enabled: true}), {label: 'Example', enabled: true});
  assert.throws(() => validateSettings({label: '', enabled: true}));
  assert.throws(() => validateSettings({label: 'Example', enabled: 'yes'}));
  assert.equal(authorizeSettingsEdit({authenticated: false, permissions: ['example.feature.write']}, 'example.feature'), false);
  assert.equal(authorizeSettingsEdit({authenticated: true, permissions: ['example.feature.write']}, 'example.feature'), true);
});
