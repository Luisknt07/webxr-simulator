'use strict';
// Optional workstation dependencies. Nothing from this folder enters either web bundle.
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../data/photo-engine');
const python=process.env.SMARTTWIN_PYTHON||'python';
const archive='brush-0.3.0.zip';
const url='https://github.com/ArthurBrussee/brush/releases/download/v0.3.0/brush-app-x86_64-pc-windows-msvc.zip';
const checksum='b68e3e9cf052d51bf3ee30776fa5a364de7f2ba13b58443128ff797bb7bcfcd6';
function run(program,...args){execFileSync(program,args,{cwd:root,windowsHide:true,stdio:'inherit'});}
if(process.platform!=='win32'||process.arch!=='x64')throw Error('El instalador automático requiere Windows x64. Consulta docs/photogrammetry.md.');
fs.mkdirSync(path.join(root,'brush'),{recursive:true});
run(python,'-m','pip','install','--disable-pip-version-check','--only-binary=:all:','--upgrade','--target','lib','pycolmap==4.2.1','numpy==2.4.6');
run(python,'-I','-B','-c',"import sys; sys.path.insert(0,'lib'); import pycolmap,numpy; print(pycolmap.__version__,numpy.__version__)");
const file=path.join(root,archive);
if(!fs.existsSync(file))run('curl.exe','-fL','--retry','2','--output',archive,url);
if(createHash('sha256').update(fs.readFileSync(file)).digest('hex')!==checksum){
  fs.unlinkSync(file);
  throw Error('La descarga de Brush está incompleta o no coincide con la versión verificada.');
}
run('tar.exe','-xf',archive,'-C','brush','brush_app.exe','LICENSE','README.md');
run(path.join(root,'brush','brush_app.exe'),'--version');
fs.unlinkSync(file);
console.log('Procesamiento fotográfico instalado. Abre el entorno del nivel en Studio.');
