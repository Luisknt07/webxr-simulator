'use strict';
const path=require('node:path');
const {browserConfig}=require('./browser-config.cjs');
const ROOT=path.resolve(__dirname,'../..');
const compiled=path.join(ROOT,'data/build/compiled');
function application(name,entry,file){return {...browserConfig(ROOT),name,mode:'production',context:ROOT,entry:path.join(ROOT,entry),output:{filename:file,chunkFilename:'[name].js',path:path.join(compiled,name),publicPath:'auto',globalObject:'self'},performance:{hints:'warning'}};}
const publicViewer=application('public-viewer','apps/public-viewer/main.js','viewer.js');
// Keep the static allowlist stable but invalidate lazy chunks independently.
publicViewer.output.chunkFilename='[name].js?v=[contenthash:16]';
const workspace=application('workspace','apps/workspace/src/index.js','bundle.js');
// The catalogue is a DOM/data entry: visiting /play never imports the 3D world.
workspace.entry={bundle:path.join(ROOT,'apps/workspace/src/index.js'),'scenario-library':path.join(ROOT,'apps/workspace/src/scenario-library.js')};
workspace.output.filename='[name].js';
const empty=application('core-empty','apps/core-empty/browser.js','core-empty.js');
const workers={...browserConfig(ROOT),name:'geometry-workers',mode:'production',context:ROOT,target:'webworker',entry:{'mesh-optimizer-worker':'./packages/render-three/workers/MeshOptimizerWorker.js','collision-worker':'./packages/render-three/workers/CollisionWorker.js','cad-worker':'./packages/tools/cad/workers/CADWorker.js'},output:{filename:'[name].js',path:path.join(compiled,'workspace'),globalObject:'self'}};
module.exports=[publicViewer,workspace,empty,workers];
