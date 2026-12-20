import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {duplicateFiles, inspectGraph} from '../../tooling/qa/architecture.mjs';
import {packShaders} from '../../tooling/assets/pack-shaders.cjs';

function fixture(t, sources) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smarttwin-source-graph-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(os.tmpdir()));
    assert.match(path.basename(dir), /^smarttwin-source-graph-/);
    fs.rmSync(dir, {recursive:true});
  });
  const files = new Map();
  for (const [name, source] of Object.entries(sources)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, source);
    files.set(name, Buffer.byteLength(source));
  }
  return {dir,files};
}

test('source graph follows literal imports and exports without executing code or masking unreferenced cycles', t => {
  const {dir,files} = fixture(t, {
    'apps/demo/main.js': "export * from './first.js';import(/* lazy */ './lazy.mjs'); // require('./unused.js')",
    'apps/demo/first.js': "require('./support');",
    'apps/demo/support.js': "throw Error('do not execute');",
    'apps/demo/lazy.mjs': "import './support.js';new Worker(new URL('./depth.mjs',import.meta.url));",
    'apps/demo/depth.mjs': "new Worker(new URL('./unused.js',location.href));",
    'apps/demo/unused.js': "import './unused2.js';",
    'apps/demo/unused2.js': "import './unused.js';"
  });
  const result = inspectGraph(dir, files, ['apps/demo/main.js']);
  assert.equal(result.reached, 5);
  assert.deepEqual(result.candidates, ['apps/demo/unused.js','apps/demo/unused2.js']);
  assert.deepEqual(result.issues, []);
});

test('graph reports a sector dependency in core, omitted helper and wrong-case path even on Windows', t => {
  const {dir,files} = fixture(t, {
    'packages/core/index.js': "export * from '../../modules/test/functions/one/index.js';",
    'modules/test/functions/one/index.js': "import './helper.js'; import './Helper.js';",
    'modules/test/functions/one/helper.js': "export const one = 1;"
  });
  const result = inspectGraph(dir, files, ['packages/core/index.js'], [
    {id:'test.one',packageDirectory:'modules/test/functions/one',metadata:{files:['index.js']}}
  ]);
  assert.equal(result.issues.length, 3);
  assert.match(result.issues.join('\n'), /núcleo/);
  assert.match(result.issues.join('\n'), /test\.one/);
  assert.match(result.issues.join('\n'), /Helper\.js/);
});

test('duplicate detection compares bytes, including media with different names', t => {
  const {dir,files} = fixture(t, {'a.png':'abcd','b.png':'dcba','nested/c.png':'abcd'});
  const groups = duplicateFiles(dir, files);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].paths, ['a.png','nested/c.png']);
  assert.equal(groups[0].extraBytes, 4);
});

test('a removed standalone entry point cannot silently disappear from the audit', t => {
  const {dir,files} = fixture(t, {'apps/demo/boot.js':'export const ready = true;'});
  const result = inspectGraph(dir, files, ['apps/demo/boot.js', 'apps/demo/worker.js']);
  assert.deepEqual(result.issues, ['Entrada de código ausente: apps/demo/worker.js']);
});

test('GLSL sources are packed once and an audit detects stale or colliding shader keys without rewriting them', t => {
  const {dir} = fixture(t, {'packages/render-three/src/shaders.js':'stale'});
  const render = path.join(dir,'packages/render-three');
  const shaders = path.join(render,'shaders'), output = path.join(render,'src/shaders.js');
  fs.cpSync(new URL('../../packages/render-three/shaders/', import.meta.url), shaders, {recursive:true});
  assert.throws(() => packShaders(dir, {check:true}), /desactualizado/);
  assert.equal(fs.readFileSync(output,'utf8'), 'stale');
  const count = packShaders(dir);
  assert.equal(count, fs.readdirSync(shaders).filter(file => file.endsWith('.glsl')).length);
  assert.equal(packShaders(dir, {check:true}), count);
  fs.writeFileSync(path.join(shaders,'basic_vert.glsl'), 'void main() {}');
  assert.throws(() => packShaders(dir), /repetido/);
});

test('scenario generation must work without a checkout of test helpers', t => {
  const entry = 'tooling/assets/generate-public-scenes.js';
  const {dir,files} = fixture(t, {
    [entry]: "require('../scenarios/load-actor');",
    'tooling/scenarios/load-actor.js': "require('../../tests/support/prefab');",
    'tests/support/prefab.js': 'module.exports = () => {};'
  });
  const result = inspectGraph(dir, files, [entry]);
  assert.deepEqual(result.candidates, []);
  assert.equal(result.issues.length, 1);
  assert.match(result.issues[0], /depende de pruebas/);
});
