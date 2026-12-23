'use strict';
// Private workstation only. Keep the extra Python dependencies out of DA3's environment.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const root=path.resolve(__dirname,'../../data/photo-engine');
const revision='a65e87ee9fb84ee4fd7a15ff8d8a26d16119da99';
const checkpoint='bb1deea4d7423de5b30691739cb451a3f57dc1d5';
const sha='69972d6e1c4492cb4d737a84fe940e357087d81c52f5c9b7c160b49c1f41669a';
const python=path.join(root,'da3/Scripts/python.exe');
const model=path.join(root,'Pi3X.safetensors');
const ready=path.join(root,'pi3x-ready-v1');
const check=process.argv.includes('--check');
const run=(program,...args)=>execFileSync(program,args,{cwd:root,windowsHide:true,stdio:'inherit'});
const git=(...args)=>execFileSync('git',['-C','pi3-source',...args],{cwd:root,windowsHide:true,encoding:'utf8'}).trim();
async function setup(){
  console.log('Pi3X de yyfz · Pesos CC BY-NC 4.0 · Solo investigación y educación sin fines comerciales.');
  if(!fs.existsSync(path.join(root,'da3/ready-v1'))||!fs.existsSync(python))
    throw Error('Prepara primero la estación con npm run setup:depth.');
  if(fs.existsSync(ready))fs.unlinkSync(ready);
  if(!check&&!fs.existsSync(path.join(root,'pi3-source'))){
    run('git','clone','--filter=blob:none','--no-checkout','--depth','1','https://github.com/yyfz/Pi3.git','pi3-source');
    git('sparse-checkout','set','pi3');
    git('fetch','--depth','1','origin',revision);
    git('checkout','--detach',revision);
  }
  if(git('rev-parse','HEAD')!==revision||git('status','--porcelain','--','pi3'))
    throw Error('El código local de Pi3X difiere de la revisión fijada.');
  const file=fs.existsSync(model)?model:model+'.part';
  if(!check&&file!==model&&(!fs.existsSync(file)||fs.statSync(file).size<5440325620))
    run('curl.exe','--proto','=https','--proto-redir','=https','-fSL','--retry','3','-C','-','--output',file,
      'https://huggingface.co/yyfz233/Pi3X/resolve/'+checkpoint+'/model.safetensors?download=true');
  const digest=createHash('sha256');
  for await(const block of fs.createReadStream(file))digest.update(block);
  if(digest.digest('hex')!==sha)throw Error('Los pesos de Pi3X no coinciden con el SHA-256 oficial. Revisa '+file);
  if(file!==model)fs.renameSync(file,model);
  if(!check)run('uv','pip','install','--python',python,'--target','pi3-lib','--only-binary',':all:','huggingface-hub==0.36.0');
  run(python,'-I','-B',path.resolve(__dirname,'../../apps/api/server/pi3x_depth.py'),'--check');
  fs.writeFileSync(ready,revision+'\n'+sha+'\n');
  console.log('Comparación DA3 y Pi3X disponible en Studio.');
}
setup().catch(e=>{console.error(e.message);process.exitCode=1;});
