'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'../..');
function run(file,args=[]){const value=spawnSync(process.execPath,[file,...args],{cwd:ROOT,stdio:'inherit',windowsHide:true});if(value.error)throw value.error;if(value.status!==0)process.exit(value.status||1);}
const mode = process.argv[2] || '--full';
if (process.argv.length > 3 || !['--full','--if-missing','--apps','--public-only'].includes(mode)) {
  throw Error('Uso: build.cjs [--full|--if-missing|--apps|--public-only]');
}
if (mode === '--if-missing') {
  const installed = ['workspace','public-viewer','core-empty'].every(name =>
    fs.existsSync(path.join(ROOT,'artifacts',name,'publication.json')));
  if (installed) process.exit(0);
}
// Quick builds consume reviewed assets and scenes without regenerating projects.
if (mode === '--full') {
  run(path.join(ROOT,'tooling/assets/pack-shaders.cjs'));
  run(path.join(ROOT,'tooling/assets/generate-public-scenes.js'));
  run(path.join(ROOT,'tooling/assets/generate-asset-catalog.js'));
}
const publicOnly = mode === '--public-only';
run(path.join(__dirname,'compile.cjs'), publicOnly ? ['public-viewer','geometry-workers'] : []);
run(path.join(__dirname,'package-apps.cjs'), publicOnly ? ['--public-only'] : []);
if (publicOnly) run(path.join(ROOT,'tooling/deploy/verify-public.cjs'));
