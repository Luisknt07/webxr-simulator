import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import {createHash} from 'node:crypto';
import {brotliDecompressSync, gunzipSync} from 'node:zlib';
import {createApplication} from '../../apps/api/index.cjs';
import {selectEncoding} from '../../apps/api/static-response.cjs';

test('encoding negotiation respects client preferences, explicit exclusions and identity', () => {
  assert.equal(selectEncoding(), 'identity');
  assert.equal(selectEncoding('gzip, deflate, br'), 'br');
  assert.equal(selectEncoding('br;q=0.2, GZip;q=0.8'), 'gzip');
  assert.equal(selectEncoding('br;q=0, *;q=1'), 'gzip');
  assert.equal(selectEncoding('identity, br;q=0.5'), 'identity');
  assert.equal(selectEncoding('gzip;q=0, br;q=0'), 'identity');
  assert.equal(selectEncoding('identity;q=0, *;q=0'), null);
});

test('verified web bundles compress losslessly, public requests revalidate and Workspace stays private', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smarttwin-static-response-'));
  const app = createApplication({allowInsecureLocal:true, dataDir, maintenanceIntervalMs:0});
  t.after(async () => {
    await app.close();
    assert.equal(path.dirname(fs.realpathSync(dataDir)), fs.realpathSync(os.tmpdir()));
    assert.match(path.basename(dataDir), /^smarttwin-static-response-/);
    fs.rmSync(dataDir, {recursive:true, maxRetries:3});
  });
  await new Promise((resolve, reject) => {app.server.once('error', reject); app.server.listen(0, '127.0.0.1', resolve);});
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  // node:http exposes bytes on the wire. fetch automatically decompresses.
  const read = (url, headers, method = 'GET') => new Promise((resolve, reject) => {
    http.get(origin + url, {headers, method}, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => resolve({status:response.statusCode, headers:response.headers, body:Buffer.concat(chunks)}));
    }).on('error', reject);
  });
  const check = async (url, file, encoding, cookie) => {
    const original = fs.readFileSync(path.join(import.meta.dirname, '../../artifacts', file));
    const headers = {'Accept-Encoding':encoding, ...(cookie ? {Cookie:cookie} : {})};
    const result = await read(url, headers);
    assert.equal(result.status, 200);
    assert.equal(result.headers['content-encoding'], encoding);
    assert.equal(result.headers['content-length'], undefined);
    assert.equal(result.headers.etag, 'W/"' + createHash('sha256').update(original).digest('hex') + '"');
    assert.deepEqual(encoding === 'br' ? brotliDecompressSync(result.body) : gunzipSync(result.body), original);
    assert(result.body.length < original.length);
    t.diagnostic(`${url} ${encoding} · ${original.length} → ${result.body.length} bytes`);
    const head = await read(url, headers, 'HEAD');
    assert.equal(head.body.length, 0);
    assert.equal(head.headers.etag, result.headers.etag);
    assert.equal(head.headers['content-encoding'], encoding);
    return result.headers;
  };
  const url = '/demo-scene.js';
  const compressed = await check(url, 'public-viewer/demo-scene.js', 'br');
  assert.equal(compressed.vary, 'Accept-Encoding');
  await check(url, 'public-viewer/demo-scene.js', 'gzip');
  const identity = await read(url, {'Accept-Encoding':'identity'}, 'HEAD');
  assert.equal(identity.headers.vary, 'Accept-Encoding');
  assert.equal('W/' + identity.headers.etag, compressed.etag);
  const unchanged = await read(url, {'If-None-Match':'"old", ' + compressed.etag,'Accept-Encoding':'br'});
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.body.length, 0);
  assert.equal(unchanged.headers.vary, 'Accept-Encoding');
  assert.equal((await read(url, {'Accept-Encoding':'*;q=0'})).status, 406);
  const privateUrl = '/workspace/bundle.js';
  assert.equal((await read(privateUrl, {'If-None-Match':'*','Accept-Encoding':'br'})).status, 401);
  const credentials = {username:'static_owner',password:'Disposable-static-password-123'};
  await app.api.studio.bootstrapOwner(credentials);
  const login = await fetch(origin + '/api/studio/login', {method:'POST', headers:{'Content-Type':'application/json', Origin:origin},body:JSON.stringify(credentials)});
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const privateHeaders = await check(privateUrl, 'workspace/bundle.js', 'br', cookie);
  assert.equal(privateHeaders.vary, 'Cookie, Accept-Encoding');
  assert.equal(privateHeaders['cache-control'], 'private, no-store');
  for (const [name, codec] of [
    ['modules/logistica-industrial/assets/blender/door.blend', 'gzip'],
    ['packages/tools/collaboration/assets/humans/human-f07.glb', 'br']
  ]) {
    const url = '/workspace/' + name;
    assert.equal((await read(url, {'Accept-Encoding':codec})).status, 401);
    const result = await check(url, 'workspace/' + name, codec, cookie);
    assert.equal(result['cache-control'], 'private, no-store');
    assert.equal(result.vary, 'Cookie, Accept-Encoding');
  }
  assert.equal((await read(privateUrl, {Cookie:cookie, 'If-None-Match':'*'}, 'HEAD')).status, 200);
});
