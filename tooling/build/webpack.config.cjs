'use strict';
const path=require('node:path');
const {browserConfig}=require('./browser-config.cjs');
const ROOT=path.resolve(__dirname,'../..');
const compiled=path.join(ROOT,'data/build/compiled');
function application(name,entry,file){return {...browserConfig(ROOT),name,mode:'production',context:ROOT,entry:path.join(ROOT,entry),output:{filename:file,chunkFilename:'[name].js',path:path.join(compiled,name),publicPath:'auto',globalObject:'self'},performance:{hints:'warning'}};}
const publicViewer=application('public-viewer','apps/public-viewer/main.js','viewer.js');
publicViewer.module.rules.push({
  test:/[\\/]robots[\\/]assets[\\/]reference-pilot[\\/]cad\.json$/,
  use:path.join(ROOT,'tooling/build/loaders/public-robot-geometry.cjs')
});
// Keep the static allowlist stable but invalidate lazy chunks independently.
publicViewer.output.chunkFilename='[name].js?v=[contenthash:16]';
// Share the renderer and controls between the two lazy scenes. The welcome
// page loads neither Three.js nor the scene-specific code.
publicViewer.optimization.splitChunks={chunks:'async',minSize:0,cacheGroups:{
  default:false,defaultVendors:false,
  // The scanner also decodes local clips. Keep this tiny helper independent
  // so that opening the camera doesn't load the entire 3D renderer.
  video:{name:'local-video',test:/[\\/]LocalVideo\.cjs$/,priority:10,minChunks:2},
  // Both Studio-style visits and the camera use the same path maths.
  // The camera must not pay for either WebGL scene when opening a route.
  walk:{name:'scan-motion',test:/[\\/]SceneWalk\.mjs$/,priority:10,minChunks:2},
  // Keep the local STWIN preview independent of both complete scenarios.
  // Three.js and the PLY/gaussian renderer remain shared, loaded on demand.
  twinRenderer:{name:'scan-renderer',priority:8,minChunks:2,
    test:(module,{chunkGraph})=>chunkGraph.getModuleChunks(module).some(chunk=>chunk.name==='scan-twin')},
  renderer:{name:'demo-shared',minChunks:2,reuseExistingChunk:true}
}};
const workspace=application('workspace','apps/workspace/src/index.js','bundle.js');
// The catalogue is a DOM/data entry: visiting /play never imports the 3D world.
workspace.entry={'mobile-scan':path.join(ROOT,'apps/workspace/src/mobile-scan.js'),bundle:path.join(ROOT,'apps/workspace/src/index.js'),'scenario-library':path.join(ROOT,'apps/workspace/src/scenario-library.js')};
workspace.output.filename='[name].js';
// Only extract code reused by lazy tools. Each group keeps its actual consumers
// so the catalogue and editor can still boot independently, without a vendor entry.
workspace.optimization.splitChunks={
  chunks:'async',minSize:64*1024,
  cacheGroups:{
    default:false,defaultVendors:false,
    shared:{minChunks:2,reuseExistingChunk:true}
  }
};
const empty=application('core-empty','apps/core-empty/browser.js','core-empty.js');
const workers={...browserConfig(ROOT),name:'geometry-workers',mode:'production',context:ROOT,target:'webworker',entry:{'scan-mesh-worker':'./packages/tools/editor/src/ScanMeshWorker.js','point-cloud-worker':'./packages/render-three/workers/PointCloudWorker.js','mesh-optimizer-worker':'./packages/render-three/workers/MeshOptimizerWorker.js','collision-worker':'./packages/render-three/workers/CollisionWorker.js','cad-worker':'./packages/tools/cad/workers/CADWorker.js'},output:{filename:'[name].js',path:path.join(compiled,'workspace'),globalObject:'self'}};
// copc.js receives a bounded range getter. Its Node filesystem backend is
// unreachable here. Embed the decoder only in the on-demand worker.
workers.plugins=[new (require('webpack').IgnorePlugin)({resourceRegExp:/^fs$/})];
workers.resolve.alias['laz-perf$']=require.resolve('laz-perf/lib/worker/index.js');
workers.module.rules.push({test:/laz-perf\.wasm$/,type:'asset/inline'});
module.exports=[publicViewer,workspace,empty,workers];
