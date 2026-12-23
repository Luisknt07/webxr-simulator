'use strict';
// Private Windows workstation only. Model code and weights stay outside the app bundles.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../../data/photo-engine');
const python=path.join(root,'da3/Scripts/python.exe');
const adapter=path.resolve(__dirname,'../../apps/api/server/scan_objects.py');
const revision='3fd6a70594a923dbf72d6b7585a0c05ac34b7019';
const checkpoint='bbe46a3b8546526410827f01b4e6b2e73820a6b2';
const samRevision='3c879f39826c281e95690f02c7821c4de09afae7';
const weights={'boxernet_hw960in2x6d768-c88128f8.ckpt':343374266,
  'dinov3_vits16plus_pretrain_lvd1689m-4057cbaa.pth':114924783,'owlv2-base-patch16-ensemble.pt':742984963};
const check=process.argv.includes('--check');
const sam=process.argv.includes('--sam3');
const run=(program,...args)=>execFileSync(program,args,{cwd:root,windowsHide:true,stdio:'inherit'});
const git=(...args)=>execFileSync('git',['-C','boxer-source',...args],{cwd:root,windowsHide:true,encoding:'utf8'}).trim();
const install=(target,...deps)=>run('uv','pip','install','--python',python,'--target',target,'--only-binary',':all:',...deps);
function setup(){
  console.log('Meta Boxer · Revisa la licencia y los avisos de terceros en https://github.com/facebookresearch/boxer');
  if(!fs.existsSync(path.join(root,'da3/ready-v1'))||!fs.existsSync(python))
    throw Error('Prepara primero la estación con npm run setup:depth.');
  const ready=path.join(root,sam?'sam3-ready-v1':'objects-ready-v1');
  if(fs.existsSync(ready))fs.unlinkSync(ready);
  const dirs=['boxernet','utils','owl'];
  if(!check&&!fs.existsSync(path.join(root,'boxer-source'))){
    run('git','clone','--filter=blob:none','--no-checkout','--depth','1','https://github.com/facebookresearch/boxer.git','boxer-source');
    git('sparse-checkout','set',...dirs);
    git('fetch','--depth','1','origin',revision);
    git('checkout','--detach',revision);
  }
  if(git('rev-parse','HEAD')!==revision||git('status','--porcelain','--',...dirs))
    throw Error('El código local de Boxer difiere de la revisión fijada.');
  if(!check){
    fs.mkdirSync(path.join(root,'boxer-weights'),{recursive:true});
    for(const [name,size] of Object.entries(weights)){
      const target=path.join('boxer-weights',name),file=path.join(root,target);
      if(fs.existsSync(file)&&fs.statSync(file).size===size)continue;
      run('curl.exe','--proto','=https','--proto-redir','=https','-fSL','--retry','3','-C','-','--output',target,
        'https://huggingface.co/facebook/boxer/resolve/'+checkpoint+'/'+name+'?download=true');
    }
    install('boxer-lib','--no-deps','opencv-python-headless==4.11.0.86');
    if(sam){
      console.log('SAM 3 requiere acceso concedido por Meta en https://huggingface.co/facebook/sam3 y sesión local de Hugging Face.');
      install('sam3-lib','transformers==5.4.0','numpy==1.26.4');
      run(python,'-I','-B','-c',"import sys;sys.path.insert(0,'sam3-lib');from huggingface_hub import snapshot_download;"+
        "snapshot_download('facebook/sam3',revision='"+samRevision+"',token=True,local_dir='sam3',"+
        "allow_patterns=['config.json','processor_config.json','preprocessor_config.json','merges.txt','vocab.json',"+
        "'tokenizer.json','special_tokens_map.json','tokenizer_config.json','model.safetensors'])");
    }
  }
  // The adapter checks the SHA-256 of every weight before loading, then runs a full forward pass.
  run(python,'-I','-B',adapter,'--check',...(sam?['--sam3']:[]));
  fs.writeFileSync(path.join(root,'objects-ready-v1'),revision+'\n'+checkpoint+'\n');
  if(sam)fs.writeFileSync(ready,samRevision+'\n');
  console.log('Reconocimiento 3D disponible en la estación privada.');
}
try{setup();}catch(e){console.error(e.message);process.exitCode=1;}
