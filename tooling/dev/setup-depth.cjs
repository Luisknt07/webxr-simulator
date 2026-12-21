'use strict';
// Workstation-only runtime. The browser never downloads the network or dependencies.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../data/photo-engine');
const source='https://github.com/ByteDance-Seed/Depth-Anything-3.git';
const revision='3d835ec1a5802d64a8b8b15f817a1ab54809bfe4';
const weights='https://huggingface.co/depth-anything/DA3-SMALL/resolve/e08cab65ca0ec38e7826075418411ab90cab4da3/model.safetensors?download=true';
const sha='364492e38a3a06d221ac75da7f6621ada3f2361cd24fde11ba79091e9f40efcf';
const detector='maskrcnn_resnet50_fpn_v2_coco-73cbd019.pth';
const detectorSha='73cbd0190fcbe3ba339921fbce2c3a0b6bb9126c9a133c85e43a2a8e060a109e';
const python=path.join(root,'da3/Scripts/python.exe');
const ready=path.join(root,'da3/ready-v1');
const model=path.join(root,'DA3-SMALL/model.safetensors');
const run=(cmd,...args)=>execFileSync(cmd,args,{cwd:root,windowsHide:true,stdio:'inherit'});
const git=(...args)=>execFileSync('git',['-C','da3-source',...args],{cwd:root,windowsHide:true,encoding:'utf8'}).trim();
if(process.platform!=='win32'||process.arch!=='x64')throw Error('El instalador de IA requiere Windows x64, Python 3.11, uv y una GPU NVIDIA con CUDA 12.6.');
if(!fs.existsSync(path.join(root,'lib','pycolmap')))throw Error('Ejecuta primero npm run setup:photos.');
const check=process.argv.includes('--check');
if(!check&&fs.existsSync(ready))fs.unlinkSync(ready);
if(!check&&!fs.existsSync(path.join(root,'da3-source'))){
  run('git','clone','--filter=blob:none','--no-checkout','--depth','1',source,'da3-source');
  git('sparse-checkout','set','src');
  git('fetch','--depth','1','origin',revision);
  git('checkout','--detach',revision);
}
if(git('rev-parse','HEAD')!==revision||git('status','--porcelain','--','src'))
  throw Error('El código de DA3 no corresponde a la versión verificada. Revisa data/photo-engine/da3-source.');
if(!check&&!fs.existsSync(model)){
  fs.mkdirSync(path.dirname(model),{recursive:true});
  run('curl.exe','-fL','--retry','2','--output',model+'.part',weights);
  if(createHash('sha256').update(fs.readFileSync(model+'.part')).digest('hex')!==sha)
    throw Error('Descarga incompleta del modelo. Repite la instalación.');
  fs.renameSync(model+'.part',model);
}
if(createHash('sha256').update(fs.readFileSync(model)).digest('hex')!==sha)throw Error('No coincide la firma SHA-256 de los pesos DA3.');
if(!check&&!fs.existsSync(path.join(root,detector))){
  run('curl.exe','-fL','--retry','2','--output',detector+'.part','https://download.pytorch.org/models/'+detector);
  if(createHash('sha256').update(fs.readFileSync(path.join(root,detector+'.part'))).digest('hex')!==detectorSha)
    throw Error('No coincide la firma de los pesos de segmentación.');
  fs.renameSync(path.join(root,detector+'.part'),path.join(root,detector));
}
if(!check){
  if(!fs.existsSync(python))run('uv','venv','--python','3.11','--no-python-downloads','da3');
  run('uv','pip','install','--python',python,'torch==2.10.0+cu126','torchvision==0.25.0+cu126','numpy==1.26.4',
    '--index','https://download.pytorch.org/whl/cu126','--index-strategy','first-index');
  run('uv','pip','install','--python',python,...'addict==2.4.0 einops==0.8.1 omegaconf==2.3.0 safetensors==0.6.2 tqdm==4.67.1 pycolmap==4.2.1 numpy==1.26.4 scipy==1.15.3 packaging==25.0'.split(' '));
}
run(python,'-I','-B',path.resolve(__dirname,'../../apps/api/server/neural_scan.py'),'--check');
fs.writeFileSync(ready,revision+'\n'+sha+'\n');
console.log(fs.existsSync(path.join(root,detector))?'IA multivista y segmentación disponibles en Studio.':'Profundidad disponible. Ejecuta npm run setup:depth para añadir la detección de objetos.');
