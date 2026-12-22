'use strict';

// Files fetched on demand only when the full scanner can run depth inference.
module.exports=[
  'depth-worker.js',
  'models/depth-anything-v2-small-uint8.onnx',
  'models/depth-anything-NOTICE.txt',
  'models/LICENSE',
  ...['LICENSE','ThirdPartyNotices.txt','ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']
    .map(file=>'onnxruntime-1.30.0/'+file)
].map(file=>'packages/tools/ai/assets/'+file);
