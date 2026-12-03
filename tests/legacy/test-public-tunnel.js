'use strict';

const assert = require('node:assert/strict');
const {createApplication} = require('../../apps/api/index.cjs');

// The upstream on 8081 is the local HTTP API. The tunnel terminates HTTPS.
const ports = require('../../.vscode/settings.json')['remote.portsAttributes'];
assert.equal(ports['8081'].protocol, 'http');
const origin = 'https://smarttwin-fixture-8081.use.devtunnels.ms';
const loopback = {host: '127.0.0.1', trustedProxyAddresses: ['127.0.0.1']};
for (const invalid of ['http://smarttwin-fixture-8081.use.devtunnels.ms',
  'https://devtunnels.ms.invalid', 'https://devtunnels.ms',
  'https://member@smarttwin-fixture-8081.use.devtunnels.ms',
  origin + '/play', origin + '?page=1', origin + '#page']) {
  assert.throws(() => createApplication({...loopback, devTunnelOrigin: invalid}), /dirección HTTPS exacta/);
}
assert.throws(() => createApplication({...loopback, host: '0.0.0.0', devTunnelOrigin: origin}), /loopback/);
assert.throws(() => createApplication({host: '127.0.0.1', devTunnelOrigin: origin}), /loopback/);
// test-api-production exercises successful proxied and direct sign-in on real
// listeners, including cookie flags and rejection of other forwarded hosts.
console.log('Public tunnel configuration: exact HTTPS origin and trusted loopback upstream passed.');
