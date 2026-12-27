// Dedicated local ONNX session. Only the fixed model and runtime are
// fetched, never an image URL, uploaded frame or user-supplied script.
'use strict';
const root=new URL('onnxruntime-1.30.0/',self.location.href).href;
const expected='fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d';
let session;
async function start(){
  importScripts(root+'ort.wasm.min.js');
  ort.env.wasm.numThreads=1;
  ort.env.wasm.proxy=false;
  ort.env.wasm.wasmPaths=root;
  const res=await fetch('models/depth-anything-v2-small-uint8.onnx',{mode:'same-origin',credentials:'same-origin',redirect:'error'});
  if(!res.ok)throw Error('model');
  const bytes=await res.arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  if(Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')!==expected)throw Error('checksum');
  return ort.InferenceSession.create(bytes,{executionProviders:['wasm'],graphOptimizationLevel:'all',logSeverityLevel:3});
}

// DPT expects planar RGB, ImageNet normalization and multiples of its patch size.
function inputPixels({width,height,data},side){
  const step=side/(14*Math.max(width,height));
  const w=14*Math.max(4,Math.round(width*step)),h=14*Math.max(4,Math.round(height*step)),n=w*h;
  const values=new Float32Array(3*n);
  const mean=[.485,.456,.406],std=[.229,.224,.225];
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const x=Math.max(0,(i+.5)*width/w-.5),y=Math.max(0,(j+.5)*height/h-.5);
    const a=Math.floor(x),b=Math.floor(y),dx=x-a,dy=y-b;
    const k=(a+b*width)*4,r=a+1<width?4:0,t=b+1<height?4*width:0;
    for(let c=0;c<3;c++){
      const top=data[k+c]*(1-dx)+data[k+c+r]*dx;
      const bottom=data[k+c+t]*(1-dx)+data[k+c+t+r]*dx;
      values[i+j*w+c*n]=((top+(bottom-top)*dy)/255-mean[c])/std[c];
    }
  }
  return {values,w,h};
}

async function estimate({index,width,height,data,side}){
  session??=await start();
  const {w,h,values}=inputPixels({width,height,data},side);
  const input=new ort.Tensor('float32',values,[1,3,h,w]);
  let output;
  try{
    output=(await session.run({pixel_values:input})).predicted_depth;
    if(output.dims.join(',')!==[1,h,w].join(','))throw Error('shape');
    const map=output.data.slice();
    self.postMessage({index,w,h,map},[map.buffer]);
  }finally{
    input.dispose();output?.dispose();
  }
}

let queue=Promise.resolve(),failed=false;
self.onmessage=({data})=>{
  queue=queue.then(()=>failed?undefined:estimate(data)).catch(()=>{
    failed=true;self.postMessage({unavailable:true});
  });
};
