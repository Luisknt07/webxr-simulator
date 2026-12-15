'use strict';
const fs = require('node:fs');
const path = require('node:path');

// Preserve the original exported order and append new shaders deterministically.
const original = ['door_frag', 'zoom_frag', 'basic_vert', 'panoball_vert', 'panoball_frag', 'beam_frag'];
const normalize = text => text.replace(/\r\n?/g, '\n');

function packShaders(root, {check = false} = {}) {
  const render = path.join(root, 'packages/render-three');
  const directory = path.join(render, 'shaders');
  const target = path.join(render, 'src/shaders.js');
  const shaders = new Map();
  for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.glsl')).sort()) {
    const key = file.slice(0, -5).replaceAll('.', '_');
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) || shaders.has(key)) throw Error('Nombre de shader inválido o repetido: ' + file);
    const source = normalize(fs.readFileSync(path.join(directory, file), 'utf8')).trim();
    if (!source) throw Error('Shader vacío: ' + file);
    shaders.set(key, source.replace(/\\|`|\$\{/g, value => '\\' + value));
  }
  for (const key of original) if (!shaders.has(key)) throw Error('Falta el shader ' + key);
  const keys = new Set([...original, ...shaders.keys()]);
  const bundle = 'export var shaders = {\n' + Array.from(keys, key => key + ' : `\n' + shaders.get(key) + '\n`,\n\n').join('') + '};';
  const current = fs.existsSync(target) && normalize(fs.readFileSync(target, 'utf8'));
  if (bundle !== current) {
    if (check) throw Error('shaders.js desactualizado. Ejecuta npm run shaders:pack y vuelve a compilar.');
    fs.writeFileSync(target, bundle);
  }
  return shaders.size;
}
module.exports = {packShaders};
if (require.main === module) console.log(packShaders(path.resolve(__dirname, '../..'), {check: process.argv.includes('--check')}) + ' shaders GLSL');
